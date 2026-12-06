import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEditColorRGBA,
  DEFAULT_PROJECT_EDITS,
  makeEditTransform,
  mapCanvasToExportPoint,
  mapExportToCanvasPoint,
} from '../src/engine/edits';
import { parseImageMetadata, sanitizeFilename } from '../src/engine/exif';
import { computeMeasurement } from '../src/engine/measure';

test('parseImageMetadata extracts PNG IHDR dimensions and detects truncated trailer', () => {
  // Valid minimal PNG header + IHDR (320 x 240, 8-bit) + IEND
  const pngValid = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x01, 0x40, // 320
    0x00, 0x00, 0x00, 0xf0, // 240
    0x08, 0x02, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, // dummy CRC
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);
  const m1 = parseImageMetadata(pngValid);
  assert.equal(m1.format, 'png');
  assert.equal(m1.width, 320);
  assert.equal(m1.height, 240);
  assert.equal(m1.truncated, false);

  const pngTrunc = pngValid.slice(0, pngValid.length - 8);
  const m2 = parseImageMetadata(pngTrunc);
  assert.equal(m2.truncated, true);
});

test('sanitizeFilename strips traversal and illegal path characters', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(sanitizeFilename('rug:01?.jpg'), 'rug_01_.jpg');
});

test('makeEditTransform maps measurement points cleanly across rotation, flip, and crop', () => {
  const edits = {
    ...DEFAULT_PROJECT_EDITS,
    rot90: 1,
    flipH: true,
    crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 },
    color: { ...DEFAULT_PROJECT_EDITS.color, exposure: 1.0 },
  };
  const T = makeEditTransform(edits, 1000, 800);
  assert.equal(T.identity, false);
  assert.equal(T.hasColor, true);

  const orig = { x: 400, y: 300 };
  const exp = mapCanvasToExportPoint(orig, 2, 2, T);
  const back = mapExportToCanvasPoint(exp, 2, 2, T);
  assert.ok(Math.hypot(back.x - orig.x, back.y - orig.y) < 1e-4);

  const rgba = new Uint8ClampedArray([100, 100, 100, 255]);
  applyEditColorRGBA(rgba, T);
  assert.ok(rgba[0] > 120);
});

test('computeMeasurement calculates calibrated unit length and 1-sigma uncertainty', () => {
  const uncal = computeMeasurement(0, 0, 100, 0);
  assert.equal(uncal.calibrated, false);
  assert.equal(uncal.canvasPx, 100);

  const cal = computeMeasurement(
    100, 100, 300, 100,
    { x1: 0, y1: 0, x2: 100, y2: 0, length: 10, unit: 'cm', lengthSigma: 0.2, endpointSigmaPx: 1.0 }
  );
  assert.equal(cal.calibrated, true);
  assert.ok(Math.abs((cal.value ?? 0) - 20) < 1e-6);
  assert.equal(cal.unit, 'cm');
  assert.ok((cal.sigma ?? 0) > 0.3 && (cal.sigma ?? 0) < 2.0);
});
