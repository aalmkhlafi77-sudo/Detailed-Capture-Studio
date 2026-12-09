import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Copy,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Layers,
  Moon,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAComponents';
import { exportProjectArchiveZip, importProjectArchiveZip } from '../engine/archive';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { fmtBytes, fmtNum, fmtPct, getDict, translateCategory } from '../i18n/translations';
import { deleteProjectCascade, duplicateProject, saveProject, type StorageSummary } from '../storage/projectDb';
import {
  deleteTemplateProject,
  duplicateTemplateProject,
  exportTemplateArchiveZip,
  getTemplateAsset,
  importProjectJSON,
  importProjectZipBackup,
  isTemplateZipArchive,
  saveTemplateProject,
} from '../features/template-composer/storage/templateProjectStorage';
import { renderThumbnailSVGFromLayout } from '../features/template-composer/engine/templateRegistry';
import type { Language, ProjectRecord, ThemeMode } from '../types/project';
import type { TemplateProjectRecord } from '../features/template-composer/types/template';

interface HomePageProps {
  lang: Language;
  theme: ThemeMode;
  projects: ProjectRecord[];
  templateProjects: TemplateProjectRecord[];
  storageSummary: StorageSummary | null;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onOpenNewDialog: () => void;
  onCreateDemoProject: () => Promise<void>;
  onOpenProject: (id: string) => void;
  onOpenTemplateProject: (id: string) => void;
  onProjectsChanged: () => Promise<void>;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

function formatShortDate(iso: string, lang: Language): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
  } catch {
    return '';
  }
}

interface CardActionsMenuProps {
  projectName: string;
  backupLabel: string;
  lang: Language;
  onStartRename: () => void;
  onDuplicate: () => Promise<void>;
  onBackup: () => Promise<void>;
  onRequestDelete: () => void;
}

const CardActionsMenu: React.FC<CardActionsMenuProps> = ({
  projectName,
  backupLabel,
  lang,
  onStartRename,
  onDuplicate,
  onBackup,
  onRequestDelete,
}) => {
  const dict = getDict(lang);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const menuLabel = lang === 'ar' ? `إجراءات ${projectName}` : `Actions for ${projectName}`;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={menuLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        className="w-9 h-9 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.45)] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:border-[hsla(var(--primary),0.45)] hover:bg-[hsla(var(--muted),0.8)] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))] cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={menuLabel}
          className="absolute bottom-full end-0 mb-2 w-56 rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-1.5 shadow-elevated z-20"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onStartRename();
            }}
            className="w-full min-h-10 px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-[hsl(var(--card-foreground))] hover:bg-[hsla(var(--primary),0.12)] hover:text-[hsl(var(--primary))] transition-colors text-start cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.rename}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void onDuplicate();
            }}
            className="w-full min-h-10 px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-[hsl(var(--card-foreground))] hover:bg-[hsla(var(--primary),0.12)] hover:text-[hsl(var(--primary))] transition-colors text-start cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.duplicate}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void onBackup();
            }}
            className="w-full min-h-10 px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-[hsl(var(--card-foreground))] hover:bg-[hsla(var(--primary),0.12)] hover:text-[hsl(var(--primary))] transition-colors text-start cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{backupLabel}</span>
          </button>

          <div className="my-1 border-t border-[hsla(var(--border),0.6)]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRequestDelete();
            }}
            className="w-full min-h-10 px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 transition-colors text-start cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{dict.deleteLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
};

