import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import 'fake-indexeddb/auto';
import {
  frameArchivePath,
  importProjectArchiveZip,
  isSafeZipPath,
  parseZipCentralDirectory,
  validateZipPlan,
} from '../src/engine/archive';
import { getProject, listProjects } from '../src/storage/projectDb';
import { getBlob, listStorageEntries } from '../src/storage/opfs';
import { collectZipOutput, openProjectZip, zipExpansionLimit } from '../src/engine/archiveZipReader';

// ---------------------------------------------------------------------------
// A02: path safety must be segment-based (legit dotted names allowed)
// ---------------------------------------------------------------------------

test('isSafeZipPath allows legitimate names containing dots but blocks traversal', () => {
  // Legitimate project file names (exported via sanitizeFilename) must pass.
  assert.equal(isSafeZipPath('frames/frm_x_scan..jpg'), true);
  assert.equal(isSafeZipPath('frames/frm_x_IMG_1234..png'), true);
  assert.equal(isSafeZipPath('frames/frm_x_rug:01?.jpg'), true);
  assert.equal(isSafeZipPath('runs/run1/tiles/3/0_0.png'), true);
  assert.equal(isSafeZipPath('thumbs/frm_x.jpg'), true);
  assert.equal(isSafeZipPath('project.json'), true);
  assert.equal(isSafeZipPath('frames/frm_x_صورة عربية.png'), true);

  // Real traversal / absolute / device paths must be rejected.
  assert.equal(isSafeZipPath('../evil.png'), false);
  assert.equal(isSafeZipPath('frames/../../evil.png'), false);
  assert.equal(isSafeZipPath('a/..\\b.png'), false);
  assert.equal(isSafeZipPath('..\\evil.png'), false);
  assert.equal(isSafeZipPath('/etc/passwd'), false);
  assert.equal(isSafeZipPath('\\\\server\\share\\x.png'), false);
  assert.equal(isSafeZipPath('C:\\evil.png'), false);
  assert.equal(isSafeZipPath('C:/evil.png'), false);
  assert.equal(isSafeZipPath('file:///etc/passwd'), false);
  assert.equal(isSafeZipPath('frames/CON.png'), false);
  assert.equal(isSafeZipPath('frames/sub/'), false); // directory entries handled separately
  assert.equal(isSafeZipPath('a//b.png'), false); // ambiguous separator sequences are rejected
  assert.equal(isSafeZipPath('a/./b.png'), false);
  assert.equal(isSafeZipPath(''), false);
  assert.equal(isSafeZipPath('a\0b.png'), false);
});

test('frameArchivePath round-trips names with dots, spaces, Arabic and symbols', () => {
  assert.equal(frameArchivePath({ id: 'f1', name: 'scan..jpg' }), 'frames/f1_scan..jpg');
  assert.equal(frameArchivePath({ id: 'f2', name: 'rug 01?.png' }), 'frames/f2_rug 01_.png');
  assert.equal(frameArchivePath({ id: 'f3', name: 'صورة السجادة.jpg' }), 'frames/f3_صورة السجادة.jpg');
  // Every produced path must itself pass the safety check (export/import agreement).
  for (const name of ['scan..jpg', 'IMG..png', 'a b c.jpeg', ',\"x\".webp']) {
    assert.equal(isSafeZipPath(frameArchivePath({ id: 'fx', name })), true, name);
  }
});

// ---------------------------------------------------------------------------
// A01: central-directory parsing & declared-size validation (no decompression)
// ---------------------------------------------------------------------------

/** Builds a minimal STORED zip with a lying central directory (declared size). */
function craftZip(opts: {
  name: string;
  declaredUncompressed: number;
  data?: Uint8Array;
  flags?: number;
  extra?: Uint8Array;
}): Uint8Array {
  const data = opts.data ?? new Uint8Array([1, 2, 3]);
  const nameBytes = new TextEncoder().encode(opts.name);
  const crc = 0;
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const dv = new DataView(local.buffer);
  dv.setUint32(0, 0x04034b50, true);
  dv.setUint16(4, 20, true); // version needed
  dv.setUint16(6, opts.flags ?? 0, true);
  dv.setUint16(8, 0, true); // method: stored
  dv.setUint32(14, crc, true);
  dv.setUint32(18, data.length, true); // real compressed size
  dv.setUint32(22, opts.declaredUncompressed, true); // declared uncompressed (may lie)
  dv.setUint16(26, nameBytes.length, true);
  dv.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  const extra = opts.extra ?? new Uint8Array(0);
  const central = new Uint8Array(46 + nameBytes.length + extra.length);
  const cdv = new DataView(central.buffer);
  cdv.setUint32(0, 0x02014b50, true);
  cdv.setUint16(4, 20, true);
  cdv.setUint16(6, 20, true);
  cdv.setUint16(8, opts.flags ?? 0, true);
  cdv.setUint16(10, 0, true);
  cdv.setUint32(16, crc, true);
  cdv.setUint32(20, data.length, true);
  cdv.setUint32(24, opts.declaredUncompressed, true);
  cdv.setUint16(28, nameBytes.length, true);
  cdv.setUint16(30, extra.length, true);
  cdv.setUint16(32, 0, true);
  cdv.setUint32(42, 0, true); // local header offset
  central.set(nameBytes, 46);
  central.set(extra, 46 + nameBytes.length);

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true); // entries this disk
  ev.setUint16(10, 1, true); // entries total
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);

  const out = new Uint8Array(local.length + central.length + eocd.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(eocd, local.length + central.length);
  return out;
}

