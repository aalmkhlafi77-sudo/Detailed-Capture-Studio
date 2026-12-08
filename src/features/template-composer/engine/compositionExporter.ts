import { renderComposition } from './compositionRenderer';
import type { ExportSettings, ImageSlotRecord, LayoutSettings, TextElementRecord } from '../types/template';

export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/png';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function generateCompositionExport(
  projectState: {
    canvas: { width: number; height: number };
    slots: ImageSlotRecord[];
    textElements: TextElementRecord[];
    layoutSettings: LayoutSettings;
  },
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null,
  options: Partial<ExportSettings> & { lang?: string } = {}
) {
  const scale = parseFloat(String(options.scale || 1));
  const targetW = Math.round(projectState.canvas.width * scale);
  const targetH = Math.round(projectState.canvas.height * scale);
  const requestedMime = options.mimeType || 'image/png';
  const quality = parseFloat(String(options.quality || 0.92));
  const lang = options.lang || 'ar';

  const warnings: string[] = [];
  const MAX_DIM = 8192;
  const MAX_PIXELS = 36000000;
  if (targetW > MAX_DIM || targetH > MAX_DIM || targetW * targetH > MAX_PIXELS) {
    return {
      error:
        lang === 'ar'
          ? `الدقة المطلوبة (${targetW}×${targetH} px) تتجاوز سعة الذاكرة الآمنة للمتصفح. يرجى اختيار مضاعف دقة أقل.`
          : `Requested resolution (${targetW}×${targetH} px) exceeds safe browser Canvas memory. Please choose a lower scale.`,
    };
  }

  let offscreen: HTMLCanvasElement;
  try {
    offscreen = document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context allocation failed');

    const renderState = JSON.parse(JSON.stringify(projectState));
    if (requestedMime === 'image/jpeg' && renderState.layoutSettings.bgType === 'transparent') {
      renderState.layoutSettings.bgType = 'solid';
      renderState.layoutSettings.bgColor = '#ffffff';
      warnings.push(
        lang === 'ar'
          ? 'صيغة JPEG لا تدعم الشفافية؛ تم اعتماد خلفية بيضاء تلقائياً.'
          : 'JPEG does not support transparency; white background applied.'
      );
    }

    renderComposition(offscreen, renderState, assetResolver, { isExport: true });

    let dataUrl = offscreen.toDataURL(requestedMime, quality);
    if (!dataUrl || dataUrl === 'data:,') {
      throw new Error('Canvas encoding returned empty buffer');
    }

    let actualMime = requestedMime;
    if (requestedMime === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
      actualMime = 'image/png';
      dataUrl = offscreen.toDataURL('image/png');
      warnings.push(
        lang === 'ar'
          ? 'متصفحك لا يدعم تصدير WebP مباشرة؛ تم التحويل إلى PNG.'
          : 'Your browser does not support WebP encoding; switched to PNG.'
      );
    }

    const extMap: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const ext = extMap[actualMime] || 'png';
    const blob = dataUrlToBlob(dataUrl);

    offscreen.width = 1;
    offscreen.height = 1;

    return {
      dataUrl,
      blob,
      ext,
      width: targetW,
      height: targetH,
      actualMime,
      warnings,
    };
  } catch (err) {
    return {
      error:
        lang === 'ar'
          ? `تعذر تصدير المقاس (${targetW}×${targetH}): ${err instanceof Error ? err.message : 'Unknown error'}.`
          : `Failed to export (${targetW}×${targetH}): ${err instanceof Error ? err.message : 'Unknown error'}.`,
    };
  }
}
