import React, { useState } from 'react';
import { Plus, Trash2, Eye, EyeOff } from 'lucide-react';
import type { Language, TextFieldType, TextElementRecord } from '../types/template';

interface TextEditorPanelProps {
  lang: Language;
  textElements: TextElementRecord[];
  onAddText: (type: TextFieldType) => void;
  onUpdateText: (id: string, patch: Partial<TextElementRecord>, isTyping?: boolean) => void;
  onRemoveText: (id: string) => void;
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
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value as TextFieldType)}
          className="flex-1 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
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
                  value={txt.align}
                  onChange={(e) => onUpdateText(txt.id, { align: e.target.value as any })}
                  className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] px-2.5 py-1.5 text-xs"
                >
                  <option value="right">{isAr ? 'يمين' : 'Right'}</option>
                  <option value="center">{isAr ? 'وسط' : 'Center'}</option>
                  <option value="left">{isAr ? 'يسار' : 'Left'}</option>
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
