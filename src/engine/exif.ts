// Binary JPEG, PNG, TIFF & WebP header, EXIF orientation/telemetry, ICC profile & truncation parser.
import type { ExifTelemetry, ImageMeta } from '../types/project';
import { orientedSize } from './geom';

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\p{Cc}/gu, '')
    .trim();
  return cleaned || 'untitled';
}

function u16(b: Uint8Array, off: number, le: boolean): number {
  if (off + 1 >= b.length) return 0;
  return le ? b[off] | (b[off + 1] << 8) : (b[off] << 8) | b[off + 1];
}

function u32(b: Uint8Array, off: number, le: boolean): number {
  if (off + 3 >= b.length) return 0;
  return le
    ? (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0
    : ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function ascii(b: Uint8Array, off: number, len: number): string {
  const end = Math.min(b.length, off + len);
  let s = '';
  for (let i = off; i < end; i++) {
    const ch = b[i];
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) s += String.fromCharCode(ch);
  }
  return s.trim();
}

function readRational(b: Uint8Array, off: number, le: boolean): number | undefined {
  if (off + 7 >= b.length) return undefined;
  const num = u32(b, off, le);
  const den = u32(b, off + 4, le);
  if (!den) return undefined;
  return num / den;
}

function classifyIccBytes(icc: Uint8Array): 'sRGB' | 'Display P3' | 'Adobe RGB' | 'unknown' {
  let str = '';
  // Profile description tags can sit deep in the blob; scan a generous prefix.
  for (let i = 0; i < Math.min(icc.length, 65536); i++) {
    const c = icc[i];
    if (c >= 32 && c <= 126) str += String.fromCharCode(c);
  }
  if (str.includes('Display P3') || str.includes('DCI-P3') || str.includes('P3')) return 'Display P3';
  if (str.includes('Adobe RGB')) return 'Adobe RGB';
  if (str.includes('sRGB')) return 'sRGB';
  return 'unknown';
}

/** Scans the last `window` bytes of a buffer for the JPEG EOI marker (FF D9). */
function jpegHasEoi(buf: Uint8Array, window = 65536): boolean {
  const start = Math.max(0, buf.length - window);
  for (let t = buf.length - 2; t >= start; t--) {
    if (buf[t] === 0xff && buf[t + 1] === 0xd9) return true;
  }
  return false;
}

function pngHasIend(buf: Uint8Array): boolean {
  const needle = [0x49, 0x45, 0x4e, 0x44]; // "IEND"
  const start = Math.max(0, buf.length - 4096);
  outer: for (let t = start; t <= buf.length - 4; t++) {
    for (let k = 0; k < 4; k++) if (buf[t + k] !== needle[k]) continue outer;
    return true;
  }
  return false;
}

function parseTiffExif(
  tiff: Uint8Array,
  exif: ExifTelemetry
): { orientation: number; storedW?: number; storedH?: number; bitDepth?: number } {
  let orientation = 1;
  let storedW: number | undefined;
  let storedH: number | undefined;
  let bitDepth: number | undefined;
  if (tiff.length < 8) return { orientation };

  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  const be = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!le && !be) return { orientation };
  if (u16(tiff, 2, le) !== 42) return { orientation };

  const parseIfd = (ifdOff: number, depth = 0) => {
    if (depth > 3 || ifdOff <= 0 || ifdOff + 2 > tiff.length) return;
    const count = u16(tiff, ifdOff, le);
    for (let i = 0; i < count; i++) {
      const e = ifdOff + 2 + i * 12;
      if (e + 12 > tiff.length) break;
      const tag = u16(tiff, e, le);
      const type = u16(tiff, e + 2, le);
      const cnt = u32(tiff, e + 4, le);
      const valOff = e + 8;
      const typeSize = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] ?? 1;
      const total = cnt * typeSize;
      const dataOff = total <= 4 ? valOff : u32(tiff, valOff, le);

      const getShort = () => (type === 3 ? u16(tiff, valOff, le) : u32(tiff, valOff, le));
      const getStr = () => (dataOff + cnt <= tiff.length ? ascii(tiff, dataOff, cnt) : '');

      if (tag === 0x0112) {
        const ori = getShort();
        if (ori >= 1 && ori <= 8) orientation = ori;
      } else if (tag === 0x0100) {
        storedW = getShort();
      } else if (tag === 0x0101) {
        storedH = getShort();
      } else if (tag === 0x0102) {
        bitDepth = u16(tiff, dataOff, le) || 8;
      } else if (tag === 0x010f) {
        exif.make = getStr();
      } else if (tag === 0x0110) {
        exif.model = getStr();
      } else if (tag === 0xa434) {
        exif.lens = getStr();
      } else if (tag === 0x9003 || tag === 0x0132) {
        exif.dateTime = exif.dateTime || getStr();
      } else if (tag === 0x8827) {
        exif.iso = getShort();
      } else if (tag === 0xa405) {
        exif.focalLength35 = getShort();
      } else if (tag === 0x920a && type === 5) {
        const fl = readRational(tiff, dataOff, le);
        if (fl) exif.focalLength = Math.round(fl * 10) / 10;
      } else if (tag === 0x829d && type === 5) {
        const fn = readRational(tiff, dataOff, le);
        if (fn) exif.fNumber = Math.round(fn * 10) / 10;
      } else if (tag === 0x829a && type === 5) {
        const num = u32(tiff, dataOff, le);
        const den = u32(tiff, dataOff + 4, le);
        if (den && num) {
          exif.exposureTime = num < den ? `1/${Math.round(den / num)}s` : `${(num / den).toFixed(2)}s`;
        }
      } else if (tag === 0x8769) {
        parseIfd(u32(tiff, valOff, le), depth + 1);
      }
    }
  };

  parseIfd(u32(tiff, 4, le));
  return { orientation, storedW, storedH, bitDepth };
}

