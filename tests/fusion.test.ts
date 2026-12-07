import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectFusionPoint } from '../src/engine/fusion';
import type { FrameRecord, FusionManifest } from '../src/types/project';

function makeManifest(): FusionManifest {
  // 200x100 output, seam grid 4x2 (seamScale 50), label 1 in the right half.
  const labelGrid = [0, 0, 1, 1, 0, 0, 1, 1];
  return {
    runId: 'run_t',
    createdAt: '2026-01-01T00:00:00.000Z',
    width: 200,
    height: 100,
    overviewWidth: 100,
    overviewHeight: 50,
    scale: 2,
    scaleX: 2,
    scaleY: 2,
    tileSize: 256,
    maxLevel: 1,
    tileFormat: 'png',
    seamScale: 50,
    seamW: 4,
    seamH: 2,
    labelGrid,
    detailGrid: labelGrid.map((l) => (l === 0 ? 1 : 2.5)),
    frames: [
      {
        label: 0,
        id: 'overview',
        name: 'overview.jpg',
        H: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        k1: 0,
        width: 100,
        height: 50,
        areaFrac: 1,
        scale: 1,
        sharpSigma: 1,
      },
      {
        label: 1,
        id: 'frm_c1',
        name: 'closeup.jpg',
        // closeup frame px -> output px: 2x scale, no offset
        H: [2, 0, 0, 0, 2, 0, 0, 0, 1],
        k1: 0,
        width: 100,
        height: 50,
        areaFrac: 0.5,
        scale: 2,
        sharpSigma: 0.8,
      },
    ],
    provenance: {},
    stats: { outputMP: 0.02, overviewMP: 0.005, estimatedDetailMP: 0.01, closeupAreaFrac: 0.5, framesUsed: 1, blocksTotal: 1, elapsedMs: 1, engine: 'test' },
    inputHash: 't',
    stale: false,
  };
}

function makeFrames(): FrameRecord[] {
  return [
    {
      id: 'frm_c1',
      role: 'closeup',
      name: 'closeup.jpg',
      addedAt: '',
      blobKey: 'k',
      meta: { format: 'jpeg', mime: 'image/jpeg', fileSize: 1, storedW: 100, storedH: 50, width: 100, height: 50, bitDepth: 8, orientation: 1, colorSpace: 'sRGB', hasIcc: false, truncated: false, exif: {} },
      included: true,
      manualPoints: [],
      reg: { status: 'verified', H: [2, 0, 0, 0, 2, 0, 0, 0, 1], reasons: [], warnings: [] },
    },
  ];
}

test('inspectFusionPoint reports overview fallback where label is 0', () => {
  const m = makeManifest();
  const r = inspectFusionPoint(m, makeFrames(), 25, 25); // left half -> label 0
  assert.equal(r.label, 0);
  assert.equal(r.isOverviewOnly, true);
  // The overview itself is the "used" source when label === 0.
  assert.equal(r.source!.id, 'overview');
  assert.deepEqual(r.canvas, { x: 12.5, y: 12.5 });
});

test('inspectFusionPoint resolves the close-up source where label is 1', () => {
  const m = makeManifest();
  const r = inspectFusionPoint(m, makeFrames(), 150, 50); // right half -> label 1
  assert.equal(r.label, 1);
  assert.equal(r.isOverviewOnly, false);
  assert.ok(r.source);
  assert.equal(r.source!.id, 'frm_c1');
  assert.equal(r.source!.name, 'closeup.jpg');
  assert.equal(r.source!.status, 'verified');
  assert.ok(Math.abs(r.source!.scale - 0.5) < 1e-6, `scaleAt returns frame px per output px (1/2), got ${r.source!.scale}`);
  // Output (150,50) -> canvas (75,25) -> closeup frame px (37.5,12.5) via H^-1.
  assert.ok(Math.abs(r.source!.fx - 37.5) < 1e-6);
  assert.ok(Math.abs(r.source!.fy - 12.5) < 1e-6);
  // The used source must also appear among candidates, marked used.
  const cand = r.candidates.find((c) => c.id === 'frm_c1');
  assert.ok(cand);
  assert.equal(cand!.used, true);
});

test('inspectFusionPoint lists all covering frames as candidates', () => {
  const m = makeManifest();
  const r = inspectFusionPoint(m, makeFrames(), 150, 50);
  // Both overview (identity) and closeup cover this output point.
  assert.ok(r.candidates.some((c) => c.id === 'overview'));
  assert.ok(r.candidates.some((c) => c.id === 'frm_c1'));
});

test('inspectFusionPoint clamps out-of-range coordinates to the grid', () => {
  const m = makeManifest();
  const r = inspectFusionPoint(m, makeFrames(), 99999, -50);
  assert.ok(r.label >= 0 && r.label <= 1);
});
