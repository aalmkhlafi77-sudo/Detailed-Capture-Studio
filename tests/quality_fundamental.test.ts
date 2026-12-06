import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateParallax } from '../src/engine/fundamental';
import { applyH3 } from '../src/engine/geom';
import { analyzeQualityRGBA, detailGain, sharpFactor } from '../src/engine/quality';

function makeCheckerboard(w: number, h: number, cell: number, blurPasses = 0): Uint8ClampedArray {
  let gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dark = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
      gray[y * w + x] = dark ? 35 : 220;
    }
  }
  for (let p = 0; p < blurPasses; p++) {
    const next = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        next[y * w + x] =
          (gray[(y - 1) * w + x] +
            gray[(y + 1) * w + x] +
            gray[y * w + x - 1] +
            gray[y * w + x + 1] +
            gray[y * w + x] * 2) /
          6;
      }
    }
    gray = next;
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, Math.min(255, Math.round(gray[i])));
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

test('analyzeQualityRGBA distinguishes sharp vs heavily blurred frames', () => {
  const sharp = analyzeQualityRGBA(makeCheckerboard(320, 240, 12, 0), 320, 240);
  const blurry = analyzeQualityRGBA(makeCheckerboard(320, 240, 12, 18), 320, 240);

  assert.ok(sharp.texturedFrac > 0.7);
  assert.ok(sharp.sharpSigma > 0 && sharp.sharpSigma < blurry.sharpSigma);
  assert.ok(sharpFactor(sharp.sharpSigma) > sharpFactor(blurry.sharpSigma));
  assert.ok(detailGain(2.5, sharp.sharpSigma, 1.0) > detailGain(2.5, blurry.sharpSigma, 1.0));
});

test('evaluateParallax confirms pure planar correspondences', () => {
  const H = [1.4, 0.05, 50, -0.04, 1.4, 40, 0.0001, 0, 1];
  const ptsA = [];
  const ptsB = [];
  for (let i = 0; i < 40; i++) {
    const p = { x: 40 + (i % 8) * 60, y: 30 + Math.floor(i / 8) * 50 };
    ptsA.push(p);
    ptsB.push(applyH3(H, p.x, p.y));
  }
  const res = evaluateParallax(ptsA, ptsB, H, 3.0);
  assert.equal(res.planarRatio, 1.0);
  assert.equal(res.offPlaneA.length, 0);
});