test('parseZipCentralDirectory reads spec fields without library internals', async () => {
  const zip = new JSZip();
  zip.file('project.json', '{"a":1}');
  zip.file('frames/f1_scan..jpg', new Uint8Array([9, 9, 9]));
  const buf = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const entries = parseZipCentralDirectory(buf);
  const files = entries.filter((e) => !e.isDir);
  assert.equal(files.length, 2);
  const names = files.map((e) => e.name).sort();
  assert.deepEqual(names, ['frames/f1_scan..jpg', 'project.json']);
  const f = files.find((e) => e.name.startsWith('frames/'))!;
  assert.equal(f.uncompressedSize, 3);
  assert.equal(f.isDir, false);
  assert.equal(f.unverifiable, false);
  const plan = validateZipPlan(entries);
  assert.equal(plan.files.length, 2);
  assert.equal(plan.totalUncompressed, 3 + 7);
});

test('validateZipPlan rejects a lying central directory (zip-bomb pre-check)', () => {
  const bomb = craftZip({ name: 'frames/f1_big.png', declaredUncompressed: 600 * 1024 * 1024 });
  const entries = parseZipCentralDirectory(bomb);
  assert.equal(entries[0].uncompressedSize, 600 * 1024 * 1024);
  assert.throws(() => validateZipPlan(entries), /per-file limit/);
});

test('validateZipPlan rejects cumulative uncompressed overflow', () => {
  // Five entries of 120 MB each stay under the 128 MB per-file cap but exceed
  // the 512 MB cumulative cap — only the total check can catch this.
  const all = [1, 2, 3, 4, 5].flatMap((i) =>
    parseZipCentralDirectory(craftZip({ name: `f${i}.png`, declaredUncompressed: 120 * 1024 * 1024 }))
  );
  assert.throws(() => validateZipPlan(all), /cumulative uncompressed/);
});

test('validateZipPlan rejects encrypted entries and unsafe paths and duplicates', () => {
  const enc = craftZip({ name: 'project.json', declaredUncompressed: 10, flags: 0x0001 });
  assert.throws(() => validateZipPlan(parseZipCentralDirectory(enc)), /encrypted/);

  const evil = craftZip({ name: '../evil.png', declaredUncompressed: 10 });
  assert.throws(() => validateZipPlan(parseZipCentralDirectory(evil)), /unsafe path/);

  const dupA = craftZip({ name: 'a.png', declaredUncompressed: 10 });
  const dupB = craftZip({ name: 'a.png', declaredUncompressed: 10 });
  assert.throws(() => validateZipPlan([...parseZipCentralDirectory(dupA), ...parseZipCentralDirectory(dupB)]), /duplicate/);
});

test('validateZipPlan rejects ZIP64 entries whose size cannot be verified', () => {
  // 0xFFFFFFFF sentinel without a ZIP64 extra field -> unverifiable -> reject.
  const z = craftZip({ name: 'big.png', declaredUncompressed: 0xffffffff });
  const entries = parseZipCentralDirectory(z);
  assert.equal(entries[0].unverifiable, true);
  assert.throws(() => validateZipPlan(entries), /cannot verify/);
});

// ---------------------------------------------------------------------------
// A01/A02 end-to-end: build a real .dcap.zip and import it (fake IndexedDB)
// ---------------------------------------------------------------------------

