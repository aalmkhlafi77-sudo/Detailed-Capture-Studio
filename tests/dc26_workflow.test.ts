import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  determineActiveWorkflowStage,
  evaluateWorkflow,
  isCoverageExplicitlyAccepted,
  patchProjectWorkflow,
} from '../src/utils/workflowEngine';
import { getProject, saveProject } from '../src/storage/projectDb';
import type { CoverageReport, FusionManifest, ProjectRecord } from '../src/types/project';

function makeBaseProject(): ProjectRecord {
  return {
    id: 'proj_wf_1',
    name: 'Workflow Test',
    description: '',
    category: 'carpet',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    status: 'draft',
    frames: [
      {
        id: 'ov_1',
        role: 'overview',
        name: 'overview.jpg',
        addedAt: '2026-01-01T00:00:00.000Z',
        blobKey: 'projects/proj_wf_1/frames/ov_1.jpg',
        meta: {
          format: 'jpeg',
          mime: 'image/jpeg',
          fileSize: 1024,
          storedW: 1200,
          storedH: 900,
          width: 1200,
          height: 900,
          bitDepth: 8,
          orientation: 1,
          colorSpace: 'sRGB',
          hasIcc: false,
          truncated: false,
          exif: {},
        },
        included: true,
        manualPoints: [],
      },
    ],
    edits: {
      rot90: 0,
      flipH: false,
      flipV: false,
      angle: 0,
      color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
      overrides: [],
    },
    measurements: [],
    referencePoints: [],
    settings: { preset: 'balanced', tileSize: 512, concurrency: 2, maxScale: 6, maxOutputMP: 64, previewQuality: 'high' },
    storageBytes: 0,
  };
}

function makeCloseup(id: string, status: 'pending' | 'verified' | 'uncertain' | 'rejected' | 'manual'): ProjectRecord['frames'][number] {
  return {
    id,
    role: 'closeup',
    name: `${id}.jpg`,
    addedAt: '2026-01-01T00:00:00.000Z',
    blobKey: `projects/proj_wf_1/frames/${id}.jpg`,
    meta: {
      format: 'jpeg',
      mime: 'image/jpeg',
      fileSize: 1024,
      storedW: 800,
      storedH: 600,
      width: 800,
      height: 600,
      bitDepth: 8,
      orientation: 1,
      colorSpace: 'sRGB',
      hasIcc: false,
      truncated: false,
      exif: {},
    },
    included: true,
    manualPoints: [],
    reg: { status, reasons: [], warnings: [], effGain: 2.4 },
  };
}

function makeCoverage(withGap: boolean, stamp = '2026-01-01T01:00:00.000Z'): CoverageReport {
  return {
    gridW: 10,
    gridH: 10,
    cellPx: 100,
    coveredFrac: withGap ? 0.65 : 1,
    meanGain: 2.2,
    medianGainCovered: 2.3,
    p80GainCovered: 2.5,
    maxGain: 2.8,
    ge15: 0.8,
    ge20: 0.7,
    ge30: 0,
    ge40: 0,
    gaps: withGap ? [{ x: 100, y: 100, w: 200, h: 200, areaFrac: 0.1, cx: 200, cy: 200, suggestSize: 200 }] : [],
    gainGrid: new Array(100).fill(2),
    sourceGrid: new Array(100).fill(0),
    updatedAt: stamp,
  };
}

