// Out-of-core tiled image fusion, exposure/color tone matching, source provenance & Deep Zoom pyramid builder.
import type {
  CoverageReport,
  FrameRecord,
  FusionManifest,
  FusionSettings,
  FusionTileProvenance,
  SourceOverride,
} from '../types/project';
import { applyH3, FrameModel, type Pt } from './geom';
import { detailGain, sigmaAt } from './quality';
import type { DecodedFrameInput } from './registrar';

export interface EncodedTile {
  key: string; // `${level}/${col}_${row}`
  level: number;
  col: number;
  row: number;
  width: number;
  height: number;
  blob: Blob;
}

export interface FusionResultBundle {
  manifest: FusionManifest;
  tiles: EncodedTile[];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Catmull-Rom / bicubic sample for smooth genuine resampling without ringing halos. */
function sampleBicubicRGBA(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  outRgb: [number, number, number]
): void {
  const cx = Math.max(0, Math.min(w - 1, x));
  const cy = Math.max(0, Math.min(h - 1, y));
  const ix = Math.floor(cx);
  const iy = Math.floor(cy);
  const fx = cx - ix;
  const fy = cy - iy;

  const weight = (t: number) => {
    const a = -0.5;
    const at = Math.abs(t);
    if (at <= 1) return (a + 2) * at * at * at - (a + 3) * at * at + 1;
    if (at < 2) return a * at * at * at - 5 * a * at * at + 8 * a * at - 4 * a;
    return 0;
  };

  let r = 0;
  let g = 0;
  let b = 0;
  let wsum = 0;

  for (let m = -1; m <= 2; m++) {
    const sy = Math.max(0, Math.min(h - 1, iy + m));
    const wy = weight(fy - m);
    for (let n = -1; n <= 2; n++) {
      const sx = Math.max(0, Math.min(w - 1, ix + n));
      const idx = (sy * w + sx) * 4;
      if (rgba[idx + 3] < 128) continue;
      const wt = wy * weight(fx - n);
      r += rgba[idx] * wt;
      g += rgba[idx + 1] * wt;
      b += rgba[idx + 2] * wt;
      wsum += wt;
    }
  }
  const inv = wsum > 1e-6 ? 1 / wsum : 0;
  if (inv === 0) {
    const fallbackIdx = (Math.max(0, Math.min(h - 1, iy)) * w + Math.max(0, Math.min(w - 1, ix))) * 4;
    outRgb[0] = rgba[fallbackIdx];
    outRgb[1] = rgba[fallbackIdx + 1];
    outRgb[2] = rgba[fallbackIdx + 2];
    return;
  }
  outRgb[0] = r * inv;
  outRgb[1] = g * inv;
  outRgb[2] = b * inv;
}

function sampleBilinearRGBA(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  outRgb: [number, number, number]
): void {
  const cx = Math.max(0, Math.min(w - 1, x));
  const cy = Math.max(0, Math.min(h - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  outRgb[0] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
  outRgb[1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
  outRgb[2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
}

async function encodeTileCanvas(rgba: Uint8ClampedArray, w: number, h: number, format: 'png' | 'jpeg' | 'webp'): Promise<Blob> {
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  const quality = format === 'png' ? undefined : 0.92;
  if (typeof OffscreenCanvas !== 'undefined') {
    const oc = new OffscreenCanvas(w, h);
    const ctx = oc.getContext('2d')!;
    const imgData = new ImageData(new Uint8ClampedArray(rgba), w, h);
    ctx.putImageData(imgData, 0, 0);
    return oc.convertToBlob({ type: mime, quality });
  }
  throw new Error('OffscreenCanvas is required inside the Web Worker to encode image tiles.');
}

interface SourcePlan {
  label: number;
  frame: FrameRecord;
  decoded: DecodedFrameInput;
  model: FrameModel;
  toneA: [number, number, number];
  toneB: [number, number, number];
  bboxSeam: { x0: number; y0: number; x1: number; y1: number };
}

export async function runTiledFusion(
  overview: DecodedFrameInput,
  frameRecords: readonly FrameRecord[],
  decodedCloseups: Map<string, DecodedFrameInput>,
  coverage: CoverageReport,
  settings: FusionSettings,
  overrides: readonly SourceOverride[],
  inputHash: string,
  onProgress?: (stageIdx: number, stage: string, fraction: number, detail?: string) => void,
  checkAbort?: () => void
): Promise<FusionResultBundle> {
  const t0 = performance.now();
  const ovW = overview.width;
  const ovH = overview.height;
  const tileSize = settings.tileSize || 512;

  onProgress?.(6, 'Selecting detail sources', 0.05, 'Planning output grid');

  const activeRecords = frameRecords.filter(
    (f) =>
      f.role === 'closeup' &&
      !f.removed &&
      f.included &&
      (f.reg?.status === 'verified' || f.reg?.status === 'manual') &&
      f.reg.H?.length === 9 &&
      decodedCloseups.has(f.id)
  );

  // Output scale S from 75th/80th percentile effective detail gain, capped by user settings & browser safety
  const gains: number[] = [];
  for (const r of activeRecords) {
    const fm = new FrameModel(r.meta.width, r.meta.height, r.reg!.H!, r.reg?.k1 ?? 0);
    const cc = fm.toCanvas({ x: fm.w * 0.5, y: fm.h * 0.5 });
    gains.push(detailGain(fm.scaleAt(cc), sigmaAt(r.quality, fm.w * 0.5, fm.h * 0.5, fm.w, fm.h), sigmaAt(overview.quality, cc.x, cc.y, ovW, ovH)));
  }
  gains.sort((a, b) => a - b);
  let S = activeRecords.length > 0 ? Math.max(coverage.p80GainCovered, gains[Math.min(gains.length - 1, Math.floor(gains.length * 0.75))]) : 1.0;
  const maxMpScale = Math.sqrt((settings.maxOutputMP * 1e6) / Math.max(1, ovW * ovH));
  S = Math.max(1.0, Math.min(S, settings.maxScale, maxMpScale));
  S = Math.round(S * 100) / 100;

  const W = Math.max(1, Math.round(S * ovW));
  const H = Math.max(1, Math.round(S * ovH));
  const scaleX = W / ovW;
  const scaleY = H / ovH;

  let maxLevel = 0;
  while (1 << maxLevel < Math.max(W, H)) maxLevel++;

  // Seam grid <= ~420k cells for responsive Web Worker MRF-like selection & provenance lookup
  let seamScale = 1;
  while ((W / seamScale) * (H / seamScale) > 360000) seamScale++;
  const seamW = Math.max(1, Math.ceil(W / seamScale));
  const seamH = Math.max(1, Math.ceil(H / seamScale));

  const sources: SourcePlan[] = [];
  const rgbTmp = [0, 0, 0] as [number, number, number];
  const ovRgbTmp = [0, 0, 0] as [number, number, number];

  // Low-frequency affine tone matching per close-up toward overview
  for (let idx = 0; idx < activeRecords.length; idx++) {
    checkAbort?.();
    const rec = activeRecords[idx];
    const dec = decodedCloseups.get(rec.id)!;
    const fm = new FrameModel(dec.width, dec.height, rec.reg!.H!, rec.reg?.k1 ?? 0);
    onProgress?.(6, 'Matching exposure & colour', 0.1 + 0.12 * ((idx + 1) / Math.max(1, activeRecords.length)), rec.name);

    const fp = fm.footprint();
    const bx0 = Math.max(0, Math.floor((Math.min(...fp.map((p) => p.x)) * scaleX) / seamScale));
    const by0 = Math.max(0, Math.floor((Math.min(...fp.map((p) => p.y)) * scaleY) / seamScale));
    const bx1 = Math.min(seamW - 1, Math.ceil((Math.max(...fp.map((p) => p.x)) * scaleX) / seamScale));
    const by1 = Math.min(seamH - 1, Math.ceil((Math.max(...fp.map((p) => p.y)) * scaleY) / seamScale));

    // Sample up to 600 points inside footprint to compute per-channel affine tone alignment to overview
    const sumO = [0, 0, 0];
    const sumC = [0, 0, 0];
    const sumCC = [0, 0, 0];
    const sumCO = [0, 0, 0];
    let nPts = 0;

    for (let gy = 1; gy <= 20; gy++) {
      for (let gx = 1; gx <= 20; gx++) {
        const fx = (gx / 21) * fm.w;
        const fy = (gy / 21) * fm.h;
        const c = fm.toCanvas({ x: fx, y: fy });
        if (c.x < 1 || c.y < 1 || c.x >= ovW - 1 || c.y >= ovH - 1) continue;
        sampleBilinearRGBA(dec.rgba, dec.width, dec.height, fx - 0.5, fy - 0.5, rgbTmp);
        sampleBilinearRGBA(overview.rgba, ovW, ovH, c.x - 0.5, c.y - 0.5, ovRgbTmp);
        const mxC = Math.max(rgbTmp[0], rgbTmp[1], rgbTmp[2]);
        const mxO = Math.max(ovRgbTmp[0], ovRgbTmp[1], ovRgbTmp[2]);
        if (mxC < 8 || mxC > 247 || mxO < 8 || mxO > 247) continue;
        for (let ch = 0; ch < 3; ch++) {
          const vc = rgbTmp[ch] / 255;
          const vo = ovRgbTmp[ch] / 255;
          sumC[ch] += vc;
          sumO[ch] += vo;
          sumCC[ch] += vc * vc;
          sumCO[ch] += vc * vo;
        }
        nPts++;
      }
    }

    const toneA: [number, number, number] = [1, 1, 1];
    const toneB: [number, number, number] = [0, 0, 0];
    if (nPts > 20) {
      for (let ch = 0; ch < 3; ch++) {
        const mC = sumC[ch] / nPts;
        const mO = sumO[ch] / nPts;
        const varC = sumCC[ch] / nPts - mC * mC;
        const cov = sumCO[ch] / nPts - mC * mO;
        const gain = mC > 0.01 ? Math.max(0.55, Math.min(1.85, mO / mC)) : 1.0;
        let a = gain;
        let b = 0;
        if (varC > 0.01) {
          a = Math.max(0.9 * gain, Math.min(1.1 * gain, cov / varC));
          b = Math.max(-0.08, Math.min(0.08, mO - a * mC));
        }
        toneA[ch] = a;
        toneB[ch] = b;
      }
    }

    sources.push({
      label: idx + 1,
      frame: rec,
      decoded: dec,
      model: fm,
      toneA,
      toneB,
      bboxSeam: { x0: bx0, y0: by0, x1: bx1, y1: by1 },
    });
  }

  // Stage 6: Build seam label & detail grids at seam resolution
  const labelGrid = new Uint16Array(seamW * seamH); // 0 = overview
  const detailGrid = new Float32Array(seamW * seamH).fill(1.0);
  const qGrid = new Float32Array(seamW * seamH).fill(1.0);

  for (const sp of sources) {
    const bits = sp.frame.reg?.maskBits;
    const mgw = sp.frame.reg?.maskW ?? 0;
    const mgh = sp.frame.reg?.maskH ?? 0;
    const edge = 0.07 * Math.min(sp.model.w, sp.model.h);

    for (let sy = sp.bboxSeam.y0; sy <= sp.bboxSeam.y1; sy++) {
      for (let sx = sp.bboxSeam.x0; sx <= sp.bboxSeam.x1; sx++) {
        const cx = ((sx + 0.5) * seamScale) / scaleX;
        const cy = ((sy + 0.5) * seamScale) / scaleY;
        const p = sp.model.toFrame({ x: cx, y: cy });
        if (p.x < 2 || p.y < 2 || p.x >= sp.model.w - 2 || p.y >= sp.model.h - 2) continue;

        if (bits && mgw > 0 && mgh > 0) {
          const mcx = Math.min(mgw - 1, Math.max(0, Math.floor((p.x / sp.model.w) * mgw)));
          const mcy = Math.min(mgh - 1, Math.max(0, Math.floor((p.y / sp.model.h) * mgh)));
          if (bits[mcy * mgw + mcx] === '1') continue;
        }

        // Check user source overrides in canvas coordinates
        let excluded = false;
        let preferredBoost = 1.0;
        for (const ov of overrides) {
          const d2 = (cx - ov.x) ** 2 + (cy - ov.y) ** 2;
          if (d2 > ov.r * ov.r) continue;
          if (ov.frameId === sp.frame.id) {
            if (ov.mode === 'exclude') excluded = true;
            else preferredBoost = 50.0;
          } else if (ov.frameId === 'overview' && ov.mode === 'prefer') {
            excluded = true;
          }
        }
        if (excluded) continue;

        const g = detailGain(
          sp.model.scaleAt({ x: cx, y: cy }),
          sigmaAt(sp.frame.quality, p.x, p.y, sp.model.w, sp.model.h),
          sigmaAt(overview.quality, cx, cy, ovW, ovH)
        );
        const db = Math.min(p.x, p.y, sp.model.w - p.x, sp.model.h - p.y);
        const fall = 0.55 + 0.45 * Math.min(1, Math.max(0, db / edge));
        const qVal = Math.max(1.05, Math.min(g, S) * fall) * preferredBoost;

        const idx = sy * seamW + sx;
        if (qVal > qGrid[idx]) {
          qGrid[idx] = qVal;
          labelGrid[idx] = sp.label;
          detailGrid[idx] = Math.max(1.0, Math.min(S, g));
        }
      }
    }
  }

  // Stage 7: Render full-res maxLevel tiles with smooth multi-source border feathering across 24px overlap band
  const colsMax = Math.ceil(W / tileSize);
  const rowsMax = Math.ceil(H / tileSize);
  const totalMaxTiles = colsMax * rowsMax;
  const tiles: EncodedTile[] = [];
  const provenance: Record<string, FusionTileProvenance[]> = {};

  // Store raw RGBA tiles at maxLevel in memory map ONLY for pyramid downsampling, releasing level-by-level
  const levelRgba = new Map<string, { w: number; h: number; rgba: Uint8ClampedArray }>();
  const tileFormat: 'png' | 'jpeg' = settings.preset === 'low_memory' ? 'jpeg' : 'png';

  const sampleLabel = (ox: number, oy: number): number => {
    const sx = Math.min(seamW - 1, Math.max(0, Math.floor(ox / seamScale)));
    const sy = Math.min(seamH - 1, Math.max(0, Math.floor(oy / seamScale)));
    return labelGrid[sy * seamW + sx];
  };

  let doneTiles = 0;
  for (let tr = 0; tr < rowsMax; tr++) {
    for (let tc = 0; tc < colsMax; tc++) {
      checkAbort?.();
      const x0 = tc * tileSize;
      const y0 = tr * tileSize;
      const tw = Math.min(tileSize, W - x0);
      const th = Math.min(tileSize, H - y0);
      const tileRgba = new Uint8ClampedArray(tw * th * 4);
      const labelCounts = new Map<number, number>();

      // Identify labels appearing in or near this tile (with seam margin)
      const present = new Set<number>([0]);
      const sx0 = Math.max(0, Math.floor((x0 - 16) / seamScale));
      const sy0 = Math.max(0, Math.floor((y0 - 16) / seamScale));
      const sx1 = Math.min(seamW - 1, Math.ceil((x0 + tw + 16) / seamScale));
      const sy1 = Math.min(seamH - 1, Math.ceil((y0 + th + 16) / seamScale));
      for (let sy = sy0; sy <= sy1; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          present.add(labelGrid[sy * seamW + sx]);
        }
      }

      const activeList = Array.from(present).filter((l) => l > 0);
      const blendRadius = Math.max(4, Math.min(18, Math.round(seamScale * 1.5)));

      for (let y = 0; y < th; y++) {
        // Cooperative cancellation granularity: check every 32 rows so a
        // multi-megapixel tile cannot block the worker for minutes.
        if ((y & 31) === 0) checkAbort?.();
        const oy = y0 + y + 0.5;
        for (let x = 0; x < tw; x++) {
          const ox = x0 + x + 0.5;
          const cx = ox / scaleX;
          const cy = oy / scaleY;
          const primaryLabel = sampleLabel(ox, oy);
          labelCounts.set(primaryLabel, (labelCounts.get(primaryLabel) ?? 0) + 1);

          const pIdx = (y * tw + x) * 4;
          if (activeList.length === 0 || primaryLabel === 0) {
            sampleBicubicRGBA(overview.rgba, ovW, ovH, cx - 0.5, cy - 0.5, ovRgbTmp);
            tileRgba[pIdx] = clampByte(ovRgbTmp[0]);
            tileRgba[pIdx + 1] = clampByte(ovRgbTmp[1]);
            tileRgba[pIdx + 2] = clampByte(ovRgbTmp[2]);
            tileRgba[pIdx + 3] = 255;
            continue;
          }

          // Check 4 neighborhood seam probes for smooth multi-band feathering at seam edges
          const nLeft = sampleLabel(Math.max(0, ox - blendRadius), oy);
          const nRight = sampleLabel(Math.min(W - 1, ox + blendRadius), oy);
          const nUp = sampleLabel(ox, Math.max(0, oy - blendRadius));
          const nDown = sampleLabel(ox, Math.min(H - 1, oy + blendRadius));

          const renderLabelRgb = (lbl: number, out: [number, number, number]): boolean => {
            if (lbl === 0) {
              sampleBicubicRGBA(overview.rgba, ovW, ovH, cx - 0.5, cy - 0.5, out);
              return true;
            }
            const sp = sources[lbl - 1];
            const fpPt: Pt = applyH3(sp.model.Hinv, cx, cy);
            if (fpPt.x < 1 || fpPt.y < 1 || fpPt.x >= sp.model.w - 1 || fpPt.y >= sp.model.h - 1) return false;
            sampleBicubicRGBA(sp.decoded.rgba, sp.decoded.width, sp.decoded.height, fpPt.x - 0.5, fpPt.y - 0.5, out);
            out[0] = (out[0] / 255 * sp.toneA[0] + sp.toneB[0]) * 255;
            out[1] = (out[1] / 255 * sp.toneA[1] + sp.toneB[1]) * 255;
            out[2] = (out[2] / 255 * sp.toneA[2] + sp.toneB[2]) * 255;
            return true;
          };

          if (nLeft === primaryLabel && nRight === primaryLabel && nUp === primaryLabel && nDown === primaryLabel) {
            if (!renderLabelRgb(primaryLabel, rgbTmp)) {
              sampleBicubicRGBA(overview.rgba, ovW, ovH, cx - 0.5, cy - 0.5, rgbTmp);
            }
            tileRgba[pIdx] = clampByte(rgbTmp[0]);
            tileRgba[pIdx + 1] = clampByte(rgbTmp[1]);
            tileRgba[pIdx + 2] = clampByte(rgbTmp[2]);
            tileRgba[pIdx + 3] = 255;
          } else {
            // Smooth cross-fade across seam boundary using neighbor labels
            const weights = new Map<number, number>();
            weights.set(primaryLabel, 0.5);
            for (const nl of [nLeft, nRight, nUp, nDown]) {
              weights.set(nl, (weights.get(nl) ?? 0) + 0.125);
            }
            let r = 0;
            let g = 0;
            let b = 0;
            let wSum = 0;
            for (const [lbl, wt] of weights) {
              if (renderLabelRgb(lbl, rgbTmp)) {
                r += rgbTmp[0] * wt;
                g += rgbTmp[1] * wt;
                b += rgbTmp[2] * wt;
                wSum += wt;
              }
            }
            if (wSum < 1e-4) {
              sampleBicubicRGBA(overview.rgba, ovW, ovH, cx - 0.5, cy - 0.5, rgbTmp);
              r = rgbTmp[0];
              g = rgbTmp[1];
              b = rgbTmp[2];
              wSum = 1;
            }
            tileRgba[pIdx] = clampByte(r / wSum);
            tileRgba[pIdx + 1] = clampByte(g / wSum);
            tileRgba[pIdx + 2] = clampByte(b / wSum);
            tileRgba[pIdx + 3] = 255;
          }
        }
      }

      const blob = await encodeTileCanvas(tileRgba, tw, th, tileFormat);
      const tKey = `${maxLevel}/${tc}_${tr}`;
      tiles.push({ key: tKey, level: maxLevel, col: tc, row: tr, width: tw, height: th, blob });
      levelRgba.set(`${tc}_${tr}`, { w: tw, h: th, rgba: tileRgba });

      const pixTotal = tw * th;
      const provArr: FusionTileProvenance[] = [];
      for (const [lbl, cnt] of labelCounts) {
        const frameId = lbl === 0 ? 'overview' : sources[lbl - 1].frame.id;
        provArr.push({ frameId, fraction: Math.round((cnt / pixTotal) * 1000) / 1000 });
      }
      provArr.sort((a, b) => b.fraction - a.fraction);
      provenance[`${tc}_${tr}`] = provArr;

      doneTiles++;
      if (doneTiles % 4 === 0 || doneTiles === totalMaxTiles) {
        onProgress?.(7, 'Fusing detail tiles', 0.24 + 0.5 * (doneTiles / totalMaxTiles), `${doneTiles} / ${totalMaxTiles}`);
      }
    }
  }

  // Stage 8: Build lower Deep Zoom pyramid levels via 2x2 area averaging
  let curLevelMap = levelRgba;
  for (let L = maxLevel - 1; L >= 0; L--) {
    checkAbort?.();
    const lw = Math.max(1, Math.ceil(W / (1 << (maxLevel - L))));
    const lh = Math.max(1, Math.ceil(H / (1 << (maxLevel - L))));
    const colsL = Math.ceil(lw / tileSize);
    const rowsL = Math.ceil(lh / tileSize);
    const lwNext = Math.max(1, Math.ceil(W / (1 << (maxLevel - (L + 1)))));
    const lhNext = Math.max(1, Math.ceil(H / (1 << (maxLevel - (L + 1)))));
    const nextLevelMap = new Map<string, { w: number; h: number; rgba: Uint8ClampedArray }>();

    for (let r = 0; r < rowsL; r++) {
      for (let c = 0; c < colsL; c++) {
        const tw = Math.min(tileSize, lw - c * tileSize);
        const th = Math.min(tileSize, lh - r * tileSize);
        const out = new Uint8ClampedArray(tw * th * 4);

        const c00 = curLevelMap.get(`${2 * c}_${2 * r}`);
        const c10 = curLevelMap.get(`${2 * c + 1}_${2 * r}`);
        const c01 = curLevelMap.get(`${2 * c}_${2 * r + 1}`);
        const c11 = curLevelMap.get(`${2 * c + 1}_${2 * r + 1}`);

        const sampleChild = (px: number, py: number) => {
          const sx = Math.min(lwNext - 1, px);
          const sy = Math.min(lhNext - 1, py);
          const cc = Math.floor(sx / tileSize) - 2 * c;
          const rr = Math.floor(sy / tileSize) - 2 * r;
          const child = cc === 0 ? (rr === 0 ? c00 : c01) : (rr === 0 ? c10 : c11);
          if (!child) return [0, 0, 0];
          const lx = Math.min(child.w - 1, sx % tileSize);
          const ly = Math.min(child.h - 1, sy % tileSize);
          const idx = (ly * child.w + lx) * 4;
          return [child.rgba[idx], child.rgba[idx + 1], child.rgba[idx + 2]];
        };

        for (let y = 0; y < th; y++) {
          if ((y & 31) === 0) checkAbort?.();
          for (let x = 0; x < tw; x++) {
            const p00 = sampleChild((c * tileSize + x) * 2, (r * tileSize + y) * 2);
            const p10 = sampleChild((c * tileSize + x) * 2 + 1, (r * tileSize + y) * 2);
            const p01 = sampleChild((c * tileSize + x) * 2, (r * tileSize + y) * 2 + 1);
            const p11 = sampleChild((c * tileSize + x) * 2 + 1, (r * tileSize + y) * 2 + 1);
            const di = (y * tw + x) * 4;
            out[di] = Math.round((p00[0] + p10[0] + p01[0] + p11[0]) * 0.25);
            out[di + 1] = Math.round((p00[1] + p10[1] + p01[1] + p11[1]) * 0.25);
            out[di + 2] = Math.round((p00[2] + p10[2] + p01[2] + p11[2]) * 0.25);
            out[di + 3] = 255;
          }
        }
        const blob = await encodeTileCanvas(out, tw, th, tileFormat);
        tiles.push({ key: `${L}/${c}_${r}`, level: L, col: c, row: r, width: tw, height: th, blob });
        nextLevelMap.set(`${c}_${r}`, { w: tw, h: th, rgba: out });
      }
    }
    curLevelMap.clear();
    curLevelMap = nextLevelMap;
    onProgress?.(8, 'Building zoom pyramid', 0.76 + 0.18 * ((maxLevel - L) / Math.max(1, maxLevel)), `Level ${L}`);
  }
  curLevelMap.clear();

  // Compute genuine detail MP stats
  const areaTot = seamW * seamH;
  let effSum = 0;
  let closeCnt = 0;
  const labelAreas = new Int32Array(sources.length + 1);
  for (let i = 0; i < areaTot; i++) {
    const g = detailGrid[i];
    effSum += g * g;
    const lbl = labelGrid[i];
    labelAreas[lbl]++;
    if (lbl > 0) closeCnt++;
  }
  const estimatedDetailMP = (effSum / areaTot) * ((ovW * ovH) / 1e6);

  const manifestFrames: FusionManifest['frames'] = [
    {
      label: 0,
      id: 'overview',
      name: overview.name,
      H: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      k1: 0,
      width: ovW,
      height: ovH,
      areaFrac: labelAreas[0] / areaTot,
      scale: 1,
      sharpSigma: overview.quality.sharpSigma,
    },
    ...sources.map((sp) => {
      const cc = sp.model.toCanvas({ x: sp.model.w * 0.5, y: sp.model.h * 0.5 });
      return {
        label: sp.label,
        id: sp.frame.id,
        name: sp.frame.name,
        H: Array.from(sp.model.H),
        k1: sp.model.rad.k1,
        width: sp.model.w,
        height: sp.model.h,
        areaFrac: labelAreas[sp.label] / areaTot,
        scale: sp.model.scaleAt(cc),
        sharpSigma: sp.frame.quality?.sharpSigma ?? -1,
      };
    }),
  ];

  const manifest: FusionManifest = {
    runId: `run_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    width: W,
    height: H,
    overviewWidth: ovW,
    overviewHeight: ovH,
    scale: S,
    scaleX,
    scaleY,
    tileSize,
    maxLevel,
    tileFormat,
    seamScale,
    seamW,
    seamH,
    labelGrid: Array.from(labelGrid),
    detailGrid: Array.from(detailGrid),
    frames: manifestFrames,
    provenance,
    stats: {
      outputMP: (W * H) / 1e6,
      overviewMP: (ovW * ovH) / 1e6,
      estimatedDetailMP,
      closeupAreaFrac: closeCnt / areaTot,
      framesUsed: sources.length,
      blocksTotal: totalMaxTiles,
      elapsedMs: Math.round(performance.now() - t0),
      engine: 'OpenCV.js WASM + Tiled Multi-Source Blender',
    },
    inputHash,
    stale: false,
  };

  onProgress?.(9, 'Finalizing result', 1.0, `${W} x ${H} px`);
  return { manifest, tiles };
}

/** Source inspection directly from stored fusion labelGrid & FrameModel transforms. */
export function inspectFusionPoint(
  manifest: FusionManifest,
  frames: readonly FrameRecord[],
  outputX: number,
  outputY: number
): {
  canvas: Pt;
  label: number;
  isOverviewOnly: boolean;
  source?: { id: string; name: string; fx: number; fy: number; scale: number; status: string };
  candidates: Array<{ id: string; name: string; label: number; fx: number; fy: number; scale: number; used: boolean; status: string }>;
} {
  const u = Math.min(manifest.seamW - 1, Math.max(0, Math.floor(outputX / manifest.seamScale)));
  const v = Math.min(manifest.seamH - 1, Math.max(0, Math.floor(outputY / manifest.seamScale)));
  const label = manifest.labelGrid[v * manifest.seamW + u] ?? 0;
  const canvas: Pt = { x: outputX / manifest.scaleX, y: outputY / manifest.scaleY };

  const candidates: Array<{ id: string; name: string; label: number; fx: number; fy: number; scale: number; used: boolean; status: string }> = [];
  let chosen: { id: string; name: string; fx: number; fy: number; scale: number; status: string } | undefined;

  for (const mf of manifest.frames) {
    const fm = new FrameModel(mf.width, mf.height, mf.H, mf.k1);
    const p = fm.toFrame(canvas);
    if (p.x < 0 || p.y < 0 || p.x >= mf.width || p.y >= mf.height) continue;
    const rec = frames.find((f) => f.id === mf.id);
    const status = mf.label === 0 ? 'overview' : rec?.reg?.status ?? 'verified';
    const scale = fm.scaleAt(canvas);
    const used = mf.label === label;
    const item = { id: mf.id, name: mf.name, label: mf.label, fx: p.x, fy: p.y, scale, used, status };
    candidates.push(item);
    if (used) {
      chosen = { id: mf.id, name: mf.name, fx: p.x, fy: p.y, scale, status };
    }
  }

  return {
    canvas,
    label,
    isOverviewOnly: label === 0,
    source: chosen,
    candidates,
  };
}