/** Minimal valid 8-byte-header PNG (1x1) used as a frame payload. */
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function buildDcapZip(frameName: string, extra?: (zip: JSZip) => void): Promise<Blob> {
  const zip = new JSZip();
  const project = {
    name: 'Test Project',
    description: 'round trip',
    category: 'custom',
    createdAt: '2026-01-01T00:00:00.000Z',
    frames: [
      {
        id: 'frm_a',
        role: 'overview',
        name: frameName,
        addedAt: '2026-01-01T00:00:00.000Z',
        blobKey: 'projects/old/frames/frm_a_x',
        meta: { format: 'png', mime: 'image/png', fileSize: 1, storedW: 1, storedH: 1, width: 1, height: 1, bitDepth: 8, orientation: 1, colorSpace: 'sRGB', hasIcc: false, truncated: false, exif: {} },
        included: true,
        manualPoints: [],
      },
    ],
    edits: { rot90: 0, flipH: false, flipV: false, angle: 0, color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 }, overrides: [] },
    measurements: [],
    referencePoints: [],
    settings: { preset: 'balanced', tileSize: 512, concurrency: 2, maxScale: 6, maxOutputMP: 64, previewQuality: 'high' },
    storageBytes: 0,
  };
  zip.file('project.json', JSON.stringify(project));
  zip.file(frameArchivePath({ id: 'frm_a', name: frameName }), TINY_PNG);
  extra?.(zip);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

test('streamed backups written by JSZip retain UTF-8 names and original bytes', async () => {
  const name = 'صورة..png';
  const original = await buildDcapZip(name);
  const legacy = await JSZip.loadAsync(await original.arrayBuffer());
  const backup = await legacy.generateAsync({ type: 'blob', compression: 'DEFLATE', streamFiles: true });
  const record = await importProjectArchiveZip(backup);
  assert.equal(record.frames[0].name, name);
  const restored = await getBlob(record.frames[0].blobKey);
  assert.deepEqual(new Uint8Array(await restored!.arrayBuffer()), TINY_PNG);
});

test('empty and incomplete ZIP inputs are rejected without saving a project', async () => {
  const before = await listProjects();
  const empty = await new JSZip().generateAsync({ type: 'blob' });
  await assert.rejects(importProjectArchiveZip(empty), /no files/);
  await assert.rejects(importProjectArchiveZip(new Blob(['incomplete file'])), /End Of Central Directory/);
  assert.deepEqual(await listProjects(), before);
});

test('archive entry count includes directory records', async () => {
  const zip = new JSZip();
  zip.folder('frames');
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const [directory] = parseZipCentralDirectory(bytes);
  assert.throws(() => validateZipPlan(Array(16_001).fill(directory)), /too many entries/);
});

test('the 1000:1 ratio limit accepts its boundary and rejects the next byte', async () => {
  const zip = new JSZip();
  zip.file('project.json', '{}');
  const [entry] = parseZipCentralDirectory(await zip.generateAsync({ type: 'uint8array' }));
  const policyExample = { ...entry, method: 8, compressedSize: 2, uncompressedSize: 2_000 };
  assert.equal(validateZipPlan([policyExample]).totalUncompressed, 2_000);
  assert.throws(() => validateZipPlan([{ ...policyExample, uncompressedSize: 2_001 }]), /1000:1/);
});

test('plan rejects collisions after case and Unicode normalization', async () => {
  const zip = new JSZip();
  zip.file('frames/café.png', TINY_PNG);
  zip.file('frames/CAFE\u0301.png', TINY_PNG);
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  assert.throws(() => validateZipPlan(parseZipCentralDirectory(bytes)), /duplicate\/conflicting/);
});

test('bounded output stops upstream as soon as a chunk exceeds the remaining budget', async () => {
  let pulls = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      pulls++;
      controller.enqueue(new Uint8Array([1, 2, 3]));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  await assert.rejects(collectZipOutput(stream, 4), /output limit/);
  assert.equal(pulls, 2);
  assert.equal(cancelled, true);
  assert.equal(zipExpansionLimit(7), 7_000);
});

test('real DEFLATE output is checked against an intentionally tiny budget', async () => {
  const input = new Blob(['A short and ordinary sample of text for compression.']);
  const compressed = input.stream().pipeThrough(new CompressionStream('deflate-raw'));
  const decoded = compressed.pipeThrough(new DecompressionStream('deflate-raw'));
  await assert.rejects(collectZipOutput(decoded, 12), /output limit/);
  const archive = await openProjectZip(await buildDcapZip('budget.png'));
  await assert.rejects(archive.read('project.json', 12), /size limit/);
});

