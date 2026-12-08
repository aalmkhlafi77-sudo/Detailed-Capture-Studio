import type {
  ExportSettings,
  ImageSlotRecord,
  ImageTransformState,
  LayoutSettings,
  SlotRole,
  SlotShape,
  SwatchBarConfig,
  TemplateProjectRecord,
  TextElementRecord,
} from '../types/template';

export const SCHEMA_VERSION = 4;
export const SUPPORTED_IMPORT_SCHEMA_VERSIONS = new Set([1, 2, 3, 4]);
export const MAX_JSON_IMPORT_BYTES = 45 * 1024 * 1024; // 45 MB safety cap for JSON backups
export const MAX_ZIP_IMPORT_BYTES = 250 * 1024 * 1024; // 250 MB safety cap for ZIP archives (incl. video)
export const SAFE_JSON_VIDEO_EMBED_BYTES = 20 * 1024 * 1024; // Avoid base64 OOM in JSON; recommend ZIP above this

export const DEFAULT_TRANSFORM = (): ImageTransformState => ({
  fitMode: 'cover',
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
});

export const DEFAULT_LAYOUT_SETTINGS = (): LayoutSettings => ({
  margin: 0.035,
  gap: 0.018,
  borderRadius: 12,
  borderWidth: 0,
  borderColor: '#ffffff',
  shadowBlur: 0,
  emptySlotMode: 'transparent',
  emptySlotColor: 'rgba(139, 92, 246, 0.12)',
  emptySlotBorderColor: 'rgba(139, 92, 246, 0.45)',
  bgType: 'solid',
  bgColor: '#ffffff',
  bgGradientEnd: '#f1ecf9',
  bgOverlayOpacity: 0.22,
  textCardBg: 'rgba(245, 243, 252, 0.92)',
});

export const DEFAULT_SWATCH_BAR = (): SwatchBarConfig => ({
  enabled: false,
  shape: 'rounded',
  size: 46,
  gap: 18,
  borderWidth: 2,
  borderColor: '#ffffff',
  showLabels: false,
  rect: { x: 0.05, y: 0.80, w: 0.90, h: 0.16 },
  items: [
    { id: 'sw_1', color: '#17122b', label: 'أسود ملكي' },
    { id: 'sw_2', color: '#8b5cf6', label: 'بنفسجي' },
    { id: 'sw_3', color: '#d4af37', label: 'ذهبي' },
    { id: 'sw_4', color: '#be123c', label: 'عنابي' },
    { id: 'sw_5', color: '#0f766e', label: 'زمردي' },
  ],
});

export const DEFAULT_EXPORT_SETTINGS = (): ExportSettings => ({
  mimeType: 'image/png',
  scale: 1,
  quality: 0.92,
  filename: 'magic-studio-template',
  videoDurationSec: 5,
  videoSpeed: 1,
  videoEntrance: 'slideUp',
  videoContainer: 'auto',
});

export const RATIO_PRESETS = [
  { group: 'catSquare', items: [{ id: '1:1', label: '1:1', w: 1080, h: 1080 }] },
  {
    group: 'catPortrait',
    items: [
      { id: '2:3', label: '2:3', w: 1000, h: 1500 },
      { id: '3:4', label: '3:4', w: 1080, h: 1440 },
      { id: '3:5', label: '3:5', w: 1080, h: 1800 },
      { id: '4:5', label: '4:5', w: 1080, h: 1350 },
    ],
  },
  {
    group: 'catLandscape',
    items: [
      { id: '3:2', label: '3:2', w: 1500, h: 1000 },
      { id: '4:3', label: '4:3', w: 1440, h: 1080 },
      { id: '5:3', label: '5:3', w: 1500, h: 900 },
      { id: '5:4', label: '5:4', w: 1350, h: 1080 },
      { id: '16:9', label: '16:9', w: 1920, h: 1080 },
      { id: '16:10', label: '16:10', w: 1600, h: 1000 },
    ],
  },
  {
    group: 'catQuick',
    items: [
      { id: '1080x1080', label: '1080×1080', w: 1080, h: 1080 },
      { id: '1080x1350', label: '1080×1350', w: 1080, h: 1350 },
      { id: '1080x1920', label: '1080×1920', w: 1080, h: 1920 },
      { id: '1920x1080', label: '1920×1080', w: 1920, h: 1080 },
      { id: '1600x1200', label: '1600×1200', w: 1600, h: 1200 },
      { id: '2048x2048', label: '2048×2048', w: 2048, h: 2048 },
    ],
  },
];

export function sanitizePlainText(str: unknown, maxLen = 2000): string {
  return String(str ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '')
    .slice(0, maxLen);
}

