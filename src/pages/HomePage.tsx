import React, { useMemo, useState } from 'react';
import { Copy, Download, FolderOpen, Layers, Moon, Plus, Search, Sparkles, Sun, Trash2, Upload, X } from 'lucide-react';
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

const CaptureProjectCard: React.FC<{
  project: ProjectRecord;
  lang: Language;
  onOpen: () => void;
  onRename: (newName: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onBackup: () => Promise<void>;
  onRequestDelete: () => void;
}> = ({ project, lang, onOpen, onRename, onDuplicate, onBackup, onRequestDelete }) => {
  const dict = getDict(lang);
  const ov = project.frames.find((f) => f.role === 'overview');
  const thumbUrl = useBlobUrl(ov?.thumbKey ?? ov?.blobKey);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const closeupCount = project.frames.filter((f) => f.role === 'closeup' && !f.removed).length;
  const verifiedCount = project.frames.filter(
    (f) => f.role === 'closeup' && !f.removed && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
  ).length;

  const commitRename = async () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      await onRename(trimmed);
    }
    setRenaming(false);
  };

  return (
    <article className="card-surface card-glow rounded-2xl overflow-hidden flex flex-col group border border-[hsl(var(--border))]">
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[16/10] w-full bg-[hsl(var(--muted))] overflow-hidden text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))] cursor-pointer"
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={project.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[hsl(var(--muted-foreground))]">
            <Layers className="w-8 h-8" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-60 pointer-events-none" />
        <span className="absolute top-3 start-3 px-3 py-1 rounded-full bg-[hsl(var(--primary))] text-white text-[10px] font-bold shadow-md tracking-wide">
          {lang === 'ar' ? 'تصوير فائق التفاصيل' : 'Detailed Capture'}
        </span>
      </button>

      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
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
                onBlur={() => void commitRename()}
                autoFocus
                className="flex-1 rounded-xl border border-[hsl(var(--primary))] bg-[hsla(var(--muted),0.7)] px-3 py-1.5 text-sm font-semibold text-[hsl(var(--foreground))] outline-none"
              />
            </form>
          ) : (
            <h3 className="font-display text-base sm:text-lg font-bold text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--primary))] transition-colors truncate">
              {project.name}
            </h3>
          )}

          <p className="text-xs text-[hsl(var(--muted-foreground))] truncate tabular-nums flex items-center gap-1.5">
            <span className="font-medium text-[hsl(var(--foreground))]">{translateCategory(project.category, lang)}</span>
            <span>·</span>
            <span>{fmtNum(closeupCount)} {lang === 'ar' ? 'لقطة' : 'close-ups'}</span>
            {project.coverage && (
              <>
                <span>·</span>
                <span>{fmtPct(project.coverage.coveredFrac, 0)} {lang === 'ar' ? 'تغطية' : 'covered'}</span>
              </>
            )}
            {verifiedCount > 0 && (
              <>
                <span>·</span>
                <span className="text-emerald-500 font-semibold">{fmtNum(verifiedCount)} {dict.status_verified}</span>
              </>
            )}
          </p>
        </div>

        <div className="pt-3 border-t border-[hsla(var(--border),0.6)] flex items-center justify-between gap-2">
          <button type="button" onClick={onOpen} className="btn-primary px-4 py-2 text-xs whitespace-nowrap shadow-sm">
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{dict.openProject}</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setDraftName(project.name);
                setRenaming(true);
              }}
              title={dict.rename}
              className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] hover:bg-[hsla(var(--primary),0.1)] transition-colors cursor-pointer"
            >
              {dict.rename}
            </button>
            <button
              type="button"
              onClick={() => void onDuplicate()}
              title={dict.duplicate}
              className="w-8 h-8 icon-btn"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onBackup()}
              title={dict.exportBackup}
              className="w-8 h-8 icon-btn"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRequestDelete}
              title={dict.deleteLabel}
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[hsl(var(--muted-foreground))] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

