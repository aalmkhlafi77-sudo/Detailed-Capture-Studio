// Pure TypeScript geometry, continuous-coordinate homographies, EXIF orientations, and DLT solver.
// Coordinate convention matches core/include/dc/common.h & geom.h:
// Pixel (i, j) spans [i, i+1) x [j, j+1) with center (i + 0.5, j + 0.5).

export interface Pt {
  x: number;
  y: number;
}

export type Mat3 = [number, number, number, number, number, number, number, number, number];

export function identityH3(): Mat3 {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

export function scaleH3(sx: number, sy: number): Mat3 {
  return [sx, 0, 0, 0, sy, 0, 0, 0, 1];
}

export function translateH3(tx: number, ty: number): Mat3 {
  return [1, 0, tx, 0, 1, ty, 0, 0, 1];
}

export function mulH3(a: readonly number[], b: readonly number[]): Mat3 {
  const r: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
}

export function applyH3(m: readonly number[], x: number, y: number): Pt {
  const X = m[0] * x + m[1] * y + m[2];
  const Y = m[3] * x + m[4] * y + m[5];
  const Z = m[6] * x + m[7] * y + m[8];
  const invZ = Math.abs(Z) > 1e-12 ? 1 / Z : 1e12;
  return { x: X * invZ, y: Y * invZ };
}

export function homographyW(m: readonly number[], x: number, y: number): number {
  return m[6] * x + m[7] * y + m[8];
}

export function detH3(m: readonly number[]): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

export function normalizeH3(m: readonly number[]): Mat3 {
  const s = Math.abs(m[8]) > 1e-12 ? 1 / m[8] : 1;
  return [
    m[0] * s, m[1] * s, m[2] * s,
    m[3] * s, m[4] * s, m[5] * s,
    m[6] * s, m[7] * s, m[8] * s,
  ];
}

export function inverseH3(m: readonly number[]): Mat3 {
  const c00 = m[4] * m[8] - m[5] * m[7];
  const c01 = -(m[3] * m[8] - m[5] * m[6]);
  const c02 = m[3] * m[7] - m[4] * m[6];
  const c10 = -(m[1] * m[8] - m[2] * m[7]);
  const c11 = m[0] * m[8] - m[2] * m[6];
  const c12 = -(m[0] * m[7] - m[1] * m[6]);
  const c20 = m[1] * m[5] - m[2] * m[4];
  const c21 = -(m[0] * m[5] - m[2] * m[3]);
  const c22 = m[0] * m[4] - m[1] * m[3];
  const det = m[0] * c00 + m[1] * c01 + m[2] * c02;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return identityH3();
  const inv = 1 / det;
  return normalizeH3([
    c00 * inv, c10 * inv, c20 * inv,
    c01 * inv, c11 * inv, c21 * inv,
    c02 * inv, c12 * inv, c22 * inv,
  ]);
}

export function orientedSize(exifOrientation: number, storedW: number, storedH: number): { width: number; height: number } {
  if (exifOrientation >= 5 && exifOrientation <= 8) {
    return { width: storedH, height: storedW };
  }
  return { width: storedW, height: storedH };
}

export function orientationTransform(exifOrientation: number, storedW: number, storedH: number): Mat3 {
  switch (exifOrientation) {
    case 2: return [-1, 0, storedW, 0, 1, 0, 0, 0, 1];
    case 3: return [-1, 0, storedW, 0, -1, storedH, 0, 0, 1];
    case 4: return [1, 0, 0, 0, -1, storedH, 0, 0, 1];
    case 5: return [0, 1, 0, 1, 0, 0, 0, 0, 1];
    case 6: return [0, -1, storedH, 1, 0, 0, 0, 0, 1];
    case 7: return [0, -1, storedH, -1, 0, storedW, 0, 0, 1];
    case 8: return [0, 1, 0, -1, 0, storedW, 0, 0, 1];
    default: return identityH3();
  }
}

/** Applies EXIF orientation 1..8 to a stored RGBA buffer without resampling. */
export function applyOrientationRGBA(
  stored: Uint8ClampedArray | Uint8Array,
  storedW: number,
  storedH: number,
  exifOrientation: number
): { data: Uint8ClampedArray; width: number; height: number } {
  const { width, height } = orientedSize(exifOrientation, storedW, storedH);
  const out = new Uint8ClampedArray(width * height * 4);
  if (exifOrientation <= 1 || exifOrientation > 8) {
    out.set(stored);
    return { data: out, width, height };
  }
  for (let y = 0; y < storedH; y++) {
    for (let x = 0; x < storedW; x++) {
      let nx = x;
      let ny = y;
      switch (exifOrientation) {
        case 2: nx = storedW - 1 - x; ny = y; break;
        case 3: nx = storedW - 1 - x; ny = storedH - 1 - y; break;
        case 4: nx = x; ny = storedH - 1 - y; break;
        case 5: nx = y; ny = x; break;
        case 6: nx = storedH - 1 - y; ny = x; break;
        case 7: nx = storedH - 1 - y; ny = storedW - 1 - x; break;
        case 8: nx = y; ny = storedW - 1 - x; break;
      }
      const si = (y * storedW + x) * 4;
      const di = (ny * width + nx) * 4;
      out[di] = stored[si];
      out[di + 1] = stored[si + 1];
      out[di + 2] = stored[si + 2];
      out[di + 3] = stored[si + 3];
    }
  }
  return { data: out, width, height };
}

/** Converts OpenCV pixel-index homography (center = integer) to continuous pixel homography (center = i+0.5). */
export function fromIndexConvention(Hcv: readonly number[]): Mat3 {
  return normalizeH3(mulH3(translateH3(0.5, 0.5), mulH3(Hcv, translateH3(-0.5, -0.5))));
}

/** Converts continuous homography to OpenCV pixel-index homography. */
export function toIndexConvention(H: readonly number[]): Mat3 {
  return normalizeH3(mulH3(translateH3(-0.5, -0.5), mulH3(H, translateH3(0.5, 0.5))));
}

export class RadialModel {
  cx: number;
  cy: number;
  R: number;
  k1: number;

  constructor(w: number, h: number, k1 = 0) {
    this.cx = w * 0.5;
    this.cy = h * 0.5;
    this.R = Math.max(1, 0.5 * Math.hypot(w, h));
    this.k1 = k1;
  }

  undistort(p: Pt): Pt {
    if (Math.abs(this.k1) < 1e-12) return p;
    const dx = (p.x - this.cx) / this.R;
    const dy = (p.y - this.cy) / this.R;
    const f = 1 + this.k1 * (dx * dx + dy * dy);
    return { x: this.cx + (p.x - this.cx) * f, y: this.cy + (p.y - this.cy) * f };
  }

  distort(u: Pt): Pt {
    if (Math.abs(this.k1) < 1e-12) return u;
    const ux = (u.x - this.cx) / this.R;
    const uy = (u.y - this.cy) / this.R;
    const ru = Math.hypot(ux, uy);
    if (ru < 1e-12) return u;
    let r = ru;
    for (let it = 0; it < 6; it++) {
      const f = r * (1 + this.k1 * r * r) - ru;
      const df = 1 + 3 * this.k1 * r * r;
      if (Math.abs(df) < 1e-6) break;
      r -= f / df;
    }
    const scale = r / ru;
    return { x: this.cx + (u.x - this.cx) * scale, y: this.cy + (u.y - this.cy) * scale };
  }
}

export function jacobian(H: readonly number[], x: number, y: number): [number, number, number, number] {
  const X = H[0] * x + H[1] * y + H[2];
  const Y = H[3] * x + H[4] * y + H[5];
  const W = H[6] * x + H[7] * y + H[8];
  const invW2 = 1 / (Math.abs(W) > 1e-12 ? W * W : 1e-24);
  return [
    (H[0] * W - X * H[6]) * invW2,
    (H[1] * W - X * H[7]) * invW2,
    (H[3] * W - Y * H[6]) * invW2,
    (H[4] * W - Y * H[7]) * invW2,
  ];
}

export class FrameModel {
  w: number;
  h: number;
  rad: RadialModel;
  H: Mat3;
  Hinv: Mat3;

  constructor(w: number, h: number, H: readonly number[], k1 = 0) {
    this.w = w;
    this.h = h;
    this.rad = new RadialModel(w, h, k1);
    this.H = normalizeH3(H);
    this.Hinv = inverseH3(this.H);
  }

  toCanvas(p: Pt): Pt {
    return applyH3(this.H, ...(() => {
      const u = this.rad.undistort(p);
      return [u.x, u.y] as const;
    })());
  }

  toFrame(c: Pt): Pt {
    return this.rad.distort(applyH3(this.Hinv, c.x, c.y));
  }

  /** Frame pixels per canvas pixel at canvas point c. */
  scaleAt(c: Pt): number {
    const J = jacobian(this.Hinv, c.x, c.y);
    return Math.sqrt(Math.max(1e-12, Math.abs(J[0] * J[3] - J[1] * J[2])));
  }

  footprint(): [Pt, Pt, Pt, Pt] {
    return [
      this.toCanvas({ x: 0, y: 0 }),
      this.toCanvas({ x: this.w, y: 0 }),
      this.toCanvas({ x: this.w, y: this.h }),
      this.toCanvas({ x: 0, y: this.h }),
    ];
  }
}

export interface HCheck {
  ok: boolean;
  reason: '' | 'degenerate' | 'mirrored' | 'folded' | 'stretch' | 'perspective';
  scale: number;
  anisotropy: number;
  scaleSpread: number;
}

export function polygonArea(poly: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    a += poly[i].x * poly[j].y - poly[j].x * poly[i].y;
  }
  return 0.5 * a;
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const ccw = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return ccw(a, b, c) * ccw(a, b, d) < 0 && ccw(c, d, a) * ccw(c, d, b) < 0;
}

