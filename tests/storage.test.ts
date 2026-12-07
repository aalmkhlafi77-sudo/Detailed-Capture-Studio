import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { deleteBlob, getBlob, listStorageEntries, putBlob } from '../src/storage/opfs';
import {
  computeInputHash,
  commitFusionResultAtomic,
  deleteProjectCascade,
  getProject,
  listProjects,
  saveProject,
} from '../src/storage/projectDb';
import type { FusionManifest, ProjectRecord } from '../src/types/project';

function makeProject(id: string, frames: ProjectRecord['frames']): ProjectRecord {
  return {
    id,
    name: `P ${id}`,
    description: '',
    category: 'custom',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    status: 'draft',
    frames,
    edits: { rot90: 0, flipH: false, flipV: false, angle: 0, color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 }, overrides: [] },
    measurements: [],
    referencePoints: [],
    settings: { preset: 'balanced', tileSize: 512, concurrency: 2, maxScale: 6, maxOutputMP: 64, previewQuality: 'high' },
    storageBytes: 0,
  };
}

function makeFrame(id: string, status = 'pending'): ProjectRecord['frames'][number] {
  return {
    id,
    role: 'closeup',
    name: `${id}.jpg`,
    addedAt: '2026-01-01T00:00:00.000Z',
    blobKey: `projects/p1/frames/${id}.jpg`,
    meta: { format: 'jpeg', mime: 'image/jpeg', fileSize: 10, storedW: 10, storedH: 10, width: 10, height: 10, bitDepth: 8, orientation: 1, colorSpace: 'sRGB', hasIcc: false, truncated: false, exif: {} },
    included: true,
    manualPoints: [],
    reg: { status: status as never, reasons: [], warnings: [] },
  };
}

test('opfs fallback: put/get/list/delete round-trip through the IndexedDB backend', async () => {
  await putBlob('projects/px/frames/a.jpg', new Blob([new Uint8Array([1, 2, 3])]));
  const got = await getBlob('projects/px/frames/a.jpg');
  assert.ok(got);
  assert.equal(got!.size, 3);
  const entries = await listStorageEntries('projects/px');
  assert.ok(entries.some((e) => e.key === 'projects/px/frames/a.jpg' && e.size === 3));
  await deleteBlob('projects/px/frames/a.jpg');
  assert.equal(await getBlob('projects/px/frames/a.jpg'), null);
});

test('projectDb: save/get/list and cascade delete', async () => {
  const p = makeProject('proj_test_1', [makeFrame('f1')]);
  const saved = await saveProject(p);
  assert.equal(saved.id, 'proj_test_1');
  assert.ok(saved.updatedAt >= p.updatedAt);
  const loaded = await getProject('proj_test_1');
  assert.ok(loaded);
  assert.equal(loaded!.frames.length, 1);
  assert.ok((await listProjects()).some((x) => x.id === 'proj_test_1'));
  await putBlob('projects/proj_test_1/frames/f1.jpg', new Blob([new Uint8Array([1])]));
  await deleteProjectCascade('proj_test_1');
  assert.equal(await getProject('proj_test_1'), null);
  assert.equal((await listStorageEntries('projects/proj_test_1')).length, 0, 'blobs must be cascaded away');
});

test('computeInputHash changes when inputs change (staleness detection)', () => {
  const f1 = makeFrame('f1', 'verified');
  const s1 = { preset: 'balanced', tileSize: 512, concurrency: 2, maxScale: 6, maxOutputMP: 64, previewQuality: 'high' } as const;
  const h1 = computeInputHash([f1], [], s1);
  const h2 = computeInputHash([{ ...f1, reg: { ...f1.reg!, status: 'rejected' } }], [], s1);
  assert.notEqual(h1, h2);
  const h3 = computeInputHash([f1], [], { ...s1, maxScale: 8 });
  assert.notEqual(h1, h3);
});

