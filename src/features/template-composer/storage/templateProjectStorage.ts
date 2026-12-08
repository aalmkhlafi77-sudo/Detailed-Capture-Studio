import { MAX_IMPORT_BYTES, SCHEMA_VERSION, DEFAULT_TRANSFORM, DEFAULT_LAYOUT_SETTINGS, DEFAULT_EXPORT_SETTINGS } from '../engine/templateSchema';
import type { CustomTemplateRecord, TemplateProjectRecord } from '../types/template';

const DB_NAME = 'MagicStudioTemplateComposerDB';
const DB_VERSION = 1;
let dbInstance: IDBDatabase | null = null;

export function openTemplateDB(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'projectId' });
      }
      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'assetId' });
      }
      if (!db.objectStoreNames.contains('customTemplates')) {
        db.createObjectStore('customTemplates', { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => {
      dbInstance = (e.target as IDBOpenDBRequest).result;
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open template database'));
  });
}

export async function saveTemplateProject(
  projectState: TemplateProjectRecord,
  assetEntries: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string }>
): Promise<void> {
  const db = await openTemplateDB();

  for (const entry of assetEntries) {
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({
        assetId: entry.assetId,
        projectId: projectState.projectId,
        blob: entry.blob,
        fileName: entry.fileName,
        mimeType: entry.mimeType,
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error('Asset write failed'));
    });
  }

  const cleanProject = JSON.parse(JSON.stringify(projectState));
  await new Promise<void>((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(cleanProject);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('Project write failed'));
  });
}

export async function getTemplateAsset(assetId: string) {
  const db = await openTemplateDB();
  return new Promise<{ assetId: string; projectId: string; blob: Blob; fileName: string; mimeType: string } | null>((res, rej) => {
    const tx = db.transaction('assets', 'readonly');
    const req = tx.objectStore('assets').get(assetId);
    req.onsuccess = () => res(req.result || null);
    req.onerror = () => rej(req.error);
  });
}

export async function getTemplateProject(projectId: string): Promise<TemplateProjectRecord | null> {
  const db = await openTemplateDB();
  return new Promise<TemplateProjectRecord | null>((res, rej) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get(projectId);
    req.onsuccess = () => res(req.result || null);
    req.onerror = () => rej(req.error);
  });
}

