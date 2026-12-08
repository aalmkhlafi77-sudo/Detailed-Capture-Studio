import React, { useEffect, useRef, useState } from 'react';
import { Archive, Download, Film, Grid, Info, Loader2, X } from 'lucide-react';
import {
  clampVideoDimensions,
  exportCompositionVideo,
  generateCompositionExport,
  generateIndividualSlices,
  packageSlicesAsZip,
  resolveVideoMimeConfig,
} from '../engine/compositionExporter';
import { triggerDownload } from '../storage/templateProjectStorage';
import type {
  EntranceAnimationType,
  ExportSettings,
  ImageSlotRecord,
  Language,
  LayoutSettings,
  SwatchBarConfig,
  TextElementRecord,
  VideoContainerPreference,
} from '../types/template';

interface ExportPanelProps {
  open: boolean;
  lang: Language;
  projectState: {
    canvas: { width: number; height: number };
    slots: ImageSlotRecord[];
    textElements: TextElementRecord[];
    swatchBar?: SwatchBarConfig;
    layoutSettings: LayoutSettings;
  };
  exportSettings: ExportSettings;
  assetResolver: (assetId: string | null) => { img: HTMLImageElement } | null;
  bgVideoEl: HTMLVideoElement | null;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<ExportSettings>) => void;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  open,
  lang,
  projectState,
  exportSettings,
  assetResolver,
  bgVideoEl,
  onClose,
  onUpdateSettings,
  onToast,
}) => {
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [sliceBusy, setSliceBusy] = useState(false);

  // Video export controls
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [recording, setRecording] = useState(false);
  const [videoStatus, setVideoStatus] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const isAr = lang === 'ar';

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setRecording(false);
      setVideoStatus('');
      return;
    }
    const res = generateCompositionExport(projectState, assetResolver, {
      ...exportSettings,
      lang,
      bgVideo: bgVideoEl,
    });
    setPreviewResult(res);
  }, [open, projectState, exportSettings, assetResolver, lang, bgVideoEl]);

  if (!open) return null;

  const safeBaseName =
    (exportSettings.filename || 'magic-studio-template').trim().replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_') ||
    'magic-studio-template';

  const populatedCount = projectState.slots.filter((s) => s.assetId && assetResolver(s.assetId)).length;
  const videoDurationSec = exportSettings.videoDurationSec ?? 5;
  const videoSpeed = exportSettings.videoSpeed ?? 1;
  const videoEntrance = exportSettings.videoEntrance ?? 'slideUp';
  const videoContainer = exportSettings.videoContainer ?? 'auto';
  const maxTrim = bgVideoEl && Number.isFinite(bgVideoEl.duration) ? Math.max(0, +(bgVideoEl.duration - 0.5).toFixed(1)) : 30;
  const videoDims = clampVideoDimensions(projectState.canvas.width, projectState.canvas.height, 1920);
  const detectedMime = resolveVideoMimeConfig(videoContainer);

  const handleDownloadBoard = () => {
    if (!previewResult || previewResult.error || !previewResult.blob) return;
    triggerDownload(previewResult.blob, `${safeBaseName}.${previewResult.ext}`);
    onToast('success', isAr ? 'تم تنزيل اللوحة كاملة.' : 'Composition image downloaded.');
  };

  const handleDownloadSlicesIndividual = async () => {
    if (populatedCount === 0 || sliceBusy) return;
    setSliceBusy(true);
    try {
      const slices = generateIndividualSlices(projectState, assetResolver, {
        scale: exportSettings.scale,
        mimeType: exportSettings.mimeType,
        quality: exportSettings.quality,
        baseFilename: safeBaseName,
      });
      for (const s of slices) {
        triggerDownload(s.blob, s.filename);
        await new Promise((r) => setTimeout(r, 180));
      }
      onToast(
        'success',
        isAr ? `تم تنزيل ${slices.length} صور منفردة بنجاح.` : `Downloaded ${slices.length} individual slot files.`
      );
    } finally {
      setSliceBusy(false);
    }
  };

  const handleDownloadSlicesZip = async () => {
    if (populatedCount === 0 || sliceBusy) return;
    setSliceBusy(true);
    try {
      const slices = generateIndividualSlices(projectState, assetResolver, {
        scale: exportSettings.scale,
        mimeType: exportSettings.mimeType,
        quality: exportSettings.quality,
        baseFilename: safeBaseName,
      });
      const zipBlob = await packageSlicesAsZip(slices);
      triggerDownload(zipBlob, `${safeBaseName}_slices.zip`);
      onToast(
        'success',
        isAr ? `تم تنزيل أرشيف الشرائح (${slices.length} صور).` : `Downloaded ${slices.length} slices as ZIP.`
      );
    } finally {
      setSliceBusy(false);
    }
  };

  const handleRecordVideo = async () => {
    if (!bgVideoEl || recording) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRecording(true);
    setVideoStatus(isAr ? 'جارٍ تحضير المسجل...' : 'Preparing video recorder...');

    try {
      const result = await exportCompositionVideo({
        projectState,
        bgVideo: bgVideoEl,
        assetResolver,
        durationSec: videoDurationSec,
        trimStartSec,
        playbackSpeed: videoSpeed,
        entranceType: videoEntrance,
        containerPref: videoContainer,
        signal: ctrl.signal,
        onStatus: (msg) => setVideoStatus(isAr ? `جارٍ التسجيل (${msg})...` : `Recording (${msg})...`),
      });

      triggerDownload(result.blob, `${safeBaseName}_hero.${result.ext}`);
      const fallbackNote = result.fellBackToWebm
        ? isAr
          ? ' (تم استخدام WebM لعدم دعم MP4 مباشرة في هذا المتصفح)'
          : ' (Used WebM because browser does not support MP4 recording)'
        : '';
      setVideoStatus(
        (isAr
          ? `تم تصدير الفيديو ${result.width}×${result.height} (${result.ext.toUpperCase()})!`
          : `Exported ${result.width}×${result.height} ${result.ext.toUpperCase()}!`) + fallbackNote
      );
      onToast('success', isAr ? 'تم تصدير فيديو الهيرو بنجاح.' : 'Hero video exported.');
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setVideoStatus(isAr ? 'تم إلغاء تسجيل الفيديو.' : 'Video recording cancelled.');
      } else {
        const msg = err instanceof Error ? err.message : 'Video export failed';
        setVideoStatus(msg);
        onToast('error', msg);
      }
    } finally {
      setRecording(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 sm:p-6 space-y-4 shadow-elevated max-h-[92vh] overflow-y-auto flex flex-col"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
            {isAr ? 'تصدير اللوحة والشرائح والفيديو' : 'Export Composition, Slices & Video'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Image Format & Scale */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'الصيغة' : 'Format'}
            </label>
            <select
              value={exportSettings.mimeType}
              onChange={(e) => onUpdateSettings({ mimeType: e.target.value as any })}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
            >
              <option value="image/png">PNG (Lossless / Transparent)</option>
              <option value="image/jpeg">JPEG (Compact)</option>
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
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
            >
              <option value={1}>1×</option>
              <option value={1.5}>1.5×</option>
              <option value={2}>2×</option>
              <option value={2.7777778}>2.78× (High-Res Print)</option>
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

        {/* Preview + Board Download */}
        <div className="flex flex-col items-center justify-center bg-[#090712] p-3.5 rounded-2xl border border-[hsl(var(--border))] gap-2.5">
          <div className="text-[11px] font-mono tabular-nums text-white/75">
            {previewResult && !previewResult.error
              ? `${previewResult.width} × ${previewResult.height} px (${previewResult.actualMime})`
              : ''}
          </div>
          {previewResult?.dataUrl && (
            <img src={previewResult.dataUrl} alt="Export preview" className="max-h-40 object-contain rounded-lg border border-white/20" />
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 w-full pt-1">
            <button
              type="button"
              disabled={!previewResult || !!previewResult.error}
              onClick={handleDownloadBoard}
              className="btn-primary px-4 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isAr ? 'تنزيل اللوحة كاملة' : 'Download Full Board'}</span>
            </button>

            <button
              type="button"
              disabled={populatedCount === 0 || sliceBusy}
              onClick={() => void handleDownloadSlicesIndividual()}
              className="btn-secondary px-3 py-2 text-xs"
            >
              <Grid className="w-3.5 h-3.5" />
              <span>{isAr ? `كل خانة منفردة (${populatedCount})` : `Each Slot (${populatedCount})`}</span>
            </button>

            <button
              type="button"
              disabled={populatedCount === 0 || sliceBusy}
              onClick={() => void handleDownloadSlicesZip()}
              className="btn-secondary px-3 py-2 text-xs"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{isAr ? 'جميع الشرائح (.zip)' : 'All Slices (.zip)'}</span>
            </button>
          </div>
        </div>

        {/* Hero Video Export Box */}
        <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-[hsl(var(--accent))]" />
              <span className="text-xs font-bold text-[hsl(var(--card-foreground))]">
                {isAr ? 'تصدير فيديو الهيرو والبطاقات المتحركة' : 'Export Animated Hero Video'}
              </span>
            </div>
            <span className="text-[10px] font-mono text-[hsl(var(--muted-foreground))]">
              {videoDims.width}×{videoDims.height} · {detectedMime.ext.toUpperCase()}
            </span>
          </div>

          {!bgVideoEl ? (
            <p className="text-xs text-[hsl(var(--muted-foreground))]">
              {isAr
                ? 'أضف فيديو خلفية أولاً من شريط الأدوات أو تبويب التصميم لتفعيل تسجيل الفيديو مع حركة البطاقات.'
                : 'Attach a background video from the stage bar or Design tab to unlock animated video recording.'}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                    {isAr ? 'المدة' : 'Duration'}
                  </label>
                  <select
                    value={videoDurationSec}
                    onChange={(e) => onUpdateSettings({ videoDurationSec: parseInt(e.target.value, 10) })}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                  >
                    {[3, 5, 8, 10, 15].map((sec) => (
                      <option key={sec} value={sec}>
                        {sec} {isAr ? 'ثوانٍ' : 'sec'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                    {isAr ? 'السرعة' : 'Speed'}
                  </label>
                  <select
                    value={videoSpeed}
                    onChange={(e) => onUpdateSettings({ videoSpeed: parseFloat(e.target.value) })}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                  >
                    {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((spd) => (
                      <option key={spd} value={spd}>
                        {spd}×
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                    {isAr ? 'دخول البطاقات' : 'Entrance'}
                  </label>
                  <select
                    value={videoEntrance}
                    onChange={(e) => onUpdateSettings({ videoEntrance: e.target.value as EntranceAnimationType })}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                  >
                    <option value="slideUp">{isAr ? 'انزلاق لأعلى' : 'Slide Up'}</option>
                    <option value="zoomIn">{isAr ? 'تكبير ناعم' : 'Zoom In'}</option>
                    <option value="fadeIn">{isAr ? 'ظهور تدريجي' : 'Fade In'}</option>
                    <option value="none">{isAr ? 'ثابت بدون حركة' : 'None'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                    {isAr ? 'الحاوية' : 'Container'}
                  </label>
                  <select
                    value={videoContainer}
                    onChange={(e) => onUpdateSettings({ videoContainer: e.target.value as VideoContainerPreference })}
                    className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                  >
                    <option value="auto">{isAr ? 'تلقائي' : 'Auto'}</option>
                    <option value="mp4">MP4 (if supported)</option>
                    <option value="webm">WebM (VP9/VP8)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                  <span>{isAr ? 'نقطة بداية القص (Trim Start)' : 'Trim Start Time'}</span>
                  <span className="font-mono tabular-nums">{trimStartSec.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={maxTrim}
                  step="0.2"
                  value={trimStartSec}
                  onChange={(e) => {
                    const nextVal = parseFloat(e.target.value);
                    setTrimStartSec(nextVal);
                    try {
                      bgVideoEl.currentTime = nextVal;
                    } catch {
                      // Ignore seek errors
                    }
                  }}
                  className="w-full accent-[hsl(var(--accent))]"
                />
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--card),0.6)] p-2.5 text-[11px] text-[hsl(var(--muted-foreground))]">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[hsl(var(--primary))]" />
                <span>
                  {isAr
                    ? 'ملاحظة: الفيديو المصدّر صامت بدون مسار صوتي، وتُحفظ نسبة الأبعاد كاملة مع حافة عظمى 1920px.'
                    : 'Note: Exported video is silent (no audio track). Canvas aspect ratio is preserved up to 1920px max edge.'}
                </span>
              </div>

              {videoStatus && (
                <div className="text-xs font-medium text-[hsl(var(--primary))]">{videoStatus}</div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => void handleRecordVideo()}
                  className="btn-primary px-4 py-2 text-xs flex-1"
                >
                  {recording ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
                  <span>
                    {recording
                      ? isAr
                        ? 'جارٍ تسجيل الفيديو...'
                        : 'Recording Video...'
                      : isAr
                      ? 'بدء تسجيل وتصدير الفيديو'
                      : 'Record & Export Video'}
                  </span>
                </button>
                {recording && (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="btn-secondary px-4 py-2 text-xs text-rose-500"
                  >
                    {isAr ? 'إلغاء التسجيل' : 'Cancel'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="pt-2 flex items-center justify-end border-t border-[hsl(var(--border))]">
          <button type="button" onClick={onClose} className="btn-secondary px-5 py-2 text-xs">
            {isAr ? 'إغلاق' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
