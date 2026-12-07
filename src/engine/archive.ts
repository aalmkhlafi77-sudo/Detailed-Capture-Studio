// Hardened ZIP archive builders & importer:
// 1. Deep Zoom (.dzi + image_files/) ZIP
// 2. Restorable .dcap.zip Project Backup + Safe Importer (Zip Slip & Zip Bomb guards)
// 3. Standalone Interactive E-Commerce Product Gallery ZIP (zero external CDN calls, static-host ready)
import JSZip from 'jszip';
import { parseImageMetadata, sanitizeFilename } from './exif';
import { computeMeasurement } from './measure';
import { deletePrefix, getBlob, putBlob } from '../storage/opfs';
import { defaultFusionSettings, saveProject } from '../storage/projectDb';
import type { FrameRecord, FusionManifest, ProjectRecord } from '../types/project';

function tileExtension(format: FusionManifest['tileFormat']): string {
  return format === 'jpeg' ? 'jpg' : format;
}

export function buildDziXml(manifest: FusionManifest): string {
  const ext = tileExtension(manifest.tileFormat);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Image xmlns="http://schemas.microsoft.com/deepzoom/2008" Format="${ext}" Overlap="0" TileSize="${manifest.tileSize}">`,
    `  <Size Width="${manifest.width}" Height="${manifest.height}" />`,
    '</Image>',
    '',
  ].join('\n');
}

async function addPyramidToZip(
  zip: JSZip,
  project: ProjectRecord,
  folderPrefix: string,
  onProgress?: (f: number, detail?: string) => void
): Promise<number> {
  const manifest = project.result;
  if (!manifest) return 0;
  const ext = tileExtension(manifest.tileFormat);
  let totalExpected = 0;
  for (let L = 0; L <= manifest.maxLevel; L++) {
    const div = 1 << (manifest.maxLevel - L);
    const lw = Math.max(1, Math.ceil(manifest.width / div));
    const lh = Math.max(1, Math.ceil(manifest.height / div));
    totalExpected += Math.ceil(lw / manifest.tileSize) * Math.ceil(lh / manifest.tileSize);
  }

  let added = 0;
  for (let L = 0; L <= manifest.maxLevel; L++) {
    const div = 1 << (manifest.maxLevel - L);
    const lw = Math.max(1, Math.ceil(manifest.width / div));
    const lh = Math.max(1, Math.ceil(manifest.height / div));
    const cols = Math.ceil(lw / manifest.tileSize);
    const rows = Math.ceil(lh / manifest.tileSize);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const blob = await getBlob(`projects/${project.id}/runs/${manifest.runId}/tiles/${L}/${c}_${r}`);
        if (blob) {
          zip.file(`${folderPrefix}/${L}/${c}_${r}.${ext}`, blob);
        }
        added++;
        if (added % 12 === 0 || added === totalExpected) {
          onProgress?.(0.1 + 0.7 * (added / Math.max(1, totalExpected)), `${added}/${totalExpected}`);
        }
      }
    }
  }
  return added;
}

export async function exportDziZip(
  project: ProjectRecord,
  onProgress?: (fraction: number, label: string) => void
): Promise<Blob> {
  const manifest = project.result;
  if (!manifest) throw new Error('Fuse the project before exporting Deep Zoom tiles.');

  const zip = new JSZip();
  zip.file('image.dzi', buildDziXml(manifest));
  await addPyramidToZip(zip, project, 'image_files', (f, d) => onProgress?.(f, `Packing tiles ${d ?? ''}`));
  zip.file(
    'metadata.json',
    JSON.stringify(
      {
        projectName: project.name,
        description: project.description,
        createdAt: manifest.createdAt,
        width: manifest.width,
        height: manifest.height,
        overviewWidth: manifest.overviewWidth,
        overviewHeight: manifest.overviewHeight,
        tileSize: manifest.tileSize,
        maxLevel: manifest.maxLevel,
        format: tileExtension(manifest.tileFormat),
        stats: manifest.stats,
      },
      null,
      2
    )
  );
  onProgress?.(0.9, 'Compressing archive');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

export async function exportProjectArchiveZip(
  project: ProjectRecord,
  onProgress?: (fraction: number, label: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const safeProj: ProjectRecord = structuredClone(project);
  zip.file('project.json', JSON.stringify(safeProj, null, 2));

  const totalFrames = safeProj.frames.length;
  for (let i = 0; i < totalFrames; i++) {
    const f = safeProj.frames[i];
    const blob = await getBlob(f.blobKey);
    if (blob) {
      zip.file(frameArchivePath(f), blob);
    }
    if (f.thumbKey) {
      const tb = await getBlob(f.thumbKey);
      if (tb) zip.file(`thumbs/${f.id}.jpg`, tb);
    }
    onProgress?.(0.1 + 0.4 * ((i + 1) / Math.max(1, totalFrames)), f.name);
  }

  if (safeProj.result) {
    await addPyramidToZip(
      zip,
      safeProj,
      `runs/${safeProj.result.runId}/tiles`,
      (f, d) => onProgress?.(0.5 + 0.35 * (f / 0.8), `Archiving tiles ${d ?? ''}`)
    );
  }

  onProgress?.(0.92, 'Compressing .dcap.zip');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

// ---------------------------------------------------------------------------
// Safe .dcap.zip import (DC21-A01/A02)
//
// Security model:
//  1. The ZIP central directory is parsed directly from the raw bytes following
//     the public PKWARE APPNOTE specification (EOCD / ZIP64 EOCD / central
//     directory records). We never rely on undocumented JSZip internals such
//     as `_data.uncompressedSize`.
//  2. Declared uncompressed sizes are validated BEFORE any decompression:
//     per-entry cap, cumulative cap, entry count, path safety, extension
//     allow-list, encryption flag, duplicate/conflicting names and ZIP64
//     entries whose sizes cannot be verified are all rejected.
//  3. During extraction every entry's ACTUAL decompressed byte length is
//     re-checked against the same caps, so a lying central directory cannot
//     cause an unbounded allocation. Extraction is aborted at the first
//     violation.
//  4. Nothing is written to storage until the whole archive has been parsed
//     and validated; on any failure the partially written (new-id) tree is
//     deleted and the current project is never touched.
// ---------------------------------------------------------------------------

export function isSafeZipPath(path: string): boolean {
  if (!path || path.includes('\0')) return false;
  // Reject absolute paths (POSIX + UNC) and Windows drive / scheme-like prefixes.
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(path)) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return false;
  // Validate each path SEGMENT (both separators) instead of searching for ".."
  // anywhere, so legitimate names like "scan..jpg" are allowed while real
  // traversal ("../evil", "a/../../b", "a/..\\b") is blocked.
  const segments = path.split(/[\\/]+/);
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return false;
  }
  // Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
  const base = segments[segments.length - 1].split('.')[0].toUpperCase();
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(base)) return false;
  return true;
}

const ALLOWED_ARCHIVE_EXT = /\.(json|jpg|jpeg|png|webp|tif|tiff)$/i;
const MAX_ZIP_ENTRIES = 16000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
const MAX_SINGLE_ENTRY_BYTES = 128 * 1024 * 1024;
const MAX_ARCHIVE_FRAMES = 512;
const MAX_PROJECT_JSON_BYTES = 8 * 1024 * 1024;

export interface ZipCentralEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
  /** true when sizes could not be determined from spec-visible fields */
  unverifiable: boolean;
}

function readU16(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}
function readU32(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}
function readU64(b: Uint8Array, off: number): number {
  const lo = readU32(b, off);
  const hi = readU32(b, off + 4);
  return hi * 4294967296 + lo;
}

/**
 * Parses the ZIP End Of Central Directory (and ZIP64 variants) plus every
 * central directory record, per the public PKWARE APPNOTE spec. Returns only
 * spec-documented fields — no library internals are used.
 */
export function parseZipCentralDirectory(bytes: Uint8Array): ZipCentralEntry[] {
  if (bytes.length < 22) throw new Error('Archive rejected: file too small to be a ZIP.');
  // Locate EOCD (signature 0x06054b50) scanning backwards over the max comment size.
  const minStart = Math.max(0, bytes.length - 22 - 65535);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minStart; i--) {
    if (readU32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Archive rejected: End Of Central Directory not found (not a ZIP or corrupt).');

  let entriesTotal = readU16(bytes, eocd + 10);
  let cdSize = readU32(bytes, eocd + 12);
  let cdOffset = readU32(bytes, eocd + 16);

  // ZIP64: EOCD locator sits immediately before EOCD.
  if (
    (entriesTotal === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocd >= 20 &&
    readU32(bytes, eocd - 20) === 0x07064b50
  ) {
    const z64Eocd = readU32(bytes, eocd - 20 + 8);
    if (z64Eocd + 56 <= bytes.length && readU32(bytes, z64Eocd) === 0x06064b50) {
      entriesTotal = readU64(bytes, z64Eocd + 32);
      cdSize = readU64(bytes, z64Eocd + 40);
      cdOffset = readU64(bytes, z64Eocd + 48);
    }
  }

  if (entriesTotal > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive rejected: too many entries (${entriesTotal}).`);
  }
  if (cdOffset + cdSize > bytes.length) {
    throw new Error('Archive rejected: central directory extends beyond file bounds.');
  }

  const decoder = new TextDecoder('utf-8');
  const out: ZipCentralEntry[] = [];
  let pos = cdOffset;
  for (let n = 0; n < entriesTotal; n++) {
    if (pos + 46 > bytes.length || readU32(bytes, pos) !== 0x02014b50) {
      throw new Error('Archive rejected: corrupt central directory record.');
    }
    const flags = readU16(bytes, pos + 8);
    const method = readU16(bytes, pos + 10);
    let compressedSize = readU32(bytes, pos + 20);
    let uncompressedSize = readU32(bytes, pos + 24);
    const nameLen = readU16(bytes, pos + 28);
    const extraLen = readU16(bytes, pos + 30);
    const commentLen = readU16(bytes, pos + 32);
    const localOffset = readU32(bytes, pos + 42);
    const nameStart = pos + 46;
    if (nameStart + nameLen > bytes.length) {
      throw new Error('Archive rejected: truncated entry name in central directory.');
    }
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));

    let unverifiable = false;
    // ZIP64 extra field (header id 0x0001) carries the real 64-bit sizes.
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      const extraStart = nameStart + nameLen;
      let ep = extraStart;
      const extraEnd = extraStart + extraLen;
      let found64 = false;
      while (ep + 4 <= extraEnd) {
        const hid = readU16(bytes, ep);
        const hsz = readU16(bytes, ep + 2);
        if (hid === 0x0001) {
          let q = ep + 4;
          if (uncompressedSize === 0xffffffff) {
            if (q + 8 > extraEnd) break;
            uncompressedSize = readU64(bytes, q);
            q += 8;
          }
          if (compressedSize === 0xffffffff) {
            if (q + 8 > extraEnd) break;
            compressedSize = readU64(bytes, q);
            q += 8;
          }
          found64 = true;
          break;
        }
        ep += 4 + hsz;
      }
      if (!found64) unverifiable = true; // sizes not verifiable from spec fields -> caller must reject
    }

    out.push({
      name,
      flags,
      method,
      compressedSize,
      uncompressedSize,
      isDir: name.endsWith('/') || name.endsWith('\\'),
      unverifiable,
    });
    pos = nameStart + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Validates the archive plan (declared sizes, paths, counts) before decompression. */
