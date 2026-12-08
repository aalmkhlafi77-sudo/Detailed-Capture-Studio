import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';

import {
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_SWATCH_BAR,
  DEFAULT_TRANSFORM,
  DEFAULT_VISIBLE_TEXT_BG,
  SCHEMA_VERSION,
  isTextBackgroundTransparent,
  migrateTemplateProject,
  toggleTextBackgroundPatch,
} from '../src/features/template-composer/engine/templateSchema.ts';
import { renderComposition } from '../src/features/template-composer/engine/compositionRenderer.ts';
import { getTemplateById, renderThumbnailSVGFromLayout } from '../src/features/template-composer/engine/templateRegistry.ts';
import {
  buildTemplateArchiveZipBlob,
  deleteTemplateProject,
  getTemplateProject,
  importProjectZipBackup,
  resetTemplateDBConnection,
  saveTemplateProject,
} from '../src/features/template-composer/storage/templateProjectStorage.ts';
import type { TemplateProjectRecord, TextElementRecord } from '../src/features/template-composer/types/template.ts';

function makeSampleText(overrides: Partial<TextElementRecord> = {}): TextElementRecord {
  return {
    id: 'txt_sample_1',
    fieldType: 'title',
    labelAr: 'العنوان',
    labelEn: 'Title',
    text: 'تشكيلة الصيف 2026',
    rect: { x: 0.1, y: 0.12, w: 0.8, h: 0.15 },
    fontSize: 36,
    color: '#ffffff',
    bgColor: 'rgba(225, 29, 72, 0.90)',
    padding: 12,
    fontWeight: 'bold',
    align: 'center',
    visible: true,
    ...overrides,
  };
}

test('toggleTextBackgroundPatch sets bgColor=transparent while preserving previous color and geometry', () => {
  const original = makeSampleText();
  assert.equal(isTextBackgroundTransparent(original), false);

  const toTransparent = toggleTextBackgroundPatch(original, true);
  assert.equal(toTransparent.bgColor, 'transparent');
  assert.equal(toTransparent.savedBgColor, 'rgba(225, 29, 72, 0.90)');

  const updatedTransparent: TextElementRecord = { ...original, ...toTransparent };
  assert.equal(isTextBackgroundTransparent(updatedTransparent), true);
  assert.deepEqual(updatedTransparent.rect, original.rect);
  assert.equal(updatedTransparent.fontSize, original.fontSize);
  assert.equal(updatedTransparent.color, original.color);
  assert.equal(updatedTransparent.align, original.align);
  assert.equal(updatedTransparent.fontWeight, original.fontWeight);
  assert.equal(updatedTransparent.padding, original.padding);
  assert.equal(updatedTransparent.visible, original.visible);

  // Re-enabling restores exact previous rgba bgColor
  const backToVisible = toggleTextBackgroundPatch(updatedTransparent, false);
  assert.equal(backToVisible.bgColor, 'rgba(225, 29, 72, 0.90)');
  assert.equal(backToVisible.savedBgColor, 'rgba(225, 29, 72, 0.90)');
});

test('toggleTextBackgroundPatch handles texts that start transparent cleanly', () => {
  const transparentStart = makeSampleText({ bgColor: 'transparent' });
  assert.equal(isTextBackgroundTransparent(transparentStart), true);

  const visiblePatch = toggleTextBackgroundPatch(transparentStart, false);
  assert.equal(visiblePatch.bgColor, DEFAULT_VISIBLE_TEXT_BG);
  assert.equal(visiblePatch.savedBgColor, DEFAULT_VISIBLE_TEXT_BG);

  const reTransparentPatch = toggleTextBackgroundPatch({ ...transparentStart, ...visiblePatch }, true);
  assert.equal(reTransparentPatch.bgColor, 'transparent');
  assert.equal(reTransparentPatch.savedBgColor, DEFAULT_VISIBLE_TEXT_BG);
});

