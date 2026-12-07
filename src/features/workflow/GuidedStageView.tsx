import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Compass,
  Download,
  ImagePlus,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { fmtBytes, fmtDims, fmtNum, fmtPct, getDict, translateCategory, translateReason, translateStatus } from '../../i18n/translations';
import { createEmptyEdits } from '../../storage/projectDb';
import type {
  CalibrationRef,
  CoverageGap,
  FrameRecord,
  Language,
  ManualPair,
  MeasurementItem,
  ProjectEdits,
  ProjectRecord,
  SourceOverride,
  WorkerProgress,
} from '../../types/project';
import { evaluateWorkflow, WorkflowStageId } from '../../utils/workflowEngine';
import { CoverageCanvas } from '../coverage/CoverageCanvas';
import { EditorPanel } from '../editor/EditorPanel';
import { ManualAlignView } from '../registration/ManualAlignView';
import { DeepZoomViewer } from '../viewer/DeepZoomViewer';

export interface FailedImportItem {
  id: string;
  file: File;
  role: 'overview' | 'closeup';
  replaceFrameId?: string;
  error: string;
}

interface Props {
  lang: Language;
  project: ProjectRecord;
  activeStage: WorkflowStageId;
  progress: WorkerProgress | null;
  failedImports: FailedImportItem[];
  canUndo: boolean;
  canRedo: boolean;
  onSelectStage: (stage: WorkflowStageId) => void;
  onSwitchToAdvanced: () => void;
  onBackToProjects: () => void;
  onOpenCameraForOverview: () => void;
  onReplaceOverviewFile: (file: File) => Promise<void>;
  onAddCloseupFiles: (files: FileList | File[], hintGap?: CoverageGap | null) => Promise<void>;
  onOpenCameraForCloseups: (hintGap?: CoverageGap | null) => void;
  onReplaceCloseupFile: (frameId: string, file: File) => Promise<void>;
  onRetryFailedImport: (item: FailedImportItem) => Promise<void>;
  onDismissFailedImport: (id: string) => void;
  onLoadSampleSet: () => Promise<void>;
  onUpdateFrame: (frameId: string, patch: Partial<FrameRecord>) => Promise<void>;
  onForceAcceptFrame: (frameId: string) => Promise<void>;
  onRemoveFrame: (frameId: string) => Promise<void>;
  onRegister: () => Promise<void>;
  onManualApply: (frameId: string, pairs: ManualPair[], refine: boolean) => Promise<void>;
  onAcceptCoverage: () => Promise<void>;
  onFuse: (projOverride?: ProjectRecord) => Promise<void>;
  onUpdateEdits: (nextEdits: ProjectEdits, recordHistory?: boolean) => void;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onUpdateCalibration: (cal: CalibrationRef | undefined) => Promise<void>;
  onUpdateMeasurements: (list: MeasurementItem[]) => Promise<void>;
  onAddOverride: (ov: SourceOverride) => Promise<void>;
  onClearOverrides: () => Promise<void>;
  onOpenExport: () => void;
}

