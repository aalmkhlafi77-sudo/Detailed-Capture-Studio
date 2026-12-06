// Flat high-resolution exporter supporting PNG, JPEG, WebP & lossless TIFF (via UTIF)
// with non-destructive geometric/tonal edits and optional measurement & label vector overlay.
import UTIF from 'utif';
import { applyEditColorRGBA, makeEditTransform, mapCanvasToExportPoint } from './edits';
import { applyH3 } from './geom';
import { computeMeasurement } from './measure';
import { getBlob } from '../storage/opfs';
import type { ProjectRecord } from '../types/project';

export interface FlatExportOptions {
  format: 'png' | 'jpeg' | 'webp' | 'tiff';
  scaleFactor: number; // e.g., 1, 0.5, 0.25
  quality: number;     // 0.5..1.0 for jpeg/webp
  includeMeasurements: boolean;
  stripExif: boolean;
  onProgress?: (fraction: number, label: string) => void;
}

const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_PIXELS = 67_108_864; // 64 MP safe ceiling in browser RAM

async function loadTileBitmap(projectId: string, runId: string, key: string): Promise<ImageBitmap | null> {
  const blob = await getBlob(`projects/${projectId}/runs/${runId}/tiles/${key}`);
  if (!blob) return null;
  return createImageBitmap(blob);
}

