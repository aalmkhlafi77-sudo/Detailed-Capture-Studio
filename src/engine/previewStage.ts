// Helpers for choosing and assembling an intermediate-resolution preview stage
// from a Deep Zoom pyramid without loading the full multi-megapixel output or
// falling back to a 1x1 level-0 tile.
import { getBlob } from '../storage/opfs';
import type { FusionManifest } from '../types/project';

export interface PreviewLevelSpec {
  level: number;
  width: number;
  height: number;
  div: number;
}

/**
 * Selects the highest-resolution pyramid level whose maximum dimension is <= maxSide
 * (never picking the 1x1 level-0 tile when higher levels exist).
 */
export function pickPreviewLevel(
  manifest: Pick<FusionManifest, 'width' | 'height' | 'maxLevel'>,
  maxSide = 1400
): PreviewLevelSpec {
  const maxL = Math.max(0, manifest.maxLevel);
  if (Math.max(manifest.width, manifest.height) <= maxSide) {
    return {
      level: maxL,
      width: Math.max(1, manifest.width),
      height: Math.max(1, manifest.height),
      div: 1,
    };
  }

  for (let L = maxL; L >= 1; L--) {
    const div = 1 << (maxL - L);
    const width = Math.max(1, Math.ceil(manifest.width / div));
    const height = Math.max(1, Math.ceil(manifest.height / div));
    if (Math.max(width, height) <= maxSide) {
      return { level: L, width, height, div };
    }
  }

  const div = 1 << maxL;
  return {
    level: 0,
    width: Math.max(1, Math.ceil(manifest.width / div)),
    height: Math.max(1, Math.ceil(manifest.height / div)),
    div,
  };
}

/**
 * Loads and stitches only the preview-level tiles into an offscreen canvas.
 * Returns null if tiles cannot be read or decoded so the caller can fall back safely.
 */
export async function assemblePreviewCanvas(
  projectId: string,
  manifest: Pick<FusionManifest, 'runId' | 'width' | 'height' | 'maxLevel' | 'tileSize'>,
  maxSide = 1400
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; level: number } | null> {
  const spec = pickPreviewLevel(manifest, maxSide);
  const cols = Math.ceil(spec.width / manifest.tileSize);
  const rows = Math.ceil(spec.height / manifest.tileSize);

  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  let drawnTiles = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const blob = await getBlob(
        `projects/${projectId}/runs/${manifest.runId}/tiles/${spec.level}/${c}_${r}`
      );
      if (!blob) continue;
      try {
        const bmp = await createImageBitmap(blob);
        ctx.drawImage(bmp, c * manifest.tileSize, r * manifest.tileSize);
        bmp.close();
        drawnTiles++;
      } catch {
        // Fallback via HTMLImageElement if ImageBitmap decode fails for any blob
        const ok = await new Promise<boolean>((resolve) => {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            ctx.drawImage(img, c * manifest.tileSize, r * manifest.tileSize);
            URL.revokeObjectURL(url);
            resolve(true);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(false);
          };
          img.src = url;
        });
        if (ok) drawnTiles++;
      }
    }
  }

  if (drawnTiles === 0) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  return { canvas, width: spec.width, height: spec.height, level: spec.level };
}