function singularValues2x2(J: [number, number, number, number]): [number, number] {
  const [a, b, c, d] = J;
  const t1 = a * a + b * b + c * c + d * d;
  const diff = (a * a + b * b) - (c * c + d * d);
  const dot = a * c + b * d;
  const disc = Math.sqrt(diff * diff + 4 * dot * dot);
  const s1 = Math.sqrt(Math.max(0, 0.5 * (t1 + disc)));
  const s2 = Math.sqrt(Math.max(0, 0.5 * (t1 - disc)));
  return [s1, s2];
}

export function validateHomography(H: readonly number[], srcW: number, srcH: number): HCheck {
  const out: HCheck = { ok: false, reason: 'degenerate', scale: 0, anisotropy: 0, scaleSpread: 0 };
  if (H.length !== 9 || H.some((v) => !Number.isFinite(v))) return out;

  const corners: Pt[] = [
    { x: 0, y: 0 },
    { x: srcW, y: 0 },
    { x: srcW, y: srcH },
    { x: 0, y: srcH },
  ];
  const img: Pt[] = [];
  for (const c of corners) {
    if (homographyW(H, c.x, c.y) <= 1e-6) {
      out.reason = 'folded';
      return out;
    }
    const p = applyH3(H, c.x, c.y);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return out;
    img.push(p);
  }
  if (segmentsCross(img[0], img[1], img[2], img[3]) || segmentsCross(img[1], img[2], img[3], img[0])) {
    out.reason = 'folded';
    return out;
  }

  let minScale = Infinity;
  let maxScale = 0;
  let maxAniso = 0;
  const probes: Pt[] = [...corners, { x: srcW * 0.5, y: srcH * 0.5 }];
  for (let i = 0; i < probes.length; i++) {
    const J = jacobian(H, probes[i].x, probes[i].y);
    const det = J[0] * J[3] - J[1] * J[2];
    if (det <= 0) {
      out.reason = 'mirrored';
      return out;
    }
    const [sMax, sMin] = singularValues2x2(J);
    if (sMin < 1e-6) {
      out.reason = 'degenerate';
      return out;
    }
    const localScale = Math.sqrt(det);
    if (i === 4) out.scale = 1 / localScale; // src pixels per dst pixel
    minScale = Math.min(minScale, localScale);
    maxScale = Math.max(maxScale, localScale);
    maxAniso = Math.max(maxAniso, sMax / sMin);
  }

  out.anisotropy = maxAniso;
  out.scaleSpread = maxScale / Math.max(1e-12, minScale);
  if (out.scale < 0.05 || out.scale > 60) {
    out.reason = 'stretch';
    return out;
  }
  if (out.anisotropy > 3.0) {
    out.reason = 'stretch';
    return out;
  }
  if (out.scaleSpread > 2.5) {
    out.reason = 'perspective';
    return out;
  }

  out.ok = true;
  out.reason = '';
  return out;
}

