import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Download,
  Film,
  Home,
  Layers,
  Palette,
  Plus,
  Redo2,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { BannerSliceModal } from './components/BannerSliceModal';
import { ExportPanel } from './components/ExportPanel';
import { ImageEditorModal } from './components/ImageEditorModal';
import { ImageSlotOverlay } from './components/ImageSlotOverlay';
import { LayoutSettingsPanel } from './components/LayoutSettingsPanel';
import { SlotSourceModal } from './components/SlotSourceModal';
import { SwatchBarPanel } from './components/SwatchBarPanel';
import { TemplateGallery } from './components/TemplateGallery';
import { TextEditorPanel } from './components/TextEditorPanel';
import { renderComposition } from './engine/compositionRenderer';
import { getTemplateById, type GeneratedLayout } from './engine/templateRegistry';
import {
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_SWATCH_BAR,
  DEFAULT_TRANSFORM,
  RATIO_PRESETS,
  SCHEMA_VERSION,
} from './engine/templateSchema';
import {
  deleteCustomTemplate,
  exportProjectJSON,
  exportTemplateArchiveZip,
  getTemplateAsset,
  getTemplateProject,
  getTemplateProjectStorageBytes,
  importProjectJSON,
  importProjectZipBackup,
  isTemplateZipArchive,
  listCustomTemplates,
  saveCustomTemplate,
  saveTemplateProject,
} from './storage/templateProjectStorage';
import type {
  CustomTemplateRecord,
  ImageSlotRecord,
  Language,
  LayoutSettings,
  TemplateProjectRecord,
  TextElementRecord,
  TextFieldType,
} from './types/template';

interface TemplateComposerWorkspaceProps {
  lang: Language;
  initialProjectId?: string | null;
  exportSignal?: number;
  onGoHome: () => void;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

interface AssetEntry {
  assetId: string;
  projectId: string;
  blob: Blob;
  objectUrl: string;
  img: HTMLImageElement;
  fileName: string;
  mimeType: string;
}

interface BgVideoEntry {
  assetId: string;
  projectId: string;
  blob: Blob;
  objectUrl: string;
  videoEl: HTMLVideoElement;
  fileName: string;
  mimeType: string;
}

function buildInitialProject(isAr: boolean): TemplateProjectRecord {
  const tpl = getTemplateById('T25');
  const built = tpl.build();
  const layoutSettings = { ...DEFAULT_LAYOUT_SETTINGS(), ...(built.layoutOverride || {}) };
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: isAr ? 'تصميم هيرو وكتالوج جديد' : 'New Hero & Catalog Design',
    projectType: 'template-composer',
    templateId: 'T25',
    bgVideoAssetId: null,
    bgVideoName: '',
    canvas: { ratio: '16:9', width: 1920, height: 1080 },
    slots: built.slots.map((s) => ({
      slotId: s.slotId,
      role: s.role,
      shape: s.shape || 'rect',
      points: s.points ?? null,
      rect: { ...s.rect },
      opacity: s.opacity,
      cardRotation: s.cardRotation,
      assetId: null,
      fileName: '',
      naturalWidth: 0,
      naturalHeight: 0,
      mimeType: '',
      transform: DEFAULT_TRANSFORM(),
    })),
    textElements: built.texts,
    swatchBar: built.swatchBar ? JSON.parse(JSON.stringify(built.swatchBar)) : DEFAULT_SWATCH_BAR(),
    layoutSettings,
    exportSettings: DEFAULT_EXPORT_SETTINGS(),
    updatedAt: new Date().toISOString(),
  };
}

