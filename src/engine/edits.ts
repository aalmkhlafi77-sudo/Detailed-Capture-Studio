// Non-destructive geometric and tonal edits ported directly from core/src/export.cpp.
import type { ColorEdits, ProjectEdits } from '../types/project';
import { applyH3, homographyFromPointsDLT, identityH3, inverseH3, mulH3, translateH3, type Mat3, type Pt } from './geom';

export const DEFAULT_COLOR_EDITS: ColorEdits = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};

export const DEFAULT_PROJECT_EDITS: ProjectEdits = {
  rot90: 0,
  flipH: false,
  flipV: false,
  angle: 0,
  color: { ...DEFAULT_COLOR_EDITS },
  overrides: [],
};

export interface EditTransform {
  M: Mat3;           // base output px -> export px (continuous)
  Minv: Mat3;        // export px -> base output px
  w: number;
  h: number;
  identity: boolean;
  integerOnly: boolean;
  color: number[];   // 12-element 3x4 affine RGB matrix in [0,1]
  hasColor: boolean;
  highlights: number;
  shadows: number;
}

export function colorMatrixFromEdits(c: ColorEdits): number[] {
  const ev = c.exposure || 0;
  const con = c.contrast || 0;
  const sat = c.saturation || 0;
  const temp = c.temperature || 0;
  const tint = c.tint || 0;

  const g = Math.pow(2.0, ev / 2.2);
  const gr = g * (1 + 0.25 * temp) * (1 + 0.10 * tint);
  const gg = g * (1 - 0.20 * tint);
  const gb = g * (1 - 0.25 * temp) * (1 + 0.10 * tint);
  const k = con >= 0 ? 1 + con : 1 + 0.6 * con;
  const s = 1 + sat;
  const lr = 0.2126;
  const lg = 0.7152;
  const lb = 0.0722;
  const S = [
    lr + (1 - lr) * s, lg * (1 - s), lb * (1 - s),
    lr * (1 - s), lg + (1 - lg) * s, lb * (1 - s),
    lr * (1 - s), lg * (1 - s), lb + (1 - lb) * s,
  ];
  const G = [gr, gg, gb];
  const off = 0.5 - 0.5 * k;
  const m = new Array<number>(12).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let cI = 0; cI < 3; cI++) {
      m[r * 4 + cI] = S[r * 3 + cI] * k * G[cI];
    }
    m[r * 4 + 3] = (S[r * 3] + S[r * 3 + 1] + S[r * 3 + 2]) * off;
  }
  return m;
}

