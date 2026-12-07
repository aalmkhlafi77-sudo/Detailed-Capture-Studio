// Hardened ZIP archive builders & importer:
// 1. Deep Zoom (.dzi + image_files/) ZIP
// 2. Restorable .dcap.zip Project Backup + Safe Importer (Zip Slip & Zip Bomb guards)
// 3. Standalone Interactive E-Commerce Product Gallery ZIP (zero external CDN calls, static-host ready)
import JSZip from 'jszip';
import { MAX_IMPORT_PIXELS, parseImageMetadata, sanitizeFilename } from './exif';
import { computeMeasurement } from './measure';
import { isSafeZipPath, openProjectZip } from './archiveZipReader';
import { deletePrefix, getBlob, putBlob } from '../storage/opfs';
import { computeInputHash, defaultFusionSettings, saveProject } from '../storage/projectDb';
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

export { isSafeZipPath, parseZipCentralDirectory, validateZipPlan } from './archiveZipReader';

const MAX_ARCHIVE_FRAMES = 512;
const MAX_PROJECT_JSON_BYTES = 8 * 1024 * 1024;

function isArchiveId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 200 && isSafeZipPath(id) && !id.includes('/');
}

/** Deterministic archive path for a frame's original file (export + import must agree). */
export function frameArchivePath(frame: { id: string; name: string }): string {
  return `frames/${frame.id}_${sanitizeFilename(frame.name)}`;
}

async function inspectArchivedImage(image: Blob) {
  const type = 'application/octet-stream';
  const headerLimit = 2 * 1024 * 1024;
  const head = new Uint8Array(await image.slice(0, headerLimit).arrayBuffer());
  if (image.size <= headerLimit) return parseImageMetadata(head, type);
  const tail = new Uint8Array(await image.slice(-64 * 1024).arrayBuffer());
  return parseImageMetadata(head, type, { tail });
}

