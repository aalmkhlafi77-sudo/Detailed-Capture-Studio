import React, { useState } from 'react';
import { Plus, Trash2, Eye, EyeOff } from 'lucide-react';
import {
  DEFAULT_VISIBLE_TEXT_BG,
  isTextBackgroundTransparent,
  toggleTextBackgroundPatch,
} from '../engine/templateSchema';
import type { Language, TextFieldType, TextElementRecord } from '../types/template';

interface TextEditorPanelProps {
  lang: Language;
  textElements: TextElementRecord[];
  onAddText: (type: TextFieldType) => void;
  onUpdateText: (id: string, patch: Partial<TextElementRecord>, isTyping?: boolean) => void;
  onRemoveText: (id: string) => void;
}

function toHexForColorInput(colorStr: string | undefined, fallback = '#0f0b1e'): string {
  const s = String(colorStr ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    const toHex = (n: string) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0');
    return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
  }
  return fallback;
}

const FIELD_TYPES: Array<{ id: TextFieldType; ar: string; en: string }> = [
  { id: 'title', ar: 'اسم المنتج', en: 'Product Title' },
  { id: 'description', ar: 'الوصف', en: 'Description' },
  { id: 'code', ar: 'كود المنتج', en: 'Product Code' },
  { id: 'size', ar: 'المقاس', en: 'Dimensions' },
  { id: 'material', ar: 'نوع الخامة', en: 'Material' },
  { id: 'color', ar: 'اللون', en: 'Color' },
  { id: 'price', ar: 'السعر', en: 'Price' },
  { id: 'notes', ar: 'ملاحظات', en: 'Notes' },
  { id: 'free', ar: 'نص حر', en: 'Free Text' },
];

export const TextEditorPanel: React.FC<TextEditorPanelProps> = ({
  lang,
  textElements,
  onAddText,
  onUpdateText,
  onRemoveText,
}) => {
  const [selectedType, setSelectedType] = useState<TextFieldType>('free');
  const isAr = lang === 'ar';

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <select
          aria-label={isAr ? 'نوع الحقل النصي' : 'Text field type'}
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value as TextFieldType)}
          className="flex-1 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
        >
          {FIELD_TYPES.map((f) => (
            <option key={f.id} value={f.id}>
              {isAr ? f.ar : f.en}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => onAddText(selectedType)} className="btn-primary px-4 py-2 text-xs">
          <Plus className="w-3.5 h-3.5" />
          <span>{isAr ? 'إضافة حقل' : 'Add Field'}</span>
        </button>
      </div>

      {textElements.length === 0 && (
        <p className="text-xs text-[hsl(var(--muted-foreground))] text-center py-6">
          {isAr ? 'لا توجد حقول نصية. أضف حقلاً من الأعلى.' : 'No text fields. Add one above.'}
        </p>
      )}

      <div className="space-y-3">
        {textElements.map((txt) => (
          <div
            key={txt.id}
            className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--card),0.8)] p-3.5 space-y-3 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[hsl(var(--card-foreground))]">
                {isAr ? txt.labelAr : txt.labelEn}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateText(txt.id, { visible: !txt.visible })}
                  aria-label={txt.visible ? 'Hide' : 'Show'}
                  className="w-7 h-7 icon-btn"
                >
                  {txt.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveText(txt.id)}
                  aria-label="Remove field"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/15 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              value={txt.text}
              onChange={(e) => onUpdateText(txt.id, { text: e.target.value }, true)}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] px-3 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
            />

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                  {isAr ? 'الحجم' : 'Size'}
                </label>
                <input
                  type="number"
                  min="10"
                  max="140"
                  value={txt.fontSize}
                  onChange={(e) => onUpdateText(txt.id, { fontSize: parseInt(e.target.value, 10) || 24 }, true)}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                  {isAr ? 'اللون' : 'Color'}
                </label>
                <input
                  type="color"
                  value={txt.color}
                  onChange={(e) => onUpdateText(txt.id, { color: e.target.value }, true)}
                  className="w-full h-8 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] p-1 cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[hsl(var(--muted-foreground))] mb-1">
                  {isAr ? 'المحاذاة' : 'Align'}
                </label>
                <select
                  aria-label={isAr ? 'محاذاة النص' : 'Text alignment'}
                  value={txt.align}
                  onChange={(e) => onUpdateText(txt.id, { align: e.target.value as any })}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2.5 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                >
                  <option value="right">{isAr ? 'يمين' : 'Right'}</option>
                  <option value="center">{isAr ? 'وسط' : 'Center'}</option>
                  <option value="left">{isAr ? 'يسار' : 'Left'}</option>
                </select>
              </div>
            </div>

            {(() => {
              const isTransparent = isTextBackgroundTransparent(txt);
              const activeBg =
                !isTransparent
                  ? txt.bgColor
                  : txt.savedBgColor && txt.savedBgColor.trim().toLowerCase() !== 'transparent'
                    ? txt.savedBgColor
                    : DEFAULT_VISIBLE_TEXT_BG;
              return (
                <div className="pt-2 border-t border-[hsla(var(--border),0.6)] flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[hsl(var(--muted-foreground))]">
                    {isAr ? 'خلفية النص' : 'Text Background'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!isTransparent && (
                      <input
                        type="color"
                        aria-label={isAr ? 'لون خلفية النص' : 'Text background color'}
                        value={toHexForColorInput(activeBg)}
                        onChange={(e) =>
                          onUpdateText(txt.id, { bgColor: e.target.value, savedBgColor: e.target.value }, true)
                        }
                        className="w-7 h-7 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-0.5 cursor-pointer shrink-0"
                      />
                    )}
                    <div
                      role="group"
                      aria-label={isAr ? 'خلفية النص' : 'Text Background'}
                      className="inline-flex rounded-lg border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.45)] p-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        aria-pressed={!isTransparent}
                        onClick={() => onUpdateText(txt.id, toggleTextBackgroundPatch(txt, false))}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          !isTransparent
                            ? 'bg-[hsl(var(--primary))] text-white shadow-xs'
                            : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
                        }`}
                      >
                        {isAr ? 'ظاهرة' : 'Visible'}
                      </button>
                      <button
                        type="button"
                        aria-pressed={isTransparent}
                        onClick={() => onUpdateText(txt.id, toggleTextBackgroundPatch(txt, true))}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          isTransparent
                            ? 'bg-[hsl(var(--primary))] text-white shadow-xs'
                            : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
                        }`}
                      >
                        {isAr ? 'شفافة' : 'Transparent'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        ))}
      </div>
    </div>
  );
};
