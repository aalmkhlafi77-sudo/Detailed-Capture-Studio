// Promise-based Web Worker bridge with job cancellation, real progress updates, and fallback decoding.
import { applyOrientationRGBA } from './geom';
import type { WorkerDecodedImage, WorkerRequest } from '../workers/cv.worker';
import { getBlob } from '../storage/opfs';
import type {
  CoverageReport,
  FrameQuality,
  FrameRegistration,
  ManualPair,
  ProjectRecord,
  WorkerProgress,
} from '../types/project';
import type { FusionResultBundle } from './fusion';

type WorkerResponse =
  | { type: 'progress'; jobId: string; progress: WorkerProgress }
  | { type: 'result'; jobId: string; data: unknown }
  | { type: 'error'; jobId: string; error: string };

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (p: WorkerProgress) => void;
}

class EngineBridgeImpl {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingJob>();
  private seq = 0;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/cv.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        const job = this.pending.get(msg.jobId);
        if (!job) return;
        if (msg.type === 'progress') {
          job.onProgress?.(msg.progress);
          return;
        }
        this.pending.delete(msg.jobId);
        if (msg.type === 'result') {
          job.resolve(msg.data);
        } else {
          job.reject(new Error(msg.error));
        }
      };
      this.worker.onerror = (ev) => {
        const err = new Error(ev.message || 'Worker execution failed');
        for (const [, job] of this.pending) job.reject(err);
        this.pending.clear();
        this.terminate();
      };
    }
    return this.worker;
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  cancelJob(jobId: string): void {
    if (this.worker && this.pending.has(jobId)) {
      this.worker.postMessage({ type: 'cancel', jobId } satisfies WorkerRequest);
    }
  }

  isBusy(): boolean {
    return this.pending.size > 0;
  }

  private runJob<T>(
    jobId: string,
    msg: WorkerRequest,
    onProgress?: (p: WorkerProgress) => void
  ): Promise<T> {
    const w = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(jobId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      w.postMessage(msg);
    });
  }

  async decodeOnMainThread(blob: Blob, frameId: string, orientation: number): Promise<WorkerDecodedImage> {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image on main thread'));
        el.src = url;
      });
      const sw = img.naturalWidth;
      const sh = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const raw = ctx.getImageData(0, 0, sw, sh).data;
      c.width = 0;
      c.height = 0;
      const oriented = applyOrientationRGBA(raw, sw, sh, orientation);
      return { frameId, rgba: oriented.data, width: oriented.width, height: oriented.height };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private async gatherProjectBlobs(project: ProjectRecord): Promise<Record<string, Blob>> {
    const blobs: Record<string, Blob> = {};
    for (const f of project.frames) {
      if (f.removed) continue;
      const b = await getBlob(f.blobKey);
      if (b) blobs[f.id] = b;
    }
    return blobs;
  }

  async analyzeFrame(blob: Blob, orientation: number): Promise<{ quality: FrameQuality; width: number; height: number }> {
    const jobId = `job_${++this.seq}`;
    try {
      return await this.runJob(jobId, {
        type: 'analyzeFrame',
        jobId,
        payload: { blob, orientation },
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        const fallbackImage = await this.decodeOnMainThread(blob, 'single', orientation);
        return this.runJob(`${jobId}_fb`, {
          type: 'analyzeFrame',
          jobId: `${jobId}_fb`,
          payload: { blob, orientation, fallbackImage },
        });
      }
      throw err;
    }
  }

  async registerProject(
    project: ProjectRecord,
    onProgress?: (p: WorkerProgress) => void,
    onJobId?: (id: string) => void
  ): Promise<{
    registrations: Record<string, FrameRegistration>;
    qualities: Record<string, FrameQuality>;
    coverage: CoverageReport;
    planaritySuspect: boolean;
  }> {
    const jobId = `job_${++this.seq}`;
    onJobId?.(jobId);
    const blobs = await this.gatherProjectBlobs(project);
    try {
      return await this.runJob(
        jobId,
        { type: 'register', jobId, payload: { project, blobs } },
        onProgress
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        const decodedFallback: Record<string, WorkerDecodedImage> = {};
        for (const f of project.frames) {
          if (blobs[f.id]) {
            decodedFallback[f.id] = await this.decodeOnMainThread(blobs[f.id], f.id, f.meta.orientation);
          }
        }
        return this.runJob(
          `${jobId}_fb`,
          { type: 'register', jobId: `${jobId}_fb`, payload: { project, blobs, decodedFallback } },
          onProgress
        );
      }
      throw err;
    }
  }

  async applyManualAlignment(
    project: ProjectRecord,
    frameId: string,
    points: ManualPair[],
    refine: boolean,
    onProgress?: (p: WorkerProgress) => void
  ): Promise<{ reg: FrameRegistration; coverage: CoverageReport }> {
    const jobId = `job_${++this.seq}`;
    const blobs = await this.gatherProjectBlobs(project);
    return this.runJob(
      jobId,
      { type: 'manualAlign', jobId, payload: { project, frameId, points, refine, blobs } },
      onProgress
    );
  }

  async fuseProject(
    project: ProjectRecord,
    inputHash: string,
    onProgress?: (p: WorkerProgress) => void,
    onJobId?: (id: string) => void
  ): Promise<FusionResultBundle> {
    const jobId = `job_${++this.seq}`;
    onJobId?.(jobId);
    const blobs = await this.gatherProjectBlobs(project);
    try {
      return await this.runJob(
        jobId,
        { type: 'fuse', jobId, payload: { project, blobs, inputHash } },
        onProgress
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        const decodedFallback: Record<string, WorkerDecodedImage> = {};
        for (const f of project.frames) {
          if (blobs[f.id]) {
            decodedFallback[f.id] = await this.decodeOnMainThread(blobs[f.id], f.id, f.meta.orientation);
          }
        }
        return this.runJob(
          `${jobId}_fb`,
          { type: 'fuse', jobId: `${jobId}_fb`, payload: { project, blobs, inputHash, decodedFallback } },
          onProgress
        );
      }
      throw err;
    }
  }
}

export const engineBridge = new EngineBridgeImpl();
