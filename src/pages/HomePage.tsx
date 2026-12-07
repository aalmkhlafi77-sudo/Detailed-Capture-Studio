import React, { useMemo, useState } from 'react';
import { Copy, Download, FolderOpen, Layers, Moon, Plus, Search, Sparkles, Sun, Trash2, Upload, X } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAComponents';
import { exportProjectArchiveZip, importProjectArchiveZip } from '../engine/archive';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { fmtBytes, fmtNum, fmtPct, getDict, translateCategory } from '../i18n/translations';
import { deleteProjectCascade, duplicateProject, saveProject, type StorageSummary } from '../storage/projectDb';
import type { Language, ProjectRecord, ThemeMode } from '../types/project';

interface HomePageProps {
  lang: Language;
  theme: ThemeMode;
  projects: ProjectRecord[];
  storageSummary: StorageSummary | null;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onOpenNewDialog: () => void;
  onCreateDemoProject: () => Promise<void>;
  onOpenProject: (id: string) => void;
  onProjectsChanged: () => Promise<void>;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
}

const ProjectCard: React.FC<{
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
    <article className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] overflow-hidden flex flex-col">
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[16/10] w-full bg-slate-100 dark:bg-[#090d16] overflow-hidden text-start group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={project.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400">
            <Layers className="w-8 h-8" />
          </div>
        )}
      </button>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitRename();
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => void commitRename()}
                autoFocus
                className="flex-1 rounded border border-sky-500 bg-slate-50 dark:bg-[#090d16] px-2 py-1 text-sm font-semibold"
              />
            </form>
          ) : (
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {project.name}
            </h3>
          )}

          <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
            <span>{translateCategory(project.category, lang)}</span>
            <span aria-hidden="true"> · </span>
            <span>{fmtNum(closeupCount)} {lang === 'ar' ? 'لقطة' : 'close-ups'}</span>
            {project.coverage && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{fmtPct(project.coverage.coveredFrac, 0)} {lang === 'ar' ? 'تغطية' : 'covered'}</span>
              </>
            )}
            {verifiedCount > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{fmtNum(verifiedCount)} {dict.status_verified}</span>
              </>
            )}
          </p>

          {project.description && (
            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
              {project.description}
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
          >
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
              aria-label={`${dict.rename} '${project.name}'`}
              title={dict.rename}
              className="p-1.5 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dict.rename}
            </button>
            <button
              type="button"
              onClick={() => void onDuplicate()}
              aria-label={`${dict.duplicate} '${project.name}'`}
              title={dict.duplicate}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onBackup()}
              aria-label={`${dict.exportBackup} '${project.name}'`}
              title={dict.exportBackup}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRequestDelete}
              aria-label={`${dict.deleteLabel} '${project.name}'`}
              title={dict.deleteLabel}
              className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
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
  storageSummary,
  onToggleLang,
  onToggleTheme,
  onOpenNewDialog,
  onCreateDemoProject,
  onOpenProject,
  onProjectsChanged,
  onToast,
}) => {
  const dict = getDict(lang);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'frames'>('updated');
  const [deleteTarget, setDeleteTarget] = useState<ProjectRecord | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [archiveImport, setArchiveImport] = useState<AbortController | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        translateCategory(p.category, lang).toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'frames') return b.frames.length - a.frames.length;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, query, sortBy, lang]);

  const handleImportDcap = async (file?: File) => {
    if (!file || archiveImport) return;
    const controller = new AbortController();
    setArchiveImport(controller);
    setBusyAction(true);
    try {
      const imported = await importProjectArchiveZip(file, controller.signal);
      await onProjectsChanged();
      onToast('success', lang === 'ar' ? `تم استيراد ${imported.name}.` : `${imported.name} imported.`);
      onOpenProject(imported.id);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onToast('info', lang === 'ar' ? 'أُلغي استيراد النسخة الاحتياطية.' : 'Backup import cancelled.');
      } else {
        onToast('error', err instanceof Error ? err.message : lang === 'ar' ? 'فشل استيراد الأرشيف.' : 'Failed to import archive.');
      }
    } finally {
      setArchiveImport(null);
      setBusyAction(false);
    }
  };

  const handleBackup = async (proj: ProjectRecord) => {
    try {
      const blob = await exportProjectArchiveZip(proj);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${proj.name.replace(/\s+/g, '_')}.dcap.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        'success',
        lang === 'ar' ? `تم تنزيل النسخة الاحتياطية ${proj.name}.dcap.zip` : `${proj.name}.dcap.zip downloaded.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : lang === 'ar' ? 'فشل تصدير النسخة الاحتياطية.' : 'Backup export failed.');
    }
  };

  return (
    <main className="flex-1 overflow-y-auto px-4 lg:px-8 py-6 max-w-7xl w-full mx-auto space-y-6">
      {/* Studio Sub-Header & Controls */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            {dict.appName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {dict.appTagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleLang}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {lang === 'en' ? 'العربية (RTL)' : 'English (LTR)'}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? dict.themeLight : dict.themeDark}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? dict.themeLight : dict.themeDark}</span>
          </button>
          <PWAInstallButton lang={lang} />
          <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" />
            <span>{dict.importBackup}</span>
            <input
              type="file"
              accept=".zip,.dcap.zip,application/zip"
              className="sr-only"
              disabled={busyAction}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                void handleImportDcap(file);
              }}
            />
          </label>
          {archiveImport && (
            <button
              type="button"
              onClick={() => archiveImport.abort()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              <X className="w-3.5 h-3.5" />
              {dict.cancel}
            </button>
          )}
        </div>
      </section>

      {/* Search & Sort Bar */}
      {projects.length > 0 && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={dict.searchProjects}
              aria-label={dict.searchProjects}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1623] ps-9 pe-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void onCreateDemoProject()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-500" />
              <span>{dict.loadSampleSet}</span>
            </button>

            <select
              aria-label={lang === 'ar' ? 'ترتيب المشاريع' : 'Sort projects'}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'frames')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1623] px-3 py-2 text-xs font-medium"
            >
              <option value="updated">{dict.sortUpdated}</option>
              <option value="name">{dict.sortName}</option>
              <option value="frames">{dict.sortFrames}</option>
            </select>
          </div>
        </section>
      )}

      {/* Projects Grid or Empty State */}
      {projects.length === 0 ? (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-5">
          <div className="w-12 h-12 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {dict.emptyProjectsTitle}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {dict.emptyProjectsBody}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenNewDialog}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] text-white px-4 py-2.5 text-sm font-semibold transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{dict.createFirstProject}</span>
            </button>
            <button
              type="button"
              onClick={() => void onCreateDemoProject()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-sky-500" />
              <span>{dict.loadSampleProject}</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((proj) => (
            <ProjectCard
              key={proj.id}
              project={proj}
              lang={lang}
              onOpen={() => onOpenProject(proj.id)}
              onRename={async (newName) => {
                await saveProject({ ...proj, name: newName });
                await onProjectsChanged();
              }}
              onDuplicate={async () => {
                await duplicateProject(proj.id);
                await onProjectsChanged();
                onToast('success', lang === 'ar' ? `تم نسخ مشروع "${proj.name}".` : `${proj.name} duplicated.`);
              }}
              onBackup={() => handleBackup(proj)}
              onRequestDelete={() => setDeleteTarget(proj)}
            />
          ))}
        </section>
      )}

      {/* Storage Usage Footer */}
      {storageSummary && (
        <footer className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="tabular-nums">
            <span className="font-medium text-slate-700 dark:text-slate-300">{dict.storageLabel}:</span>{' '}
            <bdi dir="ltr">{fmtBytes(storageSummary.appBytes)}</bdi>
            {storageSummary.quotaBytes > 0 && (
              <>
                {' / '}
                <bdi dir="ltr">{fmtBytes(storageSummary.quotaBytes)}</bdi>
              </>
            )}
            <span aria-hidden="true"> · </span>
            <bdi dir="ltr">{storageSummary.backend}</bdi>
          </div>
          <p>{dict.storageNote}</p>
        </footer>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {dict.deleteConfirmTitle}: {deleteTarget.name}
              </h2>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                aria-label={dict.cancel}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">{dict.deleteConfirmBody}</p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                {dict.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = deleteTarget.id;
                  setDeleteTarget(null);
                  await deleteProjectCascade(id);
                  await onProjectsChanged();
                  onToast('info', lang === 'ar' ? 'تم حذف المشروع.' : 'Project deleted.');
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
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
