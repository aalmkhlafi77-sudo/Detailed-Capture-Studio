import { deleteBlob, getBlob, isOpfsAvailable, putBlob } from '../storage/opfs';
import { deleteProjectCascade, getProject, saveProject } from '../storage/projectDb';
import type { ProjectRecord } from '../types/project';

export interface DiagnosticStepResult {
  step: string;
  status: 'success' | 'failed' | 'skipped';
  message: string;
  durationMs?: number;
}

export interface StorageDiagnosticReport {
  timestamp: string;
  environment: {
    isSecureContext: boolean;
    origin: string;
    userAgent: string;
    isIframe: boolean;
    opfsAvailable: boolean;
    idbAvailable: boolean;
    quotaUsedMB?: number;
    quotaTotalMB?: number;
    persisted?: boolean;
  };
  steps: DiagnosticStepResult[];
  status: 'CLOSED' | 'PARTIAL' | 'BLOCKED';
  rootCause?: string;
}

export async function runStorageDiagnostic(): Promise<StorageDiagnosticReport> {
  const steps: DiagnosticStepResult[] = [];

  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : false;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const isIframe = typeof window !== 'undefined' ? window.self !== window.top : false;

  let opfsOk = false;
  let idbOk = false;
  let usedMB: number | undefined;
  let totalMB: number | undefined;
  let persisted = false;

  // Step 1: Environment & Quota Check
  const t0 = performance.now();
  try {
    opfsOk = await isOpfsAvailable();
    const idbTestDb = await new Promise<boolean>((resolve) => {
      try {
        const req = indexedDB.open('diagnostic_test_db', 1);
        req.onsuccess = () => {
          req.result.close();
          resolve(true);
        };
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    idbOk = idbTestDb;

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usedMB = est.usage ? Math.round((est.usage / 1024 / 1024) * 100) / 100 : 0;
      totalMB = est.quota ? Math.round((est.quota / 1024 / 1024) * 100) / 100 : 0;
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }

    steps.push({
      step: 'Environment & Quota Check',
      status: 'success',
      message: `Secure: ${isSecure}, OPFS: ${opfsOk}, IDB: ${idbOk}, Used: ${usedMB ?? 'N/A'} MB`,
      durationMs: Math.round(performance.now() - t0),
    });
  } catch (err) {
    steps.push({
      step: 'Environment & Quota Check',
      status: 'failed',
      message: err instanceof Error ? err.message : String(err),
      durationMs: Math.round(performance.now() - t0),
    });
  }

  // Step 2: Blob Write & Readback Verification
  const t1 = performance.now();
  const testKey = `diag/test_${Date.now()}.bin`;
  const testBlob = new Blob([new Uint8Array([65, 66, 67, 68])], { type: 'application/octet-stream' });
  try {
    await putBlob(testKey, testBlob, { strict: true });
    const readBlob = await getBlob(testKey);
    if (!readBlob || readBlob.size !== 4) {
      throw new Error('Readback blob size mismatch or null');
    }
    const buf = await readBlob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes[0] !== 65 || bytes[3] !== 68) {
      throw new Error('Readback blob content corruption');
    }
    await deleteBlob(testKey);

    steps.push({
      step: 'Blob Write & Readback',
      status: 'success',
      message: 'Blob successfully written, read back, and verified.',
      durationMs: Math.round(performance.now() - t1),
    });
  } catch (err) {
    steps.push({
      step: 'Blob Write & Readback',
      status: 'failed',
      message: err instanceof Error ? err.message : String(err),
      durationMs: Math.round(performance.now() - t1),
    });
  }

  // Step 3: Project Record Persistence & Reload Simulation
  const t2 = performance.now();
  const testProjId = `proj_diag_${Date.now()}`;
  const testProj: ProjectRecord = {
    id: testProjId,
    name: 'Diagnostic Test Project',
    description: 'Automated DC25 diagnostic verification',
    category: 'custom',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'draft',
    frames: [],
    edits: {
      rot90: 0,
      flipH: false,
      flipV: false,
      angle: 0,
      color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
      overrides: [],
    },
    measurements: [],
    referencePoints: [],
    settings: { preset: 'balanced', tileSize: 512, concurrency: 2, maxScale: 6, maxOutputMP: 64, previewQuality: 'high' },
    storageBytes: 0,
  };

  try {
    await saveProject(testProj);
    const loaded = await getProject(testProjId);
    if (!loaded || loaded.name !== testProj.name) {
      throw new Error('Project save/load round-trip failed');
    }
    await deleteProjectCascade(testProjId);

    steps.push({
      step: 'Project Record Persistence',
      status: 'success',
      message: 'Project record successfully saved, retrieved, and cascaded.',
      durationMs: Math.round(performance.now() - t2),
    });
  } catch (err) {
    steps.push({
      step: 'Project Record Persistence',
      status: 'failed',
      message: err instanceof Error ? err.message : String(err),
      durationMs: Math.round(performance.now() - t2),
    });
  }

  const hasFailures = steps.some((s) => s.status === 'failed');
  const reportStatus = hasFailures ? 'PARTIAL' : 'CLOSED';

  return {
    timestamp: new Date().toISOString(),
    environment: {
      isSecureContext: isSecure,
      origin,
      userAgent: ua,
      isIframe,
      opfsAvailable: opfsOk,
      idbAvailable: idbOk,
      quotaUsedMB: usedMB,
      quotaTotalMB: totalMB,
      persisted,
    },
    steps,
    status: reportStatus,
  };
}
