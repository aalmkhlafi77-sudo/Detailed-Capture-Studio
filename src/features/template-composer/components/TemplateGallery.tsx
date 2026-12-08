import React from 'react';
import { getAllTemplates, renderThumbnailSVG } from '../engine/templateRegistry';
import { RATIO_PRESETS } from '../engine/templateSchema';
import type { Language, CustomTemplateRecord } from '../types/template';

interface TemplateGalleryProps {
  lang: Language;
  currentRatio: string;
  currentTemplateId: string;
  customTemplates: CustomTemplateRecord[];
  onSelectRatio: (ratioId: string) => void;
  onSelectTemplate: (templateId: string) => void;
  onSelectCustomTemplate: (customId: string) => void;
  onDeleteCustomTemplate: (customId: string) => void;
  onOpenSaveCustomModal: () => void;
}

export const TemplateGallery: React.FC<TemplateGalleryProps> = ({
  lang,
  currentRatio,
  currentTemplateId,
  customTemplates,
  onSelectRatio,
  onSelectTemplate,
  onSelectCustomTemplate,
  onDeleteCustomTemplate,
  onOpenSaveCustomModal,
}) => {
  const isAr = lang === 'ar';
  const allTemplates = getAllTemplates();

  return (
    <div className="space-y-6 p-4">
      {/* Ratio Selector */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
          {isAr ? 'مقاس اللوحة والنسبة' : 'Canvas Ratio & Dimensions'}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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

      {/* Custom Saved Templates */}
      {customTemplates.length > 0 && (
        <div className="space-y-3 pt-3 border-t border-[hsl(var(--border))]">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
            {isAr ? 'القوالب المخصصة المحفوظة' : 'Saved Custom Templates'}
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {customTemplates.map((ct) => (
              <div
                key={ct.id}
                className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-3 flex flex-col justify-between gap-2"
              >
                <div className="font-display text-xs font-semibold truncate">⭐ {ct.name}</div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectCustomTemplate(ct.id)}
                    className="btn-primary px-3 py-1 text-xs flex-1"
                  >
                    {isAr ? 'استخدام' : 'Use'}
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

      {/* Preset Templates */}
      <div className="space-y-3 pt-3 border-t border-[hsl(var(--border))]">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
            {isAr ? 'القوالب الجاهزة (16 قالب)' : 'Preset Templates (16)'}
          </h3>
          <button type="button" onClick={onOpenSaveCustomModal} className="btn-secondary px-3 py-1 text-xs">
            ⭐ {isAr ? 'حفظ الحالية' : 'Save Current'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {allTemplates.map((tpl) => {
            const isSelected = currentTemplateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl.id)}
                className={`rounded-xl border p-2.5 text-start transition-all cursor-pointer flex flex-col gap-2 ${
                  isSelected
                    ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] ring-2 ring-[hsla(var(--primary),0.3)]'
                    : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] hover:bg-[hsla(var(--muted),0.8)]'
                }`}
              >
                <div
                  className="aspect-square w-full rounded-lg bg-black/45 p-1.5 flex items-center justify-center overflow-hidden"
                  dangerouslySetInnerHTML={{ __html: renderThumbnailSVG(tpl) }}
                />
                <div className="space-y-0.5">
                  <div className="font-display font-semibold text-xs truncate">
                    {tpl.id}: {isAr ? tpl.nameAr : tpl.nameEn}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-[hsl(var(--muted-foreground))]">
                    🖼️ {tpl.slotCount} · ✍️ {tpl.textCount}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
