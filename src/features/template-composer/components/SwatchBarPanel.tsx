import React from 'react';
import { Palette, Plus, Trash2 } from 'lucide-react';
import type { Language, SwatchBarConfig, SwatchItem, SwatchShape } from '../types/template';

interface SwatchBarPanelProps {
  lang: Language;
  swatchBar: SwatchBarConfig;
  onUpdateBar: (patch: Partial<SwatchBarConfig>, isLive?: boolean) => void;
  onUpdateItem: (id: string, patch: Partial<SwatchItem>, isLive?: boolean) => void;
  onAddItem: () => void;
  onRemoveItem: (id: string) => void;
}

export const SwatchBarPanel: React.FC<SwatchBarPanelProps> = ({
  lang,
  swatchBar,
  onUpdateBar,
  onUpdateItem,
  onAddItem,
  onRemoveItem,
}) => {
  const isAr = lang === 'ar';

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] p-3">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[hsl(var(--primary))]" />
          <span className="text-xs font-bold text-[hsl(var(--card-foreground))]">
            {isAr ? 'تفعيل شريط مربعات الألوان' : 'Enable Color Swatches Bar'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={swatchBar.enabled}
          onClick={() => onUpdateBar({ enabled: !swatchBar.enabled })}
          className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
            swatchBar.enabled ? 'bg-[hsl(var(--primary))]' : 'bg-[hsl(var(--muted-foreground))]/30'
          }`}
        >
          <span
            className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
              swatchBar.enabled
                ? isAr
                  ? '-translate-x-5'
                  : 'translate-x-5'
                : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'شكل العينات' : 'Swatch Shape'}
          </label>
          <select
            value={swatchBar.shape}
            onChange={(e) => onUpdateBar({ shape: e.target.value as SwatchShape })}
            className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
          >
            <option value="rounded">{isAr ? 'مربع ناعم' : 'Rounded Square'}</option>
            <option value="circle">{isAr ? 'دائري' : 'Circle'}</option>
            <option value="square">{isAr ? 'مربع حاد' : 'Sharp Square'}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'أسماء الألوان' : 'Color Labels'}
          </label>
          <button
            type="button"
            onClick={() => onUpdateBar({ showLabels: !swatchBar.showLabels })}
            className={`w-full rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              swatchBar.showLabels
                ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]'
                : 'border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] text-[hsl(var(--muted-foreground))]'
            }`}
          >
            {swatchBar.showLabels ? (isAr ? 'مفعّلة ✓' : 'Shown ✓') : isAr ? 'مخفية' : 'Hidden'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
            <span>{isAr ? 'الحجم' : 'Size'}</span>
            <span className="font-mono tabular-nums">{swatchBar.size}</span>
          </div>
          <input
            type="range"
            min="22"
            max="88"
            value={swatchBar.size}
            onChange={(e) => onUpdateBar({ size: parseInt(e.target.value, 10) }, true)}
            className="w-full accent-[hsl(var(--primary))]"
          />
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
            <span>{isAr ? 'التباعد' : 'Gap'}</span>
            <span className="font-mono tabular-nums">{swatchBar.gap}</span>
          </div>
          <input
            type="range"
            min="4"
            max="42"
            value={swatchBar.gap}
            onChange={(e) => onUpdateBar({ gap: parseInt(e.target.value, 10) }, true)}
            className="w-full accent-[hsl(var(--primary))]"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
            <span>{isAr ? 'سمك الإطار' : 'Border'}</span>
            <span className="font-mono tabular-nums">{swatchBar.borderWidth}px</span>
          </div>
          <input
            type="range"
            min="0"
            max="8"
            value={swatchBar.borderWidth}
            onChange={(e) => onUpdateBar({ borderWidth: parseInt(e.target.value, 10) }, true)}
            className="w-full accent-[hsl(var(--primary))]"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs text-[hsl(var(--muted-foreground))]">
            {isAr ? 'لون الإطار' : 'Border Color'}
          </label>
          <input
            type="color"
            value={swatchBar.borderColor}
            onChange={(e) => onUpdateBar({ borderColor: e.target.value }, true)}
            className="w-full h-9 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] p-1 cursor-pointer"
          />
        </div>
      </div>

      <div className="pt-2 border-t border-[hsl(var(--border))] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[hsl(var(--muted-foreground))]">
            {isAr ? `العينات اللونية (${swatchBar.items.length})` : `Color Items (${swatchBar.items.length})`}
          </span>
          <button type="button" onClick={onAddItem} className="btn-primary px-3 py-1.5 text-xs">
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة لون' : 'Add Color'}</span>
          </button>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pe-1">
          {swatchBar.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-2 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-2"
            >
              <input
                type="color"
                value={item.color}
                aria-label={`Color ${item.label}`}
                onChange={(e) => onUpdateItem(item.id, { color: e.target.value }, true)}
                className="w-9 h-8 rounded-lg border border-[hsl(var(--border))] bg-transparent p-0.5 cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={item.label}
                onChange={(e) => onUpdateItem(item.id, { label: e.target.value }, true)}
                placeholder={isAr ? 'اسم اللون' : 'Color name'}
                className="flex-1 min-w-0 rounded-lg border border-[hsl(var(--border))] bg-[hsla(var(--card),0.9)] px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => onRemoveItem(item.id)}
                disabled={swatchBar.items.length <= 1}
                aria-label="Remove color"
                className="w-7 h-7 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/15 disabled:opacity-30 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-[hsl(var(--muted-foreground))]">
        {isAr
          ? 'تلميح: يمكنك سحب شريط الألوان مباشرة فوق اللوحة أو تعديل حجمه من الزاوية.'
          : 'Tip: Drag or resize the swatch bar directly on the canvas.'}
      </p>
    </div>
  );
};