export function pointInQuad(q: readonly [Pt, Pt, Pt, Pt], p: Pt): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

export function convexHullArea(pts: readonly Pt[]): number {
  if (pts.length < 3) return 0;
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  return Math.abs(polygonArea(hull));
}

function normalizePts(pts: readonly Pt[]): { norm: Pt[]; T: Mat3 } {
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
  const T: Mat3 = [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
  const norm = pts.map((p) => ({ x: s * (p.x - mx), y: s * (p.y - my) }));
  return { norm, T };
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (Math.abs(factor) < 1e-18) continue;
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/** Computes a homography from >= 4 point pairs via normalized DLT + Gauss-Newton reprojection polish. */
export function homographyFromPointsDLT(
  srcPts: readonly Pt[],
  dstPts: readonly Pt[]
): { ok: boolean; H: Mat3; rms: number } {
  const n = srcPts.length;
  if (n < 4 || n !== dstPts.length) return { ok: false, H: identityH3(), rms: Infinity };

  const na = normalizePts(srcPts);
  const nb = normalizePts(dstPts);

  // Build 8x8 normal equations A^T A h = A^T rhs with h8 fixed to 1 (works cleanly on normalized coords)
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);

  for (let i = 0; i < n; i++) {
    const x = na.norm[i].x;
    const y = na.norm[i].y;
    const u = nb.norm[i].x;
    const v = nb.norm[i].y;
    const r1 = [x, y, 1, 0, 0, 0, -u * x, -u * y];
    const r2 = [0, 0, 0, x, y, 1, -v * x, -v * y];
    for (let r = 0; r < 8; r++) {
      atb[r] += r1[r] * u + r2[r] * v;
      for (let c = 0; c < 8; c++) {
        ata[r][c] += r1[r] * r1[c] + r2[r] * r2[c];
      }
    }
  }

  const sol = solveLinearSystem(ata, atb);
  if (!sol) return { ok: false, H: identityH3(), rms: Infinity };
  let Hn: Mat3 = [sol[0], sol[1], sol[2], sol[3], sol[4], sol[5], sol[6], sol[7], 1];

  // 4 Gauss-Newton iterations on normalized reprojection error
  for (let it = 0; it < 4 && n >= 4; it++) {
    const jt = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
    const jr = new Array<number>(8).fill(0);
    for (let i = 0; i < n; i++) {
      const x = na.norm[i].x;
      const y = na.norm[i].y;
      const u = nb.norm[i].x;
      const v = nb.norm[i].y;
      const X = Hn[0] * x + Hn[1] * y + Hn[2];
      const Y = Hn[3] * x + Hn[4] * y + Hn[5];
      const W = Hn[6] * x + Hn[7] * y + Hn[8];
      if (Math.abs(W) < 1e-8) break;
      const px = X / W;
      const py = Y / W;
      const ex = u - px;
      const ey = v - py;
      const jx = [x / W, y / W, 1 / W, 0, 0, 0, (-X * x) / (W * W), (-X * y) / (W * W)];
      const jy = [0, 0, 0, x / W, y / W, 1 / W, (-Y * x) / (W * W), (-Y * y) / (W * W)];
      for (let r = 0; r < 8; r++) {
        jr[r] += jx[r] * ex + jy[r] * ey;
        for (let c = 0; c < 8; c++) {
          jt[r][c] += jx[r] * jx[c] + jy[r] * jy[c];
        }
      }
    }
    for (let d = 0; d < 8; d++) jt[d][d] += 1e-6;
    const step = solveLinearSystem(jt, jr);
    if (!step) break;
    const normStep = Math.hypot(...step);
    Hn = [
      Hn[0] + step[0], Hn[1] + step[1], Hn[2] + step[2],
      Hn[3] + step[3], Hn[4] + step[4], Hn[5] + step[5],
      Hn[6] + step[6], Hn[7] + step[7], 1,
    ];
    if (normStep < 1e-7) break;
  }

  const H = normalizeH3(mulH3(inverseH3(nb.T), mulH3(Hn, na.T)));
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const q = applyH3(H, srcPts[i].x, srcPts[i].y);
    ss += (q.x - dstPts[i].x) ** 2 + (q.y - dstPts[i].y) ** 2;
  }
  const rms = Math.sqrt(ss / n);
  return { ok: Number.isFinite(rms), H, rms };
}
