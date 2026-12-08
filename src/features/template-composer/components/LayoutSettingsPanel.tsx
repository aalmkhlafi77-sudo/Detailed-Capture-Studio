import React from 'react';
import type { Language, LayoutSettings } from '../types/template';

interface LayoutSettingsPanelProps {
  lang: Language;
  settings: LayoutSettings;
  onUpdate: (patch: Partial<LayoutSettings>, isRange?: boolean) => void;
}

export const LayoutSettingsPanel: React.FC<LayoutSettingsPanelProps> = ({ lang, settings, onUpdate }) => {
  const isAr = lang === 'ar';

  return (
    <div className="space-y-4 p-4">
      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          {isAr ? 'نوع الخلفية' : 'Background Type'}
        </label>
        <select
          value={settings.bgType}
          onChange={(e) => onUpdate({ bgType: e.target.value as any })}
          className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
        >
          <option value="solid">{isAr ? 'لون موحد' : 'Solid Color'}</option>
          <option value="gradient">{isAr ? 'تدرج لوني' : 'Gradient'}</option>
          <option value="transparent">{isAr ? 'شفاف (PNG)' : 'Transparent (PNG)'}</option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'لون الخلفية' : 'Primary Color'}
          </label>
          <input
            type="color"
            value={settings.bgColor}
            onChange={(e) => onUpdate({ bgColor: e.target.value }, true)}
            className="w-full h-10 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] p-1 cursor-pointer"
          />
        </div>
        {settings.bgType === 'gradient' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'نهاية التدرج' : 'Gradient End'}
            </label>
            <input
              type="color"
              value={settings.bgGradientEnd}
              onChange={(e) => onUpdate({ bgGradientEnd: e.target.value }, true)}
              className="w-full h-10 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] p-1 cursor-pointer"
            />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          {isAr ? 'الخانات الفارغة عند التصدير' : 'Empty Slots in Export'}
        </label>
        <select
          value={settings.emptySlotMode}
          onChange={(e) => onUpdate({ emptySlotMode: e.target.value as any })}
          className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))]"
        >
          <option value="transparent">{isAr ? 'تجاهل الخانات الفارغة' : 'Ignore Empty Slots'}</option>
          <option value="framed">{isAr ? 'إبقاء إطار فارغ مصمم' : 'Keep Styled Empty Frame'}</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          <span>{isAr ? 'الهوامش الخارجية' : 'Outer Margin'}</span>
          <span className="font-mono tabular-nums">{Math.round(settings.margin * 100)}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="0.12"
          step="0.005"
          value={settings.margin}
          onChange={(e) => onUpdate({ margin: parseFloat(e.target.value) }, true)}
          className="w-full accent-[hsl(var(--primary))]"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          <span>{isAr ? 'المسافة بين الصور' : 'Spacing Gap'}</span>
          <span className="font-mono tabular-nums">{Math.round(settings.gap * 1000)}</span>
        </div>
        <input
          type="range"
          min="0"
          max="0.06"
          step="0.002"
          value={settings.gap}
          onChange={(e) => onUpdate({ gap: parseFloat(e.target.value) }, true)}
          className="w-full accent-[hsl(var(--primary))]"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          <span>{isAr ? 'استدارة الزوايا' : 'Corner Radius'}</span>
          <span className="font-mono tabular-nums">{settings.borderRadius}px</span>
        </div>
        <input
          type="range"
          min="0"
          max="60"
          step="2"
          value={settings.borderRadius}
          onChange={(e) => onUpdate({ borderRadius: parseInt(e.target.value, 10) }, true)}
          className="w-full accent-[hsl(var(--primary))]"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'سمك الإطار' : 'Border Width'}
          </label>
          <input
            type="number"
            min="0"
            max="20"
            value={settings.borderWidth}
            onChange={(e) => onUpdate({ borderWidth: parseInt(e.target.value, 10) || 0 }, true)}
            className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] px-3 py-2 text-xs font-mono tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
            {isAr ? 'لون الإطار' : 'Border Color'}
          </label>
          <input
            type="color"
            value={settings.borderColor}
            onChange={(e) => onUpdate({ borderColor: e.target.value }, true)}
            className="w-full h-10 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.6)] p-1 cursor-pointer"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          <span>{isAr ? 'الظل الناعم' : 'Drop Shadow'}</span>
          <span className="font-mono tabular-nums">{settings.shadowBlur}</span>
        </div>
        <input
          type="range"
          min="0"
          max="40"
          step="2"
          value={settings.shadowBlur}
          onChange={(e) => onUpdate({ shadowBlur: parseInt(e.target.value, 10) }, true)}
          className="w-full accent-[hsl(var(--primary))]"
        />
      </div>
    </div>
  );
};
