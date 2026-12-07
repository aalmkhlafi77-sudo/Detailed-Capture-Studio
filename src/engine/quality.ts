// Frame optical blur sigma, Immerkaer sensor noise, clipping, glare blob, and effective detail gain.
// Ported directly from core/src/features.cpp (analyzeQuality, sharpFactor, detailGain).
import type { FrameQuality } from '../types/project';

export const SIGMA_REF = 0.9;

export function sharpFactor(sigma: number): number {
  if (sigma <= 0) return 1.0;
  return Math.min(1.0, SIGMA_REF / sigma);
}

export function detailGain(scaleRatio: number, sigmaCloseup: number, sigmaOverview: number): number {
  const c = Math.max(sigmaCloseup > 0 ? sigmaCloseup : SIGMA_REF, SIGMA_REF);
  const o = Math.max(sigmaOverview > 0 ? sigmaOverview : SIGMA_REF, SIGMA_REF);
  return scaleRatio * Math.min(1.0, o / c);
}

export function sigmaAt(q: FrameQuality | undefined, x: number, y: number, w: number, h: number): number {
  if (!q) return SIGMA_REF;
  const fallback = q.sharpSigma > 0 ? q.sharpSigma : SIGMA_REF;
  if (q.gw <= 0 || q.gh <= 0 || q.sigmaMap.length !== q.gw * q.gh) return fallback;
  const gx = Math.max(0, Math.min(q.gw - 1, (x / Math.max(1, w)) * q.gw - 0.5));
  const gy = Math.max(0, Math.min(q.gh - 1, (y / Math.max(1, h)) * q.gh - 0.5));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(q.gw - 1, x0 + 1);
  const y1 = Math.min(q.gh - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;
  const v = (cx: number, cy: number) => {
    const s = q.sigmaMap[cy * q.gw + cx];
    return s > 0 ? s : fallback;
  };
  return (
    (v(x0, y0) * (1 - fx) + v(x1, y0) * fx) * (1 - fy) +
    (v(x0, y1) * (1 - fx) + v(x1, y1) * fx) * fy
  );
}

function gaussianKernel1D(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const len = radius * 2 + 1;
  const k = new Float32Array(len);
  let sum = 0;
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-i * i * inv2s2);
    k[i + radius] = w;
    sum += w;
  }
  for (let i = 0; i < len; i++) k[i] /= sum;
  return k;
}

function gaussianBlurFloat(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const k = gaussianKernel1D(sigma);
  const r = (k.length - 1) >> 1;
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const sx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        acc += src[row + sx] * k[i + r];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const sy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        acc += tmp[sy * w + x] * k[i + r];
      }
      dst[y * w + x] = acc;
    }
  }
  return dst;
}

function downsample2x(src: Float32Array, w: number, h: number): { data: Float32Array; w: number; h: number } {
  const nw = Math.max(1, Math.floor(w / 2));
  const nh = Math.max(1, Math.floor(h / 2));
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const y0 = y * 2;
    const y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < nw; x++) {
      const x0 = x * 2;
      const x1 = Math.min(w - 1, x0 + 1);
      out[y * nw + x] = 0.25 * (src[y0 * w + x0] + src[y0 * w + x1] + src[y1 * w + x0] + src[y1 * w + x1]);
    }
  }
  return { data: out, w: nw, h: nh };
}

/**
 * In-place quickselect: after the call, arr[k] holds the k-th smallest value
 * (same element a full sort would place at index k), with smaller elements
 * before it and larger after. Exact — no approximation — so results are
 * bit-identical to sorting, without the O(n log n) sort or per-cell arrays.
 */
export function selectKth(arr: Float64Array, k: number): void {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    // Median-of-three pivot to avoid worst-case O(n^2) on sorted data.
    const mid = (lo + hi) >> 1;
    if (arr[mid] < arr[lo]) [arr[mid], arr[lo]] = [arr[lo], arr[mid]];
    if (arr[hi] < arr[lo]) [arr[hi], arr[lo]] = [arr[lo], arr[hi]];
    if (arr[mid] < arr[hi]) [arr[mid], arr[hi]] = [arr[hi], arr[mid]];
    const pivot = arr[hi];
    let i = lo;
    for (let j = lo; j < hi; j++) {
      if (arr[j] < pivot) {
        const t = arr[i];
        arr[i] = arr[j];
        arr[j] = t;
        i++;
      }
    }
    const t = arr[i];
    arr[i] = arr[hi];
    arr[hi] = t;
    if (k < i) hi = i - 1;
    else if (k > i) lo = i + 1;
    else return;
  }
}