test('saveProject marks an existing fusion result stale when the input hash changes', async () => {
  const f1 = makeFrame('f1', 'verified');
  const p = makeProject('proj_test_2', [f1]);
  const manifest: FusionManifest = {
    runId: 'run1',
    createdAt: '2026-01-01T00:00:00.000Z',
    width: 100,
    height: 100,
    overviewWidth: 100,
    overviewHeight: 100,
    scale: 2,
    scaleX: 2,
    scaleY: 2,
    tileSize: 512,
    maxLevel: 1,
    tileFormat: 'png',
    seamScale: 10,
    seamW: 10,
    seamH: 10,
    labelGrid: new Array(100).fill(0),
    detailGrid: new Array(100).fill(1),
    frames: [],
    provenance: {},
    stats: { outputMP: 0.01, overviewMP: 0.01, estimatedDetailMP: 0.01, closeupAreaFrac: 0, framesUsed: 0, blocksTotal: 0, elapsedMs: 0, engine: 'test' },
    inputHash: 'deadbeef',
    stale: false,
  };
  const withResult: ProjectRecord = { ...p, status: 'fused', result: manifest };
  const saved1 = await saveProject(withResult);
  assert.equal(saved1.result!.stale, true, 'mismatched inputHash must mark result stale');

  const matching = { ...manifest, inputHash: computeInputHash(withResult.frames, [], withResult.settings) };
  const saved2 = await saveProject({ ...withResult, result: matching });
  assert.equal(saved2.result!.stale, false);
});

test('commitFusionResultAtomic writes all tiles before the pointer and prunes the old run', async () => {
  const f1 = makeFrame('f1', 'verified');
  const p = makeProject('proj_test_3', [f1]);
  const oldManifest: FusionManifest = {
    runId: 'run_old',
    createdAt: '2026-01-01T00:00:00.000Z',
    width: 64, height: 64, overviewWidth: 32, overviewHeight: 32,
    scale: 2, scaleX: 2, scaleY: 2, tileSize: 64, maxLevel: 0, tileFormat: 'png',
    seamScale: 8, seamW: 8, seamH: 8,
    labelGrid: new Array(64).fill(0), detailGrid: new Array(64).fill(1),
    frames: [], provenance: {},
    stats: { outputMP: 0, overviewMP: 0, estimatedDetailMP: 0, closeupAreaFrac: 0, framesUsed: 1, blocksTotal: 1, elapsedMs: 1, engine: 'test' },
    inputHash: 'x', stale: false,
  };
  await putBlob('projects/proj_test_3/runs/run_old/tiles/0/0_0', new Blob([new Uint8Array([9])]));
  const base: ProjectRecord = { ...p, status: 'fused', result: oldManifest };

  const newManifest: FusionManifest = { ...oldManifest, runId: 'run_new', inputHash: computeInputHash(base.frames, [], base.settings) };
  const tiles = [
    { key: '0/0_0', blob: new Blob([new Uint8Array([1])]) },
    { key: '0/1_0', blob: new Blob([new Uint8Array([2])]) },
  ];
  const committed = await commitFusionResultAtomic(base, newManifest, tiles);
  assert.equal(committed.result!.runId, 'run_new');
  assert.equal(committed.status, 'fused');
  assert.ok(await getBlob('projects/proj_test_3/runs/run_new/tiles/0/0_0'));
  assert.ok(await getBlob('projects/proj_test_3/runs/run_new/tiles/0/1_0'));
  // Old run pruned only after the new one was committed.
  assert.equal(await getBlob('projects/proj_test_3/runs/run_old/tiles/0/0_0'), null);
});

test('opfs putBlob with verify:true confirms non-empty readback matching written bytes', async () => {
  const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  await putBlob('projects/proj_verify/frames/verified.jpg', new Blob([payload], { type: 'image/jpeg' }), {
    strict: true,
    verify: true,
  });
  const readBack = await getBlob('projects/proj_verify/frames/verified.jpg');
  assert.ok(readBack);
  assert.equal(readBack!.size, payload.length);
  const readBytes = new Uint8Array(await readBack!.arrayBuffer());
  assert.deepEqual(Array.from(readBytes), Array.from(payload));
  await deleteBlob('projects/proj_verify/frames/verified.jpg');
});

