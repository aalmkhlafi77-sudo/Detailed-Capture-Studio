import { DEFAULT_SWATCH_BAR } from './templateSchema';
import type {
  LayoutSettings,
  RelativeRect,
  SlotRole,
  SlotShape,
  SwatchBarConfig,
  TextElementRecord,
  TextFieldType,
} from '../types/template';

export type TemplateGroup = 'groupE' | 'groupD' | 'groupA' | 'groupB' | 'groupC';

export interface TemplateConfig {
  customMode?: string | null;
  hasHero?: boolean;
  heroRatio?: number | null;
  thumbCount?: number;
  thumbPos?: 'bottom' | 'side' | 'both';
  hasDesc?: boolean;
  hasCaptions?: boolean;
  cols?: number;
  rows?: number;
  isGridOnly?: boolean;
  textFields?: Array<{
    type: TextFieldType;
    ar: string;
    en: string;
    def: string;
    size: number;
    weight: 'normal' | 'bold';
  }>;
}

export interface GeneratedSlot {
  slotId: string;
  role: SlotRole;
  shape: SlotShape;
  points?: Array<[number, number]> | null;
  rect: RelativeRect;
  opacity: number;
  cardRotation: number;
}

export interface GeneratedLayout {
  slots: GeneratedSlot[];
  texts: TextElementRecord[];
  swatchBar?: SwatchBarConfig;
  layoutOverride?: Partial<LayoutSettings>;
}

export interface TemplatePreset {
  id: string;
  group: TemplateGroup;
  nameAr: string;
  nameEn: string;
  ratio: string;
  cfg: TemplateConfig;
}

