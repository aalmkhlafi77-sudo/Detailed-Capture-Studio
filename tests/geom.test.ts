import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyH3,
  applyOrientationRGBA,
  FrameModel,
  fromIndexConvention,
  homographyFromPointsDLT,
  inverseH3,
  mulH3,
  orientedSize,
  toIndexConvention,
  validateHomography,
} from '../src/engine/geom';

test('homography inverse & continuous/index conventions round-trip', () => {
  const H = [1.8, 0.12, 42.5, -0.08, 1.75, 19.2, 0.00015, -0.0001, 1];
  const p = applyH3(H, 120, 80);
  const back = applyH3(inverseH3(H), p.x, p.y);
  assert.ok(Math.hypot(back.x - 120, back.y - 80) < 1e-6);

  const idx = toIndexConvention(H);
  const backCont = fromIndexConvention(idx);
  const p2 = applyH3(backCont, 120, 80);
  assert.ok(Math.hypot(p2.x - p.x, p2.y - p.y) < 1e-6);
});

test('normalized DLT + Gauss-Newton solves projective warp accurately', () => {
  const trueH = [0.42, 0.03, 180, -0.02, 0.44, 120, 0.00004, -0.00002, 1];
  const src = [
    { x: 0, y: 0 },
    { x: 800, y: 0 },
    { x: 800, y: 600 },
    { x: 0, y: 600 },
    { x: 400, y: 300 },
    { x: 200, y: 450 },
  ];
  const dst = src.map((p) => applyH3(trueH, p.x, p.y));
  const fit = homographyFromPointsDLT(src, dst);
  assert.equal(fit.ok, true);
  assert.ok(fit.rms < 1e-4, `Expected near-zero RMS, got ${fit.rms}`);

  const check = validateHomography(fit.H, 800, 600);
  assert.equal(check.ok, true);
  assert.ok(check.scale > 2.1 && check.scale < 2.6);
});

test('validateHomography rejects mirrored and folded transforms', () => {
  const mirrored = [-0.5, 0, 500, 0, 0.5, 100, 0, 0, 1];
  assert.equal(validateHomography(mirrored, 400, 300).reason, 'mirrored');

  const folded = [1, 0, 0, 0, 1, 0, 0.02, 0.02, 1];
  const res = validateHomography(folded, 400, 300);
  assert.equal(res.ok, false);
});

test('applyOrientationRGBA preserves pixel dimensions and corners for EXIF orientation 6 (90 CW)', () => {
  const w = 3;
  const h = 2;
  // Row 0: [R, G, B], Row 1: [Y, C, M]
  const src = new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
    255, 255, 0, 255, 0, 255, 255, 255, 255, 0, 255, 255,
  ]);
  const sz = orientedSize(6, w, h);
  assert.deepEqual(sz, { width: 2, height: 3 });

  const out = applyOrientationRGBA(src, w, h, 6);
  assert.equal(out.width, 2);
  assert.equal(out.height, 3);
  // Top-right of rotated image (x=1, y=0) came from top-left (0,0) = Red
  const trIdx = (0 * 2 + 1) * 4;
  assert.equal(out.data[trIdx], 255);
  assert.equal(out.data[trIdx + 1], 0);

  const fm = new FrameModel(800, 600, mulH3([0.5, 0, 10, 0, 0.5, 20, 0, 0, 1], [1, 0, 0, 0, 1, 0, 0, 0, 1]));
  const fp = fm.footprint();
  assert.equal(fp.length, 4);
});