export function sanitizeColor(val: unknown, fallback = '#ffffff'): string {
  const s = String(val ?? '').trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
  if (s.toLowerCase() === 'transparent') return 'transparent';
  return fallback;
}

export const DEFAULT_VISIBLE_TEXT_BG = 'rgba(15, 11, 30, 0.78)';

export function isTextBackgroundTransparent(txt: Pick<TextElementRecord, 'bgColor'>): boolean {
  const bg = String(txt.bgColor ?? '').trim().toLowerCase();
  return !bg || bg === 'transparent';
}

export function toggleTextBackgroundPatch(
  txt: Pick<TextElementRecord, 'bgColor' | 'savedBgColor'>,
  makeTransparent: boolean
): Pick<TextElementRecord, 'bgColor' | 'savedBgColor'> {
  const currentlyTransparent = isTextBackgroundTransparent(txt);
  const preserved =
    !currentlyTransparent
      ? txt.bgColor
      : txt.savedBgColor && txt.savedBgColor.trim().toLowerCase() !== 'transparent'
        ? txt.savedBgColor
        : DEFAULT_VISIBLE_TEXT_BG;

  if (makeTransparent) {
    return {
      bgColor: 'transparent',
      savedBgColor: preserved,
    };
  }

  return {
    bgColor: preserved,
    savedBgColor: preserved,
  };
}

const VALID_SHAPES = new Set<SlotShape>(['rect', 'circle', 'polygon']);
const VALID_ROLES = new Set<SlotRole>(['hero', 'thumb', 'swatch', 'floating', 'circle', 'triangle', 'banner']);

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Non-destructive schema migration for v1/v2/v3 -> v4 TemplateProjectRecord.
 * Preserves existing slots, transforms, text, asset IDs and fills missing v4 defaults safely.
 */
