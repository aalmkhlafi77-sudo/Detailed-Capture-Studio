import JSZip from 'jszip';
import { renderComposition } from './compositionRenderer';
import { drawTransformedMedia } from './imageTransform';
import type {
  EntranceAnimationType,
  ExportSettings,
  ImageSlotRecord,
  LayoutSettings,
  SwatchBarConfig,
  TextElementRecord,
  VideoContainerPreference,
} from '../types/template';

export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/png';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export interface CompositionExportProject {
  canvas: { width: number; height: number };
  slots: ImageSlotRecord[];
  textElements: TextElementRecord[];
  swatchBar?: SwatchBarConfig | null;
  layoutSettings: LayoutSettings;
}

export function generateCompositionExport(
  projectState: CompositionExportProject,
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null,
  options: Partial<ExportSettings> & { lang?: string; bgVideo?: HTMLVideoElement | null } = {}
) {
  const scale = parseFloat(String(options.scale || 1));
  const targetW = Math.round(projectState.canvas.width * scale);
  const targetH = Math.round(projectState.canvas.height * scale);
  const requestedMime = options.mimeType || 'image/png';
  const quality = parseFloat(String(options.quality || 0.92));
  const lang = options.lang || 'ar';

  const warnings: string[] = [];
  const MAX_DIM = 8192;
  const MAX_PIXELS = 36000000;
  if (targetW > MAX_DIM || targetH > MAX_DIM || targetW * targetH > MAX_PIXELS) {
    return {
      error:
        lang === 'ar'
          ? `الدقة المطلوبة (${targetW}×${targetH} px) تتجاوز سعة الذاكرة الآمنة للمتصفح. يرجى اختيار مضاعف دقة أقل.`
          : `Requested resolution (${targetW}×${targetH} px) exceeds safe browser Canvas memory. Please choose a lower scale.`,
    };
  }

  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context allocation failed');

    const renderState = JSON.parse(JSON.stringify(projectState));
    if (requestedMime === 'image/jpeg' && renderState.layoutSettings.bgType === 'transparent') {
      renderState.layoutSettings.bgType = 'solid';
      renderState.layoutSettings.bgColor = '#ffffff';
      warnings.push(
        lang === 'ar'
          ? 'صيغة JPEG لا تدعم الشفافية؛ تم اعتماد خلفية بيضاء تلقائياً.'
          : 'JPEG does not support transparency; white background applied.'
      );
    }

    renderComposition(offscreen, renderState, assetResolver, {
      isExport: true,
      bgVideo: options.bgVideo || null,
    });

    let dataUrl = offscreen.toDataURL(requestedMime, quality);
    if (!dataUrl || dataUrl === 'data:,') {
      throw new Error('Canvas encoding returned empty buffer');
    }

    let actualMime = requestedMime;
    if (requestedMime === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
      actualMime = 'image/png';
      dataUrl = offscreen.toDataURL('image/png');
      warnings.push(
        lang === 'ar'
          ? 'متصفحك لا يدعم تصدير WebP مباشرة؛ تم التحويل إلى PNG.'
          : 'Your browser does not support WebP encoding; switched to PNG.'
      );
    }

    const extMap: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const ext = extMap[actualMime] || 'png';
    const blob = dataUrlToBlob(dataUrl);

    offscreen.width = 1;
    offscreen.height = 1;

    return {
      dataUrl,
      blob,
      ext,
      width: targetW,
      height: targetH,
      actualMime,
      warnings,
    };
  } catch (err) {
    return {
      error:
        lang === 'ar'
          ? `تعذر تصدير المقاس (${targetW}×${targetH}): ${err instanceof Error ? err.message : 'Unknown error'}.`
          : `Failed to export (${targetW}×${targetH}): ${err instanceof Error ? err.message : 'Unknown error'}.`,
    };
  }
}

export interface IndividualSliceFile {
  slotId: string;
  filename: string;
  blob: Blob;
  width: number;
  height: number;
}