export function sigmaCells(gray: Float32Array, W: number, H: number, gw: number, gh: number, noise: number): number[] {
  const sp = 0.7;
  const s1 = 1.5;
  const ng0 = 0.72 * noise;
  const ng1 = 0.21 * noise;
  const out = new Array<number>(gw * gh).fill(-1);

  const a = gaussianBlurFloat(gray, W, H, sp);
  const b = gaussianBlurFloat(a, W, H, s1);

  const mag = (img: Float32Array): Float32Array => {
    const m = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      const r0 = (y - 1) * W;
      const r1 = y * W;
      const r2 = (y + 1) * W;
      for (let x = 1; x < W - 1; x++) {
        const gx =
          (-img[r0 + x - 1] + img[r0 + x + 1] - 2 * img[r1 + x - 1] + 2 * img[r1 + x + 1] - img[r2 + x - 1] + img[r2 + x + 1]) / 8;
        const gy =
          (-img[r0 + x - 1] - 2 * img[r0 + x] - img[r0 + x + 1] + img[r2 + x - 1] + 2 * img[r2 + x] + img[r2 + x + 1]) / 8;
        m[r1 + x] = Math.hypot(gx, gy);
      }
    }
    return m;
  };

  const ma = mag(a);
  const mb = mag(b);

  // One reused scratch buffer instead of two freshly allocated + fully sorted
  // JS arrays per grid cell (the dominant allocation churn in this function).
  const maxCell = (Math.ceil(W / gw) + 1) * (Math.ceil(H / gh) + 1) + 1;
  const scratchA = new Float64Array(maxCell);
  const scratchB = new Float64Array(maxCell);

  for (let cy = 0; cy < gh; cy++) {
    const y0 = Math.floor((cy * H) / gh);
    const y1 = Math.floor(((cy + 1) * H) / gh);
    for (let cx = 0; cx < gw; cx++) {
      const x0 = Math.floor((cx * W) / gw);
      const x1 = Math.floor(((cx + 1) * W) / gw);
      if (x1 - x0 < 8 || y1 - y0 < 8) continue;

      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          scratchA[n] = ma[y * W + x];
          scratchB[n] = mb[y * W + x];
          n++;
        }
      }
      const va = scratchA.subarray(0, n);
      const vb = scratchB.subarray(0, n);
      const k = Math.max(0, Math.floor(va.length * 0.995) - 1);
      selectKth(va, k);
      selectKth(vb, k);
      const g0 = Math.sqrt(Math.max(0, va[k] * va[k] - ng0 * ng0));
      const g1 = Math.sqrt(Math.max(0, vb[k] * vb[k] - ng1 * ng1));
      if (g0 < Math.max(2.0, 2.5 * ng0)) continue;
      const r = Math.max(0.05, Math.min(0.995, g1 / g0));
      const se = (s1 * r) / Math.sqrt(1 - r * r);
      out[cy * gw + cx] = Math.round(Math.sqrt(Math.max(0.04, se * se - sp * sp)) * 100) / 100;
    }
  }
  return out;
}

