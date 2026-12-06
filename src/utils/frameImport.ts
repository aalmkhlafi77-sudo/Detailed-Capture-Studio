// File ingestion utility: binary metadata parsing, thumbnail creation, and quality analysis.
import { parseImageMetadata, sanitizeFilename } from '../engine/exif';
import { applyOrientationRGBA } from '../engine/geom';
import { engineBridge } from '../engine/EngineBridge';
import { putBlob } from '../storage/opfs';
import type { FrameRecord, ImageMeta } from '../types/project';

async function createThumbnailBlob(file: Blob, meta: ImageMeta, maxSide = 320): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url;
    });
    const sw = img.naturalWidth;
    const sh = img.naturalHeight;
    const scale = Math.min(1, maxSide / Math.max(1, sw, sh));
    const tw = Math.max(1, Math.round(sw * scale));
    const th = Math.max(1, Math.round(sh * scale));

    const tmp = document.createElement('canvas');
    tmp.width = tw;
    tmp.height = th;
    const tCtx = tmp.getContext('2d')!;
    tCtx.drawImage(img, 0, 0, tw, th);

    if (meta.orientation > 1 && meta.orientation <= 8) {
      const raw = tCtx.getImageData(0, 0, tw, th).data;
      const oriented = applyOrientationRGBA(raw, tw, th, meta.orientation);
      tmp.width = oriented.width;
      tmp.height = oriented.height;
      const imgData = new ImageData(new Uint8ClampedArray(oriented.data), oriented.width, oriented.height);
      tCtx.putImageData(imgData, 0, 0);
    }

    const blob = await new Promise<Blob | null>((resolve) => tmp.toBlob(resolve, 'image/jpeg', 0.82));
    tmp.width = 0;
    tmp.height = 0;
    return blob;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function inspectImageFile(file: File): Promise<{
  meta: ImageMeta;
  errors: string[];
  warnings: string[];
}> {
  const buf = new Uint8Array(await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer());
  const fullTailCheck = file.size <= 2 * 1024 * 1024 ? buf : new Uint8Array(await file.arrayBuffer());
  const meta = parseImageMetadata(fullTailCheck, file.type || 'application/octet-stream');
  const errors: string[] = [];
  const warnings: string[] = [];

  if (meta.format === 'unknown') {
    errors.push(`"${file.name}" is not a supported JPEG, PNG, WebP, or TIFF image.`);
  }
  if (meta.width <= 0 || meta.height <= 0) {
    // Fallback check via createImageBitmap/Image if header was unusual
    try {
      const bmp = await createImageBitmap(file);
      meta.storedW = bmp.width;
      meta.storedH = bmp.height;
      meta.width = bmp.width;
      meta.height = bmp.height;
      bmp.close();
    } catch {
      errors.push(`"${file.name}" could not be decoded as an image.`);
    }
  }
  if (meta.truncated) {
    warnings.push(`"${file.name}" may be truncated or missing its file trailer.`);
  }
  if (meta.colorSpace !== 'sRGB' && meta.colorSpace !== 'unknown') {
    warnings.push(`"${file.name}" uses ${meta.colorSpace} ICC profile.`);
  }
  return { meta, errors, warnings };
}

export async function ingestFrameFile(
  projectId: string,
  file: File,
  role: 'overview' | 'closeup',
  hint?: { x: number; y: number; w: number; h: number }
): Promise<{ frame: FrameRecord; warnings: string[] }> {
  const { meta, errors, warnings } = await inspectImageFile(file);
  if (errors.length > 0) {
    throw new Error(errors[0]);
  }

  const frameId = `frm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const safeName = sanitizeFilename(file.name);
  const blobKey = `projects/${projectId}/frames/${frameId}_${safeName}`;
  await putBlob(blobKey, file);

  const thumbBlob = await createThumbnailBlob(file, meta);
  let thumbKey: string | undefined;
  if (thumbBlob) {
    thumbKey = `projects/${projectId}/thumbs/${frameId}.jpg`;
    await putBlob(thumbKey, thumbBlob);
  }

  let quality;
  try {
    const analyzed = await engineBridge.analyzeFrame(file, meta.orientation);
    quality = analyzed.quality;
    if (analyzed.width > 0 && analyzed.height > 0) {
      meta.width = analyzed.width;
      meta.height = analyzed.height;
    }
  } catch {
    // Defer quality analysis to registration pass if decode needs fallback
  }

  const frame: FrameRecord = {
    id: frameId,
    role,
    name: file.name,
    addedAt: new Date().toISOString(),
    blobKey,
    thumbKey,
    meta,
    quality,
    included: true,
    manualPoints: [],
    hint,
    reg: role === 'closeup' ? { status: 'pending', reasons: [], warnings: [] } : undefined,
  };

  return { frame, warnings };
}
