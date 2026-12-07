// Multi-scale tiled feature extraction, matching, homography validation, ambiguity & parallax checks,
// neighbor chaining, dense verification, classification, and coverage gap calculation.
import type {
  CoverageGap,
  CoverageReport,
  FrameQuality,
  FrameRecord,
  FrameRegistration,
  Point2D,
} from '../types/project';
import { evaluateParallax } from './fundamental';
import {
  applyH3,
  convexHullArea,
  FrameModel,
  fromIndexConvention,
  homographyFromPointsDLT,
  identityH3,
  inverseH3,
  jacobian,
  mulH3,
  normalizeH3,
  pointInQuad,
  polygonArea,
  RadialModel,
  validateHomography,
  type Mat3,
  type Pt,
} from './geom';
import { getOpenCV } from './opencvLoader';
import { detailGain, sigmaAt } from './quality';

const MIN_DETAIL_GAIN = 1.15;

export interface DecodedFrameInput {
  id: string;
  name: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  quality: FrameQuality;
  included: boolean;
  forceAccept?: boolean;
  manualPoints: Array<{ fx: number; fy: number; ox: number; oy: number }>;
  hint?: { x: number; y: number; w: number; h: number };
}

export interface ExtractedFeatures {
  imgW: number;
  imgH: number;
  workScale: number;
  pts: Pt[];
  sizes: number[];
  angles: number[];
  descRows: Uint8Array[]; // 32-byte ORB descriptors per keypoint
}

interface CandidateMatch {
  a: number;
  b: number;
  d: number;
}

export interface PairResult {
  ok: boolean;
  fail: string;
  H: Mat3;
  nPutative: number;
  nInliers: number;
  rms: number;
  thr: number;
  hullFrac: number;
  scale: number;
  inA: Pt[];
  inB: Pt[];
  ambiguous: boolean;
  Halt: Mat3;
  nAlt: number;
  nEpipolar: number;
  planarRatio: number;
  offPlaneA: Pt[];
  offPlaneB: Pt[];
}

function rgbaToGrayBytes(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return out;
}

// Popcount lookup table for fast Hamming distance on 32-byte binary descriptors
const POPCNT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  for (let b = 0; b < 8; b++) if ((i >> b) & 1) c++;
  POPCNT[i] = c;
}

function hammingDist(a: Uint8Array, b: Uint8Array): number {
  let d = 0;
  for (let i = 0; i < 32; i++) d += POPCNT[a[i] ^ b[i]];
  return d;
}

export async function extractOrbFeatures(
  rgba: Uint8ClampedArray,
  origW: number,
  origH: number,
  maxWorkDim: number,
  maxFeatures: number,
  checkAbort?: () => void
): Promise<ExtractedFeatures> {
  const cv = await getOpenCV();
  const grayBytes = rgbaToGrayBytes(rgba, origW, origH);

  const fullGray = new cv.Mat(origH, origW, cv.CV_8UC1);
  try {
  fullGray.data.set(grayBytes);

  const ws = Math.min(1.0, maxWorkDim / Math.max(1, origW, origH));
  const workW = Math.max(16, Math.round(origW * ws));
  const workH = Math.max(16, Math.round(origH * ws));
  const work = ws < 0.999 ? new cv.Mat() : fullGray;

  interface RawKp {
    pt: Pt;
    size: number;
    angle: number;
    response: number;
    desc: Uint8Array;
  }
  const raws: RawKp[] = [];

  try {
    if (work !== fullGray) {
      cv.resize(fullGray, work, new cv.Size(workW, workH), 0, 0, cv.INTER_AREA);
      fullGray.delete();
    }

    const workScale = work.cols / origW;
    const T = 640;
    const MG = 64;

    // Multi-level tiled ORB so fine high-res close-up texture & coarse overview structure align across scales
    let nLevels = 1;
    while (Math.max(work.cols, work.rows) >> (nLevels - 1) > 900 && nLevels < 4) nLevels++;

    let level = work.clone();
    try {
      for (let lvl = 0; lvl < nLevels; lvl++) {
        checkAbort?.();
        if (lvl > 0) {
          const next = new cv.Mat();
          try {
            cv.resize(
              level,
              next,
              new cv.Size(Math.max(16, Math.ceil(level.cols / 2)), Math.max(16, Math.ceil(level.rows / 2))),
              0,
              0,
              cv.INTER_AREA
            );
          } catch (error) {
            next.delete();
            throw error;
          }
          level.delete();
          level = next;
        }

        const fx = origW / level.cols;
        const fy = origH / level.rows;
        const whole = Math.max(level.cols, level.rows) <= 800;
        const tx = whole ? 1 : Math.ceil(level.cols / T);
        const ty = whole ? 1 : Math.ceil(level.rows / T);
        const perTileQuota = Math.max(350, Math.ceil((maxFeatures * 1.4) / Math.max(1, tx * ty * nLevels)));

        const orb = new cv.ORB(perTileQuota, 1.2, 6, 15, 0, 2, cv.ORB_HARRIS_SCORE, 31, 14);
        let emptyMask: ReturnType<typeof work.clone> | undefined;
        try {
          emptyMask = new cv.Mat();
          for (let j = 0; j < ty; j++) {
            for (let i = 0; i < tx; i++) {
              checkAbort?.();
              const cx0 = whole ? 0 : i * T;
              const cy0 = whole ? 0 : j * T;
              const cw = whole ? level.cols : Math.min(T, level.cols - cx0);
              const ch = whole ? level.rows : Math.min(T, level.rows - cy0);

              const ex0 = whole ? 0 : Math.max(0, cx0 - MG);
              const ey0 = whole ? 0 : Math.max(0, cy0 - MG);
              const ex1 = whole ? level.cols : Math.min(level.cols, cx0 + cw + MG);
              const ey1 = whole ? level.rows : Math.min(level.rows, cy0 + ch + MG);

              const roiRect = new cv.Rect(ex0, ey0, ex1 - ex0, ey1 - ey0);
              const tileMat = level.roi(roiRect);
              let kps: InstanceType<typeof cv.KeyPointVector> | undefined;
              let desc: ReturnType<typeof work.clone> | undefined;
              try {
                kps = new cv.KeyPointVector();
                desc = new cv.Mat();
                orb.detectAndCompute(tileMat, emptyMask, kps, desc);
                const count = kps.size();
                for (let n = 0; n < count; n++) {
                  const kp = kps.get(n);
                  const px = kp.pt.x + ex0;
                  const py = kp.pt.y + ey0;
                  if (px + 0.5 < cx0 || px + 0.5 >= cx0 + cw || py + 0.5 < cy0 || py + 0.5 >= cy0 + ch) continue;
                  const rowStart = n * 32;
                  const dCopy = new Uint8Array(32);
                  dCopy.set(desc.data.subarray(rowStart, rowStart + 32));
                  raws.push({
                    pt: { x: (px + 0.5) * fx, y: (py + 0.5) * fy },
                    size: kp.size * 0.5 * (fx + fy),
                    angle: kp.angle >= 0 ? kp.angle : 0,
                    response: kp.response,
                    desc: dCopy,
                  });
                }
              } finally {
                tileMat.delete();
                kps?.delete();
                desc?.delete();
              }
            }
          }
        } finally {
          orb.delete();
          emptyMask?.delete();
        }
      }
    } finally {
      level.delete();
    }

    // Spatially balanced quota across a 16x16 grid (mirrors core/src/features.cpp)
    let order = raws.map((_, idx) => idx);
    if (order.length > maxFeatures) {
      const G = 16;
      const quota = Math.max(4, Math.ceil((2.5 * maxFeatures) / (G * G)));
      order.sort((a, b) => raws[b].response - raws[a].response);
      const counts = new Int32Array(G * G);
      const sel: number[] = [];
      const rest: number[] = [];
      for (const id of order) {
        const cx = Math.min(G - 1, Math.max(0, Math.floor((raws[id].pt.x / origW) * G)));
        const cy = Math.min(G - 1, Math.max(0, Math.floor((raws[id].pt.y / origH) * G)));
        const cell = cy * G + cx;
        if (counts[cell] < quota) {
          counts[cell]++;
          sel.push(id);
        } else {
          rest.push(id);
        }
      }
      for (let i = 0; i < rest.length && sel.length < maxFeatures; i++) sel.push(rest[i]);
      if (sel.length > maxFeatures) sel.length = maxFeatures;
      sel.sort((a, b) => a - b);
      order = sel;
    }

    return {
      imgW: origW,
      imgH: origH,
      workScale,
      pts: order.map((id) => raws[id].pt),
      sizes: order.map((id) => raws[id].size),
      angles: order.map((id) => raws[id].angle),
      descRows: order.map((id) => raws[id].desc),
    };
  } finally {
    if (!work.isDeleted()) work.delete();
  }
  } finally {
    // fullGray may be the same object as `work`; never delete twice.
    if (!fullGray.isDeleted()) fullGray.delete();
  }
}