export async function importProjectArchiveZip(file: File | Blob, signal?: AbortSignal): Promise<ProjectRecord> {
  const zip = await openProjectZip(file, signal);
  const entryNames = new Set(zip.files.map((entry) => entry.name));
  if (!entryNames.has('project.json')) throw new Error('Invalid .dcap.zip archive: missing project.json.');
  const projectJson = await zip.read('project.json', MAX_PROJECT_JSON_BYTES);
  let parsed: Partial<ProjectRecord>;
  try {
    parsed = JSON.parse(await projectJson.text()) as Partial<ProjectRecord>;
  } catch {
    throw new Error('Invalid .dcap.zip archive: project.json is not valid JSON.');
  }
  if (!parsed || typeof parsed.name !== 'string' || !Array.isArray(parsed.frames)) {
    throw new Error('Invalid project.json schema in archive.');
  }
  if (parsed.frames.length > MAX_ARCHIVE_FRAMES) {
    throw new Error('Invalid project.json: too many frames.');
  }
  const frameIds = new Set<string>();
  for (const frame of parsed.frames) {
    if (!frame || !isArchiveId(frame.id) || typeof frame.name !== 'string' || !frame.name || /[\/\\\u0000-\u001f]/.test(frame.name)) {
      throw new Error('Invalid project.json: frame entries must have safe id/name strings.');
    }
    const key = frame.id.normalize('NFC').toLowerCase();
    if (frameIds.has(key)) throw new Error('Invalid project.json: duplicate frame ID.');
    frameIds.add(key);
  }
  const result = parsed.result;
  if (result != null && (!isArchiveId(result.runId) || !['png', 'jpeg', 'webp'].includes(result.tileFormat ?? 'png'))) {
    throw new Error('Invalid project.json: invalid result run or tile format.');
  }

  // The project is published in IndexedDB only after all writes under its new ID succeed.
  const newId = `proj_${crypto.randomUUID()}`;
  try {
    const frames: FrameRecord[] = [];
    const usedFrames = new Set<string>();
    for (const oldF of parsed.frames) {
      const expectedPath = frameArchivePath(oldF);
      const matchedKey = entryNames.has(expectedPath)
        ? expectedPath
        : zip.files.find((k) => k.name.startsWith(`frames/${oldF.id}_`))?.name;
      if (!matchedKey) continue;
      if (usedFrames.has(matchedKey)) throw new Error('Archive rejected: multiple frames refer to the same file.');
      usedFrames.add(matchedKey);

      const image = await zip.read(matchedKey);
      const meta = await inspectArchivedImage(image);
      if (meta.format === 'unknown') {
        throw new Error(`Frame ${oldF.name} is not a recognized image format.`);
      }
      if (meta.width <= 0 || meta.height <= 0 || meta.width * meta.height > MAX_IMPORT_PIXELS) {
        throw new Error(`Frame ${oldF.name} exceeds safe image dimensions or has invalid dimensions.`);
      }
      const blobKey = `projects/${newId}/frames/${oldF.id}_${sanitizeFilename(oldF.name)}`;
      signal?.throwIfAborted();
      await putBlob(blobKey, image.slice(0, image.size, meta.mime), { strict: true });

      let thumbKey: string | undefined;
      const thumbPath = `thumbs/${oldF.id}.jpg`;
      if (entryNames.has(thumbPath)) {
        const thumb = await zip.read(thumbPath);
        thumbKey = `projects/${newId}/${thumbPath}`;
        signal?.throwIfAborted();
        await putBlob(thumbKey, thumb.slice(0, thumb.size, 'image/jpeg'), { strict: true });
      }
      frames.push({ ...oldF, blobKey, thumbKey, meta });
    }

    if (result) {
      const ext = tileExtension(result.tileFormat ?? 'png');
      const prefix = `runs/${result.runId}/tiles/`;
      const seenTiles = new Set<string>();
      for (const { name } of zip.files) {
        if (!name.startsWith(prefix)) continue;
        const rel = name.slice(prefix.length).replace(/\.(png|jpg|jpeg|webp)$/i, '');
        if (!/^[0-9]+\/[0-9]+_[0-9]+$/.test(rel) || seenTiles.has(rel)) {
          throw new Error(`Archive rejected: invalid or duplicate tile path "${name}".`);
        }
        seenTiles.add(rel);
        const tile = await zip.read(name);
        const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
        signal?.throwIfAborted();
        await putBlob(`projects/${newId}/runs/${result.runId}/tiles/${rel}`, tile.slice(0, tile.size, mime), { strict: true });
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

    if (result && !result.stale && frames.length === parsed.frames.length &&
        result.inputHash === computeInputHash(parsed.frames, record.edits.overrides, record.settings)) {
      // The saved hash includes blob keys. Only a current result remains current after remapping them.
      record.result = { ...result, inputHash: computeInputHash(frames, record.edits.overrides, record.settings) };
    }
    return await saveProject(record, signal);
  } catch (err) {
    try {
      await deletePrefix(`projects/${newId}`, { strict: true });
    } catch (cleanupError) {
      throw new AggregateError([err, cleanupError], 'Import failed and temporary files could not be removed.');
    }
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
  const isAr = opts.defaultLang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const themeClass = opts.defaultTheme === 'dark' ? 'dc-dark' : 'dc-light';
  const safeTitle = escapeHtmlAttr(opts.title);
  const safeSub = escapeHtmlAttr(opts.subtitle);
  const fitLabel = isAr ? 'ملاءمة' : 'Fit';
  const measureLabel = isAr ? 'القياسات' : 'Measure';
  const fullLabel = isAr ? 'ملء الشاشة' : 'Fullscreen';
  const zoomOutAria = isAr ? 'تصغير' : 'Zoom out';
  const zoomInAria = isAr ? 'تكبير' : 'Zoom in';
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
        <span id="dc-zoom-readout" class="dc-mono" dir="ltr">100%</span>
        <button id="dc-btn-out" type="button" aria-label="${zoomOutAria}">-</button>
        <button id="dc-btn-in" type="button" aria-label="${zoomInAria}">+</button>
        <button id="dc-btn-fit" type="button">${fitLabel}</button>
        <button id="dc-btn-100" type="button" dir="ltr">100%</button>
        <button id="dc-btn-measure" type="button" hidden>${measureLabel}</button>
        <button id="dc-btn-full" type="button">${fullLabel}</button>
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
.dc-minimap{position:absolute;inset-inline-end:14px;bottom:14px;width:128px;border:1px solid rgba(148,163,184,.35);border-radius:8px;overflow:hidden;background:rgba(9,13,22,.72);pointer-events:none}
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
