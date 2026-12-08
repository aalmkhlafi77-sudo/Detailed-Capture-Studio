import type { ImageSlotRecord, RelativeRect, TextElementRecord, TextFieldType } from '../types/template';

function makeText(
  id: string,
  fieldType: TextFieldType,
  labelAr: string,
  labelEn: string,
  text: string,
  rect: RelativeRect,
  opts: { fontSize?: number; color?: string; bgColor?: string; padding?: number; fontWeight?: 'normal' | 'bold'; align?: 'left' | 'center' | 'right' } = {}
): TextElementRecord {
  return {
    id,
    fieldType,
    labelAr,
    labelEn,
    text,
    rect,
    fontSize: opts.fontSize || 28,
    color: opts.color || '#17122b',
    bgColor: opts.bgColor || 'transparent',
    padding: opts.padding || 8,
    fontWeight: opts.fontWeight || 'bold',
    align: opts.align || 'right',
    visible: true,
  };
}

export function generateLayout(config: {
  hasHero?: boolean;
  heroRatio?: number | null;
  thumbCount?: number;
  thumbPos?: 'bottom' | 'side' | 'both';
  hasDesc?: boolean;
  hasCaptions?: boolean;
  cols?: number;
  rows?: number;
  isGridOnly?: boolean;
  textFields?: Array<{ type: TextFieldType; ar: string; en: string; def: string; size?: number; weight?: 'normal' | 'bold' }>;
}): { slots: Omit<ImageSlotRecord, 'assetId' | 'fileName' | 'naturalWidth' | 'naturalHeight' | 'mimeType' | 'transform'>[]; texts: TextElementRecord[] } {
  const {
    hasHero = true,
    heroRatio = null,
    thumbCount = 0,
    thumbPos = 'bottom',
    hasDesc = false,
    hasCaptions = false,
    cols = 3,
    rows = 3,
    isGridOnly = false,
    textFields = [],
  } = config;

  const slots: Array<{ slotId: string; role: 'hero' | 'thumb' | 'swatch'; rect: RelativeRect }> = [];
  const texts: TextElementRecord[] = [];
  let slotIdx = 1;

  if (isGridOnly) {
    const cellW = 1 / cols;
    const cellH = 1 / rows;
    const captionH = hasCaptions ? cellH * 0.22 : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sId = `slot_${slotIdx}`;
        slots.push({
          slotId: sId,
          role: 'swatch',
          rect: { x: c * cellW, y: r * cellH, w: cellW, h: cellH - captionH },
        });
        if (hasCaptions) {
          texts.push(
            makeText(
              `txt_cap_${slotIdx}`,
              'code',
              `عينة #${slotIdx}`,
              `Sample #${slotIdx}`,
              `CODE-${100 + slotIdx}`,
              { x: c * cellW, y: r * cellH + (cellH - captionH), w: cellW, h: captionH },
              { fontSize: 18, align: 'center', bgColor: 'rgba(243,241,249,0.9)', padding: 4 }
            )
          );
        }
        slotIdx++;
      }
    }
    return { slots, texts };
  }

  const descH = hasDesc ? 0.20 : 0;
  const contentH = 1 - descH;

  if (!hasHero || thumbCount === 0) {
    if (hasHero) {
      slots.push({ slotId: 'slot_hero', role: 'hero', rect: { x: 0, y: 0, w: 1, h: contentH } });
    } else if (thumbCount > 0) {
      const gCols = Math.ceil(Math.sqrt(thumbCount));
      const gRows = Math.ceil(thumbCount / gCols);
      for (let i = 0; i < thumbCount; i++) {
        const r = Math.floor(i / gCols);
        const c = i % gCols;
        slots.push({
          slotId: `slot_${i + 1}`,
          role: 'thumb',
          rect: { x: c / gCols, y: (r / gRows) * contentH, w: 1 / gCols, h: contentH / gRows },
        });
      }
    }
  } else if (thumbPos === 'bottom') {
    const effectiveHeroRatio = heroRatio || (thumbCount > 4 ? 0.64 : 0.72);
    const heroH = contentH * effectiveHeroRatio;
    const stripH = contentH - heroH;
    slots.push({ slotId: 'slot_hero', role: 'hero', rect: { x: 0, y: 0, w: 1, h: heroH } });
    const tW = 1 / thumbCount;
    for (let i = 0; i < thumbCount; i++) {
      slots.push({
        slotId: `slot_${i + 1}`,
        role: 'thumb',
        rect: { x: i * tW, y: heroH, w: tW, h: stripH },
      });
    }
  } else if (thumbPos === 'side') {
    const heroW = heroRatio || 0.70;
    const sideW = 1 - heroW;
    slots.push({ slotId: 'slot_hero', role: 'hero', rect: { x: 0, y: 0, w: heroW, h: contentH } });
    const tH = contentH / thumbCount;
    for (let i = 0; i < thumbCount; i++) {
      slots.push({
        slotId: `slot_${i + 1}`,
        role: 'thumb',
        rect: { x: heroW, y: i * tH, w: sideW, h: tH },
      });
    }
  } else if (thumbPos === 'both') {
    const sideCount = Math.ceil(thumbCount / 2);
    const botCount = Math.floor(thumbCount / 2);
    const heroW = heroRatio || 0.72;
    const heroH = contentH * (heroRatio || 0.72);
    slots.push({ slotId: 'slot_hero', role: 'hero', rect: { x: 0, y: 0, w: heroW, h: heroH } });
    const sH = heroH / Math.max(1, sideCount);
    for (let i = 0; i < sideCount; i++) {
      slots.push({
        slotId: `slot_side_${i + 1}`,
        role: 'thumb',
        rect: { x: heroW, y: i * sH, w: 1 - heroW, h: sH },
      });
    }
    const bW = 1 / Math.max(1, botCount);
    for (let j = 0; j < botCount; j++) {
      slots.push({
        slotId: `slot_bot_${j + 1}`,
        role: 'thumb',
        rect: { x: j * bW, y: heroH, w: bW, h: contentH - heroH },
      });
    }
  }

  if (hasDesc) {
    const fields = textFields.length
      ? textFields
      : [
          { type: 'title' as TextFieldType, ar: 'اسم المنتج', en: 'Product Title', def: 'سجادة فاخرة — موديل ملكي', size: 32, weight: 'bold' as const },
          { type: 'description' as TextFieldType, ar: 'الوصف', en: 'Description', def: 'نسيج عالي الكثافة مقاوم للبقع مع تشطيب يدوي متقن', size: 20, weight: 'normal' as const },
        ];
    const fH = descH / fields.length;
    fields.forEach((f, idx) => {
      texts.push(
        makeText(
          `txt_${f.type}_${idx}`,
          f.type,
          f.ar,
          f.en,
          f.def,
          { x: 0, y: contentH + idx * fH, w: 1, h: fH },
          { fontSize: f.size || 24, fontWeight: f.weight || 'normal', bgColor: 'rgba(244,242,250,0.95)', align: 'right' }
        )
      );
    });
  }

  return { slots, texts };
}