class GridIndex {
  private cell: number;
  private gw: number;
  private gh: number;
  private cells: number[][];

  constructor(B: ExtractedFeatures, idx: number[], cellSize: number) {
    this.cell = Math.max(8, cellSize);
    this.gw = Math.max(1, Math.ceil(B.imgW / this.cell));
    this.gh = Math.max(1, Math.ceil(B.imgH / this.cell));
    this.cells = Array.from({ length: this.gw * this.gh }, () => []);
    for (const i of idx) {
      const cx = Math.min(this.gw - 1, Math.max(0, Math.floor(B.pts[i].x / this.cell)));
      const cy = Math.min(this.gh - 1, Math.max(0, Math.floor(B.pts[i].y / this.cell)));
      this.cells[cy * this.gw + cx].push(i);
    }
  }

  query(x: number, y: number, r: number, fn: (b: number) => void): void {
    const x0 = Math.max(0, Math.floor((x - r) / this.cell));
    const x1 = Math.min(this.gw - 1, Math.floor((x + r) / this.cell));
    const y0 = Math.max(0, Math.floor((y - r) / this.cell));
    const y1 = Math.min(this.gh - 1, Math.floor((y + r) / this.cell));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const i of this.cells[cy * this.gw + cx]) fn(i);
      }
    }
  }
}

function uniqueMatches(m: CandidateMatch[]): CandidateMatch[] {
  const sorted = [...m].sort((x, y) => (x.d !== y.d ? x.d - y.d : x.a - y.a));
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const out: CandidateMatch[] = [];
  for (const c of sorted) {
    if (usedA.has(c.a) || usedB.has(c.b)) continue;
    usedA.add(c.a);
    usedB.add(c.b);
    out.push(c);
  }
  return out;
}

