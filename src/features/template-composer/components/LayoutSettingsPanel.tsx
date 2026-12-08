import React, { useRef, useState } from 'react';
import { Film, Layers, Plus, Scissors, Trash2, Copy } from 'lucide-react';
import type { ImageSlotRecord, Language, LayoutSettings } from '../types/template';

interface LayoutSettingsPanelProps {
  lang: Language;
  settings: LayoutSettings;
  slots: ImageSlotRecord[];
  selectedSlotId: string | null;
  bgVideoName: string;
  hasBgVideo: boolean;
  storageInfoText: string;
  onSelectSlot: (slotId: string) => void;
  onUpdate: (patch: Partial<LayoutSettings>, isRange?: boolean) => void;
  onUpdateSlotProps: (slotId: string, patch: Partial<ImageSlotRecord>, isRange?: boolean) => void;
  onAddFloatingCard: () => void;
  onDuplicateFloatingCard: (slotId: string) => void;
  onDeleteFloatingCard: (slotId: string) => void;
  onPickBackgroundVideo: (file: File) => void;
  onRemoveBackgroundVideo: () => void;
  onOpenBannerSlice: () => void;
}

export const LayoutSettingsPanel: React.FC<LayoutSettingsPanelProps> = ({
  lang,
  settings,
  slots,
  selectedSlotId,
  bgVideoName,
  hasBgVideo,
  storageInfoText,
  onSelectSlot,
  onUpdate,
  onUpdateSlotProps,
  onAddFloatingCard,
  onDuplicateFloatingCard,
  onDeleteFloatingCard,
  onPickBackgroundVideo,
  onRemoveBackgroundVideo,
  onOpenBannerSlice,
}) => {
  const isAr = lang === 'ar';
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const floatingSlots = slots.filter((s) => s.role === 'floating');
  const activeFloating =
    floatingSlots.find((s) => s.slotId === selectedSlotId) || floatingSlots[0] || null;
  const [confirmRemoveVid, setConfirmRemoveVid] = useState(false);

  return (
    <div className="space-y-5 p-4">
      {/* Floating Card Inspector */}
      <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[hsl(var(--accent))]" />
            <span className="text-xs font-bold text-[hsl(var(--card-foreground))]">
              {isAr ? 'البطاقات العائمة' : 'Floating Cards'}
            </span>
          </div>
          <button type="button" onClick={onAddFloatingCard} className="btn-primary px-2.5 py-1 text-[11px]">
            <Plus className="w-3 h-3" />
            <span>{isAr ? 'إضافة بطاقة' : 'Add Card'}</span>
          </button>
        </div>

        {floatingSlots.length === 0 ? (
          <p className="text-[11px] text-[hsl(var(--muted-foreground))]">
            {isAr
              ? 'لا توجد بطاقات عائمة في هذا القالب. يمكنك إضافة بطاقة عائمة فوق الخلفية.'
              : 'No floating cards in this layout yet. Add one above the background.'}
          </p>
        ) : (
          activeFloating && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <select
                  value={activeFloating.slotId}
                  onChange={(e) => onSelectSlot(e.target.value)}
                  className="flex-1 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2.5 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                >
                  {floatingSlots.map((fs, i) => (
                    <option key={fs.slotId} value={fs.slotId}>
                      {isAr ? `بطاقة #${i + 1}` : `Card #${i + 1}`} ({fs.slotId})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onDuplicateFloatingCard(activeFloating.slotId)}
                  title={isAr ? 'نسخ البطاقة' : 'Duplicate card'}
                  className="w-8 h-8 icon-btn shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFloatingCard(activeFloating.slotId)}
                  title={isAr ? 'حذف البطاقة' : 'Delete card'}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/15 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                  <span>{isAr ? 'الشفافية' : 'Opacity'}</span>
                  <span className="font-mono tabular-nums">{Math.round((activeFloating.opacity ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={activeFloating.opacity ?? 1}
                  onChange={(e) => onUpdateSlotProps(activeFloating.slotId, { opacity: parseFloat(e.target.value) }, true)}
                  className="w-full accent-[hsl(var(--primary))]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                    <span>{isAr ? 'العرض %' : 'Width %'}</span>
                    <span className="font-mono tabular-nums">{Math.round(activeFloating.rect.w * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="0.95"
                    step="0.01"
                    value={activeFloating.rect.w}
                    onChange={(e) =>
                      onUpdateSlotProps(
                        activeFloating.slotId,
                        { rect: { ...activeFloating.rect, w: parseFloat(e.target.value) } },
                        true
                      )
                    }
                    className="w-full accent-[hsl(var(--primary))]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                    <span>{isAr ? 'الارتفاع %' : 'Height %'}</span>
                    <span className="font-mono tabular-nums">{Math.round(activeFloating.rect.h * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="0.95"
                    step="0.01"
                    value={activeFloating.rect.h}
                    onChange={(e) =>
                      onUpdateSlotProps(
                        activeFloating.slotId,
                        { rect: { ...activeFloating.rect, h: parseFloat(e.target.value) } },
                        true
                      )
                    }
                    className="w-full accent-[hsl(var(--primary))]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                  <span>{isAr ? 'ميل البطاقة' : 'Card Tilt'}</span>
                  <span className="font-mono tabular-nums">{activeFloating.cardRotation ?? 0}°</span>
                </div>
                <input
                  type="range"
                  min="-45"
                  max="45"
                  step="1"
                  value={activeFloating.cardRotation ?? 0}
                  onChange={(e) => onUpdateSlotProps(activeFloating.slotId, { cardRotation: parseInt(e.target.value, 10) }, true)}
                  className="w-full accent-[hsl(var(--primary))]"
                />
                <div className="flex items-center gap-1.5 pt-0.5">
                  {[-15, -3, 0, 3, 15].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => onUpdateSlotProps(activeFloating.slotId, { cardRotation: deg })}
                      className="flex-1 rounded-lg border border-[hsl(var(--border))] py-1 text-[10px] font-mono hover:bg-[hsla(var(--primary),0.14)]"
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )
        )}
      </div>

      {/* Background Video & Overlay Controls */}
      <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Film className="w-4 h-4 text-[hsl(var(--primary))]" />
            <span className="text-xs font-bold text-[hsl(var(--card-foreground))]">
              {isAr ? 'فيديو الخلفية' : 'Background Video'}
            </span>
          </div>
          <button type="button" onClick={() => videoInputRef.current?.click()} className="btn-secondary px-2.5 py-1 text-[11px]">
            {hasBgVideo ? (isAr ? 'تبديل الفيديو' : 'Replace Video') : isAr ? 'رفع فيديو MP4/WebM' : 'Upload Video'}
          </button>
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              if (f) onPickBackgroundVideo(f);
            }}
          />
        </div>

        {hasBgVideo ? (
          <div className="space-y-2.5">
            <div className="text-[11px] font-mono text-[hsl(var(--muted-foreground))] truncate">
              🎬 {bgVideoName || 'background-video'}
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[hsl(var(--muted-foreground))]">
                <span>{isAr ? 'تعتيم الخلفية فوق الفيديو' : 'Video Scrim Dimming'}</span>
                <span className="font-mono tabular-nums">{Math.round((settings.bgOverlayOpacity || 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.85"
                step="0.02"
                value={settings.bgOverlayOpacity ?? 0.22}
                onChange={(e) => onUpdate({ bgOverlayOpacity: parseFloat(e.target.value) }, true)}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </div>

            {!confirmRemoveVid ? (
              <button
                type="button"
                onClick={() => setConfirmRemoveVid(true)}
                className="w-full rounded-xl border border-rose-400/40 text-rose-500 hover:bg-rose-500/10 py-1.5 text-xs font-semibold"
              >
                {isAr ? 'إزالة فيديو الخلفية' : 'Remove Background Video'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmRemoveVid(false);
                    onRemoveBackgroundVideo();
                  }}
                  className="flex-1 rounded-xl bg-rose-600 text-white py-1.5 text-xs font-semibold"
                >
                  {isAr ? 'تأكيد الإزالة' : 'Confirm Remove'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRemoveVid(false)}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  {isAr ? 'تراجع' : 'Keep'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[hsl(var(--muted-foreground))]">
            {isAr
              ? 'أضف فيديو MP4/WebM صامت لتشغيله خلف البطاقات العائمة وتصديره لاحقاً.'
              : 'Attach a looping MP4/WebM background video behind floating cards.'}
          </p>
        )}

        <div className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] pt-1 border-t border-[hsl(var(--border))]">
          {storageInfoText}
        </div>
      </div>

      {/* Smart Banner Slicer Trigger */}
      <button type="button" onClick={onOpenBannerSlice} className="w-full btn-secondary py-2.5 text-xs">
        <Scissors className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
        <span>{isAr ? 'تقطيع صورة واحدة لخانات البانر' : 'Smart Split Image to Banner Slots'}</span>
      </button>

      {/* Background Color / Gradient */}
      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
          {isAr ? 'نوع الخلفية' : 'Background Type'}
        </label>
        <select
          value={settings.bgType}
          onChange={(e) => onUpdate({ bgType: e.target.value as any })}
          className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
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
          className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3.5 py-2 text-xs text-[hsl(var(--foreground))] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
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
