import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImageMetadata } from '../src/engine/exif';

// Minimal PNG with IHDR (2x2, 8-bit) + IEND.
const PNG_2x2 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x26, 0x58, 0x42,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

test('large-file mode: header-only parse + separate tail detects a valid PNG trailer', () => {
  // Simulate a big file: head buffer without IEND, tail buffer with IEND.
  const head = PNG_2x2.slice(0, 33); // through IHDR incl. CRC, no IEND
  const tail = PNG_2x2.slice(PNG_2x2.length - 12); // IEND chunk
  const m = parseImageMetadata(head, 'image/png', { tail });
  assert.equal(m.format, 'png');
  assert.equal(m.width, 2);
  assert.equal(m.height, 2);
  assert.equal(m.truncated, false, 'IEND found in the separately-read tail');
});

test('large-file mode: truncated PNG stays flagged when the tail has no IEND', () => {
  const head = PNG_2x2.slice(0, 33);
  const tail = new Uint8Array(64).fill(0x41);
  const m = parseImageMetadata(head, 'image/png', { tail });
  assert.equal(m.truncated, true);
});

test('large-file mode: JPEG EOI beyond the head buffer is found in the tail', () => {
  // Minimal JPEG: SOI + APP0 + SOS header, then (in a "big file") far away the EOI.
  const soi = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sos = [0xff, 0xda, 0x00, 0x02];
  const head = new Uint8Array([...soi, ...sos, 1, 2, 3, 4]);
  const tail = new Uint8Array(100);
  tail[98] = 0xff;
  tail[99] = 0xd9;
  const m = parseImageMetadata(head, 'image/jpeg', { tail });
  assert.equal(m.format, 'jpeg');
  assert.equal(m.truncated, false);
});

test('JPEG without any EOI (truncated scan) is flagged', () => {
  const soi = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sos = [0xff, 0xda, 0x00, 0x02];
  const head = new Uint8Array([...soi, ...sos, 1, 2, 3]);
  const m = parseImageMetadata(head, 'image/jpeg', { tail: new Uint8Array(64) });
  assert.equal(m.truncated, true);
});

/** Builds a JPEG with an APP2 ICC_PROFILE split across two ordered segments. */
function jpegWithSplitIcc(profilePart1: string, profilePart2: string): Uint8Array {
  const seg = (seq: number, total: number, data: Uint8Array) => {
    const payload = new TextEncoder().encode('ICC_PROFILE\0');
    const body = new Uint8Array(payload.length + 2 + data.length);
    body.set(payload, 0);
    body[payload.length] = seq;
    body[payload.length + 1] = total;
    body.set(data, payload.length + 2);
    return [0xff, 0xe2, ((body.length + 2) >> 8) & 0xff, (body.length + 2) & 0xff, ...body];
  };
  const p1 = new TextEncoder().encode(profilePart1);
  const p2 = new TextEncoder().encode(profilePart2);
  const soi = [0xff, 0xd8];
  const eoi = [0xff, 0xd9];
  return new Uint8Array([soi, seg(1, 2, p1), seg(2, 2, p2), eoi].flat());
}

test('multi-segment JPEG ICC profiles are reassembled in order before classification', () => {
  // 'sRGB' description lives only in the SECOND segment.
  const jpg = jpegWithSplitIcc('Lavender nonsense padding........', 'xx sRGB IEC61966-2.1 profileyy');
  const m = parseImageMetadata(jpg, 'image/jpeg');
  assert.equal(m.hasIcc, true);
  assert.equal(m.colorSpace, 'sRGB', 'classification must use the reassembled profile, not just the first chunk');
});

test('incomplete multi-segment ICC sequence falls back safely without crashing', () => {
  const seg = (seq: number, total: number, data: string) => {
    const payload = new TextEncoder().encode('ICC_PROFILE\0');
    const d = new TextEncoder().encode(data);
    const body = new Uint8Array(payload.length + 2 + d.length);
    body.set(payload, 0);
    body[payload.length] = seq;
    body[payload.length + 1] = total;
    body.set(d, payload.length + 2);
    return [0xff, 0xe2, ((body.length + 2) >> 8) & 0xff, (body.length + 2) & 0xff, ...body];
  };
  // seq 2 of 3 only -> incomplete; must not throw and must not claim sRGB.
  const jpg = new Uint8Array([0xff, 0xd8, ...seg(2, 3, 'sRGB'), 0xff, 0xd9]);
  const m = parseImageMetadata(jpg, 'image/jpeg');
  assert.equal(m.hasIcc, true);
  assert.notEqual(m.colorSpace, 'Display P3');
});

test('PNG with an explicit sRGB chunk is classified sRGB regardless of iCCP name', () => {
  // IHDR + sRGB chunk + IEND
  const ihdr = PNG_2x2.slice(8, 8 + 25); // length+IHDR+data+crc
  const srgb = new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x73, 0x52, 0x47, 0x42, 0x00, 0x9e, 0xce, 0x6c, 0x0c]);
  const iend = PNG_2x2.slice(PNG_2x2.length - 12);
  const png = new Uint8Array([...PNG_2x2.slice(0, 8), ...ihdr, ...srgb, ...iend]);
  const m = parseImageMetadata(png, 'image/png');
  assert.equal(m.format, 'png');
  assert.equal(m.colorSpace, 'sRGB');
  assert.equal(m.truncated, false);
});