function houghFilter(A: ExtractedFeatures, B: ExtractedFeatures, m: CandidateMatch[]): CandidateMatch[] {
  if (m.length < 18) return m;
  const SB = 24;
  const AB = 12;
  const hist = new Float32Array(SB * AB);

  const bins = (c: CandidateMatch) => {
    const s = Math.log2(Math.max(1e-3, B.sizes[c.b]) / Math.max(1e-3, A.sizes[c.a]));
    let a = B.angles[c.b] - A.angles[c.a];
    while (a < 0) a += 360;
    while (a >= 360) a -= 360;
    return { s, a };
  };

  for (const c of m) {
    const { s, a } = bins(c);
    const sb = Math.floor((s + 6) * 2);
    const ab = Math.floor(a / 30) % AB;
    if (sb >= 0 && sb < SB) hist[sb * AB + ab] += 1;
  }

  let bs = 0;
  let ba = 0;
  let best = -1;
  for (let sb = 0; sb < SB; sb++) {
    for (let ab = 0; ab < AB; ab++) {
      let v = 0;
      for (let ds = -1; ds <= 1; ds++) {
        for (let da = -1; da <= 1; da++) {
          const s2 = sb + ds;
          const a2 = (ab + da + AB) % AB;
          if (s2 >= 0 && s2 < SB) v += hist[s2 * AB + a2] * (ds === 0 && da === 0 ? 2 : 1);
        }
      }
      if (v > best) {
        best = v;
        bs = sb;
        ba = ab;
      }
    }
  }

  const sc = (bs + 0.5) / 2.0 - 6;
  const ac = (ba + 0.5) * 30;
  const out = m.filter((c) => {
    const { s, a } = bins(c);
    let da = Math.abs(a - ac);
    da = Math.min(da, 360 - da);
    return Math.abs(s - sc) <= 1.2 && da <= 55;
  });

  if (out.length < 8 || out.length < m.length / 10) return m;
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildDescMat(cv: any, feats: ExtractedFeatures, indices?: number[]) {
  const n = indices ? indices.length : feats.pts.length;
  const mat = new cv.Mat(n, 32, cv.CV_8U);
  for (let i = 0; i < n; i++) {
    const srcIdx = indices ? indices[i] : i;
    mat.data.set(feats.descRows[srcIdx], i * 32);
  }
  return mat;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ransacHomography(cv: any, A: ExtractedFeatures, B: ExtractedFeatures, m: CandidateMatch[], thr: number): { found: boolean; H: Mat3; inl: number[] } {
  if (m.length < 6) return { found: false, H: identityH3(), inl: [] };
  const arrA = new Float32Array(m.length * 2);
  const arrB = new Float32Array(m.length * 2);
  for (let i = 0; i < m.length; i++) {
    arrA[i * 2] = A.pts[m[i].a].x - 0.5;
    arrA[i * 2 + 1] = A.pts[m[i].a].y - 0.5;
    arrB[i * 2] = B.pts[m[i].b].x - 0.5;
    arrB[i * 2 + 1] = B.pts[m[i].b].y - 0.5;
  }
  const pa = cv.matFromArray(m.length, 1, cv.CV_32FC2, arrA);
  const pb = cv.matFromArray(m.length, 1, cv.CV_32FC2, arrB);
  const mask = new cv.Mat();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let M: any = null;
  try {
    const method = typeof cv.USAC_MAGSAC === 'number' ? cv.USAC_MAGSAC : cv.RANSAC;
    M = cv.findHomography(pa, pb, method, thr, mask, 4000, 0.999);
    if (!M || M.empty() || M.rows !== 3 || M.cols !== 3) {
      return { found: false, H: identityH3(), inl: [] };
    }
    const raw = Array.from(M.data64F as Float64Array) as number[];
    const H = fromIndexConvention(raw);
    const inl: number[] = [];
    for (let i = 0; i < m.length; i++) {
      const q = applyH3(H, A.pts[m[i].a].x, A.pts[m[i].a].y);
      const dx = q.x - B.pts[m[i].b].x;
      const dy = q.y - B.pts[m[i].b].y;
      if (dx * dx + dy * dy <= thr * thr) inl.push(i);
    }
    return { found: inl.length >= 6, H, inl };
  } catch {
    return { found: false, H: identityH3(), inl: [] };
  } finally {
    pa.delete();
    pb.delete();
    mask.delete();
    if (M && !M.isDeleted()) M.delete();
  }
}

function polishHomography(A: ExtractedFeatures, B: ExtractedFeatures, m: CandidateMatch[], thr: number, mod: { found: boolean; H: Mat3; inl: number[] }): void {
  for (let it = 0; it < 2 && mod.inl.length >= 8; it++) {
    const pa = mod.inl.map((i) => A.pts[m[i].a]);
    const pb = mod.inl.map((i) => B.pts[m[i].b]);
    const fit = homographyFromPointsDLT(pa, pb);
    if (!fit.ok) return;
    const inl: number[] = [];
    for (let i = 0; i < m.length; i++) {
      const q = applyH3(fit.H, A.pts[m[i].a].x, A.pts[m[i].a].y);
      const dx = q.x - B.pts[m[i].b].x;
      const dy = q.y - B.pts[m[i].b].y;
      if (dx * dx + dy * dy <= thr * thr) inl.push(i);
    }
    if (inl.length < mod.inl.length) return;
    mod.H = fit.H;
    mod.inl = inl;
  }
}

function guidedMatches(
  A: ExtractedFeatures,
  B: ExtractedFeatures,
  grid: GridIndex,
  H: Mat3,
  radius: number,
  maxHamming: number
): CandidateMatch[] {
  const out: CandidateMatch[] = [];
  for (let a = 0; a < A.pts.length; a++) {
    const x = A.pts[a].x;
    const y = A.pts[a].y;
    const w = H[6] * x + H[7] * y + H[8];
    if (w <= 1e-9) continue;
    const p = applyH3(H, x, y);
    if (p.x < -radius || p.y < -radius || p.x > B.imgW + radius || p.y > B.imgH + radius) continue;
    const J = jacobian(H, x, y);
    const ls = Math.sqrt(Math.abs(J[0] * J[3] - J[1] * J[2]));
    const predSize = A.sizes[a] * ls;
    let bestI = -1;
    let best = 1e9;
    let second = 1e9;

    grid.query(p.x, p.y, radius, (b) => {
      const dx = B.pts[b].x - p.x;
      const dy = B.pts[b].y - p.y;
      if (dx * dx + dy * dy > radius * radius) return;
      const sr = B.sizes[b] / Math.max(1e-3, predSize);
      if (sr < 0.5 || sr > 2.0) return;
      const d = hammingDist(A.descRows[a], B.descRows[b]);
      if (d < best) {
        second = best;
        best = d;
        bestI = b;
      } else if (d < second) {
        second = d;
      }
    });

    if (bestI >= 0 && best <= maxHamming && best < 0.93 * second) {
      out.push({ a, b: bestI, d: best });
    }
  }
  return uniqueMatches(out);
}

export async function estimatePair(
  A: ExtractedFeatures,
  B: ExtractedFeatures,
  opt: {
    restrictB?: { x: number; y: number; w: number; h: number };
    prior?: Mat3;
    priorRadius?: number;
    checkAmbiguity?: boolean;
    requireAinsideB?: boolean;
    minInliers?: number;
  } = {}
): Promise<PairResult> {
  const cv = await getOpenCV();
  const thr = 2.5 / Math.min(1.0, B.workScale);
  const minInliers = opt.minInliers ?? 14;
  const R: PairResult = {
    ok: false,
    fail: '',
    H: identityH3(),
    nPutative: 0,
    nInliers: 0,
    rms: 0,
    thr,
    hullFrac: 0,
    scale: 0,
    inA: [],
    inB: [],
    ambiguous: false,
    Halt: identityH3(),
    nAlt: 0,
    nEpipolar: 0,
    planarRatio: 1,
    offPlaneA: [],
    offPlaneB: [],
  };

  if (A.pts.length < 8 || B.pts.length < 8) {
    R.fail = 'few_matches';
    return R;
  }

  const idxB: number[] = [];
  for (let i = 0; i < B.pts.length; i++) {
    if (opt.restrictB) {
      const p = B.pts[i];
      if (
        p.x < opt.restrictB.x ||
        p.y < opt.restrictB.y ||
        p.x > opt.restrictB.x + opt.restrictB.w ||
        p.y > opt.restrictB.y + opt.restrictB.h
      ) {
        continue;
      }
    }
    idxB.push(i);
  }
  if (idxB.length < 8) {
    R.fail = 'few_matches';
    return R;
  }

  const grid = new GridIndex(B, idxB, Math.max(8.0, 4 * thr));
  let cands: CandidateMatch[] = [];
  let mod = { found: false, H: identityH3(), inl: [] as number[] };
  const nearTies: CandidateMatch[] = [];
  let putH: CandidateMatch[] = [];

  if (opt.prior) {
    cands = guidedMatches(A, B, grid, opt.prior, opt.priorRadius ?? 16, 68);
    R.nPutative = cands.length;
    mod = ransacHomography(cv, A, B, cands, thr);
    if (mod.found) polishHomography(A, B, cands, thr, mod);
  } else {
    const dA = buildDescMat(cv, A);
    const dB = buildDescMat(cv, B, idxB);
    const bf = new cv.BFMatcher(cv.NORM_HAMMING, false);
    const knn = new cv.DMatchVectorVector();
    const putRaw: CandidateMatch[] = [];
    try {
      bf.knnMatch(dA, dB, knn, 3);
      const sz = knn.size();
      for (let i = 0; i < sz; i++) {
        const k = knn.get(i);
        try {
          if (k.size() >= 2) {
            const m0 = k.get(0);
            const m1 = k.get(1);
            if (m0.distance < 0.8 * Math.max(1, m1.distance) && m0.distance < 72) {
              putRaw.push({ a: m0.queryIdx, b: idxB[m0.trainIdx], d: m0.distance });
            }
            for (let t = 0; t < k.size(); t++) {
              const mt = k.get(t);
              if (mt.distance <= 1.2 * m0.distance && mt.distance < 72) {
                nearTies.push({ a: mt.queryIdx, b: idxB[mt.trainIdx], d: mt.distance });
              }
            }
          }
        } finally {
          k.delete();
        }
      }
    } finally {
      dA.delete();
      dB.delete();
      bf.delete();
      knn.delete();
    }

    const put = uniqueMatches(putRaw);
    R.nPutative = put.length;
    putH = houghFilter(A, B, put);
    mod = ransacHomography(cv, A, B, putH, thr);
    cands = putH;

    if ((!mod.found || mod.inl.length < minInliers) && (opt.checkAmbiguity ?? true) && nearTies.length >= 24) {
      const nt = houghFilter(A, B, nearTies);
      const m2 = ransacHomography(cv, A, B, nt, thr);
      if (m2.found && m2.inl.length > mod.inl.length) {
        mod = m2;
        cands = nt;
      }
    }

    if (mod.found) {
      polishHomography(A, B, cands, thr, mod);
      const g = guidedMatches(A, B, grid, mod.H, Math.max(1.5 * thr, 5.0), 66);
      if (g.length > mod.inl.length) {
        const m3 = ransacHomography(cv, A, B, g, thr);
        if (m3.found && m3.inl.length >= mod.inl.length) {
          polishHomography(A, B, g, thr, m3);
          mod = m3;
          cands = g;
        }
      }
    }
  }

  if (!mod.found) {
    R.fail = R.nPutative < 8 ? 'few_matches' : 'no_model';
    return R;
  }

  R.H = mod.H;
  R.nInliers = mod.inl.length;
  const ia: Pt[] = [];
  const ib: Pt[] = [];
  let ss = 0;
  for (const i of mod.inl) {
    const a = A.pts[cands[i].a];
    const b = B.pts[cands[i].b];
    const q = applyH3(R.H, a.x, a.y);
    ss += (q.x - b.x) ** 2 + (q.y - b.y) ** 2;
    ia.push(a);
    ib.push(b);
  }
  R.rms = Math.sqrt(ss / Math.max(1, ia.length));
  R.hullFrac = convexHullArea(ia) / (A.imgW * A.imgH);

  // Spatially spread subset up to 240 inliers
  const G = 12;
  const per = 2;
  const cnt = new Map<number, number>();
  const rest: number[] = [];
  for (let i = 0; i < ia.length; i++) {
    const cx = Math.min(G - 1, Math.max(0, Math.floor((ia[i].x / A.imgW) * G)));
    const cy = Math.min(G - 1, Math.max(0, Math.floor((ia[i].y / A.imgH) * G)));
    const cell = cy * G + cx;
    const cur = cnt.get(cell) ?? 0;
    if (cur < per) {
      cnt.set(cell, cur + 1);
      R.inA.push(ia[i]);
      R.inB.push(ib[i]);
    } else {
      rest.push(i);
    }
  }
  for (let k = 0; k < rest.length && R.inA.length < 240; k++) {
    R.inA.push(ia[rest[k]]);
    R.inB.push(ib[rest[k]]);
  }

  const hc = validateHomography(R.H, A.imgW, A.imgH);
  R.scale = hc.scale;
  if (!hc.ok) {
    R.fail = hc.reason;
    return R;
  }
  if (R.nInliers < minInliers) {
    R.fail = 'few_matches';
    return R;
  }
  if (R.hullFrac < (opt.requireAinsideB ? 0.05 : 0.01)) {
    R.fail = 'low_spread';
    return R;
  }
  if (R.rms > 0.85 * thr) {
    R.fail = 'high_residual';
    return R;
  }

  // Ambiguity check (repeating tiles/textiles) via near-ties + footprint translational self-similarity
  if ((opt.checkAmbiguity ?? true) && !opt.prior) {
    const gr = Math.max(1.5 * thr, 4.0);
    const support = (Hc: Mat3, firstRadius: number): { n: number; refined: Mat3 } => {
      let Hcur = Hc;
      let n = 0;
      for (let pass = 0; pass < 2; pass++) {
        const g = guidedMatches(A, B, grid, Hcur, pass === 0 ? firstRadius : gr, 66);
        const m = ransacHomography(cv, A, B, g, thr);
        if (!m.found) return { n: pass === 0 ? 0 : n, refined: Hcur };
        polishHomography(A, B, g, thr, m);
        Hcur = m.H;
        n = m.inl.length;
      }
      return { n, refined: Hcur };
    };

    const s1 = support(R.H, gr);
    const n1 = Math.max(R.nInliers, s1.n);
    const c1 = applyH3(R.H, A.imgW * 0.5, A.imgH * 0.5);
    const foot = Math.sqrt(A.imgW * A.imgH) / Math.max(1e-6, hc.scale);
    const alts: Mat3[] = [];

    if (nearTies.length >= 12) {
      const rem = nearTies.filter((c) => {
        const q = applyH3(R.H, A.pts[c.a].x, A.pts[c.a].y);
        return (q.x - B.pts[c.b].x) ** 2 + (q.y - B.pts[c.b].y) ** 2 > 9 * thr * thr;
      });
      if (rem.length >= 12) {
        const alt = ransacHomography(cv, A, B, houghFilter(A, B, rem), thr);
        if (alt.found) alts.push(alt.H);
      }
    }

    const quad: [Pt, Pt, Pt, Pt] = [
      applyH3(R.H, 0, 0),
      applyH3(R.H, A.imgW, 0),
      applyH3(R.H, A.imgW, A.imgH),
      applyH3(R.H, 0, A.imgH),
    ];
    let sub = idxB.filter((i) => pointInQuad(quad, B.pts[i]));
    if (sub.length > 900) {
      const step = Math.ceil(sub.length / 900);
      sub = sub.filter((_, idx) => idx % step === 0);
    }
    if (sub.length >= 36) {
      const dSub = buildDescMat(cv, B, sub);
      const bf2 = new cv.BFMatcher(cv.NORM_HAMMING, false);
      const knn2 = new cv.DMatchVectorVector();
      const bin = Math.max(24, 6 * thr);
      const votes = new Map<string, { cnt: number; sx: number; sy: number }>();
      try {
        bf2.knnMatch(dSub, dSub, knn2, 4);
        for (let i = 0; i < knn2.size(); i++) {
          const row = knn2.get(i);
          try {
            for (let t = 0; t < row.size(); t++) {
              const m = row.get(t);
              if (m.queryIdx === m.trainIdx || m.distance > 42) continue;
              const p1 = B.pts[sub[m.queryIdx]];
              const p2 = B.pts[sub[m.trainIdx]];
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              if (dx * dx + dy * dy < 16 * thr * thr) continue;
              const key = `${Math.round(dx / bin)}_${Math.round(dy / bin)}`;
              const v = votes.get(key) ?? { cnt: 0, sx: 0, sy: 0 };
              v.cnt++;
              v.sx += dx;
              v.sy += dy;
              votes.set(key, v);
            }
          } finally {
            row.delete();
          }
        }
      } finally {
        dSub.delete();
        bf2.delete();
        knn2.delete();
      }

      const peaks = Array.from(votes.values())
        .filter((v) => v.cnt >= Math.max(8, Math.floor(0.03 * sub.length)))
        .sort((x, y) => y.cnt - x.cnt)
        .slice(0, 5);

      for (const pk of peaks) {
        const dx = pk.sx / pk.cnt;
        const dy = pk.sy / pk.cnt;
        alts.push(mulH3([1, 0, dx, 0, 1, dy, 0, 0, 1], R.H));
      }
    }

    for (const Ha of alts) {
      const s2 = support(Ha, Math.max(gr, 0.75 * Math.max(24, 6 * thr)));
      const h2 = validateHomography(s2.refined, A.imgW, A.imgH);
      if (!h2.ok) continue;
      const c2 = applyH3(s2.refined, A.imgW * 0.5, A.imgH * 0.5);
      if (Math.hypot(c1.x - c2.x, c1.y - c2.y) < 0.08 * foot) continue;
      if (h2.scale / hc.scale > 1.5 || hc.scale / h2.scale > 1.5) continue;
      if (s2.n >= Math.max(10, Math.floor(0.5 * n1)) && s2.n > R.nAlt) {
        R.ambiguous = true;
        R.Halt = s2.refined;
        R.nAlt = s2.n;
      }
    }
  }

  if (!opt.prior && putH.length >= 24) {
    const par = evaluateParallax(
      putH.map((c) => A.pts[c.a]),
      putH.map((c) => B.pts[c.b]),
      R.H,
      thr
    );
    R.nEpipolar = par.nEpipolar;
    R.planarRatio = par.planarRatio;
    R.offPlaneA = par.offPlaneA;
    R.offPlaneB = par.offPlaneB;
  }

  R.ok = true;
  return R;
}

interface DenseVerifyResult {
  valid: boolean;
  zncc: number;
  texturedFrac: number;
  exposureRatio: number;
  gw: number;
  gh: number;
  bad: Uint8Array;
  maskedFrac: number;
  softCells: number;
  mad: number;
}

function sampleGrayBilinear(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(w - 1, x));
  const cy = Math.max(0, Math.min(h - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  return (
    (gray[y0 * w + x0] * (1 - fx) + gray[y0 * w + x1] * fx) * (1 - fy) +
    (gray[y1 * w + x0] * (1 - fx) + gray[y1 * w + x1] * fx) * fy
  );
}

function verifyDenseRGBA(
  ovGray: Uint8Array,
  ovW: number,
  ovH: number,
  frameGray: Uint8Array,
  fm: FrameModel
): DenseVerifyResult {
  const gw = 16;
  const gh = Math.max(4, Math.min(32, Math.round((16 * fm.h) / fm.w)));
  const bad = new Uint8Array(gw * gh);
  const out: DenseVerifyResult = {
    valid: false,
    zncc: -1,
    texturedFrac: 0,
    exposureRatio: 1,
    gw,
    gh,
    bad,
    maskedFrac: 0,
    softCells: 0,
    mad: 0,
  };

  const fp = fm.footprint();
  const minx = Math.min(...fp.map((p) => p.x));
  const miny = Math.min(...fp.map((p) => p.y));
  const maxx = Math.max(...fp.map((p) => p.x));
  const maxy = Math.max(...fp.map((p) => p.y));

  const x0 = Math.max(0, Math.floor(minx));
  const y0 = Math.max(0, Math.floor(miny));
  const x1 = Math.min(ovW, Math.ceil(maxx));
  const y1 = Math.min(ovH, Math.ceil(maxy));
  if (x1 - x0 < 24 || y1 - y0 < 24) return out;

  const step = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 480));
  const rw = Math.floor((x1 - x0) / step);
  const rh = Math.floor((y1 - y0) / step);
  if (rw < 20 || rh < 20) return out;

  const A = new Float32Array(rw * rh);
  const B = new Float32Array(rw * rh);
  const valid = new Uint8Array(rw * rh);

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const cx = x0 + (x + 0.5) * step;
      const cy = y0 + (y + 0.5) * step;
      const p = fm.toFrame({ x: cx, y: cy });
      const idx = y * rw + x;
      if (p.x >= 1 && p.y >= 1 && p.x <= fm.w - 1 && p.y <= fm.h - 1) {
        valid[idx] = 1;
        A[idx] = sampleGrayBilinear(frameGray, fm.w, fm.h, p.x - 0.5, p.y - 0.5);
        B[idx] = sampleGrayBilinear(ovGray, ovW, ovH, cx - 0.5, cy - 0.5);
      }
    }
  }

  // Sliding 11x11 window ZNCC across valid textured patches
  const half = 5;
  const vals: number[] = [];
  const znGrid = new Float32Array(rw * rh);
  const texMask = new Uint8Array(rw * rh);
  const oneSided = new Uint8Array(rw * rh);
  let sa = 0;
  let sb = 0;
  let nv = 0;

  for (let y = half; y < rh - half; y++) {
    for (let x = half; x < rw - half; x++) {
      const idx = y * rw + x;
      if (!valid[idx]) continue;
      let cnt = 0;
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      for (let dy = -half; dy <= half; dy += 2) {
        const r = (y + dy) * rw;
        for (let dx = -half; dx <= half; dx += 2) {
          const j = r + x + dx;
          if (!valid[j]) continue;
          const va = A[j];
          const vb = B[j];
          sumA += va;
          sumB += vb;
          sumAA += va * va;
          sumBB += vb * vb;
          sumAB += va * vb;
          cnt++;
        }
      }
      if (cnt < 25) continue;
      nv++;
      const ea = sumA / cnt;
      const eb = sumB / cnt;
      sa += ea;
      sb += eb;
      const varA = sumAA / cnt - ea * ea;
      const varB = sumBB / cnt - eb * eb;
      const cov = sumAB / cnt - ea * eb;
      if ((varA < 16 && varB >= 100) || (varB < 16 && varA >= 100)) oneSided[idx] = 1;
      if (varA < 16 || varB < 16) continue;
      const z = cov / Math.sqrt(varA * varB);
      znGrid[idx] = z;
      texMask[idx] = 1;
      vals.push(z);
    }
  }

  if (nv < 120) return out;
  out.valid = true;
  out.texturedFrac = vals.length / nv;
  out.exposureRatio = sb > 1 ? sa / sb : 1;
  const normAB = sa > 1 ? sb / sa : 1;

  let madSum = 0;
  let madN = 0;
  for (let i = 0; i < rw * rh; i++) {
    if (!valid[i]) continue;
    madSum += Math.abs(A[i] * normAB - B[i]);
    madN++;
  }
  out.mad = madN > 0 ? madSum / madN : 0;

  if (vals.length >= 40) {
    vals.sort((a, b) => a - b);
    out.zncc = vals[Math.floor(vals.length / 2)];
  }

  let nBad = 0;
  let nCells = 0;
  for (let cy = 0; cy < gh; cy++) {
    for (let cx = 0; cx < gw; cx++) {
      const c0 = fm.toCanvas({ x: (cx * fm.w) / gw, y: (cy * fm.h) / gh });
      const c1 = fm.toCanvas({ x: ((cx + 1) * fm.w) / gw, y: ((cy + 1) * fm.h) / gh });
      const c2 = fm.toCanvas({ x: ((cx + 1) * fm.w) / gw, y: (cy * fm.h) / gh });
      const c3 = fm.toCanvas({ x: (cx * fm.w) / gw, y: ((cy + 1) * fm.h) / gh });
      const bx0 = Math.min(c0.x, c1.x, c2.x, c3.x);
      const bx1 = Math.max(c0.x, c1.x, c2.x, c3.x);
      const by0 = Math.min(c0.y, c1.y, c2.y, c3.y);
      const by1 = Math.max(c0.y, c1.y, c2.y, c3.y);
      const rx0 = Math.max(0, Math.floor((bx0 - x0) / step));
      const rx1 = Math.min(rw, Math.ceil((bx1 - x0) / step));
      const ry0 = Math.max(0, Math.floor((by0 - y0) / step));
      const ry1 = Math.min(rh, Math.ceil((by1 - y0) / step));
      if (rx1 - rx0 < 2 || ry1 - ry0 < 2) continue;

      let area = 0;
      let ones = 0;
      let nt = 0;
      let zSum = 0;
      let sumCA = 0;
      let sumCB = 0;
      let geA = 0;
      let geB = 0;

      for (let y = ry0; y < ry1; y++) {
        for (let x = rx0; x < rx1; x++) {
          const j = y * rw + x;
          area++;
          ones += oneSided[j];
          sumCA += A[j];
          sumCB += B[j];
          if (texMask[j]) {
            nt++;
            zSum += znGrid[j];
          }
          if (x + 1 < rw && y + 1 < rh) {
            const gax = A[j + 1] - A[j];
            const gay = A[j + rw] - A[j];
            geA += gax * gax + gay * gay;
            const gbx = B[j + 1] - B[j];
            const gby = B[j + rw] - B[j];
            geB += gbx * gbx + gby * gby;
          }
        }
      }
      nCells++;
      const meanA = (sumCA / Math.max(1, area)) * normAB;
      const meanB = sumCB / Math.max(1, area);
      if (ones > 0.3 * area || Math.abs(meanA - meanB) > 32) {
        bad[cy * gw + cx] = 1;
        nBad++;
        continue;
      }
      if (nt < 0.15 * area || nt < 8) continue;
      const mz = zSum / nt;
      const softer = geB > 64 && geA < 0.25 * geB;
      if (mz < 0.3 || softer) {
        bad[cy * gw + cx] = 1;
        nBad++;
        if (softer && mz >= 0.3) out.softCells++;
      }
    }
  }

  out.maskedFrac = nCells > 0 ? nBad / nCells : 0;
  return out;
}

