import { drawTransformedMedia } from './imageTransform';
import type {
  EntranceAnimationType,
  ImageSlotRecord,
  LayoutSettings,
  RelativeRect,
  SwatchBarConfig,
  TextElementRecord,
} from '../types/template';

function drawRoundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(Math.max(0, r), w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function createSlotClipPath(
  ctx: CanvasRenderingContext2D,
  slot: Pick<ImageSlotRecord, 'shape' | 'points'>,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  radiusPx: number,
  marginX: number,
  marginY: number,
  innerW: number,
  innerH: number
) {
  ctx.beginPath();
  if (slot.shape === 'circle') {
    const cx = sx + sw / 2;
    const cy = sy + sh / 2;
    const rad = Math.min(sw, sh) / 2;
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.closePath();
  } else if (slot.shape === 'polygon' && Array.isArray(slot.points) && slot.points.length >= 3) {
    slot.points.forEach(([px, py], idx) => {
      const vx = marginX + px * innerW;
      const vy = marginY + py * innerH;
      if (idx === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    });
    ctx.closePath();
  } else {
    drawRoundedRectPath(ctx, sx, sy, sw, sh, radiusPx);
  }
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = String(text || '').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export interface RenderCompositionOptions {
  isExport?: boolean;
  bgVideo?: HTMLVideoElement | null;
  elapsedSec?: number | null;
  entranceType?: EntranceAnimationType;
}

export function renderComposition(
  canvas: HTMLCanvasElement,
  projectState: {
    canvas: { width: number; height: number };
    slots: ImageSlotRecord[];
    textElements: TextElementRecord[];
    swatchBar?: SwatchBarConfig | null;
    layoutSettings: LayoutSettings;
  },
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null,
  options: RenderCompositionOptions = {}
) {
  const isExport = Boolean(options.isExport);
  const bgVideo = options.bgVideo || null;
  const elapsedSec = typeof options.elapsedSec === 'number' ? options.elapsedSec : null;
  const entranceType: EntranceAnimationType = options.entranceType || 'none';

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const cfg = projectState.layoutSettings;

  ctx.clearRect(0, 0, W, H);

  // 1. Background Layer (Video with dim scrim OR Transparent/Gradient/Solid)
  if (bgVideo && bgVideo.readyState >= 2) {
    drawTransformedMedia(ctx, bgVideo, 0, 0, W, H, { fitMode: 'cover' });
    const overlayAlpha = typeof cfg.bgOverlayOpacity === 'number' ? cfg.bgOverlayOpacity : 0;
    if (overlayAlpha > 0) {
      ctx.fillStyle = `rgba(10, 8, 22, ${Math.min(0.85, Math.max(0, overlayAlpha))})`;
      ctx.fillRect(0, 0, W, H);
    }
  } else if (cfg.bgType === 'transparent') {
    if (!isExport) {
      const sz = Math.max(12, Math.round(W / 40));
      for (let y = 0; y < H; y += sz) {
        for (let x = 0; x < W; x += sz) {
          ctx.fillStyle = (Math.floor(x / sz) + Math.floor(y / sz)) % 2 === 0 ? '#252038' : '#1b162b';
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }
  } else if (cfg.bgType === 'gradient') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, cfg.bgColor || '#ffffff');
    grad.addColorStop(1, cfg.bgGradientEnd || '#e9d5ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = cfg.bgColor || '#ffffff';
    ctx.fillRect(0, 0, W, H);
  }

  const marginX = W * (cfg.margin || 0);
  const marginY = H * (cfg.margin || 0);
  const innerW = W - marginX * 2;
  const innerH = H - marginY * 2;
  const gapPx = Math.min(W, H) * (cfg.gap || 0);
  const scaleFactor = H / 1000;
  const radiusPx = (cfg.borderRadius || 0) * scaleFactor;

  let floatingOrder = 0;

  // 2. Render Image Slots
  for (const slot of projectState.slots) {
    const asset = assetResolver(slot.assetId);
    const hasImage = Boolean(asset && asset.img);

    if (!hasImage && bgVideo && slot.slotId === 'slot_hero_bg') {
      continue;
    }

    if (!hasImage && isExport && cfg.emptySlotMode !== 'framed') {
      continue;
    }

    const sx = marginX + slot.rect.x * innerW + gapPx / 2;
    const sy = marginY + slot.rect.y * innerH + gapPx / 2;
    const sw = Math.max(4, slot.rect.w * innerW - gapPx);
    const sh = Math.max(4, slot.rect.h * innerH - gapPx);
    const isFloating = slot.role === 'floating';
    const effRadius = isFloating ? Math.max(radiusPx, 12 * scaleFactor) : radiusPx;

    const baseOpacity = typeof slot.opacity === 'number' ? Math.max(0.05, Math.min(1, slot.opacity)) : 1;
    const cardAngleDeg = typeof slot.cardRotation === 'number' ? slot.cardRotation : 0;

    let animAlpha = 1;
    let animTranslateY = 0;
    let animScale = 1;

    if (isFloating && elapsedSec !== null && entranceType !== 'none') {
      const delay = floatingOrder * 0.22;
      const duration = 0.65;
      const rawT = Math.max(0, Math.min(1, (elapsedSec - delay) / duration));
      const eased = easeOutCubic(rawT);
      animAlpha = eased;
      if (entranceType === 'slideUp') {
        animTranslateY = (1 - eased) * (H * 0.08);
      } else if (entranceType === 'zoomIn') {
        animScale = 0.78 + 0.22 * eased;
      }
      floatingOrder++;
    }

    ctx.save();
    ctx.globalAlpha = baseOpacity * animAlpha;

    if (animTranslateY !== 0 || animScale !== 1 || cardAngleDeg !== 0) {
      const cx = sx + sw / 2;
      const cy = sy + sh / 2;
      ctx.translate(cx, cy + animTranslateY);
      if (cardAngleDeg !== 0) {
        ctx.rotate((cardAngleDeg * Math.PI) / 180);
      }
      if (animScale !== 1) {
        ctx.scale(animScale, animScale);
      }
      ctx.translate(-cx, -cy);
    }

    if (hasImage) {
      if (cfg.shadowBlur > 0 || isFloating) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
        ctx.shadowBlur = (cfg.shadowBlur || 18) * scaleFactor;
        ctx.shadowOffsetY = (cfg.shadowBlur || 18) * 0.35 * scaleFactor;
        createSlotClipPath(ctx, slot, sx, sy, sw, sh, effRadius, marginX, marginY, innerW, innerH);
        ctx.fillStyle = cfg.bgColor === 'transparent' ? '#000000' : cfg.bgColor || '#ffffff';
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      createSlotClipPath(ctx, slot, sx, sy, sw, sh, effRadius, marginX, marginY, innerW, innerH);
      ctx.clip();
      drawTransformedMedia(ctx, asset!.img, sx, sy, sw, sh, slot.transform);
      ctx.restore();

      const bWidth = isFloating ? Math.max(cfg.borderWidth, 3) : cfg.borderWidth;
      if (bWidth > 0 && slot.slotId !== 'slot_hero_bg') {
        ctx.save();
        createSlotClipPath(ctx, slot, sx, sy, sw, sh, effRadius, marginX, marginY, innerW, innerH);
        ctx.lineWidth = bWidth * scaleFactor;
        ctx.strokeStyle = cfg.borderColor || '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.save();
      createSlotClipPath(ctx, slot, sx, sy, sw, sh, effRadius, marginX, marginY, innerW, innerH);
      ctx.fillStyle = isFloating ? 'rgba(20, 15, 38, 0.55)' : cfg.emptySlotColor || 'rgba(139, 92, 246, 0.1)';
      ctx.fill();
      if (isExport && cfg.emptySlotMode === 'framed') {
        ctx.lineWidth = Math.max(2, (cfg.borderWidth || 2) * scaleFactor);
        ctx.strokeStyle = cfg.emptySlotBorderColor || 'rgba(139, 92, 246, 0.45)';
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // 3. Render Text Elements
  for (const txt of projectState.textElements) {
    if (!txt.visible) continue;
    const tx = marginX + txt.rect.x * innerW + gapPx / 2;
    const ty = marginY + txt.rect.y * innerH + gapPx / 2;
    const tw = Math.max(10, txt.rect.w * innerW - gapPx);
    const th = Math.max(10, txt.rect.h * innerH - gapPx);
    const pad = (txt.padding || 8) * scaleFactor;

    const hasTextBg = Boolean(txt.bgColor && txt.bgColor.trim().toLowerCase() !== 'transparent');
    if (hasTextBg) {
      ctx.save();
      drawRoundedRectPath(ctx, tx, ty, tw, th, Math.min(Math.max(radiusPx, 10 * scaleFactor), 16 * scaleFactor));
      ctx.fillStyle = txt.bgColor;
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(tx, ty, tw, th);
    ctx.clip();

    const fontSizePx = Math.max(10, Math.round((txt.fontSize || 24) * scaleFactor));
    ctx.font = `${txt.fontWeight || 'normal'} ${fontSizePx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif`;
    ctx.fillStyle = txt.color || '#17122b';
    ctx.textBaseline = 'top';

    const isArabic = /[\u0600-\u06FF]/.test(txt.text);
    ctx.direction = isArabic ? 'rtl' : 'ltr';
    ctx.textAlign = txt.align || (isArabic ? 'right' : 'left');

    const lines = wrapTextLines(ctx, txt.text, Math.max(20, tw - pad * 2));
    const lineHeight = fontSizePx * 1.32;
    const totalTextH = lines.length * lineHeight;
    let startY = ty + Math.max(pad, (th - totalTextH) / 2);

    let drawX = tx + pad;
    if (ctx.textAlign === 'center') drawX = tx + tw / 2;
    else if (ctx.textAlign === 'right') drawX = tx + tw - pad;

    for (const line of lines) {
      if (startY + lineHeight > ty + th + 2) break;
      ctx.fillText(line, drawX, startY);
      startY += lineHeight;
    }
    ctx.restore();
  }

  // 4. Render Color Swatches Bar
  const sb = projectState.swatchBar;
  if (sb && sb.enabled && Array.isArray(sb.items) && sb.items.length > 0) {
    const bx = marginX + (sb.rect?.x ?? 0.04) * innerW;
    const by = marginY + (sb.rect?.y ?? 0.80) * innerH;
    const bw = (sb.rect?.w ?? 0.92) * innerW;
    const bh = (sb.rect?.h ?? 0.16) * innerH;

    const count = sb.items.length;
    const itemSize = Math.min((sb.size || 46) * scaleFactor, (bw - (count - 1) * 8 * scaleFactor) / count);
    const itemGap = Math.min((sb.gap || 18) * scaleFactor, Math.max(4 * scaleFactor, (bw - count * itemSize) / Math.max(1, count)));
    const totalRowW = count * itemSize + (count - 1) * itemGap;
    const startX = bx + (bw - totalRowW) / 2;
    const centerY = by + (sb.showLabels ? bh * 0.36 : bh * 0.5);

    const isDarkBg = cfg.bgColor === '#000000' || cfg.bgColor === '#0d0a1a' || cfg.bgColor.toLowerCase().startsWith('#0') || Boolean(bgVideo && bgVideo.readyState >= 2);

    sb.items.forEach((sw, idx) => {
      const ix = startX + idx * (itemSize + itemGap);
      const iy = centerY - itemSize / 2;

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 6 * scaleFactor;
      ctx.shadowOffsetY = 2 * scaleFactor;

      if (sb.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(ix + itemSize / 2, centerY, itemSize / 2, 0, Math.PI * 2);
        ctx.closePath();
      } else {
        const r = sb.shape === 'rounded' ? Math.min(10 * scaleFactor, itemSize * 0.24) : 2 * scaleFactor;
        drawRoundedRectPath(ctx, ix, iy, itemSize, itemSize, r);
      }

      ctx.fillStyle = sw.color || '#8b5cf6';
      ctx.fill();

      if ((sb.borderWidth || 0) > 0) {
        ctx.shadowColor = 'transparent';
        ctx.lineWidth = (sb.borderWidth || 2) * scaleFactor;
        ctx.strokeStyle = sb.borderColor || '#ffffff';
        ctx.stroke();
      }
      ctx.restore();

      if (sb.showLabels && sw.label) {
        ctx.save();
        const lblSize = Math.max(10, Math.round(15 * scaleFactor));
        ctx.font = `600 ${lblSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif`;
        ctx.fillStyle = isDarkBg ? '#ffffff' : '#17122b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(sw.label, ix + itemSize / 2, iy + itemSize + 6 * scaleFactor);
        ctx.restore();
      }
    });
  }
}

export function computeRectPixels(normRect: RelativeRect, displayW: number, displayH: number, layoutSettings: LayoutSettings) {
  const marginX = displayW * (layoutSettings.margin || 0);
  const marginY = displayH * (layoutSettings.margin || 0);
  const innerW = displayW - marginX * 2;
  const innerH = displayH - marginY * 2;
  const gapPx = Math.min(displayW, displayH) * (layoutSettings.gap || 0);
  return {
    x: marginX + normRect.x * innerW + gapPx / 2,
    y: marginY + normRect.y * innerH + gapPx / 2,
    w: Math.max(4, normRect.w * innerW - gapPx),
    h: Math.max(4, normRect.h * innerH - gapPx),
  };
}

export function computeSlotPixelRect(slot: Pick<ImageSlotRecord, 'rect'>, displayW: number, displayH: number, layoutSettings: LayoutSettings) {
  return computeRectPixels(slot.rect, displayW, displayH, layoutSettings);
}
