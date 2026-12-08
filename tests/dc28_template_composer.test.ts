import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';

import {
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_TRANSFORM,
  SCHEMA_VERSION,
  migrateTemplateProject,
} from '../src/features/template-composer/engine/templateSchema.ts';
import {
  generateLayout,
  getAllTemplates,
  getTemplateById,
  renderThumbnailSVG,
} from '../src/features/template-composer/engine/templateRegistry.ts';
import { computeBannerSliceCropRects } from '../src/features/template-composer/engine/bannerSplitter.ts';
import { clampVideoDimensions } from '../src/features/template-composer/engine/compositionExporter.ts';
import {
  buildProjectJSONBlob,
  buildTemplateArchiveZipBlob,
  deleteTemplateProject,
  duplicateTemplateProject,
  getTemplateAsset,
  getTemplateProject,
  importProjectJSON,
  importProjectZipBackup,
  resetTemplateDBConnection,
  saveTemplateProject,
} from '../src/features/template-composer/storage/templateProjectStorage.ts';

test('TemplateRegistry exposes all 28 presets T01..T28 with valid geometry and SVG thumbnails', () => {
  const all = getAllTemplates();
  assert.equal(all.length, 28);
  const ids = new Set(all.map((t) => t.id));
  for (let i = 1; i <= 28; i++) {
    const id = `T${String(i).padStart(2, '0')}`;
    assert.ok(ids.has(id), `Missing preset ${id}`);
    const tpl = getTemplateById(id);
    const svg = renderThumbnailSVG(tpl);
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'));
  }

  // Circle templates T20 & T21
  const t20 = getTemplateById('T20').build();
  assert.equal(t20.slots.length, 3);
  assert.ok(t20.slots.every((s) => s.shape === 'circle'));
  const t21 = getTemplateById('T21').build();
  assert.equal(t21.slots.length, 5);
  assert.ok(t21.slots.every((s) => s.shape === 'circle'));

  // Polygon triangles T22
  const t22 = getTemplateById('T22').build();
  assert.equal(t22.slots.length, 4);
  assert.ok(t22.slots.every((s) => s.shape === 'polygon' && Array.isArray(s.points) && s.points.length === 3));

  // Hero + Floating cards T25..T28
  const t25 = getTemplateById('T25').build();
  assert.equal(t25.slots.filter((s) => s.role === 'floating').length, 3);
  const t28 = getTemplateById('T28').build();
  assert.equal(t28.swatchBar?.enabled, true);
  assert.equal(t28.slots.filter((s) => s.role === 'floating').length, 1);

  // Custom dynamic generator
  const grid = generateLayout({ isGridOnly: true, cols: 2, rows: 3, hasCaptions: true });
  assert.equal(grid.slots.length, 6);
  assert.equal(grid.texts.length, 6);
});