export function generateIndividualSlices(
  projectState: CompositionExportProject,
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null,
  options: { scale?: number; mimeType?: ExportSettings['mimeType']; quality?: number; baseFilename?: string } = {}
): IndividualSliceFile[] {
  const scale = parseFloat(String(options.scale || 1));
  const mime = options.mimeType || 'image/png';
  const quality = parseFloat(String(options.quality || 0.92));
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as Record<string, string>)[mime] || 'png';
  const safeBase = (options.baseFilename || 'slice').trim().replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_') || 'slice';

  const populated = projectState.slots.filter((s) => s.assetId && assetResolver(s.assetId));
  const out: IndividualSliceFile[] = [];

  for (let i = 0; i < populated.length; i++) {
    const slot = populated[i];
    const asset = assetResolver(slot.assetId);
    if (!asset?.img) continue;

    const sw = Math.max(10, Math.min(4096, Math.round(slot.rect.w * projectState.canvas.width * scale)));
    const sh = Math.max(10, Math.min(4096, Math.round(slot.rect.h * projectState.canvas.height * scale)));
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = sw;
    sliceCanvas.height = sh;
    const ctx = sliceCanvas.getContext('2d');
    if (!ctx) continue;

    drawTransformedMedia(ctx, asset.img, 0, 0, sw, sh, slot.transform);
    const dataUrl = sliceCanvas.toDataURL(mime, quality);
    const blob = dataUrlToBlob(dataUrl);

    sliceCanvas.width = 1;
    sliceCanvas.height = 1;

    out.push({
      slotId: slot.slotId,
      filename: `${safeBase}_part_${i + 1}.${ext}`,
      blob,
      width: sw,
      height: sh,
    });
  }

  return out;
}

export async function packageSlicesAsZip(slices: IndividualSliceFile[]): Promise<Blob> {
  const zip = new JSZip();
  for (const item of slices) {
    zip.file(item.filename, item.blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } });
}

/**
 * Downscales canvas dimensions for video recording WHILE strictly preserving aspect ratio
 * and aligning to even pixels required by H.264/VP8/VP9 encoders.
 */
export function clampVideoDimensions(width: number, height: number, maxEdge = 1920): { width: number; height: number } {
  const safeW = Math.max(2, width);
  const safeH = Math.max(2, height);
  const scale = Math.min(1, maxEdge / Math.max(safeW, safeH));
  const scaledW = Math.max(2, Math.round((safeW * scale) / 2) * 2);
  const scaledH = Math.max(2, Math.round((safeH * scale) / 2) * 2);
  return { width: scaledW, height: scaledH };
}

export function resolveVideoMimeConfig(preferred: VideoContainerPreference = 'auto'): {
  mimeType: string;
  ext: 'mp4' | 'webm';
  fellBackToWebm: boolean;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm', fellBackToWebm: preferred === 'mp4' };
  }

  const mp4Candidates = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4'];
  const webmCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

  if (preferred === 'mp4' || preferred === 'auto') {
    for (const mime of mp4Candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime, ext: 'mp4', fellBackToWebm: false };
      }
    }
  }
  for (const mime of webmCandidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return { mimeType: mime, ext: 'webm', fellBackToWebm: preferred === 'mp4' };
    }
  }
  return { mimeType: '', ext: 'webm', fellBackToWebm: preferred === 'mp4' };
}

export interface VideoExportParams {
  projectState: CompositionExportProject;
  bgVideo: HTMLVideoElement;
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null;
  durationSec: number;
  trimStartSec: number;
  playbackSpeed: number;
  entranceType: EntranceAnimationType;
  containerPref: VideoContainerPreference;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
}

