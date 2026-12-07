// Storage backend preferring Origin Private File System (OPFS) with IndexedDB Blob fallback.
const OPFS_ROOT_DIR = 'detailed-capture-studio';
const FALLBACK_DB_NAME = 'detailed-capture-studio-blobs';
const FALLBACK_STORE = 'blobs';

let fallbackDbPromise: Promise<IDBDatabase> | null = null;
let opfsSupportedCache: boolean | null = null;

function openFallbackDb(): Promise<IDBDatabase> {
  if (!fallbackDbPromise) {
    fallbackDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new DOMException('IndexedDB is unavailable in this environment', 'SecurityError'));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(FALLBACK_DB_NAME, 1);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FALLBACK_STORE)) {
          db.createObjectStore(FALLBACK_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          fallbackDbPromise = null;
        };
        db.onclose = () => {
          fallbackDbPromise = null;
        };
        resolve(db);
      };
      req.onblocked = () => {
        reject(new DOMException('IndexedDB open blocked by another connection', 'AbortError'));
      };
      req.onerror = () => {
        reject(req.error ?? new Error('Failed to open blob fallback store'));
      };
    }).catch((err) => {
      // Never cache a rejected promise so subsequent retries can recover.
      fallbackDbPromise = null;
      throw err;
    });
  }
  return fallbackDbPromise;
}

export function resetOpfsProbeCache(): void {
  opfsSupportedCache = null;
}

export async function isOpfsAvailable(): Promise<boolean> {
  if (opfsSupportedCache === true) return true;
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
      opfsSupportedCache = false;
      return false;
    }
    const root = await navigator.storage.getDirectory();
    const appDir = await root.getDirectoryHandle(OPFS_ROOT_DIR, { create: true });
    // Verify BOTH writable handle and immediate readback work (some mobile WebViews fail silently or on readback)
    const testHandle = await appDir.getFileHandle('.probe', { create: true });
    if (typeof testHandle.createWritable === 'function') {
      const w = await testHandle.createWritable();
      await w.write(new Uint8Array([42]));
      await w.close();
      const readFile = await testHandle.getFile();
      const ok = readFile.size === 1 && (await readFile.arrayBuffer()).byteLength === 1;
      await appDir.removeEntry('.probe').catch(() => undefined);
      opfsSupportedCache = ok;
      return ok;
    }
  } catch {
    opfsSupportedCache = false;
    return false;
  }
  opfsSupportedCache = false;
  return false;
}

async function getAppRootDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_ROOT_DIR, { create: true });
}

function splitKey(key: string): { dirs: string[]; file: string } {
  const parts = key.split('/').filter((p) => p && p !== '.' && p !== '..');
  if (parts.length === 0) throw new Error(`Invalid storage key: ${key}`);
  return {
    dirs: parts.slice(0, -1),
    file: parts[parts.length - 1],
  };
}

async function walkDir(
  base: FileSystemDirectoryHandle,
  dirs: string[],
  create: boolean
): Promise<FileSystemDirectoryHandle | null> {
  let cur = base;
  for (const d of dirs) {
    try {
      cur = await cur.getDirectoryHandle(d, { create });
    } catch {
      return null;
    }
  }
  return cur;
}

/**
 * Materializes a File (which on mobile Android/iOS pickers can reference temporary
 * content:// permissions) into a standalone in-memory Blob backed by bytes.
 */
async function materializeBlob(blob: Blob): Promise<Blob> {
  if (blob.size === 0) return blob;
  // Convert File or external Blob into an owned byte-backed Blob for reliable IDB/OPFS persistence on mobile
  const buf = await blob.arrayBuffer();
  return new Blob([buf], { type: blob.type || 'application/octet-stream' });
}

async function putIdbBlob(key: string, blob: Blob): Promise<void> {
  const db = await openFallbackDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(FALLBACK_STORE, 'readwrite');
    const req = tx.objectStore(FALLBACK_STORE).put({ key, blob });
    req.onerror = () => reject(req.error ?? new Error('Failed to enqueue blob write'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to write blob to IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB blob transaction aborted', 'AbortError'));
  });
}

async function getIdbBlob(key: string): Promise<Blob | null> {
  const db = await openFallbackDb();
  return new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(FALLBACK_STORE, 'readonly');
    const req = tx.objectStore(FALLBACK_STORE).get(key);
    req.onsuccess = () => {
      const rec = req.result as { key: string; blob: Blob } | undefined;
      resolve(rec?.blob ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read blob from IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB read aborted', 'AbortError'));
  });
}