test('renderComposition skips drawing any box when text bgColor is transparent and draws box when visible', () => {
  const drawOps: Array<{ op: string; fillStyle?: string }> = [];

  const mockCtx: any = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    font: '',
    textBaseline: 'top',
    direction: 'ltr',
    textAlign: 'left',
    clearRect: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    rect: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: () => {},
    clip: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    measureText: (s: string) => ({ width: s.length * 8 }),
    fillRect: () => {
      drawOps.push({ op: 'fillRect', fillStyle: mockCtx.fillStyle });
    },
    fill: () => {
      drawOps.push({ op: 'fill', fillStyle: mockCtx.fillStyle });
    },
    stroke: () => {},
    fillText: () => {
      drawOps.push({ op: 'fillText', fillStyle: mockCtx.fillStyle });
    },
  };

  const mockCanvas: any = {
    width: 1920,
    height: 1080,
    getContext: () => mockCtx,
  };

  const baseLayout = { ...DEFAULT_LAYOUT_SETTINGS(), bgColor: '#111111' };

  // 1. Transparent text background -> should ONLY see background fillRect + fillText, NO fill() box
  drawOps.length = 0;
  renderComposition(
    mockCanvas,
    {
      canvas: { width: 1920, height: 1080 },
      slots: [],
      textElements: [makeSampleText({ bgColor: 'transparent', savedBgColor: 'rgba(225, 29, 72, 0.90)' })],
      swatchBar: null,
      layoutSettings: baseLayout,
    },
    () => null,
    { isExport: true }
  );
  assert.equal(drawOps.some((d) => d.op === 'fill'), false, 'No rounded box fill() should occur for transparent text background');
  assert.equal(drawOps.some((d) => d.op === 'fillText'), true, 'Floating text must still render via fillText()');

  // 2. Visible text background -> should see fill() with exact bgColor + fillText
  drawOps.length = 0;
  renderComposition(
    mockCanvas,
    {
      canvas: { width: 1920, height: 1080 },
      slots: [],
      textElements: [makeSampleText({ bgColor: 'rgba(225, 29, 72, 0.90)' })],
      swatchBar: null,
      layoutSettings: baseLayout,
    },
    () => null,
    { isExport: true }
  );
  assert.equal(
    drawOps.some((d) => d.op === 'fill' && d.fillStyle === 'rgba(225, 29, 72, 0.90)'),
    true,
    'Visible text background must draw filled box'
  );
  assert.equal(drawOps.some((d) => d.op === 'fillText'), true);
});

test('SVG layout thumbnail and schema migration preserve transparent text bg and legacy defaults', () => {
  const t28 = getTemplateById('T28').build();
  // Legacy preset defaults remain unchanged
  assert.equal(t28.texts[0].bgColor, 'rgba(13, 10, 26, 0.80)');
  assert.equal(t28.texts[1].bgColor, 'rgba(255, 255, 255, 0.94)');

  const svgTrans = renderThumbnailSVGFromLayout([], [makeSampleText({ bgColor: 'transparent' })], null);
  assert.ok(svgTrans.includes('fill="none"'));
  assert.ok(svgTrans.includes('stroke-dasharray="2 1.5"'));
});

test('IDB save/restore and .tpl.zip backup preserve transparent bgColor and savedBgColor across round-trips', async () => {
  resetTemplateDBConnection();
  const projectId = `proj_dc29_${Date.now()}`;
  const t28 = getTemplateById('T28').build();
  const titleWithTrans: TextElementRecord = {
    ...t28.texts[0],
    ...toggleTextBackgroundPatch(t28.texts[0], true),
  };

  const proj: TemplateProjectRecord = {
    schemaVersion: SCHEMA_VERSION,
    projectId,
    name: 'DC29 Hero Transparent Test',
    projectType: 'template-composer',
    templateId: 'T28',
    bgVideoAssetId: null,
    bgVideoName: '',
    canvas: { ratio: '16:9', width: 1920, height: 1080 },
    slots: t28.slots.map((s) => ({
      ...s,
      assetId: null,
      fileName: '',
      naturalWidth: 0,
      naturalHeight: 0,
      mimeType: '',
      transform: DEFAULT_TRANSFORM(),
    })),
    textElements: [titleWithTrans, t28.texts[1]],
    swatchBar: t28.swatchBar || DEFAULT_SWATCH_BAR(),
    layoutSettings: { ...DEFAULT_LAYOUT_SETTINGS(), ...(t28.layoutOverride || {}) },
    exportSettings: DEFAULT_EXPORT_SETTINGS(),
    updatedAt: new Date().toISOString(),
  };

  await saveTemplateProject(proj, []);
  const restored = await getTemplateProject(projectId);
  assert.ok(restored);
  assert.equal(restored!.textElements[0].bgColor, 'transparent');
  assert.equal(restored!.textElements[0].savedBgColor, 'rgba(13, 10, 26, 0.80)');
  assert.equal(restored!.textElements[1].bgColor, 'rgba(255, 255, 255, 0.94)');

  // .tpl.zip export & re-import round-trip
  const zipRes = await buildTemplateArchiveZipBlob(restored!, async () => null);
  const imported = await importProjectZipBackup(new File([zipRes.blob], zipRes.filename, { type: 'application/zip' }));
  assert.equal(imported.project.textElements[0].bgColor, 'transparent');
  assert.equal(imported.project.textElements[0].savedBgColor, 'rgba(13, 10, 26, 0.80)');

  // Toggling restored element back to Visible restores original color
  const reVisible = toggleTextBackgroundPatch(imported.project.textElements[0], false);
  assert.equal(reVisible.bgColor, 'rgba(13, 10, 26, 0.80)');

  // Legacy record without savedBgColor migrates without altering default visible bgColor
  const legacyMigrated = migrateTemplateProject({
    ...proj,
    schemaVersion: 2,
    textElements: [t28.texts[0]],
  });
  assert.equal(legacyMigrated.textElements[0].bgColor, 'rgba(13, 10, 26, 0.80)');
  assert.equal(legacyMigrated.textElements[0].savedBgColor, undefined);

  await deleteTemplateProject(projectId);
});