export function computeCoverageReport(
  ovWidth: number,
  ovHeight: number,
  ovQuality: FrameQuality | undefined,
  frames: readonly FrameRecord[]
): CoverageReport {
  const cellPx = Math.max(1, Math.ceil(Math.max(ovWidth, ovHeight) / 160));
  const gw = Math.ceil(ovWidth / cellPx);
  const gh = Math.ceil(ovHeight / cellPx);
  const total = gw * gh;
  const gainGrid = new Float32Array(total).fill(1.0);
  const sourceGrid = new Int16Array(total).fill(-1);

  const active = frames.filter(
    (f) =>
      f.role === 'closeup' &&
      !f.removed &&
      f.included &&
      (f.reg?.status === 'verified' || f.reg?.status === 'manual') &&
      f.reg.H?.length === 9
  );

  const footSizes: number[] = [];
  for (let fi = 0; fi < active.length; fi++) {
    const f = active[fi];
    const fm = new FrameModel(f.meta.width, f.meta.height, f.reg!.H!, f.reg?.k1 ?? 0);
    const fp = fm.footprint();
    footSizes.push(Math.sqrt(Math.abs(polygonArea(fp))));
    const minx = Math.min(...fp.map((p) => p.x));
    const miny = Math.min(...fp.map((p) => p.y));
    const maxx = Math.max(...fp.map((p) => p.x));
    const maxy = Math.max(...fp.map((p) => p.y));
    const x0 = Math.max(0, Math.floor(minx / cellPx));
    const x1 = Math.min(gw - 1, Math.floor(maxx / cellPx));
    const y0 = Math.max(0, Math.floor(miny / cellPx));
    const y1 = Math.min(gh - 1, Math.floor(maxy / cellPx));

    const bits = f.reg?.maskBits;
    const mgw = f.reg?.maskW ?? 0;
    const mgh = f.reg?.maskH ?? 0;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = { x: (x + 0.5) * cellPx, y: (y + 0.5) * cellPx };
        const p = fm.toFrame(c);
        if (p.x < 0 || p.y < 0 || p.x >= fm.w || p.y >= fm.h) continue;
        if (bits && mgw > 0 && mgh > 0) {
          const mcx = Math.min(mgw - 1, Math.max(0, Math.floor((p.x / fm.w) * mgw)));
          const mcy = Math.min(mgh - 1, Math.max(0, Math.floor((p.y / fm.h) * mgh)));
          if (bits[mcy * mgw + mcx] === '1') continue;
        }
        const g = detailGain(
          fm.scaleAt(c),
          sigmaAt(f.quality, p.x, p.y, fm.w, fm.h),
          sigmaAt(ovQuality, c.x, c.y, ovWidth, ovHeight)
        );
        const idx = y * gw + x;
        if (g > gainGrid[idx]) {
          gainGrid[idx] = g;
          sourceGrid[idx] = fi;
        }
      }
    }
  }

  const covThr = 1.5;
  let coveredCnt = 0;
  let ge20 = 0;
  let ge30 = 0;
  let ge40 = 0;
  let sumGain = 0;
  const coveredVals: number[] = [];

  for (let i = 0; i < total; i++) {
    const g = gainGrid[i];
    sumGain += g;
    if (g >= covThr) {
      coveredCnt++;
      coveredVals.push(g);
    }
    if (g >= 2.0) ge20++;
    if (g >= 3.0) ge30++;
    if (g >= 4.0) ge40++;
  }
  coveredVals.sort((a, b) => a - b);

  // Connected gap components on uncovered mask (< 1.5x) using BFS + Manhattan boundary distance transform
  const gaps: CoverageGap[] = [];
  if (active.length > 0) {
    const gapMask = new Uint8Array(total);
    const dist = new Int32Array(total).fill(1e6);
    const q = new Int32Array(total);
    let qh = 0;
    let qt = 0;

    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const idx = y * gw + x;
        if (gainGrid[idx] < covThr) {
          gapMask[idx] = 1;
          if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) {
            dist[idx] = 1;
            q[qt++] = idx;
          }
        } else {
          dist[idx] = 0;
          q[qt++] = idx;
        }
      }
    }
    while (qh < qt) {
      const cur = q[qh++];
      const cx = cur % gw;
      const cy = (cur - cx) / gw;
      const dNext = dist[cur] + 1;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < gw ? cur + 1 : -1,
        cy > 0 ? cur - gw : -1,
        cy + 1 < gh ? cur + gw : -1,
      ];
      for (const nb of neighbors) {
        if (nb >= 0 && dist[nb] > dNext) {
          dist[nb] = dNext;
          q[qt++] = nb;
        }
      }
    }

    const visited = new Uint8Array(total);
    footSizes.sort((a, b) => a - b);
    const suggestSize = footSizes.length > 0 ? footSizes[Math.floor(footSizes.length / 2)] : Math.min(ovWidth, ovHeight) * 0.25;

    for (let i = 0; i < total; i++) {
      if (!gapMask[i] || visited[i]) continue;
      let head = 0;
      let tail = 0;
      q[tail++] = i;
      visited[i] = 1;
      let minX = gw;
      let minY = gh;
      let maxX = 0;
      let maxY = 0;
      let bestDist = -1;
      let bestPt = i;

      while (head < tail) {
        const cur = q[head++];
        const x = cur % gw;
        const y = (cur - x) / gw;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (dist[cur] > bestDist) {
          bestDist = dist[cur];
          bestPt = cur;
        }
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            const nIdx = ny * gw + nx;
            if (gapMask[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              q[tail++] = nIdx;
            }
          }
        }
      }

      const areaFrac = tail / total;
      if (areaFrac < 0.005) continue;
      const bx = bestPt % gw;
      const by = (bestPt - bx) / gw;
      gaps.push({
        x: minX * cellPx,
        y: minY * cellPx,
        w: (maxX - minX + 1) * cellPx,
        h: (maxY - minY + 1) * cellPx,
        areaFrac,
        cx: (bx + 0.5) * cellPx,
        cy: (by + 0.5) * cellPx,
        suggestSize,
      });
    }
    gaps.sort((a, b) => b.areaFrac - a.areaFrac);
    if (gaps.length > 12) gaps.length = 12;
  }

  return {
    gridW: gw,
    gridH: gh,
    cellPx,
    coveredFrac: coveredCnt / total,
    meanGain: sumGain / total,
    medianGainCovered: coveredVals.length > 0 ? coveredVals[Math.floor(coveredVals.length / 2)] : 1.0,
    p80GainCovered: coveredVals.length > 0 ? coveredVals[Math.min(coveredVals.length - 1, Math.floor(coveredVals.length * 0.8))] : 1.0,
    maxGain: coveredVals.length > 0 ? coveredVals[coveredVals.length - 1] : 1.0,
    ge15: coveredCnt / total,
    ge20: ge20 / total,
    ge30: ge30 / total,
    ge40: ge40 / total,
    gaps,
    gainGrid: Array.from(gainGrid),
    sourceGrid: Array.from(sourceGrid),
    updatedAt: new Date().toISOString(),
  };
}