test('stored data must match its recorded checksum', async () => {
  const zip = new JSZip();
  zip.file('project.json', '{"name":"Check","frames":[]}');
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  bytes[30 + 'project.json'.length + 10] ^= 1;
  const archive = await openProjectZip(new Blob([new Uint8Array(bytes)]));
  await assert.rejects(archive.read('project.json'), /CRC disagrees/);
});

test('cancellation after staging a frame rolls back files and project metadata', async (t) => {
  const controller = new AbortController();
  const before = await listStorageEntries();
  const beforeProjects = await listProjects();
  const originalPut = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, value: unknown) {
    const request = originalPut.call(this, value);
    if (this.name === 'blobs') this.transaction.addEventListener('complete', () => controller.abort());
    return request;
  });
  await assert.rejects(importProjectArchiveZip(await buildDcapZip('cancel.png'), controller.signal), { name: 'AbortError' });
  assert.equal(controller.signal.aborted, true);
  assert.deepEqual(await listStorageEntries(), before);
  assert.deepEqual(await listProjects(), beforeProjects);
});

test('storage failure after staging a frame rolls back both stores', async (t) => {
  const before = await listStorageEntries();
  const beforeProjects = await listProjects();
  const originalPut = IDBObjectStore.prototype.put;
  let savedBlobs = 0;
  t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, value: unknown) {
    if (this.name === 'blobs' && ++savedBlobs === 2) throw new DOMException('Test storage quota', 'QuotaExceededError');
    return originalPut.call(this, value);
  });
  const backup = await buildDcapZip('quota.png', (zip) => zip.file('thumbs/frm_a.jpg', TINY_PNG));
  await assert.rejects(importProjectArchiveZip(backup), { name: 'QuotaExceededError' });
  assert.equal(savedBlobs, 2);
  assert.deepEqual(await listStorageEntries(), before);
  assert.deepEqual(await listProjects(), beforeProjects);
});

test('importProjectArchiveZip round-trips a project whose frame name contains dots', async () => {
  const before = (await listProjects()).length;
  const blob = await buildDcapZip('scan..jpg');
  const record = await importProjectArchiveZip(new File([blob], 'backup.dcap.zip'));
  assert.equal(record.name, 'Test Project');
  assert.equal(record.frames.length, 1);
  assert.equal(record.frames[0].name, 'scan..jpg');
  assert.ok(record.id.startsWith('proj_'));
  // The frame bytes were actually stored and are retrievable.
  const stored = await getBlob(record.frames[0].blobKey);
  assert.ok(stored, 'frame blob must be stored');
  assert.equal(stored!.size, TINY_PNG.length);
  // And the project record is persisted.
  const reloaded = await getProject(record.id);
  assert.ok(reloaded);
  assert.equal(reloaded!.frames[0].name, 'scan..jpg');
  assert.equal((await listProjects()).length, before + 1);
});

test('importProjectArchiveZip rejects archives with traversal entries without writing anything', async () => {
  const before = (await listProjects()).length;
  const blob = await buildDcapZip('ok.jpg', (zip) => {
    zip.file('../evil.png', new Uint8Array([1, 2, 3]));
  });
  await assert.rejects(() => importProjectArchiveZip(new File([blob], 'evil.dcap.zip')), /unsafe path/);
  assert.equal((await listProjects()).length, before, 'no project may be created on rejection');
});

test('importProjectArchiveZip rejects archives with unsupported extensions', async () => {
  const blob = await buildDcapZip('ok.jpg', (zip) => {
    zip.file('frames/frm_a_extra.sh', new Uint8Array([1]));
  });
  await assert.rejects(() => importProjectArchiveZip(new File([blob], 'bad.dcap.zip')), /unsupported file type/);
});

test('importProjectArchiveZip rejects archives missing project.json', async () => {
  const zip = new JSZip();
  zip.file('frames/f1_a.png', TINY_PNG);
  const blob = await zip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProjectArchiveZip(new File([blob], 'x.dcap.zip')), /missing project.json/);
});

test('importProjectArchiveZip rejects a lying-size bomb before decompressing', async () => {
  const before = (await listProjects()).length;
  // STORED entry whose central directory claims 600 MB uncompressed.
  const bomb = craftZip({ name: 'frames/frm_a_big.png', declaredUncompressed: 600 * 1024 * 1024 });
  const bombBuf = bomb.buffer.slice(bomb.byteOffset, bomb.byteOffset + bomb.byteLength) as ArrayBuffer;
  await assert.rejects(
    () => importProjectArchiveZip(new File([bombBuf], 'bomb.dcap.zip')),
    /per-file limit/
  );
  assert.equal((await listProjects()).length, before);
});
