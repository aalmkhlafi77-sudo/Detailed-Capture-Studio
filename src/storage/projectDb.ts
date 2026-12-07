// IndexedDB project metadata, settings, undo/redo history, atomic fusion commits & quota checks.
import { DEFAULT_PROJECT_EDITS } from '../engine/edits';
import type {
  AppSettings,
  FrameRecord,
  FusionManifest,
  FusionSettings,
  ProjectEdits,
  ProjectRecord,
  SourceOverride,
} from '../types/project';
import { deletePrefix, isOpfsAvailable, listStorageEntries, putBlob } from './opfs';

const DB_NAME = 'detailed-capture-studio-db';
const DB_VER = 1;
const STORE_PROJECTS = 'projects';
const STORE_SETTINGS = 'settings';
const STORE_HISTORY = 'history';
const MAX_HISTORY_SNAPSHOTS = 20;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  defaultPreset: 'balanced',
  defaultTileSize: 512,
  previewQuality: 'high',
  autosave: true,
  defaultExportFormat: 'png',
  defaultExportQuality: 0.92,
  defaultUnit: 'mm',
  stripExifOnExport: false,
};

export function defaultFusionSettings(app?: AppSettings): FusionSettings {
  const preset = app?.defaultPreset ?? 'balanced';
  const tileSize = app?.defaultTileSize ?? 512;
  const maxScale = preset === 'low_memory' ? 4 : preset === 'high_performance' ? 8 : 6;
  const maxOutputMP = preset === 'low_memory' ? 24 : preset === 'high_performance' ? 96 : 64;
  return {
    preset,
    tileSize,
    concurrency: preset === 'low_memory' ? 1 : preset === 'high_performance' ? 4 : 2,
    maxScale,
    maxOutputMP,
    previewQuality: app?.previewQuality ?? 'high',
  };
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new DOMException('IndexedDB is unavailable in this environment', 'SecurityError'));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(DB_NAME, DB_VER);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_HISTORY)) {
          db.createObjectStore(STORE_HISTORY, { keyPath: 'projectId' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onblocked = () => {
        reject(new DOMException('Project database open blocked', 'AbortError'));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to open project database'));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const db = await openDb();
    const saved = await new Promise<Partial<AppSettings> | null>((resolve) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get('app_settings');
      req.onsuccess = () => resolve((req.result as { value?: Partial<AppSettings> } | undefined)?.value ?? null);
      req.onerror = () => resolve(null);
    });
    return { ...DEFAULT_APP_SETTINGS, ...(saved ?? {}) };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put({ key: 'app_settings', value: settings });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save settings'));
  });
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await openDb();
  const rows = await new Promise<ProjectRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => resolve((req.result as ProjectRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to list projects'));
  });
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<ProjectRecord | null> {
  const db = await openDb();
  return new Promise<ProjectRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve((req.result as ProjectRecord) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Failed to load project'));
  });
}

export function computeInputHash(
  frames: readonly FrameRecord[],
  overrides: readonly SourceOverride[],
  settings: FusionSettings
): string {
  const payload = {
    frames: frames
      .filter((f) => !f.removed && f.included)
      .map((f) => ({
        id: f.id,
        role: f.role,
        blobKey: f.blobKey,
        status: f.reg?.status ?? 'pending',
        H: f.reg?.H?.map((n) => Math.round(n * 1e5)) ?? [],
        forceAccept: !!f.forceAccept,
      })),
    overrides: overrides.map((o) => ({
      frameId: o.frameId,
      x: Math.round(o.x),
      y: Math.round(o.y),
      r: Math.round(o.r),
      mode: o.mode,
    })),
    preset: settings.preset,
    tileSize: settings.tileSize,
    maxScale: settings.maxScale,
    maxOutputMP: settings.maxOutputMP,
  };
  const str = JSON.stringify(payload);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export async function saveProject(project: ProjectRecord, signal?: AbortSignal): Promise<ProjectRecord> {
  signal?.throwIfAborted();
  let storageBytes = project.storageBytes ?? 0;
  try {
    const entries = await listStorageEntries(`projects/${project.id}`);
    storageBytes = entries.reduce((acc, e) => acc + e.size, 0);
  } catch {
    // Keep prior byte estimate if storage enumeration fails on restricted WebView
  }
  const currentHash = computeInputHash(project.frames, project.edits.overrides, project.settings);
  const updatedResult = project.result
    ? { ...project.result, stale: project.result.inputHash !== currentHash }
    : undefined;

  const toStore: ProjectRecord = {
    ...project,
    storageBytes,
    result: updatedResult,
    updatedAt: new Date().toISOString(),
  };

  const db = await openDb();
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const req = tx.objectStore(STORE_PROJECTS).put(toStore);
    const abort = () => {
      try { tx.abort(); } catch { /* The transaction has already settled. */ }
    };
    signal?.addEventListener('abort', abort, { once: true });
    req.onerror = () => {
      signal?.removeEventListener('abort', abort);
      reject(req.error ?? new Error('Failed to write project record'));
    };
    tx.oncomplete = () => {
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    tx.onerror = () => {
      signal?.removeEventListener('abort', abort);
      reject(tx.error ?? new Error('Failed to save project'));
    };
    tx.onabort = () => {
      signal?.removeEventListener('abort', abort);
      reject(signal?.aborted ? signal.reason : tx.error ?? new Error('Failed to save project'));
    };
  });
  return toStore;
}

