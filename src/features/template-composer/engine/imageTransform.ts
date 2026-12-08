import { DEFAULT_TRANSFORM } from './templateSchema';
import type { ImageTransformState } from '../types/template';

export type RenderableMedia = HTMLImageElement | HTMLVideoElement;

function getMediaSize(media: RenderableMedia | null | undefined): { w: number; h: number } {
  if (!media) return { w: 0, h: 0 };
  if (typeof HTMLVideoElement !== 'undefined' && media instanceof HTMLVideoElement) {
    return { w: media.videoWidth || 0, h: media.videoHeight || 0 };
  }
  const img = media as HTMLImageElement;
  if (img.complete === false) return { w: 0, h: 0 };
  return { w: img.naturalWidth || 0, h: img.naturalHeight || 0 };
}

export function drawTransformedMedia(
  ctx: CanvasRenderingContext2D,
  media: RenderableMedia,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  transform?: Partial<ImageTransformState>
) {
  const { w: mediaW, h: mediaH } = getMediaSize(media);
  if (!mediaW || !mediaH || destW <= 0 || destH <= 0) return;
  const t = { ...DEFAULT_TRANSFORM(), ...(transform || {}) };

  ctx.save();
  ctx.beginPath();
  ctx.rect(destX, destY, destW, destH);
  ctx.clip();

  const cx = destX + destW / 2;
  const cy = destY + destH / 2;
  ctx.translate(cx, cy);

  const rad = (t.rotation * Math.PI) / 180;
  ctx.rotate(rad);
  ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);

  const isSwapped = t.rotation % 180 !== 0;
  const targetW = isSwapped ? destH : destW;
  const targetH = isSwapped ? destW : destH;

  const mediaAspect = mediaW / mediaH;
  const boxAspect = targetW / targetH;

  let drawW: number;
  let drawH: number;
  if (t.fitMode === 'contain') {
    if (mediaAspect > boxAspect) {
      drawW = targetW;
      drawH = targetW / mediaAspect;
    } else {
      drawH = targetH;
      drawW = targetH * mediaAspect;
    }
  } else {
    if (mediaAspect > boxAspect) {
      drawH = targetH;
      drawW = targetH * mediaAspect;
    } else {
      drawW = targetW;
      drawH = targetW / mediaAspect;
    }
  }

  drawW *= t.zoom;
  drawH *= t.zoom;

  const offsetX = (t.panX / 100) * targetW;
  const offsetY = (t.panY / 100) * targetH;

  ctx.drawImage(media, -drawW / 2 + offsetX, -drawH / 2 + offsetY, drawW, drawH);
  ctx.restore();
}

export function drawTransformedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  transform?: Partial<ImageTransformState>
) {
  drawTransformedMedia(ctx, img, destX, destY, destW, destH, transform);
}
