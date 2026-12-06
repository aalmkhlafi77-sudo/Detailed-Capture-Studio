// Pure TypeScript normalized 8-point RANSAC Fundamental Matrix for real epipolar vs. planar parallax diagnostics.
// Used because @techstark/opencv-js omits cv.findFundamentalMat from its compiled WebAssembly symbols.
import { applyH3, type Pt } from './geom';

function normalize2D(pts: readonly Pt[]): { norm: Pt[]; T: number[] } {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let d = 0;
  for (const p of pts) d += Math.hypot(p.x - mx, p.y - my);
  d /= pts.length;
  const s = d > 1e-9 ? Math.SQRT2 / d : 1;
  return {
    norm: pts.map((p) => ({ x: s * (p.x - mx), y: s * (p.y - my) })),
    T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1],
  };
}

/** Smallest right singular vector of an 8x9 or Nx9 matrix via symmetric Jacobi eigensolver on M^T M. */
function smallestEigenvector9(M: number[][]): number[] {
  const A = Array.from({ length: 9 }, () => new Array<number>(9).fill(0));
  for (const row of M) {
    for (let i = 0; i < 9; i++) {
      for (let j = i; j < 9; j++) A[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < 9; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i];

  const V: number[][] = Array.from({ length: 9 }, (_, i) =>
    Array.from({ length: 9 }, (__, j) => (i === j ? 1 : 0))
  );

  for (let sweep = 0; sweep < 35; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < 9; i++) {
      for (let j = i + 1; j < 9; j++) {
        const v = Math.abs(A[i][j]);
        if (v > maxOff) {
          maxOff = v;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-13) break;
    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;
    for (let k = 0; k < 9; k++) {
      if (k !== p && k !== q) {
        const akp = A[k][p];
        const akq = A[k][q];
        A[k][p] = c * akp - s * akq;
        A[p][k] = A[k][p];
        A[k][q] = s * akp + c * akq;
        A[q][k] = A[k][q];
      }
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = c * vkp - s * vkq;
      V[k][q] = s * vkp + c * vkq;
    }
  }

  let best = 0;
  for (let i = 1; i < 9; i++) if (A[i][i] < A[best][best]) best = i;
  return V.map((row) => row[best]);
}

function mul3x3(A: readonly number[], B: readonly number[]): number[] {
  const C = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    }
  }
  return C;
}

function transpose3x3(A: readonly number[]): number[] {
  return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
}

function sampsonErrorSq(F: readonly number[], a: Pt, b: Pt): number {
  const Fx0 = F[0] * a.x + F[1] * a.y + F[2];
  const Fx1 = F[3] * a.x + F[4] * a.y + F[5];
  const Fx2 = F[6] * a.x + F[7] * a.y + F[8];
  const Ftx0 = F[0] * b.x + F[3] * b.y + F[6];
  const Ftx1 = F[1] * b.x + F[4] * b.y + F[7];
  const num = b.x * Fx0 + b.y * Fx1 + Fx2;
  const den = Fx0 * Fx0 + Fx1 * Fx1 + Ftx0 * Ftx0 + Ftx1 * Ftx1;
  if (den < 1e-12) return 1e12;
  return (num * num) / den;
}

export interface ParallaxResult {
  nEpipolar: number;
  planarRatio: number;
  offPlaneA: Pt[];
  offPlaneB: Pt[];
}

export function evaluateParallax(
  pa: readonly Pt[],
  pb: readonly Pt[],
  H: readonly number[],
  thr: number
): ParallaxResult {
  const n = pa.length;
  if (n < 24 || n !== pb.length) return { nEpipolar: 0, planarRatio: 1, offPlaneA: [], offPlaneB: [] };

  const na = normalize2D(pa);
  const nb = normalize2D(pb);
  const thrF = Math.max(1.0, 0.6 * thr);
  const thrF2 = thrF * thrF;

  let seed = 0x517cc1b7;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let bestF: number[] | null = null;
  let bestCount = 0;

  for (let iter = 0; iter < 160; iter++) {
    const picks: number[] = [];
    let guard = 0;
    while (picks.length < 8 && guard++ < 64) {
      const idx = Math.floor(nextRand() * n);
      if (!picks.includes(idx)) picks.push(idx);
    }
    if (picks.length < 8) continue;

    const eq = picks.map((idx) => {
      const x = na.norm[idx].x;
      const y = na.norm[idx].y;
      const u = nb.norm[idx].x;
      const v = nb.norm[idx].y;
      return [u * x, u * y, u, v * x, v * y, v, x, y, 1];
    });
    const f = smallestEigenvector9(eq);
    const F = mul3x3(transpose3x3(nb.T), mul3x3(f, na.T));
    let cnt = 0;
    for (let i = 0; i < n; i++) {
      if (sampsonErrorSq(F, pa[i], pb[i]) <= thrF2) cnt++;
    }
    if (cnt > bestCount) {
      bestCount = cnt;
      bestF = F;
    }
  }

  if (!bestF || bestCount < 16) return { nEpipolar: 0, planarRatio: 1, offPlaneA: [], offPlaneB: [] };

  let nF = 0;
  let nBoth = 0;
  const offPlaneA: Pt[] = [];
  const offPlaneB: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (sampsonErrorSq(bestF, pa[i], pb[i]) > thrF2) continue;
    nF++;
    const q = applyH3(H, pa[i].x, pa[i].y);
    const d2 = (q.x - pb[i].x) ** 2 + (q.y - pb[i].y) ** 2;
    if (d2 <= thr * thr) nBoth++;
    else if (d2 > 4 * thr * thr) {
      offPlaneA.push(pa[i]);
      offPlaneB.push(pb[i]);
    }
  }
  return {
    nEpipolar: nF,
    planarRatio: nF > 0 ? nBoth / nF : 1,
    offPlaneA,
    offPlaneB,
  };
}