export function validateZipPlan(entries: ZipCentralEntry[]): { files: ZipCentralEntry[]; totalUncompressed: number } {
  const files: ZipCentralEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const e of entries) {
    if (e.isDir) continue;
    if (e.flags & 0x0001) {
      throw new Error(`Archive rejected: encrypted entry "${e.name}" is not supported.`);
    }
    if (e.unverifiable) {
      throw new Error(`Archive rejected: cannot verify size of ZIP64 entry "${e.name}"; refusing to decompress.`);
    }
    if (!isSafeZipPath(e.name)) {
      throw new Error(`Archive rejected: unsafe path "${e.name}".`);
    }
    if (!ALLOWED_ARCHIVE_EXT.test(e.name)) {
      throw new Error(`Archive rejected: unsupported file type "${e.name}".`);
    }
    const normalized = e.name.normalize('NFC');
    if (seen.has(normalized)) {
      throw new Error(`Archive rejected: duplicate/conflicting entry "${e.name}".`);
    }
    seen.add(normalized);
    if (e.uncompressedSize > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`Archive rejected: entry "${e.name}" exceeds per-file limit (${MAX_SINGLE_ENTRY_BYTES / 1048576} MB).`);
    }
    total += e.uncompressedSize;
    if (total > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error(`Archive rejected: cumulative uncompressed size exceeds ${MAX_ZIP_UNCOMPRESSED_BYTES / 1048576} MB.`);
    }
    files.push(e);
  }
  if (files.length === 0) throw new Error('Archive rejected: no files found.');
  if (files.length > MAX_ZIP_ENTRIES) throw new Error('Archive rejected: too many entries.');
  return { files, totalUncompressed: total };
}