const TemplateProjectCard: React.FC<{
  project: TemplateProjectRecord;
  lang: Language;
  onOpen: () => void;
  onRename: (newName: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onBackup: () => Promise<void>;
  onRequestDelete: () => void;
}> = ({ project, lang, onOpen, onRename, onDuplicate, onBackup, onRequestDelete }) => {
  const dict = getDict(lang);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const slotCount = project.slots.length;
  const filledCount = project.slots.filter((s) => s.assetId).length;

  const commitRename = async () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      await onRename(trimmed);
    }
    setRenaming(false);
  };

  return (
    <article className="card-surface card-glow rounded-2xl overflow-hidden flex flex-col group border border-[hsl(var(--border))]">
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[16/10] w-full bg-[#120d22] overflow-hidden text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--accent))] cursor-pointer flex items-center justify-center p-3"
      >
        <div
          className="h-full aspect-square max-w-full rounded-xl overflow-hidden bg-black/50 p-2 group-hover:scale-105 transition-transform shadow-inner"
          dangerouslySetInnerHTML={{
            __html: renderThumbnailSVGFromLayout(project.slots, project.textElements, project.swatchBar),
          }}
        />
        <span className="absolute top-3 start-3 px-3 py-1 rounded-full bg-[hsl(var(--accent))] text-white text-[10px] font-bold shadow-md tracking-wide">
          {lang === 'ar' ? 'مصمم القوالب' : 'Template Composer'}
        </span>
        {project.bgVideoAssetId && (
          <span className="absolute top-3 end-3 px-2.5 py-1 rounded-full bg-black/80 backdrop-blur-sm text-white text-[10px] font-mono shadow-md">
            🎬 Video
          </span>
        )}
      </button>

      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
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
                onBlur={() => void commitRename()}
                autoFocus
                className="flex-1 rounded-xl border border-[hsl(var(--accent))] bg-[hsla(var(--muted),0.7)] px-3 py-1.5 text-sm font-semibold text-[hsl(var(--foreground))] outline-none"
              />
            </form>
          ) : (
            <h3 className="font-display text-base sm:text-lg font-bold text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--accent))] transition-colors truncate">
              {project.name}
            </h3>
          )}

          <p className="text-xs text-[hsl(var(--muted-foreground))] truncate tabular-nums flex items-center gap-1.5">
            <span className="font-medium text-[hsl(var(--foreground))]">{project.canvas.ratio} ({project.canvas.width}×{project.canvas.height} px)</span>
            <span>·</span>
            <span>{filledCount}/{slotCount} {lang === 'ar' ? 'صور مشغولة' : 'slots filled'}</span>
          </p>
        </div>

        <div className="pt-3 border-t border-[hsla(var(--border),0.6)] flex items-center justify-between gap-2">
          <button type="button" onClick={onOpen} className="btn-primary px-4 py-2 text-xs whitespace-nowrap bg-gradient-to-r from-[hsl(var(--accent))] to-[hsl(var(--primary))] shadow-sm">
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{dict.openProject}</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setDraftName(project.name);
                setRenaming(true);
              }}
              title={dict.rename}
              className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--accent))] hover:bg-[hsla(var(--accent),0.1)] transition-colors cursor-pointer"
            >
              {dict.rename}
            </button>
            <button
              type="button"
              onClick={() => void onDuplicate()}
              title={dict.duplicate}
              className="w-8 h-8 icon-btn"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onBackup()}
              title={dict.exportBackup}
              className="w-8 h-8 icon-btn"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRequestDelete}
              title={dict.deleteLabel}
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[hsl(var(--muted-foreground))] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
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

  return (
    <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-8 max-w-7xl w-full mx-auto space-y-8">
      {/* Cinematic Header & Quick Preferences Section */}
      <section className="glass rounded-3xl p-6 sm:p-8 border border-[hsla(var(--border),0.6)] shadow-card flex flex-col md:flex-row md:items-center justify-between gap-6 relative overflow-hidden">
        <div className="absolute -top-24 -end-24 w-64 h-64 bg-gradient-to-br from-[hsla(var(--primary),0.15)] to-[hsla(var(--accent),0.15)] rounded-full blur-3xl pointer-events-none" />
        
        <div className="space-y-1.5 z-10 max-w-xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[hsl(var(--foreground))]">
            {lang === 'ar' ? 'مشاريعي' : 'My Projects'}
          </h1>
          <p className="font-body text-xs sm:text-sm text-[hsl(var(--muted-foreground))] leading-relaxed">
            {lang === 'ar' ? 'إدارة مشاريع التصوير فائق التفاصيل وقوالب الكتالوجات الاحترافية' : 'Manage capture projects, high-resolution optical studies, and template catalogs.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 z-10">
          <button type="button" onClick={onToggleLang} className="btn-secondary px-3.5 py-2 text-xs whitespace-nowrap shadow-xs">
            {lang === 'en' ? 'العربية (RTL)' : 'English (LTR)'}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? dict.themeLight : dict.themeDark}
            className="btn-secondary px-3.5 py-2 text-xs whitespace-nowrap shadow-xs"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[hsl(var(--accent))]" /> : <Moon className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />}
            <span>{theme === 'dark' ? dict.themeLight : dict.themeDark}</span>
          </button>
          <PWAInstallButton lang={lang} />
          <label className="btn-secondary px-3.5 py-2 text-xs whitespace-nowrap cursor-pointer shadow-xs">
            <Upload className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
            <span>{lang === 'ar' ? 'استيراد مشروع / قالب' : 'Import Project'}</span>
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
        </div>
      </section>

      {/* Consolidated Management Toolbar */}
      {totalCount > 0 && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[hsla(var(--card),0.6)] p-3.5 rounded-2xl border border-[hsl(var(--border))] backdrop-blur-sm shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[hsl(var(--muted-foreground))] absolute start-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={dict.searchProjects}
              aria-label={dict.searchProjects}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] ps-10 pe-4 py-2 text-sm text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))] focus:border-[hsl(var(--primary))] focus:outline-none focus:ring-2 focus:ring-[hsla(var(--primary),0.2)] transition-all shadow-inner"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={() => void onCreateDemoProject()} className="btn-secondary px-4 py-2 text-xs whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
              <span>{dict.loadSampleSet}</span>
            </button>

            <select
              aria-label="Sort projects"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'updated' | 'name')}
              className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-4 py-2 text-xs font-medium focus:border-[hsl(var(--primary))] focus:outline-none shadow-xs"
            >
              <option value="updated">{dict.sortUpdated}</option>
              <option value="name">{dict.sortName}</option>
            </select>
          </div>
        </section>
      )}

      {/* Projects Grid or Empty State */}
      {totalCount === 0 ? (
        <section className="gradient-border max-w-xl mx-auto shadow-elevated my-12">
          <div className="bg-[hsl(var(--card))] rounded-[calc(1.5rem-2px)] p-8 sm:p-12 text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl gradient-bg text-white flex items-center justify-center mx-auto shadow-glow">
              <Layers className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[hsl(var(--card-foreground))]">
                {dict.emptyProjectsTitle}
              </h2>
              <p className="font-body text-sm sm:text-base text-[hsl(var(--muted-foreground))] leading-relaxed max-w-md mx-auto">
                {dict.emptyProjectsBody}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button type="button" onClick={onOpenNewDialog} className="btn-primary px-6 py-3 text-sm shadow-md">
                <Plus className="w-4 h-4" />
                <span>{dict.createFirstProject}</span>
              </button>
              <button type="button" onClick={() => void onCreateDemoProject()} className="btn-secondary px-6 py-3 text-sm">
                <Sparkles className="w-4 h-4 text-[hsl(var(--primary))]" />
                <span>{dict.loadSampleProject}</span>
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {combinedProjects.map((proj) =>
            proj.type === 'capture' ? (
              <CaptureProjectCard
                key={proj.id}
                project={proj as ProjectRecord}
                lang={lang}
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
                onRequestDelete={() => setDeleteTarget({ id: (proj as TemplateProjectRecord).projectId, name: proj.name, type: 'template' })}
              />
            )
          )}
        </section>
      )}

      {/* Storage Summary & Footer info */}
      {storageSummary && (
        <footer className="pt-6 border-t border-[hsla(var(--border),0.6)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[hsl(var(--muted-foreground))] pb-2">
          <div className="tabular-nums flex items-center gap-2">
            <span className="font-semibold text-[hsl(var(--foreground))]">{dict.storageLabel}:</span>
            <bdi dir="ltr">{fmtBytes(storageSummary.appBytes)}</bdi>
            {storageSummary.quotaBytes > 0 && (
              <>
                <span>/</span>
                <bdi dir="ltr">{fmtBytes(storageSummary.quotaBytes)}</bdi>
              </>
            )}
            <span>·</span>
            <bdi dir="ltr">{storageSummary.backend}</bdi>
          </div>
          <p className="max-w-xl">{dict.storageNote}</p>
        </footer>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated">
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
              <button type="button" onClick={() => setDeleteTarget(null)} className="btn-secondary px-4 py-2 text-sm">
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
                className="px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition-colors shadow-sm cursor-pointer"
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
