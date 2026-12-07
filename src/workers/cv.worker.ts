// Dedicated Web Worker running quality analysis, OpenCV ORB registration, coverage, manual DLT & tiled fusion.
import { applyOrientationRGBA, homographyFromPointsDLT, validateHomography } from '../engine/geom';
import { analyzeQualityRGBA } from '../engine/quality';
import { computeCoverageReport, runRegistrationPipeline, type DecodedFrameInput } from '../engine/registrar';
import { runTiledFusion } from '../engine/fusion';
import type {
  FrameQuality,
  FrameRecord,
  FusionSettings,
  ManualPair,
  ProjectRecord,
  SourceOverride,
  WorkerProgress,
} from '../types/project';

export interface WorkerDecodedImage {
  frameId: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export type WorkerRequest =
  | { type: 'cancel'; jobId: string }
  | { type: 'analyzeFrame'; jobId: string; payload: { blob: Blob; orientation: number; fallbackImage?: WorkerDecodedImage } }
  | { type: 'register'; jobId: string; payload: { project: ProjectRecord; blobs: Record<string, Blob>; decodedFallback?: Record<string, WorkerDecodedImage> } }
  | { type: 'manualAlign'; jobId: string; payload: { project: ProjectRecord; frameId: string; points: ManualPair[]; refine: boolean; blobs: Record<string, Blob>; decodedFallback?: Record<string, WorkerDecodedImage> } }
  | { type: 'fuse'; jobId: string; payload: { project: ProjectRecord; blobs: Record<string, Blob>; inputHash: string; decodedFallback?: Record<string, WorkerDecodedImage> } };

const cancelledJobs = new Set<string>();
const activeJobs = new Set<string>();

function postProgress(jobId: string, progress: WorkerProgress): void {
  self.postMessage({ type: 'progress', jobId, progress });
}

function checkAbort(jobId: string): void {
  if (cancelledJobs.has(jobId)) {
    throw new Error('JOB_CANCELLED');
  }
}

/**
 * Reuse a previously stored quality analysis only when it is structurally
 * valid (grid dimensions consistent with its sigma map). A stored result from
 * a different decode/analysis pass is recomputed instead of trusted.
 */
function validQuality(q: FrameQuality | undefined): q is FrameQuality {
  return !!q && q.gw > 0 && q.gh > 0 && q.sigmaMap.length === q.gw * q.gh && Number.isFinite(q.sharpSigma);
}

function qualityFor(
  frame: { quality?: FrameQuality },
  dec: { rgba: Uint8ClampedArray; width: number; height: number }
): FrameQuality {
  return validQuality(frame.quality) ? frame.quality : analyzeQualityRGBA(dec.rgba, dec.width, dec.height);
}

async function decodeBlobOriented(
  blob: Blob,
  orientation: number,
  fallback?: WorkerDecodedImage
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  if (fallback) {
    return { rgba: fallback.rgba, width: fallback.width, height: fallback.height };
  }
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('NEEDS_MAIN_DECODE');
  }
  const bmp = await createImageBitmap(blob, { imageOrientation: 'none' }).catch(() => createImageBitmap(blob));
  try {
    const sw = bmp.width;
    const sh = bmp.height;
    const oc = new OffscreenCanvas(sw, sh);
    const ctx = oc.getContext('2d');
    if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
    ctx.drawImage(bmp, 0, 0);
    const raw = ctx.getImageData(0, 0, sw, sh).data;
    const oriented = applyOrientationRGBA(raw, sw, sh, orientation);
    return { rgba: oriented.data, width: oriented.width, height: oriented.height };
  } finally {
    bmp.close();
  }
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'cancel') {
    if (activeJobs.has(msg.jobId)) cancelledJobs.add(msg.jobId);
    return;
  }

  const { jobId } = msg;
  activeJobs.add(jobId);
  try {
    if (msg.type === 'analyzeFrame') {
      const { blob, orientation, fallbackImage } = msg.payload;
      const dec = await decodeBlobOriented(blob, orientation, fallbackImage);
      const quality = analyzeQualityRGBA(dec.rgba, dec.width, dec.height);
      self.postMessage({ type: 'result', jobId, data: { quality, width: dec.width, height: dec.height } });
      return;
    }

    if (msg.type === 'register') {
      const { project, blobs, decodedFallback } = msg.payload;
      const ovFrame = project.frames.find((f) => f.role === 'overview');
      if (!ovFrame || !blobs[ovFrame.id]) throw new Error('Overview image is required.');

      postProgress(jobId, { stage: 'Decoding images', stageIndex: 1, totalStages: 9, fraction: 0.03, detail: ovFrame.name });
      checkAbort(jobId);

      const ovDec = await decodeBlobOriented(blobs[ovFrame.id], ovFrame.meta.orientation, decodedFallback?.[ovFrame.id]);
      const ovQual = qualityFor(ovFrame, ovDec);
      const ovInput: DecodedFrameInput = {
        id: ovFrame.id,
        name: ovFrame.name,
        rgba: ovDec.rgba,
        width: ovDec.width,
        height: ovDec.height,
        quality: ovQual,
        included: true,
        manualPoints: [],
      };

      const closeFrames = project.frames.filter((f) => f.role === 'closeup' && !f.removed);
      const closeInputs: DecodedFrameInput[] = [];
      const updatedQualities: Record<string, typeof ovQual> = { [ovFrame.id]: ovQual };

      for (let i = 0; i < closeFrames.length; i++) {
        checkAbort(jobId);
        const cf = closeFrames[i];
        const b = blobs[cf.id];
        if (!b) continue;
        postProgress(jobId, {
          stage: 'Decoding images',
          stageIndex: 1,
          totalStages: 9,
          fraction: 0.04 + 0.05 * ((i + 1) / Math.max(1, closeFrames.length)),
          detail: cf.name,
        });
        const dec = await decodeBlobOriented(b, cf.meta.orientation, decodedFallback?.[cf.id]);
        const q = qualityFor(cf, dec);
        updatedQualities[cf.id] = q;
        closeInputs.push({
          id: cf.id,
          name: cf.name,
          rgba: dec.rgba,
          width: dec.width,
          height: dec.height,
          quality: q,
          included: cf.included,
          forceAccept: cf.forceAccept,
          manualPoints: cf.manualPoints,
          hint: cf.hint,
        });
      }

      const { registrations, planaritySuspect } = await runRegistrationPipeline(
        ovInput,
        closeInputs,
        (stageIndex, stage, fraction, detail) => {
          postProgress(jobId, { stage, stageIndex, totalStages: 9, fraction, detail });
        },
        () => checkAbort(jobId)
      );

      postProgress(jobId, { stage: 'Computing coverage', stageIndex: 5, totalStages: 9, fraction: 0.97 });
      const updatedFrames: FrameRecord[] = project.frames.map((f) => ({
        ...f,
        quality: updatedQualities[f.id] ?? f.quality,
        reg: f.role === 'closeup' ? registrations[f.id] ?? f.reg : f.reg,
      }));
      const coverage = computeCoverageReport(ovDec.width, ovDec.height, ovQual, updatedFrames);

      postProgress(jobId, { stage: 'Registration ready', stageIndex: 5, totalStages: 9, fraction: 1.0 });
      self.postMessage({
        type: 'result',
        jobId,
        data: { registrations, qualities: updatedQualities, coverage, planaritySuspect },
      });
      return;
    }

    if (msg.type === 'manualAlign') {
      const { project, frameId, points, refine, blobs, decodedFallback } = msg.payload;
      const ovFrame = project.frames.find((f) => f.role === 'overview');
      const targetFrame = project.frames.find((f) => f.id === frameId);
      if (!ovFrame || !targetFrame || !blobs[ovFrame.id] || !blobs[frameId]) {
        throw new Error('Missing overview or target frame.');
      }
      if (points.length < 4) {
        throw new Error('Select at least 4 matching point pairs.');
      }

      const fit = homographyFromPointsDLT(
        points.map((p) => ({ x: p.fx, y: p.fy })),
        points.map((p) => ({ x: p.ox, y: p.oy }))
      );
      const hc = fit.ok ? validateHomography(fit.H, targetFrame.meta.width, targetFrame.meta.height) : null;
      if (!fit.ok || !hc?.ok) {
        throw new Error('The selected points produce a folded or degenerate geometry. Spread 4 points near the corners.');
      }

      // Run full single-frame registration with manual points (plus optional refinement toggle)
      const ovDec = await decodeBlobOriented(blobs[ovFrame.id], ovFrame.meta.orientation, decodedFallback?.[ovFrame.id]);
      const ovQual = qualityFor(ovFrame, ovDec);
      const cDec = await decodeBlobOriented(blobs[frameId], targetFrame.meta.orientation, decodedFallback?.[frameId]);
      const cQual = qualityFor(targetFrame, cDec);

      let reg;
      if (refine) {
        const res = await runRegistrationPipeline(
          {
            id: ovFrame.id,
            name: ovFrame.name,
            rgba: ovDec.rgba,
            width: ovDec.width,
            height: ovDec.height,
            quality: ovQual,
            included: true,
            manualPoints: [],
          },
          [
            {
              id: targetFrame.id,
              name: targetFrame.name,
              rgba: cDec.rgba,
              width: cDec.width,
              height: cDec.height,
              quality: cQual,
              included: true,
              forceAccept: true,
              manualPoints: points,
            },
          ],
          (stageIndex, stage, fraction, detail) => postProgress(jobId, { stage, stageIndex, totalStages: 9, fraction, detail }),
          () => checkAbort(jobId)
        );
        reg = res.registrations[frameId];
      } else {
        const { FrameModel } = await import('../engine/geom');
        const { detailGain, sigmaAt } = await import('../engine/quality');
        const fm = new FrameModel(cDec.width, cDec.height, fit.H, 0);
        const cc = fm.toCanvas({ x: cDec.width * 0.5, y: cDec.height * 0.5 });
        const s = fm.scaleAt(cc);
        const effGain = detailGain(s, cQual.sharpSigma, sigmaAt(ovQual, cc.x, cc.y, ovDec.width, ovDec.height));
        reg = {
          status: 'manual' as const,
          H: Array.from(fit.H),
          k1: 0,
          via: 'manual',
          scale: s,
          effGain,
          nMatches: points.length,
          nInliers: points.length,
          rmsPx: fit.rms,
          reasons: [],
          warnings: ['manual'],
          footprint: fm.footprint().map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
        };
      }

      const updatedFrames = project.frames.map((f) =>
        f.id === frameId ? { ...f, manualPoints: points, reg } : f
      );
      const coverage = computeCoverageReport(ovDec.width, ovDec.height, ovQual, updatedFrames);
      self.postMessage({ type: 'result', jobId, data: { reg, coverage } });
      return;
    }

    if (msg.type === 'fuse') {
      const { project, blobs, inputHash, decodedFallback } = msg.payload;
      const ovFrame = project.frames.find((f) => f.role === 'overview');
      if (!ovFrame || !blobs[ovFrame.id]) throw new Error('Overview image is missing.');

      postProgress(jobId, { stage: 'Decoding active frames', stageIndex: 6, totalStages: 9, fraction: 0.02 });
      const ovDec = await decodeBlobOriented(blobs[ovFrame.id], ovFrame.meta.orientation, decodedFallback?.[ovFrame.id]);
      const ovQual = qualityFor(ovFrame, ovDec);
      const ovInput: DecodedFrameInput = {
        id: ovFrame.id,
        name: ovFrame.name,
        rgba: ovDec.rgba,
        width: ovDec.width,
        height: ovDec.height,
        quality: ovQual,
        included: true,
        manualPoints: [],
      };

      const activeCloseups = project.frames.filter(
        (f) =>
          f.role === 'closeup' &&
          !f.removed &&
          f.included &&
          (f.reg?.status === 'verified' || f.reg?.status === 'manual') &&
          f.reg.H?.length === 9
      );

      const decodedMap = new Map<string, DecodedFrameInput>();
      for (const cf of activeCloseups) {
        checkAbort(jobId);
        const b = blobs[cf.id];
        if (!b) continue;
        const dec = await decodeBlobOriented(b, cf.meta.orientation, decodedFallback?.[cf.id]);
        const q = qualityFor(cf, dec);
        decodedMap.set(cf.id, {
          id: cf.id,
          name: cf.name,
          rgba: dec.rgba,
          width: dec.width,
          height: dec.height,
          quality: q,
          included: cf.included,
          forceAccept: cf.forceAccept,
          manualPoints: cf.manualPoints,
        });
      }

      const coverage =
        project.coverage ?? computeCoverageReport(ovDec.width, ovDec.height, ovQual, project.frames);

      const bundle = await runTiledFusion(
        ovInput,
        project.frames,
        decodedMap,
        coverage,
        project.settings as FusionSettings,
        project.edits.overrides as SourceOverride[],
        inputHash,
        (stageIndex, stage, fraction, detail) => postProgress(jobId, { stage, stageIndex, totalStages: 9, fraction, detail }),
        () => checkAbort(jobId)
      );

      decodedMap.clear();
      self.postMessage({ type: 'result', jobId, data: bundle });
      return;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ type: 'error', jobId, error: message });
  } finally {
    activeJobs.delete(jobId);
    cancelledJobs.delete(jobId);
  }
};
