// File ingestion utility: binary metadata parsing, safe HEIC transcode when browser supports decoding,
// thumbnail creation, and quality analysis.
import { MAX_IMPORT_PIXELS, parseImageMetadata, sanitizeFilename } from '../engine/exif';
import { applyOrientationRGBA } from '../engine/geom';
import { engineBridge } from '../engine/EngineBridge';
import { putBlob } from '../storage/opfs';
import type { FrameRecord, ImageMeta, Language } from '../types/project';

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

// Header parsing never needs the whole file: 2 MB covers JPEG/PNG/WebP/TIFF
// headers, EXIF and ICC segments for virtually all real files, and the trailer
// check (EOI/IEND) only needs the last 64 KB read separately via Blob.slice.
const HEADER_PROBE_BYTES = 2 * 1024 * 1024;
const TAIL_PROBE_BYTES = 64 * 1024;

export { MAX_IMPORT_PIXELS } from '../engine/exif';

export function formatImportMessage(
  lang: Language,
  code: 'unsupported' | 'heic_unsupported' | 'decode_failed' | 'too_large' | 'truncated' | 'icc' | 'heic_converted',
  params: { name: string; w?: number; h?: number; maxMp?: number; colorSpace?: string }
): string {
  if (lang === 'ar') {
    switch (code) {
      case 'heic_unsupported':
        return `الملف "${params.name}" بصيغة HEIC/HEIF ولا يدعم هذا المتصفح فك ترميزه محلياً. يُرجى تصديره أو تحويله إلى JPEG أو PNG.`;
      case 'unsupported':
        return `الملف "${params.name}" ليس بصيغة مدعومة (JPEG أو PNG أو WebP أو TIFF).`;
      case 'decode_failed':
        return `تعذر فك ترميز "${params.name}" كصورة صالحة.`;
      case 'too_large':
        return `أبعاد "${params.name}" (${params.w}×${params.h} px) تتجاوز الحد الآمن للمتصفح (${params.maxMp} MP).`;
      case 'truncated':
        return `قد يكون الملف "${params.name}" مبتوراً أو ناقص النهاية.`;
      case 'icc':
        return `يستخدم الملف "${params.name}" ملف تعريف ألوان ${params.colorSpace}.`;
      case 'heic_converted':
        return `تم تحويل "${params.name}" من HEIC/HEIF إلى JPEG عالي الجودة للمعالجة.`;
    }
  }
  switch (code) {
    case 'heic_unsupported':
      return `"${params.name}" is HEIC/HEIF and this browser cannot decode it natively. Please convert or export as JPEG or PNG.`;
    case 'unsupported':
      return `"${params.name}" is not a supported JPEG, PNG, WebP, or TIFF image.`;
    case 'decode_failed':
      return `"${params.name}" could not be decoded as an image.`;
    case 'too_large':
      return `"${params.name}" is ${params.w}×${params.h} px, above the safe decode limit of ${params.maxMp} MP.`;
    case 'truncated':
      return `"${params.name}" may be truncated or missing its file trailer.`;
    case 'icc':
      return `"${params.name}" uses ${params.colorSpace} ICC profile.`;
    case 'heic_converted':
      return `"${params.name}" was converted from HEIC/HEIF to high-quality JPEG for processing.`;
  }
}

async function transcodeDecodableImageToJpeg(file: File, maxPixels: number): Promise<File | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file);
    if (bmp.width <= 0 || bmp.height <= 0 || bmp.width * bmp.height > maxPixels) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const jpegBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    canvas.width = 0;
    canvas.height = 0;
    if (!jpegBlob) return null;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'capture';
    return new File([jpegBlob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    bmp?.close();
  }
}