export function analyzeQualityRGBA(
  rgba: Uint8ClampedArray | Uint8Array,
  origW: number,
  origH: number
): FrameQuality {
  // Run sharpness estimation at native resolution up to 2048px (matches core/src/features.cpp cleanly)
  const scale = Math.min(1.0, 2048 / Math.max(1, origW, origH));
  const W = Math.max(16, Math.round(origW * scale));
  const H = Math.max(16, Math.round(origH * scale));
  const gray = new Float32Array(W * H);

  let clipHiCnt = 0;
  let clipLoCnt = 0;
  let sumLuma = 0;
  const hiMask = new Uint8Array(W * H);

  for (let y = 0; y < H; y++) {
    const sy = Math.min(origH - 1, Math.floor((y + 0.5) / scale));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(origW - 1, Math.floor((x + 0.5) / scale));
      const idx = (sy * origW + sx) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b);
      const p = y * W + x;
      gray[p] = luma;
      sumLuma += luma;
      if (mx >= 250) {
        clipHiCnt++;
        hiMask[p] = 1;
      }
      if (mx <= 5) clipLoCnt++;
    }
  }

  const total = W * H;
  const gw = 16;
  const gh = Math.max(4, Math.min(32, Math.round((16 * H) / W)));

  // Immerkaer noise estimate from flattest 10th percentile cells
  const cellNoise: number[] = [];
  const noiseCoeff = Math.sqrt(Math.PI / 2) / 6.0;
  for (let cy = 0; cy < gh; cy++) {
    const y0 = Math.floor((cy * H) / gh);
    const y1 = Math.floor(((cy + 1) * H) / gh);
    for (let cx = 0; cx < gw; cx++) {
      const x0 = Math.floor((cx * W) / gw);
      const x1 = Math.floor(((cx + 1) * W) / gw);
      if (x1 - x0 < 12 || y1 - y0 < 12) continue;
      let acc = 0;
      let n = 0;
      for (let y = y0 + 1; y < y1 - 1; y++) {
        for (let x = x0 + 1; x < x1 - 1; x++) {
          const lap =
            gray[(y - 1) * W + x - 1] - 2 * gray[(y - 1) * W + x] + gray[(y - 1) * W + x + 1] -
            2 * gray[y * W + x - 1] + 4 * gray[y * W + x] - 2 * gray[y * W + x + 1] +
            gray[(y + 1) * W + x - 1] - 2 * gray[(y + 1) * W + x] + gray[(y + 1) * W + x + 1];
          acc += Math.abs(lap);
          n++;
        }
      }
      if (n > 0) cellNoise.push(noiseCoeff * (acc / n));
    }
  }
  cellNoise.sort((a, b) => a - b);
  const noise = cellNoise.length > 0 ? cellNoise[Math.floor(cellNoise.length / 10)] : 0;

  const s1x = sigmaCells(gray, W, H, gw, gh, noise);
  const g2 = downsample2x(gray, W, H);
  const g4 = downsample2x(g2.data, g2.w, g2.h);
  const s2x = sigmaCells(g2.data, g2.w, g2.h, gw, gh, noise * 0.5);
  const s4x = sigmaCells(g4.data, g4.w, g4.h, gw, gh, noise * 0.25);

  // Convert measured blur into native pixels only for genuine optical blur (>0.95px) when >2048px images were scaled
  const invScale = 1 / scale;
  const sigmaMap = s1x.map((v1, i) => {
    let v = v1;
    if (s2x[i] > 0.95) v = Math.max(v, 2 * s2x[i]);
    if (s4x[i] > 0.95) v = Math.max(v, 4 * s4x[i]);
    if (v <= 0) return -1;
    const nativeV = scale < 0.999 && v <= 0.95 ? v : v * invScale;
    return Math.round(nativeV * 100) / 100;
  });

  const validSigmas = sigmaMap.filter((v) => v > 0).sort((a, b) => a - b);
  const texturedFrac = validSigmas.length / (gw * gh);
  const sharpSigma = validSigmas.length > 0 ? validSigmas[Math.floor(validSigmas.length / 2)] : -1;
  const bestSigma = validSigmas.length > 0 ? validSigmas[Math.floor(validSigmas.length / 10)] : -1;

  // Largest connected highlight glare blob via BFS
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let bestBlob = 0;
  for (let i = 0; i < total; i++) {
    if (!hiMask[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % W;
      const cy = (cur - cx) / W;
      const nb = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < W ? cur + 1 : -1,
        cy > 0 ? cur - W : -1,
        cy + 1 < H ? cur + W : -1,
      ];
      for (const nIdx of nb) {
        if (nIdx >= 0 && hiMask[nIdx] && !visited[nIdx]) {
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
    if (tail > bestBlob) bestBlob = tail;
  }

  return {
    gw,
    gh,
    sigmaMap,
    sharpSigma,
    bestSigma,
    texturedFrac,
    clipHi: clipHiCnt / total,
    clipLo: clipLoCnt / total,
    meanLuma: sumLuma / (total * 255),
    glareFrac: bestBlob / total,
    noise,
  };
}