const CaptureProjectCard: React.FC<{
  project: ProjectRecord;
  lang: Language;
  constrainSingle?: boolean;
  onOpen: () => void;
  onRename: (newName: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onBackup: () => Promise<void>;
  onRequestDelete: () => void;
}> = ({ project, lang, constrainSingle, onOpen, onRename, onDuplicate, onBackup, onRequestDelete }) => {
  const dict = getDict(lang);
  const ov = project.frames.find((f) => f.role === 'overview');
  const thumbUrl = useBlobUrl(ov?.thumbKey ?? ov?.blobKey);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const closeupCount = project.frames.filter((f) => f.role === 'closeup' && !f.removed).length;
  const verifiedCount = project.frames.filter(
    (f) => f.role === 'closeup' && !f.removed && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
  ).length;
  const updatedLabel = formatShortDate(project.updatedAt, lang);

  const commitRename = async () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      await onRename(trimmed);
    }
    setRenaming(false);
  };

  return (
    <article
      className={`card-surface card-glow rounded-2xl flex flex-col group ${
        constrainSingle ? 'w-full max-w-[420px]' : 'w-full'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[16/9] w-full rounded-t-2xl bg-[hsl(var(--muted))] overflow-hidden text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))] cursor-pointer"
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={project.name}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[hsl(var(--muted-foreground))]">
            <Layers className="w-8 h-8" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent pointer-events-none" />
        <span className="absolute top-3 start-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/65 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white">
          <Layers className="w-3 h-3 text-[hsl(var(--primary))] shrink-0" aria-hidden="true" />
          {dict.captureComposerBadge}
        </span>
      </button>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitRename();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setDraftName(project.name);
                    setRenaming(false);
                  }
                }}
                onBlur={() => void commitRename()}
                autoFocus
                className="flex-1 rounded-xl border border-[hsl(var(--primary))] bg-[hsl(var(--muted))] px-3 py-1 text-sm font-semibold text-[hsl(var(--foreground))] outline-none"
              />
            </form>
          ) : (
            <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--primary))] transition-colors truncate">
              {project.name}
            </h3>
          )}

          <p className="text-xs text-[hsl(var(--muted-foreground))] truncate tabular-nums flex items-center gap-1.5">
            <span className="font-medium text-[hsl(var(--foreground))]">{translateCategory(project.category, lang)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {fmtNum(closeupCount)} {lang === 'ar' ? 'لقطة' : 'close-ups'}
            </span>
            {project.coverage && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {fmtPct(project.coverage.coveredFrac, 0)} {lang === 'ar' ? 'تغطية' : 'covered'}
                </span>
              </>
            )}
            {verifiedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {fmtNum(verifiedCount)} {dict.status_verified}
                </span>
              </>
            )}
          </p>

          {updatedLabel && (
            <p className="text-[11px] text-[hsl(var(--muted-foreground))] flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>
                {lang === 'ar' ? 'آخر تعديل:' : 'Updated'} {updatedLabel}
              </span>
            </p>
          )}
        </div>

        <div className="pt-3 border-t border-[hsla(var(--border),0.65)] flex items-center justify-between gap-2">
          <button type="button" onClick={onOpen} className="btn-primary flex-1 h-9 px-4 text-xs whitespace-nowrap">
            <FolderOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.openProject}</span>
          </button>

          <CardActionsMenu
            projectName={project.name}
            backupLabel={dict.exportBackup}
            lang={lang}
            onStartRename={() => {
              setDraftName(project.name);
              setRenaming(true);
            }}
            onDuplicate={onDuplicate}
            onBackup={onBackup}
            onRequestDelete={onRequestDelete}
          />
        </div>
      </div>
    </article>
  );
};

const TemplateProjectCard: React.FC<{
  project: TemplateProjectRecord;
  lang: Language;
  constrainSingle?: boolean;
  onOpen: () => void;
  onRename: (newName: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onBackup: () => Promise<void>;
  onRequestDelete: () => void;
}> = ({ project, lang, constrainSingle, onOpen, onRename, onDuplicate, onBackup, onRequestDelete }) => {
  const dict = getDict(lang);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const slotCount = project.slots.length;
  const filledCount = project.slots.filter((s) => s.assetId).length;
  const updatedLabel = formatShortDate(project.updatedAt, lang);

  const commitRename = async () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      await onRename(trimmed);
    }
    setRenaming(false);
  };

  return (
    <article
      className={`card-surface card-glow rounded-2xl flex flex-col group ${
        constrainSingle ? 'w-full max-w-[420px]' : 'w-full'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[16/9] w-full rounded-t-2xl bg-[#120d22] overflow-hidden text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--accent))] cursor-pointer flex items-center justify-center p-2.5"
      >
        <div
          className="h-full aspect-square max-w-full rounded-xl overflow-hidden bg-black/45 p-1.5 group-hover:scale-[1.03] transition-transform duration-300"
          dangerouslySetInnerHTML={{
            __html: renderThumbnailSVGFromLayout(project.slots, project.textElements, project.swatchBar),
          }}
        />
        <span className="absolute top-3 start-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/65 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white">
          <Sparkles className="w-3 h-3 text-[hsl(var(--accent))] shrink-0" aria-hidden="true" />
          {dict.templateComposerBadge}
        </span>
        {project.bgVideoAssetId && (
          <span className="absolute top-3 end-3 inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 backdrop-blur-md px-2 py-1 text-[10px] font-mono text-white">
            <Film className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Video</span>
          </span>
        )}
      </button>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitRename();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setDraftName(project.name);
                    setRenaming(false);
                  }
                }}
                onBlur={() => void commitRename()}
                autoFocus
                className="flex-1 rounded-xl border border-[hsl(var(--accent))] bg-[hsl(var(--muted))] px-3 py-1 text-sm font-semibold text-[hsl(var(--foreground))] outline-none"
              />
            </form>
          ) : (
            <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--accent))] transition-colors truncate">
              {project.name}
            </h3>
          )}

          <p className="text-xs text-[hsl(var(--muted-foreground))] truncate tabular-nums flex items-center gap-1.5">
            <span className="font-medium text-[hsl(var(--foreground))]">
              {project.canvas.ratio} ({project.canvas.width}×{project.canvas.height} px)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {filledCount}/{slotCount} {lang === 'ar' ? 'صور مشغولة' : 'slots filled'}
            </span>
          </p>

          {updatedLabel && (
            <p className="text-[11px] text-[hsl(var(--muted-foreground))] flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>
                {lang === 'ar' ? 'آخر تعديل:' : 'Updated'} {updatedLabel}
              </span>
            </p>
          )}
        </div>

        <div className="pt-3 border-t border-[hsla(var(--border),0.65)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="btn-primary flex-1 h-9 px-4 text-xs whitespace-nowrap bg-gradient-to-r from-[hsl(var(--accent))] to-[hsl(var(--primary))]"
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.openProject}</span>
          </button>

          <CardActionsMenu
            projectName={project.name}
            backupLabel={lang === 'ar' ? 'نسخة احتياطية (.tpl.zip)' : 'Backup (.tpl.zip)'}
            lang={lang}
            onStartRename={() => {
              setDraftName(project.name);
              setRenaming(true);
            }}
            onDuplicate={onDuplicate}
            onBackup={onBackup}
            onRequestDelete={onRequestDelete}
          />
        </div>
      </div>
    </article>
  );
};

