import JSZip from 'jszip';
import {
  MAX_JSON_IMPORT_BYTES,
  MAX_ZIP_IMPORT_BYTES,
  SAFE_JSON_VIDEO_EMBED_BYTES,
  SCHEMA_VERSION,
  SUPPORTED_IMPORT_SCHEMA_VERSIONS,
  migrateTemplateProject,
  sanitizePlainText,
} from '../engine/templateSchema';
import type { AssetRecord, CustomTemplateRecord, TemplateProjectRecord } from '../types/template';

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
      const db = (e.target as IDBOpenDBRequest).result;
      db.onversionchange = () => {
        db.close();
        dbInstance = null;
      };
      db.onclose = () => {
        dbInstance = null;
      };
      dbInstance = db;
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open template database'));
  });
}

export function resetTemplateDBConnection() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore
    }
    dbInstance = null;
  }
}

export async function verifyTemplateAssetStored(assetId: string): Promise<boolean> {
  const rec = await getTemplateAsset(assetId);
  if (!rec || !rec.blob) return false;
  if (typeof rec.blob.size === 'number' && rec.blob.size === 0) return false;
  return true;
}

export async function saveTemplateProject(
  projectState: TemplateProjectRecord,
  assetEntries: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind?: 'image' | 'video' }>
): Promise<void> {
  const db = await openTemplateDB();

  for (const entry of assetEntries) {
    if (!entry.blob) continue;
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({
        assetId: entry.assetId,
        projectId: projectState.projectId,
        blob: entry.blob,
        fileName: entry.fileName,
        mimeType: entry.mimeType || entry.blob.type || 'application/octet-stream',
        kind: entry.kind || (entry.mimeType?.startsWith('video/') ? 'video' : 'image'),
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error('Asset write failed'));
    });

    const verified = await verifyTemplateAssetStored(entry.assetId);
    if (!verified) {
      throw new Error(`Storage read-back verification failed for asset ${entry.fileName || entry.assetId}`);
    }
  }

  const migrated = migrateTemplateProject(projectState);
  const cleanProject = JSON.parse(JSON.stringify(migrated));
  await new Promise<void>((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(cleanProject);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('Project write failed'));
  });
}

export async function getTemplateAsset(assetId: string): Promise<AssetRecord | null> {
  const db = await openTemplateDB();
  return new Promise<AssetRecord | null>((res, rej) => {
    const tx = db.transaction('assets', 'readonly');
    const req = tx.objectStore('assets').get(assetId);
    req.onsuccess = () => res((req.result as AssetRecord | undefined) || null);
    req.onerror = () => rej(req.error);
  });
}

