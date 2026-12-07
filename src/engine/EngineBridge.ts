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
  private cancelled = new Set<string>();
  private seq = 0;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/cv.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        const job = this.pending.get(msg.jobId);
        if (!job) return;
        if (msg.type === 'progress') {
          if (!this.cancelled.has(msg.jobId)) job.onProgress?.(msg.progress);
          return;
        }
        this.pending.delete(msg.jobId);
        if (this.cancelled.has(msg.jobId)) {
          // Cancellation also wins over a late fallback request from the worker.
          job.reject(new Error('JOB_CANCELLED'));
        } else if (msg.type === 'result') {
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
    // Remember the cancellation on the bridge too, so it survives the gap
    // between a failed worker attempt and a main-thread fallback re-run.
    this.cancelled.add(jobId);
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
    onProgress?: (p: WorkerProgress) => void,
    transfer?: Transferable[]
  ): Promise<T> {
    if (this.cancelled.has(jobId)) {
      return Promise.reject(new Error('JOB_CANCELLED'));
    }
    const w = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(jobId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      // Transferable buffers (decoded RGBA) move instead of copying megabytes.
      try {
        w.postMessage(msg, transfer ?? []);
      } catch (error) {
        this.pending.delete(jobId);
        reject(error);
      }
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

  /** Decodes frames on the main thread in small yields so the UI stays responsive. */
  private async decodeFallbackChunked(
    blobs: Record<string, Blob>,
    frames: Array<{ id: string; meta: { orientation: number }; name: string }>,
    jobId: string,
    onProgress?: (p: WorkerProgress) => void
  ): Promise<Record<string, WorkerDecodedImage>> {
    const decodedFallback: Record<string, WorkerDecodedImage> = {};
    let i = 0;
    for (const f of frames) {
      if (this.cancelled.has(jobId)) throw new Error('JOB_CANCELLED');
      const b = blobs[f.id];
      if (!b) continue;
      onProgress?.({
        stage: 'Decoding images (main-thread fallback)',
        stageIndex: 1,
        totalStages: 9,
        fraction: 0.02 + 0.06 * ((i + 1) / Math.max(1, frames.length)),
        detail: f.name,
      });
      decodedFallback[f.id] = await this.decodeOnMainThread(b, f.id, f.meta.orientation);
      i++;
      // Yield to the event loop so progress paints and cancel stays responsive.
      await new Promise((r) => setTimeout(r, 0));
    }
    return decodedFallback;
  }

  private fallbackTransfers(decodedFallback: Record<string, WorkerDecodedImage>): Transferable[] {
    return Object.values(decodedFallback).map((d) => d.rgba.buffer as Transferable);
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
        // Re-run under the SAME job id so the UI cancel button still applies.
        return await this.runJob(
          jobId,
          {
            type: 'analyzeFrame',
            jobId,
            payload: { blob, orientation, fallbackImage },
          },
          undefined,
          [fallbackImage.rgba.buffer as Transferable]
        );
      }
      throw err;
    } finally {
      this.cancelled.delete(jobId);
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
    let blobs: Record<string, Blob> | undefined;
    try {
      blobs = await this.gatherProjectBlobs(project);
      return await this.runJob(
        jobId,
        { type: 'register', jobId, payload: { project, blobs } },
        onProgress
      );
    } catch (err) {
      const available = blobs;
      if (available && err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        const frames = project.frames.filter((f) => !f.removed && available[f.id]);
        const decodedFallback = await this.decodeFallbackChunked(available, frames, jobId, onProgress);
        return await this.runJob(
          jobId,
          { type: 'register', jobId, payload: { project, blobs: available, decodedFallback } },
          onProgress,
          this.fallbackTransfers(decodedFallback)
        );
      }
      throw err;
    } finally {
      this.cancelled.delete(jobId);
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
    try {
      return await this.runJob(
        jobId,
        { type: 'manualAlign', jobId, payload: { project, frameId, points, refine, blobs } },
        onProgress
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        const frames = project.frames.filter((f) => !f.removed && blobs[f.id]);
        const decodedFallback = await this.decodeFallbackChunked(blobs, frames, jobId, onProgress);
        return await this.runJob(
          jobId,
          { type: 'manualAlign', jobId, payload: { project, frameId, points, refine, blobs, decodedFallback } },
          onProgress,
          this.fallbackTransfers(decodedFallback)
        );
      }
      throw err;
    } finally {
      this.cancelled.delete(jobId);
    }
  }

  async fuseProject(
    project: ProjectRecord,
    inputHash: string,
    onProgress?: (p: WorkerProgress) => void,
    onJobId?: (id: string) => void
  ): Promise<FusionResultBundle> {
    const jobId = `job_${++this.seq}`;
    onJobId?.(jobId);
    let blobs: Record<string, Blob> | undefined;
    try {
      blobs = await this.gatherProjectBlobs(project);
      return await this.runJob(
        jobId,
        { type: 'fuse', jobId, payload: { project, blobs, inputHash } },
        onProgress
      );
    } catch (err) {
      const available = blobs;
      if (available && err instanceof Error && err.message === 'NEEDS_MAIN_DECODE') {
        // Only decode the frames fusion actually needs (overview + active close-ups).
        const ovFrame = project.frames.find((f) => f.role === 'overview');
        const active = project.frames.filter(
          (f) =>
            f.role === 'closeup' &&
            !f.removed &&
            f.included &&
            (f.reg?.status === 'verified' || f.reg?.status === 'manual') &&
            f.reg.H?.length === 9 &&
            available[f.id]
        );
        const frames = ovFrame && available[ovFrame.id] ? [ovFrame, ...active] : active;
        const decodedFallback = await this.decodeFallbackChunked(available, frames, jobId, onProgress);
        return await this.runJob(
          jobId,
          { type: 'fuse', jobId, payload: { project, blobs: available, inputHash, decodedFallback } },
          onProgress,
          this.fallbackTransfers(decodedFallback)
        );
      }
      throw err;
    } finally {
      this.cancelled.delete(jobId);
    }
  }
}

export const engineBridge = new EngineBridgeImpl();