export interface ParseMetadataOptions {
  /**
   * Optional tail bytes of the same file (e.g. the last 64 KB read via
   * Blob.slice). Used only to confirm the file trailer (EOI/IEND) for large
   * files whose header portion was parsed alone, so inspecting a 200 MB TIFF
   * does not require buffering the whole file just to check truncation.
   */
  tail?: Uint8Array;
}

export function parseImageMetadata(
  bytes: Uint8Array,
  mime = 'application/octet-stream',
  opts: ParseMetadataOptions = {}
): ImageMeta {
  const exif: ExifTelemetry = {};
  const base: ImageMeta = {
    format: 'unknown',
    mime,
    fileSize: bytes.length,
    storedW: 0,
    storedH: 0,
    width: 0,
    height: 0,
    bitDepth: 8,
    orientation: 1,
    colorSpace: 'sRGB',
    hasIcc: false,
    truncated: false,
    exif,
  };
  if (bytes.length < 12) {
    base.truncated = true;
    return base;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    base.format = 'jpeg';
    base.mime = 'image/jpeg';
    const iccChunks: Uint8Array[] = [];
    const iccSeq: Array<{ seq: number; total: number }> = [];
    let pos = 2;
    let foundEoi = false;
    while (pos + 2 <= bytes.length) {
      if (bytes[pos] !== 0xff) {
        pos++;
        continue;
      }
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd9) {
        foundEoi = true;
        break;
      }
      if (marker === 0xda) {
        // Start of Scan: the trailer may sit beyond the parsed head buffer, so
        // check the head's tail window first and then the separately-read file tail.
        foundEoi = jpegHasEoi(bytes.subarray(pos));
        if (!foundEoi && opts.tail) foundEoi = jpegHasEoi(opts.tail);
        break;
      }
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (pos + 2 > bytes.length) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2 || pos + segLen > bytes.length) {
        base.truncated = true;
        break;
      }
      const segStart = pos + 2;
      const payloadLen = segLen - 2;

      if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && payloadLen >= 5) {
        base.bitDepth = bytes[segStart];
        base.storedH = (bytes[segStart + 1] << 8) | bytes[segStart + 2];
        base.storedW = (bytes[segStart + 3] << 8) | bytes[segStart + 4];
      } else if (marker === 0xe1 && payloadLen > 6 && ascii(bytes, segStart, 6) === 'Exif') {
        const res = parseTiffExif(bytes.subarray(segStart + 6, segStart + payloadLen), exif);
        base.orientation = res.orientation;
      } else if (marker === 0xe2 && payloadLen > 14 && ascii(bytes, segStart, 11) === 'ICC_PROFILE') {
        base.hasIcc = true;
        // APP2 ICC_PROFILE payload: "ICC_PROFILE\0" + seq(1) + total(1) + data
        iccSeq.push({ seq: bytes[segStart + 12], total: bytes[segStart + 13] });
        iccChunks.push(bytes.subarray(segStart + 14, segStart + payloadLen));
      }
      pos += segLen;
    }
    base.truncated = base.truncated || !foundEoi;
    if (iccChunks.length > 0) {
      // Multi-segment ICC profiles must be reassembled in sequence order, and
      // only when the sequence is complete (1..total, no gaps or duplicates).
      const firstTotal = iccSeq[0]?.total ?? 0;
      const complete =
        iccSeq.length > 0 &&
        firstTotal >= 1 &&
        firstTotal <= 255 &&
        iccSeq.length === firstTotal &&
        iccSeq.every((s) => s.total === firstTotal) &&
        new Set(iccSeq.map((s) => s.seq)).size === firstTotal &&
        iccSeq.some((s) => s.seq === 1);
      if (complete && firstTotal > 1) {
        const ordered = [...iccSeq].sort((a, b) => a.seq - b.seq);
        let off = 0;
        const total = ordered.reduce((acc, s) => acc + iccChunks[iccSeq.indexOf(s)].length, 0);
        const merged = new Uint8Array(Math.min(total, 8 * 1024 * 1024));
        for (const s of ordered) {
          const chunk = iccChunks[iccSeq.indexOf(s)];
          const n = Math.min(chunk.length, merged.length - off);
          merged.set(chunk.subarray(0, n), off);
          off += n;
          if (off >= merged.length) break;
        }
        base.colorSpace = classifyIccBytes(merged.subarray(0, off));
      } else {
        base.colorSpace = classifyIccBytes(iccChunks[0]);
      }
    }
    const os = orientedSize(base.orientation, base.storedW, base.storedH);
    base.width = os.width;
    base.height = os.height;
    return base;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    base.format = 'png';
    base.mime = 'image/png';
    let pos = 8;
    let foundIend = false;
    while (pos + 12 <= bytes.length) {
      const len = u32(bytes, pos, false);
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      const dataStart = pos + 8;
      if (dataStart + len + 4 > bytes.length) {
        base.truncated = true;
        break;
      }
      if (type === 'IHDR' && len >= 9) {
        base.storedW = u32(bytes, dataStart, false);
        base.storedH = u32(bytes, dataStart + 4, false);
        base.bitDepth = bytes[dataStart + 8] || 8;
      } else if (type === 'iCCP') {
        base.hasIcc = true;
        // The iCCP chunk is zlib-compressed; without inflating we can only use
        // the (spec-mandated, Latin-1) profile name. Classify from the name,
        // not from arbitrary bytes, and let an explicit sRGB chunk win.
        const profName = ascii(bytes, dataStart, Math.min(80, len));
        base.colorSpace = classifyIccBytes(new TextEncoder().encode(profName));
      } else if (type === 'sRGB') {
        base.colorSpace = 'sRGB';
      } else if (type === 'eXIf') {
        const res = parseTiffExif(bytes.subarray(dataStart, dataStart + len), exif);
        base.orientation = res.orientation;
      } else if (type === 'IEND') {
        foundIend = true;
        break;
      }
      pos = dataStart + len + 4;
    }
    base.truncated = base.truncated || !foundIend;
    if (!foundIend && opts.tail) base.truncated = !pngHasIend(opts.tail);
    const os = orientedSize(base.orientation, base.storedW, base.storedH);
    base.width = os.width;
    base.height = os.height;
    return base;
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    base.format = 'webp';
    base.mime = 'image/webp';
    const riffLen = u32(bytes, 4, true) + 8;
    base.truncated = bytes.length < riffLen;
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      const sz = u32(bytes, pos + 4, true);
      const dataStart = pos + 8;
      if (id === 'VP8X' && sz >= 10 && dataStart + 10 <= bytes.length) {
        base.storedW = (bytes[dataStart + 4] | (bytes[dataStart + 5] << 8) | (bytes[dataStart + 6] << 16)) + 1;
        base.storedH = (bytes[dataStart + 7] | (bytes[dataStart + 8] << 8) | (bytes[dataStart + 9] << 16)) + 1;
      } else if (id === 'VP8L' && sz >= 5 && dataStart + 5 <= bytes.length) {
        const b0 = bytes[dataStart + 1];
        const b1 = bytes[dataStart + 2];
        const b2 = bytes[dataStart + 3];
        const b3 = bytes[dataStart + 4];
        base.storedW = (b0 | ((b1 & 0x3f) << 8)) + 1;
        base.storedH = (((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10))) + 1;
      } else if (id === 'VP8 ' && sz >= 10 && dataStart + 10 <= bytes.length) {
        base.storedW = u16(bytes, dataStart + 6, true) & 0x3fff;
        base.storedH = u16(bytes, dataStart + 8, true) & 0x3fff;
      } else if (id === 'EXIF' && dataStart + sz <= bytes.length) {
        const res = parseTiffExif(bytes.subarray(dataStart, dataStart + sz), exif);
        base.orientation = res.orientation;
      }
      pos = dataStart + sz + (sz & 1);
    }
    const os = orientedSize(base.orientation, base.storedW, base.storedH);
    base.width = os.width;
    base.height = os.height;
    return base;
  }

  // TIFF: II*\0 or MM\0*
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 42 && bytes[3] === 0) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 42)
  ) {
    base.format = 'tiff';
    base.mime = 'image/tiff';
    const res = parseTiffExif(bytes, exif);
    base.orientation = res.orientation;
    base.storedW = res.storedW ?? 0;
    base.storedH = res.storedH ?? 0;
    base.bitDepth = res.bitDepth ?? 8;
    const os = orientedSize(base.orientation, base.storedW, base.storedH);
    base.width = os.width;
    base.height = os.height;
    return base;
  }

  // HEIC / HEIF (ISO Base Media File Format: [4-byte box size] "ftyp" [major_brand])
  if (bytes.length >= 16 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    const heicBrands = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);
    if (heicBrands.has(brand) || mime === 'image/heic' || mime === 'image/heif') {
      base.format = 'heic';
      base.mime = brand === 'mif1' || brand === 'msf1' || mime === 'image/heif' ? 'image/heif' : 'image/heic';
      return base;
    }
  }

  return base;
}
export const MAX_IMPORT_PIXELS = 100_000_000;