export async function deleteTemplateAsset(assetId: string): Promise<void> {
  if (!assetId) return;
  const db = await openTemplateDB();
  await new Promise<void>((res, rej) => {
    const tx = db.transaction('assets', 'readwrite');
    tx.objectStore('assets').delete(assetId);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function getTemplateProjectAssets(projectId: string): Promise<AssetRecord[]> {
  const db = await openTemplateDB();
  const allAssets = await new Promise<AssetRecord[]>((res, rej) => {
    const tx = db.transaction('assets', 'readonly');
    const req = tx.objectStore('assets').getAll();
    req.onsuccess = () => res((req.result as AssetRecord[]) || []);
    req.onerror = () => rej(req.error);
  });
  return allAssets.filter((a) => a.projectId === projectId);
}

export async function getTemplateProjectStorageBytes(projectId: string): Promise<{ totalBytes: number; assetCount: number; videoBytes: number }> {
  const assets = await getTemplateProjectAssets(projectId);
  let totalBytes = 0;
  let videoBytes = 0;
  for (const a of assets) {
    const sz = a.blob?.size || 0;
    totalBytes += sz;
    if (a.mimeType?.startsWith('video/') || a.kind === 'video') {
      videoBytes += sz;
    }
  }
  return { totalBytes, assetCount: assets.length, videoBytes };
}

export async function getTemplateProject(projectId: string): Promise<TemplateProjectRecord | null> {
  const db = await openTemplateDB();
  const raw = await new Promise<any>((res, rej) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get(projectId);
    req.onsuccess = () => res(req.result || null);
    req.onerror = () => rej(req.error);
  });
  return raw ? migrateTemplateProject(raw) : null;
}

export async function listTemplateProjects(): Promise<TemplateProjectRecord[]> {
  try {
    const db = await openTemplateDB();
    const rows = await new Promise<any[]>((res, rej) => {
      const tx = db.transaction('projects', 'readonly');
      const req = tx.objectStore('projects').getAll();
      req.onsuccess = () => res((req.result as any[]) || []);
      req.onerror = () => rej(req.error);
    });
    const items = rows.map((r) => migrateTemplateProject(r));
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return items;
  } catch {
    return [];
  }
}

export async function duplicateTemplateProject(projectId: string): Promise<TemplateProjectRecord> {
  const original = await getTemplateProject(projectId);
  if (!original) {
    throw new Error('Template project not found');
  }
  const sourceAssets = await getTemplateProjectAssets(projectId);
  const newProjectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const assetIdMap = new Map<string, string>();
  const clonedEntries: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind?: 'image' | 'video' }> = [];

  for (const src of sourceAssets) {
    const newAssetId = `${src.kind === 'video' ? 'vid' : 'asset'}_${newProjectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    assetIdMap.set(src.assetId, newAssetId);
    clonedEntries.push({
      assetId: newAssetId,
      blob: src.blob,
      fileName: src.fileName,
      mimeType: src.mimeType,
      kind: src.kind,
    });
  }

  const copy: TemplateProjectRecord = {
    ...JSON.parse(JSON.stringify(original)),
    projectId: newProjectId,
    name: `${original.name} (Copy)`,
    bgVideoAssetId: original.bgVideoAssetId ? assetIdMap.get(original.bgVideoAssetId) || null : null,
    slots: original.slots.map((s) => ({
      ...s,
      assetId: s.assetId ? assetIdMap.get(s.assetId) || null : null,
    })),
    updatedAt: new Date().toISOString(),
  };

  await saveTemplateProject(copy, clonedEntries);
  return copy;
}

export async function deleteTemplateProject(projectId: string): Promise<void> {
  const db = await openTemplateDB();
  const allAssets = await new Promise<AssetRecord[]>((res, rej) => {
    const tx = db.transaction('assets', 'readonly');
    const req = tx.objectStore('assets').getAll();
    req.onsuccess = () => res((req.result as AssetRecord[]) || []);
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

export type TemplateAssetResolver = (
  id: string
) => Promise<{ blob: Blob; fileName: string; mimeType: string } | null> | { blob: Blob; fileName: string; mimeType: string } | null;

async function collectUniqueProjectAssetIds(projectState: TemplateProjectRecord): Promise<string[]> {
  const ids = new Set<string>();
  for (const slot of projectState.slots) {
    if (slot.assetId) ids.add(slot.assetId);
  }
  if (projectState.bgVideoAssetId) {
    ids.add(projectState.bgVideoAssetId);
  }
  return Array.from(ids);
}

/**
 * Exports a complete binary-packed ZIP archive (.tpl.zip) including ALL images AND background video blobs
 * without base64 bloat or silent video truncation.
 */
export async function buildTemplateArchiveZipBlob(
  projectState: TemplateProjectRecord,
  assetResolver: TemplateAssetResolver
): Promise<{ blob: Blob; filename: string; assetCount: number; includesVideo: boolean }> {
  const zip = new JSZip();
  const assetIds = await collectUniqueProjectAssetIds(projectState);
  const assetsManifest: Array<{
    oldAssetId: string;
    zipPath: string;
    fileName: string;
    mimeType: string;
    kind: 'image' | 'video';
  }> = [];

  let includesVideo = false;
  for (let i = 0; i < assetIds.length; i++) {
    const id = assetIds[i];
    const entry = await assetResolver(id);
    if (!entry || !entry.blob) continue;

    const kind: 'image' | 'video' =
      id === projectState.bgVideoAssetId || entry.mimeType?.startsWith('video/') ? 'video' : 'image';
    if (kind === 'video') includesVideo = true;

    const cleanName = sanitizePlainText(entry.fileName || `${kind}_${i + 1}`, 80).replace(/[^a-zA-Z0-9._-]/g, '_');
    const zipPath = `assets/${i + 1}_${cleanName}`;
    zip.file(zipPath, entry.blob, { compression: 'STORE' });
    assetsManifest.push({
      oldAssetId: id,
      zipPath,
      fileName: entry.fileName || cleanName,
      mimeType: entry.mimeType || entry.blob.type || 'application/octet-stream',
      kind,
    });
  }

  const migrated = migrateTemplateProject(projectState);
  const manifest = {
    format: 'magic-studio-template-lab-backup',
    schemaVersion: SCHEMA_VERSION,
    archiveMode: 'zip-v4',
    exportedAt: new Date().toISOString(),
    project: migrated,
    assetsIndex: assetsManifest,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
  const safeBase = sanitizePlainText(projectState.name, 60).replace(/\s+/g, '_') || 'template_project';
  return {
    blob,
    filename: `${safeBase}.tpl.zip`,
    assetCount: assetsManifest.length,
    includesVideo,
  };
}

export async function exportTemplateArchiveZip(
  projectState: TemplateProjectRecord,
  assetResolver: TemplateAssetResolver
): Promise<{ filename: string; assetCount: number; includesVideo: boolean }> {
  const { blob, filename, assetCount, includesVideo } = await buildTemplateArchiveZipBlob(projectState, assetResolver);
  triggerDownload(blob, filename);
  return { filename, assetCount, includesVideo };
}

export async function buildProjectJSONBlob(
  projectState: TemplateProjectRecord,
  assetResolver: TemplateAssetResolver
): Promise<{ blob: Blob; filename: string; videoOmittedNotice: boolean }> {
  const assetsPayload: Record<string, { fileName: string; mimeType: string; dataUrl: string }> = {};
  let videoOmittedNotice = false;
  const assetIds = await collectUniqueProjectAssetIds(projectState);

  for (const id of assetIds) {
    const entry = await assetResolver(id);
    if (!entry || !entry.blob) continue;

    if (id === projectState.bgVideoAssetId && entry.blob.size > SAFE_JSON_VIDEO_EMBED_BYTES) {
      throw new Error(
        `Background video exceeds 20 MB JSON limit (${(entry.blob.size / (1024 * 1024)).toFixed(1)} MB). Use complete ZIP archive (.tpl.zip) backup so no media is lost.`
      );
    }

    const dataUrl = await blobToDataUrl(entry.blob);
    assetsPayload[id] = {
      fileName: entry.fileName,
      mimeType: entry.mimeType || entry.blob.type,
      dataUrl,
    };
  }

  const migrated = migrateTemplateProject(projectState);
  const bundle = {
    format: 'magic-studio-template-lab-backup',
    schemaVersion: SCHEMA_VERSION,
    project: migrated,
    assets: assetsPayload,
  };

  const jsonStr = JSON.stringify(bundle);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const safeBase = sanitizePlainText(projectState.name, 60).replace(/\s+/g, '_') || 'template';
  return {
    blob,
    filename: `${safeBase}_template.json`,
    videoOmittedNotice,
  };
}

export async function exportProjectJSON(
  projectState: TemplateProjectRecord,
  assetResolver: TemplateAssetResolver
) {
  const { blob, filename } = await buildProjectJSONBlob(projectState, assetResolver);
  triggerDownload(blob, filename);
}

export async function importProjectJSON(
  file: File
): Promise<{ project: TemplateProjectRecord; assets: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind: 'image' | 'video' }> }> {
  if (!file || file.size > MAX_JSON_IMPORT_BYTES) {
    throw new Error('JSON backup file is invalid or exceeds 45MB limit.');
  }

  let bundle: any;
  try {
    const text = await file.text();
    bundle = JSON.parse(text);
  } catch {
    throw new Error('Corrupted JSON backup file.');
  }

  if (!bundle || bundle.format !== 'magic-studio-template-lab-backup' || typeof bundle.project !== 'object' || !bundle.project) {
    throw new Error('Incompatible backup format.');
  }

  if (!SUPPORTED_IMPORT_SCHEMA_VERSIONS.has(Number(bundle.schemaVersion))) {
    throw new Error(`Unsupported schema version (${bundle.schemaVersion}).`);
  }

  const rawProj = bundle.project;
  const newProjectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const assetIdMap = new Map<string, string>();
  const assetsToRegister: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind: 'image' | 'video' }> = [];

  if (bundle.assets && typeof bundle.assets === 'object') {
    for (const [oldAssetId, assetData] of Object.entries<any>(bundle.assets)) {
      if (!assetData || typeof assetData.dataUrl !== 'string') continue;
      const isImg = assetData.dataUrl.startsWith('data:image/');
      const isVid = assetData.dataUrl.startsWith('data:video/');
      if (!isImg && !isVid) continue;

      const res = await fetch(assetData.dataUrl);
      const blob = await res.blob();
      if (!blob.type.startsWith('image/') && !blob.type.startsWith('video/')) continue;

      const kind: 'image' | 'video' = blob.type.startsWith('video/') ? 'video' : 'image';
      const newAssetId = `${kind === 'video' ? 'vid' : 'asset'}_${newProjectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      assetIdMap.set(oldAssetId, newAssetId);
      assetsToRegister.push({
        assetId: newAssetId,
        blob,
        fileName: sanitizePlainText(assetData.fileName || (kind === 'video' ? 'imported.mp4' : 'imported.png'), 120),
        mimeType: blob.type,
        kind,
      });
    }
  }

  const cleanProject = migrateTemplateProject({
    ...rawProj,
    projectId: newProjectId,
    bgVideoAssetId: rawProj.bgVideoAssetId ? assetIdMap.get(rawProj.bgVideoAssetId) || null : null,
    bgVideoName: rawProj.bgVideoAssetId && assetIdMap.get(rawProj.bgVideoAssetId) ? rawProj.bgVideoName : '',
    slots: (Array.isArray(rawProj.slots) ? rawProj.slots : []).map((s: any) => ({
      ...s,
      assetId: s?.assetId ? assetIdMap.get(s.assetId) || null : null,
    })),
    updatedAt: new Date().toISOString(),
  });

  return { project: cleanProject, assets: assetsToRegister };
}

export async function importProjectZipBackup(
  file: File
): Promise<{ project: TemplateProjectRecord; assets: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind: 'image' | 'video' }> }> {
  if (!file || file.size > MAX_ZIP_IMPORT_BYTES) {
    throw new Error('Archive file is invalid or exceeds 250MB limit.');
  }

  const zip = await JSZip.loadAsync(file);
  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error('Archive is missing manifest.json');
  }

  let manifest: any;
  try {
    manifest = JSON.parse(await manifestEntry.async('text'));
  } catch {
    throw new Error('Corrupted template manifest.json');
  }

  if (!manifest || manifest.format !== 'magic-studio-template-lab-backup' || typeof manifest.project !== 'object') {
    throw new Error('Incompatible template archive format.');
  }

  if (!SUPPORTED_IMPORT_SCHEMA_VERSIONS.has(Number(manifest.schemaVersion))) {
    throw new Error(`Unsupported schema version (${manifest.schemaVersion}).`);
  }

  const newProjectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const assetIdMap = new Map<string, string>();
  const assetsToRegister: Array<{ assetId: string; blob: Blob; fileName: string; mimeType: string; kind: 'image' | 'video' }> = [];

  const indexList = Array.isArray(manifest.assetsIndex) ? manifest.assetsIndex : [];
  for (const item of indexList) {
    if (!item || typeof item.zipPath !== 'string' || item.zipPath.includes('..')) continue;
    const zf = zip.file(item.zipPath);
    if (!zf) continue;
    const mime = sanitizePlainText(item.mimeType || 'application/octet-stream', 64);
    if (!mime.startsWith('image/') && !mime.startsWith('video/')) continue;

    const u8 = await zf.async('uint8array');
    const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], { type: mime });
    const kind: 'image' | 'video' = item.kind === 'video' || mime.startsWith('video/') ? 'video' : 'image';
    const newAssetId = `${kind === 'video' ? 'vid' : 'asset'}_${newProjectId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    assetIdMap.set(item.oldAssetId, newAssetId);
    assetsToRegister.push({
      assetId: newAssetId,
      blob,
      fileName: sanitizePlainText(item.fileName || 'imported_asset', 120),
      mimeType: mime,
      kind,
    });
  }

  const rawProj = manifest.project;
  const cleanProject = migrateTemplateProject({
    ...rawProj,
    projectId: newProjectId,
    bgVideoAssetId: rawProj.bgVideoAssetId ? assetIdMap.get(rawProj.bgVideoAssetId) || null : null,
    bgVideoName: rawProj.bgVideoAssetId && assetIdMap.get(rawProj.bgVideoAssetId) ? rawProj.bgVideoName : '',
    slots: (Array.isArray(rawProj.slots) ? rawProj.slots : []).map((s: any) => ({
      ...s,
      assetId: s?.assetId ? assetIdMap.get(s.assetId) || null : null,
    })),
    updatedAt: new Date().toISOString(),
  });

  return { project: cleanProject, assets: assetsToRegister };
}

export async function isTemplateZipArchive(file: File): Promise<boolean> {
  if (!file) return false;
  if (file.name.endsWith('.tpl.zip')) return true;
  if (!file.name.endsWith('.zip') && file.type !== 'application/zip') return false;
  try {
    const zip = await JSZip.loadAsync(file);
    const mf = zip.file('manifest.json');
    if (!mf) return false;
    const parsed = JSON.parse(await mf.async('text'));
    return parsed?.format === 'magic-studio-template-lab-backup';
  } catch {
    return false;
  }
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const mime = blob.type || 'application/octet-stream';
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}