test('evaluateWorkflow enforces prerequisites, uncertain-frame gating, and Stage 4 explicit gap acceptance', () => {
  const base = makeBaseProject();
  assert.equal(determineActiveWorkflowStage(base), 'capture');

  // Adding only an uncertain closeup must NOT unlock Stage 4 or mark Stage 3 complete
  const uncertainProj: ProjectRecord = { ...base, frames: [...base.frames, makeCloseup('c1', 'uncertain')] };
  const evUncertain = evaluateWorkflow(uncertainProj, 'en');
  assert.equal(evUncertain.stages[1].complete, true);
  assert.equal(evUncertain.stages[2].complete, false);
  assert.equal(evUncertain.stages[2].canProceedNext, false);
  assert.equal(evUncertain.stages[3].canEnter, false);

  // Verified closeup + coverage with gap blocks Stage 4 -> 5 until accepted
  const withGap: ProjectRecord = {
    ...base,
    status: 'registered',
    frames: [...base.frames, makeCloseup('c1', 'verified')],
    coverage: makeCoverage(true, 'stamp_1'),
  };
  const evGap = evaluateWorkflow(withGap, 'en');
  assert.equal(evGap.stages[2].complete, true);
  assert.equal(evGap.stages[3].canEnter, true);
  assert.equal(evGap.stages[3].complete, false);
  assert.equal(evGap.stages[3].canProceedNext, false);
  assert.equal(evGap.stages[4].canEnter, false);

  // Accepting coverage against current report stamp unlocks Stage 5 (fuse)
  const accepted = patchProjectWorkflow(withGap, {
    coverageAccepted: true,
    coverageReportStamp: 'stamp_1',
    activeStage: 'fuse',
  });
  assert.equal(isCoverageExplicitlyAccepted(accepted), true);
  const evAccepted = evaluateWorkflow(accepted, 'en');
  assert.equal(evAccepted.stages[3].complete, true);
  assert.equal(evAccepted.stages[4].canEnter, true);
  assert.equal(determineActiveWorkflowStage(accepted), 'fuse');

  // Recomputed coverage report invalidates prior gap acceptance
  const newReport: ProjectRecord = {
    ...accepted,
    coverage: makeCoverage(true, 'stamp_2'),
  };
  assert.equal(isCoverageExplicitlyAccepted(newReport), false);
  assert.equal(evaluateWorkflow(newReport, 'en').stages[3].complete, false);
});

test('evaluateWorkflow flags needsRerun when unanalyzed closeups arrive and invalidates stale fusion', () => {
  const manifest: FusionManifest = {
    runId: 'r1',
    createdAt: '2026-01-01T02:00:00.000Z',
    width: 2400,
    height: 1800,
    overviewWidth: 1200,
    overviewHeight: 900,
    scale: 2,
    scaleX: 2,
    scaleY: 2,
    tileSize: 512,
    maxLevel: 12,
    tileFormat: 'png',
    seamScale: 10,
    seamW: 10,
    seamH: 10,
    labelGrid: new Array(100).fill(1),
    detailGrid: new Array(100).fill(2),
    frames: [],
    provenance: {},
    stats: { outputMP: 4.3, overviewMP: 1.1, estimatedDetailMP: 4.3, closeupAreaFrac: 0.8, framesUsed: 1, blocksTotal: 4, elapsedMs: 120, engine: 'test' },
    inputHash: 'abc',
    stale: true,
  };
  const proj: ProjectRecord = {
    ...makeBaseProject(),
    status: 'fused',
    frames: [...makeBaseProject().frames, makeCloseup('c1', 'verified'), makeCloseup('c2', 'pending')],
    coverage: makeCoverage(false),
    result: manifest,
  };
  const ev = evaluateWorkflow(proj, 'ar');
  assert.equal(ev.stages[2].needsRerun, true);
  assert.equal(ev.stages[3].needsRerun, true);
  assert.equal(ev.stages[4].complete, false);
  assert.equal(ev.stages[4].needsRerun, true);
  assert.equal(ev.stages[5].canEnter, false);
});

test('projectDb preserves Guided Mode workflow state across save and reload', async () => {
  const proj = patchProjectWorkflow(makeBaseProject(), {
    mode: 'advanced',
    activeStage: 'coverage',
    coverageAccepted: true,
    coverageReportStamp: 'stamp_abc',
  });
  await saveProject(proj);
  const reloaded = await getProject(proj.id);
  assert.ok(reloaded);
  assert.equal(reloaded!.workflow?.mode, 'advanced');
  assert.equal(reloaded!.workflow?.activeStage, 'coverage');
  assert.equal(reloaded!.workflow?.coverageAccepted, true);
  assert.equal(reloaded!.workflow?.coverageReportStamp, 'stamp_abc');
});