function makeText(
  id: string,
  fieldType: TextFieldType,
  labelAr: string,
  labelEn: string,
  text: string,
  rect: RelativeRect,
  opts: Partial<TextElementRecord> = {}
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

function makeSlot(
  slotId: string,
  role: SlotRole,
  rect: RelativeRect,
  opts: { shape?: SlotShape; points?: Array<[number, number]> | null; opacity?: number; cardRotation?: number } = {}
): GeneratedSlot {
  return {
    slotId,
    role,
    shape: opts.shape || 'rect',
    points: opts.points ?? null,
    rect,
    opacity: typeof opts.opacity === 'number' ? opts.opacity : 1,
    cardRotation: typeof opts.cardRotation === 'number' ? opts.cardRotation : 0,
  };
}

export function generateLayout(config: TemplateConfig): GeneratedLayout {
  const {
    customMode = null,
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

  // --- GROUP E: HERO WITH FLOATING CARDS, SLIDES & VIDEO BACKGROUND ---
  if (customMode === 'T25_HERO_FLOATING_CARDS_3') {
    return {
      slots: [
        makeSlot('slot_hero_bg', 'hero', { x: 0, y: 0, w: 1, h: 1 }),
        makeSlot('slot_card_1', 'floating', { x: 0.05, y: 0.62, w: 0.27, h: 0.32 }),
        makeSlot('slot_card_2', 'floating', { x: 0.365, y: 0.62, w: 0.27, h: 0.32 }),
        makeSlot('slot_card_3', 'floating', { x: 0.68, y: 0.62, w: 0.27, h: 0.32 }),
      ],
      texts: [
        makeText('txt_hero_badge', 'title', 'عنوان الهيرو', 'Hero Headline', 'تشكيلة الفخامة 2026 — تصاميم حصرية', { x: 0.05, y: 0.07, w: 0.90, h: 0.14 }, {
          fontSize: 36,
          color: '#ffffff',
          bgColor: 'rgba(15, 11, 30, 0.72)',
          align: 'center',
          padding: 12,
        }),
      ],
      layoutOverride: { margin: 0, gap: 0.008, borderWidth: 3, borderColor: '#ffffff', shadowBlur: 18, borderRadius: 14 },
    };
  }

  if (customMode === 'T26_HERO_SPLIT_OVERLAY_CARD') {
    return {
      slots: [
        makeSlot('slot_hero_bg', 'hero', { x: 0, y: 0, w: 1, h: 1 }),
        makeSlot('slot_float_product', 'floating', { x: 0.06, y: 0.14, w: 0.40, h: 0.72 }),
      ],
      texts: [
        makeText('txt_hero_t26', 'title', 'العنوان الرئيسي', 'Main Title', 'أناقة التفاصيل في كل زاوية', { x: 0.50, y: 0.22, w: 0.44, h: 0.22 }, {
          fontSize: 38,
          color: '#ffffff',
          bgColor: 'rgba(13, 10, 26, 0.78)',
          align: 'right',
          padding: 14,
        }),
        makeText('txt_sub_t26', 'description', 'وصف العرض', 'Offer Details', 'خامات فاخرة بضمان الجودة وتوصيل سريع لجميع المناطق • اطلب الآن', { x: 0.50, y: 0.48, w: 0.44, h: 0.28 }, {
          fontSize: 22,
          fontWeight: 'normal',
          color: '#17122b',
          bgColor: 'rgba(255, 255, 255, 0.92)',
          align: 'right',
          padding: 14,
        }),
      ],
      layoutOverride: { margin: 0, gap: 0.008, borderWidth: 4, borderColor: '#ffffff', shadowBlur: 22, borderRadius: 16 },
    };
  }

  if (customMode === 'T27_HERO_STEPPED_SLIDES') {
    return {
      slots: [
        makeSlot('slot_hero_bg', 'hero', { x: 0, y: 0, w: 1, h: 1 }),
        makeSlot('slot_slide_1', 'floating', { x: 0.06, y: 0.56, w: 0.26, h: 0.36 }, { cardRotation: -3 }),
        makeSlot('slot_slide_2', 'floating', { x: 0.37, y: 0.48, w: 0.26, h: 0.44 }, { cardRotation: 0 }),
        makeSlot('slot_slide_3', 'floating', { x: 0.68, y: 0.56, w: 0.26, h: 0.36 }, { cardRotation: 3 }),
      ],
      texts: [
        makeText('txt_top_t27', 'title', 'شريط العنوان', 'Banner Header', 'اكتشف الموديلات الأكثر طلباً', { x: 0.15, y: 0.08, w: 0.70, h: 0.13 }, {
          fontSize: 34,
          color: '#ffffff',
          bgColor: 'rgba(225, 29, 72, 0.90)',
          align: 'center',
          padding: 10,
        }),
      ],
      layoutOverride: { margin: 0, gap: 0.008, borderWidth: 3, borderColor: '#ffffff', shadowBlur: 20, borderRadius: 14 },
    };
  }

  if (customMode === 'T28_HERO_CARD_PRICE_SWATCHES') {
    const sb = DEFAULT_SWATCH_BAR();
    sb.enabled = true;
    sb.shape = 'circle';
    sb.size = 38;
    sb.rect = { x: 0.48, y: 0.74, w: 0.46, h: 0.16 };
    return {
      slots: [
        makeSlot('slot_hero_bg', 'hero', { x: 0, y: 0, w: 1, h: 1 }),
        makeSlot('slot_card_prod', 'floating', { x: 0.06, y: 0.14, w: 0.38, h: 0.72 }),
      ],
      texts: [
        makeText('txt_t28_name', 'title', 'اسم المنتج', 'Product Name', 'موديل شفق 16 — إصدار خاص', { x: 0.48, y: 0.18, w: 0.46, h: 0.20 }, {
          fontSize: 32,
          color: '#ffffff',
          bgColor: 'rgba(13, 10, 26, 0.80)',
          align: 'right',
          padding: 12,
        }),
        makeText('txt_t28_price', 'price', 'السعر والعرض', 'Price & Tag', 'السعر: 550 ر.س • متوفر بـ 5 ألوان', { x: 0.48, y: 0.43, w: 0.46, h: 0.22 }, {
          fontSize: 24,
          color: '#17122b',
          bgColor: 'rgba(255, 255, 255, 0.94)',
          align: 'right',
          padding: 12,
        }),
      ],
      swatchBar: sb,
      layoutOverride: { margin: 0, gap: 0.008, borderWidth: 3, borderColor: '#ffffff', shadowBlur: 20, borderRadius: 16 },
    };
  }

  // --- GROUP D: SWATCHES, GEOMETRIC SHAPES & BANNERS ---
  if (customMode === 'T17_SQUARE_SWATCHES') {
    const sb = DEFAULT_SWATCH_BAR();
    sb.enabled = true;
    sb.shape = 'rounded';
    sb.size = 54;
    sb.rect = { x: 0.04, y: 0.80, w: 0.92, h: 0.16 };
    return {
      slots: [makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: 1, h: 0.77 })],
      texts: [],
      swatchBar: sb,
    };
  }

  if (customMode === 'T18_CIRCLE_SWATCHES_LABELED') {
    const sb = DEFAULT_SWATCH_BAR();
    sb.enabled = true;
    sb.shape = 'circle';
    sb.size = 50;
    sb.showLabels = true;
    sb.rect = { x: 0.04, y: 0.77, w: 0.92, h: 0.21 };
    return {
      slots: [makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: 1, h: 0.74 })],
      texts: [],
      swatchBar: sb,
    };
  }

  if (customMode === 'T19_HERO_TITLE_SWATCHES') {
    const sb = DEFAULT_SWATCH_BAR();
    sb.enabled = true;
    sb.shape = 'circle';
    sb.size = 44;
    sb.showLabels = true;
    sb.rect = { x: 0.04, y: 0.80, w: 0.92, h: 0.18 };
    return {
      slots: [makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: 1, h: 0.67 })],
      texts: [
        makeText('txt_title_sw', 'title', 'اسم المنتج', 'Product Name', 'تشكيلة السجاد الفاخر — ألوان متعددة', { x: 0, y: 0.69, w: 1, h: 0.09 }, {
          fontSize: 28,
          align: 'center',
          bgColor: 'rgba(244,242,250,0.9)',
        }),
      ],
      swatchBar: sb,
    };
  }

  if (customMode === 'T20_OVERLAP_CIRCLES_3') {
    return {
      slots: [
        makeSlot('slot_c1', 'circle', { x: 0.04, y: 0.12, w: 0.56, h: 0.56 }, { shape: 'circle' }),
        makeSlot('slot_c2', 'circle', { x: 0.40, y: 0.18, w: 0.54, h: 0.54 }, { shape: 'circle' }),
        makeSlot('slot_c3', 'circle', { x: 0.22, y: 0.42, w: 0.56, h: 0.56 }, { shape: 'circle' }),
      ],
      texts: [],
      layoutOverride: { gap: 0, borderWidth: 0 },
    };
  }

  if (customMode === 'T21_OVERLAP_CIRCLES_5') {
    return {
      slots: [
        makeSlot('slot_c1', 'circle', { x: 0.24, y: 0.24, w: 0.52, h: 0.52 }, { shape: 'circle' }),
        makeSlot('slot_c2', 'circle', { x: 0.05, y: 0.06, w: 0.36, h: 0.36 }, { shape: 'circle' }),
        makeSlot('slot_c3', 'circle', { x: 0.59, y: 0.06, w: 0.36, h: 0.36 }, { shape: 'circle' }),
        makeSlot('slot_c4', 'circle', { x: 0.05, y: 0.58, w: 0.36, h: 0.36 }, { shape: 'circle' }),
        makeSlot('slot_c5', 'circle', { x: 0.59, y: 0.58, w: 0.36, h: 0.36 }, { shape: 'circle' }),
      ],
      texts: [],
      layoutOverride: { gap: 0, borderWidth: 0 },
    };
  }

  if (customMode === 'T22_TRIANGLES_4') {
    return {
      slots: [
        makeSlot('slot_tri_top', 'triangle', { x: 0, y: 0, w: 1, h: 0.5 }, { shape: 'polygon', points: [[0, 0], [1, 0], [0.5, 0.5]] }),
        makeSlot('slot_tri_right', 'triangle', { x: 0.5, y: 0, w: 0.5, h: 1 }, { shape: 'polygon', points: [[1, 0], [1, 1], [0.5, 0.5]] }),
        makeSlot('slot_tri_bottom', 'triangle', { x: 0, y: 0.5, w: 1, h: 0.5 }, { shape: 'polygon', points: [[1, 1], [0, 1], [0.5, 0.5]] }),
        makeSlot('slot_tri_left', 'triangle', { x: 0, y: 0, w: 0.5, h: 1 }, { shape: 'polygon', points: [[0, 1], [0, 0], [0.5, 0.5]] }),
      ],
      texts: [],
      layoutOverride: { gap: 0, borderRadius: 0 },
    };
  }

  if (customMode === 'T23_SEAMLESS_BANNER_2X2') {
    return {
      slots: [
        makeSlot('slot_b1', 'banner', { x: 0, y: 0, w: 0.5, h: 0.5 }),
        makeSlot('slot_b2', 'banner', { x: 0.5, y: 0, w: 0.5, h: 0.5 }),
        makeSlot('slot_b3', 'banner', { x: 0, y: 0.5, w: 0.5, h: 0.5 }),
        makeSlot('slot_b4', 'banner', { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }),
      ],
      texts: [],
      layoutOverride: { gap: 0, borderRadius: 0, margin: 0.02 },
    };
  }

  if (customMode === 'T24_TRIPTYCH_BANNER') {
    return {
      slots: [
        makeSlot('slot_t1', 'banner', { x: 0, y: 0.08, w: 0.3334, h: 0.84 }),
        makeSlot('slot_t2', 'banner', { x: 0.3333, y: 0, w: 0.3334, h: 1 }),
        makeSlot('slot_t3', 'banner', { x: 0.6666, y: 0.08, w: 0.3334, h: 0.84 }),
      ],
      texts: [],
      layoutOverride: { gap: 0.006, borderRadius: 6 },
    };
  }

  // --- STANDARD GRIDS & HERO LAYOUTS (T01 - T16 & Custom Grid) ---
  const slots: GeneratedSlot[] = [];
  const texts: TextElementRecord[] = [];
  let slotIdx = 1;

  if (isGridOnly) {
    const cellW = 1 / cols;
    const cellH = 1 / rows;
    const captionH = hasCaptions ? cellH * 0.22 : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sId = `slot_${slotIdx}`;
        slots.push(makeSlot(sId, 'swatch', { x: c * cellW, y: r * cellH, w: cellW, h: cellH - captionH }));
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
      slots.push(makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: 1, h: contentH }));
    } else if (thumbCount > 0) {
      const gCols = Math.ceil(Math.sqrt(thumbCount));
      const gRows = Math.ceil(thumbCount / gCols);
      for (let i = 0; i < thumbCount; i++) {
        const r = Math.floor(i / gCols);
        const c = i % gCols;
        slots.push(makeSlot(`slot_${i + 1}`, 'thumb', { x: c / gCols, y: (r / gRows) * contentH, w: 1 / gCols, h: contentH / gRows }));
      }
    }
  } else if (thumbPos === 'bottom') {
    const effectiveHeroRatio = heroRatio || (thumbCount > 4 ? 0.64 : 0.72);
    const heroH = contentH * effectiveHeroRatio;
    const stripH = contentH - heroH;
    slots.push(makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: 1, h: heroH }));
    const tW = 1 / thumbCount;
    for (let i = 0; i < thumbCount; i++) {
      slots.push(makeSlot(`slot_${i + 1}`, 'thumb', { x: i * tW, y: heroH, w: tW, h: stripH }));
    }
  } else if (thumbPos === 'side') {
    const heroW = heroRatio || 0.70;
    const sideW = 1 - heroW;
    slots.push(makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: heroW, h: contentH }));
    const tH = contentH / thumbCount;
    for (let i = 0; i < thumbCount; i++) {
      slots.push(makeSlot(`slot_${i + 1}`, 'thumb', { x: heroW, y: i * tH, w: sideW, h: tH }));
    }
  } else if (thumbPos === 'both') {
    const sideCount = Math.ceil(thumbCount / 2);
    const botCount = Math.floor(thumbCount / 2);
    const heroW = heroRatio || 0.72;
    const heroH = contentH * (heroRatio || 0.72);
    slots.push(makeSlot('slot_hero', 'hero', { x: 0, y: 0, w: heroW, h: heroH }));
    const sH = heroH / Math.max(1, sideCount);
    for (let i = 0; i < sideCount; i++) {
      slots.push(makeSlot(`slot_side_${i + 1}`, 'thumb', { x: heroW, y: i * sH, w: 1 - heroW, h: sH }));
    }
    const bW = 1 / Math.max(1, botCount);
    for (let j = 0; j < botCount; j++) {
      slots.push(makeSlot(`slot_bot_${j + 1}`, 'thumb', { x: j * bW, y: heroH, w: bW, h: contentH - heroH }));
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
        makeText(`txt_${f.type}_${idx}`, f.type, f.ar, f.en, f.def, { x: 0, y: contentH + idx * fH, w: 1, h: fH }, {
          fontSize: f.size || 24,
          fontWeight: f.weight || 'normal',
          bgColor: 'rgba(244,242,250,0.95)',
          align: 'right',
        })
      );
    });
  }

  return { slots, texts };
}

