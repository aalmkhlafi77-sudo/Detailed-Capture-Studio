import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Undo2, Redo2, Download, Save, Home, Layers, Sparkles } from 'lucide-react';
import { TemplateGallery } from './components/TemplateGallery';
import { ImageSlotOverlay } from './components/ImageSlotOverlay';
import { SlotSourceModal } from './components/SlotSourceModal';
import { ImageEditorModal } from './components/ImageEditorModal';
import { TextEditorPanel } from './components/TextEditorPanel';
import { LayoutSettingsPanel } from './components/LayoutSettingsPanel';
import { ExportPanel } from './components/ExportPanel';
import { renderComposition } from './engine/compositionRenderer';
import { getTemplateById, generateLayout } from './engine/templateRegistry';
import { RATIO_PRESETS, DEFAULT_TRANSFORM, DEFAULT_LAYOUT_SETTINGS, DEFAULT_EXPORT_SETTINGS } from './engine/templateSchema';
import { saveTemplateProject, getTemplateAsset, saveCustomTemplate, listCustomTemplates, deleteCustomTemplate } from './storage/templateProjectStorage';
import type { Language, TemplateProjectRecord, ImageTransformState, TextFieldType, TextElementRecord, LayoutSettings, CustomTemplateRecord } from './types/template';