/** Extracts one entry while enforcing the ACTUAL decompressed size caps. */
async function extractEntryCapped(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entry: any,
  state: { running: number },
  label: string
): Promise<Uint8Array> {
  const u8: Uint8Array = await entry.async('uint8array');
  if (u8.byteLength > MAX_SINGLE_ENTRY_BYTES) {
    throw new Error(`Archive rejected: "${label}" decompresses beyond the per-file limit.`);
  }
  state.running += u8.byteLength;
  if (state.running > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error(`Archive rejected: cumulative decompressed data exceeds ${MAX_ZIP_UNCOMPRESSED_BYTES / 1048576} MB.`);
  }
  return u8;
}

/** Deterministic archive path for a frame's original file (export + import must agree). */
export function frameArchivePath(frame: { id: string; name: string }): string {
  return `frames/${frame.id}_${sanitizeFilename(frame.name)}`;
}

export async function importProjectArchiveZip(file: File | Blob): Promise<ProjectRecord> {
  if (file.size > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error(`Archive file exceeds maximum supported size (${MAX_ZIP_UNCOMPRESSED_BYTES / 1048576} MB).`);
  }
  const buf = await file.arrayBuffer();
  const raw = new Uint8Array(buf);

  // 1) Validate the declared plan from the raw central directory BEFORE decompressing anything.
  const plan = validateZipPlan(parseZipCentralDirectory(raw));
  const zip = await JSZip.loadAsync(raw);
  const entryNames = new Set(plan.files.map((f) => f.name));

  // 2) Read + validate project.json structure before touching storage.
  const projEntry = zip.file('project.json');
  if (!projEntry) throw new Error('Invalid .dcap.zip archive: missing project.json.');
  const state = { running: 0 };
  const jsonU8 = await extractEntryCapped(projEntry, state, 'project.json');
  if (jsonU8.byteLength > MAX_PROJECT_JSON_BYTES) {
    throw new Error('Invalid .dcap.zip archive: project.json too large.');
  }
  let parsed: Partial<ProjectRecord>;
  try {
    parsed = JSON.parse(new TextDecoder().decode(jsonU8)) as Partial<ProjectRecord>;
  } catch {
    throw new Error('Invalid .dcap.zip archive: project.json is not valid JSON.');
  }
  if (!parsed || typeof parsed.name !== 'string' || !Array.isArray(parsed.frames)) {
    throw new Error('Invalid project.json schema in archive.');
  }
  if (parsed.frames.length > MAX_ARCHIVE_FRAMES) {
    throw new Error(`Invalid project.json: too many frames (${parsed.frames.length}).`);
  }
  for (const f of parsed.frames) {
    if (!f || typeof f.id !== 'string' || typeof f.name !== 'string' || f.id.includes('/') || f.name.includes('/')) {
      throw new Error('Invalid project.json: frame entries must have safe id/name strings.');
    }
  }

  // 3) Write everything under a brand-new project id; on ANY failure remove the partial tree.
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    const frames: FrameRecord[] = [];
    for (const oldF of parsed.frames) {
      if (!oldF || !oldF.id || !oldF.name) continue;
      const expectedPath = frameArchivePath(oldF);
      const matchedKey = entryNames.has(expectedPath)
        ? expectedPath
        : plan.files.find((k) => k.name.startsWith(`frames/${oldF.id}_`))?.name;
      if (!matchedKey) continue;

      const u8 = await extractEntryCapped(zip.file(matchedKey)!, state, matchedKey);
      const meta = parseImageMetadata(u8);
      if (meta.format === 'unknown') {
        throw new Error(`Frame ${oldF.name} is not a recognized image format.`);
      }

      const blobKey = `projects/${newId}/frames/${oldF.id}_${sanitizeFilename(oldF.name)}`;
      await putBlob(blobKey, new Blob([u8.slice()], { type: meta.mime }));

      let thumbKey: string | undefined;
      const thumbEntry = zip.file(`thumbs/${oldF.id}.jpg`);
      if (thumbEntry) {
        const tb = await extractEntryCapped(thumbEntry, state, `thumbs/${oldF.id}.jpg`);
        thumbKey = `projects/${newId}/thumbs/${oldF.id}.jpg`;
        await putBlob(thumbKey, new Blob([tb.slice()], { type: 'image/jpeg' }));
      }

      frames.push({ ...oldF, blobKey, thumbKey, meta });
    }

    const result = parsed.result;
    if (result && result.runId && typeof result.runId === 'string' && isSafeZipPath(`runs/${result.runId}/tiles/x`)) {
      const ext = tileExtension(result.tileFormat ?? 'png');
      const prefix = `runs/${result.runId}/tiles/`;
      const tileEntries = plan.files.filter((k) => k.name.startsWith(prefix));
      for (const tk of tileEntries) {
        const rel = tk.name.slice(prefix.length).replace(/\.(png|jpg|jpeg|webp)$/i, '');
        if (!/^[0-9]+\/[0-9]+_[0-9]+$/.test(rel)) {
          throw new Error(`Archive rejected: invalid tile path "${tk.name}".`);
        }
        const bytes = await extractEntryCapped(zip.file(tk.name)!, state, tk.name);
        const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
        await putBlob(`projects/${newId}/runs/${result.runId}/tiles/${rel}`, new Blob([bytes.slice()], { type: mime }));
      }
    }

    const record: ProjectRecord = {
      id: newId,
      name: parsed.name,
      description: typeof parsed.description === 'string' ? parsed.description : '',
      category: parsed.category ?? 'custom',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: result ? 'fused' : frames.some((f) => f.reg?.status === 'verified') ? 'registered' : 'draft',
      frames,
      coverage: parsed.coverage,
      result,
      edits: parsed.edits ?? {
        rot90: 0,
        flipH: false,
        flipV: false,
        angle: 0,
        color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 },
        overrides: [],
      },
      calibration: parsed.calibration,
      measurements: Array.isArray(parsed.measurements) ? parsed.measurements : [],
      referencePoints: Array.isArray(parsed.referencePoints) ? parsed.referencePoints : [],
      settings: parsed.settings ?? defaultFusionSettings(),
      storageBytes: 0,
      planaritySuspect: parsed.planaritySuspect,
    };

    return await saveProject(record);
  } catch (err) {
    // Never leave a half-imported project tree behind; the current project is untouched.
    await deletePrefix(`projects/${newId}`).catch(() => undefined);
    throw err;
  }
}

