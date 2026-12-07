import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Cpu,
  ImagePlus,
  Layers,
  PanelLeft,
  PanelRight,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { engineBridge } from '../engine/EngineBridge';
import { createEmptyEdits, commitFusionResultAtomic, computeInputHash, loadProjectHistory, pushProjectHistory, saveProject, saveProjectHistory } from '../storage/projectDb';
import { deleteBlob } from '../storage/opfs';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { fmtBytes, fmtDims, fmtNum, fmtPct, getDict, translateReason, translateStatus } from '../i18n/translations';
import type {
  AppSettings,
  CoverageGap,
  FrameRecord,
  Language,
  ManualPair,
  ProjectEdits,
  ProjectRecord,
  SourceOverride,
  SaveState,
  WorkerProgress,
} from '../types/project';
import { ingestFrameFile } from '../utils/frameImport';
import { generateSampleDataset } from '../utils/sampleGenerator';
import { CameraCaptureModal } from '../features/capture/CameraCaptureModal';
import { CoverageCanvas } from '../features/coverage/CoverageCanvas';
import { EditorPanel } from '../features/editor/EditorPanel';
import { ExportDialog } from '../features/export/ExportDialog';
import { ManualAlignView } from '../features/registration/ManualAlignView';
import { DeepZoomViewer } from '../features/viewer/DeepZoomViewer';
import {
  determineActiveWorkflowStage,
  evaluateWorkflow,
  patchProjectWorkflow,
  WORKFLOW_STAGES,
  WorkflowMode,
  WorkflowStageId,
} from '../utils/workflowEngine';
import { GuidedWorkflowBar } from '../components/GuidedWorkflowBar';
import { GuidedStageView, type FailedImportItem } from '../features/workflow/GuidedStageView';

export type WorkspaceMode = 'coverage' | 'manual' | 'viewer' | 'compare' | 'sourcemap' | 'edit';

