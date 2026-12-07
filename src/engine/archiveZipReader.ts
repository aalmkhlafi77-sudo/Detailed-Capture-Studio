// Only the single-disk STORE and DEFLATE variants used by .dcap.zip backups are accepted.
const MAX_FILES = 16_000;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_DIRECTORY_BYTES = 16 * 1024 * 1024;
const MAX_EXPANSION = 1_000;
const DESCRIPTOR_FLAG = 8;
const UTF8_FLAG = 0x0800;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function isSafeZipPath(path: string): boolean {
  if (!path || path.length > 1024 || /[\u0000-\u001f\\]/.test(path) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return false;
  return path.split('/').every((part) => part && part !== '.' && part !== '..' &&
    !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part));
}

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
  unverifiable: boolean;
  checksum: number;
  localOffset: number;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function directoryLocation(tail: Uint8Array, fileSize: number) {
  const end = view(tail);
  for (let i = tail.length - 22; i >= 0; i--) {
    if (end.getUint32(i, true) !== 0x06054b50 || i + 22 + end.getUint16(i + 20, true) !== tail.length) continue;
    const count = end.getUint16(i + 10, true);
    const size = end.getUint32(i + 12, true);
    const offset = end.getUint32(i + 16, true);
    if (end.getUint16(i + 4, true) || end.getUint16(i + 6, true) || end.getUint16(i + 8, true) !== count) {
      throw new Error('Archive rejected: multi-disk ZIP is not supported.');
    }
    if (count > MAX_FILES) throw new Error('Archive rejected: too many entries.');
    if (size > MAX_DIRECTORY_BYTES || offset + size !== fileSize - tail.length + i) {
      throw new Error('Archive rejected: corrupt or unsupported central directory.');
    }
    return { count, size, offset };
  }
  throw new Error('Archive rejected: End Of Central Directory not found.');
}

function readDirectory(bytes: Uint8Array, count: number): ZipEntry[] {
  const data = view(bytes);
  const entries: ZipEntry[] = [];
  let pos = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || data.getUint32(pos, true) !== 0x02014b50) {
      throw new Error('Archive rejected: corrupt central directory record.');
    }
    const nameStart = pos + 46;
    const nameEnd = nameStart + data.getUint16(pos + 28, true);
    const next = nameEnd + data.getUint16(pos + 30, true) + data.getUint16(pos + 32, true);
    if (next > bytes.length || data.getUint16(pos + 34, true)) {
      throw new Error('Archive rejected: truncated or split directory entry.');
    }
    const name = decoder.decode(bytes.subarray(nameStart, nameEnd));
    const compressedSize = data.getUint32(pos + 20, true);
    const uncompressedSize = data.getUint32(pos + 24, true);
    const localOffset = data.getUint32(pos + 42, true);
    entries.push({
      name, compressedSize, uncompressedSize, localOffset,
      checksum: data.getUint32(pos + 16, true),
      flags: data.getUint16(pos + 8, true),
      method: data.getUint16(pos + 10, true),
      isDir: name.endsWith('/'),
      unverifiable: [compressedSize, uncompressedSize, localOffset].includes(0xffffffff),
    });
    pos = next;
  }
  if (pos !== bytes.length) throw new Error('Archive rejected: directory size or entry count disagrees.');
  return entries;
}

export function parseZipCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const { offset, size, count } = directoryLocation(bytes.subarray(-65557), bytes.length);
  return readDirectory(bytes.subarray(offset, offset + size), count);
}