export const PRESETS = [
  { id: 'T01', group: 'groupA', nameAr: 'صورة رئيسية واحدة', nameEn: 'Single Hero Image', ratio: '4:5', cfg: { hasHero: true, thumbCount: 0 } },
  { id: 'T02', group: 'groupA', nameAr: 'رئيسية + صورتان سفليتان', nameEn: 'Hero + 2 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 2, thumbPos: 'bottom' as const } },
  { id: 'T03', group: 'groupA', nameAr: 'رئيسية + 3 صور سفلية', nameEn: 'Hero + 3 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 3, thumbPos: 'bottom' as const } },
  { id: 'T04', group: 'groupA', nameAr: 'رئيسية + 4 صور سفلية', nameEn: 'Hero + 4 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 4, thumbPos: 'bottom' as const } },
  { id: 'T05', group: 'groupA', nameAr: 'رئيسية + 6 صور سفلية', nameEn: 'Hero + 6 Bottom Thumbs', ratio: '3:4', cfg: { hasHero: true, thumbCount: 6, thumbPos: 'bottom' as const } },
  { id: 'T06', group: 'groupA', nameAr: 'رئيسية + 3 صور جانبية', nameEn: 'Hero + 3 Side Thumbs', ratio: '4:3', cfg: { hasHero: true, thumbCount: 3, thumbPos: 'side' as const } },
  { id: 'T07', group: 'groupA', nameAr: 'رئيسية + 4 صور جانبية', nameEn: 'Hero + 4 Side Thumbs', ratio: '16:10', cfg: { hasHero: true, thumbCount: 4, thumbPos: 'side' as const } },
  { id: 'T08', group: 'groupA', nameAr: 'رئيسية + صور جانبية وسفلية', nameEn: 'Hero + Side & Bottom Thumbs', ratio: '1:1', cfg: { hasHero: true, thumbCount: 5, thumbPos: 'both' as const } },

  {
    id: 'T09',
    group: 'groupB',
    nameAr: 'رئيسية + 3 مصغرات + اسم المنتج',
    nameEn: 'Hero + 3 Thumbs + Product Name',
    ratio: '4:5',
    cfg: {
      hasHero: true,
      thumbCount: 3,
      thumbPos: 'bottom' as const,
      hasDesc: true,
      textFields: [{ type: 'title' as TextFieldType, ar: 'اسم المنتج', en: 'Product Name', def: 'مجموعة السجاد الفاخر', size: 34, weight: 'bold' as const }],
    },
  },
  {
    id: 'T10',
    group: 'groupB',
    nameAr: 'رئيسية + 4 مصغرات + وصف وكود',
    nameEn: 'Hero + 4 Thumbs + Info & Code',
    ratio: '4:5',
    cfg: {
      hasHero: true,
      thumbCount: 4,
      thumbPos: 'bottom' as const,
      hasDesc: true,
      textFields: [
        { type: 'title' as TextFieldType, ar: 'اسم المنتج', en: 'Product Name', def: 'مجموعة السجاد الملكي — شفق', size: 30, weight: 'bold' as const },
        { type: 'description' as TextFieldType, ar: 'الوصف', en: 'Description', def: 'خامة فاخرة • سماكة عالية • ضمان معتمد', size: 19, weight: 'normal' as const },
        { type: 'code' as TextFieldType, ar: 'كود المنتج', en: 'Product Code', def: 'SKU: MS-2026-88', size: 18, weight: 'bold' as const },
      ],
    },
  },
  {
    id: 'T11',
    group: 'groupB',
    nameAr: 'رئيسية + جانبية + بطاقة معلومات',
    nameEn: 'Hero + Side Thumbs + Info Card',
    ratio: '3:4',
    cfg: {
      hasHero: true,
      thumbCount: 3,
      thumbPos: 'side' as const,
      hasDesc: true,
      textFields: [
        { type: 'title' as TextFieldType, ar: 'اسم المنتج', en: 'Product Name', def: 'نسيج عالي الكثافة', size: 30, weight: 'bold' as const },
        { type: 'price' as TextFieldType, ar: 'السعر والمقاس', en: 'Price & Size', def: 'المقاس: 200×300 سم', size: 22, weight: 'bold' as const },
      ],
    },
  },
  {
    id: 'T12',
    group: 'groupB',
    nameAr: 'رئيسية كبيرة + شريط تفاصيل سفلي',
    nameEn: 'Large Hero + Bottom Details Bar',
    ratio: '4:5',
    cfg: {
      hasHero: true,
      thumbCount: 0,
      hasDesc: true,
      textFields: [
        { type: 'title' as TextFieldType, ar: 'العنوان', en: 'Headline', def: 'تشكيلة الموسم الجديد', size: 34, weight: 'bold' as const },
        { type: 'description' as TextFieldType, ar: 'الوصف', en: 'Description', def: 'تصميم عصري يناسب المجالس والفلل الواسعة', size: 20, weight: 'normal' as const },
      ],
    },
  },

  { id: 'T13', group: 'groupC', nameAr: 'شبكة 2×2 (أربع عينات)', nameEn: '2×2 Grid (4 Swatches)', ratio: '1:1', cfg: { isGridOnly: true, cols: 2, rows: 2, hasCaptions: false } },
  { id: 'T14', group: 'groupC', nameAr: 'شبكة 3×3 (تسع عينات)', nameEn: '3×3 Grid (9 Swatches)', ratio: '1:1', cfg: { isGridOnly: true, cols: 3, rows: 3, hasCaptions: false } },
  { id: 'T15', group: 'groupC', nameAr: 'شبكة 4×3 (اثنتا عشرة عينة)', nameEn: '4×3 Grid (12 Swatches)', ratio: '4:3', cfg: { isGridOnly: true, cols: 4, rows: 3, hasCaptions: false } },
  { id: 'T16', group: 'groupC', nameAr: 'شبكة عينات مع أسماء وأكواد', nameEn: 'Labeled Swatches Grid (3×3)', ratio: '4:5', cfg: { isGridOnly: true, cols: 3, rows: 3, hasCaptions: true } },
];

export function getAllTemplates() {
  return PRESETS.map((p) => {
    const built = generateLayout(p.cfg);
    return {
      ...p,
      slotCount: built.slots.length,
      textCount: built.texts.length,
      build: () => generateLayout(p.cfg),
    };
  });
}

export function getTemplateById(id: string) {
  const found = PRESETS.find((p) => p.id === id) || PRESETS[0];
  return {
    ...found,
    build: () => generateLayout(found.cfg),
  };
}

export function renderThumbnailSVGFromLayout(slots: Array<{ rect: RelativeRect }>, texts: Array<{ rect: RelativeRect }> = []) {
  const rects = slots
    .map(
      (s) =>
        `<rect x="${(s.rect.x * 92 + 4).toFixed(1)}" y="${(s.rect.y * 92 + 4).toFixed(1)}" width="${Math.max(2, s.rect.w * 92 - 2).toFixed(1)}" height="${Math.max(2, s.rect.h * 92 - 2).toFixed(1)}" rx="2" fill="rgba(139,92,246,0.32)" stroke="#a78bfa" stroke-width="1"/>`
    )
    .join('');
  const tRects = texts
    .map(
      (t) =>
        `<rect x="${(t.rect.x * 92 + 4).toFixed(1)}" y="${(t.rect.y * 92 + 4).toFixed(1)}" width="${Math.max(2, t.rect.w * 92 - 2).toFixed(1)}" height="${Math.max(2, t.rect.h * 92 - 2).toFixed(1)}" rx="1.5" fill="rgba(255,59,78,0.35)"/>`
    )
    .join('');
  return `<svg viewBox="0 0 100 100" width="100%" height="100%">${rects}${tRects}</svg>`;
}

export function renderThumbnailSVG(tpl: { build: () => { slots: any; texts: any } }) {
  const { slots, texts } = tpl.build();
  return renderThumbnailSVGFromLayout(slots, texts);
}