export async function exportCompositionVideo(params: VideoExportParams): Promise<{
  blob: Blob;
  ext: 'mp4' | 'webm';
  mimeType: string;
  width: number;
  height: number;
  fellBackToWebm: boolean;
}> {
  const { bgVideo, projectState, assetResolver, signal, onStatus } = params;
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }

  const durationSec = Math.max(1, Math.min(30, params.durationSec || 5));
  const playbackSpeed = Math.max(0.25, Math.min(3, params.playbackSpeed || 1));
  const trimStartSec = Math.max(0, params.trimStartSec || 0);
  const entranceType = params.entranceType || 'none';
  const { width: recW, height: recH } = clampVideoDimensions(projectState.canvas.width, projectState.canvas.height, 1920);

  const recCanvas = document.createElement('canvas');
  recCanvas.width = recW;
  recCanvas.height = recH;

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let rafId = 0;
  let recordingActive = false;
  let abortListener: (() => void) | null = null;

  try {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

    bgVideo.pause();
    bgVideo.playbackRate = playbackSpeed;
    const safeStart = Math.min(trimStartSec, Math.max(0, (bgVideo.duration || 10) - 0.15));

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        bgVideo.removeEventListener('seeked', done);
        bgVideo.removeEventListener('canplay', done);
        resolve();
      };
      bgVideo.addEventListener('seeked', done);
      bgVideo.addEventListener('canplay', done);
      try {
        bgVideo.currentTime = safeStart;
      } catch {
        // Ignore seek constraint errors on streaming sources
      }
      window.setTimeout(done, 450);
    });

    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

    await bgVideo.play().catch(() => undefined);
    bgVideo.playbackRate = playbackSpeed;

    renderComposition(recCanvas, projectState, assetResolver, {
      isExport: true,
      bgVideo,
      elapsedSec: 0,
      entranceType,
    });

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        renderComposition(recCanvas, projectState, assetResolver, {
          isExport: true,
          bgVideo,
          elapsedSec: 0,
          entranceType,
        });
        requestAnimationFrame(() => resolve());
      });
    });

    const { mimeType, ext, fellBackToWebm } = resolveVideoMimeConfig(params.containerPref);
    stream = recCanvas.captureStream(30);
    const recorderOpts: MediaRecorderOptions = { videoBitsPerSecond: 6_000_000 };
    if (mimeType) recorderOpts.mimeType = mimeType;

    recorder = new MediaRecorder(stream, recorderOpts);
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopPromise = new Promise<void>((resolve) => {
      if (!recorder) return resolve();
      recorder.onstop = () => resolve();
    });

    recordingActive = true;
    const startMs = performance.now();

    const tick = () => {
      if (!recordingActive || signal?.aborted) return;
      const elapsedSec = (performance.now() - startMs) / 1000;
      renderComposition(recCanvas, projectState, assetResolver, {
        isExport: true,
        bgVideo,
        elapsedSec,
        entranceType,
      });
      rafId = requestAnimationFrame(tick);
    };

    abortListener = () => {
      recordingActive = false;
      cancelAnimationFrame(rafId);
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors
        }
      }
    };
    signal?.addEventListener('abort', abortListener, { once: true });

    tick();
    recorder.start(100);
    onStatus?.(`${durationSec}s · ${playbackSpeed}× · ${ext.toUpperCase()}`);

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(), durationSec * 1000);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            window.clearTimeout(timer);
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          { once: true }
        );
      }
    });

    recordingActive = false;
    cancelAnimationFrame(rafId);
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stopPromise;

    const outMime = mimeType || recorder.mimeType || `video/${ext}`;
    const blob = new Blob(chunks, { type: outMime });
    return {
      blob,
      ext,
      mimeType: outMime,
      width: recW,
      height: recH,
      fellBackToWebm,
    };
  } finally {
    recordingActive = false;
    cancelAnimationFrame(rafId);
    if (abortListener && signal) {
      signal.removeEventListener('abort', abortListener);
    }
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    try {
      bgVideo.playbackRate = 1;
    } catch {
      // Ignore
    }
    recCanvas.width = 1;
    recCanvas.height = 1;
  }
}
