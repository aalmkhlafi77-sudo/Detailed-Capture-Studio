import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQualityRGBA, selectKth } from '../src/engine/quality';

test('selectKth returns exactly the k-th smallest element (identical to sorting)', () => {
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let trial = 0; trial < 200; trial++) {
    const n = 1 + Math.floor(rnd() * 500);
    const arr = new Float64Array(n);
    for (let i = 0; i < n; i++) arr[i] = Math.round(rnd() * 1000) / 10;
    const k = Math.floor(rnd() * n);
    const copy = Float64Array.from(arr);
    selectKth(arr, k);
    const sorted = Float64Array.from(copy).sort();
    assert.equal(arr[k], sorted[k], `trial ${trial} k=${k}`);
    // Partition invariant: everything before k is <= arr[k], after is >=.
    for (let i = 0; i < k; i++) assert.ok(arr[i] <= arr[k] + 1e-12);
    for (let i = k + 1; i < n; i++) assert.ok(arr[i] >= arr[k] - 1e-12);
  }
});

test('selectKth handles edge cases (empty-ish, single, all-equal, sorted input)', () => {
  const single = new Float64Array([42]);
  selectKth(single, 0);
  assert.equal(single[0], 42);

  const equal = new Float64Array(100).fill(7);
  selectKth(equal, 99);
  assert.equal(equal[99], 7);

  const sorted = new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  selectKth(sorted, 9);
  assert.equal(sorted[9], 10);
  selectKth(sorted, 0);
  assert.equal(sorted[0], 1);
});

test('analyzeQualityRGBA still produces sane sharp/blur separation after the quickselect change', () => {
  // Deterministic textured pattern vs. the same pattern heavily blurred.
  const make = (blur: number) => {
    const w = 160;
    const h = 120;
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        g[y * w + x] = ((x * 7 + y * 13) % 23 < 11 ? 30 : 220) + (blur === 0 ? ((x * y) % 5) * 8 : 0);
      }
    }
    // cheap box blur passes
    let cur = g;
    for (let p = 0; p < blur; p++) {
      const next = new Float32Array(w * h);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          next[y * w + x] = (cur[(y - 1) * w + x] + cur[(y + 1) * w + x] + cur[y * w + x - 1] + cur[y * w + x + 1] + cur[y * w + x] * 2) / 6;
        }
      }
      cur = next;
    }
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = Math.max(0, Math.min(255, Math.round(cur[i])));
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  };
  const sharp = analyzeQualityRGBA(make(0), 160, 120);
  const blurry = analyzeQualityRGBA(make(14), 160, 120);
  assert.ok(sharp.sharpSigma > 0, 'sharp frame must be measurable');
  assert.ok(sharp.sharpSigma < blurry.sharpSigma, `sharp ${sharp.sharpSigma} should be < blurry ${blurry.sharpSigma}`);
  assert.ok(sharp.texturedFrac > 0.5);
  // sigmaMap integrity invariant used by the worker's quality reuse check.
  assert.equal(sharp.sigmaMap.length, sharp.gw * sharp.gh);
});