interface TemplateComposerWorkspaceProps {
  lang: Language;
  initialProjectId?: string | null;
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

export const TemplateComposerWorkspace: React.FC<TemplateComposerWorkspaceProps> = ({
  lang,
  initialProjectId,
  onGoHome,
  onToast,
}) => {
  const isAr = lang === 'ar';
  const [projectState, setProjectState] = useState<TemplateProjectRecord>(() => {
    const tpl = getTemplateById('T04');
    const built = tpl.build();
    return {
      schemaVersion: 1,
      projectId: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: isAr ? 'لوحة كتالوج جديدة' : 'New Catalog Board',
      projectType: 'template-composer',
      templateId: 'T04',
      canvas: { ratio: '4:5', width: 1080, height: 1350 },
      slots: built.slots.map((s) => ({
        slotId: s.slotId,
        role: s.role,
        rect: { ...s.rect },
        assetId: null,
        fileName: '',
        naturalWidth: 0,
        naturalHeight: 0,
        mimeType: '',
        transform: DEFAULT_TRANSFORM(),
      })),
      textElements: built.texts as TextElementRecord[],
      layoutSettings: DEFAULT_LAYOUT_SETTINGS(),
      exportSettings: DEFAULT_EXPORT_SETTINGS(),
      updatedAt: new Date().toISOString(),
    };
  });

  const [assetsMap, setAssetsMap] = useState<Map<string, AssetEntry>>(new Map());
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');

  // Tabs & Modals
  const [leftTab, setLeftTab] = useState<'ratios' | 'templates' | 'custom'>('ratios');
  const [rightTab, setRightTab] = useState<'texts' | 'design' | 'project'>('texts');
  const [mobileView, setMobileView] = useState<'canvas' | 'left' | 'right'>('canvas');

  const [slotModalSlotId, setSlotModalSlotId] = useState<string | null>(null);
  const [editorSlotId, setEditorSlotId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [saveTplModalOpen, setSaveTplModalOpen] = useState(false);
  const [customTplName, setCustomTplName] = useState('');
  const [customTemplates, setCustomTemplates] = useState<CustomTemplateRecord[]>([]);

  // History Undo/Redo
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const lastHistoryPushRef = useRef(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [displaySize, setDisplaySize] = useState({ w: 400, h: 500 });

  const pushUndo = useCallback((coalesce = false) => {
    const now = Date.now();
    if (coalesce && undoStackRef.current.length > 0 && now - lastHistoryPushRef.current < 900) {
      return;
    }
    lastHistoryPushRef.current = now;
    undoStackRef.current.push(JSON.stringify(projectState));
    if (undoStackRef.current.length > 25) undoStackRef.current.shift();
    redoStackRef.current = [];
  }, [projectState]);

  const updateProject = useCallback((patch: Partial<TemplateProjectRecord>, coalesce = false) => {
    pushUndo(coalesce);
    setProjectState((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
    setSaveStatus('unsaved');
  }, [pushUndo]);

  // Load custom templates on mount
  useEffect(() => {
    void listCustomTemplates().then(setCustomTemplates);
  }, []);

  // Autosave timer
  useEffect(() => {
    if (saveStatus !== 'unsaved') return;
    const timer = window.setTimeout(async () => {
      setSaveStatus('saving');
      try {
        const activeAssets: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string }> = [];
        for (const slot of projectState.slots) {
          if (slot.assetId) {
            const entry = assetsMap.get(slot.assetId);
            if (entry) {
              activeAssets.push({ assetId: entry.assetId, blob: entry.blob, fileName: entry.fileName, mimeType: entry.mimeType });
            }
          }
        }
        await saveTemplateProject(projectState, activeAssets);
        setSaveStatus('saved');
      } catch (err) {
        setSaveStatus('error');
        onToast('error', err instanceof Error ? err.message : 'Save failed');
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [projectState, assetsMap, saveStatus, onToast]);

  // Render canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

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

    setDisplaySize({ w: Math.round(dispW), h: Math.round(dispH) });

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(dispW * dpr);
    canvas.height = Math.round(dispH * dpr);

    const assetResolver = (id: string | null) => (id ? assetsMap.get(id) || null : null);
    renderComposition(canvas, projectState, assetResolver, { isExport: false });
  }, [projectState, assetsMap, displaySize.w, displaySize.h]);

  const handleRegisterAsset = async (blob: Blob, fileName = 'image.png'): Promise<string> => {
    const assetId = `asset_${projectState.projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const objectUrl = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const entry: AssetEntry = {
          assetId,
          projectId: projectState.projectId,
          blob,
          objectUrl,
          img,
          fileName,
          mimeType: blob.type,
        };
        setAssetsMap((prev) => {
          const next = new Map(prev);
          next.set(assetId, entry);
          return next;
        });
        resolve(assetId);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Failed to decode image'));
      };
      img.src = objectUrl;
    });
  };

  const assetResolverFn = (id: string | null) => (id ? assetsMap.get(id) || null : null);

  return (
    <div className="flex-1 flex flex-col min-h-0 relative bg-[hsl(var(--background))] text-[hsl(var(--foreground))]">
      {/* Top Workspace Header Bar */}
      <div className="h-14 border-b border-[hsl(var(--border))] bg-[hsl(var(--card))] px-4 flex items-center justify-between gap-4 shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onGoHome} className="btn-secondary px-3 py-1.5 text-xs">
            <Home className="w-3.5 h-3.5" />
            <span>{isAr ? 'المشاريع' : 'Projects'}</span>
          </button>
          <input
            type="text"
            value={projectState.name}
            onChange={(e) => updateProject({ name: e.target.value }, true)}
            className="font-display font-bold text-sm bg-transparent border-b border-transparent hover:border-[hsl(var(--border))] focus:border-[hsl(var(--primary))] focus:outline-none px-1 py-0.5"
          />
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
              saveStatus === 'saved'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : saveStatus === 'saving'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 animate-pulse'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
            }`}
          >
            {saveStatus === 'saved' ? (isAr ? 'محفوظ' : 'Saved') : saveStatus === 'saving' ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'غير محفوظ' : 'Unsaved'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={undoStackRef.current.length === 0}
            onClick={() => {
              if (!undoStackRef.current.length) return;
              redoStackRef.current.push(JSON.stringify(projectState));
              const prev = undoStackRef.current.pop();
              if (prev) setProjectState(JSON.parse(prev));
              setSaveStatus('unsaved');
            }}
            aria-label="Undo"
            className="w-8 h-8 icon-btn disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={redoStackRef.current.length === 0}
            onClick={() => {
              if (!redoStackRef.current.length) return;
              undoStackRef.current.push(JSON.stringify(projectState));
              const next = redoStackRef.current.pop();
              if (next) setProjectState(JSON.parse(next));
              setSaveStatus('unsaved');
            }}
            aria-label="Redo"
            className="w-8 h-8 icon-btn disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setExportModalOpen(true)} className="btn-primary px-4 py-1.5 text-xs">
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير' : 'Export'}</span>
          </button>
        </div>
      </div>

      {/* 3-Column Studio Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Panel */}
        <aside
          className={`absolute lg:relative inset-y-0 start-0 z-30 w-80 border-e border-[hsl(var(--border))] bg-[hsl(var(--card))] flex flex-col transition-transform ${
            mobileView === 'left' ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="flex border-b border-[hsl(var(--border))]">
            <button
              type="button"
              onClick={() => setLeftTab('ratios')}
              className={`flex-1 py-3 text-xs font-semibold border-b-2 transition-colors ${
                leftTab === 'ratios' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'المقاسات' : 'Ratios'}
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('templates')}
              className={`flex-1 py-3 text-xs font-semibold border-b-2 transition-colors ${
                leftTab === 'templates' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'القوالب' : 'Templates'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {leftTab === 'ratios' && (
              <TemplateGallery
                lang={lang}
                currentRatio={projectState.canvas.ratio}
                currentTemplateId={projectState.templateId}
                customTemplates={customTemplates}
                onSelectRatio={(ratioId) => {
                  const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ratioId) || { w: 1080, h: 1350 };
                  updateProject({ canvas: { ratio: ratioId, width: preset.w, height: preset.h } });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onSelectTemplate={(tplId) => {
                  const tpl = getTemplateById(tplId);
                  const built = tpl.build();
                  const oldSlots = projectState.slots;
                  updateProject({
                    templateId: tplId,
                    slots: built.slots.map((s, idx) => {
                      const prev = oldSlots[idx];
                      return {
                        slotId: s.slotId,
                        role: s.role,
                        rect: { ...s.rect },
                        assetId: prev ? prev.assetId : null,
                        fileName: prev ? prev.fileName : '',
                        naturalWidth: prev ? prev.naturalWidth : 0,
                        naturalHeight: prev ? prev.naturalHeight : 0,
                        mimeType: prev ? prev.mimeType : '',
                        transform: prev ? { ...prev.transform } : DEFAULT_TRANSFORM(),
                      };
                    }),
                    textElements: built.texts as TextElementRecord[],
                  });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onSelectCustomTemplate={async (ctId) => {
                  const ct = customTemplates.find((c) => c.id === ctId);
                  if (!ct) return;
                  const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ct.ratio) || { w: 1080, h: 1350 };
                  updateProject({
                    templateId: ct.name,
                    canvas: { ratio: ct.ratio, width: preset.w, height: preset.h },
                    slots: ct.slots.map((s) => ({
                      slotId: s.slotId,
                      role: s.role as any,
                      rect: { ...s.rect },
                      assetId: null,
                      fileName: '',
                      naturalWidth: 0,
                      naturalHeight: 0,
                      mimeType: '',
                      transform: DEFAULT_TRANSFORM(),
                    })),
                    textElements: JSON.parse(JSON.stringify(ct.textElements)),
                    layoutSettings: JSON.parse(JSON.stringify(ct.layoutSettings)),
                  });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onDeleteCustomTemplate={async (ctId) => {
                  await deleteCustomTemplate(ctId);
                  setCustomTemplates(await listCustomTemplates());
                }}
                onOpenSaveCustomModal={() => setSaveTplModalOpen(true)}
              />
            )}
            {leftTab === 'templates' && (
              <TemplateGallery
                lang={lang}
                currentRatio={projectState.canvas.ratio}
                currentTemplateId={projectState.templateId}
                customTemplates={customTemplates}
                onSelectRatio={(ratioId) => {
                  const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ratioId) || { w: 1080, h: 1350 };
                  updateProject({ canvas: { ratio: ratioId, width: preset.w, height: preset.h } });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onSelectTemplate={(tplId) => {
                  const tpl = getTemplateById(tplId);
                  const built = tpl.build();
                  const oldSlots = projectState.slots;
                  updateProject({
                    templateId: tplId,
                    slots: built.slots.map((s, idx) => {
                      const prev = oldSlots[idx];
                      return {
                        slotId: s.slotId,
                        role: s.role,
                        rect: { ...s.rect },
                        assetId: prev ? prev.assetId : null,
                        fileName: prev ? prev.fileName : '',
                        naturalWidth: prev ? prev.naturalWidth : 0,
                        naturalHeight: prev ? prev.naturalHeight : 0,
                        mimeType: prev ? prev.mimeType : '',
                        transform: prev ? { ...prev.transform } : DEFAULT_TRANSFORM(),
                      };
                    }),
                    textElements: built.texts as TextElementRecord[],
                  });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onSelectCustomTemplate={async (ctId) => {
                  const ct = customTemplates.find((c) => c.id === ctId);
                  if (!ct) return;
                  const preset = RATIO_PRESETS.flatMap((g) => g.items).find((i) => i.id === ct.ratio) || { w: 1080, h: 1350 };
                  updateProject({
                    templateId: ct.name,
                    canvas: { ratio: ct.ratio, width: preset.w, height: preset.h },
                    slots: ct.slots.map((s) => ({
                      slotId: s.slotId,
                      role: s.role as any,
                      rect: { ...s.rect },
                      assetId: null,
                      fileName: '',
                      naturalWidth: 0,
                      naturalHeight: 0,
                      mimeType: '',
                      transform: DEFAULT_TRANSFORM(),
                    })),
                    textElements: JSON.parse(JSON.stringify(ct.textElements)),
                    layoutSettings: JSON.parse(JSON.stringify(ct.layoutSettings)),
                  });
                  if (window.innerWidth <= 920) setMobileView('canvas');
                }}
                onDeleteCustomTemplate={async (ctId) => {
                  await deleteCustomTemplate(ctId);
                  setCustomTemplates(await listCustomTemplates());
                }}
                onOpenSaveCustomModal={() => setSaveTplModalOpen(true)}
              />
            )}
          </div>
        </aside>

        {/* Center Stage */}
        <main
          ref={stageRef}
          onClick={() => setSelectedSlotId(null)}
          className="flex-1 flex items-center justify-center p-4 lg:p-8 bg-[#07050d] overflow-auto relative select-none"
        >
          <div
            style={{ width: `${displaySize.w}px`, height: `${displaySize.h}px` }}
            className="relative shadow-2xl rounded-xl overflow-hidden bg-white dark:bg-[#120d1a]"
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
            <ImageSlotOverlay
              slots={projectState.slots}
              displayW={displaySize.w}
              displayH={displaySize.h}
              layoutSettings={projectState.layoutSettings}
              selectedSlotId={selectedSlotId}
              hasAssetResolver={(id) => Boolean(id && assetsMap.has(id))}
              onSelectSlot={(id) => setSelectedSlotId(id)}
              onOpenSlotSource={(id) => setSlotModalSlotId(id)}
              onOpenEditor={(id) => setEditorSlotId(id)}
              onQuickZoom={(id, delta) => {
                const slots = projectState.slots.map((s) => {
                  if (s.slotId === id) {
                    const nextZoom = Math.max(0.5, Math.min(4, +(s.transform.zoom + delta).toFixed(2)));
                    return { ...s, transform: { ...s.transform, zoom: nextZoom } };
                  }
                  return s;
                });
                updateProject({ slots });
              }}
              onQuickRotate={(id) => {
                const slots = projectState.slots.map((s) => {
                  if (s.slotId === id) {
                    const nextRot = ((s.transform.rotation || 0) + 90) % 360;
                    return { ...s, transform: { ...s.transform, rotation: nextRot } };
                  }
                  return s;
                });
                updateProject({ slots });
              }}
              onQuickReset={(id) => {
                const slots = projectState.slots.map((s) => {
                  if (s.slotId === id) {
                    return { ...s, transform: DEFAULT_TRANSFORM() };
                  }
                  return s;
                });
                updateProject({ slots });
              }}
              onRemoveImage={(id) => {
                const slots = projectState.slots.map((s) => {
                  if (s.slotId === id) {
                    return {
                      ...s,
                      assetId: null,
                      fileName: '',
                      naturalWidth: 0,
                      naturalHeight: 0,
                      mimeType: '',
                      transform: DEFAULT_TRANSFORM(),
                    };
                  }
                  return s;
                });
                updateProject({ slots });
              }}
              addPhotoLabel={isAr ? 'أضف صورة' : 'Add Photo'}
            />
          </div>
        </main>

        {/* Right Panel */}
        <aside
          className={`absolute lg:relative inset-y-0 end-0 z-30 w-80 border-s border-[hsl(var(--border))] bg-[hsl(var(--card))] flex flex-col transition-transform ${
            mobileView === 'right' ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="flex border-b border-[hsl(var(--border))]">
            <button
              type="button"
              onClick={() => setRightTab('texts')}
              className={`flex-1 py-3 text-xs font-semibold border-b-2 transition-colors ${
                rightTab === 'texts' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'النصوص' : 'Texts'}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('design')}
              className={`flex-1 py-3 text-xs font-semibold border-b-2 transition-colors ${
                rightTab === 'design' ? 'border-[hsl(var(--primary))] text-[hsl(var(--primary))]' : 'border-transparent text-[hsl(var(--muted-foreground))]'
              }`}
            >
              {isAr ? 'التصميم' : 'Design'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {rightTab === 'texts' && (
              <TextEditorPanel
                lang={lang}
                textElements={projectState.textElements}
                onAddText={(type) => {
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
                    text: m.ar,
                    rect: { x: 0.05, y: 0.82, w: 0.9, h: 0.12 },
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
                  const textElements = projectState.textElements.filter((t) => t.id !== id);
                  updateProject({ textElements });
                }}
              />
            )}
            {rightTab === 'design' && (
              <LayoutSettingsPanel
                lang={lang}
                settings={projectState.layoutSettings}
                onUpdate={(patch, isRange) => {
                  const layoutSettings: LayoutSettings = { ...projectState.layoutSettings, ...patch };
                  updateProject({ layoutSettings }, Boolean(isRange));
                }}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav aria-label="Mobile navigation" className="lg:hidden h-14 bg-[hsl(var(--card))] border-t border-[hsl(var(--border))] flex items-center justify-around px-2 shrink-0 z-30">
        <button
          type="button"
          onClick={() => setMobileView('canvas')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${mobileView === 'canvas' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'}`}
        >
          <Layers className="w-4 h-4" />
          <span>{isAr ? 'اللوحة' : 'Canvas'}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileView('left')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${mobileView === 'left' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'}`}
        >
          <Sparkles className="w-4 h-4" />
          <span>{isAr ? 'القوالب' : 'Templates'}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileView('right')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${mobileView === 'right' ? 'text-[hsl(var(--primary))]' : 'text-[hsl(var(--muted-foreground))]'}`}
        >
          <Save className="w-4 h-4" />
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
          if (!slotModalSlotId) return;
          try {
            const assetId = await handleRegisterAsset(file, file.name);
            const entry = assetsMap.get(assetId);
            const slots = projectState.slots.map((s) => {
              if (s.slotId === slotModalSlotId) {
                return {
                  ...s,
                  assetId,
                  fileName: file.name,
                  naturalWidth: entry?.img.naturalWidth || 1000,
                  naturalHeight: entry?.img.naturalHeight || 1000,
                  mimeType: file.type,
                  transform: DEFAULT_TRANSFORM(),
                };
              }
              return s;
            });
            updateProject({ slots });
            setSelectedSlotId(slotModalSlotId);
          } catch (err) {
            onToast('error', err instanceof Error ? err.message : 'Failed to load image');
          }
        }}
        onSelectExistingAsset={(assetId) => {
          if (!slotModalSlotId) return;
          const entry = assetsMap.get(assetId);
          const slots = projectState.slots.map((s) => {
            if (s.slotId === slotModalSlotId) {
              return {
                ...s,
                assetId,
                fileName: entry?.fileName || 'image',
                naturalWidth: entry?.img.naturalWidth || 1000,
                naturalHeight: entry?.img.naturalHeight || 1000,
                mimeType: entry?.mimeType || 'image/png',
                transform: DEFAULT_TRANSFORM(),
              };
            }
            return s;
          });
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

      <ExportPanel
        open={exportModalOpen}
        lang={lang}
        projectState={projectState}
        exportSettings={projectState.exportSettings}
        assetResolver={assetResolverFn}
        onClose={() => setExportModalOpen(false)}
        onUpdateSettings={(patch) => {
          const exportSettings = { ...projectState.exportSettings, ...patch };
          updateProject({ exportSettings }, true);
        }}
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
                    slots: projectState.slots.map((s) => ({ slotId: s.slotId, role: s.role, rect: { ...s.rect } })),
                    textElements: JSON.parse(JSON.stringify(projectState.textElements)),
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
                {isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
