import { DEFAULT_TRANSFORM } from './templateSchema';
import type { ImageSlotRecord, RelativeRect } from '../types/template';

export type BannerSliceFitMode = 'cover' | 'stretch';

export interface CropRectPx {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Pure geometry calculator for lossless cropping of a master image across template slots.
 * Returns source pixel coordinates for each slot.
 */
export function computeBannerSliceCropRects(
  sourceWidth: number,
  sourceHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  slotRects: RelativeRect[],
  fitMode: BannerSliceFitMode = 'cover'
): CropRectPx[] {
  const safeSrcW = Math.max(2, sourceWidth);
  const safeSrcH = Math.max(2, sourceHeight);
  const canvasAspect = Math.max(0.05, canvasWidth / Math.max(1, canvasHeight));
  const imgAspect = safeSrcW / safeSrcH;

  let cropX = 0;
  let cropY = 0;
  let cropW = safeSrcW;
  let cropH = safeSrcH;

  if (fitMode === 'cover') {
    if (imgAspect > canvasAspect) {
      cropW = safeSrcH * canvasAspect;
      cropX = (safeSrcW - cropW) / 2;
    } else {
      cropH = safeSrcW / canvasAspect;
      cropY = (safeSrcH - cropH) / 2;
    }
  }

  return slotRects.map((rect) => ({
    sx: Math.max(0, cropX + rect.x * cropW),
    sy: Math.max(0, cropY + rect.y * cropH),
    sw: Math.max(2, Math.min(safeSrcW, rect.w * cropW)),
    sh: Math.max(2, Math.min(safeSrcH, rect.h * cropH)),
  }));
}

function canvasToBlob(canvas: HTMLCanvasElement, mime = 'image/png', quality = 0.96): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode sliced slot PNG'));
      },
      mime,
      quality
    );
  });
}

export interface BannerSliceResultSlot {
  slot: ImageSlotRecord;
  blob: Blob;
  fileName: string;
  naturalWidth: number;
  naturalHeight: number;
}

export async function sliceImageIntoSlots(
  sourceImg: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number,
  slots: ImageSlotRecord[],
  options: { baseName?: string; fitMode?: BannerSliceFitMode } = {}
): Promise<BannerSliceResultSlot[]> {
  const fitMode = options.fitMode || 'cover';
  const cleanBase = String(options.baseName || 'banner').replace(/\.[^/.]+$/, '') || 'banner';
  const cropRects = computeBannerSliceCropRects(
    sourceImg.naturalWidth,
    sourceImg.naturalHeight,
    canvasWidth,
    canvasHeight,
    slots.map((s) => s.rect),
    fitMode
  );

  const results: BannerSliceResultSlot[] = [];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const c = cropRects[i];
    const outW = fitMode === 'stretch' ? Math.max(4, Math.round(slot.rect.w * canvasWidth)) : Math.max(4, Math.round(c.sw));
    const outH = fitMode === 'stretch' ? Math.max(4, Math.round(slot.rect.h * canvasHeight)) : Math.max(4, Math.round(c.sh));

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = outW;
    sliceCanvas.height = outH;
    const ctx = sliceCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable for slicing');

    ctx.drawImage(sourceImg, c.sx, c.sy, c.sw, c.sh, 0, 0, outW, outH);
    const blob = await canvasToBlob(sliceCanvas, 'image/png', 0.96);

    sliceCanvas.width = 1;
    sliceCanvas.height = 1;

    results.push({
      slot: {
        ...slot,
        fileName: `${cleanBase}_part_${i + 1}.png`,
        naturalWidth: outW,
        naturalHeight: outH,
        mimeType: 'image/png',
        transform: DEFAULT_TRANSFORM(),
      },
      blob,
      fileName: `${cleanBase}_part_${i + 1}.png`,
      naturalWidth: outW,
      naturalHeight: outH,
    });
  }

  return results;
}