function drawMeasurementsOverlay(
  ctx: CanvasRenderingContext2D,
  project: ProjectRecord,
  scaleX: number,
  scaleY: number,
  outW: number,
  outH: number,
  editScale: number
): void {
  const manifest = project.result;
  if (!manifest) return;
  const T = makeEditTransform(project.edits, manifest.width, manifest.height);

  const fontPx = Math.max(13, Math.round(Math.min(outW, outH) * 0.016));
  const strokeW = Math.max(2, Math.round(fontPx * 0.16));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", sans-serif`;

  const mapPt = (ox: number, oy: number) => {
    const ep = mapCanvasToExportPoint({ x: ox, y: oy }, scaleX, scaleY, T);
    return { x: ep.x * editScale, y: ep.y * editScale };
  };

  if (project.calibration) {
    const c = project.calibration;
    const p1 = mapPt(c.x1, c.y1);
    const p2 = mapPt(c.x2, c.y2);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const tag = `Ref: ${c.length} ${c.unit}`;
    const tw = ctx.measureText(tag).width + 14;
    ctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
    ctx.fillRect(mx - tw / 2, my - fontPx - 10, tw, fontPx + 10);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(tag, mx - tw / 2 + 7, my - 8);
  }

  for (const m of project.measurements) {
    const p1 = mapPt(m.x1, m.y1);
    const p2 = mapPt(m.x2, m.y2);
    const res = computeMeasurement(m.x1, m.y1, m.x2, m.y2, project.calibration, project.frames);
    const label = res.calibrated && res.value !== undefined
      ? `${m.label}: ${res.value.toFixed(1)} ± ${res.sigma?.toFixed(1) ?? '0.0'} ${res.unit}`
      : `${m.label}: ${Math.round(res.canvasPx)} px`;

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    for (const pt of [p1, p2]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, strokeW * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const tw = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(9, 13, 22, 0.86)';
    ctx.fillRect(mx - tw / 2, my - fontPx - 12, tw, fontPx + 12);
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(label, mx - tw / 2 + 8, my - 9);
  }

  ctx.restore();
}

export async function exportFlatImage(project: ProjectRecord, opts: FlatExportOptions): Promise<{
  blob: Blob;
  width: number;
  height: number;
}> {
  const manifest = project.result;
  if (!manifest) {
    throw new Error('Fuse the project before exporting a flat image.');
  }

  const T = makeEditTransform(project.edits, manifest.width, manifest.height);
  const outW = Math.max(1, Math.round(T.w * opts.scaleFactor));
  const outH = Math.max(1, Math.round(T.h * opts.scaleFactor));

  if (outW > MAX_CANVAS_SIDE || outH > MAX_CANVAS_SIDE || outW * outH > MAX_CANVAS_PIXELS) {
    throw new Error(
      `Export dimensions ${outW} × ${outH} px exceed the safe browser single-canvas limit (${MAX_CANVAS_PIXELS / 1e6} MP). Reduce export scale or choose Deep Zoom (DZI) export.`
    );
  }

  opts.onProgress?.(0.08, 'Assembling base canvas');
  // Choose closest pyramid level whose resolution covers our requested target cleanly
  const targetRatio = Math.min(1, opts.scaleFactor);
  let chosenLevel = manifest.maxLevel;
  for (let L = manifest.maxLevel; L >= 0; L--) {
    const lvlScale = 1 / (1 << (manifest.maxLevel - L));
    if (lvlScale >= targetRatio * 0.98) {
      chosenLevel = L;
    } else {
      break;
    }
  }

  const lvlDiv = 1 << (manifest.maxLevel - chosenLevel);
  const lvlW = Math.max(1, Math.ceil(manifest.width / lvlDiv));
  const lvlH = Math.max(1, Math.ceil(manifest.height / lvlDiv));
  const cols = Math.ceil(lvlW / manifest.tileSize);
  const rows = Math.ceil(lvlH / manifest.tileSize);

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = lvlW;
  srcCanvas.height = lvlH;
  const sCtx = srcCanvas.getContext('2d')!;
  let loaded = 0;
  const totalTiles = cols * rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bmp = await loadTileBitmap(project.id, manifest.runId, `${chosenLevel}/${c}_${r}`);
      if (bmp) {
        sCtx.drawImage(bmp, c * manifest.tileSize, r * manifest.tileSize);
        bmp.close();
      }
      loaded++;
      if (loaded % 6 === 0 || loaded === totalTiles) {
        opts.onProgress?.(0.1 + 0.45 * (loaded / totalTiles), `Reading tiles (${loaded}/${totalTiles})`);
      }
    }
  }

  opts.onProgress?.(0.6, 'Applying geometric & color edits');
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext('2d')!;

  if (T.identity && !T.hasColor) {
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(srcCanvas, 0, 0, outW, outH);
  } else {
    // General inverse homography / edit resampling onto output buffer
    const srcImg = sCtx.getImageData(0, 0, lvlW, lvlH).data;
    const outImg = oCtx.createImageData(outW, outH);
    const dst = outImg.data;
    const lvlScaleX = lvlW / manifest.width;
    const lvlScaleY = lvlH / manifest.height;

    for (let y = 0; y < outH; y++) {
      const ey = (y + 0.5) / opts.scaleFactor;
      for (let x = 0; x < outW; x++) {
        const ex = (x + 0.5) / opts.scaleFactor;
        const bp = applyH3(T.Minv, ex, ey);
        const sx = bp.x * lvlScaleX - 0.5;
        const sy = bp.y * lvlScaleY - 0.5;
        const di = (y * outW + x) * 4;
        if (sx < -0.5 || sy < -0.5 || sx >= lvlW - 0.5 || sy >= lvlH - 0.5) {
          dst[di] = 12;
          dst[di + 1] = 16;
          dst[di + 2] = 24;
          dst[di + 3] = 255;
          continue;
        }
        const cx = Math.max(0, Math.min(lvlW - 1, sx));
        const cy = Math.max(0, Math.min(lvlH - 1, sy));
        const x0 = Math.floor(cx);
        const y0 = Math.floor(cy);
        const x1 = Math.min(lvlW - 1, x0 + 1);
        const y1 = Math.min(lvlH - 1, y0 + 1);
        const fx = cx - x0;
        const fy = cy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const i00 = (y0 * lvlW + x0) * 4;
        const i10 = (y0 * lvlW + x1) * 4;
        const i01 = (y1 * lvlW + x0) * 4;
        const i11 = (y1 * lvlW + x1) * 4;
        dst[di] = Math.round(srcImg[i00] * w00 + srcImg[i10] * w10 + srcImg[i01] * w01 + srcImg[i11] * w11);
        dst[di + 1] = Math.round(srcImg[i00 + 1] * w00 + srcImg[i10 + 1] * w10 + srcImg[i01 + 1] * w01 + srcImg[i11 + 1] * w11);
        dst[di + 2] = Math.round(srcImg[i00 + 2] * w00 + srcImg[i10 + 2] * w10 + srcImg[i01 + 2] * w01 + srcImg[i11 + 2] * w11);
        dst[di + 3] = 255;
      }
    }
    if (T.hasColor) {
      applyEditColorRGBA(dst, T);
    }
    oCtx.putImageData(outImg, 0, 0);
  }

  // Release intermediate buffer promptly
  srcCanvas.width = 0;
  srcCanvas.height = 0;

  if (opts.includeMeasurements) {
    drawMeasurementsOverlay(oCtx, project, manifest.scaleX, manifest.scaleY, outW, outH, opts.scaleFactor);
  }

  opts.onProgress?.(0.85, `Encoding ${opts.format.toUpperCase()}`);

  if (opts.format === 'tiff') {
    const rgba = oCtx.getImageData(0, 0, outW, outH).data;
    const tiffBuf = UTIF.encodeImage(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), outW, outH);
    outCanvas.width = 0;
    outCanvas.height = 0;
    return {
      blob: new Blob([tiffBuf], { type: 'image/tiff' }),
      width: outW,
      height: outH,
    };
  }

  const mime = opts.format === 'png' ? 'image/png' : opts.format === 'webp' ? 'image/webp' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Browser failed to encode ${opts.format}`))),
      mime,
      opts.format === 'png' ? undefined : opts.quality
    );
  });
  outCanvas.width = 0;
  outCanvas.height = 0;
  opts.onProgress?.(1, 'Done');
  return { blob, width: outW, height: outH };
}