const PRESETS: TemplatePreset[] = [
  { id: 'T25', group: 'groupE', nameAr: 'هيرو + 3 بطاقات صور عائمة', nameEn: 'Hero + 3 Floating Image Cards', ratio: '16:9', cfg: { customMode: 'T25_HERO_FLOATING_CARDS_3' } },
  { id: 'T26', group: 'groupE', nameAr: 'هيرو + بطاقة منتج ونص جانبي', nameEn: 'Hero + Floating Card & Promo Text', ratio: '16:9', cfg: { customMode: 'T26_HERO_SPLIT_OVERLAY_CARD' } },
  { id: 'T27', group: 'groupE', nameAr: 'هيرو + 3 شرائح متدرجة عائمة', nameEn: 'Hero + 3 Stepped Floating Slides', ratio: '16:9', cfg: { customMode: 'T27_HERO_STEPPED_SLIDES' } },
  { id: 'T28', group: 'groupE', nameAr: 'هيرو + بطاقة منتج وسعر وألوان', nameEn: 'Hero + Product Card, Price & Swatches', ratio: '16:9', cfg: { customMode: 'T28_HERO_CARD_PRICE_SWATCHES' } },

  { id: 'T01', group: 'groupA', nameAr: 'صورة رئيسية واحدة', nameEn: 'Single Hero Image', ratio: '4:5', cfg: { hasHero: true, thumbCount: 0 } },
  { id: 'T02', group: 'groupA', nameAr: 'رئيسية + صورتان سفليتان', nameEn: 'Hero + 2 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 2, thumbPos: 'bottom' } },
  { id: 'T03', group: 'groupA', nameAr: 'رئيسية + 3 صور سفلية', nameEn: 'Hero + 3 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 3, thumbPos: 'bottom' } },
  { id: 'T04', group: 'groupA', nameAr: 'رئيسية + 4 صور سفلية', nameEn: 'Hero + 4 Bottom Thumbs', ratio: '4:5', cfg: { hasHero: true, thumbCount: 4, thumbPos: 'bottom' } },
  { id: 'T05', group: 'groupA', nameAr: 'رئيسية + 6 صور سفلية', nameEn: 'Hero + 6 Bottom Thumbs', ratio: '3:4', cfg: { hasHero: true, thumbCount: 6, thumbPos: 'bottom' } },
  { id: 'T06', group: 'groupA', nameAr: 'رئيسية + 3 صور جانبية', nameEn: 'Hero + 3 Side Thumbs', ratio: '4:3', cfg: { hasHero: true, thumbCount: 3, thumbPos: 'side' } },
  { id: 'T07', group: 'groupA', nameAr: 'رئيسية + 4 صور جانبية', nameEn: 'Hero + 4 Side Thumbs', ratio: '16:10', cfg: { hasHero: true, thumbCount: 4, thumbPos: 'side' } },
  { id: 'T08', group: 'groupA', nameAr: 'رئيسية + صور جانبية وسفلية', nameEn: 'Hero + Side & Bottom Thumbs', ratio: '1:1', cfg: { hasHero: true, thumbCount: 5, thumbPos: 'both' } },

  {
    id: 'T09',
    group: 'groupB',
    nameAr: 'رئيسية + 3 مصغرات + اسم المنتج',
    nameEn: 'Hero + 3 Thumbs + Product Name',
    ratio: '4:5',
    cfg: {
      hasHero: true,
      thumbCount: 3,
      thumbPos: 'bottom',
      hasDesc: true,
      textFields: [{ type: 'title', ar: 'اسم المنتج', en: 'Product Name', def: 'اسم المنتج الفاخر', size: 34, weight: 'bold' }],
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
      thumbPos: 'bottom',
      hasDesc: true,
      textFields: [
        { type: 'title', ar: 'اسم المنتج', en: 'Product Name', def: 'مجموعة السجاد الملكي — شفق 16', size: 30, weight: 'bold' },
        { type: 'description', ar: 'الوصف', en: 'Description', def: 'خامة تركية فاخرة • سماكة 12 ملم • ضمان 5 سنوات', size: 19, weight: 'normal' },
        { type: 'code', ar: 'كود المنتج', en: 'Product Code', def: 'SKU: MS-2026-88', size: 18, weight: 'bold' },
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
      thumbPos: 'side',
      hasDesc: true,
      textFields: [
        { type: 'title', ar: 'اسم المنتج', en: 'Product Name', def: 'باركيه أوروبي مقاوم للماء', size: 30, weight: 'bold' },
        { type: 'price', ar: 'السعر والمقاس', en: 'Price & Size', def: 'المقاس: 200×300 سم | السعر: 490 ر.س', size: 22, weight: 'bold' },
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
        { type: 'title', ar: 'العنوان', en: 'Headline', def: 'تشكيلة الموسم الجديد 2026', size: 34, weight: 'bold' },
        { type: 'description', ar: 'الوصف', en: 'Description', def: 'تصميم عصري يناسب المجالس والصالات الواسعة بألوان متناغمة', size: 20, weight: 'normal' },
      ],
    },
  },

  { id: 'T13', group: 'groupC', nameAr: 'شبكة 2×2 (أربع عينات)', nameEn: '2×2 Grid (4 Swatches)', ratio: '1:1', cfg: { isGridOnly: true, cols: 2, rows: 2, hasCaptions: false } },
  { id: 'T14', group: 'groupC', nameAr: 'شبكة 3×3 (تسع عينات)', nameEn: '3×3 Grid (9 Swatches)', ratio: '1:1', cfg: { isGridOnly: true, cols: 3, rows: 3, hasCaptions: false } },
  { id: 'T15', group: 'groupC', nameAr: 'شبكة 4×3 (اثنتا عشرة عينة)', nameEn: '4×3 Grid (12 Swatches)', ratio: '4:3', cfg: { isGridOnly: true, cols: 4, rows: 3, hasCaptions: false } },
  { id: 'T16', group: 'groupC', nameAr: 'شبكة عينات مع أسماء وأكواد', nameEn: 'Labeled Swatches Grid (3×3)', ratio: '4:5', cfg: { isGridOnly: true, cols: 3, rows: 3, hasCaptions: true } },

  { id: 'T17', group: 'groupD', nameAr: 'رئيسية + مربعات ألوان قابلة للتخصيص', nameEn: 'Hero + Square Color Checkboxes', ratio: '4:5', cfg: { customMode: 'T17_SQUARE_SWATCHES' } },
  { id: 'T18', group: 'groupD', nameAr: 'رئيسية + دوائر ألوان مسماة', nameEn: 'Hero + Labeled Color Circles', ratio: '4:5', cfg: { customMode: 'T18_CIRCLE_SWATCHES_LABELED' } },
  { id: 'T19', group: 'groupD', nameAr: 'رئيسية + عنوان + شريط ألوان', nameEn: 'Hero + Title + Color Bar', ratio: '4:5', cfg: { customMode: 'T19_HERO_TITLE_SWATCHES' } },
  { id: 'T20', group: 'groupD', nameAr: '3 دوائر متداخلة بدون حدود', nameEn: '3 Seamless Overlapping Circles', ratio: '1:1', cfg: { customMode: 'T20_OVERLAP_CIRCLES_3' } },
  { id: 'T21', group: 'groupD', nameAr: '5 دوائر متداخلة عنقودية', nameEn: '5 Clustered Overlapping Circles', ratio: '1:1', cfg: { customMode: 'T21_OVERLAP_CIRCLES_5' } },
  { id: 'T22', group: 'groupD', nameAr: 'مثلثات هندسية متكاملة (4 خانات)', nameEn: '4 Interlocking Geometric Triangles', ratio: '1:1', cfg: { customMode: 'T22_TRIANGLES_4' } },
  { id: 'T23', group: 'groupD', nameAr: 'بنر مربع مقسم لصور مكملة (2×2)', nameEn: 'Seamless 2×2 Complementary Banner', ratio: '1:1', cfg: { customMode: 'T23_SEAMLESS_BANNER_2X2' } },
  { id: 'T24', group: 'groupD', nameAr: 'بنر بانورامي متدرج (3 شرائح)', nameEn: 'Triptych Panoramic Banner', ratio: '16:9', cfg: { customMode: 'T24_TRIPTYCH_BANNER' } },
];

export function getAllTemplates() {
  return PRESETS.map((p) => {
    const built = generateLayout(p.cfg);
    return {
      ...p,
      slotCount: built.slots.length,
      textCount: built.texts.length,
      hasSwatches: Boolean(built.swatchBar?.enabled),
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

export function renderThumbnailSVGFromLayout(
  slots: Array<{ rect: RelativeRect; role?: string; shape?: SlotShape; points?: Array<[number, number]> | null }>,
  texts: Array<{ rect: RelativeRect; bgColor?: string }>,
  swatchBar?: SwatchBarConfig | null
): string {
  const shapes = slots
    .map((s) => {
      const isFloating = s.role === 'floating';
      const fill = isFloating ? 'rgba(244, 63, 94, 0.48)' : 'rgba(139, 92, 246, 0.34)';
      const stroke = isFloating ? '#ffffff' : '#a78bfa';

      if (s.shape === 'circle') {
        const cx = (s.rect.x + s.rect.w / 2) * 92 + 4;
        const cy = (s.rect.y + s.rect.h / 2) * 92 + 4;
        const r = (Math.min(s.rect.w, s.rect.h) / 2) * 92;
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
      }

      if (s.shape === 'polygon' && Array.isArray(s.points) && s.points.length >= 3) {
        const pts = s.points.map(([px, py]) => `${(px * 92 + 4).toFixed(1)},${(py * 92 + 4).toFixed(1)}`).join(' ');
        return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
      }

      return `<rect x="${(s.rect.x * 92 + 4).toFixed(1)}" y="${(s.rect.y * 92 + 4).toFixed(1)}" width="${Math.max(2, s.rect.w * 92 - 1.5).toFixed(1)}" height="${Math.max(2, s.rect.h * 92 - 1.5).toFixed(1)}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`;
    })
    .join('');

  const tRects = (texts || [])
    .map((t) => {
      const isTrans = String(t.bgColor ?? '').trim().toLowerCase() === 'transparent';
      return `<rect x="${(t.rect.x * 92 + 4).toFixed(1)}" y="${(t.rect.y * 92 + 4).toFixed(1)}" width="${Math.max(2, t.rect.w * 92 - 1.5).toFixed(1)}" height="${Math.max(2, t.rect.h * 92 - 1.5).toFixed(1)}" rx="1.5" fill="${
        isTrans ? 'none' : 'rgba(255,255,255,0.55)'
      }" ${isTrans ? 'stroke="rgba(255,255,255,0.5)" stroke-dasharray="2 1.5" stroke-width="0.8"' : ''}/>`;
    })
    .join('');

  let swSvg = '';
  if (swatchBar && swatchBar.enabled && Array.isArray(swatchBar.items) && swatchBar.items.length > 0) {
    const count = swatchBar.items.length;
    const step = ((swatchBar.rect?.w || 0.84) * 92) / Math.max(1, count);
    const startX = (swatchBar.rect?.x || 0.08) * 92 + 4;
    const yPos = (swatchBar.rect?.y || 0.82) * 92 + 6;
    swSvg = swatchBar.items
      .map((item, idx) => {
        const cx = startX + idx * step + step / 2;
        if (swatchBar.shape === 'circle') {
          return `<circle cx="${cx.toFixed(1)}" cy="${(yPos + 4).toFixed(1)}" r="4" fill="${item.color}" stroke="#fff" stroke-width="0.8"/>`;
        }
        return `<rect x="${(cx - 4).toFixed(1)}" y="${yPos.toFixed(1)}" width="8" height="8" rx="1.5" fill="${item.color}" stroke="#fff" stroke-width="0.8"/>`;
      })
      .join('');
  }

  return `<svg viewBox="0 0 100 100" width="100%" height="100%">${shapes}${tRects}${swSvg}</svg>`;
}

export function renderThumbnailSVG(tpl: { build: () => GeneratedLayout }): string {
  const built = tpl.build();
  return renderThumbnailSVGFromLayout(built.slots, built.texts, built.swatchBar);
}
