import { drawTransformedImage } from './imageTransform';
import type { ImageSlotRecord, LayoutSettings, TextElementRecord } from '../types/template';

function drawRoundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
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

export function renderComposition(
  canvas: HTMLCanvasElement,
  projectState: {
    canvas: { width: number; height: number };
    slots: ImageSlotRecord[];
    textElements: TextElementRecord[];
    layoutSettings: LayoutSettings;
  },
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null,
  options: { isExport?: boolean } = {}
) {
  const isExport = Boolean(options.isExport);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const cfg = projectState.layoutSettings;

  ctx.clearRect(0, 0, W, H);

  // 1. Background Layer
  if (cfg.bgType === 'transparent') {
    if (!isExport) {
      const sz = Math.max(12, Math.round(W / 40));
      for (let y = 0; y < H; y += sz) {
        for (let x = 0; x < W; x += sz) {
          ctx.fillStyle = (x / sz + y / sz) % 2 === 0 ? '#252038' : '#1b162b';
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

  // 2. Render Image Slots
  for (const slot of projectState.slots) {
    const asset = assetResolver(slot.assetId);
    const hasImage = Boolean(asset && asset.img);

    if (!hasImage && isExport && cfg.emptySlotMode !== 'framed') {
      continue;
    }

    const sx = marginX + slot.rect.x * innerW + gapPx / 2;
    const sy = marginY + slot.rect.y * innerH + gapPx / 2;
    const sw = Math.max(4, slot.rect.w * innerW - gapPx);
    const sh = Math.max(4, slot.rect.h * innerH - gapPx);

    if (hasImage) {
      ctx.save();
      if (cfg.shadowBlur > 0) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
        ctx.shadowBlur = cfg.shadowBlur * scaleFactor;
        ctx.shadowOffsetY = cfg.shadowBlur * 0.35 * scaleFactor;
        drawRoundedRectPath(ctx, sx, sy, sw, sh, radiusPx);
        ctx.fillStyle = cfg.bgColor === 'transparent' ? '#000000' : cfg.bgColor || '#ffffff';
        ctx.fill();
      }
      ctx.restore();

      ctx.save();
      drawRoundedRectPath(ctx, sx, sy, sw, sh, radiusPx);
      ctx.clip();
      drawTransformedImage(ctx, asset!.img, sx, sy, sw, sh, slot.transform);
      ctx.restore();

      if (cfg.borderWidth > 0) {
        ctx.save();
        drawRoundedRectPath(ctx, sx, sy, sw, sh, radiusPx);
        ctx.lineWidth = cfg.borderWidth * scaleFactor;
        ctx.strokeStyle = cfg.borderColor || '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.save();
      drawRoundedRectPath(ctx, sx, sy, sw, sh, radiusPx);
      ctx.fillStyle = cfg.emptySlotColor || 'rgba(139, 92, 246, 0.1)';
      ctx.fill();
      if (isExport && cfg.emptySlotMode === 'framed') {
        ctx.lineWidth = Math.max(2, (cfg.borderWidth || 2) * scaleFactor);
        ctx.strokeStyle = cfg.emptySlotBorderColor || 'rgba(139, 92, 246, 0.45)';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 3. Render Text Elements
  for (const txt of projectState.textElements) {
    if (!txt.visible) continue;
    const tx = marginX + txt.rect.x * innerW + gapPx / 2;
    const ty = marginY + txt.rect.y * innerH + gapPx / 2;
    const tw = Math.max(10, txt.rect.w * innerW - gapPx);
    const th = Math.max(10, txt.rect.h * innerH - gapPx);
    const pad = (txt.padding || 8) * scaleFactor;

    if (txt.bgColor && txt.bgColor !== 'transparent') {
      ctx.save();
      drawRoundedRectPath(ctx, tx, ty, tw, th, Math.min(radiusPx, 10 * scaleFactor));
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
}

export function computeSlotPixelRect(slot: ImageSlotRecord, displayW: number, displayH: number, layoutSettings: LayoutSettings) {
  const marginX = displayW * (layoutSettings.margin || 0);
  const marginY = displayH * (layoutSettings.margin || 0);
  const innerW = displayW - marginX * 2;
  const innerH = displayH - marginY * 2;
  const gapPx = Math.min(displayW, displayH) * (layoutSettings.gap || 0);
  return {
    x: marginX + slot.rect.x * innerW + gapPx / 2,
    y: marginY + slot.rect.y * innerH + gapPx / 2,
    w: Math.max(4, slot.rect.w * innerW - gapPx),
    h: Math.max(4, slot.rect.h * innerH - gapPx),
  };
}