test('migrateTemplateProject upgrades v1 records non-destructively to v4', () => {
  const v1Raw = {
    schemaVersion: 1,
    projectId: 'proj_legacy_v1',
    name: 'Legacy Board',
    projectType: 'template-composer',
    templateId: 'T04',
    canvas: { ratio: '4:5', width: 1080, height: 1350 },
    slots: [
      {
        slotId: 'slot_hero',
        role: 'hero',
        rect: { x: 0, y: 0, w: 1, h: 0.7 },
        assetId: 'asset_old_1',
        fileName: 'rug.jpg',
        naturalWidth: 1200,
        naturalHeight: 1500,
        mimeType: 'image/jpeg',
        transform: { ...DEFAULT_TRANSFORM(), zoom: 1.4 },
      },
    ],
    textElements: [],
    layoutSettings: { margin: 0.03, gap: 0.01, bgColor: '#fafafa' },
    exportSettings: DEFAULT_EXPORT_SETTINGS(),
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const upgraded = migrateTemplateProject(v1Raw);
  assert.equal(upgraded.schemaVersion, SCHEMA_VERSION);
  assert.equal(upgraded.projectId, 'proj_legacy_v1');
  assert.equal(upgraded.slots[0].shape, 'rect');
  assert.equal(upgraded.slots[0].opacity, 1);
  assert.equal(upgraded.slots[0].transform.zoom, 1.4);
  assert.equal(upgraded.bgVideoAssetId, null);
  assert.equal(upgraded.swatchBar.enabled, false);
  assert.equal(typeof upgraded.layoutSettings.bgOverlayOpacity, 'number');
});

test('clampVideoDimensions preserves exact aspect ratio and codec-even bounds', () => {
  assert.deepEqual(clampVideoDimensions(1920, 1080, 1920), { width: 1920, height: 1080 });
  assert.deepEqual(clampVideoDimensions(1080, 1920, 1920), { width: 1080, height: 1920 });
  const tall = clampVideoDimensions(1080, 2400, 1920);
  assert.equal(tall.height, 1920);
  assert.equal(tall.width, 864);
  const wide4k = clampVideoDimensions(3840, 2160, 1920);
  assert.deepEqual(wide4k, { width: 1920, height: 1080 });
});

test('computeBannerSliceCropRects crops proportionately in cover mode and spans full source in stretch mode', () => {
  const slots = [
    { x: 0, y: 0, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  ];
  const coverCrops = computeBannerSliceCropRects(2000, 1000, 1000, 1000, slots, 'cover');
  // 2000x1000 into 1:1 canvas crops centered 1000x1000 -> sx ranges [500..1000] and [1000..1500]
  assert.equal(Math.round(coverCrops[0].sx), 500);
  assert.equal(Math.round(coverCrops[0].sw), 500);
  assert.equal(Math.round(coverCrops[1].sx), 1000);

  const stretchCrops = computeBannerSliceCropRects(2000, 1000, 1000, 1000, slots, 'stretch');
  assert.equal(Math.round(stretchCrops[0].sx), 0);
  assert.equal(Math.round(stretchCrops[0].sw), 1000);
});

test('IDB storage saves, verifies, duplicates blobs, exports/imports .tpl.zip archive and sanitizes unsafe JSON imports', async () => {
  resetTemplateDBConnection();
  const imgBlob = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])], { type: 'image/png' });
  const vidBlob = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], { type: 'video/mp4' });

  const built = getTemplateById('T28').build();
  const projectId = 'proj_dc28_test_1';
  const imgAssetId = 'asset_card_1';
  const vidAssetId = 'vid_hero_1';

  const project = {
    schemaVersion: SCHEMA_VERSION,
    projectId,
    name: 'DC28 Video & Swatch Test',
    projectType: 'template-composer' as const,
    templateId: 'T28',
    bgVideoAssetId: vidAssetId,
    bgVideoName: 'loop.mp4',
    canvas: { ratio: '16:9', width: 1920, height: 1080 },
    slots: built.slots.map((s, idx) => ({
      slotId: s.slotId,
      role: s.role,
      shape: s.shape,
      points: s.points ?? null,
      rect: { ...s.rect },
      opacity: s.opacity,
      cardRotation: s.cardRotation,
      assetId: idx === 1 ? imgAssetId : null,
      fileName: idx === 1 ? 'card.png' : '',
      naturalWidth: idx === 1 ? 800 : 0,
      naturalHeight: idx === 1 ? 1000 : 0,
      mimeType: idx === 1 ? 'image/png' : '',
      transform: DEFAULT_TRANSFORM(),
    })),
    textElements: built.texts,
    swatchBar: built.swatchBar!,
    layoutSettings: { ...DEFAULT_LAYOUT_SETTINGS(), bgOverlayOpacity: 0.35 },
    exportSettings: DEFAULT_EXPORT_SETTINGS(),
    updatedAt: new Date().toISOString(),
  };

  await saveTemplateProject(project, [
    { assetId: imgAssetId, blob: imgBlob, fileName: 'card.png', mimeType: 'image/png', kind: 'image' },
    { assetId: vidAssetId, blob: vidBlob, fileName: 'loop.mp4', mimeType: 'video/mp4', kind: 'video' },
  ]);

  const reloaded = await getTemplateProject(projectId);
  assert.ok(reloaded);
  assert.equal(reloaded.bgVideoAssetId, vidAssetId);
  assert.equal(reloaded.layoutSettings.bgOverlayOpacity, 0.35);

  // Duplicate clones blobs cleanly to new project & asset IDs
  const dup = await duplicateTemplateProject(projectId);
  assert.notEqual(dup.projectId, projectId);
  assert.ok(dup.bgVideoAssetId && dup.bgVideoAssetId !== vidAssetId);
  const dupVid = await getTemplateAsset(dup.bgVideoAssetId);
  assert.ok(dupVid && dupVid.blob.size === vidBlob.size);

  // ZIP complete archive round-trip (images + video)
  const resolver = async (id: string) => {
    const r = await getTemplateAsset(id);
    return r ? { blob: r.blob, fileName: r.fileName, mimeType: r.mimeType } : null;
  };
  const zipRes = await buildTemplateArchiveZipBlob(project, resolver);
  assert.equal(zipRes.includesVideo, true);
  assert.equal(zipRes.assetCount, 2);

  const zipFile = new File([zipRes.blob], zipRes.filename, { type: 'application/zip' });
  const zipImported = await importProjectZipBackup(zipFile);
  assert.equal(zipImported.assets.length, 2);
  assert.ok(zipImported.project.bgVideoAssetId);
  assert.ok(zipImported.assets.some((a) => a.kind === 'video' && a.blob.size === vidBlob.size));

  // JSON roundtrip & XSS sanitization
  const jsonRes = await buildProjectJSONBlob(project, resolver);
  const jsonText = await jsonRes.blob.text();
  const poisoned = JSON.parse(jsonText);
  poisoned.project.name = '<script>alert(1)</script>Hero Board';
  poisoned.project.layoutSettings.bgColor = 'javascript:alert(1)';
  const poisonedFile = new File([JSON.stringify(poisoned)], 'test.json', { type: 'application/json' });
  const jsonImported = await importProjectJSON(poisonedFile);
  assert.equal(jsonImported.project.name, 'alert(1)Hero Board');
  assert.equal(jsonImported.project.layoutSettings.bgColor, '#ffffff');
  assert.ok(jsonImported.assets.length === 2);

  await deleteTemplateProject(projectId);
  await deleteTemplateProject(dup.projectId);
});
