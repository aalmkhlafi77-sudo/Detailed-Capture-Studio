import React, { useState } from 'react';
import { getAllTemplates, renderThumbnailSVG, renderThumbnailSVGFromLayout, type GeneratedLayout, type TemplateGroup } from '../engine/templateRegistry';
import { RATIO_PRESETS } from '../engine/templateSchema';
import type { Language, CustomTemplateRecord } from '../types/template';

interface TemplateGalleryProps {
  lang: Language;
  mode: 'ratios' | 'templates' | 'custom';
  currentRatio: string;
  canvasWidth: number;
  canvasHeight: number;
  currentTemplateId: string;
  customTemplates: CustomTemplateRecord[];
  onSelectRatio: (ratioId: string, customW?: number, customH?: number) => void;
  onSelectTemplate: (templateId: string) => void;
  onApplyCustomGenerated: (layout: GeneratedLayout, customName: string) => void;
  onSelectCustomTemplate: (customId: string) => void;
  onDeleteCustomTemplate: (customId: string) => void;
  onOpenSaveCustomModal: () => void;
}

const GROUP_LABELS: Record<TemplateGroup, { ar: string; en: string }> = {
  groupE: { ar: '✨ قوالب الهيرو والبطاقات العائمة', en: '✨ Hero & Floating Cards' },
  groupD: { ar: '🎨 العينات والأشكال والبنرات المتقدمة', en: '🎨 Swatches, Shapes & Banners' },
  groupA: { ar: '🖼️ عرض المنتج + صور فرعية', en: '🖼️ Product Showcase' },
  groupB: { ar: '📝 المنتج + نصوص وبطاقات', en: '📝 Details & Info Cards' },
  groupC: { ar: '▦ شبكات العينات والألوان', en: '▦ Swatch Grids' },
};