export function migrateTemplateProject(raw: any): TemplateProjectRecord {
  const w = Math.max(100, Math.min(8000, parseInt(raw?.canvas?.width, 10) || 1080));
  const h = Math.max(100, Math.min(8000, parseInt(raw?.canvas?.height, 10) || 1350));
  const defaultLayout = DEFAULT_LAYOUT_SETTINGS();
  const defaultSwatch = DEFAULT_SWATCH_BAR();
  const defaultExport = DEFAULT_EXPORT_SETTINGS();

  const slots: ImageSlotRecord[] = (Array.isArray(raw?.slots) ? raw.slots : []).slice(0, 40).map((s: any, idx: number) => {
    const rawShape = String(s?.shape || 'rect') as SlotShape;
    const rawRole = String(s?.role || 'thumb') as SlotRole;
    const points =
      Array.isArray(s?.points) && s.points.length >= 3
        ? s.points
            .slice(0, 12)
            .map((pt: any): [number, number] => [
              clampNum(Array.isArray(pt) ? pt[0] : 0, 0, 1, 0),
              clampNum(Array.isArray(pt) ? pt[1] : 0, 0, 1, 0),
            ])
        : null;

    return {
      slotId: sanitizePlainText(s?.slotId || `slot_${idx + 1}`, 48),
      role: VALID_ROLES.has(rawRole) ? rawRole : 'thumb',
      shape: VALID_SHAPES.has(rawShape) ? rawShape : 'rect',
      points,
      rect: {
        x: clampNum(s?.rect?.x, -0.2, 1, 0),
        y: clampNum(s?.rect?.y, -0.2, 1, 0),
        w: clampNum(s?.rect?.w, 0.02, 1.2, 0.25),
        h: clampNum(s?.rect?.h, 0.02, 1.2, 0.25),
      },
      opacity: clampNum(s?.opacity, 0.05, 1, 1),
      cardRotation: clampNum(s?.cardRotation, -45, 45, 0),
      assetId: typeof s?.assetId === 'string' && s.assetId ? s.assetId : null,
      fileName: sanitizePlainText(s?.fileName || '', 120),
      naturalWidth: Number(s?.naturalWidth) || 0,
      naturalHeight: Number(s?.naturalHeight) || 0,
      mimeType: sanitizePlainText(s?.mimeType || '', 64),
      transform: { ...DEFAULT_TRANSFORM(), ...(s?.transform || {}) },
    };
  });

  const textElements: TextElementRecord[] = (Array.isArray(raw?.textElements) ? raw.textElements : [])
    .slice(0, 30)
    .map((t: any, idx: number) => ({
      id: sanitizePlainText(t?.id || `txt_${idx + 1}`, 48),
      fieldType: (['title', 'description', 'code', 'size', 'material', 'color', 'price', 'notes', 'free'].includes(t?.fieldType)
        ? t.fieldType
        : 'free') as TextElementRecord['fieldType'],
      labelAr: sanitizePlainText(t?.labelAr || 'نص', 48),
      labelEn: sanitizePlainText(t?.labelEn || 'Text', 48),
      text: sanitizePlainText(t?.text || '', 1500),
      rect: {
        x: clampNum(t?.rect?.x, 0, 0.98, 0),
        y: clampNum(t?.rect?.y, 0, 0.98, 0),
        w: clampNum(t?.rect?.w, 0.05, 1, 0.9),
        h: clampNum(t?.rect?.h, 0.03, 1, 0.1),
      },
      fontSize: clampNum(t?.fontSize, 10, 160, 24),
      color: sanitizeColor(t?.color, '#17122b'),
      bgColor: sanitizeColor(t?.bgColor, 'transparent'),
      ...(t?.savedBgColor ? { savedBgColor: sanitizeColor(t.savedBgColor, DEFAULT_VISIBLE_TEXT_BG) } : {}),
      padding: clampNum(t?.padding, 0, 60, 8),
      fontWeight: t?.fontWeight === 'normal' ? 'normal' : 'bold',
      align: ['left', 'center', 'right'].includes(t?.align) ? t.align : 'right',
      visible: t?.visible !== false,
    }));

  const rawSb = raw?.swatchBar;
  const swatchBar: SwatchBarConfig = {
    enabled: Boolean(rawSb?.enabled),
    shape: ['circle', 'rounded', 'square'].includes(rawSb?.shape) ? rawSb.shape : defaultSwatch.shape,
    size: clampNum(rawSb?.size, 18, 96, defaultSwatch.size),
    gap: clampNum(rawSb?.gap, 2, 48, defaultSwatch.gap),
    borderWidth: clampNum(rawSb?.borderWidth, 0, 10, defaultSwatch.borderWidth),
    borderColor: sanitizeColor(rawSb?.borderColor, defaultSwatch.borderColor),
    showLabels: Boolean(rawSb?.showLabels),
    rect: {
      x: clampNum(rawSb?.rect?.x, 0, 0.95, defaultSwatch.rect.x),
      y: clampNum(rawSb?.rect?.y, 0, 0.95, defaultSwatch.rect.y),
      w: clampNum(rawSb?.rect?.w, 0.15, 1, defaultSwatch.rect.w),
      h: clampNum(rawSb?.rect?.h, 0.06, 0.6, defaultSwatch.rect.h),
    },
    items:
      Array.isArray(rawSb?.items) && rawSb.items.length > 0
        ? rawSb.items.slice(0, 20).map((it: any, idx: number) => ({
            id: sanitizePlainText(it?.id || `sw_${idx + 1}`, 40),
            color: sanitizeColor(it?.color, '#8b5cf6'),
            label: sanitizePlainText(it?.label || `Color ${idx + 1}`, 40),
          }))
        : defaultSwatch.items,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    projectId: sanitizePlainText(raw?.projectId || `proj_${Date.now()}`, 80),
    name: sanitizePlainText(raw?.name || 'Template Board', 80),
    projectType: 'template-composer',
    templateId: sanitizePlainText(raw?.templateId || 'T04', 48),
    bgVideoAssetId: typeof raw?.bgVideoAssetId === 'string' && raw.bgVideoAssetId ? raw.bgVideoAssetId : null,
    bgVideoName: sanitizePlainText(raw?.bgVideoName || '', 120),
    canvas: {
      ratio: sanitizePlainText(raw?.canvas?.ratio || `${w}x${h}`, 32),
      width: w,
      height: h,
    },
    slots,
    textElements,
    swatchBar,
    layoutSettings: {
      ...defaultLayout,
      ...(raw?.layoutSettings || {}),
      bgColor: sanitizeColor(raw?.layoutSettings?.bgColor, defaultLayout.bgColor),
      bgGradientEnd: sanitizeColor(raw?.layoutSettings?.bgGradientEnd, defaultLayout.bgGradientEnd),
      borderColor: sanitizeColor(raw?.layoutSettings?.borderColor, defaultLayout.borderColor),
      emptySlotColor: sanitizeColor(raw?.layoutSettings?.emptySlotColor, defaultLayout.emptySlotColor),
      emptySlotBorderColor: sanitizeColor(raw?.layoutSettings?.emptySlotBorderColor, defaultLayout.emptySlotBorderColor),
      textCardBg: sanitizeColor(raw?.layoutSettings?.textCardBg, defaultLayout.textCardBg),
      bgOverlayOpacity: clampNum(raw?.layoutSettings?.bgOverlayOpacity, 0, 0.85, defaultLayout.bgOverlayOpacity),
    },
    exportSettings: {
      ...defaultExport,
      ...(raw?.exportSettings || {}),
      filename: sanitizePlainText(raw?.exportSettings?.filename || defaultExport.filename, 100),
    },
    updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}