export function makeEditTransform(edits: ProjectEdits, outW: number, outH: number): EditTransform {
  let M = identityH3();
  let w = outW;
  let h = outH;
  let resample = false;

  if (edits.perspective && edits.perspective.length === 4) {
    const src: Pt[] = edits.perspective.map(([px, py]) => ({ x: px * w, y: py * h }));
    const dst: Pt[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    const dlt = homographyFromPointsDLT(src, dst);
    if (dlt.ok) {
      M = mulH3(dlt.H, M);
      resample = true;
    }
  }

  if (edits.flipH) {
    M = mulH3([-1, 0, w, 0, 1, 0, 0, 0, 1], M);
  }
  if (edits.flipV) {
    M = mulH3([1, 0, 0, 0, -1, h, 0, 0, 1], M);
  }

  const k = ((edits.rot90 % 4) + 4) % 4;
  if (k === 1) {
    M = mulH3([0, -1, h, 1, 0, 0, 0, 0, 1], M);
    [w, h] = [h, w];
  } else if (k === 2) {
    M = mulH3([-1, 0, w, 0, -1, h, 0, 0, 1], M);
  } else if (k === 3) {
    M = mulH3([0, 1, 0, -1, 0, w, 0, 0, 1], M);
    [w, h] = [h, w];
  }

  const ang = edits.angle || 0;
  if (Math.abs(ang) > 1e-6) {
    const rad = (ang * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const aspect = Math.max(w / Math.max(1, h), h / Math.max(1, w));
    const kk = 1.0 / (Math.abs(c) + aspect * Math.abs(s));
    const nw = Math.max(1, Math.floor(w * kk));
    const nh = Math.max(1, Math.floor(h * kk));
    const R: Mat3 = [c, -s, 0, s, c, 0, 0, 0, 1];
    M = mulH3(translateH3(nw / 2, nh / 2), mulH3(R, mulH3(translateH3(-w / 2, -h / 2), M)));
    w = nw;
    h = nh;
    resample = true;
  }

  if (edits.crop) {
    const cr = edits.crop;
    const cx = Math.round(Math.max(0, Math.min(1, cr.x)) * w);
    const cy = Math.round(Math.max(0, Math.min(1, cr.y)) * h);
    const cw = Math.max(1, Math.min(Math.round(Math.max(0, Math.min(1, cr.w)) * w), w - cx));
    const ch = Math.max(1, Math.min(Math.round(Math.max(0, Math.min(1, cr.h)) * h), h - cy));
    if (cx !== 0 || cy !== 0 || cw !== w || ch !== h) {
      M = mulH3(translateH3(-cx, -cy), M);
      w = cw;
      h = ch;
    }
  }

  const I = identityH3();
  const isIdentity = M.every((v, i) => Math.abs(v - I[i]) <= 1e-10) && Math.round(w) === outW && Math.round(h) === outH;
  const color = colorMatrixFromEdits(edits.color);
  const idColor = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const hasColorMatrix = color.some((v, i) => Math.abs(v - idColor[i]) > 1e-6);
  const highlights = edits.color.highlights || 0;
  const shadows = edits.color.shadows || 0;

  return {
    M,
    Minv: inverseH3(M),
    w: Math.max(1, Math.round(w)),
    h: Math.max(1, Math.round(h)),
    identity: isIdentity,
    integerOnly: !resample,
    color,
    hasColor: hasColorMatrix || Math.abs(highlights) > 1e-4 || Math.abs(shadows) > 1e-4,
    highlights,
    shadows,
  };
}

export function applyEditColorRGBA(rgba: Uint8ClampedArray, T: EditTransform): void {
  if (!T.hasColor) return;
  const m = T.color;
  const hi = T.highlights;
  const sh = T.shadows;
  const hasHS = Math.abs(hi) > 1e-4 || Math.abs(sh) > 1e-4;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i] / 255;
    const g = rgba[i + 1] / 255;
    const b = rgba[i + 2] / 255;

    let nr = m[0] * r + m[1] * g + m[2] * b + m[3];
    let ng = m[4] * r + m[5] * g + m[6] * b + m[7];
    let nb = m[8] * r + m[9] * g + m[10] * b + m[11];

    if (hasHS) {
      const luma = 0.2126 * Math.max(0, Math.min(1, nr)) + 0.7152 * Math.max(0, Math.min(1, ng)) + 0.0722 * Math.max(0, Math.min(1, nb));
      const shadowW = (1 - luma) * (1 - luma);
      const hiW = luma * luma;
      const gain = 1 + sh * 0.45 * shadowW + hi * 0.45 * hiW;
      nr *= gain;
      ng *= gain;
      nb *= gain;
    }

    rgba[i] = Math.max(0, Math.min(255, Math.round(nr * 255)));
    rgba[i + 1] = Math.max(0, Math.min(255, Math.round(ng * 255)));
    rgba[i + 2] = Math.max(0, Math.min(255, Math.round(nb * 255)));
  }
}

export function mapCanvasToExportPoint(p: Pt, scaleX: number, scaleY: number, T: EditTransform): Pt {
  return applyH3(T.M, p.x * scaleX, p.y * scaleY);
}

export function mapExportToCanvasPoint(p: Pt, scaleX: number, scaleY: number, T: EditTransform): Pt {
  const b = applyH3(T.Minv, p.x, p.y);
  return { x: b.x / scaleX, y: b.y / scaleY };
}
