import { DEFAULT_TRANSFORM } from './templateSchema';
import type { ImageTransformState } from '../types/template';

export function drawTransformedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  transform?: Partial<ImageTransformState>
) {
  if (!img || !img.complete || img.naturalWidth === 0) return;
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

  const imgAspect = img.naturalWidth / img.naturalHeight;
  const boxAspect = targetW / targetH;

  let drawW: number, drawH: number;
  if (t.fitMode === 'contain') {
    if (imgAspect > boxAspect) {
      drawW = targetW;
      drawH = targetW / imgAspect;
    } else {
      drawH = targetH;
      drawW = targetH * imgAspect;
    }
  } else {
    if (imgAspect > boxAspect) {
      drawH = targetH;
      drawW = targetH * imgAspect;
    } else {
      drawW = targetW;
      drawH = targetW / imgAspect;
    }
  }

  drawW *= t.zoom;
  drawH *= t.zoom;

  const offsetX = (t.panX / 100) * targetW;
  const offsetY = (t.panY / 100) * targetH;

  ctx.drawImage(img, -drawW / 2 + offsetX, -drawH / 2 + offsetY, drawW, drawH);
  ctx.restore();
}