const StageFrameCard: React.FC<{
  frame: FrameRecord;
  lang: Language;
  busy: boolean;
  onReplaceFile: (file: File) => Promise<void>;
  onRemove?: () => Promise<void>;
}> = ({ frame, lang, busy, onReplaceFile, onRemove }) => {
  const dict = getDict(lang);
  const thumbUrl = useBlobUrl(frame.thumbKey ?? frame.blobKey);
  const status = frame.reg?.status ?? 'pending';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] overflow-hidden flex flex-col">
      <div className="relative aspect-[4/3] bg-slate-100 dark:bg-[#090d16] overflow-hidden">
        {thumbUrl ? (
          <img src={thumbUrl} alt={frame.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400">
            <Layers className="w-6 h-6" />
          </div>
        )}
        <div className="absolute top-2 start-2 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-medium text-emerald-300 inline-flex items-center gap-1">
          <ShieldCheck className="w-3 h-3" />
          <span>{dict.storageVerifiedBadge}</span>
        </div>
      </div>

      <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {frame.name}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <bdi dir="ltr">{fmtDims(frame.meta.width, frame.meta.height)}</bdi> ·{' '}
            <bdi dir="ltr">{fmtBytes(frame.meta.fileSize)}</bdi>
          </div>
          {frame.role === 'closeup' && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {translateStatus(status, lang)}
              {frame.reg?.effGain !== undefined && (
                <span> · <bdi dir="ltr">{fmtNum(frame.reg.effGain, 1)}x</bdi></span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <label className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
            <RefreshCw className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span>{dict.replaceFrameBtn}</span>
            <input
              type="file"
              disabled={busy}
              accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onReplaceFile(f);
              }}
            />
          </label>
          {onRemove && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRemove()}
              aria-label={`${dict.removeFrame} ${frame.name}`}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const GuidedStageView: React.FC<Props> = ({
  lang,
  project,
  activeStage,
  progress,
  failedImports,
  canUndo,
  canRedo,
  onSelectStage,
  onSwitchToAdvanced,
  onBackToProjects,
  onOpenCameraForOverview,
  onReplaceOverviewFile,
  onAddCloseupFiles,
  onOpenCameraForCloseups,
  onReplaceCloseupFile,
  onRetryFailedImport,
  onDismissFailedImport,
  onLoadSampleSet,
  onUpdateFrame,
  onForceAcceptFrame,
  onRemoveFrame,
  onRegister,
  onManualApply,
  onAcceptCoverage,
  onFuse,
  onUpdateEdits,
  onUndo,
  onRedo,
  onUpdateCalibration,
  onUpdateMeasurements,
  onAddOverride,
  onClearOverrides,
  onOpenExport,
}) => {
  const dict = getDict(lang);
  const evaluation = useMemo(() => evaluateWorkflow(project, lang), [project, lang]);
  const ovFrame = evaluation.overviewFrame;
  const ovThumbUrl = useBlobUrl(ovFrame?.thumbKey ?? ovFrame?.blobKey);
  const closeups = useMemo(
    () => project.frames.filter((f) => f.role === 'closeup' && !f.removed),
    [project.frames]
  );

  // Stage 3 inline manual alignment frame ID
  const [manualFrameId, setManualFrameId] = useState<string | null>(null);
  // Stage 4 selected frame on CoverageCanvas
  const [coverageSelectedId, setCoverageSelectedId] = useState<string | null>(null);
  // Stage 6 sub-tab ('viewer' | 'compare' | 'sourcemap' | 'edit')
  const [reviewSubMode, setReviewSubMode] = useState<'viewer' | 'compare' | 'sourcemap' | 'edit'>('viewer');

  const manualFrame = useMemo(
    () => closeups.find((f) => f.id === manualFrameId) ?? null,
    [closeups, manualFrameId]
  );

  const stageEval = evaluation.stages.find((s) => s.id === activeStage) ?? evaluation.stages[0];

  const failedBanner = failedImports.length > 0 && (
    <div
      role="alert"
      className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 p-3.5 space-y-2.5"
    >
      <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-200">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          {dict.failedSavesTitle} ({failedImports.length})
        </span>
      </div>
      <div className="space-y-2">
        {failedImports.map((item) => (
          <div
            key={item.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/50 bg-white/80 dark:bg-[#0b1120] p-2.5 text-xs"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {item.file.name}
              </div>
              <div className="text-red-700 dark:text-red-300 break-words">{item.error}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!!progress}
                onClick={() => void onRetryFailedImport(item)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] text-white px-3 py-1.5 text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{dict.retrySaveBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => onDismissFailedImport(item.id)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
                <span>{dict.dismissBtn}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // STAGE 1: Project & Overview
  if (activeStage === 'overview') {
    return (
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 max-w-4xl w-full mx-auto space-y-5">
        {failedBanner}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                {project.name}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {translateCategory(project.category, lang)}
                {project.description ? ` · ${project.description}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToProjects}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
              <span>{dict.backToProjects}</span>
            </button>
          </div>

          {ovFrame ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800">
                {ovThumbUrl ? (
                  <img src={ovThumbUrl} alt={ovFrame.name} className="w-full h-full object-contain" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <Layers className="w-8 h-8" />
                  </div>
                )}
                <div className="absolute top-2.5 start-2.5 rounded-md bg-black/75 px-2.5 py-1 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{dict.storageVerifiedBadge}</span>
                </div>
              </div>

              <div className="space-y-3 text-xs sm:text-sm">
                <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                  {ovFrame.name}
                </div>
                <div className="space-y-1.5 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                  <div>
                    <bdi dir="ltr">{fmtDims(ovFrame.meta.width, ovFrame.meta.height)}</bdi> ·{' '}
                    <bdi dir="ltr">{fmtNum((ovFrame.meta.width * ovFrame.meta.height) / 1e6, 1)} MP</bdi>
                  </div>
                  <div>
                    <bdi dir="ltr">{fmtBytes(ovFrame.meta.fileSize)}</bdi> · {ovFrame.meta.colorSpace}
                  </div>
                  {project.calibration && (
                    <div className="text-sky-600 dark:text-sky-400">
                      {dict.calibrationOptional}: <bdi dir="ltr">{project.calibration.length} {project.calibration.unit}</bdi>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <label className="min-h-[44px] inline-flex items-center justify-center gap-2 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-4 py-2 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                    <ImagePlus className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>{dict.replaceOverviewBtn}</span>
                    <input
                      type="file"
                      disabled={!!progress}
                      accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void onReplaceOverviewFile(f);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!!progress}
                    onClick={onOpenCameraForOverview}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] text-white px-4 py-2 text-xs sm:text-sm font-semibold"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>{dict.retakeOverviewBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="py-8 text-center space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-400">{dict.overviewRequired}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <label className="min-h-[44px] inline-flex items-center gap-2 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium">
                  <ImagePlus className="w-4 h-4 text-sky-500" />
                  <span>{dict.chooseOverview}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void onReplaceOverviewFile(f);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={onOpenCameraForOverview}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] text-white px-4 py-2 text-sm font-semibold"
                >
                  <Camera className="w-4 h-4" />
                  <span>{dict.captureWithCamera}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // STAGE 2: Close-up Capture
  if (activeStage === 'capture') {
    return (
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 max-w-5xl w-full mx-auto space-y-5">
        {failedBanner}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                {dict.savedSummaryLabel}: <bdi dir="ltr">{closeups.length}</bdi>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{dict.noCloseupsYet}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!!progress}
                onClick={() => onOpenCameraForCloseups(null)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] disabled:opacity-40 text-white px-4 py-2 text-xs sm:text-sm font-semibold"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>{dict.captureGuided}</span>
              </button>

              <label className="min-h-[44px] inline-flex items-center justify-center gap-2 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-4 py-2 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                <ImagePlus className="w-4 h-4 text-sky-500 shrink-0" />
                <span>{dict.addCloseups}</span>
                <input
                  type="file"
                  multiple
                  disabled={!!progress}
                  accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files) void onAddCloseupFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                disabled={!!progress}
                onClick={() => void onLoadSampleSet()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span>{dict.loadSampleSet}</span>
              </button>
            </div>
          </div>

          {closeups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {dict.noCloseupsYet}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {closeups.map((cf) => (
                <StageFrameCard
                  key={cf.id}
                  frame={cf}
                  lang={lang}
                  busy={!!progress}
                  onReplaceFile={(file) => onReplaceCloseupFile(cf.id, file)}
                  onRemove={() => onRemoveFrame(cf.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // STAGE 3: Analysis & Alignment (with inline Manual Align view)
  if (activeStage === 'register') {
    if (manualFrame) {
      return (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setManualFrameId(null)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
              <span>{dict.backToStageList}</span>
            </button>
            <span className="text-xs font-semibold truncate">{manualFrame.name}</span>
          </div>
          <ManualAlignView
            lang={lang}
            overviewFrame={ovFrame}
            closeupFrame={manualFrame}
            busy={!!progress}
            onApply={async (fid, pairs, refine) => {
              await onManualApply(fid, pairs, refine);
              setManualFrameId(null);
            }}
          />
        </div>
      );
    }

    return (
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 max-w-5xl w-full mx-auto space-y-4">
        {failedBanner}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
              <span className="rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-1">
                {dict.status_verified}: {evaluation.readyCount}
              </span>
              <span className="rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2.5 py-1">
                {dict.status_uncertain}: {evaluation.uncertainCount}
              </span>
              <span className="rounded-md bg-red-500/10 text-red-700 dark:text-red-300 px-2.5 py-1">
                {dict.status_rejected}: {evaluation.rejectedCount}
              </span>
            </div>
            {evaluation.uncertainCount > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">{dict.uncertainWarningNote}</p>
            )}
          </div>

          <button
            type="button"
            disabled={!!progress || closeups.length === 0}
            onClick={() => void onRegister()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] disabled:opacity-40 text-white px-5 py-2 text-xs sm:text-sm font-semibold shrink-0"
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>{dict.registerAction}</span>
          </button>
        </div>

        <div className="space-y-2.5">
          {closeups.map((cf) => {
            const st = cf.reg?.status ?? 'pending';
            const badgeCls =
              st === 'verified' || st === 'manual'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : st === 'uncertain'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : st === 'rejected'
                    ? 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30'
                    : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/30';

            return (
              <div
                key={cf.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {cf.name}
                    </span>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${badgeCls}`}>
                      {translateStatus(st, lang)}
                    </span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <bdi dir="ltr">{fmtDims(cf.meta.width, cf.meta.height)}</bdi>
                    {cf.reg?.effGain !== undefined && (
                      <> · <bdi dir="ltr">{fmtNum(cf.reg.effGain, 2)}x</bdi></>
                    )}
                    {cf.reg?.rmsPx !== undefined && cf.reg.rmsPx > 0 && (
                      <> · RMS <bdi dir="ltr">{fmtNum(cf.reg.rmsPx, 2)} px</bdi></>
                    )}
                  </div>
                  {cf.reg?.reasons && cf.reg.reasons.length > 0 && (
                    <div className="text-xs text-amber-700 dark:text-amber-300">
                      {cf.reg.reasons.map((r) => translateReason(r, lang)).join(' · ')}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cf.included}
                      onChange={(e) => void onUpdateFrame(cf.id, { included: e.target.checked })}
                      className="accent-sky-600"
                    />
                    <span>{cf.included ? dict.includeFrame : dict.excludeFrame}</span>
                  </label>

                  <button
                    type="button"
                    disabled={!!progress}
                    onClick={() => setManualFrameId(cf.id)}
                    className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {dict.openManualAlign}
                  </button>

                  {(st === 'uncertain' || st === 'rejected') && (
                    <button
                      type="button"
                      disabled={!!progress}
                      onClick={() => void onForceAcceptFrame(cf.id)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-500/10 text-amber-800 dark:text-amber-300 px-3 py-1.5 text-xs font-medium"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{dict.forceAccept}</span>
                    </button>
                  )}

                  <label className="min-h-[38px] inline-flex items-center gap-1 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                    <RefreshCw className="w-3.5 h-3.5 text-sky-500" />
                    <span>{dict.replaceFrameBtn}</span>
                    <input
                      type="file"
                      disabled={!!progress}
                      accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void onReplaceCloseupFile(cf.id, f);
                      }}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // STAGE 4: Coverage Review
  if (activeStage === 'coverage') {
    const gapCount = project.coverage?.gaps.length ?? 0;

    return (
      <div className="flex-1 flex flex-col min-h-0">
        {stageEval.needsRerun && (
          <div className="px-4 py-2 border-b border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
            <span>{dict.reanalyzeNewFrames}</span>
            <button
              type="button"
              disabled={!!progress}
              onClick={() => void onRegister()}
              className="rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] text-white px-3 py-1.5 text-xs font-semibold"
            >
              {dict.registerAction}
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col">
          <CoverageCanvas
            lang={lang}
            overviewFrame={ovFrame}
            frames={project.frames}
            coverage={project.coverage}
            selectedFrameId={coverageSelectedId}
            onSelectFrame={(id) => setCoverageSelectedId(id)}
            onOpenManual={() => onSelectStage('register')}
            onCaptureGap={(gap) => onOpenCameraForCloseups(gap)}
          />
        </div>

        {project.coverage && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {dict.coveredPct}: <bdi dir="ltr">{fmtPct(project.coverage.coveredFrac, 1)}</bdi> ·{' '}
              {dict.meanGain}: <bdi dir="ltr">{fmtNum(project.coverage.meanGain, 2)}x</bdi> ·{' '}
              {dict.uncoveredGaps}: <bdi dir="ltr">{gapCount}</bdi>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {gapCount > 0 && !evaluation.coverageAccepted && (
                <button
                  type="button"
                  disabled={!!progress}
                  onClick={() => void onAcceptCoverage()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] text-white px-4 py-2 text-xs font-semibold"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{dict.acceptCoverageProceed}</span>
                </button>
              )}
              {evaluation.coverageAccepted && gapCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{dict.coverageAcceptedNote}</span>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // STAGE 5: Image Fusion
  if (activeStage === 'fuse') {
    const fused = project.result;
    return (
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 max-w-3xl w-full mx-auto space-y-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {dict.fusionSummaryTitle}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {dict.stage5Desc}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3">
              <div className="text-slate-500">{dict.approvedFramesLabel}</div>
              <div className="text-base font-bold font-mono tabular-nums mt-0.5">{evaluation.readyCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3">
              <div className="text-slate-500">{dict.coveredPct}</div>
              <div className="text-base font-bold font-mono tabular-nums mt-0.5">
                <bdi dir="ltr">{project.coverage ? fmtPct(project.coverage.coveredFrac, 1) : '—'}</bdi>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3 col-span-2 sm:col-span-1">
              <div className="text-slate-500">{dict.tileSizeLabel}</div>
              <div className="text-base font-bold font-mono tabular-nums mt-0.5">{project.settings.tileSize} px</div>
            </div>
          </div>

          {fused && !fused.stale && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  <bdi dir="ltr">{fmtDims(fused.width, fused.height)}</bdi> — {dict.pyramidBuiltSuffix}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono tabular-nums text-emerald-900 dark:text-emerald-300">
                <div>{dict.outputResolutionLabel}: <bdi dir="ltr">{fmtDims(fused.width, fused.height)}</bdi></div>
                <div>{dict.detailMpLabel}: <bdi dir="ltr">{fmtNum(fused.stats.estimatedDetailMP, 1)} MP</bdi></div>
                <div>{dict.fusionElapsedLabel}: <bdi dir="ltr">{fmtNum(fused.stats.elapsedMs / 1000, 1)} s</bdi></div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!!progress || evaluation.readyCount === 0}
              onClick={() => void onFuse()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] disabled:opacity-40 text-white px-5 py-2.5 text-sm font-semibold"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{fused?.stale ? dict.recomputeAction : dict.fuseAction}</span>
            </button>

            {fused && !fused.stale && (
              <button
                type="button"
                onClick={() => onSelectStage('edit')}
                className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {dict.modeViewer}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // STAGE 6: Review & Edit
  if (activeStage === 'edit') {
    return (
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex flex-wrap items-center gap-1.5 shrink-0">
          {(
            [
              { id: 'viewer', label: dict.modeViewer },
              { id: 'compare', label: dict.modeCompare },
              { id: 'sourcemap', label: dict.modeSourceMap },
              { id: 'edit', label: dict.modeEdit },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReviewSubMode(tab.id)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                reviewSubMode === tab.id
                  ? 'bg-[#C62828] text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 flex flex-col">
          {reviewSubMode === 'edit' ? (
            <EditorPanel
              lang={lang}
              project={project}
              canUndo={canUndo}
              canRedo={canRedo}
              onUpdateEdits={onUpdateEdits}
              onUndo={() => void onUndo()}
              onRedo={() => void onRedo()}
              onResetEdits={() => onUpdateEdits(createEmptyEdits(), true)}
              onUpdateCalibration={(cal) => void onUpdateCalibration(cal)}
              onUpdateMeasurements={(list) => void onUpdateMeasurements(list)}
            />
          ) : (
            <DeepZoomViewer
              lang={lang}
              project={project}
              mode={reviewSubMode}
              onGoCoverage={() => onSelectStage('coverage')}
              onAddOverride={onAddOverride}
              onClearOverrides={onClearOverrides}
              onOpenFrameInspector={() => onSelectStage('register')}
            />
          )}
        </div>
      </div>
    );
  }

  // STAGE 7: Export & Share
  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6 max-w-3xl w-full mx-auto space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
            <CheckCircle2 className="w-4 h-4" />
            <span>{dict.workflowComplete}</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            {dict.exportReadyTitle}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{dict.stage7Desc}</p>
        </div>

        {project.result && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3">
              <div className="text-slate-500 font-sans">{dict.outputResolutionLabel}</div>
              <div className="font-bold mt-0.5">
                <bdi dir="ltr">{fmtDims(project.result.width, project.result.height)}</bdi>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3">
              <div className="text-slate-500 font-sans">{dict.detailMpLabel}</div>
              <div className="font-bold mt-0.5">
                <bdi dir="ltr">{fmtNum(project.result.stats.estimatedDetailMP, 1)} MP</bdi>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090d16] p-3 col-span-2 sm:col-span-1">
              <div className="text-slate-500 font-sans">{dict.measurementsSection}</div>
              <div className="font-bold mt-0.5">{project.measurements.length}</div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenExport}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] text-white px-5 py-2.5 text-sm font-semibold"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{dict.openExportDialogBtn}</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToAdvanced}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span>{dict.switchToAdvancedBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
