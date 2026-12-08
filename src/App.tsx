import { useCallback, useEffect, useState } from 'react';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { DesignerSignature } from './components/DesignerSignature';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, UpdatePromptBanner } from './components/PWAComponents';
import { ToastHub, type ToastMessage } from './components/ToastHub';
import { TopBar } from './components/TopBar';
import { NewProjectDialog } from './features/projects/NewProjectDialog';
import { NewProjectChooserDialog } from './features/projects/NewProjectChooserDialog';
import { TemplateComposerWorkspace } from './features/template-composer/TemplateComposerWorkspace';
import {
  listTemplateProjects,
  getTemplateProject,
  importProjectJSON,
  saveTemplateProject,
} from './features/template-composer/storage/templateProjectStorage';
import { getDict } from './i18n/translations';
import { HomePage } from './pages/HomePage';
import { SettingsDialog } from './pages/SettingsDialog';
import { WorkspacePage } from './pages/WorkspacePage';
import {
  DEFAULT_APP_SETTINGS,
  defaultFusionSettings,
  getProject,
  getStorageSummary,
  listProjects,
  loadSettings,
  saveProject,
  saveSettings,
  type StorageSummary,
} from './storage/projectDb';
import type { AppSettings, FrameRecord, ProjectRecord } from './types/project';
import type { TemplateProjectRecord } from './features/template-composer/types/template';
import { ingestFrameFile } from './utils/frameImport';
import { generateSampleDataset } from './utils/sampleGenerator';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [templateProjects, setTemplateProjects] = useState<TemplateProjectRecord[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [activeTemplateProject, setActiveTemplateProject] = useState<TemplateProjectRecord | null>(null);
  const [route, setRoute] = useState<'home' | 'workspace' | 'template-workspace' | 'settings'>('home');
  const [newChooserOpen, setNewChooserOpen] = useState(false);
  const [newCaptureOpen, setNewCaptureOpen] = useState(false);
  const [exportSignal, setExportSignal] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageSummary | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);

  const addToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 5500);
  }, []);

  const refreshData = useCallback(async () => {
    const [plist, tlist, summary] = await Promise.all([listProjects(), listTemplateProjects(), getStorageSummary()]);
    setProjects(plist);
    setTemplateProjects(tlist);
    setStorageSummary(summary);
  }, []);

  const syncUrlProject = useCallback((projectId: string | null, isTemplate = false) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('project');
      url.searchParams.delete('tplProject');
      if (projectId) {
        if (isTemplate) {
          url.searchParams.set('tplProject', projectId);
        } else {
          url.searchParams.set('project', projectId);
        }
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const loadedSettings = await loadSettings();
      setSettings(loadedSettings);
      await refreshData();
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('project');
      const tpid = params.get('tplProject');
      if (pid) {
        const found = await getProject(pid);
        if (found) {
          setActiveProject(found);
          setRoute('workspace');
        } else {
          syncUrlProject(null);
        }
      } else if (tpid) {
        const found = await getTemplateProject(tpid);
        if (found) {
          setActiveTemplateProject(found);
          setRoute('template-workspace');
        } else {
          syncUrlProject(null);
        }
      }
    })();
  }, [refreshData, syncUrlProject]);

  useEffect(() => {
    const html = document.documentElement;
    html.lang = settings.language;
    html.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
    if (settings.theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
  }, [settings.language, settings.theme]);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleCreateDemoProject = async () => {
    try {
      const { overview, closeups } = await generateSampleDataset(true);
      const projId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const frames: FrameRecord[] = [];
      const ovRes = await ingestFrameFile(projId, overview, 'overview', undefined, settings.language);
      frames.push(ovRes.frame);
      for (const cf of closeups) {
        const cr = await ingestFrameFile(projId, cf, 'closeup', undefined, settings.language);
        frames.push(cr.frame);
      }

      const demo: ProjectRecord = {
        id: projId,
        name: settings.language === 'ar' ? 'سجادة قاشقاي التراثية (عينة)' : 'Qashqai Tapestry Study (Demo)',
        description:
          settings.language === 'ar'
            ? 'عينة متعددة الدقة تتضمن صورة شاملة و 3 لقطات قريبة دقيقة ولقطة ضبابية لاختبار الرفض التلقائي.'
            : 'Multi-resolution sample set: overview + 3 true 2.5x close-ups + 1 blurry test shot + intentional gap.',
        category: 'carpet',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'draft',
        frames,
        edits: {
          rot90: 0,
          flipH: false,
          flipV: false,
          angle: 0,
          color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
          overrides: [],
        },
        calibration: {
          x1: ovRes.frame.meta.width * 0.09,
          y1: ovRes.frame.meta.height * 0.11,
          x2: ovRes.frame.meta.width * 0.27,
          y2: ovRes.frame.meta.height * 0.11,
          length: 10,
          unit: 'cm',
        },
        measurements: [],
        referencePoints: [],
        settings: defaultFusionSettings(settings),
        storageBytes: 0,
        workflow: {
          mode: 'guided',
          activeStage: 'register',
          coverageAccepted: false,
        },
      };
      const saved = await saveProject(demo);
      await refreshData();
      setActiveProject(saved);
      syncUrlProject(saved.id, false);
      setRoute('workspace');
      addToast('success', settings.language === 'ar' ? 'تم إنشاء المشروع التجريبي بنجاح.' : 'Demo project created with sample frames.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to create sample project.');
    }
  };

  const dict = getDict(settings.language);
  const primaryLabel =
    route === 'workspace' && activeProject
      ? dict.exportAction
      : route === 'template-workspace'
      ? dict.exportAction
      : dict.newProject;

  return (
    <ErrorBoundary>
      <div className="min-h-screen h-screen flex flex-col bg-[hsl(var(--background))] text-[hsl(var(--foreground))] overflow-hidden relative">
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
          <div className="absolute inset-0 bg-gradient-to-br from-[hsla(var(--lavender-light),0.16)] via-transparent to-[hsla(var(--peach-light),0.14)] dark:from-[hsla(var(--lavender-light),0.12)] dark:to-[hsla(var(--peach-light),0.08)]" />
          <div className="absolute -top-24 -end-24 w-96 h-96 rounded-full bg-gradient-to-r from-[hsla(var(--primary),0.16)] to-[hsla(var(--accent),0.16)] blur-3xl animate-float" />
          <div className="absolute -bottom-24 -start-24 w-80 h-80 rounded-full bg-gradient-to-r from-[hsla(var(--secondary),0.14)] to-[hsla(var(--mint),0.14)] blur-3xl animate-float-delayed" />
        </div>

        <div className="relative z-10 flex-1 flex flex-col min-h-0">
          <TopBar
            lang={settings.language}
            activeRoute={route === 'template-workspace' ? 'home' : route}
            onGoHome={() => {
              setRoute('home');
              syncUrlProject(null);
              void refreshData();
            }}
            onOpenSettings={() => {
              setRoute('settings');
              syncUrlProject(null);
            }}
            onPrimaryAction={() => {
              if (route === 'workspace' && activeProject) {
                setExportSignal((n) => n + 1);
              } else if (route === 'template-workspace') {
                setExportSignal((n) => n + 1);
              } else {
                setNewChooserOpen(true);
              }
            }}
            primaryLabel={primaryLabel}
          />

          {route === 'home' && (
            <HomePage
              lang={settings.language}
              theme={settings.theme}
              projects={projects}
              templateProjects={templateProjects}
              storageSummary={storageSummary}
              onToggleLang={() =>
                void handleUpdateSettings({
                  ...settings,
                  language: settings.language === 'en' ? 'ar' : 'en',
                })
              }
              onToggleTheme={() =>
                void handleUpdateSettings({
                  ...settings,
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              onOpenNewDialog={() => setNewChooserOpen(true)}
              onCreateDemoProject={handleCreateDemoProject}
              onOpenProject={(id) => {
                void getProject(id).then((proj) => {
                  if (proj) {
                    setActiveProject(proj);
                    syncUrlProject(proj.id, false);
                    setRoute('workspace');
                  }
                });
              }}
              onOpenTemplateProject={(id) => {
                void getTemplateProject(id).then((tproj) => {
                  if (tproj) {
                    setActiveTemplateProject(tproj);
                    syncUrlProject(tproj.projectId, true);
                    setRoute('template-workspace');
                  }
                });
              }}
              onProjectsChanged={refreshData}
              onToast={addToast}
            />
          )}

          {route === 'workspace' && activeProject && (
            <WorkspacePage
              lang={settings.language}
              appSettings={settings}
              project={activeProject}
              exportSignal={exportSignal}
              onProjectUpdated={(updated) => {
                setActiveProject(updated);
                void refreshData();
              }}
              onBack={() => {
                setRoute('home');
                syncUrlProject(null);
                void refreshData();
              }}
              onToast={addToast}
            />
          )}

          {route === 'template-workspace' && (
            <TemplateComposerWorkspace
              lang={settings.language}
              initialProjectId={activeTemplateProject?.projectId}
              onGoHome={() => {
                setRoute('home');
                syncUrlProject(null);
                void refreshData();
              }}
              onToast={addToast}
            />
          )}

          {route === 'settings' && (
            <SettingsDialog
              settings={settings}
              storageSummary={storageSummary}
              onUpdate={handleUpdateSettings}
              onRefreshStorage={refreshData}
              onBack={() => setRoute('home')}
              onToast={addToast}
              onOpenDiagnostic={() => setDiagnosticOpen(true)}
            />
          )}

          <DesignerSignature />

          <DiagnosticPanel open={diagnosticOpen} onClose={() => setDiagnosticOpen(false)} />

          <NewProjectChooserDialog
            open={newChooserOpen}
            lang={settings.language}
            onClose={() => setNewChooserOpen(false)}
            onSelectCapture={() => {
              setNewChooserOpen(false);
              setNewCaptureOpen(true);
            }}
            onSelectTemplate={() => {
              setNewChooserOpen(false);
              setActiveTemplateProject(null);
              setRoute('template-workspace');
            }}
          />

          {newCaptureOpen && (
            <NewProjectDialog
              open={newCaptureOpen}
              lang={settings.language}
              appSettings={settings}
              onClose={() => setNewCaptureOpen(false)}
              onCreated={(proj) => {
                setNewCaptureOpen(false);
                setActiveProject(proj);
                syncUrlProject(proj.id, false);
                setRoute('workspace');
                void refreshData();
              }}
              onError={(msg) => addToast('error', msg)}
            />
          )}

          <OfflineIndicator lang={settings.language} />
          <UpdatePromptBanner lang={settings.language} />
          <ToastHub toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
        </div>
      </div>
    </ErrorBoundary>
  );
}