export const TemplateComposerWorkspace: React.FC<TemplateComposerWorkspaceProps> = ({
  lang,
  initialProjectId,
  exportSignal = 0,
  onGoHome,
  onToast,
}) => {
  const isAr = lang === 'ar';
  const [projectState, setProjectState] = useState<TemplateProjectRecord>(() => buildInitialProject(isAr));
  const [assetsMap, setAssetsMap] = useState<Map<string, AssetEntry>>(new Map());
  const assetsMapRef = useRef(assetsMap);
  assetsMapRef.current = assetsMap;

  const [bgVideoEntry, setBgVideoEntry] = useState<BgVideoEntry | null>(null);
  const bgVideoRef = useRef<BgVideoEntry | null>(null);
  bgVideoRef.current = bgVideoEntry;

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [selectedSwatch, setSelectedSwatch] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [storageInfoText, setStorageInfoText] = useState('');

  // Tabs & Drawers
  const [leftTab, setLeftTab] = useState<'ratios' | 'templates' | 'custom'>('templates');
  const [rightTab, setRightTab] = useState<'texts' | 'swatches' | 'design' | 'project'>('texts');
  const [mobileView, setMobileView] = useState<'canvas' | 'left' | 'right'>('canvas');

  // Modals
  const [slotModalSlotId, setSlotModalSlotId] = useState<string | null>(null);
  const [editorSlotId, setEditorSlotId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [bannerSliceOpen, setBannerSliceOpen] = useState(false);
  const [saveTplModalOpen, setSaveTplModalOpen] = useState(false);
  const [customTplName, setCustomTplName] = useState('');
  const [customTemplates, setCustomTemplates] = useState<CustomTemplateRecord[]>([]);

  // Undo/Redo
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const lastHistoryPushRef = useRef(0);
  const [, setHistoryTick] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageVideoInputRef = useRef<HTMLInputElement | null>(null);
  const backupImportRef = useRef<HTMLInputElement | null>(null);
  const [displaySize, setDisplaySize] = useState({ w: 480, h: 270 });

  // Open Export when TopBar CTA clicked
  const initialExportSigRef = useRef(exportSignal);
  useEffect(() => {
    if (exportSignal > initialExportSigRef.current) {
      setExportModalOpen(true);
    }
    initialExportSigRef.current = exportSignal;
  }, [exportSignal]);

  const decodeImageBlob = useCallback(
    (assetId: string, projectId: string, blob: Blob, fileName: string): Promise<AssetEntry> => {
      const objectUrl = URL.createObjectURL(blob);
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          resolve({
            assetId,
            projectId,
            blob,
            objectUrl,
            img,
            fileName,
            mimeType: blob.type || 'image/png',
          });
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error(`Failed to decode image ${fileName}`));
        };
        img.src = objectUrl;
      });
    },
    []
  );

  const decodeVideoBlob = useCallback(
    (assetId: string, projectId: string, blob: Blob, fileName: string): Promise<BgVideoEntry> => {
      const objectUrl = URL.createObjectURL(blob);
      return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.src = objectUrl;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
        video.onloadeddata = () => {
          void video.play().catch(() => undefined);
          resolve({
            assetId,
            projectId,
            blob,
            objectUrl,
            videoEl: video,
            fileName,
            mimeType: blob.type || 'video/mp4',
          });
        };
        video.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error(isAr ? 'تعذر فك ترميز ملف الفيديو.' : 'Could not decode video file.'));
        };
      });
    },
    [isAr]
  );

  const clearLoadedMedia = useCallback(() => {
    for (const entry of assetsMapRef.current.values()) {
      URL.revokeObjectURL(entry.objectUrl);
    }
    if (bgVideoRef.current) {
      bgVideoRef.current.videoEl.pause();
      URL.revokeObjectURL(bgVideoRef.current.objectUrl);
    }
  }, []);

  // Load saved project on initialProjectId change (FIXES pre-DC28 bug where initialProjectId was ignored!)
  useEffect(() => {
    let cancelled = false;
    void listCustomTemplates().then((list) => {
      if (!cancelled) setCustomTemplates(list);
    });

    if (!initialProjectId) {
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      try {
        const loaded = await getTemplateProject(initialProjectId);
        if (!loaded || cancelled) return;

        const nextAssets = new Map<string, AssetEntry>();
        const uniqueSlotAssetIds = Array.from(new Set(loaded.slots.map((s) => s.assetId).filter(Boolean))) as string[];

        for (const aId of uniqueSlotAssetIds) {
          const rec = await getTemplateAsset(aId);
          if (!rec || !rec.blob || cancelled) continue;
          try {
            const entry = await decodeImageBlob(rec.assetId, loaded.projectId, rec.blob, rec.fileName);
            nextAssets.set(entry.assetId, entry);
          } catch {
            // Skip unreadable image asset safely
          }
        }

        let loadedVideo: BgVideoEntry | null = null;
        if (loaded.bgVideoAssetId) {
          const vRec = await getTemplateAsset(loaded.bgVideoAssetId);
          if (vRec && vRec.blob && !cancelled) {
            try {
              loadedVideo = await decodeVideoBlob(vRec.assetId, loaded.projectId, vRec.blob, vRec.fileName);
            } catch {
              // Video codec unsupported
            }
          }
        }

        if (cancelled) {
          for (const e of nextAssets.values()) URL.revokeObjectURL(e.objectUrl);
          if (loadedVideo) URL.revokeObjectURL(loadedVideo.objectUrl);
          return;
        }

        clearLoadedMedia();
        setAssetsMap(nextAssets);
        setBgVideoEntry(loadedVideo);
        setProjectState(loaded);
        undoStackRef.current = [];
        redoStackRef.current = [];
        setSaveStatus('saved');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Failed to load template project');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialProjectId, clearLoadedMedia, decodeImageBlob, decodeVideoBlob, onToast]);

  // Cleanup all ObjectURLs on unmount
  useEffect(() => {
    return () => {
      clearLoadedMedia();
    };
  }, [clearLoadedMedia]);

  const refreshStorageStats = useCallback(async (pid: string) => {
    try {
      const stats = await getTemplateProjectStorageBytes(pid);
      const mb = (stats.totalBytes / (1024 * 1024)).toFixed(2);
      setStorageInfoText(
        isAr
          ? `المساحة المحلية المستخدمة: ${mb} MB (${stats.assetCount} ملفات)`
          : `Local IDB Usage: ${mb} MB (${stats.assetCount} files)`
      );
    } catch {
      // Ignore
    }
  }, [isAr]);

  useEffect(() => {
    void refreshStorageStats(projectState.projectId);
  }, [projectState.projectId, saveStatus, refreshStorageStats]);

  const pushUndo = useCallback(
    (coalesce = false) => {
      const now = Date.now();
      if (coalesce && undoStackRef.current.length > 0 && now - lastHistoryPushRef.current < 900) {
        return;
      }
      lastHistoryPushRef.current = now;
      undoStackRef.current.push(JSON.stringify(projectState));
      if (undoStackRef.current.length > 25) undoStackRef.current.shift();
      redoStackRef.current = [];
      setHistoryTick((n) => n + 1);
    },
    [projectState]
  );

  const updateProject = useCallback(
    (patch: Partial<TemplateProjectRecord>, coalesce = false) => {
      pushUndo(coalesce);
      setProjectState((prev) => ({
        ...prev,
        ...patch,
        updatedAt: new Date().toISOString(),
      }));
      setSaveStatus('unsaved');
    },
    [pushUndo]
  );

  const persistCurrentProjectNow = useCallback(async () => {
    setSaveStatus('saving');
    const activeAssets: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind?: 'image' | 'video' }> = [];
    const seen = new Set<string>();

    for (const slot of projectState.slots) {
      if (slot.assetId && !seen.has(slot.assetId)) {
        const entry = assetsMapRef.current.get(slot.assetId);
        if (entry) {
          seen.add(slot.assetId);
          activeAssets.push({
            assetId: entry.assetId,
            blob: entry.blob,
            fileName: entry.fileName,
            mimeType: entry.mimeType,
            kind: 'image',
          });
        }
      }
    }

    if (projectState.bgVideoAssetId && bgVideoRef.current?.assetId === projectState.bgVideoAssetId) {
      const v = bgVideoRef.current;
      activeAssets.push({
        assetId: v.assetId,
        blob: v.blob,
        fileName: v.fileName,
        mimeType: v.mimeType,
        kind: 'video',
      });
    }

    await saveTemplateProject(projectState, activeAssets);
    setSaveStatus('saved');
    await refreshStorageStats(projectState.projectId);
  }, [projectState, refreshStorageStats]);

  // Debounced autosave
  useEffect(() => {
    if (saveStatus !== 'unsaved') return;
    const timer = window.setTimeout(async () => {
      try {
        await persistCurrentProjectNow();
      } catch (err) {
        setSaveStatus('error');
        onToast('error', err instanceof Error ? err.message : 'Save failed');
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [saveStatus, persistCurrentProjectNow, onToast]);

  // Responsive canvas sizing & rendering (+ continuous video loop when bgVideo active)
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const recomputeSizeAndRender = () => {
      const pad = window.innerWidth <= 920 ? 24 : 48;
      const availW = Math.max(200, stage.clientWidth - pad);
      const availH = Math.max(200, stage.clientHeight - pad);
      const aspect = projectState.canvas.width / projectState.canvas.height;

      let dispW = availW;
      let dispH = dispW / aspect;
      if (dispH > availH) {
        dispH = availH;
        dispW = dispH * aspect;
      }
      const nextW = Math.max(120, Math.round(dispW));
      const nextH = Math.max(120, Math.round(dispH));
      setDisplaySize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(nextW * dpr);
      canvas.height = Math.round(nextH * dpr);

      renderComposition(
        canvas,
        projectState,
        (id) => (id ? assetsMap.get(id) || null : null),
        { isExport: false, bgVideo: bgVideoEntry?.videoEl || null }
      );
    };

    recomputeSizeAndRender();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => recomputeSizeAndRender()) : null;
    ro?.observe(stage);

    let rafId = 0;
    if (bgVideoEntry?.videoEl) {
      const tick = () => {
        renderComposition(
          canvas,
          projectState,
          (id) => (id ? assetsMap.get(id) || null : null),
          { isExport: false, bgVideo: bgVideoEntry.videoEl }
        );
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      ro?.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [projectState, assetsMap, bgVideoEntry]);

  const handleRegisterAsset = async (blob: Blob, fileName = 'image.png'): Promise<AssetEntry> => {
    const assetId = `asset_${projectState.projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry = await decodeImageBlob(assetId, projectState.projectId, blob, fileName);
    setAssetsMap((prev) => {
      const next = new Map(prev);
      next.set(assetId, entry);
      return next;
    });
    return entry;
  };

  const handlePickBackgroundVideo = async (file: File) => {
    if (!file.type.startsWith('video/')) {
      onToast('error', isAr ? 'يرجى اختيار ملف فيديو صالح (MP4 أو WebM).' : 'Please select a valid video file (MP4/WebM).');
      return;
    }
    try {
      const newVideoId = `vid_${projectState.projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      // Safe replacement: decode AND verify new video loads BEFORE detaching old video!
      const nextVideo = await decodeVideoBlob(newVideoId, projectState.projectId, file, file.name);
      if (bgVideoRef.current) {
        bgVideoRef.current.videoEl.pause();
        URL.revokeObjectURL(bgVideoRef.current.objectUrl);
      }
      setBgVideoEntry(nextVideo);
      updateProject({
        bgVideoAssetId: nextVideo.assetId,
        bgVideoName: file.name,
      });
      onToast('success', isAr ? 'تم تحميل فيديو الخلفية بنجاح.' : 'Background video loaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load video');
    }
  };

  const handleRemoveBackgroundVideo = () => {
    if (bgVideoRef.current) {
      bgVideoRef.current.videoEl.pause();
      URL.revokeObjectURL(bgVideoRef.current.objectUrl);
    }
    setBgVideoEntry(null);
    updateProject({ bgVideoAssetId: null, bgVideoName: '' });
    onToast('info', isAr ? 'تمت إزالة فيديو الخلفية.' : 'Background video removed.');
  };

  const applyBuiltLayout = (
    templateId: string,
    built: GeneratedLayout,
    customDesignSettings?: Partial<LayoutSettings>
  ) => {
    const oldSlots = projectState.slots;
    const nextSlots: ImageSlotRecord[] = built.slots.map((s, idx) => {
      const prev = oldSlots[idx];
      return {
        slotId: s.slotId,
        role: s.role,
        shape: s.shape || 'rect',
        points: s.points ? JSON.parse(JSON.stringify(s.points)) : null,
        rect: { ...s.rect },
        opacity: typeof s.opacity === 'number' ? s.opacity : 1,
        cardRotation: typeof s.cardRotation === 'number' ? s.cardRotation : 0,
        assetId: prev ? prev.assetId : null,
        fileName: prev ? prev.fileName : '',
        naturalWidth: prev ? prev.naturalWidth : 0,
        naturalHeight: prev ? prev.naturalHeight : 0,
        mimeType: prev ? prev.mimeType : '',
        transform: prev ? { ...prev.transform } : DEFAULT_TRANSFORM(),
      };
    });

    const nextLayout: LayoutSettings = {
      ...DEFAULT_LAYOUT_SETTINGS(),
      ...(built.layoutOverride || {}),
      ...(customDesignSettings || {}),
    };

    updateProject({
      templateId,
      slots: nextSlots,
      textElements: JSON.parse(JSON.stringify(built.texts || [])),
      swatchBar: built.swatchBar ? JSON.parse(JSON.stringify(built.swatchBar)) : DEFAULT_SWATCH_BAR(),
      layoutSettings: nextLayout,
    });
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedSwatch(false);
  };

  const handleAddFloatingCard = () => {
    const floatingCount = projectState.slots.filter((s) => s.role === 'floating').length;
    const offset = (floatingCount % 4) * 0.04;
    const newCard: ImageSlotRecord = {
      slotId: `slot_float_${Date.now().toString().slice(-4)}`,
      role: 'floating',
      shape: 'rect',
      points: null,
      rect: { x: 0.1 + offset, y: 0.56 - offset / 2, w: 0.28, h: 0.34 },
      opacity: 1,
      cardRotation: 0,
      assetId: null,
      fileName: '',
      naturalWidth: 0,
      naturalHeight: 0,
      mimeType: '',
      transform: DEFAULT_TRANSFORM(),
    };
    updateProject({ slots: [...projectState.slots, newCard] });
    setSelectedSlotId(newCard.slotId);
    setRightTab('design');
  };

  const handleDuplicateFloatingCard = (slotId: string) => {
    const src = projectState.slots.find((s) => s.slotId === slotId);
    if (!src) return;
    const copy: ImageSlotRecord = {
      ...JSON.parse(JSON.stringify(src)),
      slotId: `slot_float_${Date.now().toString().slice(-4)}`,
      rect: {
        ...src.rect,
        x: Math.min(0.7, src.rect.x + 0.04),
        y: Math.min(0.7, src.rect.y + 0.04),
      },
    };
    updateProject({ slots: [...projectState.slots, copy] });
    setSelectedSlotId(copy.slotId);
  };

  const handleDeleteFloatingCard = (slotId: string) => {
    updateProject({ slots: projectState.slots.filter((s) => s.slotId !== slotId) });
    if (selectedSlotId === slotId) setSelectedSlotId(null);
  };

  const assetResolverFn = useCallback((id: string | null) => (id ? assetsMap.get(id) || null : null), [assetsMap]);

  const idbAssetResolver = async (id: string) => {
    const mem = assetsMapRef.current.get(id);
    if (mem) return { blob: mem.blob, fileName: mem.fileName, mimeType: mem.mimeType };
    if (bgVideoRef.current && bgVideoRef.current.assetId === id) {
      return { blob: bgVideoRef.current.blob, fileName: bgVideoRef.current.fileName, mimeType: bgVideoRef.current.mimeType };
    }
    const rec = await getTemplateAsset(id);
    return rec ? { blob: rec.blob, fileName: rec.fileName, mimeType: rec.mimeType } : null;
  };

  const handleUndo = () => {
    if (!undoStackRef.current.length) return;
    redoStackRef.current.push(JSON.stringify(projectState));
    const prev = undoStackRef.current.pop();
    if (prev) setProjectState(JSON.parse(prev));
    setSaveStatus('unsaved');
    setHistoryTick((n) => n + 1);
  };

  const handleRedo = () => {
    if (!redoStackRef.current.length) return;
    undoStackRef.current.push(JSON.stringify(projectState));
    const next = redoStackRef.current.pop();
    if (next) setProjectState(JSON.parse(next));
    setSaveStatus('unsaved');
    setHistoryTick((n) => n + 1);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 relative bg-[hsl(var(--background))] text-[hsl(var(--foreground))]">
      {/* Workspace Header Bar */}
      <div className="h-14 border-b border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onGoHome}
            aria-label={isAr ? 'العودة إلى المشاريع' : 'Back to Projects'}
            className="btn-secondary px-2.5 sm:px-3 py-1.5 text-xs shrink-0"
          >
            <Home className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isAr ? 'المشاريع' : 'Projects'}</span>
          </button>
          <input
            type="text"
            aria-label={isAr ? 'اسم المشروع' : 'Project name'}
            value={projectState.name}
            onChange={(e) => updateProject({ name: e.target.value }, true)}
            className="font-display font-bold text-xs sm:text-sm bg-transparent border-b border-transparent hover:border-[hsl(var(--border))] focus:border-[hsl(var(--primary))] focus:outline-none px-1 py-0.5 w-full min-w-0 max-w-[160px] sm:max-w-[300px] text-ellipsis"
          />
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
              saveStatus === 'saved'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : saveStatus === 'saving'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 animate-pulse'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
            }`}
          >
            {saveStatus === 'saved' ? (isAr ? 'محفوظ' : 'Saved') : saveStatus === 'saving' ? (isAr ? 'حفظ...' : 'Saving...') : isAr ? 'غير محفوظ' : 'Unsaved'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={undoStackRef.current.length === 0}
            onClick={handleUndo}
            aria-label={isAr ? 'تراجع' : 'Undo'}
            className="w-8 h-8 icon-btn disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={redoStackRef.current.length === 0}
            onClick={handleRedo}
            aria-label={isAr ? 'إعادة' : 'Redo'}
            className="w-8 h-8 icon-btn disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setExportModalOpen(true)} className="btn-primary px-3 sm:px-4 py-1.5 text-xs">
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير' : 'Export'}</span>
          </button>
        </div>
      </div>

      {/* 3-Column Studio Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Panel (Ratios / Templates T01-T28 / Custom Grid Builder) */}
        <aside
          className={`absolute lg:relative inset-y-0 start-0 z-30 w-80 max-w-[88vw] border-e border-[hsl(var(--border))] bg-[hsl(var(--card))] flex flex-col transition-transform ${
            mobileView === 'left' ? 'translate-x-0' : isAr ? 'translate-x-full lg:translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="flex border-b border-[hsl(var(--border))]">
            <button
              type="button"
              onClick={() => setLeftTab('ratios')}
              className={`flex-1 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                leftTab === 'ratios' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'المقاسات' : 'Ratios'}
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('templates')}
              className={`flex-1 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                leftTab === 'templates' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'القوالب (28)' : 'Templates'}
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('custom')}
              className={`flex-1 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                leftTab === 'custom' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'تخطيط حر' : 'Builder'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <TemplateGallery
              lang={lang}
              mode={leftTab}
              currentRatio={projectState.canvas.ratio}
              canvasWidth={projectState.canvas.width}
              canvasHeight={projectState.canvas.height}
              currentTemplateId={projectState.templateId}
              customTemplates={customTemplates}
              onSelectRatio={(ratioId, customW, customH) => {
                if (customW && customH) {
                  updateProject({ canvas: { ratio: ratioId, width: customW, height: customH } });
                } else {
                  const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ratioId) || { w: 1080, h: 1350 };
                  updateProject({ canvas: { ratio: ratioId, width: preset.w, height: preset.h } });
                }
                if (window.innerWidth <= 920) setMobileView('canvas');
              }}
              onSelectTemplate={(tplId) => {
                const tpl = getTemplateById(tplId);
                applyBuiltLayout(tplId, tpl.build());
                if (window.innerWidth <= 920) setMobileView('canvas');
              }}
              onApplyCustomGenerated={(built, customName) => {
                applyBuiltLayout(customName, built);
                if (window.innerWidth <= 920) setMobileView('canvas');
              }}
              onSelectCustomTemplate={(ctId) => {
                const ct = customTemplates.find((c) => c.id === ctId);
                if (!ct) return;
                const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ct.ratio) || { w: 1080, h: 1350 };
                updateProject({
                  templateId: ct.name,
                  canvas: { ratio: ct.ratio, width: preset.w, height: preset.h },
                  slots: ct.slots.map((s) => ({
                    slotId: s.slotId,
                    role: (s.role as any) || 'thumb',
                    shape: s.shape || 'rect',
                    points: s.points ?? null,
                    rect: { ...s.rect },
                    opacity: typeof s.opacity === 'number' ? s.opacity : 1,
                    cardRotation: typeof s.cardRotation === 'number' ? s.cardRotation : 0,
                    assetId: null,
                    fileName: '',
                    naturalWidth: 0,
                    naturalHeight: 0,
                    mimeType: '',
                    transform: DEFAULT_TRANSFORM(),
                  })),
                  textElements: JSON.parse(JSON.stringify(ct.textElements || [])),
                  swatchBar: ct.swatchBar ? JSON.parse(JSON.stringify(ct.swatchBar)) : DEFAULT_SWATCH_BAR(),
                  layoutSettings: JSON.parse(JSON.stringify(ct.layoutSettings || DEFAULT_LAYOUT_SETTINGS())),
                });
                if (window.innerWidth <= 920) setMobileView('canvas');
              }}
              onDeleteCustomTemplate={async (ctId) => {
                await deleteCustomTemplate(ctId);
                setCustomTemplates(await listCustomTemplates());
              }}
              onOpenSaveCustomModal={() => setSaveTplModalOpen(true)}
            />
          </div>
        </aside>

        {/* Center Stage Column */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#07050d]">
          {/* Stage Action Bar */}
          <div className="h-11 border-b border-white/10 bg-[#0e0a1a] px-3 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBannerSliceOpen(true)}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Scissors className="w-3 h-3 text-[hsl(var(--primary))]" />
                <span>{isAr ? 'تقطيع البانر الذكي' : 'Auto-Slice Banner'}</span>
              </button>

              <button
                type="button"
                onClick={() => stageVideoInputRef.current?.click()}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Film className="w-3 h-3 text-[hsl(var(--accent))]" />
                <span>{bgVideoEntry ? (isAr ? 'تغيير فيديو الخلفية' : 'Change Video BG') : isAr ? 'فيديو خلفية' : 'Video BG'}</span>
              </button>
              <input
                ref={stageVideoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/*"
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (f) void handlePickBackgroundVideo(f);
                }}
              />

              <button
                type="button"
                onClick={handleAddFloatingCard}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>{isAr ? 'بطاقة عائمة' : 'Floating Card'}</span>
              </button>

              {bgVideoEntry && (
                <button
                  type="button"
                  onClick={handleRemoveBackgroundVideo}
                  className="px-2.5 py-1 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{isAr ? 'إزالة الفيديو' : 'Remove Video'}</span>
                </button>
              )}
            </div>

            <div className="text-[10px] font-mono text-white/60 whitespace-nowrap hidden sm:block">
              {projectState.templateId} · {projectState.canvas.width}×{projectState.canvas.height}
            </div>
          </div>

          {/* Canvas Container */}
          <main
            ref={stageRef}
            onClick={() => {
              setSelectedSlotId(null);
              setSelectedTextId(null);
              setSelectedSwatch(false);
            }}
            className="flex-1 flex items-center justify-center p-3 lg:p-6 overflow-auto relative select-none"
          >
            <div
              style={{ width: `${displaySize.w}px`, height: `${displaySize.h}px` }}
              className="relative shadow-2xl rounded-xl overflow-hidden bg-white dark:bg-[#120d1a] shrink-0"
            >
              <canvas ref={canvasRef} className="w-full h-full block" />
              <ImageSlotOverlay
                slots={projectState.slots}
                textElements={projectState.textElements}
                swatchBar={projectState.swatchBar}
                displayW={displaySize.w}
                displayH={displaySize.h}
                layoutSettings={projectState.layoutSettings}
                selectedSlotId={selectedSlotId}
                selectedTextId={selectedTextId}
                selectedSwatch={selectedSwatch}
                hasBgVideo={Boolean(bgVideoEntry)}
                hasAssetResolver={(id) => Boolean(id && assetsMap.has(id))}
                onSelectSlot={(id) => {
                  setSelectedSlotId(id);
                  setSelectedTextId(null);
                  setSelectedSwatch(false);
                }}
                onSelectText={(id) => {
                  setSelectedTextId(id);
                  setSelectedSlotId(null);
                  setSelectedSwatch(false);
                  setRightTab('texts');
                }}
                onSelectSwatch={() => {
                  setSelectedSwatch(true);
                  setSelectedSlotId(null);
                  setSelectedTextId(null);
                  setRightTab('swatches');
                }}
                onOpenSlotSource={(id) => setSlotModalSlotId(id)}
                onOpenEditor={(id) => setEditorSlotId(id)}
                onQuickZoom={(id, delta) => {
                  const slots = projectState.slots.map((s) =>
                    s.slotId === id
                      ? { ...s, transform: { ...s.transform, zoom: Math.max(0.5, Math.min(4, +(s.transform.zoom + delta).toFixed(2))) } }
                      : s
                  );
                  updateProject({ slots });
                }}
                onQuickRotate={(id) => {
                  const slots = projectState.slots.map((s) =>
                    s.slotId === id ? { ...s, transform: { ...s.transform, rotation: ((s.transform.rotation || 0) + 90) % 360 } } : s
                  );
                  updateProject({ slots });
                }}
                onRemoveImage={(id) => {
                  const slots = projectState.slots.map((s) =>
                    s.slotId === id
                      ? { ...s, assetId: null, fileName: '', naturalWidth: 0, naturalHeight: 0, mimeType: '', transform: DEFAULT_TRANSFORM() }
                      : s
                  );
                  updateProject({ slots });
                }}
                onDeleteFloatingSlot={handleDeleteFloatingCard}
                onUpdateSlotRect={(slotId, rect, isLive) => {
                  const slots = projectState.slots.map((s) => (s.slotId === slotId ? { ...s, rect } : s));
                  updateProject({ slots }, isLive);
                }}
                onUpdateTextRect={(textId, rect, isLive) => {
                  const textElements = projectState.textElements.map((t) => (t.id === textId ? { ...t, rect } : t));
                  updateProject({ textElements }, isLive);
                }}
                onUpdateSwatchRect={(rect, isLive) => {
                  updateProject({ swatchBar: { ...projectState.swatchBar, rect } }, isLive);
                }}
                addPhotoLabel={isAr ? 'أضف صورة' : 'Add Photo'}
                floatingBadgeLabel={isAr ? 'عائمة' : 'Float'}
                videoActiveLabel={isAr ? '🎬 فيديو الخلفية نشط' : '🎬 Video BG Active'}
              />
            </div>
          </main>
        </div>

        {/* Right Panel (Texts / Swatches / Design & Cards / Project Backup) */}
        <aside
          className={`absolute lg:relative inset-y-0 end-0 z-30 w-80 max-w-[88vw] border-s border-[hsl(var(--border))] bg-[hsl(var(--card))] flex flex-col transition-transform ${
            mobileView === 'right' ? 'translate-x-0' : isAr ? '-translate-x-full lg:translate-x-0' : 'translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="flex border-b border-[hsl(var(--border))] text-[11px]">
            <button
              type="button"
              onClick={() => setRightTab('texts')}
              className={`flex-1 py-2.5 font-semibold border-b-2 transition-colors ${
                rightTab === 'texts' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'النصوص' : 'Texts'}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('swatches')}
              className={`flex-1 py-2.5 font-semibold border-b-2 transition-colors ${
                rightTab === 'swatches' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'الألوان' : 'Colors'}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('design')}
              className={`flex-1 py-2.5 font-semibold border-b-2 transition-colors ${
                rightTab === 'design' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'التصميم' : 'Design'}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('project')}
              className={`flex-1 py-2.5 font-semibold border-b-2 transition-colors ${
                rightTab === 'project' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'المشروع' : 'Project'}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {rightTab === 'texts' && (
              <TextEditorPanel
                lang={lang}
                textElements={projectState.textElements}
                onAddText={(type: TextFieldType) => {
                  const meta: Record<TextFieldType, { ar: string; en: string }> = {
                    title: { ar: 'اسم المنتج', en: 'Product Title' },
                    description: { ar: 'وصف المنتج', en: 'Description' },
                    code: { ar: 'كود المنتج', en: 'SKU: 001' },
                    size: { ar: 'المقاس: 200×300 سم', en: 'Size: 200×300cm' },
                    material: { ar: 'الخامة: صوف طبيعي', en: 'Material: Wool' },
                    color: { ar: 'اللون: قرمزي', en: 'Color: Crimson' },
                    price: { ar: 'السعر: 490 ر.س', en: 'Price: $490' },
                    notes: { ar: 'ملاحظات', en: 'Notes' },
                    free: { ar: 'نص حر', en: 'Free Text' },
                  };
                  const m = meta[type];
                  const newTxt: TextElementRecord = {
                    id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    fieldType: type,
                    labelAr: m.ar,
                    labelEn: m.en,
                    text: isAr ? m.ar : m.en,
                    rect: { x: 0.05, y: 0.80, w: 0.90, h: 0.12 },
                    fontSize: 26,
                    color: '#17122b',
                    bgColor: 'rgba(255,255,255,0.92)',
                    padding: 10,
                    fontWeight: 'bold',
                    align: isAr ? 'right' : 'left',
                    visible: true,
                  };
                  updateProject({ textElements: [...projectState.textElements, newTxt] });
                }}
                onUpdateText={(id, patch, isTyping) => {
                  const textElements = projectState.textElements.map((t) => (t.id === id ? { ...t, ...patch } : t));
                  updateProject({ textElements }, Boolean(isTyping));
                }}
                onRemoveText={(id) => {
                  updateProject({ textElements: projectState.textElements.filter((t) => t.id !== id) });
                }}
              />
            )}

            {rightTab === 'swatches' && (
              <SwatchBarPanel
                lang={lang}
                swatchBar={projectState.swatchBar}
                onUpdateBar={(patch, isLive) => {
                  updateProject({ swatchBar: { ...projectState.swatchBar, ...patch } }, Boolean(isLive));
                }}
                onUpdateItem={(itemId, patch, isLive) => {
                  const items = projectState.swatchBar.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
                  updateProject({ swatchBar: { ...projectState.swatchBar, items } }, Boolean(isLive));
                }}
                onAddItem={() => {
                  const idx = projectState.swatchBar.items.length + 1;
                  const nextItem = {
                    id: `sw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    color: '#6d28d9',
                    label: isAr ? `لون ${idx}` : `Color ${idx}`,
                  };
                  updateProject({
                    swatchBar: {
                      ...projectState.swatchBar,
                      enabled: true,
                      items: [...projectState.swatchBar.items, nextItem],
                    },
                  });
                }}
                onRemoveItem={(itemId) => {
                  updateProject({
                    swatchBar: {
                      ...projectState.swatchBar,
                      items: projectState.swatchBar.items.filter((it) => it.id !== itemId),
                    },
                  });
                }}
              />
            )}

            {rightTab === 'design' && (
              <LayoutSettingsPanel
                lang={lang}
                settings={projectState.layoutSettings}
                slots={projectState.slots}
                selectedSlotId={selectedSlotId}
                bgVideoName={projectState.bgVideoName}
                hasBgVideo={Boolean(bgVideoEntry)}
                storageInfoText={storageInfoText}
                onSelectSlot={(id) => setSelectedSlotId(id)}
                onUpdate={(patch, isRange) => {
                  updateProject({ layoutSettings: { ...projectState.layoutSettings, ...patch } }, Boolean(isRange));
                }}
                onUpdateSlotProps={(slotId, patch, isRange) => {
                  const slots = projectState.slots.map((s) => (s.slotId === slotId ? { ...s, ...patch } : s));
                  updateProject({ slots }, Boolean(isRange));
                }}
                onAddFloatingCard={handleAddFloatingCard}
                onDuplicateFloatingCard={handleDuplicateFloatingCard}
                onDeleteFloatingCard={handleDeleteFloatingCard}
                onPickBackgroundVideo={(f) => void handlePickBackgroundVideo(f)}
                onRemoveBackgroundVideo={handleRemoveBackgroundVideo}
                onOpenBannerSlice={() => setBannerSliceOpen(true)}
              />
            )}

            {rightTab === 'project' && (
              <div className="space-y-4 p-4">
                <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-3.5 space-y-2.5">
                  <h4 className="text-xs font-bold text-[hsl(var(--card-foreground))]">
                    {isAr ? 'حفظ والنسخ الاحتياطي الكامل' : 'Persistence & Backups'}
                  </h4>
                  <p className="text-[11px] font-mono text-[hsl(var(--muted-foreground))]">{storageInfoText}</p>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await persistCurrentProjectNow();
                        onToast('success', isAr ? 'تم التحقق وحفظ المشروع والوسائط.' : 'Project and media saved & verified.');
                      } catch (err) {
                        onToast('error', err instanceof Error ? err.message : 'Save failed');
                      }
                    }}
                    className="w-full btn-primary py-2 text-xs"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حفظ فوري والتحقق' : 'Save & Verify Now'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await exportTemplateArchiveZip(projectState, idbAssetResolver);
                        onToast(
                          'success',
                          isAr
                            ? `تم تصدير الأرشيف الكامل ${res.filename} (${res.assetCount} ملفات)`
                            : `Exported complete ZIP archive ${res.filename}`
                        );
                      } catch (err) {
                        onToast('error', err instanceof Error ? err.message : 'ZIP backup failed');
                      }
                    }}
                    className="w-full btn-secondary py-2 text-xs"
                  >
                    <Archive className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
                    <span>{isAr ? 'تصدير أرشيف كامل (.tpl.zip + فيديو)' : 'Export Complete Archive (.tpl.zip)'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await exportProjectJSON(projectState, idbAssetResolver);
                        onToast('success', isAr ? 'تم تنزيل ملف JSON.' : 'JSON backup downloaded.');
                      } catch (err) {
                        onToast('error', err instanceof Error ? err.message : 'JSON backup failed');
                      }
                    }}
                    className="w-full btn-secondary py-2 text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تصدير نسخة JSON خفيفة' : 'Export JSON Backup'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => backupImportRef.current?.click()}
                    className="w-full btn-secondary py-2 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isAr ? 'استيراد نسخة احتياطية (ZIP / JSON)' : 'Restore Backup (ZIP / JSON)'}</span>
                  </button>
                  <input
                    ref={backupImportRef}
                    type="file"
                    accept=".json,.zip,.tpl.zip,application/json,application/zip"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.currentTarget.value = '';
                      if (!file) return;
                      try {
                        const imported = (await isTemplateZipArchive(file))
                          ? await importProjectZipBackup(file)
                          : await importProjectJSON(file);
                        await saveTemplateProject(imported.project, imported.assets);
                        clearLoadedMedia();
                        const nextAssets = new Map<string, AssetEntry>();
                        let nextVideo: BgVideoEntry | null = null;
                        for (const a of imported.assets) {
                          if (a.kind === 'video') {
                            nextVideo = await decodeVideoBlob(a.assetId, imported.project.projectId, a.blob, a.fileName);
                          } else {
                            const ent = await decodeImageBlob(a.assetId, imported.project.projectId, a.blob, a.fileName);
                            nextAssets.set(ent.assetId, ent);
                          }
                        }
                        setAssetsMap(nextAssets);
                        setBgVideoEntry(nextVideo);
                        setProjectState(imported.project);
                        undoStackRef.current = [];
                        redoStackRef.current = [];
                        setSaveStatus('saved');
                        onToast('success', isAr ? 'تم استيراد النسخة الاحتياطية بنجاح.' : 'Backup restored successfully.');
                      } catch (err) {
                        onToast('error', err instanceof Error ? err.message : 'Backup import failed');
                      }
                    }}
                  />
                </div>

                <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-3.5 space-y-2.5">
                  <button type="button" onClick={() => setSaveTplModalOpen(true)} className="w-full btn-secondary py-2 text-xs">
                    <Sparkles className="w-3.5 h-3.5 text-[hsl(var(--accent))]" />
                    <span>{isAr ? 'حفظ اللوحة كقالب مخصص' : 'Save Layout as Custom Template'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const clearedSlots = projectState.slots.map((s) => ({
                        ...s,
                        assetId: null,
                        fileName: '',
                        naturalWidth: 0,
                        naturalHeight: 0,
                        mimeType: '',
                        transform: DEFAULT_TRANSFORM(),
                      }));
                      updateProject({ slots: clearedSlots });
                    }}
                    className="w-full rounded-xl border border-rose-400/40 text-rose-500 hover:bg-rose-500/10 py-2 text-xs font-semibold"
                  >
                    {isAr ? 'إفراغ جميع الصور باللوحة' : 'Clear All Slot Photos'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav aria-label="Mobile navigation" className="lg:hidden h-14 bg-[hsl(var(--card))] border-t border-[hsl(var(--border))] flex items-center justify-around px-2 shrink-0 z-30">
        <button
          type="button"
          onClick={() => setMobileView('canvas')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            mobileView === 'canvas' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>{isAr ? 'اللوحة' : 'Canvas'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileView('left');
            setLeftTab('templates');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            mobileView === 'left' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>{isAr ? 'القوالب' : 'Templates'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileView('right');
            setRightTab('swatches');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            mobileView === 'right' && rightTab === 'swatches' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span>{isAr ? 'الألوان' : 'Colors'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileView('right');
            setRightTab('design');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            mobileView === 'right' && rightTab !== 'swatches' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>{isAr ? 'التصميم' : 'Design'}</span>
        </button>
        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[hsl(var(--muted-foreground))]"
        >
          <Download className="w-4 h-4" />
          <span>{isAr ? 'تصدير' : 'Export'}</span>
        </button>
      </nav>

      {/* Modals */}
      <SlotSourceModal
        open={Boolean(slotModalSlotId)}
        lang={lang}
        projectAssets={Array.from(assetsMap.values()).map((a) => ({ assetId: a.assetId, objectUrl: a.objectUrl, fileName: a.fileName }))}
        onClose={() => setSlotModalSlotId(null)}
        onFilePicked={async (file) => {
          const targetSlotId = slotModalSlotId;
          if (!targetSlotId) return;
          try {
            const entry = await handleRegisterAsset(file, file.name);
            const slots = projectState.slots.map((s) =>
              s.slotId === targetSlotId
                ? {
                    ...s,
                    assetId: entry.assetId,
                    fileName: file.name,
                    naturalWidth: entry.img.naturalWidth || 1000,
                    naturalHeight: entry.img.naturalHeight || 1000,
                    mimeType: entry.mimeType,
                    transform: DEFAULT_TRANSFORM(),
                  }
                : s
            );
            updateProject({ slots });
            setSelectedSlotId(targetSlotId);
          } catch (err) {
            onToast('error', err instanceof Error ? err.message : 'Failed to load image');
          }
        }}
        onSelectExistingAsset={(assetId) => {
          if (!slotModalSlotId) return;
          const entry = assetsMap.get(assetId);
          const slots = projectState.slots.map((s) =>
            s.slotId === slotModalSlotId
              ? {
                  ...s,
                  assetId,
                  fileName: entry?.fileName || 'image',
                  naturalWidth: entry?.img.naturalWidth || 1000,
                  naturalHeight: entry?.img.naturalHeight || 1000,
                  mimeType: entry?.mimeType || 'image/png',
                  transform: DEFAULT_TRANSFORM(),
                }
              : s
          );
          updateProject({ slots });
          setSelectedSlotId(slotModalSlotId);
        }}
      />

      <ImageEditorModal
        open={Boolean(editorSlotId)}
        lang={lang}
        slotAspect={(() => {
          const s = projectState.slots.find((x) => x.slotId === editorSlotId);
          if (!s) return 1;
          return (s.rect.w * projectState.canvas.width) / (s.rect.h * projectState.canvas.height);
        })()}
        image={(() => {
          const s = projectState.slots.find((x) => x.slotId === editorSlotId);
          if (!s || !s.assetId) return null;
          return assetsMap.get(s.assetId)?.img || null;
        })()}
        transform={(() => {
          const s = projectState.slots.find((x) => x.slotId === editorSlotId);
          return s ? s.transform : DEFAULT_TRANSFORM();
        })()}
        onClose={() => setEditorSlotId(null)}
        onSave={(nextTransform) => {
          if (!editorSlotId) return;
          const slots = projectState.slots.map((s) => (s.slotId === editorSlotId ? { ...s, transform: nextTransform } : s));
          updateProject({ slots });
          setEditorSlotId(null);
        }}
      />

      <BannerSliceModal
        open={bannerSliceOpen}
        lang={lang}
        canvasWidth={projectState.canvas.width}
        canvasHeight={projectState.canvas.height}
        slots={projectState.slots}
        projectAssets={Array.from(assetsMap.values()).map((a) => ({
          assetId: a.assetId,
          objectUrl: a.objectUrl,
          fileName: a.fileName,
          img: a.img,
        }))}
        onClose={() => setBannerSliceOpen(false)}
        onApplySlices={async (slicedResults, zeroGap) => {
          const decodedEntries = await Promise.all(
            slicedResults.map((item) => {
              const assetId = `asset_${projectState.projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
              return decodeImageBlob(assetId, projectState.projectId, item.blob, item.fileName).then((entry) => ({
                item,
                entry,
              }));
            })
          );
          setAssetsMap((prev) => {
            const next = new Map(prev);
            for (const { entry } of decodedEntries) {
              next.set(entry.assetId, entry);
            }
            return next;
          });
          const nextSlots: ImageSlotRecord[] = decodedEntries.map(({ item, entry }) => ({
            ...item.slot,
            assetId: entry.assetId,
            naturalWidth: entry.img.naturalWidth,
            naturalHeight: entry.img.naturalHeight,
          }));
          updateProject({
            slots: nextSlots,
            layoutSettings: zeroGap ? { ...projectState.layoutSettings, gap: 0 } : projectState.layoutSettings,
          });
          onToast('success', isAr ? `تم تقطيع الصورة وتوزيعها على ${nextSlots.length} خانات.` : `Sliced image across ${nextSlots.length} slots.`);
        }}
      />

      <ExportPanel
        open={exportModalOpen}
        lang={lang}
        projectState={projectState}
        exportSettings={projectState.exportSettings}
        assetResolver={assetResolverFn}
        bgVideoEl={bgVideoEntry?.videoEl || null}
        onClose={() => setExportModalOpen(false)}
        onUpdateSettings={(patch) => {
          const exportSettings = { ...projectState.exportSettings, ...patch };
          updateProject({ exportSettings }, true);
        }}
        onToast={onToast}
      />

      {saveTplModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated">
            <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
              {isAr ? 'حفظ كتوزيع قالب مخصص' : 'Save as Custom Template'}
            </h3>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
                {isAr ? 'اسم القالب الجديد' : 'New Template Name'}
              </label>
              <input
                type="text"
                value={customTplName}
                onChange={(e) => setCustomTplName(e.target.value)}
                placeholder={isAr ? 'مثال: قالب الكتالوج المعتمد' : 'e.g., Signature Catalog'}
                className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setSaveTplModalOpen(false)} className="btn-secondary px-4 py-2 text-xs">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const name = customTplName.trim();
                  if (!name) return;
                  const record: CustomTemplateRecord = {
                    id: `ctpl_${Date.now()}`,
                    name,
                    ratio: projectState.canvas.ratio,
                    slots: projectState.slots.map((s) => ({
                      slotId: s.slotId,
                      role: s.role,
                      shape: s.shape,
                      points: s.points ? JSON.parse(JSON.stringify(s.points)) : null,
                      rect: { ...s.rect },
                      opacity: s.opacity,
                      cardRotation: s.cardRotation,
                    })),
                    textElements: JSON.parse(JSON.stringify(projectState.textElements)),
                    swatchBar: JSON.parse(JSON.stringify(projectState.swatchBar)),
                    layoutSettings: JSON.parse(JSON.stringify(projectState.layoutSettings)),
                    createdAt: new Date().toISOString(),
                  };
                  await saveCustomTemplate(record);
                  setCustomTemplates(await listCustomTemplates());
                  setSaveTplModalOpen(false);
                  setCustomTplName('');
                  onToast('success', isAr ? 'تم حفظ القالب المخصص بنجاح' : 'Custom template saved');
                }}
                className="btn-primary px-5 py-2 text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isAr ? 'حفظ' : 'Save'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
