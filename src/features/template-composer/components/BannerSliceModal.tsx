import React, { useEffect, useRef, useState } from 'react';
import { Scissors, Upload, X, AlertTriangle, Check } from 'lucide-react';
import { sliceImageIntoSlots, type BannerSliceFitMode, type BannerSliceResultSlot } from '../engine/bannerSplitter';
import type { ImageSlotRecord, Language } from '../types/template';

interface BannerSliceModalProps {
  open: boolean;
  lang: Language;
  canvasWidth: number;
  canvasHeight: number;
  slots: ImageSlotRecord[];
  projectAssets: Array<{ assetId: string; objectUrl: string; fileName: string; img: HTMLImageElement }>;
  onClose: () => void;
  onApplySlices: (results: BannerSliceResultSlot[], zeroGap: boolean) => Promise<void>;
}

export const BannerSliceModal: React.FC<BannerSliceModalProps> = ({
  open,
  lang,
  canvasWidth,
  canvasHeight,
  slots,
  projectAssets,
  onClose,
  onApplySlices,
}) => {
  const isAr = lang === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fitMode, setFitMode] = useState<BannerSliceFitMode>('cover');
  const [zeroGap, setZeroGap] = useState(true);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState<string>('banner');
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [isOwnedUrl, setIsOwnedUrl] = useState(false);
  const [slicing, setSlicing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      if (isOwnedUrl && sourceUrl) {
        URL.revokeObjectURL(sourceUrl);
      }
      setSourceUrl(null);
      setSourceImg(null);
      setIsOwnedUrl(false);
      setErrorMsg(null);
      setSlicing(false);
    }
  }, [open, isOwnedUrl, sourceUrl]);

  if (!open) return null;

  const handleFileChange = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg(isAr ? 'يرجى اختيار ملف صورة صالح.' : 'Please choose a valid image file.');
      return;
    }
    setErrorMsg(null);
    if (isOwnedUrl && sourceUrl) {
      URL.revokeObjectURL(sourceUrl);
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setSourceUrl(url);
      setSourceImg(img);
      setSourceName(file.name);
      setIsOwnedUrl(true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErrorMsg(isAr ? 'تعذر فك ترميز الصورة المختارة.' : 'Could not decode selected image.');
    };
    img.src = url;
  };

  const handlePickExisting = (asset: { assetId: string; objectUrl: string; fileName: string; img: HTMLImageElement }) => {
    setErrorMsg(null);
    if (isOwnedUrl && sourceUrl) {
      URL.revokeObjectURL(sourceUrl);
    }
    setSourceUrl(asset.objectUrl);
    setSourceImg(asset.img);
    setSourceName(asset.fileName);
    setIsOwnedUrl(false);
  };

  const handleConfirm = async () => {
    if (!sourceImg || slicing) return;
    setSlicing(true);
    setErrorMsg(null);
    try {
      const sliced = await sliceImageIntoSlots(sourceImg, canvasWidth, canvasHeight, slots, {
        baseName: sourceName,
        fitMode,
      });
      await onApplySlices(sliced, zeroGap);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isAr ? 'فشل تقطيع الصورة.' : 'Slicing failed.');
    } finally {
      setSlicing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 sm:p-6 space-y-4 shadow-elevated max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[hsl(var(--primary))]" />
            <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
              {isAr ? `تقطيع صورة بانورامية على ${slots.length} خانات` : `Split Image Across ${slots.length} Slots`}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[hsl(var(--muted-foreground))] leading-relaxed">
          {isAr
            ? 'اختر صورة واحدة عالية الدقة ليتم تقطيعها تلقائياً بدون فقد على جميع خانات القالب الحالية. لن تتأثر صورك الحالية إذا ضغطت إلغاء.'
            : 'Choose a single high-res image to automatically slice across the current template slots. Existing photos stay untouched if you cancel.'}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-primary px-4 py-2 text-xs"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isAr ? 'اختيار صورة من الجهاز' : 'Upload Image'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              handleFileChange(f);
            }}
          />

          {projectAssets.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto py-1">
              {projectAssets.map((a) => (
                <button
                  key={a.assetId}
                  type="button"
                  onClick={() => handlePickExisting(a)}
                  title={a.fileName}
                  className={`w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                    sourceUrl === a.objectUrl ? 'border-[hsl(var(--primary))]' : 'border-[hsl(var(--border))]'
                  }`}
                >
                  <img src={a.objectUrl} alt={a.fileName} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Grid Overlay Preview */}
        {sourceUrl && sourceImg && (
          <div className="flex justify-center bg-[#090712] p-3 rounded-2xl border border-[hsl(var(--border))]">
            <div
              className="relative overflow-hidden rounded-lg border border-white/20"
              style={{
                width: '100%',
                maxWidth: '340px',
                aspectRatio: `${canvasWidth} / ${canvasHeight}`,
              }}
            >
              <img
                src={sourceUrl}
                alt="Banner slice source"
                className={`w-full h-full ${fitMode === 'stretch' ? 'object-fill' : 'object-cover'}`}
              />
              <div className="absolute inset-0 pointer-events-none">
                {slots.map((s, i) => (
                  <div
                    key={s.slotId}
                    style={{
                      left: `${s.rect.x * 100}%`,
                      top: `${s.rect.y * 100}%`,
                      width: `${s.rect.w * 100}%`,
                      height: `${s.rect.h * 100}%`,
                    }}
                    className="absolute border border-dashed border-white/80 bg-black/15 flex items-center justify-center"
                  >
                    <span className="px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono">
                      #{i + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[hsl(var(--muted-foreground))]">
              {isAr ? 'طريقة الملاءمة قبل التقطيع' : 'Pre-Slice Fit Mode'}
            </label>
            <select
              value={fitMode}
              onChange={(e) => setFitMode(e.target.value as BannerSliceFitMode)}
              className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-2 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
            >
              <option value="cover">{isAr ? 'ملء متناسب بدون مط (موصى به)' : 'Proportional Cover (Recommended)'}</option>
              <option value="stretch">{isAr ? 'مط الصورة لكامل اللوحة' : 'Stretch to Fit Canvas'}</option>
            </select>
          </div>

          <label className="flex items-center gap-2 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.3)] px-3 py-2 cursor-pointer self-end h-10">
            <input
              type="checkbox"
              checked={zeroGap}
              onChange={(e) => setZeroGap(e.target.checked)}
              className="accent-[hsl(var(--primary))]"
            />
            <span className="text-xs font-medium">
              {isAr ? 'تصفير الفراغات (بنر متصل 0px)' : 'Zero Gap Seamless Banner (0px)'}
            </span>
          </label>
        </div>

        {fitMode === 'stretch' && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {isAr
                ? 'وضع المط يغير أبعاد الصورة إذا اختلفت نسبتها عن اللوحة وقد يسبب تمدداً بصرياً.'
                : 'Stretch mode alters aspect ratio when source ratio differs from the canvas and may cause visual distortion.'}
            </span>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-rose-400/50 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[hsl(var(--border))]">
          <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!sourceImg || slicing}
            onClick={() => void handleConfirm()}
            className="btn-primary px-5 py-2 text-xs"
          >
            <Check className="w-4 h-4" />
            <span>{slicing ? (isAr ? 'جارٍ التقطيع...' : 'Slicing...') : isAr ? 'تقطيع وتوزيع الآن' : 'Slice & Distribute'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