export const HomePage: React.FC<HomePageProps> = ({
  lang,
  theme,
  projects,
  templateProjects,
  storageSummary,
  onToggleLang,
  onToggleTheme,
  onOpenNewDialog,
  onCreateDemoProject,
  onOpenProject,
  onOpenTemplateProject,
  onProjectsChanged,
  onToast,
}) => {
  const dict = getDict(lang);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name'>('updated');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; type: 'capture' | 'template' } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const combinedProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    const capMapped = projects.map((p) => ({ ...p, type: 'capture' as const }));
    const tplMapped = templateProjects.map((p) => ({ ...p, type: 'template' as const }));
    const all = [...capMapped, ...tplMapped].filter(
      (p) => !q || p.name.toLowerCase().includes(q) || ('description' in p && p.description.toLowerCase().includes(q))
    );
    return all.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, templateProjects, query, sortBy]);

  const handleImportDcap = async (file?: File) => {
    if (!file || busyAction) return;
    setBusyAction(true);
    try {
      if (file.name.endsWith('.json') || file.type === 'application/json') {
        const imported = await importProjectJSON(file);
        await saveTemplateProject(imported.project, imported.assets);
        await onProjectsChanged();
        onToast('success', lang === 'ar' ? `تم استيراد قالب ${imported.project.name}.` : `Template ${imported.project.name} imported.`);
        onOpenTemplateProject(imported.project.projectId);
      } else if (await isTemplateZipArchive(file)) {
        const imported = await importProjectZipBackup(file);
        await saveTemplateProject(imported.project, imported.assets);
        await onProjectsChanged();
        onToast('success', lang === 'ar' ? `تم استيراد أرشيف القالب ${imported.project.name}.` : `Template archive ${imported.project.name} imported.`);
        onOpenTemplateProject(imported.project.projectId);
      } else {
        const imported = await importProjectArchiveZip(file);
        await onProjectsChanged();
        onToast('success', lang === 'ar' ? `تم استيراد ${imported.name}.` : `${imported.name} imported.`);
        onOpenProject(imported.id);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : lang === 'ar' ? 'فشل استيراد الملف.' : 'Import failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleBackupCapture = async (proj: ProjectRecord) => {
    try {
      const blob = await exportProjectArchiveZip(proj);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${proj.name.replace(/\s+/g, '_')}.dcap.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('success', lang === 'ar' ? `تم تنزيل النسخة الاحتياطية ${proj.name}.dcap.zip` : `${proj.name}.dcap.zip downloaded.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleBackupTemplate = async (proj: TemplateProjectRecord) => {
    try {
      const res = await exportTemplateArchiveZip(proj, async (assetId) => {
        const rec = await getTemplateAsset(assetId);
        return rec ? { blob: rec.blob, fileName: rec.fileName, mimeType: rec.mimeType } : null;
      });
      onToast('success', lang === 'ar' ? `تم تنزيل الأرشيف ${res.filename}` : `${res.filename} downloaded.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Template backup export failed.');
    }
  };

  const totalCount = projects.length + templateProjects.length;
  const isSingleProject = combinedProjects.length === 1;

  return (
    <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 max-w-7xl w-full mx-auto flex flex-col gap-5">
      {/* Functional Page Header — decorative approved logo uses available center space on desktop. */}
      <section className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-2 xl:min-h-[118px]">
        <div
          data-testid="home-brand-center"
          dir="rtl"
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 hidden w-[410px] max-w-[35%] -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2.5 xl:flex"
        >
          <img
            src="/brand/magic-studio-icon.webp"
            alt=""
            width={339}
            height={360}
            loading="lazy"
            decoding="async"
            className="h-[108px] w-[108px] shrink-0 object-contain"
          />
          <div className="min-w-0 text-center">
            <span lang="ar" className="block whitespace-nowrap bg-gradient-to-l from-[#FF9470] via-[#F349A8] to-[#923BFF] bg-clip-text font-display text-[25px] font-extrabold leading-tight tracking-tight text-transparent">
              ماجيك ستوديو
            </span>
            <span lang="en" dir="ltr" className="mt-1 block whitespace-nowrap text-[11px] font-semibold tracking-[0.22em] text-[hsl(var(--foreground))]">
              MAGIC STUDIO
            </span>
          </div>
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[hsl(var(--foreground))]">
            {lang === 'ar' ? 'مشاريعي' : 'My Projects'}
          </h1>
          <p className="font-body text-sm text-[hsl(var(--muted-foreground))]">
            {lang === 'ar' ? 'إدارة مشاريع التصوير والقوالب' : 'Manage capture projects and template catalogs'}
          </p>
        </div>

        <p className="text-xs text-[hsl(var(--muted-foreground))] tabular-nums flex items-center gap-2 shrink-0">
          <span className="font-semibold text-[hsl(var(--foreground))]">
            {fmtNum(totalCount)} {lang === 'ar' ? 'مشاريع' : totalCount === 1 ? 'project' : 'projects'}
          </span>
          {totalCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {fmtNum(projects.length)} {lang === 'ar' ? 'تصوير' : 'capture'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {fmtNum(templateProjects.length)} {lang === 'ar' ? 'قوالب' : 'templates'}
              </span>
            </>
          )}
        </p>
      </section>

      {/* Consolidated Management Toolbar */}
      <section
        aria-label={lang === 'ar' ? 'أدوات إدارة المشاريع والتفضيلات' : 'Project management and preferences'}
        className="card-surface rounded-2xl p-3 sm:p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3"
      >
        {/* Primary Group: Search & Sort */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0 xl:max-w-sm">
            <Search className="w-4 h-4 text-[hsl(var(--muted-foreground))] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={totalCount === 0}
              placeholder={dict.searchProjects}
              aria-label={dict.searchProjects}
              className="w-full h-9 sm:h-10 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--background))] ps-9 pe-3 text-xs sm:text-sm text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))] focus:border-[hsl(var(--primary))] focus:outline-none focus:ring-2 focus:ring-[hsla(var(--primary),0.2)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            />
          </div>

          <select
            aria-label="Sort projects"
            value={sortBy}
            disabled={totalCount === 0}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'name')}
            className="h-9 sm:h-10 max-w-[140px] sm:max-w-none rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2.5 sm:px-3.5 text-xs font-medium focus:border-[hsl(var(--primary))] focus:outline-none disabled:opacity-50 shrink-0"
          >
            <option value="updated">{dict.sortUpdated}</option>
            <option value="name">{dict.sortName}</option>
          </select>
        </div>

        {/* Secondary Actions & App Preferences */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full xl:w-auto shrink-0">
          <label className="btn-secondary h-9 sm:h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs whitespace-nowrap cursor-pointer min-w-0">
            <Upload className="w-3.5 h-3.5 text-[hsl(var(--primary))] shrink-0" />
            <span className="truncate">{lang === 'ar' ? 'استيراد مشروع / قالب' : 'Import Project'}</span>
            <input
              type="file"
              accept=".zip,.dcap.zip,.json,application/zip,application/json"
              className="sr-only"
              disabled={busyAction}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                void handleImportDcap(file);
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => void onCreateDemoProject()}
            className="btn-secondary h-9 sm:h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs whitespace-nowrap min-w-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[hsl(var(--primary))] shrink-0" />
            <span className="truncate">{dict.loadSampleSet}</span>
          </button>

          <PWAInstallButton lang={lang} />

          <span className="hidden xl:block h-6 w-px bg-[hsla(var(--border),0.8)] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleLang}
            className="btn-secondary h-9 sm:h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs whitespace-nowrap min-w-0"
          >
            <span className="truncate">{lang === 'en' ? 'العربية (RTL)' : 'English (LTR)'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? dict.themeLight : dict.themeDark}
            className="btn-secondary h-9 sm:h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs whitespace-nowrap min-w-0"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 text-[hsl(var(--accent))] shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-[hsl(var(--primary))] shrink-0" />
            )}
            <span className="truncate">{theme === 'dark' ? dict.themeLight : dict.themeDark}</span>
          </button>
        </div>
      </section>

      {/* Projects Area */}
      <div className="flex-1 flex flex-col">
        {totalCount === 0 ? (
          <section className="card-surface rounded-3xl max-w-xl w-full mx-auto my-auto p-7 sm:p-10 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl gradient-bg text-white flex items-center justify-center mx-auto shadow-glow">
              <Layers className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[hsl(var(--card-foreground))]">
                {dict.emptyProjectsTitle}
              </h2>
              <p className="font-body text-sm text-[hsl(var(--muted-foreground))] leading-relaxed max-w-md mx-auto">
                {dict.emptyProjectsBody}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button type="button" onClick={onOpenNewDialog} className="btn-primary h-11 px-6 text-sm">
                <Plus className="w-4 h-4 shrink-0" />
                <span>{dict.createFirstProject}</span>
              </button>
              <button type="button" onClick={() => void onCreateDemoProject()} className="btn-secondary h-11 px-5 text-sm">
                <Sparkles className="w-4 h-4 text-[hsl(var(--primary))] shrink-0" />
                <span>{dict.loadSampleProject}</span>
              </button>
            </div>
          </section>
        ) : combinedProjects.length === 0 ? (
          <section className="card-surface rounded-2xl max-w-md w-full mx-auto my-8 p-6 text-center space-y-3">
            <p className="text-sm font-medium text-[hsl(var(--foreground))]">
              {lang === 'ar' ? 'لا توجد مشاريع مطابقة لبحثك.' : 'No matching projects found.'}
            </p>
            <button type="button" onClick={() => setQuery('')} className="btn-secondary h-9 px-4 text-xs">
              {lang === 'ar' ? 'مسح البحث' : 'Clear search'}
            </button>
          </section>
        ) : (
          <section
            aria-label={lang === 'ar' ? 'قائمة المشاريع' : 'Project list'}
            className={
              isSingleProject
                ? 'flex justify-start'
                : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5'
            }
          >
            {combinedProjects.map((proj) =>
              proj.type === 'capture' ? (
                <CaptureProjectCard
                  key={proj.id}
                  project={proj as ProjectRecord}
                  lang={lang}
                  constrainSingle={isSingleProject}
                  onOpen={() => onOpenProject(proj.id)}
                  onRename={async (newName) => {
                    await saveProject({ ...(proj as ProjectRecord), name: newName });
                    await onProjectsChanged();
                  }}
                  onDuplicate={async () => {
                    await duplicateProject(proj.id);
                    await onProjectsChanged();
                    onToast('success', lang === 'ar' ? `تم نسخ مشروع "${proj.name}".` : `${proj.name} duplicated.`);
                  }}
                  onBackup={() => handleBackupCapture(proj as ProjectRecord)}
                  onRequestDelete={() => setDeleteTarget({ id: proj.id, name: proj.name, type: 'capture' })}
                />
              ) : (
                <TemplateProjectCard
                  key={(proj as TemplateProjectRecord).projectId}
                  project={proj as TemplateProjectRecord}
                  lang={lang}
                  constrainSingle={isSingleProject}
                  onOpen={() => onOpenTemplateProject((proj as TemplateProjectRecord).projectId)}
                  onRename={async (newName) => {
                    const tproj = proj as TemplateProjectRecord;
                    await saveTemplateProject({ ...tproj, name: newName }, []);
                    await onProjectsChanged();
                  }}
                  onDuplicate={async () => {
                    const tproj = proj as TemplateProjectRecord;
                    await duplicateTemplateProject(tproj.projectId);
                    await onProjectsChanged();
                    onToast('success', lang === 'ar' ? `تم نسخ قالب "${proj.name}".` : `${proj.name} duplicated.`);
                  }}
                  onBackup={() => handleBackupTemplate(proj as TemplateProjectRecord)}
                  onRequestDelete={() =>
                    setDeleteTarget({ id: (proj as TemplateProjectRecord).projectId, name: proj.name, type: 'template' })
                  }
                />
              )
            )}
          </section>
        )}
      </div>

      {/* Secondary Storage Summary Strip */}
      {storageSummary && (
        <aside
          aria-label={dict.storageLabel}
          className="mt-auto rounded-xl border border-[hsla(var(--border),0.6)] bg-[hsla(var(--card),0.55)] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[hsl(var(--muted-foreground))]"
        >
          <div className="tabular-nums flex items-center gap-2 shrink-0">
            <HardDrive className="w-3.5 h-3.5 text-[hsl(var(--primary))] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-[hsl(var(--foreground))]">{dict.storageLabel}:</span>
            <bdi dir="ltr">{fmtBytes(storageSummary.appBytes)}</bdi>
            {storageSummary.quotaBytes > 0 && (
              <>
                <span aria-hidden="true">/</span>
                <bdi dir="ltr">{fmtBytes(storageSummary.quotaBytes)}</bdi>
              </>
            )}
            <span aria-hidden="true">·</span>
            <bdi dir="ltr">{storageSummary.backend}</bdi>
          </div>
          <p className="leading-relaxed">{dict.storageNote}</p>
        </aside>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[hsl(var(--card-foreground))]">
                {dict.deleteConfirmTitle}: {deleteTarget.name}
              </h2>
              <button type="button" onClick={() => setDeleteTarget(null)} aria-label={dict.cancel} className="w-8 h-8 icon-btn">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[hsl(var(--muted-foreground))] leading-relaxed">{dict.deleteConfirmBody}</p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="btn-secondary h-10 px-4 text-sm">
                {dict.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { id, type } = deleteTarget;
                  setDeleteTarget(null);
                  if (type === 'capture') {
                    await deleteProjectCascade(id);
                  } else {
                    await deleteTemplateProject(id);
                  }
                  await onProjectsChanged();
                  onToast('info', lang === 'ar' ? 'تم حذف المشروع.' : 'Project deleted.');
                }}
                className="h-10 px-5 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition-colors shadow-sm cursor-pointer"
              >
                {dict.confirmDelete}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
