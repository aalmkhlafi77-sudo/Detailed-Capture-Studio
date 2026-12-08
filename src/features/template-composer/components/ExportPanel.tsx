import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { generateCompositionExport } from '../engine/compositionExporter';
import type { Language, ExportSettings, ImageSlotRecord, LayoutSettings, TextElementRecord } from '../types/template';

interface ExportPanelProps {
  open: boolean;
  lang: Language;
  projectState: {
    canvas: { width: number; height: number };
    slots: ImageSlotRecord[];
    textElements: TextElementRecord[];
    layoutSettings: LayoutSettings;
  };
  exportSettings: ExportSettings;
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<ExportSettings>) => void;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  open,
  lang,
  projectState,
  exportSettings,
  assetResolver,
  onClose,
  onUpdateSettings,
}) => {
  const [previewResult, setPreviewResult] = useState<any>(null);
  const isAr = lang === 'ar';

  useEffect(() => {
    if (!open) return;
    const res = generateCompositionExport(projectState, assetResolver, {
      ...exportSettings,
      lang,
    });
    setPreviewResult(res);
  }, [open, projectState, exportSettings, assetResolver, lang]);

  if (!open) return null;

  const handleDownload = () => {
    if (!previewResult || previewResult.error || !previewResult.blob) return;
    const safeName = (exportSettings.filename || 'magic-studio-template').replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_');
    const url = URL.createObjectURL(previewResult.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.${previewResult.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
            {isAr ? 'تصدير اللوحة النهائية' : 'Export Final Composition'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'الصيغة' : 'Format'}
            </label>
            <select
              value={exportSettings.mimeType}
              onChange={(e) => onUpdateSettings({ mimeType: e.target.value as any })}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
            >
              <option value="image/png">PNG (Lossless / Transparent)</option>
              <option value="image/jpeg">JPEG (Smaller file size)</option>
              <option value="image/webp">WebP (Modern)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'مضاعف الدقة' : 'Resolution Scale'}
            </label>
            <select
              value={exportSettings.scale}
              onChange={(e) => onUpdateSettings({ scale: parseFloat(e.target.value) })}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
            >
              <option value={1}>1×</option>
              <option value={1.5}>1.5×</option>
              <option value={2}>2×</option>
              <option value={2.7777778}>3000×3750 (Print)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              <span>{isAr ? 'الجودة' : 'Quality'}</span>
              <span className="font-mono tabular-nums">{Math.round(exportSettings.quality * 100)}%</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="1"
              step="0.02"
              value={exportSettings.quality}
              onChange={(e) => onUpdateSettings({ quality: parseFloat(e.target.value) })}
              className="w-full accent-[hsl(var(--primary))]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'اسم الملف' : 'File Name'}
            </label>
            <input
              type="text"
              value={exportSettings.filename}
              onChange={(e) => onUpdateSettings({ filename: e.target.value })}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3 py-2 text-xs"
            />
          </div>
        </div>

        {previewResult?.error && (
          <div role="alert" className="rounded-xl border border-rose-400/50 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
            {previewResult.error}
          </div>
        )}

        {previewResult?.warnings && previewResult.warnings.length > 0 && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
            {previewResult.warnings.join(' ')}
          </div>
        )}

        <div className="flex flex-col items-center justify-center bg-[#090712] p-4 rounded-2xl border border-[hsl(var(--border))] overflow-hidden">
          <div className="text-[11px] font-mono tabular-nums text-white/70 mb-2">
            {previewResult && !previewResult.error ? `${previewResult.width} × ${previewResult.height} px (${previewResult.actualMime})` : ''}
          </div>
          {previewResult?.dataUrl && (
            <img src={previewResult.dataUrl} alt="Export preview" className="max-h-48 object-contain rounded-lg border border-white/20" />
          )}
        </div>

        <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[hsl(var(--border))]">
          <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-sm">
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!previewResult || !!previewResult.error}
            onClick={handleDownload}
            className="btn-primary px-5 py-2 text-sm"
          >
            <Download className="w-4 h-4" />
            <span>{isAr ? 'تنزيل الصورة الآن' : 'Download Now'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