export async function runRegistrationPipeline(
  overview: DecodedFrameInput,
  closeups: DecodedFrameInput[],
  onProgress?: (stageIdx: number, stage: string, fraction: number, detail?: string) => void,
  checkAbort?: () => void
): Promise<{
  registrations: Record<string, FrameRegistration>;
  planaritySuspect: boolean;
}> {
  const ovGray = rgbaToGrayBytes(overview.rgba, overview.width, overview.height);
  onProgress?.(2, 'Analyzing features', 0.06, overview.name);
  const ovFeat = await extractOrbFeatures(overview.rgba, overview.width, overview.height, 2600, 18000, checkAbort);

  const activeCloseups = closeups.filter((c) => c.included);
  const N = activeCloseups.length;

  interface NodeState {
    input: DecodedFrameInput;
    feat: ExtractedFeatures;
    gray: Uint8Array;
    direct?: PairResult;
    placed: boolean;
    H: Mat3;
    via: string;
    manual: boolean;
    usedHint: boolean;
    consistentEdges: number;
    conflictEdges: number;
    planar: number[];
  }

  const nodes: NodeState[] = [];
  for (let i = 0; i < N; i++) {
    checkAbort?.();
    const c = activeCloseups[i];
    onProgress?.(2, 'Analyzing features', 0.1 + 0.32 * (i / Math.max(1, N)), c.name);
    const feat = await extractOrbFeatures(c.rgba, c.width, c.height, 1600, 3600, checkAbort);
    nodes.push({
      input: c,
      feat,
      gray: rgbaToGrayBytes(c.rgba, c.width, c.height),
      placed: false,
      H: identityH3(),
      via: 'overview',
      manual: false,
      usedHint: false,
      consistentEdges: 0,
      conflictEdges: 0,
      planar: [],
    });
  }

  // Stage 3: Match each close-up to overview (or apply manual 4+ correspondence points + optional local refinement)
  for (let i = 0; i < N; i++) {
    checkAbort?.();
    const n = nodes[i];
    onProgress?.(3, 'Matching to overview', 0.44 + 0.22 * (i / Math.max(1, N)), n.input.name);
    const mp = n.input.manualPoints;
    if (mp.length >= 4) {
      n.manual = true;
      const srcPts = mp.map((p) => ({ x: p.fx, y: p.fy }));
      const dstPts = mp.map((p) => ({ x: p.ox, y: p.oy }));
      const fit = homographyFromPointsDLT(srcPts, dstPts);
      const hc = fit.ok ? validateHomography(fit.H, n.input.width, n.input.height) : null;
      if (fit.ok && hc?.ok) {
        const refined = await estimatePair(n.feat, ovFeat, {
          prior: fit.H,
          priorRadius: Math.max(16, 0.015 * Math.hypot(overview.width, overview.height)),
          requireAinsideB: true,
          minInliers: 10,
        });
        if (refined.ok) {
          n.direct = refined;
          n.via = 'manual+refine';
        } else {
          n.direct = {
            ok: true,
            fail: '',
            H: fit.H,
            nPutative: mp.length,
            nInliers: mp.length,
            rms: fit.rms,
            thr: 3,
            hullFrac: convexHullArea(srcPts) / (n.input.width * n.input.height),
            scale: hc.scale,
            inA: srcPts,
            inB: dstPts,
            ambiguous: false,
            Halt: identityH3(),
            nAlt: 0,
            nEpipolar: 0,
            planarRatio: 1,
            offPlaneA: [],
            offPlaneB: [],
          };
          n.via = 'manual';
        }
      } else {
        n.direct = {
          ok: false,
          fail: 'degenerate',
          H: identityH3(),
          nPutative: mp.length,
          nInliers: 0,
          rms: 0,
          thr: 3,
          hullFrac: 0,
          scale: 0,
          inA: [],
          inB: [],
          ambiguous: false,
          Halt: identityH3(),
          nAlt: 0,
          nEpipolar: 0,
          planarRatio: 1,
          offPlaneA: [],
          offPlaneB: [],
        };
        n.via = 'manual';
      }
    } else if (n.input.hint) {
      const h = n.input.hint;
      const ex = Math.max(0.6 * h.w, 0.08 * overview.width);
      const ey = Math.max(0.6 * h.h, 0.08 * overview.height);
      let pr = await estimatePair(n.feat, ovFeat, {
        restrictB: { x: h.x - ex, y: h.y - ey, w: h.w + 2 * ex, h: h.h + 2 * ey },
        requireAinsideB: true,
      });
      n.usedHint = pr.ok;
      if (!pr.ok) {
        const pr2 = await estimatePair(n.feat, ovFeat, { requireAinsideB: true });
        if (pr2.ok || pr2.nInliers > pr.nInliers) pr = pr2;
      }
      n.direct = pr;
    } else {
      n.direct = await estimatePair(n.feat, ovFeat, { requireAinsideB: true });
    }

    if (n.direct.ok && n.direct.ambiguous && !n.manual) {
      // Disambiguate using dense ZNCC + MAD against overview
      const v1 = verifyDenseRGBA(ovGray, overview.width, overview.height, n.gray, new FrameModel(n.input.width, n.input.height, n.direct.H, 0));
      const v2 = verifyDenseRGBA(ovGray, overview.width, overview.height, n.gray, new FrameModel(n.input.width, n.input.height, n.direct.Halt, 0));
      if (v1.valid && v2.valid) {
        const b1 = v1.bad.reduce((s, x) => s + x, 0);
        const b2 = v2.bad.reduce((s, x) => s + x, 0);
        const firstBetter = (b2 >= b1 + 3 && v1.maskedFrac < 0.15 && v1.zncc >= v2.zncc - 0.02) || (v2.mad > 1.25 * v1.mad + 0.5 && b1 <= b2);
        const secondBetter = (b1 >= b2 + 3 && v2.maskedFrac < 0.15 && v2.zncc >= v1.zncc - 0.02) || (v1.mad > 1.25 * v2.mad + 0.5 && b2 <= b1);
        if (firstBetter && !secondBetter) {
          n.direct.ambiguous = false;
          n.via = 'overview(landmark)';
        } else if (secondBetter && !firstBetter) {
          const tmp = n.direct.H;
          n.direct.H = n.direct.Halt;
          n.direct.Halt = tmp;
          n.direct.ambiguous = false;
          n.via = 'overview(landmark)';
        }
      }
    }

    if (n.direct.ok && !n.direct.ambiguous) {
      n.placed = true;
      n.H = n.direct.H;
    }
  }

  // Chain placement via overlapping verified neighbors when direct overview fails (very tight macro shots)
  const edges = new Map<string, PairResult>();
  const getEdge = async (a: number, b: number) => {
    const i = Math.min(a, b);
    const j = Math.max(a, b);
    const key = `${i}_${j}`;
    const cached = edges.get(key);
    if (cached) return cached;
    const pr = await estimatePair(nodes[i].feat, nodes[j].feat, {});
    edges.set(key, pr);
    return pr;
  };

  let progress = true;
  let chainPass = 0;
  while (progress && chainPass++ < 3) {
    progress = false;
    for (let u = 0; u < N; u++) {
      checkAbort?.();
      const nu = nodes[u];
      if (nu.placed) continue;
      let bestP = -1;
      let bestInl = 0;
      let bestH = identityH3();
      for (let p = 0; p < N; p++) {
        if (!nodes[p].placed || p === u) continue;
        const pr = await getEdge(u, p);
        if (pr.ok && !pr.ambiguous && pr.nInliers >= 18 && pr.nInliers > bestInl) {
          const edgeH = u < p ? pr.H : inverseH3(pr.H);
          const Hc = normalizeH3(mulH3(nodes[p].H, edgeH));
          if (validateHomography(Hc, nu.input.width, nu.input.height).ok) {
            bestInl = pr.nInliers;
            bestP = p;
            bestH = Hc;
          }
        }
      }
      if (bestP >= 0) {
        const g = await estimatePair(nu.feat, ovFeat, {
          prior: bestH,
          priorRadius: Math.max(10, 0.012 * Math.hypot(overview.width, overview.height)),
          minInliers: 10,
          requireAinsideB: true,
        });
        if (g.ok) {
          nu.H = g.H;
          nu.direct = g;
          nu.via = 'chain+overview';
        } else {
          nu.H = bestH;
          nu.via = 'chain';
        }
        nu.placed = true;
        progress = true;
      }
    }
  }

  // Stage 4: Dense verification & classification
  const ovRad = new RadialModel(overview.width, overview.height, 0);
  const registrations: Record<string, FrameRegistration> = {};
  let affected = 0;
  let placedN = 0;

  for (let i = 0; i < N; i++) {
    checkAbort?.();
    const n = nodes[i];
    onProgress?.(4, 'Verifying transforms', 0.68 + 0.28 * (i / Math.max(1, N)), n.input.name);
    const pr = n.direct!;
    const q = n.input.quality;
    const reasons: string[] = [];
    const warnings: string[] = [];

    if (q.glareFrac > 0.08 || q.clipHi > 0.25) warnings.push('glare');
    if (q.clipLo > 0.35) warnings.push('underexposed');

    let status: FrameRegistration['status'] = 'rejected';

    if (!n.placed) {
      if (pr.ambiguous || pr.fail === 'repetitive') {
        status = 'uncertain';
        reasons.push('ambiguous_repeat');
      } else {
        status = 'rejected';
        if (pr.fail === 'degenerate' || pr.fail === 'mirrored' || pr.fail === 'folded' || pr.fail === 'stretch' || pr.fail === 'perspective') {
          reasons.push('bad_geometry');
        } else if (pr.fail === 'low_spread' || pr.fail === 'high_residual') {
          reasons.push('weak_match');
        } else {
          reasons.push('no_match');
        }
        if (q.bestSigma > 2.4) reasons.push('blurry');
        if (q.texturedFrac < 0.15) reasons.push('textureless');
      }
      if (status === 'uncertain' && pr.ok && n.input.forceAccept && validateHomography(pr.H, n.input.width, n.input.height).ok) {
        n.placed = true;
        n.H = pr.H;
        n.via = 'forced';
      }
    }

    if (n.placed) {
      placedN++;
      const fm = new FrameModel(n.input.width, n.input.height, n.H, 0);
      const V = verifyDenseRGBA(ovGray, overview.width, overview.height, n.gray, fm);
      const fp = fm.footprint();
      const cc = fm.toCanvas({ x: n.input.width * 0.5, y: n.input.height * 0.5 });
      const s = fm.scaleAt(cc);
      const sigOv = sigmaAt(overview.quality, cc.x, cc.y, overview.width, overview.height);
      const effGain = detailGain(s, q.sharpSigma, sigOv);
      const bestGain = detailGain(s, q.bestSigma, sigOv);

      if (n.manual && n.via === 'manual') {
        status = 'manual';
      } else {
        status = 'verified';
      }

      if (V.valid && V.zncc >= 0 && V.texturedFrac >= 0.03) {
        if (V.zncc < 0.25 && !n.manual) {
          status = 'rejected';
          reasons.push('content_mismatch');
        } else if (V.zncc < 0.45 && status === 'verified') {
          status = 'uncertain';
          reasons.push('low_similarity');
        }
      } else if (n.via === 'chain' && status === 'verified') {
        status = 'uncertain';
        reasons.push('chain_only');
      }

      if (status !== 'rejected' && !n.manual && bestGain < MIN_DETAIL_GAIN) {
        status = 'rejected';
        reasons.push(s >= MIN_DETAIL_GAIN ? 'blurry' : 'no_detail_gain');
      }

      if (status !== 'rejected') {
        if (V.maskedFrac > 0.55 && !n.manual) {
          status = 'rejected';
          reasons.push(V.softCells * 2 > V.bad.reduce((a, b) => a + b, 0) ? 'blurry' : 'inconsistent');
        } else if (pr.nEpipolar >= 24 && pr.planarRatio < 0.6) {
          if (status === 'verified') status = 'uncertain';
          reasons.push('parallax');
        } else if (V.maskedFrac > 0.03) {
          warnings.push(V.softCells * 2 > V.bad.reduce((a, b) => a + b, 0) ? 'soft_regions' : 'partial_mask');
        }
      }

      if (status === 'verified' && !n.manual && pr.nInliers < 18 && (!V.valid || V.zncc < 0.6)) {
        status = 'uncertain';
        reasons.push('weak_match');
      }

      if (n.manual) warnings.push('manual');
      if ((status === 'uncertain' || n.via === 'forced') && n.input.forceAccept) {
        status = 'verified';
        warnings.push('user_forced');
      }
      if (V.valid && (V.exposureRatio < 0.7 || V.exposureRatio > 1.45)) warnings.push('exposure_mismatch');

      if (reasons.includes('parallax') || reasons.includes('inconsistent') || V.maskedFrac > 0.1) affected++;

      let maskBits = '';
      if (V.bad.some((v) => v > 0)) {
        maskBits = Array.from(V.bad, (v) => (v ? '1' : '0')).join('');
      }

      registrations[n.input.id] = {
        status,
        H: Array.from(n.H),
        Halt: pr.ambiguous ? Array.from(pr.Halt) : undefined,
        k1: 0,
        via: n.via,
        scale: s,
        effGain,
        zncc: V.zncc,
        texturedFrac: V.texturedFrac,
        exposureRatio: V.exposureRatio,
        maskedFrac: V.maskedFrac,
        maskW: V.gw,
        maskH: V.gh,
        maskBits,
        nMatches: pr.nPutative,
        nInliers: pr.nInliers,
        rmsPx: pr.rms,
        hullFrac: pr.hullFrac,
        ambiguous: pr.ambiguous,
        planarRatio: pr.planarRatio,
        nEpipolar: pr.nEpipolar,
        reasons,
        warnings,
        footprint: fp.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
      };
    } else {
      registrations[n.input.id] = {
        status,
        H: pr.ok ? Array.from(pr.H) : undefined,
        Halt: pr.ambiguous ? Array.from(pr.Halt) : undefined,
        nMatches: pr.nPutative,
        nInliers: pr.nInliers,
        rmsPx: pr.rms,
        ambiguous: pr.ambiguous,
        reasons,
        warnings,
      };
    }
    void ovRad;
  }

  const planaritySuspect = placedN >= 2 && affected >= Math.max(2, Math.ceil(0.25 * placedN));
  return { registrations, planaritySuspect };
}
