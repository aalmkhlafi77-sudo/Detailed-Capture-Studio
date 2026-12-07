import { useCallback, useEffect, useState } from 'react';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { DesignerSignature } from './components/DesignerSignature';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, UpdatePromptBanner } from './components/PWAComponents';
import { ToastHub, type ToastMessage } from './components/ToastHub';
import { TopBar } from './components/TopBar';
import { NewProjectDialog } from './features/projects/NewProjectDialog';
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
import { ingestFrameFile } from './utils/frameImport';
import { generateSampleDataset } from './utils/sampleGenerator';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [route, setRoute] = useState<'home' | 'workspace' | 'settings'>('home');
  const [newDialogOpen, setNewDialogOpen] = useState(false);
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
    const [list, summary] = await Promise.all([listProjects(), getStorageSummary()]);
    setProjects(list);
    setStorageSummary(summary);
  }, []);

  const syncUrlProject = useCallback((projectId: string | null) => {
    try {
      const url = new URL(window.location.href);
      if (projectId) {
        url.searchParams.set('project', projectId);
      } else {
        url.searchParams.delete('project');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore if environment forbids replaceState
    }
  }, []);

  // Load persisted settings, projects & honor ?autostart=1 or ?project=<id>
  useEffect(() => {
    void (async () => {
      const loadedSettings = await loadSettings();
      setSettings(loadedSettings);
      await refreshData();
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('project');
      if (pid) {
        const found = await getProject(pid);
        if (found) {
          setActiveProject(found);
          setRoute('workspace');
        } else {
          syncUrlProject(null);
        }
      } else if (params.get('autostart') === '1') {
        const list = await listProjects();
        if (list.length > 0) {
          setActiveProject(list[0]);
          setRoute('workspace');
        }
      }
    })();
  }, [refreshData, syncUrlProject]);

  // Apply RTL/LTR & Light/Dark class to documentElement cleanly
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
      syncUrlProject(saved.id);
      setRoute('workspace');
      addToast('success', settings.language === 'ar' ? 'تم إنشاء المشروع التجريبي بنجاح.' : 'Demo project created with sample frames.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to create sample project.');
    }
  };

  const dict = getDict(settings.language);
  const primaryLabel = route === 'workspace' && activeProject ? dict.exportAction : dict.newProject;

  return (
    <ErrorBoundary>
      <div className="min-h-screen h-screen flex flex-col bg-[hsl(var(--background))] text-[hsl(var(--foreground))] overflow-hidden relative">
        {/* Subtle VELORA atmospheric backdrop wash & floating gradient orbs */}
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
          <div className="absolute inset-0 bg-gradient-to-br from-[hsla(var(--lavender-light),0.16)] via-transparent to-[hsla(var(--peach-light),0.14)] dark:from-[hsla(var(--lavender-light),0.12)] dark:to-[hsla(var(--peach-light),0.08)]" />
          <div className="absolute -top-24 -end-24 w-96 h-96 rounded-full bg-gradient-to-r from-[hsla(var(--primary),0.16)] to-[hsla(var(--accent),0.16)] blur-3xl animate-float" />
          <div className="absolute -bottom-24 -start-24 w-80 h-80 rounded-full bg-gradient-to-r from-[hsla(var(--secondary),0.14)] to-[hsla(var(--mint),0.14)] blur-3xl animate-float-delayed" />
        </div>

        <div className="relative z-10 flex-1 flex flex-col min-h-0">
        <TopBar
          lang={settings.language}
          activeRoute={route}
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
            } else {
              setNewDialogOpen(true);
            }
          }}
          primaryLabel={primaryLabel}
        />

        {route === 'home' && (
          <HomePage
            lang={settings.language}
            theme={settings.theme}
            projects={projects}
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
            onOpenNewDialog={() => setNewDialogOpen(true)}
            onCreateDemoProject={handleCreateDemoProject}
            onOpenProject={(id) => {
              void getProject(id).then((proj) => {
                if (proj) {
                  setActiveProject(proj);
                  syncUrlProject(proj.id);
                  setRoute('workspace');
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

        <DiagnosticPanel
          open={diagnosticOpen}
          onClose={() => setDiagnosticOpen(false)}
        />

        {newDialogOpen && (
          <NewProjectDialog
            open={newDialogOpen}
            lang={settings.language}
            appSettings={settings}
            onClose={() => setNewDialogOpen(false)}
            onCreated={(proj) => {
              setNewDialogOpen(false);
              setActiveProject(proj);
              syncUrlProject(proj.id);
              setRoute('workspace');
              void refreshData();
            }}
            onError={(msg) => addToast('error', msg)}
          />
        )}

        <OfflineIndicator lang={settings.language} />
        <UpdatePromptBanner lang={settings.language} />
        <ToastHub
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))}
        />
        </div>
      </div>
    </ErrorBoundary>
  );
}