export async function putBlob(
  key: string,
  blob: Blob,
  options?: { strict?: boolean; verify?: boolean }
): Promise<void> {
  const safeBlob = await materializeBlob(blob);
  const expectedSize = safeBlob.size;

  if (await isOpfsAvailable()) {
    try {
      const root = await getAppRootDir();
      const { dirs, file } = splitKey(key);
      const dir = await walkDir(root, dirs, true);
      if (dir) {
        const fh = await dir.getFileHandle(file, { create: true });
        const writable = await fh.createWritable();
        try {
          await writable.write(safeBlob);
          await writable.close();
        } catch (error) {
          await writable.abort().catch(() => undefined);
          throw error;
        }
        if (options?.verify) {
          const check = await fh.getFile();
          if (check.size !== expectedSize) {
            throw new Error(`OPFS readback size mismatch for ${key}: expected ${expectedSize}, got ${check.size}`);
          }
        }
        return;
      }
      if (options?.strict && !options?.verify) {
        throw new Error('Failed to open the project storage directory');
      }
    } catch (error) {
      opfsSupportedCache = null;
      // Only throw immediately if strict mode AND we don't want IDB fallback;
      // Wait: if strict is requested for primary persistence, try IDB fallback too unless IDB also fails!
      // Preserve error to throw if IDB fails too.
      try {
        await putIdbBlob(key, safeBlob);
        if (options?.verify) {
          const check = await getIdbBlob(key);
          if (!check || check.size !== expectedSize) {
            throw new Error(`IndexedDB readback verification failed for ${key}`);
          }
        }
        return;
      } catch (idbErr) {
        if (options?.strict) throw idbErr instanceof Error ? idbErr : error;
        throw idbErr;
      }
    }
  }

  await putIdbBlob(key, safeBlob);
  if (options?.verify) {
    const check = await getIdbBlob(key);
    if (!check || check.size !== expectedSize) {
      throw new Error(`IndexedDB readback verification failed for ${key}: expected ${expectedSize}, got ${check?.size ?? 0}`);
    }
  }
}

export async function getBlob(key: string): Promise<Blob | null> {
  if (await isOpfsAvailable()) {
    try {
      const root = await getAppRootDir();
      const { dirs, file } = splitKey(key);
      const dir = await walkDir(root, dirs, false);
      if (dir) {
        const fh = await dir.getFileHandle(file, { create: false });
        const fileBlob = await fh.getFile();
        if (fileBlob && fileBlob.size > 0) return fileBlob;
      }
    } catch {
      // Check fallback store too in case written to IDB on transient OPFS failure
    }
  }
  return getIdbBlob(key);
}

export async function deleteBlob(key: string): Promise<void> {
  if (await isOpfsAvailable()) {
    try {
      const root = await getAppRootDir();
      const { dirs, file } = splitKey(key);
      const dir = await walkDir(root, dirs, false);
      if (dir) await dir.removeEntry(file).catch(() => undefined);
    } catch {
      // ignore
    }
  }
  const db = await openFallbackDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(FALLBACK_STORE, 'readwrite');
    tx.objectStore(FALLBACK_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export async function deletePrefix(prefix: string, options?: { strict?: boolean }): Promise<void> {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
  let opfsError: unknown;
  if (await isOpfsAvailable()) {
    try {
      const root = await getAppRootDir();
      const parts = cleanPrefix.split('/').filter(Boolean);
      if (parts.length > 0) {
        let parent = root;
        for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part);
        if (parent) {
          await parent.removeEntry(parts[parts.length - 1], { recursive: true });
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) opfsError = error;
    }
  }
  const db = await openFallbackDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(FALLBACK_STORE, 'readwrite');
    const store = tx.objectStore(FALLBACK_STORE);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const k = String(cursor.key);
      if (k === cleanPrefix || k.startsWith(`${cleanPrefix}/`)) {
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => {
      if (options?.strict) reject(tx.error ?? new Error('Failed to remove temporary blobs'));
      else resolve();
    };
  });
  if (options?.strict && opfsError) throw opfsError;
}

async function listOpfsDirKeys(dir: FileSystemDirectoryHandle, prefix: string, out: Array<{ key: string; size: number }>): Promise<void> {
  const anyDir = dir as unknown as {
    entries?: () => AsyncIterable<[string, FileSystemHandle]>;
  };
  if (typeof anyDir.entries !== 'function') return;
  for await (const [name, handle] of anyDir.entries()) {
    const full = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'file') {
      try {
        const f = await (handle as FileSystemFileHandle).getFile();
        out.push({ key: full, size: f.size });
      } catch {
        out.push({ key: full, size: 0 });
      }
    } else if (handle.kind === 'directory') {
      await listOpfsDirKeys(handle as FileSystemDirectoryHandle, full, out);
    }
  }
}

export async function listStorageEntries(prefix = ''): Promise<Array<{ key: string; size: number }>> {
  const map = new Map<string, number>();
  const clean = prefix.replace(/^\/+|\/+$/g, '');

  if (await isOpfsAvailable()) {
    try {
      const root = await getAppRootDir();
      const parts = clean ? clean.split('/').filter(Boolean) : [];
      const target = parts.length > 0 ? await walkDir(root, parts, false) : root;
      if (target) {
        const entries: Array<{ key: string; size: number }> = [];
        await listOpfsDirKeys(target, clean, entries);
        for (const e of entries) map.set(e.key, e.size);
      }
    } catch {
      // ignore
    }
  }

  try {
    const db = await openFallbackDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(FALLBACK_STORE, 'readonly');
      const req = tx.objectStore(FALLBACK_STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value as { key: string; blob?: Blob };
        if (rec?.key && (!clean || rec.key === clean || rec.key.startsWith(`${clean}/`))) {
          if (!map.has(rec.key)) map.set(rec.key, rec.blob?.size ?? 0);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Do not let fallback listing failure block project persistence
  }

  return Array.from(map.entries()).map(([key, size]) => ({ key, size }));
}