export const TemplateGallery: React.FC<TemplateGalleryProps> = ({
  lang,
  mode,
  currentRatio,
  canvasWidth,
  canvasHeight,
  currentTemplateId,
  customTemplates,
  onSelectRatio,
  onSelectTemplate,
  onApplyCustomGenerated,
  onSelectCustomTemplate,
  onDeleteCustomTemplate,
  onOpenSaveCustomModal,
}) => {
  const isAr = lang === 'ar';
  const allTemplates = getAllTemplates();

  // Custom Dimension State
  const [customW, setCustomW] = useState(String(canvasWidth));
  const [customH, setCustomH] = useState(String(canvasHeight));

  // Custom Dynamic Layout Builder State
  const [dynMode, setDynMode] = useState<'hero' | 'grid'>('hero');
  const [dynThumbCount, setDynThumbCount] = useState(4);
  const [dynThumbPos, setDynThumbPos] = useState<'bottom' | 'side' | 'both'>('bottom');
  const [dynHeroRatio, setDynHeroRatio] = useState(0.7);
  const [dynHasDesc, setDynHasDesc] = useState(true);
  const [dynCols, setDynCols] = useState(3);
  const [dynRows, setDynRows] = useState(3);
  const [dynCaptions, setDynCaptions] = useState(false);

  if (mode === 'ratios') {
    return (
      <div className="space-y-5 p-4">
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
            {isAr ? 'مقاس اللوحة والنسبة' : 'Canvas Ratio & Dimensions'}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {RATIO_PRESETS.flatMap((g) => g.items).map((item) => {
              const isSelected = currentRatio === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectRatio(item.id)}
                  className={`rounded-xl border p-2.5 text-start transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))] shadow-sm'
                      : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] hover:bg-[hsla(var(--muted),0.8)]'
                  }`}
                >
                  <div className="font-display font-bold text-xs">{item.label}</div>
                  <div className="text-[10px] font-mono tabular-nums opacity-75">
                    {item.w} × {item.h}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-[hsl(var(--border))] space-y-2.5">
          <h4 className="text-xs font-bold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'مقاس مخصص بالبكسل' : 'Custom Pixel Size'}
          </h4>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">{isAr ? 'العرض' : 'Width'}</label>
              <input
                type="number"
                min="200"
                max="6000"
                value={customW}
                onChange={(e) => setCustomW(e.target.value)}
                className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.5)] px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">{isAr ? 'الارتفاع' : 'Height'}</label>
              <input
                type="number"
                min="200"
                max="6000"
                value={customH}
                onChange={(e) => setCustomH(e.target.value)}
                className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.5)] px-3 py-1.5 text-xs font-mono"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const w = Math.max(200, Math.min(6000, parseInt(customW, 10) || 1080));
              const h = Math.max(200, Math.min(6000, parseInt(customH, 10) || 1080));
              onSelectRatio(`${w}x${h}`, w, h);
            }}
            className="w-full btn-primary py-2 text-xs"
          >
            {isAr ? 'تطبيق المقاس المخصص' : 'Apply Custom Size'}
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'custom') {
    const cfg =
      dynMode === 'grid'
        ? { isGridOnly: true, cols: dynCols, rows: dynRows, hasCaptions: dynCaptions }
        : { hasHero: true, thumbCount: dynThumbCount, thumbPos: dynThumbPos, heroRatio: dynHeroRatio, hasDesc: dynHasDesc };

    return (
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
            {isAr ? 'مولد التخطيط المخصص' : 'Custom Layout Builder'}
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setDynMode('hero')}
            className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
              dynMode === 'hero'
                ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]'
                : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)]'
            }`}
          >
            {isAr ? 'صورة رئيسية + مصغرات' : 'Hero + Thumbs'}
          </button>
          <button
            type="button"
            onClick={() => setDynMode('grid')}
            className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
              dynMode === 'grid'
                ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]'
                : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)]'
            }`}
          >
            {isAr ? 'شبكة متساوية' : 'Uniform Grid'}
          </button>
        </div>

        {dynMode === 'hero' ? (
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))] mb-1">
                <span>{isAr ? 'عدد المصغرات' : 'Thumbnail Count'}</span>
                <span className="font-mono">{dynThumbCount}</span>
              </div>
              <input
                type="range"
                min="0"
                max="8"
                value={dynThumbCount}
                onChange={(e) => setDynThumbCount(parseInt(e.target.value, 10))}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </div>

            <div>
              <label className="block text-xs text-[hsl(var(--muted-foreground))] mb-1">
                {isAr ? 'موضع المصغرات' : 'Thumbnail Position'}
              </label>
              <select
                value={dynThumbPos}
                onChange={(e) => setDynThumbPos(e.target.value as any)}
                className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
              >
                <option value="bottom">{isAr ? 'شريط سفلي' : 'Bottom Strip'}</option>
                <option value="side">{isAr ? 'شريط جانبي' : 'Side Column'}</option>
                <option value="both">{isAr ? 'جانبي + سفلي' : 'Side + Bottom'}</option>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))] mb-1">
                <span>{isAr ? 'نسبة الرئيسية' : 'Hero Ratio'}</span>
                <span className="font-mono">{Math.round(dynHeroRatio * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.45"
                max="0.82"
                step="0.02"
                value={dynHeroRatio}
                onChange={(e) => setDynHeroRatio(parseFloat(e.target.value))}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={dynHasDesc}
                onChange={(e) => setDynHasDesc(e.target.checked)}
                className="accent-[hsl(var(--primary))]"
              />
              <span>{isAr ? 'إضافة شريط اسم ووصف المنتج' : 'Include Title & Description Bar'}</span>
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-[hsl(var(--muted-foreground))] mb-1">{isAr ? 'الأعمدة' : 'Columns'}</label>
                <input
                  type="number"
                  min="1"
                  max="6"
                  value={dynCols}
                  onChange={(e) => setDynCols(Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 2)))}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.5)] px-3 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[hsl(var(--muted-foreground))] mb-1">{isAr ? 'الصفوف' : 'Rows'}</label>
                <input
                  type="number"
                  min="1"
                  max="6"
                  value={dynRows}
                  onChange={(e) => setDynRows(Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 2)))}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.5)] px-3 py-1.5 text-xs font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={dynCaptions}
                onChange={(e) => setDynCaptions(e.target.checked)}
                className="accent-[hsl(var(--primary))]"
              />
              <span>{isAr ? 'إضافة أكواد وتسميات أسفل كل خلية' : 'Include Caption Codes Under Each Cell'}</span>
            </label>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            import('../engine/templateRegistry').then(({ generateLayout }) => {
              const built = generateLayout(cfg);
              onApplyCustomGenerated(built, dynMode === 'grid' ? `Grid-${dynCols}x${dynRows}` : `Custom-${dynThumbCount}`);
            });
          }}
          className="w-full btn-primary py-2.5 text-xs"
        >
          {isAr ? 'تطبيق التصميم المخصص' : 'Apply Custom Layout'}
        </button>
      </div>
    );
  }

  // Templates Mode (All 28 Presets grouped + Custom Saved)
  const groupsOrder: TemplateGroup[] = ['groupE', 'groupD', 'groupA', 'groupB', 'groupC'];

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
          {isAr ? 'القوالب الاحترافية (28)' : 'Templates (28)'}
        </h3>
        <button type="button" onClick={onOpenSaveCustomModal} className="btn-secondary px-3 py-1 text-xs">
          ⭐ {isAr ? 'حفظ الحالية' : 'Save Current'}
        </button>
      </div>

      {customTemplates.length > 0 && (
        <div className="space-y-2.5 pb-3 border-b border-[hsl(var(--border))]">
          <h4 className="text-[11px] font-bold text-[hsl(var(--accent))]">
            {isAr ? '⭐ القوالب المخصصة المحفوظة' : '⭐ Saved Custom Templates'}
          </h4>
          <div className="grid grid-cols-2 gap-2.5">
            {customTemplates.map((ct) => (
              <div
                key={ct.id}
                className="rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-2 flex flex-col gap-2"
              >
                <div
                  className="aspect-square w-full rounded-lg bg-black/45 p-1 flex items-center justify-center overflow-hidden"
                  dangerouslySetInnerHTML={{
                    __html: renderThumbnailSVGFromLayout(ct.slots, ct.textElements, ct.swatchBar),
                  }}
                />
                <div className="font-display text-xs font-semibold truncate">{ct.name}</div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectCustomTemplate(ct.id)}
                    className="btn-primary px-2.5 py-1 text-[11px] flex-1"
                  >
                    {isAr ? 'تطبيق' : 'Use'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomTemplate(ct.id)}
                    aria-label="Delete template"
                    className="w-7 h-7 icon-btn text-rose-500 hover:bg-rose-500/15"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {groupsOrder.map((grp) => {
        const items = allTemplates.filter((t) => t.group === grp);
        if (items.length === 0) return null;
        return (
          <div key={grp} className="space-y-2.5">
            <h4 className="text-[11px] font-bold text-[hsl(var(--foreground))] opacity-85">
              {isAr ? GROUP_LABELS[grp].ar : GROUP_LABELS[grp].en}
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              {items.map((tpl) => {
                const isSelected = currentTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onSelectTemplate(tpl.id)}
                    className={`rounded-xl border p-2 text-start transition-all cursor-pointer flex flex-col gap-1.5 ${
                      isSelected
                        ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] ring-2 ring-[hsla(var(--primary),0.3)]'
                        : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.35)] hover:bg-[hsla(var(--muted),0.75)]'
                    }`}
                  >
                    <div
                      className="aspect-square w-full rounded-lg bg-black/45 p-1.5 flex items-center justify-center overflow-hidden"
                      dangerouslySetInnerHTML={{ __html: renderThumbnailSVG(tpl) }}
                    />
                    <div className="space-y-0.5">
                      <div className="font-display font-semibold text-[11px] leading-tight line-clamp-2">
                        {tpl.id}: {isAr ? tpl.nameAr : tpl.nameEn}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-[hsl(var(--muted-foreground))]">
                        🖼️ {tpl.slotCount}
                        {tpl.textCount > 0 ? ` · ✍️ ${tpl.textCount}` : ''}
                        {tpl.hasSwatches ? ' · 🎨' : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