interface Props {
  lang: Language;
  appSettings: AppSettings;
  project: ProjectRecord;
  exportSignal?: number;
  onProjectUpdated: (p: ProjectRecord) => void;
  onBack: () => void;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

const FrameThumbRow: React.FC<{
  frame: FrameRecord;
  selected: boolean;
  lang: Language;
  onSelect: () => void;
}> = ({ frame, selected, lang, onSelect }) => {
  const thumbUrl = useBlobUrl(frame.thumbKey ?? frame.blobKey);
  const status = frame.reg?.status ?? 'pending';
  const statusColor =
    frame.role === 'overview'
      ? 'text-sky-600 dark:text-sky-400'
      : status === 'verified'
        ? 'text-emerald-600 dark:text-emerald-400'
        : status === 'manual'
          ? 'text-sky-600 dark:text-sky-400'
          : status === 'uncertain'
            ? 'text-amber-600 dark:text-amber-400'
            : status === 'rejected'
              ? 'text-red-600 dark:text-red-400'
              : 'text-slate-500';

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-start flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors ${
        selected
          ? 'border-sky-500 bg-sky-500/10'
          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
      }`}
    >
      <div className="w-11 h-9 rounded bg-slate-200 dark:bg-slate-900 overflow-hidden shrink-0 border border-slate-300/60 dark:border-slate-700/60">
        {thumbUrl && (
          <img src={thumbUrl} alt={frame.name} className="w-full h-full object-cover" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
          {frame.name}
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
          {frame.role === 'overview' ? (
            <span className={statusColor}><bdi dir="ltr">{fmtDims(frame.meta.width, frame.meta.height)}</bdi></span>
          ) : (
            <>
              <span className={statusColor}>{translateStatus(status, lang)}</span>
              {frame.reg?.effGain !== undefined && (
                <span> · <bdi dir="ltr">{fmtNum(frame.reg.effGain, 1)}x</bdi></span>
              )}
              {!frame.included && <span> · {getDict(lang).excludedTag}</span>}
            </>
          )}
        </div>
      </div>
    </button>
  );
};

export const WorkspacePage: React.FC<Props> = ({
  lang,
  appSettings,
  project,
  exportSignal = 0,
  onProjectUpdated,
  onBack,
  onToast,
}) => {
  const dict = getDict(lang);
  const [mode, setMode] = useState<WorkspaceMode>(project.result ? 'viewer' : 'coverage');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>(project.workflow?.mode ?? 'guided');
  const [activeStage, setActiveStage] = useState<WorkflowStageId>(() => determineActiveWorkflowStage(project));
  const [failedImports, setFailedImports] = useState<FailedImportItem[]>([]);
  const [cameraTargetRole, setCameraTargetRole] = useState<'overview' | 'closeup'>('closeup');

  const lastProjectIdRef = useRef(project.id);
  useEffect(() => {
    if (lastProjectIdRef.current !== project.id) {
      lastProjectIdRef.current = project.id;
      setWorkflowMode(project.workflow?.mode ?? 'guided');
      setActiveStage(determineActiveWorkflowStage(project));
      setFailedImports([]);
      setMode(project.result ? 'viewer' : 'coverage');
    }
  }, [project]);

  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(
    project.frames.find((f) => f.role === 'closeup' && !f.removed)?.id ?? project.frames[0]?.id ?? null
  );
  const [frameFilter, setFrameFilter] = useState<'all' | 'verified' | 'issues'>('all');
  const [progress, setProgress] = useState<WorkerProgress | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [targetGap, setTargetGap] = useState<CoverageGap | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const lastExportSignal = useRef(exportSignal);

  useEffect(() => {
    if (exportSignal !== lastExportSignal.current) {
      lastExportSignal.current = exportSignal;
      setExportOpen(true);
    }
  }, [exportSignal]);

  // Mobile responsive drawers
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        setLeftDrawerOpen(false);
        setRightDrawerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cameraOpen && !exportOpen) {
        setLeftDrawerOpen(false);
        setRightDrawerOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cameraOpen, exportOpen]);

  // Edit undo/redo history flags
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  // --- Real save-state tracking (DC21-A09) ---
  // All project writes go through one serialized chain so a slow write can
  // never be overwritten by a newer-but-older write, and the footer indicator
  // reflects the actual result of the last write to storage.
  const [saveState, setSaveState] = useState<SaveState>({ status: 'saved' });
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef(true);
  const projectRef = useRef(project);
  projectRef.current = project;
  const onProjectUpdatedRef = useRef(onProjectUpdated);
  onProjectUpdatedRef.current = onProjectUpdated;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Never silently drop the last edit: flush a pending debounced save.
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void persistRef.current(projectRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveState.status === 'unsaved' || saveState.status === 'saving') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState.status]);

  const persistRef = useRef<(next: ProjectRecord) => Promise<ProjectRecord | null>>(async () => null);

  const persist = useCallback(async (next: ProjectRecord): Promise<ProjectRecord | null> => {
    setSaveState((s) => ({ ...s, status: 'saving' }));
    const run = async (): Promise<ProjectRecord | null> => {
      try {
        const saved = await saveProject(next);
        if (mountedRef.current) setSaveState({ status: 'saved', lastSavedAt: saved.updatedAt });
        onProjectUpdatedRef.current(saved);
        return saved;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save project';
        // Keep the last good in-memory state; do not pretend it was saved.
        if (mountedRef.current) setSaveState({ status: 'error', error: msg });
        onToastRef.current('error', msg);
        return null;
      }
    };
    const p = saveChainRef.current.then(run, run);
    saveChainRef.current = p.catch(() => undefined);
    return p;
  }, []);
  persistRef.current = persist;

  const handleManualSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    void persist(projectRef.current);
  }, [persist]);

  useEffect(() => {
    void loadProjectHistory(project.id).then((h) => {
      setCanUndo(h.past.length > 0);
      setCanRedo(h.future.length > 0);
    });
  }, [project.id]);

  const ovFrame = useMemo(() => project.frames.find((f) => f.role === 'overview'), [project.frames]);
  const closeups = useMemo(
    () => project.frames.filter((f) => f.role === 'closeup' && !f.removed),
    [project.frames]
  );
  const filteredCloseups = useMemo(() => {
    return closeups.filter((f) => {
      const st = f.reg?.status ?? 'pending';
      if (frameFilter === 'verified') return st === 'verified' || st === 'manual';
      if (frameFilter === 'issues') return st === 'uncertain' || st === 'rejected' || st === 'pending';
      return true;
    });
  }, [closeups, frameFilter]);

  const selectedFrame = useMemo(
    () => project.frames.find((f) => f.id === selectedFrameId && !f.removed) ?? closeups[0] ?? ovFrame,
    [project.frames, selectedFrameId, closeups, ovFrame]
  );

  const verifiedCount = closeups.filter(
    (f) => f.included && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
  ).length;

  const handleToggleWorkflowMode = (nextMode: WorkflowMode) => {
    setWorkflowMode(nextMode);
    setLeftDrawerOpen(false);
    setRightDrawerOpen(false);
    void persist(patchProjectWorkflow(projectRef.current, { mode: nextMode, activeStage }));
  };

  const handleSelectStage = (stageId: WorkflowStageId) => {
    const ev = evaluateWorkflow(projectRef.current, lang);
    const target = ev.stages.find((s) => s.id === stageId);
    if (target && !target.canEnter) {
      if (target.blockedReason) onToast('warning', target.blockedReason);
      return;
    }
    setActiveStage(stageId);
    if (stageId === 'overview' || stageId === 'capture' || stageId === 'register' || stageId === 'coverage') {
      setMode('coverage');
    } else {
      setMode('viewer');
    }
    const patch =
      stageId === 'edit' || stageId === 'export'
        ? { mode: workflowMode, activeStage: stageId, reviewVisited: true }
        : { mode: workflowMode, activeStage: stageId };
    void persist(patchProjectWorkflow(projectRef.current, patch));
  };

  const handleNextStage = () => {
    const ev = evaluateWorkflow(projectRef.current, lang);
    const currIdx = WORKFLOW_STAGES.findIndex((s) => s.id === activeStage);
    const currEval = ev.stages[currIdx];
    if (currEval && !currEval.canProceedNext) {
      if (currEval.blockedReason) onToast('warning', currEval.blockedReason);
      return;
    }
    if (currIdx >= 0 && currIdx < WORKFLOW_STAGES.length - 1) {
      handleSelectStage(WORKFLOW_STAGES[currIdx + 1].id);
    }
  };

  const handlePrevStage = () => {
    const currIdx = WORKFLOW_STAGES.findIndex((s) => s.id === activeStage);
    if (currIdx > 0) {
      handleSelectStage(WORKFLOW_STAGES[currIdx - 1].id);
    }
  };

  const handleAddFiles = async (files: FileList | File[], hintGap?: CoverageGap | null) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const hint = hintGap ? { x: hintGap.x, y: hintGap.y, w: hintGap.w, h: hintGap.h } : undefined;
    const added: FrameRecord[] = [];
    const failures: FailedImportItem[] = [];
    for (const file of arr) {
      try {
        const { frame, warnings } = await ingestFrameFile(projectRef.current.id, file, 'closeup', hint, lang);
        added.push(frame);
        warnings.forEach((w) => onToast('warning', w));
      } catch (err) {
        const msg = err instanceof Error ? err.message : `${lang === 'ar' ? 'تعذر إضافة' : 'Failed to add'} ${file.name}`;
        failures.push({
          id: `fail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          file,
          role: 'closeup',
          error: msg,
        });
        onToast('error', msg);
      }
    }
    if (failures.length > 0) {
      setFailedImports((prev) => [...prev, ...failures]);
    }
    if (added.length > 0) {
      const current = projectRef.current;
      const saved = await persist({ ...current, frames: [...current.frames, ...added] });
      if (saved) {
        setSelectedFrameId(added[added.length - 1].id);
        onToast(
          'success',
          lang === 'ar' ? `${added.length} ${dict.addedCloseupsMsg}` : `Added ${added.length} close-up photo(s).`
        );
      } else {
        for (const f of added) {
          await deleteBlob(f.blobKey).catch(() => undefined);
          if (f.thumbKey) await deleteBlob(f.thumbKey).catch(() => undefined);
        }
      }
    }
  };

  const handleReplaceFrameFile = async (frameId: string, file: File) => {
    const current = projectRef.current;
    const existing = current.frames.find((f) => f.id === frameId && !f.removed);
    if (!existing) return;
    try {
      const { frame: replacement, warnings } = await ingestFrameFile(
        current.id,
        file,
        existing.role,
        existing.hint,
        lang
      );
      warnings.forEach((w) => onToast('warning', w));
      const updatedFrames = projectRef.current.frames.map((f) => (f.id === frameId ? replacement : f));
      const saved = await persist({ ...projectRef.current, frames: updatedFrames });
      if (!saved) {
        await deleteBlob(replacement.blobKey).catch(() => undefined);
        if (replacement.thumbKey) await deleteBlob(replacement.thumbKey).catch(() => undefined);
        throw new Error(lang === 'ar' ? 'فشل تحديث سجل المشروع في التخزين.' : 'Failed to update project record in storage.');
      }
      await deleteBlob(existing.blobKey).catch(() => undefined);
      if (existing.thumbKey) await deleteBlob(existing.thumbKey).catch(() => undefined);
      setSelectedFrameId(replacement.id);
      onToast(
        'success',
        lang === 'ar' ? `تم استبدال "${replacement.name}" بنجاح.` : `Replaced with "${replacement.name}".`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : lang === 'ar' ? 'تعذر استبدال الصورة.' : 'Failed to replace photo.';
      setFailedImports((prev) => [
        ...prev,
        {
          id: `fail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          file,
          role: existing.role,
          replaceFrameId: frameId,
          error: msg,
        },
      ]);
      onToast('error', msg);
    }
  };

  const handleRetryFailedImport = async (item: FailedImportItem) => {
    setFailedImports((prev) => prev.filter((x) => x.id !== item.id));
    if (item.replaceFrameId) {
      await handleReplaceFrameFile(item.replaceFrameId, item.file);
    } else {
      await handleAddFiles([item.file]);
    }
  };

  const handleLoadSampleSet = async () => {
    setLeftDrawerOpen(false);
    try {
      const { closeups: sampleFiles } = await generateSampleDataset(true);
      await handleAddFiles(sampleFiles);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إنشاء عينات التجربة.' : 'Failed to generate samples.'
      );
    }
  };

  const handleRegister = async () => {
    setLeftDrawerOpen(false);
    const current = projectRef.current;
    const currentOv = current.frames.find((f) => f.role === 'overview' && !f.removed);
    const currentCloseups = current.frames.filter((f) => f.role === 'closeup' && !f.removed);
    if (!currentOv || currentCloseups.length === 0) {
      onToast('warning', lang === 'ar' ? 'أضف لقطات قريبة أولاً.' : 'Add at least one close-up frame first.');
      return;
    }
    try {
      setProgress({
        stage: lang === 'ar' ? 'تهيئة الصور للتحليل' : 'Preparing images',
        stageIndex: 1,
        totalStages: 9,
        fraction: 0.02,
      });
      const res = await engineBridge.registerProject(
        current,
        (p) => setProgress(p),
        (id) => setActiveJobId(id)
      );
      const latest = projectRef.current;
      const updatedFrames = latest.frames.map((f) => ({
        ...f,
        quality: res.qualities[f.id] ?? f.quality,
        reg: f.role === 'closeup' ? res.registrations[f.id] ?? f.reg : f.reg,
      }));
      const nextProj = patchProjectWorkflow(
        {
          ...latest,
          status: 'registered',
          frames: updatedFrames,
          coverage: res.coverage,
          planaritySuspect: res.planaritySuspect,
        },
        {
          coverageAccepted: res.coverage.gaps.length === 0,
          coverageReportStamp: res.coverage.gaps.length === 0 ? res.coverage.updatedAt : undefined,
        }
      );
      await persist(nextProj);
      onToast('success', lang === 'ar' ? 'اكتمل التحليل والمحاذاة.' : 'Analysis and registration complete.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : lang === 'ar' ? 'فشلت المحاذاة.' : 'Registration failed';
      if (msg === 'JOB_CANCELLED') {
        onToast('info', dict.jobCancelledMsg);
      } else {
        onToast('error', msg);
      }
    } finally {
      setProgress(null);
      setActiveJobId(null);
    }
  };

  const handleFuse = async (projOverride?: ProjectRecord) => {
    setLeftDrawerOpen(false);
    const baseProj = projOverride ?? projectRef.current;
    const readyCount = baseProj.frames.filter(
      (f) => f.role === 'closeup' && !f.removed && f.included && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
    ).length;
    if (readyCount === 0) {
      onToast('warning', lang === 'ar' ? 'يجب توثيق لقطة واحدة على الأقل قبل الدمج.' : 'Register or manually align at least 1 frame before fusing.');
      return;
    }
    const targetProj =
      workflowMode === 'guided'
        ? patchProjectWorkflow(baseProj, { activeStage: 'edit', reviewVisited: true })
        : baseProj;
    try {
      const inputHash = computeInputHash(targetProj.frames, targetProj.edits.overrides, targetProj.settings);
      setProgress({
        stage: lang === 'ar' ? 'بدء الدمج البصري' : 'Starting fusion',
        stageIndex: 6,
        totalStages: 9,
        fraction: 0.02,
      });
      const bundle = await engineBridge.fuseProject(
        targetProj,
        inputHash,
        (p) => setProgress(p),
        (id) => setActiveJobId(id)
      );
      const committed = await commitFusionResultAtomic(targetProj, bundle.manifest, bundle.tiles);
      onProjectUpdated(committed);
      setMode('viewer');
      if (workflowMode === 'guided') {
        setActiveStage('edit');
      }
      onToast('success', `${bundle.manifest.width}×${bundle.manifest.height} ${dict.pyramidBuiltSuffix}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : lang === 'ar' ? 'فشل الدمج.' : 'Fusion failed';
      if (msg === 'JOB_CANCELLED') {
        onToast('info', dict.fusionCancelledMsg);
      } else {
        onToast('error', msg);
      }
    } finally {
      setProgress(null);
      setActiveJobId(null);
    }
  };

  const handleAcceptCoverage = async () => {
    const current = projectRef.current;
    if (!current.coverage) return;
    const next = patchProjectWorkflow(current, {
      mode: workflowMode,
      coverageAccepted: true,
      coverageAcceptedAt: new Date().toISOString(),
      coverageReportStamp: current.coverage.updatedAt,
      activeStage: 'fuse',
    });
    const saved = await persist(next);
    if (saved) {
      setActiveStage('fuse');
    }
  };

  const handleManualApply = async (frameId: string, pairs: ManualPair[], refine: boolean) => {
    try {
      setProgress({
        stage: lang === 'ar' ? 'تطبيق المحاذاة اليدوية' : 'Applying manual alignment',
        stageIndex: 4,
        totalStages: 9,
        fraction: 0.5,
      });
      const current = projectRef.current;
      const { reg, coverage } = await engineBridge.applyManualAlignment(current, frameId, pairs, refine, (p) =>
        setProgress(p)
      );
      const nextFrames = projectRef.current.frames.map((f) =>
        f.id === frameId ? { ...f, manualPoints: pairs, reg } : f
      );
      await persist(
        patchProjectWorkflow(
          { ...projectRef.current, status: 'registered', frames: nextFrames, coverage },
          {
            coverageAccepted: coverage.gaps.length === 0,
            coverageReportStamp: coverage.gaps.length === 0 ? coverage.updatedAt : undefined,
          }
        )
      );
      setMode('coverage');
      onToast('success', dict.manualAppliedMsg);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : lang === 'ar' ? 'فشلت المحاذاة اليدوية.' : 'Manual alignment failed');
    } finally {
      setProgress(null);
    }
  };

  const handleEditsUpdate = (nextEdits: ProjectEdits, recordHistory = true) => {
    if (recordHistory) {
      void pushProjectHistory(project.id, project.edits).then((h) => {
        setCanUndo(h.past.length > 0);
        setCanRedo(false);
      });
    }
    const updated: ProjectRecord = { ...project, edits: nextEdits };
    onProjectUpdated(updated);
    // Mark unsaved immediately; the footer only shows "Saved" after the write
    // actually completes. With autosave off, a manual Save button appears.
    setSaveState({ status: 'unsaved' });
    if (appSettings.autosave) {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void persist(updated);
      }, 450);
    }
  };

  const handleUndo = async () => {
    const h = await loadProjectHistory(project.id);
    if (h.past.length === 0) return;
    const prev = h.past[h.past.length - 1];
    const nextStack = {
      projectId: project.id,
      past: h.past.slice(0, -1),
      future: [structuredClone(project.edits), ...h.future],
    };
    await saveProjectHistory(nextStack);
    setCanUndo(nextStack.past.length > 0);
    setCanRedo(nextStack.future.length > 0);
    await persist({ ...project, edits: prev });
  };

  const handleRedo = async () => {
    const h = await loadProjectHistory(project.id);
    if (h.future.length === 0) return;
    const nextEdit = h.future[0];
    const nextStack = {
      projectId: project.id,
      past: [...h.past, structuredClone(project.edits)],
      future: h.future.slice(1),
    };
    await saveProjectHistory(nextStack);
    setCanUndo(nextStack.past.length > 0);
    setCanRedo(nextStack.future.length > 0);
    await persist({ ...project, edits: nextEdit });
  };

  const updateFrameById = async (frameId: string, patch: Partial<FrameRecord>) => {
    const current = projectRef.current;
    const nextFrames = current.frames.map((f) => (f.id === frameId ? { ...f, ...patch } : f));
    await persist({ ...current, frames: nextFrames });
  };

  const forceAcceptFrameById = async (frameId: string) => {
    const current = projectRef.current;
    const target = current.frames.find((f) => f.id === frameId);
    if (!target) return;
    const forced: FrameRecord = {
      ...target,
      forceAccept: true,
      reg: target.reg ? { ...target.reg, status: 'verified' as const } : undefined,
    };
    const nextFrames = current.frames.map((f) => (f.id === frameId ? forced : f));
    await persist({ ...current, frames: nextFrames });
  };

  const removeFrameById = async (frameId: string) => {
    const current = projectRef.current;
    const target = current.frames.find((f) => f.id === frameId);
    if (!target || target.role === 'overview') return;
    const nextFrames = current.frames.filter((f) => f.id !== frameId);
    const saved = await persist({ ...current, frames: nextFrames });
    if (saved) {
      await deleteBlob(target.blobKey).catch(() => undefined);
      if (target.thumbKey) await deleteBlob(target.thumbKey).catch(() => undefined);
      if (selectedFrameId === frameId) {
        setSelectedFrameId(nextFrames.find((f) => f.role === 'closeup')?.id ?? ovFrame?.id ?? null);
      }
    }
  };

  const updateSelectedFrame = async (patch: Partial<FrameRecord>) => {
    if (!selectedFrame) return;
    await updateFrameById(selectedFrame.id, patch);
  };

  const removeSelectedFrame = async () => {
    if (!selectedFrame || selectedFrame.role === 'overview') return;
    await removeFrameById(selectedFrame.id);
  };

  const framesSidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setLeftDrawerOpen(false);
              onBack();
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
            <span>{dict.backToProjects}</span>
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold truncate max-w-[130px]">{project.name}</span>
            {leftDrawerOpen && (
              <button
                type="button"
                onClick={() => setLeftDrawerOpen(false)}
                aria-label={dict.closePanel}
                className="p-1 rounded lg:hidden text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="inline-flex items-center justify-center gap-1 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-2 py-1.5 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
            <ImagePlus className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span>{dict.addCloseups}</span>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif"
              className="sr-only"
              onChange={(e) => {
                if (e.target.files) void handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setTargetGap(null);
              setLeftDrawerOpen(false);
              setCameraOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.captureGuided}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleLoadSampleSet()}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <Sparkles className="w-3.5 h-3.5 text-sky-500" />
          <span>{dict.loadSampleSet}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {ovFrame && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500">{dict.overviewSection}</div>
            <FrameThumbRow
              frame={ovFrame}
              selected={selectedFrame?.id === ovFrame.id}
              lang={lang}
              onSelect={() => {
                setSelectedFrameId(ovFrame.id);
                setLeftDrawerOpen(false);
              }}
            />
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">
              {dict.closeupsSection} ({closeups.length})
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-[11px]">
            {(['all', 'verified', 'issues'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFrameFilter(f)}
                className={`py-1 rounded-md font-medium transition-colors ${
                  frameFilter === f
                    ? 'bg-white dark:bg-[#0f1623] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                {f === 'all' ? dict.filterAll : f === 'verified' ? dict.filterVerified : dict.filterIssues}
              </button>
            ))}
          </div>

          {filteredCloseups.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{dict.noCloseupsYet}</p>
          ) : (
            <div className="space-y-1.5">
              {filteredCloseups.map((cf) => (
                <FrameThumbRow
                  key={cf.id}
                  frame={cf}
                  selected={selectedFrame?.id === cf.id}
                  lang={lang}
                  onSelect={() => {
                    setSelectedFrameId(cf.id);
                    setLeftDrawerOpen(false);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <button
          type="button"
          disabled={!!progress || closeups.length === 0}
          onClick={() => void handleRegister()}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-white py-2 text-xs font-semibold transition-colors"
        >
          {dict.registerAction}
        </button>
        <button
          type="button"
          disabled={!!progress || verifiedCount === 0}
          onClick={() => void handleFuse()}
          className="w-full rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] disabled:opacity-40 text-white py-2 text-xs font-semibold transition-colors"
        >
          {project.result?.stale ? dict.recomputeAction : dict.fuseAction}
        </button>
      </div>
    </div>
  );

  const inspectorContent = (
    <div className="flex flex-col h-full overflow-y-auto p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">{dict.inspectorTitle}</h2>
        {rightDrawerOpen && (
          <button
            type="button"
            onClick={() => setRightDrawerOpen(false)}
            aria-label={dict.closePanel}
            className="p-1 rounded lg:hidden text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {!selectedFrame ? (
        <p className="text-xs text-slate-500">{dict.selectFramePrompt}</p>
      ) : (
        <div className="space-y-4 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 break-words">
              {selectedFrame.name}
            </div>
            <div className="font-mono tabular-nums text-slate-500">
              <bdi dir="ltr">{fmtDims(selectedFrame.meta.width, selectedFrame.meta.height)}</bdi> ·{' '}
              <bdi dir="ltr">{fmtBytes(selectedFrame.meta.fileSize)}</bdi>
            </div>
            {selectedFrame.meta.exif.model && (
              <div className="text-slate-500 truncate">
                {selectedFrame.meta.exif.make} {selectedFrame.meta.exif.model}
                {selectedFrame.meta.exif.focalLength ? ` · ${selectedFrame.meta.exif.focalLength}mm` : ''}
                {selectedFrame.meta.exif.iso ? ` · ISO ${selectedFrame.meta.exif.iso}` : ''}
              </div>
            )}
          </div>

          {/* Quality Telemetry */}
          {selectedFrame.quality && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <div className="flex justify-between font-mono tabular-nums">
                <span className="text-slate-500">{dict.focusSharpness}</span>
                <bdi dir="ltr">
                  {selectedFrame.quality.sharpSigma > 0
                    ? `${fmtNum(selectedFrame.quality.sharpSigma, 2)} px`
                    : lang === 'ar'
                      ? 'غير متاح'
                      : 'N/A'}
                </bdi>
              </div>
              <div className="flex justify-between font-mono tabular-nums">
                <span className="text-slate-500">{dict.exposureLuma}</span>
                <span>
                  <bdi dir="ltr">{fmtPct(selectedFrame.quality.meanLuma, 0)}</bdi> ·{' '}
                  {lang === 'ar' ? 'وهج' : 'Glare'} <bdi dir="ltr">{fmtPct(selectedFrame.quality.glareFrac, 1)}</bdi>
                </span>
              </div>
            </div>
          )}

          {/* Close-up Registration Details */}
          {selectedFrame.role === 'closeup' && selectedFrame.reg && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">{lang === 'ar' ? 'الحالة' : 'Status'}</span>
                <span className="font-semibold">{translateStatus(selectedFrame.reg.status, lang)}</span>
              </div>

              {selectedFrame.reg.effGain !== undefined && (
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-slate-500">{dict.detailGainLabel}</span>
                  <bdi dir="ltr">{fmtNum(selectedFrame.reg.effGain, 2)}x</bdi>
                </div>
              )}
              {selectedFrame.reg.rmsPx !== undefined && selectedFrame.reg.rmsPx > 0 && (
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-slate-500">{dict.reprojError}</span>
                  <span>{fmtNum(selectedFrame.reg.rmsPx, 2)} px</span>
                </div>
              )}
              {selectedFrame.reg.zncc !== undefined && selectedFrame.reg.zncc >= -1 && (
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-slate-500">{dict.denseSimilarity}</span>
                  <span>{fmtNum(selectedFrame.reg.zncc, 2)}</span>
                </div>
              )}
              {selectedFrame.reg.nInliers !== undefined && (
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-slate-500">{dict.inlierMatches}</span>
                  <span>{fmtNum(selectedFrame.reg.nInliers)} / {fmtNum(selectedFrame.reg.nMatches ?? 0)}</span>
                </div>
              )}

              {selectedFrame.reg.reasons.length > 0 && (
                <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <div className="font-medium text-slate-600 dark:text-slate-300">{dict.reasonsLabel}</div>
                  {selectedFrame.reg.reasons.map((r) => (
                    <p key={r} className="text-amber-700 dark:text-amber-300 leading-snug">
                      {translateReason(r, lang)}
                    </p>
                  ))}
                </div>
              )}

              {selectedFrame.reg.warnings.length > 0 && (
                <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <div className="font-medium text-slate-600 dark:text-slate-300">{dict.warningsLabel}</div>
                  {selectedFrame.reg.warnings.map((w) => (
                    <p key={w} className="text-slate-500 dark:text-slate-400 leading-snug">
                      {translateReason(w, lang)}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedFrame.role === 'closeup' && (
            <div className="space-y-2">
              <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 cursor-pointer">
                <span>{selectedFrame.included ? dict.includeFrame : dict.excludeFrame}</span>
                <input
                  type="checkbox"
                  checked={selectedFrame.included}
                  onChange={(e) => void updateSelectedFrame({ included: e.target.checked })}
                  className="accent-sky-600"
                />
              </label>

              {(selectedFrame.reg?.status === 'uncertain' || selectedFrame.reg?.status === 'rejected') && (
                <button
                  type="button"
                  onClick={async () => {
                    const forced = {
                      ...selectedFrame,
                      forceAccept: true,
                      reg: selectedFrame.reg
                        ? { ...selectedFrame.reg, status: 'verified' as const }
                        : undefined,
                    };
                    const nextFrames = project.frames.map((f) => (f.id === selectedFrame.id ? forced : f));
                    await persist({ ...project, frames: nextFrames });
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 py-1.5 font-medium"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{dict.forceAccept}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMode('manual');
                  setRightDrawerOpen(false);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 py-1.5 font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {dict.openManualAlign}
              </button>

              <button
                type="button"
                onClick={() => void removeSelectedFrame()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 py-1.5 font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{dict.removeFrame}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          void handleAddFiles(e.dataTransfer.files);
        }
      }}
      className="flex-1 flex flex-col min-h-0 relative"
    >
      <GuidedWorkflowBar
        lang={lang}
        project={project}
        activeStage={activeStage}
        workflowMode={workflowMode}
        onSelectStage={handleSelectStage}
        onToggleMode={handleToggleWorkflowMode}
        onNextStage={handleNextStage}
        onPrevStage={handlePrevStage}
      />

      {/* Advanced Studio Mode & Drawer Bar (Advanced Studio only — keeps Guided Mode focused & mobile-clean) */}
      {workflowMode === 'advanced' && (
        <div className="px-2.5 lg:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 lg:hidden shrink-0">
            <button
              type="button"
              onClick={() => {
                setRightDrawerOpen(false);
                setLeftDrawerOpen((v) => !v);
              }}
              aria-label={dict.openFramesDrawer}
              aria-expanded={leftDrawerOpen}
              className={`p-1.5 rounded-md border ${
                leftDrawerOpen
                  ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </div>

          <nav
            aria-label="Workspace modes"
            className="flex-1 min-w-0 flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto"
          >
            {(
              [
                { id: 'coverage', label: dict.modeCoverage },
                { id: 'manual', label: dict.modeManual },
                { id: 'viewer', label: dict.modeViewer },
                { id: 'compare', label: dict.modeCompare },
                { id: 'sourcemap', label: dict.modeSourceMap },
                { id: 'edit', label: dict.modeEdit },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  setLeftDrawerOpen(false);
                  setRightDrawerOpen(false);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === m.id
                    ? 'bg-white dark:bg-[#0f1623] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0 lg:hidden">
            <button
              type="button"
              onClick={() => {
                setLeftDrawerOpen(false);
                setRightDrawerOpen((v) => !v);
              }}
              aria-label={dict.openInspectorDrawer}
              aria-expanded={rightDrawerOpen}
              className={`p-1.5 rounded-md border ${
                rightDrawerOpen
                  ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <PanelRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Warning Banners */}
      {(project.planaritySuspect || project.result?.stale) && (
        <div className="px-4 py-2 border-b border-amber-300/60 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {project.result?.stale ? dict.staleBanner : dict.planarityBanner}
            </span>
          </div>
          {project.result?.stale && (
            <button
              type="button"
              disabled={!!progress}
              onClick={() => void handleFuse()}
              className="rounded-md bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
            >
              {dict.recomputeAction}
            </button>
          )}
        </div>
      )}

      {/* Main Content: Guided Mode OR 3-Pane Advanced Studio */}
      {workflowMode === 'guided' ? (
        <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <GuidedStageView
            lang={lang}
            project={project}
            activeStage={activeStage}
            progress={progress}
            failedImports={failedImports}
            canUndo={canUndo}
            canRedo={canRedo}
            onSelectStage={handleSelectStage}
            onSwitchToAdvanced={() => handleToggleWorkflowMode('advanced')}
            onBackToProjects={onBack}
            onOpenCameraForOverview={() => {
              setCameraTargetRole('overview');
              setTargetGap(null);
              setCameraOpen(true);
            }}
            onReplaceOverviewFile={async (file) => {
              if (ovFrame) {
                await handleReplaceFrameFile(ovFrame.id, file);
              }
            }}
            onAddCloseupFiles={handleAddFiles}
            onOpenCameraForCloseups={(gap) => {
              setCameraTargetRole('closeup');
              setTargetGap(gap ?? null);
              setCameraOpen(true);
            }}
            onReplaceCloseupFile={handleReplaceFrameFile}
            onRetryFailedImport={handleRetryFailedImport}
            onDismissFailedImport={(id) => setFailedImports((prev) => prev.filter((x) => x.id !== id))}
            onLoadSampleSet={handleLoadSampleSet}
            onUpdateFrame={updateFrameById}
            onForceAcceptFrame={forceAcceptFrameById}
            onRemoveFrame={removeFrameById}
            onRegister={handleRegister}
            onManualApply={handleManualApply}
            onAcceptCoverage={handleAcceptCoverage}
            onFuse={handleFuse}
            onUpdateEdits={handleEditsUpdate}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onUpdateCalibration={async (cal) => {
              await persist({ ...projectRef.current, calibration: cal });
            }}
            onUpdateMeasurements={async (list) => {
              await persist({ ...projectRef.current, measurements: list });
            }}
            onAddOverride={async (ov: SourceOverride) => {
              const cur = projectRef.current;
              const nextEdits = { ...cur.edits, overrides: [...cur.edits.overrides, ov] };
              const saved = await persist({ ...cur, edits: nextEdits });
              if (saved) await handleFuse(saved);
            }}
            onClearOverrides={async () => {
              const cur = projectRef.current;
              const nextEdits = { ...cur.edits, overrides: [] };
              const saved = await persist({ ...cur, edits: nextEdits });
              if (saved) await handleFuse(saved);
            }}
            onOpenExport={() => setExportOpen(true)}
          />
        </main>
      ) : (
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {/* Left Sidebar (Desktop) */}
          <aside className="hidden lg:flex w-72 border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex-col shrink-0">
            {framesSidebarContent}
          </aside>

          {/* Left Drawer (Mobile) */}
          {leftDrawerOpen && (
            <div className="fixed inset-0 z-40 lg:hidden flex">
              <div className="w-72 max-w-[85vw] bg-white dark:bg-[#0f1623] border-e border-slate-200 dark:border-slate-800 h-full shadow-2xl">
                {framesSidebarContent}
              </div>
              <button
                type="button"
                aria-label={dict.closePanel}
                onClick={() => setLeftDrawerOpen(false)}
                className="flex-1 bg-black/40"
              />
            </div>
          )}

          {/* Center Canvas Stage */}
          <section className="flex-1 flex flex-col min-w-0 min-h-0">
            {mode === 'coverage' && (
              <CoverageCanvas
                lang={lang}
                overviewFrame={ovFrame}
                frames={project.frames}
                coverage={project.coverage}
                selectedFrameId={selectedFrame?.id ?? null}
                onSelectFrame={(id) => setSelectedFrameId(id)}
                onOpenManual={(id) => {
                  setSelectedFrameId(id);
                  setMode('manual');
                }}
                onCaptureGap={(gap) => {
                  setCameraTargetRole('closeup');
                  setTargetGap(gap);
                  setCameraOpen(true);
                }}
              />
            )}

            {mode === 'manual' && (
              <ManualAlignView
                lang={lang}
                overviewFrame={ovFrame}
                closeupFrame={selectedFrame?.role === 'closeup' ? selectedFrame : closeups[0]}
                busy={!!progress}
                onApply={handleManualApply}
              />
            )}

            {(mode === 'viewer' || mode === 'compare' || mode === 'sourcemap') && (
              <DeepZoomViewer
                lang={lang}
                project={project}
                mode={mode}
                onGoCoverage={() => setMode('coverage')}
                onAddOverride={async (ov: SourceOverride) => {
                  const nextEdits = { ...project.edits, overrides: [...project.edits.overrides, ov] };
                  const saved = await persist({ ...project, edits: nextEdits });
                  if (saved) await handleFuse(saved);
                }}
                onClearOverrides={async () => {
                  const nextEdits = { ...project.edits, overrides: [] };
                  const saved = await persist({ ...project, edits: nextEdits });
                  if (saved) await handleFuse(saved);
                }}
                onOpenFrameInspector={(fid) => setSelectedFrameId(fid)}
              />
            )}

            {mode === 'edit' && (
              <EditorPanel
                lang={lang}
                project={project}
                canUndo={canUndo}
                canRedo={canRedo}
                onUpdateEdits={handleEditsUpdate}
                onUndo={() => void handleUndo()}
                onRedo={() => void handleRedo()}
                onResetEdits={() => handleEditsUpdate(createEmptyEdits(), true)}
                onUpdateCalibration={(cal) => void persist({ ...project, calibration: cal })}
                onUpdateMeasurements={(list) => void persist({ ...project, measurements: list })}
              />
            )}
          </section>

          {/* Right Inspector Sidebar (Desktop) */}
          <aside className="hidden lg:flex w-72 border-s border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex-col shrink-0">
            {inspectorContent}
          </aside>

          {/* Right Drawer (Mobile) */}
          {rightDrawerOpen && (
            <div className="fixed inset-0 z-40 lg:hidden flex justify-end">
              <button
                type="button"
                aria-label={dict.closePanel}
                onClick={() => setRightDrawerOpen(false)}
                className="flex-1 bg-black/40"
              />
              <div className="w-72 max-w-[85vw] bg-white dark:bg-[#0f1623] border-s border-slate-200 dark:border-slate-800 h-full shadow-2xl">
                {inspectorContent}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Status & Real Worker Progress Bar */}
      <footer className="h-9 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] px-4 flex items-center justify-between gap-4 text-xs shrink-0">
        {progress ? (
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <Cpu className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="font-medium truncate">
              {progress.stage} ({progress.stageIndex}/{progress.totalStages})
              {progress.detail ? ` · ${progress.detail}` : ''}
            </span>
            <div className="flex-1 max-w-xs h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-transform duration-150"
                style={{ width: `${Math.round(progress.fraction * 100)}%` }}
              />
            </div>
            <span className="font-mono tabular-nums">{Math.round(progress.fraction * 100)}%</span>
            {activeJobId && (
              <button
                type="button"
                onClick={() => engineBridge.cancelJob(activeJobId)}
                className="rounded border border-red-400/50 px-2 py-0.5 text-[11px] text-red-600 dark:text-red-300"
              >
                {dict.cancelJob}
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between w-full gap-4 text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
            <span className="truncate">
              <bdi dir="ltr">{verifiedCount}/{closeups.length}</bdi> {dict.status_verified}
              {project.coverage ? (
                <>
                  {' · '}
                  <bdi dir="ltr">{fmtPct(project.coverage.coveredFrac, 1)}</bdi> {dict.coveredWord}
                </>
              ) : null}
              {project.result ? (
                <>
                  {' · '}
                  <bdi dir="ltr">{fmtDims(project.result.width, project.result.height)}</bdi> (
                  <bdi dir="ltr">{fmtNum(project.result.stats.estimatedDetailMP, 1)}</bdi> {dict.detailMpWord})
                </>
              ) : null}
            </span>
            <span
              className={`inline-flex items-center gap-1 shrink-0 ${
                saveState.status === 'saved'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : saveState.status === 'saving'
                    ? 'text-sky-600 dark:text-sky-400'
                    : saveState.status === 'unsaved'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {saveState.status === 'saved'
                  ? dict.saved
                  : saveState.status === 'saving'
                    ? dict.saving
                    : saveState.status === 'unsaved'
                      ? dict.unsaved
                      : dict.saveError}
              </span>
              {saveState.status === 'unsaved' && (
                <button
                  type="button"
                  onClick={handleManualSave}
                  className="ms-1 rounded border border-amber-500/50 px-1.5 py-0.5 text-[11px] font-semibold hover:bg-amber-500/10"
                >
                  {dict.saveNow}
                </button>
              )}
            </span>
          </div>
        )}
      </footer>

      {/* Drag-and-Drop Overlay */}
      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-sky-600/20 border-4 border-dashed border-sky-500 flex items-center justify-center">
          <div className="rounded-xl bg-[#0b1120]/90 text-white px-6 py-4 text-sm font-semibold shadow-2xl flex items-center gap-2">
            <Layers className="w-5 h-5 text-sky-400" />
            <span>{dict.dropHint}</span>
          </div>
        </div>
      )}

      {cameraOpen && (
        <CameraCaptureModal
          lang={lang}
          singleShot={cameraTargetRole === 'overview'}
          targetGap={cameraTargetRole === 'closeup' ? targetGap : null}
          overviewWidth={ovFrame?.meta.width}
          overviewHeight={ovFrame?.meta.height}
          onClose={() => {
            setCameraOpen(false);
            setTargetGap(null);
            setCameraTargetRole('closeup');
          }}
          onCaptured={(files) => {
            setCameraOpen(false);
            if (cameraTargetRole === 'overview' && files[0] && ovFrame) {
              void handleReplaceFrameFile(ovFrame.id, files[0]);
            } else {
              void handleAddFiles(files, targetGap);
            }
            setTargetGap(null);
            setCameraTargetRole('closeup');
          }}
        />
      )}

      <ExportDialog
        open={exportOpen}
        lang={lang}
        appSettings={appSettings}
        project={project}
        onClose={() => setExportOpen(false)}
        onToast={onToast}
      />
    </div>
  );
};