export function validateZipPlan(entries: ZipEntry[]) {
  if (entries.length > MAX_FILES) throw new Error('Archive rejected: too many entries.');
  const files: ZipEntry[] = [];
  const seen = new Map<string, boolean>();
  let totalUncompressed = 0;
  for (const entry of entries) {
    const { name, flags, method, compressedSize, uncompressedSize, isDir } = entry;
    const path = isDir ? name.slice(0, -1) : name;
    if (!isSafeZipPath(path)) throw new Error(`Archive rejected: unsafe path "${name}".`);
    const key = path.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error(`Archive rejected: duplicate/conflicting entry "${name}".`);
    seen.set(key, isDir);
    if (entry.unverifiable) throw new Error(`Archive rejected: cannot verify ZIP64 entry "${name}".`);
    if (flags & 1) throw new Error(`Archive rejected: encrypted entry "${name}".`);
    const allowedFlags = UTF8_FLAG | DESCRIPTOR_FLAG | (method === 8 ? 6 : 0);
    if ((flags & ~allowedFlags) || (method !== 0 && method !== 8)) {
      throw new Error(`Archive rejected: unsupported ZIP entry "${name}".`);
    }
    if (uncompressedSize > MAX_FILE_BYTES) throw new Error(`Archive rejected: "${name}" exceeds the per-file limit.`);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_BYTES) throw new Error('Archive rejected: cumulative uncompressed size exceeds the limit.');
    if (isDir) {
      if (method || compressedSize || uncompressedSize || entry.checksum) throw new Error('Archive rejected: invalid directory entry.');
      continue;
    }
    if (!/\.(json|jpg|jpeg|png|webp|tif|tiff)$/i.test(path)) {
      throw new Error(`Archive rejected: unsupported file type "${name}".`);
    }
    files.push(entry);
  }
  for (const [path] of seen) {
    for (let slash = path.indexOf('/'); slash !== -1; slash = path.indexOf('/', slash + 1)) {
      if (seen.get(path.slice(0, slash)) === false) throw new Error('Archive rejected: file conflicts with a directory.');
    }
  }
  if (!files.length) throw new Error('Archive rejected: no files found.');
  for (const entry of files) {
    if (entry.uncompressedSize > zipExpansionLimit(entry.compressedSize)) {
      throw new Error(`Archive rejected: "${entry.name}" exceeds the 1000:1 compression ratio.`);
    }
  }
  return { files, totalUncompressed };
}

export function zipExpansionLimit(compressedBytes: number): number {
  return compressedBytes * MAX_EXPANSION;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

export async function collectZipOutput(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  limit: number,
  signal?: AbortSignal,
): Promise<{ blob: Blob; checksum: number }> {
  const reader = stream.getReader();
  const cancel = () => { void reader.cancel(signal?.reason).catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let crc = 0xffffffff;
  let size = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) return { blob: new Blob(parts), checksum: (crc ^ 0xffffffff) >>> 0 };
      if (value.byteLength > limit - size) throw new Error('Archive rejected: decompressed data exceeds the output limit.');
      if (!value.byteLength) continue;
      size += value.byteLength;
      for (const byte of value) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      parts.push(value);
    }
  } finally {
    // Cancel upstream before releasing the lock, including when a byte limit fails.
    await reader.cancel().catch(() => undefined);
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

function streamCompressed(blob: Blob): ReadableStream<Uint8Array<ArrayBuffer>> {
  // Feed at most 1 KiB per transform call. With stream backpressure, the decoder
  // can only queue the bounded expansion of a small input chunk ahead of the byte checks.
  const stride = 1024;
  const blockSize = 64 * 1024;
  let offset = 0;
  let block = new Uint8Array(0);
  let cursor = 0;
  return new ReadableStream({
    async pull(controller) {
      if (offset === blob.size) { controller.close(); return; }
      if (cursor === block.length) {
        block = new Uint8Array(await blob.slice(offset, offset + blockSize).arrayBuffer());
        cursor = 0;
      }
      const next = block.subarray(cursor, cursor + stride);
      controller.enqueue(next);
      cursor += next.length;
      offset += next.length;
    },
  }, { highWaterMark: 0 });
}

async function entryBody(file: Blob, entry: ZipEntry, boundary: number): Promise<Blob> {
  const start = entry.localOffset;
  if (start + 30 > boundary) throw new Error('Archive rejected: overlapping local headers.');
  const header = new DataView(await file.slice(start, start + 30).arrayBuffer());
  if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(6, true) !== entry.flags ||
      header.getUint16(8, true) !== entry.method) throw new Error('Archive rejected: local header disagrees with directory.');
  const nameEnd = start + 30 + header.getUint16(26, true);
  const dataStart = nameEnd + header.getUint16(28, true);
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > boundary) throw new Error('Archive rejected: overlapping or truncated file data.');
  const name = decoder.decode(await file.slice(start + 30, nameEnd).arrayBuffer());
  if (name !== entry.name) throw new Error('Archive rejected: local filename disagrees with directory.');
  const expected = [entry.checksum, entry.compressedSize, entry.uncompressedSize];
  const hasDescriptor = (entry.flags & DESCRIPTOR_FLAG) !== 0;
  if (expected.some((value, i) => {
    const local = header.getUint32(14 + 4 * i, true);
    return local !== value && !(hasDescriptor && local === 0);
  })) throw new Error('Archive rejected: local sizes or checksum disagree with directory.');
  if (hasDescriptor) {
    const length = boundary - dataEnd;
    if (length !== 12 && length !== 16) throw new Error('Archive rejected: invalid ZIP data descriptor.');
    const descriptor = new DataView(await file.slice(dataEnd, boundary).arrayBuffer());
    const fields = length === 16 ? 4 : 0;
    if ((fields && descriptor.getUint32(0, true) !== 0x08074b50) ||
        expected.some((value, i) => descriptor.getUint32(fields + i * 4, true) !== value)) {
      throw new Error('Archive rejected: corrupted ZIP data descriptor.');
    }
  } else if (dataEnd !== boundary) {
    throw new Error('Archive rejected: bytes outside the declared ZIP entry.');
  }
  return file.slice(dataStart, dataEnd);
}

