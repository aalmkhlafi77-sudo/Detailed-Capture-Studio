import React, { useEffect, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import {
  exportDziZip,
  exportProjectArchiveZip,
  exportStandaloneGalleryZip,
} from '../../engine/archive';
import { makeEditTransform } from '../../engine/edits';
import { sanitizeFilename } from '../../engine/exif';
import { exportFlatImage } from '../../engine/flatExport';
import { fmtDims, fmtNum, getDict } from '../../i18n/translations';
import type { AppSettings, Language, ProjectRecord } from '../../types/project';

interface Props {
  open: boolean;
  lang: Language;
  appSettings: AppSettings;
  project: ProjectRecord;
  onClose: () => void;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

type ExportKind = 'flat' | 'dzi' | 'dcap' | 'gallery';

export const ExportDialog: React.FC<Props> = ({
  open,
  lang,
  appSettings,
  project,
  onClose,
  onToast,
}) => {
  const dict = getDict(lang);
  const manifest = project.result;

  const [kind, setKind] = useState<ExportKind>(manifest ? 'flat' : 'dcap');
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp' | 'tiff'>(appSettings.defaultExportFormat);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [quality, setQuality] = useState(appSettings.defaultExportQuality);
  const [includeMeasurements, setIncludeMeasurements] = useState(project.measurements.length > 0);
  const [stripExif, setStripExif] = useState(appSettings.stripExifOnExport);

  const [galleryTitle, setGalleryTitle] = useState(project.name);
  const [gallerySubtitle, setGallerySubtitle] = useState(
    project.description || (lang === 'ar' ? 'دراسة تفاصيل عالية الدقة متعددة الإطارات' : 'High-Resolution Multi-Frame Detail Study')
  );
  const [includeRawSources, setIncludeRawSources] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [lastFile, setLastFile] = useState<File | null>(null);

  // Sync dialog defaults when switching projects or when fusion state changes (DC23-D04)
  useEffect(() => {
    setKind(manifest ? 'flat' : 'dcap');
    setGalleryTitle(project.name);
    setGallerySubtitle(
      project.description || (lang === 'ar' ? 'دراسة تفاصيل عالية الدقة متعددة الإطارات' : 'High-Resolution Multi-Frame Detail Study')
    );
    setIncludeMeasurements(project.measurements.length > 0);
    setLastFile(null);
    setProgressText('');
  }, [project.id, project.name, project.description, manifest?.runId, manifest, project.measurements.length, lang]);

  useEffect(() => {
    if (open) {
      setFormat(appSettings.defaultExportFormat);
      setQuality(appSettings.defaultExportQuality);
      setStripExif(appSettings.stripExifOnExport);
      if (!manifest) setKind('dcap');
    } else {
      setLastFile(null);
      setProgressText('');
    }
  }, [open, appSettings.defaultExportFormat, appSettings.defaultExportQuality, appSettings.stripExifOnExport, manifest]);

  if (!open) return null;

  const editT = manifest ? makeEditTransform(project.edits, manifest.width, manifest.height) : null;
  const outW = editT ? Math.max(1, Math.round(editT.w * scaleFactor)) : 0;
  const outH = editT ? Math.max(1, Math.round(editT.h * scaleFactor)) : 0;

  const triggerDownload = (blob: Blob, filename: string) => {
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    setLastFile(file);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  };

  const handleGenerate = async () => {
    setBusy(true);
    setProgressText(dict.preparingExport);
    try {
      const baseName = sanitizeFilename(project.name).replace(/\s+/g, '_');
      if (kind === 'flat') {
        const res = await exportFlatImage(project, {
          format,
          scaleFactor,
          quality,
          includeMeasurements,
          stripExif,
          onProgress: (_f, lbl) => setProgressText(lbl),
        });
        const ext = format === 'jpeg' ? 'jpg' : format;
        triggerDownload(res.blob, `${baseName}_${res.width}x${res.height}.${ext}`);
        onToast('success', `${format.toUpperCase()} (${res.width}×${res.height})`);
      } else if (kind === 'dzi') {
        const blob = await exportDziZip(project, (_f, lbl) => setProgressText(lbl));
        triggerDownload(blob, `${baseName}_dzi.zip`);
        onToast('success', `${dict.exportDzi} (${baseName}_dzi.zip)`);
      } else if (kind === 'dcap') {
        const blob = await exportProjectArchiveZip(project, (_f, lbl) => setProgressText(lbl));
        triggerDownload(blob, `${baseName}.dcap.zip`);
        onToast('success', `${dict.exportDcap} (${baseName}.dcap.zip)`);
      } else if (kind === 'gallery') {
        const blob = await exportStandaloneGalleryZip(project, {
          title: galleryTitle.trim() || project.name,
          subtitle: gallerySubtitle.trim(),
          defaultLang: lang,
          defaultTheme: appSettings.theme,
          includeMeasurements,
          includeSourceFrames: includeRawSources,
          stripExif: includeRawSources && stripExif,
          onProgress: (_f, lbl) => setProgressText(lbl),
        });
        triggerDownload(blob, `${baseName}_interactive_gallery.zip`);
        onToast('success', `${dict.exportGallery} (${baseName}_interactive_gallery.zip)`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
      setProgressText('');
    }
  };

  const canShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    lastFile !== null &&
    (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [lastFile] }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
        className="w-full max-w-xl max-h-[92dvh] rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--card-foreground))] shadow-elevated overflow-hidden flex flex-col"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[hsl(var(--border))] flex items-center justify-between gap-3 shrink-0">
          <h2 id="export-dialog-title" className="text-base sm:text-lg font-display font-bold truncate gradient-text">
            {dict.exportAction} — {project.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={dict.cancel}
            className="icon-btn w-8 h-8 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                { id: 'flat', label: dict.exportFlat, needsFusion: true },
                { id: 'gallery', label: dict.exportGallery, needsFusion: true },
                { id: 'dzi', label: dict.exportDzi, needsFusion: true },
                { id: 'dcap', label: dict.exportDcap, needsFusion: false },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={opt.needsFusion && !manifest}
                onClick={() => setKind(opt.id)}
                className={`text-start rounded-2xl border px-3.5 py-2.5 text-xs font-semibold transition-all disabled:opacity-40 ${
                  kind === opt.id
                    ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.12)] text-[hsl(var(--primary))] shadow-xs'
                    : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] hover:bg-[hsla(var(--muted),0.75)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {kind === 'flat' && manifest && (
            <div className="space-y-3 rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.35)] p-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[hsl(var(--muted-foreground))] mb-1.5">{dict.exportFormatLabel}</label>
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as typeof format)}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 focus:outline-none focus:border-[hsl(var(--primary))]"
                  >
                    <option value="png">{dict.formatPngLossless}</option>
                    <option value="jpeg">JPEG</option>
                    <option value="webp">WebP</option>
                    <option value="tiff">{dict.formatTiffRaw}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[hsl(var(--muted-foreground))] mb-1.5">{dict.exportScale}</label>
                  <select
                    dir="ltr"
                    value={scaleFactor}
                    onChange={(e) => setScaleFactor(Number(e.target.value))}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 font-mono tabular-nums focus:outline-none focus:border-[hsl(var(--primary))]"
                  >
                    <option value={1}>100% ({fmtDims(editT?.w ?? manifest.width, editT?.h ?? manifest.height)})</option>
                    <option value={0.5}>50%</option>
                    <option value={0.25}>25%</option>
                  </select>
                </div>
              </div>

              {(format === 'jpeg' || format === 'webp') && (
                <label className="block space-y-1.5">
                  <div className="flex justify-between text-[hsl(var(--muted-foreground))] font-mono tabular-nums">
                    <span>{dict.exportQuality}</span>
                    <span>{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.02}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-[hsl(var(--primary))]"
                  />
                </label>
              )}

              <div className="font-mono tabular-nums text-[hsl(var(--muted-foreground))]">
                {dict.outputSizeLabel}:{' '}
                <bdi dir="ltr">
                  {fmtDims(outW, outH)} ({fmtNum((outW * outH) / 1e6, 1)} MP)
                </bdi>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMeasurements}
                  onChange={(e) => setIncludeMeasurements(e.target.checked)}
                  className="accent-[hsl(var(--primary))]"
                />
                <span>{dict.includeMeasuresToggle}</span>
              </label>
              <p className="text-[11px] leading-snug text-[hsl(var(--muted-foreground))]">
                {dict.exifFlatAlwaysStripped}
              </p>
            </div>
          )}

          {kind === 'gallery' && manifest && (
            <div className="space-y-3 rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.35)] p-4 text-xs">
              <div>
                <label className="block font-medium text-[hsl(var(--muted-foreground))] mb-1.5">{dict.galleryTitle}</label>
                <input
                  type="text"
                  value={galleryTitle}
                  onChange={(e) => setGalleryTitle(e.target.value)}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 focus:outline-none focus:border-[hsl(var(--primary))]"
                />
              </div>
              <div>
                <label className="block font-medium text-[hsl(var(--muted-foreground))] mb-1.5">{dict.gallerySubtitle}</label>
                <input
                  type="text"
                  value={gallerySubtitle}
                  onChange={(e) => setGallerySubtitle(e.target.value)}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 focus:outline-none focus:border-[hsl(var(--primary))]"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMeasurements}
                  onChange={(e) => setIncludeMeasurements(e.target.checked)}
                  className="accent-[hsl(var(--primary))]"
                />
                <span>{dict.includeMeasuresToggle}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRawSources}
                  onChange={(e) => setIncludeRawSources(e.target.checked)}
                  className="accent-[hsl(var(--primary))]"
                />
                <span>{dict.includeRawSourcesToggle}</span>
              </label>
              {includeRawSources && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripExif}
                    onChange={(e) => setStripExif(e.target.checked)}
                    className="accent-[hsl(var(--primary))]"
                  />
                  <span>{dict.stripExifToggle}</span>
                </label>
              )}
            </div>
          )}

          {busy && progressText && (
            <div className="text-xs font-mono tabular-nums text-[hsl(var(--primary))]">
              {progressText}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-[hsl(var(--border))] shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {canShare && lastFile && (
            <button
              type="button"
              onClick={() => void navigator.share({ files: [lastFile], title: project.name })}
              className="btn-secondary px-4 py-2 text-xs"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{dict.shareFile}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary px-4 py-2 text-xs"
          >
            {dict.cancel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerate()}
            className="btn-primary px-5 py-2 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{dict.generateExport}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