export async function inspectImageFile(file: File, lang: Language = 'en'): Promise<{
  meta: ImageMeta;
  errors: string[];
  warnings: string[];
  normalizedFile?: File;
}> {
  let meta: ImageMeta;
  if (file.size <= HEADER_PROBE_BYTES) {
    const buf = new Uint8Array(await file.arrayBuffer());
    meta = parseImageMetadata(buf, file.type || 'application/octet-stream');
  } else {
    // Large file: read only the head and the tail — never the whole file.
    const head = new Uint8Array(await file.slice(0, HEADER_PROBE_BYTES).arrayBuffer());
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - TAIL_PROBE_BYTES)).arrayBuffer());
    meta = parseImageMetadata(head, file.type || 'application/octet-stream', { tail });
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  let normalizedFile: File | undefined;

  if (meta.format === 'heic') {
    const converted = await transcodeDecodableImageToJpeg(file, MAX_IMPORT_PIXELS);
    if (converted) {
      normalizedFile = converted;
      const buf = new Uint8Array(await converted.arrayBuffer());
      meta = parseImageMetadata(buf, 'image/jpeg');
      warnings.push(formatImportMessage(lang, 'heic_converted', { name: file.name }));
    } else {
      errors.push(formatImportMessage(lang, 'heic_unsupported', { name: file.name }));
      return { meta, errors, warnings };
    }
  } else if (meta.format === 'unknown') {
    errors.push(formatImportMessage(lang, 'unsupported', { name: file.name }));
  }

  if (meta.width <= 0 || meta.height <= 0) {
    // Fallback check via createImageBitmap if header dimension tag was missing
    try {
      const bmp = await createImageBitmap(normalizedFile ?? file);
      meta.storedW = bmp.width;
      meta.storedH = bmp.height;
      meta.width = bmp.width;
      meta.height = bmp.height;
      bmp.close();
    } catch {
      if (errors.length === 0) {
        errors.push(formatImportMessage(lang, 'decode_failed', { name: file.name }));
      }
    }
  }
  if (meta.width > 0 && meta.height > 0 && meta.width * meta.height > MAX_IMPORT_PIXELS) {
    errors.push(
      formatImportMessage(lang, 'too_large', {
        name: file.name,
        w: meta.width,
        h: meta.height,
        maxMp: Math.round(MAX_IMPORT_PIXELS / 1e6),
      })
    );
  }
  if (meta.truncated) {
    warnings.push(formatImportMessage(lang, 'truncated', { name: file.name }));
  }
  if (meta.colorSpace === 'Display P3' || meta.colorSpace === 'Adobe RGB') {
    warnings.push(formatImportMessage(lang, 'icc', { name: file.name, colorSpace: meta.colorSpace }));
  }
  return { meta, errors, warnings, normalizedFile };
}

export async function ingestFrameFile(
  projectId: string,
  file: File,
  role: 'overview' | 'closeup',
  hint?: { x: number; y: number; w: number; h: number },
  lang: Language = 'en'
): Promise<{ frame: FrameRecord; warnings: string[] }> {
  const { meta, errors, warnings, normalizedFile } = await inspectImageFile(file, lang);
  if (errors.length > 0) {
    throw new Error(errors[0]);
  }
  const sourceFile = normalizedFile ?? file;

  const frameId = `frm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const safeName = sanitizeFilename(sourceFile.name);
  const blobKey = `projects/${projectId}/frames/${frameId}_${safeName}`;
  let thumbKey: string | undefined;

  const { deleteBlob, getBlob } = await import('../storage/opfs');

  try {
    await putBlob(blobKey, sourceFile, { strict: true, verify: true });
    const verifiedBlob = await getBlob(blobKey);
    if (!verifiedBlob || verifiedBlob.size === 0 || (sourceFile.size > 0 && verifiedBlob.size !== sourceFile.size)) {
      throw new Error(
        lang === 'ar'
          ? `فشل التحقق من حفظ الصورة "${sourceFile.name}" في التخزين المحلي.`
          : `Storage readback verification failed for "${sourceFile.name}".`
      );
    }

    const thumbBlob = await createThumbnailBlob(sourceFile, meta);
    if (thumbBlob && thumbBlob.size > 0) {
      thumbKey = `projects/${projectId}/thumbs/${frameId}.jpg`;
      try {
        await putBlob(thumbKey, thumbBlob, { verify: true });
      } catch {
        // Thumbnail is optional; clean up partial thumb without failing the verified original
        await deleteBlob(thumbKey).catch(() => undefined);
        thumbKey = undefined;
      }
    }

    let quality;
    try {
      const analyzed = await engineBridge.analyzeFrame(sourceFile, meta.orientation);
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
      name: sourceFile.name,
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
  } catch (err) {
    // Clean up any partial orphaned blobs written for this failed frame only
    await deleteBlob(blobKey).catch(() => undefined);
    if (thumbKey) await deleteBlob(thumbKey).catch(() => undefined);
    throw err;
  }
}
