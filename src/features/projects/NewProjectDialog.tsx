import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, X } from 'lucide-react';
import { CATEGORIES, fmtBytes, fmtDims, fmtNum, getDict } from '../../i18n/translations';
import { getBlob } from '../../storage/opfs';
import { defaultFusionSettings, deleteProjectCascade, getProject, saveProject } from '../../storage/projectDb';
import type { AppSettings, ImageMeta, ProjectCategory, ProjectRecord } from '../../types/project';
import { ingestFrameFile, inspectImageFile } from '../../utils/frameImport';
import { CameraCaptureModal } from '../capture/CameraCaptureModal';

interface Props {
  open: boolean;
  lang: AppSettings['language'];
  appSettings: AppSettings;
  onClose: () => void;
  onCreated: (project: ProjectRecord) => void;
  onError: (msg: string) => void;
}

export const NewProjectDialog: React.FC<Props> = ({
  open,
  lang,
  appSettings,
  onClose,
  onCreated,
  onError,
}) => {
  const dict = getDict(lang);
  const defaultRefUnit = appSettings.defaultUnit === 'px' ? 'cm' : appSettings.defaultUnit;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProjectCategory>('carpet');
  const [file, setFile] = useState<File | null>(null);
  const [previewMeta, setPreviewMeta] = useState<ImageMeta | null>(null);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [refLen, setRefLen] = useState('');
  const [refUnit, setRefUnit] = useState<'mm' | 'cm' | 'm'>(defaultRefUnit);
  const [inspecting, setInspecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const inspectSeqRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);
  previewUrlRef.current = previewUrl;
  const openRef = useRef(open);
  openRef.current = open;

  const resetDialogState = useCallback(() => {
    inspectSeqRef.current += 1;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setName('');
    setDescription('');
    setCategory('carpet');
    setFile(null);
    setPreviewMeta(null);
    setPreviewWarnings([]);
    setPreviewUrl(null);
    setRefLen('');
    setRefUnit(appSettings.defaultUnit === 'px' ? 'cm' : appSettings.defaultUnit);
    setInspecting(false);
    setSubmitting(false);
    setValidationError(null);
    setCameraOpen(false);
  }, [appSettings.defaultUnit]);

  // Reset all fields and revoke any old Object URL cleanly whenever dialog closes/reopens (DC23-A01)
  useEffect(() => {
    if (!open) {
      resetDialogState();
    } else {
      setRefUnit(appSettings.defaultUnit === 'px' ? 'cm' : appSettings.defaultUnit);
    }
  }, [open, resetDialogState, appSettings.defaultUnit]);

  // Revoke current previewUrl cleanly on unmount
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const handleFileSelected = async (f: File | null) => {
    if (!f) return;
    const seq = ++inspectSeqRef.current;
    setValidationError(null);
    setInspecting(true);

    try {
      const inspected = await inspectImageFile(f, lang);
      // Ignore stale async inspection results if a newer selection happened or dialog closed
      if (!openRef.current || seq !== inspectSeqRef.current) return;

      if (inspected.errors.length > 0) {
        // Keep any existing valid preview intact instead of wiping user work on bad new file (DC23-A04)
        setValidationError(inspected.errors[0]);
        return;
      }

      const targetFile = inspected.normalizedFile ?? f;
      const nextUrl = URL.createObjectURL(targetFile);
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = nextUrl;

      setFile(targetFile);
      setPreviewMeta(inspected.meta);
      setPreviewWarnings(inspected.warnings);
      setPreviewUrl(nextUrl);
      setName((prev) => {
        if (prev.trim()) return prev;
        return targetFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      });
    } catch (err) {
      if (!openRef.current || seq !== inspectSeqRef.current) return;
      setValidationError(err instanceof Error ? err.message : dict.cameraCaptureFailed);
    } finally {
      if (seq === inspectSeqRef.current) {
        setInspecting(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inspecting || submitting) return;
    if (!name.trim()) {
      setValidationError(dict.projectNameRequired);
      return;
    }
    if (!file) {
      setValidationError(dict.overviewRequired);
      return;
    }
    setSubmitting(true);
    setValidationError(null);
    let createdProjId: string | null = null;
    try {
      const projId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      createdProjId = projId;
      const { frame } = await ingestFrameFile(projId, file, 'overview', undefined, lang);

      const parsedLen = Number(refLen);
      const calibration =
        Number.isFinite(parsedLen) && parsedLen > 0
          ? {
              x1: frame.meta.width * 0.25,
              y1: frame.meta.height * 0.5,
              x2: frame.meta.width * 0.75,
              y2: frame.meta.height * 0.5,
              length: parsedLen,
              unit: refUnit,
            }
          : undefined;

      const project: ProjectRecord = {
        id: projId,
        name: name.trim(),
        description: description.trim(),
        category,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'draft',
        frames: [frame],
        edits: {
          rot90: 0,
          flipH: false,
          flipV: false,
          angle: 0,
          color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
          overrides: [],
        },
        calibration,
        measurements: [],
        referencePoints: [],
        settings: defaultFusionSettings(appSettings),
        storageBytes: 0,
        workflow: {
          mode: 'guided',
          activeStage: 'capture',
          coverageAccepted: false,
        },
      };
      const saved = await saveProject(project);
      const [verifiedProject, verifiedBlob] = await Promise.all([
        getProject(saved.id),
        getBlob(frame.blobKey),
      ]);
      if (!verifiedProject || !verifiedBlob || verifiedBlob.size === 0) {
        throw new Error(
          lang === 'ar'
            ? 'تم حفظ المشروع مؤقتاً ولكن تعذر استرجاع الصورة الشاملة من التخزين.'
            : 'Project could not be verified in local storage after saving.'
        );
      }
      resetDialogState();
      onCreated(verifiedProject);
    } catch (err) {
      if (createdProjId) {
        await deleteProjectCascade(createdProjId).catch(() => undefined);
      }
      const msg = err instanceof Error ? err.message : 'Failed to create project.';
      setValidationError(msg);
      onError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    resetDialogState();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-project-title"
        className="w-full max-w-xl max-h-[92dvh] rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--card-foreground))] shadow-elevated overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[hsl(var(--border))] shrink-0">
          <h2 id="new-project-title" className="text-base sm:text-lg font-display font-bold tracking-tight gradient-text">
            {dict.newProject}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label={dict.cancel}
            className="icon-btn w-8 h-8"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="np-name" className="block text-xs font-semibold text-[hsl(var(--muted-foreground))] mb-1.5">
                  {dict.projectName}
                </label>
                <input
                  id="np-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: سجادة يدوية قرن 19' : 'e.g., Qashqai Tapestry Study'}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))] px-3.5 py-2 text-sm focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="np-cat" className="block text-xs font-semibold text-[hsl(var(--muted-foreground))] mb-1.5">
                  {dict.category}
                </label>
                <select
                  id="np-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProjectCategory)}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-3.5 py-2 text-sm focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)] transition-colors"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c[lang]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="np-desc" className="block text-xs font-semibold text-[hsl(var(--muted-foreground))] mb-1.5">
                  {dict.projectDesc}
                </label>
                <input
                  id="np-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-3.5 py-2 text-sm focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)] transition-colors"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
                {dict.overviewPhoto}
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="btn-secondary px-4 py-2 text-sm cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-[hsl(var(--primary))]" />
                  <span>{dict.chooseOverview}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleFileSelected(picked);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="btn-secondary px-4 py-2 text-sm"
                >
                  <Camera className="w-4 h-4 text-[hsl(var(--accent))]" />
                  <span>{dict.captureWithCamera}</span>
                </button>
              </div>

              {inspecting && (
                <div className="rounded-2xl border border-[hsla(var(--primary),0.35)] bg-[hsla(var(--primary),0.1)] px-3.5 py-2.5 text-xs text-[hsl(var(--primary))] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{dict.inspectingImage}</span>
                </div>
              )}

              {validationError && (
                <div role="alert" className="rounded-2xl border border-rose-400/50 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                  {validationError}
                </div>
              )}

              {previewMeta && previewUrl && (
                <div
                  data-testid="overview-preview-card"
                  className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.45)] p-3.5 flex items-center gap-3.5"
                >
                  <img
                    src={previewUrl}
                    alt={file?.name ?? 'Overview preview'}
                    className="w-16 h-16 rounded-xl object-cover border border-[hsl(var(--border))] shrink-0"
                  />
                  <div className="min-w-0 flex-1 text-xs space-y-1">
                    <div className="font-semibold truncate">{file?.name}</div>
                    <div dir="ltr" className="text-[hsl(var(--muted-foreground))] font-mono tabular-nums text-start">
                      {fmtDims(previewMeta.width, previewMeta.height)} · {fmtNum((previewMeta.width * previewMeta.height) / 1e6, 1)} MP · {fmtBytes(previewMeta.fileSize)} · {previewMeta.colorSpace}
                    </div>
                    {previewWarnings.map((w, idx) => (
                      <div key={idx} className="text-amber-600 dark:text-amber-400">
                        {w}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="np-ref" className="block text-xs font-semibold text-[hsl(var(--muted-foreground))] mb-1.5">
                  {dict.calibrationOptional}
                </label>
                <input
                  id="np-ref"
                  type="number"
                  step="any"
                  min="0"
                  value={refLen}
                  onChange={(e) => setRefLen(e.target.value)}
                  placeholder={dict.referenceLength}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-3.5 py-2 text-sm font-mono tabular-nums focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)] transition-colors"
                />
              </div>
              <div>
                <label htmlFor="np-unit" className="block text-xs font-semibold text-[hsl(var(--muted-foreground))] mb-1.5">
                  {dict.unitLabel}
                </label>
                <select
                  id="np-unit"
                  value={refUnit}
                  onChange={(e) => setRefUnit(e.target.value as 'mm' | 'cm' | 'm')}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-3.5 py-2 text-sm focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)] transition-colors"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="m">m</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-[hsl(var(--border))] shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleClose}
              className="btn-secondary px-4 py-2 text-sm"
            >
              {dict.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || inspecting}
              className="btn-primary px-5 py-2 text-sm"
            >
              {submitting ? dict.saving : dict.createAndOpen}
            </button>
          </div>
        </form>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          lang={lang}
          singleShot
          onClose={() => setCameraOpen(false)}
          onCaptured={(captured) => {
            setCameraOpen(false);
            if (captured[0]) void handleFileSelected(captured[0]);
          }}
        />
      )}
    </div>
  );
};
