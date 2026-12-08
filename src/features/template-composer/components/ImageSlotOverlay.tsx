import React from 'react';
import { ImageSlotRecord, LayoutSettings } from '../types/template';
import { computeSlotPixelRect } from '../engine/compositionRenderer';
import { RotateCw, ZoomIn, ZoomOut, RefreshCw, Trash2, Edit3 } from 'lucide-react';

interface ImageSlotOverlayProps {
  slots: ImageSlotRecord[];
  displayW: number;
  displayH: number;
  layoutSettings: LayoutSettings;
  selectedSlotId: string | null;
  hasAssetResolver: (assetId: string | null) => boolean;
  onSelectSlot: (slotId: string) => void;
  onOpenSlotSource: (slotId: string) => void;
  onOpenEditor: (slotId: string) => void;
  onQuickZoom: (slotId: string, delta: number) => void;
  onQuickRotate: (slotId: string) => void;
  onQuickReset: (slotId: string) => void;
  onRemoveImage: (slotId: string) => void;
  addPhotoLabel: string;
}

export const ImageSlotOverlay: React.FC<ImageSlotOverlayProps> = ({
  slots,
  displayW,
  displayH,
  layoutSettings,
  selectedSlotId,
  hasAssetResolver,
  onSelectSlot,
  onOpenSlotSource,
  onOpenEditor,
  onQuickZoom,
  onQuickRotate,
  onQuickReset,
  onRemoveImage,
  addPhotoLabel,
}) => {
  return (
    <div className="absolute inset-0 pointer-events-none">
      {slots.map((slot) => {
        const px = computeSlotPixelRect(slot, displayW, displayH, layoutSettings);
        const hasImg = hasAssetResolver(slot.assetId);
        const isSelected = selectedSlotId === slot.slotId;

        return (
          <div
            key={slot.slotId}
            style={{
              left: `${px.x}px`,
              top: `${px.y}px`,
              width: `${px.w}px`,
              height: `${px.h}px`,
            }}
            className={`absolute pointer-events-auto transition-all duration-200 cursor-pointer rounded-lg border-2 ${
              isSelected
                ? 'border-[hsl(var(--primary))] ring-4 ring-[hsla(var(--primary),0.35)] z-20 shadow-lg'
                : 'border-transparent hover:border-[hsla(var(--primary),0.6)] z-10'
            }`}
            onClick={(e) => {
              e.stopPropagation();
              if (!hasImg) {
                onOpenSlotSource(slot.slotId);
              } else {
                onSelectSlot(slot.slotId);
              }
            }}
          >
            {!hasImg && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[hsla(var(--primary),0.08)] hover:bg-[hsla(var(--primary),0.18)] text-[hsl(var(--primary))] rounded-lg transition-colors p-2">
                <span className="text-2xl font-bold">+</span>
                <span className="text-[11px] font-semibold text-center leading-tight">{addPhotoLabel}</span>
              </div>
            )}

            {hasImg && isSelected && (
              <div
                className="absolute -top-12 start-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/85 backdrop-blur-md border border-white/20 rounded-full px-2.5 py-1.5 shadow-elevated z-30"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title="Edit / Crop"
                  onClick={() => onOpenEditor(slot.slotId)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Replace"
                  onClick={() => onOpenSlotSource(slot.slotId)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Zoom In"
                  onClick={() => onQuickZoom(slot.slotId, 0.15)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Zoom Out"
                  onClick={() => onQuickZoom(slot.slotId, -0.15)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Rotate 90°"
                  onClick={() => onQuickRotate(slot.slotId)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Remove"
                  onClick={() => onRemoveImage(slot.slotId)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-rose-300 hover:bg-rose-500/30 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