export async function listTemplateProjects(): Promise<TemplateProjectRecord[]> {
  try {
    const db = await openTemplateDB();
    return new Promise<TemplateProjectRecord[]>((res, rej) => {
      const tx = db.transaction('projects', 'readonly');
      const req = tx.objectStore('projects').getAll();
      req.onsuccess = () => {
        const items = (req.result as TemplateProjectRecord[]) || [];
        items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        res(items);
      };
      req.onerror = () => rej(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteTemplateProject(projectId: string): Promise<void> {
  const db = await openTemplateDB();
  const allAssets = await new Promise<any[]>((res, rej) => {
    const tx = db.transaction('assets', 'readonly');
    const req = tx.objectStore('assets').getAll();
    req.onsuccess = () => res(req.result || []);
    req.onerror = () => rej(req.error);
  });

  const scopedAssetIds = allAssets.filter((a) => a.projectId === projectId).map((a) => a.assetId);

  await new Promise<void>((res, rej) => {
    const tx = db.transaction(['projects', 'assets'], 'readwrite');
    tx.objectStore('projects').delete(projectId);
    const assetStore = tx.objectStore('assets');
    for (const aId of scopedAssetIds) {
      assetStore.delete(aId);
    }
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function saveCustomTemplate(templateRecord: CustomTemplateRecord): Promise<void> {
  const db = await openTemplateDB();
  return new Promise<void>((res, rej) => {
    const tx = db.transaction('customTemplates', 'readwrite');
    tx.objectStore('customTemplates').put(templateRecord);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function listCustomTemplates(): Promise<CustomTemplateRecord[]> {
  try {
    const db = await openTemplateDB();
    return new Promise<CustomTemplateRecord[]>((res, rej) => {
      const tx = db.transaction('customTemplates', 'readonly');
      const req = tx.objectStore('customTemplates').getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  const db = await openTemplateDB();
  return new Promise<void>((res, rej) => {
    const tx = db.transaction('customTemplates', 'readwrite');
    tx.objectStore('customTemplates').delete(id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function exportProjectJSON(
  projectState: TemplateProjectRecord,
  assetResolver: (id: string) => Promise<{ blob: Blob; fileName: string; mimeType: string } | null> | { blob: Blob; fileName: string; mimeType: string } | null
) {
  const assetsPayload: Record<string, { fileName: string; mimeType: string; dataUrl: string }> = {};
  for (const slot of projectState.slots) {
    if (slot.assetId) {
      const entry = await assetResolver(slot.assetId);
      if (entry && entry.blob) {
        const dataUrl = await blobToDataUrl(entry.blob);
        assetsPayload[slot.assetId] = {
          fileName: entry.fileName,
          mimeType: entry.mimeType,
          dataUrl,
        };
      }
    }
  }
  const bundle = {
    format: 'magic-studio-template-lab-backup',
    schemaVersion: SCHEMA_VERSION,
    project: projectState,
    assets: assetsPayload,
  };
  const jsonStr = JSON.stringify(bundle);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${projectState.name.replace(/\s+/g, '_')}_template.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function sanitizePlainText(str: string, maxLen = 2000): string {
  return String(str || '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .slice(0, maxLen);
}

function sanitizeColor(val: string, fallback = '#ffffff'): string {
  const s = String(val || '').trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
  if (s === 'transparent') return 'transparent';
  return fallback;
}

export async function importProjectJSON(file: File): Promise<{ project: TemplateProjectRecord; assets: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string }> }> {
  if (!file || file.size > MAX_IMPORT_BYTES) {
    throw new Error('Backup file is invalid or exceeds 35MB limit.');
  }

  let bundle: any;
  try {
    const text = await file.text();
    bundle = JSON.parse(text);
  } catch {
    throw new Error('Corrupted JSON backup file.');
  }

  if (!bundle || bundle.format !== 'magic-studio-template-lab-backup' || typeof bundle.project !== 'object') {
    throw new Error('Incompatible backup format.');
  }

  if (bundle.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported schema version (${bundle.schemaVersion}).`);
  }

  const rawProj = bundle.project;
  const w = Math.max(100, Math.min(8000, parseInt(rawProj.canvas?.width, 10) || 1080));
  const h = Math.max(100, Math.min(8000, parseInt(rawProj.canvas?.height, 10) || 1350));
  const newProjectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const assetIdMap = new Map<string, string>();
  const assetsToRegister: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string }> = [];

  if (bundle.assets && typeof bundle.assets === 'object') {
    for (const [oldAssetId, assetData] of Object.entries<any>(bundle.assets)) {
      if (!assetData || typeof assetData.dataUrl !== 'string' || !assetData.dataUrl.startsWith('data:image/')) {
        continue;
      }
      const res = await fetch(assetData.dataUrl);
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) continue;
      const newAssetId = `asset_${newProjectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      assetIdMap.set(oldAssetId, newAssetId);
      assetsToRegister.push({
        assetId: newAssetId,
        blob,
        fileName: sanitizePlainText(assetData.fileName || 'imported.png', 100),
        mimeType: blob.type,
      });
    }
  }

  const cleanProject: TemplateProjectRecord = {
    schemaVersion: SCHEMA_VERSION,
    projectId: newProjectId,
    name: sanitizePlainText(rawProj.name || 'Imported Template Project', 80),
    projectType: 'template-composer',
    templateId: sanitizePlainText(rawProj.templateId || 'T04', 40),
    canvas: {
      ratio: sanitizePlainText(rawProj.canvas?.ratio || `${w}x${h}`, 30),
      width: w,
      height: h,
    },
    slots: (rawProj.slots || []).slice(0, 36).map((s: any, idx: number) => ({
      slotId: sanitizePlainText(s.slotId || `slot_${idx + 1}`, 40),
      role: sanitizePlainText(s.role || 'thumb', 20) as any,
      rect: {
        x: Math.max(0, Math.min(1, Number(s.rect?.x) || 0)),
        y: Math.max(0, Math.min(1, Number(s.rect?.y) || 0)),
        w: Math.max(0.02, Math.min(1, Number(s.rect?.w) || 0.25)),
        h: Math.max(0.02, Math.min(1, Number(s.rect?.h) || 0.25)),
      },
      assetId: assetIdMap.get(s.assetId) || null,
      fileName: sanitizePlainText(s.fileName || '', 100),
      naturalWidth: Number(s.naturalWidth) || 0,
      naturalHeight: Number(s.naturalHeight) || 0,
      mimeType: sanitizePlainText(s.mimeType || '', 40),
      transform: { ...DEFAULT_TRANSFORM(), ...(s.transform || {}) },
    })),
    textElements: (rawProj.textElements || []).slice(0, 30).map((t: any, idx: number) => ({
      id: sanitizePlainText(t.id || `txt_${idx + 1}`, 40),
      fieldType: sanitizePlainText(t.fieldType || 'free', 25) as any,
      labelAr: sanitizePlainText(t.labelAr || 'نص', 40),
      labelEn: sanitizePlainText(t.labelEn || 'Text', 40),
      text: sanitizePlainText(t.text || '', 1500),
      rect: {
        x: Math.max(0, Math.min(1, Number(t.rect?.x) || 0)),
        y: Math.max(0, Math.min(1, Number(t.rect?.y) || 0)),
        w: Math.max(0.05, Math.min(1, Number(t.rect?.w) || 0.9)),
        h: Math.max(0.03, Math.min(1, Number(t.rect?.h) || 0.1)),
      },
      fontSize: Math.max(10, Math.min(160, Number(t.fontSize) || 24)),
      color: sanitizeColor(t.color, '#17122b'),
      bgColor: sanitizeColor(t.bgColor, 'transparent'),
      padding: Math.max(0, Math.min(60, Number(t.padding) || 8)),
      fontWeight: t.fontWeight === 'normal' ? 'normal' : 'bold',
      align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'right',
      visible: t.visible !== false,
    })),
    layoutSettings: {
      ...DEFAULT_LAYOUT_SETTINGS(),
      ...(rawProj.layoutSettings || {}),
      bgColor: sanitizeColor(rawProj.layoutSettings?.bgColor, '#ffffff'),
      bgGradientEnd: sanitizeColor(rawProj.layoutSettings?.bgGradientEnd, '#f1ecf9'),
      borderColor: sanitizeColor(rawProj.layoutSettings?.borderColor, '#ffffff'),
    },
    exportSettings: { ...DEFAULT_EXPORT_SETTINGS(), ...(rawProj.exportSettings || {}) },
    updatedAt: new Date().toISOString(),
  };

  return { project: cleanProject, assets: assetsToRegister };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