export async function openProjectZip(file: Blob, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (file.size > MAX_TOTAL_BYTES) throw new Error('Archive rejected: compressed file exceeds the size limit.');
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  const { offset, size, count } = directoryLocation(tail, file.size);
  const entries = readDirectory(new Uint8Array(await file.slice(offset, offset + size).arrayBuffer()), count);
  const { files } = validateZipPlan(entries);
  const ordered = entries.slice().sort((a, b) => a.localOffset - b.localOffset);
  if (ordered[0].localOffset !== 0) throw new Error('Archive rejected: unsupported ZIP prefix.');
  const entryByName = new Map<string, { entry: ZipEntry; body: Blob }>();
  for (let i = 0; i < ordered.length; i++) {
    signal?.throwIfAborted();
    const entry = ordered[i];
    if (entry.method === 0 && entry.compressedSize !== entry.uncompressedSize) {
      throw new Error(`Archive rejected: stored sizes disagree for "${entry.name}".`);
    }
    const body = await entryBody(file, entry, ordered[i + 1]?.localOffset ?? offset);
    if (!entry.isDir) entryByName.set(entry.name, { entry, body });
  }
  let remaining = MAX_TOTAL_BYTES;
  return {
    files,
    async read(name: string, fileLimit = MAX_FILE_BYTES): Promise<Blob> {
      signal?.throwIfAborted();
      const item = entryByName.get(name);
      if (!item) throw new Error(`Archive rejected: missing "${name}".`);
      const { entry, body } = item;
      const ratioLimit = zipExpansionLimit(body.size);
      const cap = Math.min(fileLimit, remaining, ratioLimit, entry.uncompressedSize);
      if (entry.uncompressedSize > cap) throw new Error(`Archive rejected: "${name}" exceeds the size limit.`);
      let stream = body.stream();
      if (entry.method === 8) {
        let inflate: DecompressionStream;
        try { inflate = new DecompressionStream('deflate-raw'); }
        catch { throw new Error('This browser cannot safely decompress this backup. Try a current browser.'); }
        stream = streamCompressed(body).pipeThrough(inflate, { signal });
      }
      const result = await collectZipOutput(stream, cap, signal);
      if (result.blob.size !== entry.uncompressedSize || result.checksum !== entry.checksum) {
        throw new Error(`Archive rejected: decoded size or CRC disagrees for "${name}".`);
      }
      remaining -= result.blob.size;
      return result.blob;
    },
  };
}