export interface StandaloneGalleryOptions {
  title: string;
  subtitle: string;
  defaultLang: 'en' | 'ar';
  defaultTheme: 'dark' | 'light';
  includeMeasurements: boolean;
  includeSourceFrames?: boolean;
  /** Re-encode raw source frames to baseline JPEG (drops EXIF/GPS). Off = byte-identical copy. */
  stripExif?: boolean;
  onProgress?: (fraction: number, label: string) => void;
}

/**
 * Re-encodes an image through a canvas, which drops all EXIF/ICC/GPS metadata.
 * Used only for the optional "include raw sources" gallery package when the
 * user explicitly asked to strip metadata. .dcap.zip backups always keep the
 * original bytes untouched.
 */
async function stripMetadataBlob(src: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(src);
  try {
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable for metadata stripping.');
    ctx.drawImage(bmp, 0, 0);
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
    c.width = 0;
    c.height = 0;
    if (!out) throw new Error('Failed to re-encode source frame without metadata.');
    return out;
  } finally {
    bmp.close();
  }
}

export async function exportStandaloneGalleryZip(
  project: ProjectRecord,
  opts: StandaloneGalleryOptions
): Promise<Blob> {
  const manifest = project.result;
  if (!manifest) throw new Error('Fuse the project before exporting an Interactive Product Gallery.');

  const zip = new JSZip();
  const ext = tileExtension(manifest.tileFormat);
  zip.file('image.dzi', buildDziXml(manifest));
  await addPyramidToZip(zip, project, 'image_files', (f, d) => onProgress(f, d));

  function onProgress(f: number, d?: string) {
    opts.onProgress?.(f, `Packing gallery tiles ${d ?? ''}`);
  }

  // Generate thumb.jpg from lowest full-frame level
  const lvl0 = await getBlob(`projects/${project.id}/runs/${manifest.runId}/tiles/0/0_0`);
  if (lvl0) {
    zip.file('thumb.jpg', lvl0);
  } else {
    const ov = project.frames.find((f) => f.role === 'overview');
    if (ov) {
      const ovBlob = await getBlob(ov.blobKey);
      if (ovBlob) zip.file('thumb.jpg', ovBlob);
    }
  }

  const measurementsPayload = opts.includeMeasurements
    ? project.measurements.map((m) => {
        const res = computeMeasurement(m.x1, m.y1, m.x2, m.y2, project.calibration, project.frames);
        return {
          id: m.id,
          label: m.label,
          note: m.note ?? '',
          nx1: m.x1 / manifest.overviewWidth,
          ny1: m.y1 / manifest.overviewHeight,
          nx2: m.x2 / manifest.overviewWidth,
          ny2: m.y2 / manifest.overviewHeight,
          text:
            res.calibrated && res.value !== undefined
              ? `${res.value.toFixed(1)} ± ${res.sigma?.toFixed(1) ?? '0.0'} ${res.unit}`
              : `${Math.round(res.canvasPx)} px`,
        };
      })
    : [];

  const galleryMeta = {
    title: opts.title,
    subtitle: opts.subtitle,
    defaultLang: opts.defaultLang,
    defaultTheme: opts.defaultTheme,
    width: manifest.width,
    height: manifest.height,
    tileSize: manifest.tileSize,
    maxLevel: manifest.maxLevel,
    format: ext,
    scale: manifest.scale,
    outputMP: Number(manifest.stats.outputMP.toFixed(1)),
    estimatedDetailMP: Number(manifest.stats.estimatedDetailMP.toFixed(1)),
    measurements: measurementsPayload,
  };

  zip.file('metadata.json', JSON.stringify(galleryMeta, null, 2));
  zip.file('gallery-config.js', `window.DC_GALLERY_CONFIG = ${JSON.stringify(galleryMeta)};\n`);

  if (opts.includeSourceFrames) {
    for (const f of project.frames) {
      if (f.removed) continue;
      const b = await getBlob(f.blobKey);
      if (!b) continue;
      if (opts.stripExif) {
        // Lossy re-encode to strip EXIF/GPS; only when the user opted in.
        zip.file(`source_frames/${sanitizeFilename(f.name)}`, await stripMetadataBlob(b));
      } else {
        zip.file(`source_frames/${sanitizeFilename(f.name)}`, b);
      }
    }
  }

  zip.file('gallery.css', STANDALONE_GALLERY_CSS);
  zip.file('gallery.js', STANDALONE_GALLERY_JS);
  zip.file('index.html', buildStandaloneGalleryHtml(opts));
  zip.file('EMBED-GUIDE.txt', STANDALONE_EMBED_GUIDE);

  opts.onProgress?.(0.92, 'Compressing gallery package');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

function escapeHtmlAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildStandaloneGalleryHtml(opts: StandaloneGalleryOptions): string {
  const dir = opts.defaultLang === 'ar' ? 'rtl' : 'ltr';
  const themeClass = opts.defaultTheme === 'dark' ? 'dc-dark' : 'dc-light';
  const safeTitle = escapeHtmlAttr(opts.title);
  const safeSub = escapeHtmlAttr(opts.subtitle);
  return `<!doctype html>
<html lang="${opts.defaultLang}" dir="${dir}" class="${themeClass}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="./gallery.css" />
</head>
<body>
  <div class="dc-shell">
    <header class="dc-bar">
      <div class="dc-title-wrap">
        <h1 id="dc-title">${safeTitle}</h1>
        <p id="dc-subtitle">${safeSub}</p>
      </div>
      <div class="dc-actions">
        <span id="dc-zoom-readout" class="dc-mono">100%</span>
        <button id="dc-btn-out" type="button" aria-label="Zoom out">-</button>
        <button id="dc-btn-in" type="button" aria-label="Zoom in">+</button>
        <button id="dc-btn-fit" type="button">Fit</button>
        <button id="dc-btn-100" type="button">100%</button>
        <button id="dc-btn-measure" type="button" hidden>Measure</button>
        <button id="dc-btn-full" type="button">Fullscreen</button>
      </div>
    </header>
    <main class="dc-stage-wrap">
      <canvas id="dc-canvas"></canvas>
      <div id="dc-minimap" class="dc-minimap">
        <img src="./thumb.jpg" alt="" />
        <div id="dc-mini-box" class="dc-mini-box"></div>
      </div>
    </main>
  </div>
  <script src="./gallery-config.js"></script>
  <script src="./gallery.js"></script>
</body>
</html>
`;
}

const STANDALONE_GALLERY_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow:hidden}
html.dc-dark{background:#090d16;color:#f1f5f9}
html.dc-light{background:#f8fafc;color:#0f172a}
.dc-shell{display:flex;flex-direction:column;height:100%}
.dc-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;border-bottom:1px solid rgba(148,163,184,.2);backdrop-filter:blur(8px)}
.dc-title-wrap h1{font-size:15px;font-weight:600;line-height:1.2}
.dc-title-wrap p{font-size:12px;opacity:.72;margin-top:2px}
.dc-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dc-mono{font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;padding:0 6px;font-variant-numeric:tabular-nums}
button{cursor:pointer;border:1px solid rgba(148,163,184,.3);background:transparent;color:inherit;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:500}
button:hover{background:rgba(148,163,184,.14)}
button[aria-pressed="true"]{background:#0284c7;color:#fff;border-color:#0284c7}
.dc-stage-wrap{position:relative;flex:1;overflow:hidden;touch-action:none}
#dc-canvas{display:block;width:100%;height:100%;cursor:grab}
#dc-canvas:active{cursor:grabbing}
.dc-minimap{position:absolute;right:14px;bottom:14px;width:128px;border:1px solid rgba(148,163,184,.35);border-radius:8px;overflow:hidden;background:rgba(9,13,22,.72);pointer-events:none}
.dc-minimap img{display:block;width:100%;height:auto;opacity:.85}
.dc-mini-box{position:absolute;border:1.5px solid #38bdf8;background:rgba(56,189,248,.16)}
@media(max-width:640px){.dc-title-wrap p{display:none}.dc-minimap{width:92px}}
`;

const STANDALONE_GALLERY_JS = `(function(){
  var cfg = window.DC_GALLERY_CONFIG;
  if (!cfg) return;
  var canvas = document.getElementById('dc-canvas');
  var ctx = canvas.getContext('2d');
  var zoomOutEl = document.getElementById('dc-zoom-readout');
  var miniBox = document.getElementById('dc-mini-box');
  var miniImg = document.querySelector('#dc-minimap img');
  var btnMeasure = document.getElementById('dc-btn-measure');
  var showMeasures = cfg.measurements && cfg.measurements.length > 0;
  if (showMeasures) {
    btnMeasure.hidden = false;
    btnMeasure.setAttribute('aria-pressed', 'true');
  }

  var tileCache = new Map();
  var maxTiles = 220;
  var cam = { cx: cfg.width * 0.5, cy: cfg.height * 0.5, zoom: 1 };
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var vw = 1, vh = 1;

  function fitZoom() {
    return Math.min(vw / cfg.width, vh / cfg.height) * 0.94;
  }

  function resize() {
    var rect = canvas.getBoundingClientRect();
    vw = Math.max(1, rect.width);
    vh = Math.max(1, rect.height);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    if (!cam.initialized) {
      cam.zoom = fitZoom();
      cam.initialized = true;
    }
    scheduleDraw();
  }

  function clampCam() {
    var minZ = fitZoom() * 0.5;
    var maxZ = 4.0;
    cam.zoom = Math.max(minZ, Math.min(maxZ, cam.zoom));
    cam.cx = Math.max(0, Math.min(cfg.width, cam.cx));
    cam.cy = Math.max(0, Math.min(cfg.height, cam.cy));
  }

  function getTile(level, c, r) {
    var key = level + '/' + c + '_' + r;
    var hit = tileCache.get(key);
    if (hit) return hit;
    var entry = { img: new Image(), loaded: false };
    entry.img.onload = function() { entry.loaded = true; scheduleDraw(); };
    entry.img.src = './image_files/' + level + '/' + c + '_' + r + '.' + cfg.format;
    if (tileCache.size >= maxTiles) {
      var firstKey = tileCache.keys().next().value;
      tileCache.delete(firstKey);
    }
    tileCache.set(key, entry);
    return entry;
  }

  var raf = 0;
  function scheduleDraw() {
    if (raf) return;
    raf = requestAnimationFrame(function() {
      raf = 0;
      draw();
    });
  }

  function draw() {
    clampCam();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    var level = cfg.maxLevel;
    while (level > 0 && cam.zoom < (1 / Math.pow(2, cfg.maxLevel - level)) * 0.72) {
      level--;
    }
    var lvlDiv = Math.pow(2, cfg.maxLevel - level);
    var lw = Math.max(1, Math.ceil(cfg.width / lvlDiv));
    var lh = Math.max(1, Math.ceil(cfg.height / lvlDiv));
    var tileScreen = cfg.tileSize * lvlDiv * cam.zoom;
    var leftImg = cam.cx - (vw * 0.5) / cam.zoom;
    var topImg = cam.cy - (vh * 0.5) / cam.zoom;
    var rightImg = cam.cx + (vw * 0.5) / cam.zoom;
    var bottomImg = cam.cy + (vh * 0.5) / cam.zoom;

    var c0 = Math.max(0, Math.floor(leftImg / (cfg.tileSize * lvlDiv)));
    var r0 = Math.max(0, Math.floor(topImg / (cfg.tileSize * lvlDiv)));
    var c1 = Math.min(Math.ceil(lw / cfg.tileSize) - 1, Math.floor(rightImg / (cfg.tileSize * lvlDiv)));
    var r1 = Math.min(Math.ceil(lh / cfg.tileSize) - 1, Math.floor(bottomImg / (cfg.tileSize * lvlDiv)));

    var baseTile = getTile(0, 0, 0);
    if (baseTile.loaded) {
      var sx0 = (0 - cam.cx) * cam.zoom + vw * 0.5;
      var sy0 = (0 - cam.cy) * cam.zoom + vh * 0.5;
      ctx.drawImage(baseTile.img, sx0, sy0, cfg.width * cam.zoom, cfg.height * cam.zoom);
    }

    for (var r = r0; r <= r1; r++) {
      for (var c = c0; c <= c1; c++) {
        var t = getTile(level, c, r);
        if (!t.loaded) continue;
        var dx = (c * cfg.tileSize * lvlDiv - cam.cx) * cam.zoom + vw * 0.5;
        var dy = (r * cfg.tileSize * lvlDiv - cam.cy) * cam.zoom + vh * 0.5;
        var dw = t.img.naturalWidth * lvlDiv * cam.zoom;
        var dh = t.img.naturalHeight * lvlDiv * cam.zoom;
        ctx.drawImage(t.img, dx, dy, dw + 0.5, dh + 0.5);
      }
    }

    if (showMeasures && cfg.measurements) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.font = '600 12px system-ui, sans-serif';
      for (var i = 0; i < cfg.measurements.length; i++) {
        var m = cfg.measurements[i];
        var x1 = (m.nx1 * cfg.width - cam.cx) * cam.zoom + vw * 0.5;
        var y1 = (m.ny1 * cfg.height - cam.cy) * cam.zoom + vh * 0.5;
        var x2 = (m.nx2 * cfg.width - cam.cx) * cam.zoom + vw * 0.5;
        var y2 = (m.ny2 * cfg.height - cam.cy) * cam.zoom + vh * 0.5;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        var mx = (x1 + x2) * 0.5, my = (y1 + y2) * 0.5;
        var txt = m.label + ': ' + m.text;
        var tw = ctx.measureText(txt).width + 12;
        ctx.fillStyle = 'rgba(9,13,22,.82)';
        ctx.fillRect(mx - tw * 0.5, my - 22, tw, 18);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(txt, mx - tw * 0.5 + 6, my - 9);
      }
    }

    zoomOutEl.textContent = Math.round(cam.zoom * 100) + '%';
    if (miniImg && miniImg.clientWidth > 0 && miniImg.clientHeight > 0) {
      var mw = miniImg.clientWidth, mh = miniImg.clientHeight;
      var l = Math.max(0, leftImg / cfg.width), t2 = Math.max(0, topImg / cfg.height);
      var wFrac = Math.min(1, (rightImg - leftImg) / cfg.width);
      var hFrac = Math.min(1, (bottomImg - topImg) / cfg.height);
      miniBox.style.left = (l * mw) + 'px';
      miniBox.style.top = (t2 * mh) + 'px';
      miniBox.style.width = Math.max(6, wFrac * mw) + 'px';
      miniBox.style.height = Math.max(6, hFrac * mh) + 'px';
    }
  }

  function zoomAround(factor, sx, sy) {
    var wx = cam.cx + (sx - vw * 0.5) / cam.zoom;
    var wy = cam.cy + (sy - vh * 0.5) / cam.zoom;
    cam.zoom *= factor;
    clampCam();
    cam.cx = wx - (sx - vw * 0.5) / cam.zoom;
    cam.cy = wy - (sy - vh * 0.5) / cam.zoom;
    scheduleDraw();
  }

  var pointers = new Map();
  var lastPinchDist = 0;
  canvas.addEventListener('pointerdown', function(e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', function(e) {
    if (!pointers.has(e.pointerId)) return;
    var prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      cam.cx -= (e.clientX - prev.x) / cam.zoom;
      cam.cy -= (e.clientY - prev.y) / cam.zoom;
      scheduleDraw();
    } else if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      var rect = canvas.getBoundingClientRect();
      if (lastPinchDist > 0 && dist > 0) {
        zoomAround(dist / lastPinchDist, (pts[0].x + pts[1].x) * 0.5 - rect.left, (pts[0].y + pts[1].y) * 0.5 - rect.top);
      }
      lastPinchDist = dist;
    }
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', function(e) {
    e.preventDefault();
    var rect = canvas.getBoundingClientRect();
    zoomAround(e.deltaY < 0 ? 1.18 : 0.85, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  canvas.addEventListener('dblclick', function(e) {
    var rect = canvas.getBoundingClientRect();
    zoomAround(2, e.clientX - rect.left, e.clientY - rect.top);
  });

  document.getElementById('dc-btn-in').onclick = function() { zoomAround(1.35, vw * 0.5, vh * 0.5); };
  document.getElementById('dc-btn-out').onclick = function() { zoomAround(0.74, vw * 0.5, vh * 0.5); };
  document.getElementById('dc-btn-fit').onclick = function() { cam.cx = cfg.width * 0.5; cam.cy = cfg.height * 0.5; cam.zoom = fitZoom(); scheduleDraw(); };
  document.getElementById('dc-btn-100').onclick = function() { cam.zoom = 1.0; scheduleDraw(); };
  btnMeasure.onclick = function() {
    showMeasures = !showMeasures;
    btnMeasure.setAttribute('aria-pressed', showMeasures ? 'true' : 'false');
    scheduleDraw();
  };
  document.getElementById('dc-btn-full').onclick = function() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
    else document.exitFullscreen && document.exitFullscreen();
  };
  window.addEventListener('resize', resize);
  resize();
})();`;

const STANDALONE_EMBED_GUIDE = `Detailed Capture Studio — Standalone Interactive Product Gallery
================================================================

1. Upload the extracted contents of this ZIP folder to any static directory
   (e.g. Hostinger public_html/products/artisan-rug/).
2. Embed on Shopify, WooCommerce, WordPress, or any product page with an iframe:

   <iframe
     src="https://your-domain.com/products/artisan-rug/index.html"
     title="High-Resolution Product Detail Viewer"
     style="width:100%;height:560px;border:0;border-radius:12px;"
     loading="lazy"
     allowfullscreen>
   </iframe>

3. Zero external scripts or CDNs are required. All zoom tiles, metadata,
   and interactive pan/zoom/pinch controls are self-contained inside this folder.
`;
