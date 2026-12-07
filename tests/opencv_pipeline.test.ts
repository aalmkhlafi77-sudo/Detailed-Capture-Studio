import test from 'node:test';
import assert from 'node:assert/strict';
import { getOpenCV } from '../src/engine/opencvLoader';
import { analyzeQualityRGBA } from '../src/engine/quality';
import { computeCoverageReport, extractOrbFeatures, runRegistrationPipeline, type DecodedFrameInput } from '../src/engine/registrar';

/** Deterministic high-contrast multi-scale textured raster for real OpenCV ORB testing in Node. */
function sampleMasterScene(nx: number, ny: number): [number, number, number] {
  let acc = 128;
  for (let k = 1; k <= 5; k++) {
    const f = k * 7.3;
    const v = Math.sin(nx * f + ny * (k * 3.1)) + Math.cos(ny * (f * 1.17) - nx * (k * 2.7));
    if (v > 0.55) acc += 28;
    else if (v < -0.65) acc -= 24;
  }
  const lum = Math.max(12, Math.min(242, Math.round(acc)));
  return [
    lum,
    Math.max(10, Math.min(245, Math.round(lum * 0.92 + 12 * nx))),
    Math.max(10, Math.min(245, Math.round(lum * 0.85 + 22 * ny))),
  ];
}

function renderTestPattern(
  w: number,
  h: number,
  cropRect?: { x: number; y: number; w: number; h: number },
  aaSamples = 1
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const ox0 = cropRect ? cropRect.x : 0;
  const oy0 = cropRect ? cropRect.y : 0;
  const cw = cropRect ? cropRect.w : 1;
  const ch = cropRect ? cropRect.h : 1;
  const invN = 1 / (aaSamples * aaSamples);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < aaSamples; sy++) {
        const ny = oy0 + ((y + (sy + 0.5) / aaSamples) / h) * ch;
        for (let sx = 0; sx < aaSamples; sx++) {
          const nx = ox0 + ((x + (sx + 0.5) / aaSamples) / w) * cw;
          const [sr, sg, sb] = sampleMasterScene(nx, ny);
          r += sr;
          g += sg;
          b += sb;
        }
      }
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.round(r * invN);
      rgba[idx + 1] = Math.round(g * invN);
      rgba[idx + 2] = Math.round(b * invN);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

test('OpenCV.js WASM loads and registers genuine close-up while rejecting mismatched frame', async () => {
  const cv = await getOpenCV();
  assert.ok(cv.ORB, 'cv.ORB must be present in OpenCV.js');

  const ovW = 600;
  const ovH = 400;
  // Supersampled overview mimics a true wide-angle optical capture with downsampled fine texture
  const ovRgba = renderTestPattern(ovW, ovH, undefined, 3);
  const ovInput: DecodedFrameInput = {
    id: 'ov',
    name: 'overview.png',
    rgba: ovRgba,
    width: ovW,
    height: ovH,
    quality: analyzeQualityRGBA(ovRgba, ovW, ovH),
    included: true,
    manualPoints: [],
  };

  // True 2.3x close-up crop of [0.15..0.60, 0.20..0.65]
  const clW = 620;
  const clH = 420;
  const clRgba = renderTestPattern(clW, clH, { x: 0.15, y: 0.2, w: 0.45, h: 0.45 }, 1);
  const goodInput: DecodedFrameInput = {
    id: 'c1',
    name: 'closeup_good.png',
    rgba: clRgba,
    width: clW,
    height: clH,
    quality: analyzeQualityRGBA(clRgba, clW, clH),
    included: true,
    manualPoints: [],
  };

  // Flat uniform / unmatchable frame -> must be rejected cleanly
  const badRgba = new Uint8ClampedArray(300 * 200 * 4).fill(140);
  for (let i = 3; i < badRgba.length; i += 4) badRgba[i] = 255;
  const badInput: DecodedFrameInput = {
    id: 'c2',
    name: 'blank_bad.png',
    rgba: badRgba,
    width: 300,
    height: 200,
    quality: analyzeQualityRGBA(badRgba, 300, 200),
    included: true,
    manualPoints: [],
  };

  const { registrations } = await runRegistrationPipeline(ovInput, [goodInput, badInput]);
  assert.equal(registrations.c1.status, 'verified', `Expected verified, got ${registrations.c1.status} (${registrations.c1.reasons.join(',')})`);
  assert.ok((registrations.c1.nInliers ?? 0) >= 14);
  assert.ok((registrations.c1.scale ?? 0) > 1.8);
  assert.equal(registrations.c2.status, 'rejected');

  const cov = computeCoverageReport(ovW, ovH, ovInput.quality, [
    {
      id: 'c1',
      role: 'closeup',
      name: 'closeup_good.png',
      addedAt: '',
      blobKey: 'k1',
      meta: { format: 'png', mime: 'image/png', fileSize: 100, storedW: clW, storedH: clH, width: clW, height: clH, bitDepth: 8, orientation: 1, colorSpace: 'sRGB', hasIcc: false, truncated: false, exif: {} },
      quality: goodInput.quality,
      included: true,
      manualPoints: [],
      reg: registrations.c1,
    },
  ]);
  assert.ok(cov.coveredFrac > 0.12);
  assert.ok(cov.gaps.length >= 1);
});

test('ORB pyramid releases its allocated destination when native resize fails', async (t) => {
  const cv = await getOpenCV();
  let destination: { isDeleted(): boolean } | undefined;
  t.mock.method(cv, 'resize', (_source: unknown, output: { isDeleted(): boolean }) => {
    destination = output;
    throw new Error('native resize failure');
  });
  await assert.rejects(extractOrbFeatures(renderTestPattern(1_024, 96), 1_024, 96, 1_024, 600), /native resize failure/);
  assert.equal(destination?.isDeleted(), true);
});
