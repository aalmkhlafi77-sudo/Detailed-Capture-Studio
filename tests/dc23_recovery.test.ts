import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEditColorRGBA,
  colorMatrixFromEdits,
  DEFAULT_PROJECT_EDITS,
  makeEditTransform,
  mapCanvasToExportPoint,
  mapExportToCanvasPoint,
} from '../src/engine/edits';
import { parseImageMetadata } from '../src/engine/exif';
import { pickPreviewLevel } from '../src/engine/previewStage';
import { AR_DICT, EN_DICT } from '../src/i18n/translations';

test('parseImageMetadata recognizes HEIC/HEIF ISO BMFF ftyp containers distinctly from unknown', () => {
  const makeFtyp = (brand: string) => {
    const buf = new Uint8Array(24);
    buf[3] = 24;
    buf.set(Buffer.from('ftyp' + brand, 'ascii'), 4);
    return buf;
  };
  assert.equal(parseImageMetadata(makeFtyp('heic')).format, 'heic');
  assert.equal(parseImageMetadata(makeFtyp('mif1')).format, 'heic');
  assert.equal(parseImageMetadata(makeFtyp('msf1')).format, 'heic');

  const randomBin = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);
  assert.equal(parseImageMetadata(randomBin).format, 'unknown');
});

test('pickPreviewLevel never falls back to 1x1 level-0 on multi-tile pyramids', () => {
  const small = pickPreviewLevel({ width: 960, height: 640, maxLevel: 10 }, 1400);
  assert.equal(small.level, 10);
  assert.equal(small.width, 960);
  assert.equal(small.height, 640);

  const med = pickPreviewLevel({ width: 2400, height: 1600, maxLevel: 12 }, 1400);
  assert.ok(med.level > 0, `expected non-zero preview level, got ${med.level}`);
  assert.equal(med.level, 11);
  assert.equal(med.width, 1200);
  assert.equal(med.height, 800);

  const large = pickPreviewLevel({ width: 8000, height: 6000, maxLevel: 13 }, 1400);
  assert.ok(large.level > 0 && large.level < 13);
  assert.ok(Math.max(large.width, large.height) <= 1400);
  assert.ok(Math.max(large.width, large.height) >= 700);
});

test('color adjustments apply parity across all 7 tonal sliders including highlights and shadows', () => {
  const edits = {
    ...DEFAULT_PROJECT_EDITS,
    color: {
      exposure: 0.4,
      contrast: 0.25,
      saturation: 0.2,
      temperature: 0.3,
      tint: -0.15,
      highlights: -0.5,
      shadows: 0.6,
    },
  };
  const T = makeEditTransform(edits, 1000, 800);
  assert.equal(T.hasColor, true);
  const m = colorMatrixFromEdits(edits.color);
  assert.equal(m.length, 12);

  // Warm temperature shifts R > B cleanly and positive shadows brighten dark regions relative to baseline
  const pxBase = new Uint8ClampedArray([50, 50, 50, 255]);
  const TnoShadows = makeEditTransform({ ...edits, color: { ...edits.color, shadows: 0 } }, 1000, 800);
  applyEditColorRGBA(pxBase, TnoShadows);

  const shadowPx = new Uint8ClampedArray([50, 50, 50, 255]);
  applyEditColorRGBA(shadowPx, T);
  assert.ok(shadowPx[0] > pxBase[0], `expected shadows boost (${shadowPx[0]} > ${pxBase[0]})`);
  assert.ok(shadowPx[2] < shadowPx[0], `expected warm shift (${shadowPx[0]} > ${shadowPx[2]})`);

  // Crop + rotate roundtrip preserves coordinate mapping
  const geomT = makeEditTransform(
    {
      ...DEFAULT_PROJECT_EDITS,
      rot90: 3,
      flipV: true,
      crop: { x: 0.2, y: 0.1, w: 0.6, h: 0.7 },
    },
    1000,
    800
  );
  const pt = { x: 450, y: 350 };
  const exp = mapCanvasToExportPoint(pt, 1, 1, geomT);
  const back = mapExportToCanvasPoint(exp, 1, 1, geomT);
  assert.ok(Math.hypot(back.x - pt.x, back.y - pt.y) < 1e-6);
});

test('Arabic and English translation dictionaries share identical keys and non-empty labels', () => {
  const enKeys = Object.keys(EN_DICT).sort();
  const arKeys = Object.keys(AR_DICT).sort();
  assert.deepEqual(arKeys, enKeys);
  for (const k of enKeys) {
    assert.ok(EN_DICT[k as keyof typeof EN_DICT].trim().length > 0, `Empty EN_DICT.${k}`);
    assert.ok(AR_DICT[k as keyof typeof AR_DICT].trim().length > 0, `Empty AR_DICT.${k}`);
  }
});