export async function commitFusionResultAtomic(
  project: ProjectRecord,
  manifest: FusionManifest,
  tiles: Array<{ key: string; blob: Blob }>
): Promise<ProjectRecord> {
  const prevRunId = project.result?.runId;
  const runPrefix = `projects/${project.id}/runs/${manifest.runId}/tiles`;

  // Write every tile of the new run before updating the project pointer
  for (const tile of tiles) {
    await putBlob(`${runPrefix}/${tile.key}`, tile.blob);
  }

  const nextProject: ProjectRecord = {
    ...project,
    status: 'fused',
    result: { ...manifest, stale: false },
    lastError: undefined,
  };
  const saved = await saveProject(nextProject);

  // Safely prune older run directories only after atomic commit succeeds
  if (prevRunId && prevRunId !== manifest.runId) {
    await deletePrefix(`projects/${project.id}/runs/${prevRunId}`).catch(() => undefined);
  }

  return saved;
}

export async function deleteProjectCascade(projectId: string): Promise<void> {
  await deletePrefix(`projects/${projectId}`);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(projectId);
    tx.objectStore(STORE_HISTORY).delete(projectId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete project'));
  });
}

export async function duplicateProject(sourceId: string, suffix = ' (Copy)'): Promise<ProjectRecord | null> {
  const src = await getProject(sourceId);
  if (!src) return null;
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entries = await listStorageEntries(`projects/${sourceId}`);
  const { getBlob } = await import('./opfs');

  for (const e of entries) {
    const blob = await getBlob(e.key);
    if (blob) {
      const nextKey = e.key.replace(`projects/${sourceId}`, `projects/${newId}`);
      await putBlob(nextKey, blob);
    }
  }

  const clone: ProjectRecord = {
    ...structuredClone(src),
    id: newId,
    name: `${src.name}${suffix}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    frames: src.frames.map((f) => ({
      ...f,
      blobKey: f.blobKey.replace(`projects/${sourceId}`, `projects/${newId}`),
      thumbKey: f.thumbKey ? f.thumbKey.replace(`projects/${sourceId}`, `projects/${newId}`) : undefined,
    })),
  };
  return saveProject(clone);
}

export interface HistoryStack {
  projectId: string;
  past: ProjectEdits[];
  future: ProjectEdits[];
}

export async function loadProjectHistory(projectId: string): Promise<HistoryStack> {
  const db = await openDb();
  const res = await new Promise<HistoryStack | null>((resolve) => {
    const tx = db.transaction(STORE_HISTORY, 'readonly');
    const req = tx.objectStore(STORE_HISTORY).get(projectId);
    req.onsuccess = () => resolve((req.result as HistoryStack) ?? null);
    req.onerror = () => resolve(null);
  });
  return res ?? { projectId, past: [], future: [] };
}

export async function pushProjectHistory(projectId: string, prevEdits: ProjectEdits): Promise<HistoryStack> {
  const cur = await loadProjectHistory(projectId);
  const past = [...cur.past, structuredClone(prevEdits)].slice(-MAX_HISTORY_SNAPSHOTS);
  const next: HistoryStack = { projectId, past, future: [] };
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).put(next);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  return next;
}

export async function saveProjectHistory(stack: HistoryStack): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).put(stack);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function cleanupOrphanedFiles(): Promise<number> {
  const projects = await listProjects();
  const validIds = new Set(projects.map((p) => p.id));
  const entries = await listStorageEntries('projects');
  const { deleteBlob } = await import('./opfs');
  let removed = 0;

  for (const e of entries) {
    const parts = e.key.split('/');
    if (parts.length >= 2 && parts[0] === 'projects' && !validIds.has(parts[1])) {
      await deleteBlob(e.key);
      removed++;
    }
  }
  return removed;
}

export interface StorageSummary {
  backend: 'OPFS' | 'IndexedDB';
  usedBytes: number;
  quotaBytes: number;
  appBytes: number;
  persisted: boolean;
}

export async function getStorageSummary(): Promise<StorageSummary> {
  const opfsOk = await isOpfsAvailable();
  const entries = await listStorageEntries('projects');
  const appBytes = entries.reduce((sum, e) => sum + e.size, 0);
  let usedBytes = appBytes;
  let quotaBytes = 0;
  let persisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      usedBytes = est.usage ?? appBytes;
      quotaBytes = est.quota ?? 0;
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // ignore
    }
  }

  return {
    backend: opfsOk ? 'OPFS' : 'IndexedDB',
    usedBytes,
    quotaBytes,
    appBytes,
    persisted,
  };
}

export function createEmptyEdits(): ProjectEdits {
  return structuredClone(DEFAULT_PROJECT_EDITS);
}
