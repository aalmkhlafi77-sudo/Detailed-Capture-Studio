import React, { useRef } from 'react';
import { computeRectPixels, computeSlotPixelRect } from '../engine/compositionRenderer';
import { RotateCw, ZoomIn, ZoomOut, Trash2, Edit3, RefreshCw, Move } from 'lucide-react';
import type { ImageSlotRecord, LayoutSettings, RelativeRect, SwatchBarConfig, TextElementRecord } from '../types/template';

interface ImageSlotOverlayProps {
  slots: ImageSlotRecord[];
  textElements: TextElementRecord[];
  swatchBar: SwatchBarConfig;
  displayW: number;
  displayH: number;
  layoutSettings: LayoutSettings;
  selectedSlotId: string | null;
  selectedTextId: string | null;
  selectedSwatch: boolean;
  hasBgVideo: boolean;
  hasAssetResolver: (assetId: string | null) => boolean;
  onSelectSlot: (slotId: string) => void;
  onSelectText: (textId: string) => void;
  onSelectSwatch: () => void;
  onOpenSlotSource: (slotId: string) => void;
  onOpenEditor: (slotId: string) => void;
  onQuickZoom: (slotId: string, delta: number) => void;
  onQuickRotate: (slotId: string) => void;
  onRemoveImage: (slotId: string) => void;
  onDeleteFloatingSlot: (slotId: string) => void;
  onUpdateSlotRect: (slotId: string, rect: RelativeRect, isLiveDrag: boolean) => void;
  onUpdateTextRect: (textId: string, rect: RelativeRect, isLiveDrag: boolean) => void;
  onUpdateSwatchRect: (rect: RelativeRect, isLiveDrag: boolean) => void;
  addPhotoLabel: string;
  floatingBadgeLabel: string;
  videoActiveLabel: string;
}

type DragTargetInit =
  | { kind: 'slot'; id: string; mode: 'move' | 'resize'; origRect: RelativeRect }
  | { kind: 'text'; id: string; mode: 'move' | 'resize'; origRect: RelativeRect }
  | { kind: 'swatch'; mode: 'move' | 'resize'; origRect: RelativeRect };

type DragTarget = DragTargetInit & { startX: number; startY: number; moved: boolean };

function clampRect(rect: RelativeRect, minW = 0.08, minH = 0.06): RelativeRect {
  const w = Math.max(minW, Math.min(1, rect.w));
  const h = Math.max(minH, Math.min(1, rect.h));
  const x = Math.max(-0.04, Math.min(1 - w * 0.4, rect.x));
  const y = Math.max(-0.04, Math.min(1 - h * 0.4, rect.y));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

export const ImageSlotOverlay: React.FC<ImageSlotOverlayProps> = ({
  slots,
  textElements,
  swatchBar,
  displayW,
  displayH,
  layoutSettings,
  selectedSlotId,
  selectedTextId,
  selectedSwatch,
  hasBgVideo,
  hasAssetResolver,
  onSelectSlot,
  onSelectText,
  onSelectSwatch,
  onOpenSlotSource,
  onOpenEditor,
  onQuickZoom,
  onQuickRotate,
  onRemoveImage,
  onDeleteFloatingSlot,
  onUpdateSlotRect,
  onUpdateTextRect,
  onUpdateSwatchRect,
  addPhotoLabel,
  floatingBadgeLabel,
  videoActiveLabel,
}) => {
  const dragRef = useRef<DragTarget | null>(null);
  const innerW = Math.max(20, displayW * (1 - (layoutSettings.margin || 0) * 2));
  const innerH = Math.max(20, displayH * (1 - (layoutSettings.margin || 0) * 2));

  const startDrag = (
    e: React.PointerEvent<HTMLElement>,
    target: DragTargetInit
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      ...target,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    } as DragTarget;
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) {
      d.moved = true;
    }
    if (!d.moved) return;

    const dxNorm = dxPx / innerW;
    const dyNorm = dyPx / innerH;
    const nextRect =
      d.mode === 'move'
        ? clampRect({
            x: d.origRect.x + dxNorm,
            y: d.origRect.y + dyNorm,
            w: d.origRect.w,
            h: d.origRect.h,
          })
        : clampRect({
            x: d.origRect.x,
            y: d.origRect.y,
            w: d.origRect.w + dxNorm,
            h: d.origRect.h + dyNorm,
          });

    if (d.kind === 'slot') onUpdateSlotRect(d.id, nextRect, true);
    else if (d.kind === 'text') onUpdateTextRect(d.id, nextRect, true);
    else onUpdateSwatchRect(nextRect, true);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>, onTapFallback: () => void) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    if (d && !d.moved) {
      onTapFallback();
    }
  };

  return (
    <div className="absolute inset-0 pointer-events-none">
      {/* Image Slots */}
      {slots.map((slot) => {
        const px = computeSlotPixelRect(slot, displayW, displayH, layoutSettings);
        const hasImg = hasAssetResolver(slot.assetId);
        const isSelected = selectedSlotId === slot.slotId;
        const isFloating = slot.role === 'floating';
        const isVideoHero = !hasImg && hasBgVideo && slot.slotId === 'slot_hero_bg';
        const polygonClip =
          slot.shape === 'polygon' && Array.isArray(slot.points) && slot.points.length >= 3
            ? `polygon(${slot.points
                .map(([ptx, pty]) => {
                  const rx = slot.rect.w > 0 ? ((ptx - slot.rect.x) / slot.rect.w) * 100 : 0;
                  const ry = slot.rect.h > 0 ? ((pty - slot.rect.y) / slot.rect.h) * 100 : 0;
                  return `${rx.toFixed(1)}% ${ry.toFixed(1)}%`;
                })
                .join(', ')})`
            : undefined;

        const toolbarInsideTop = px.y < 52;

        return (
          <div
            key={slot.slotId}
            style={{
              left: `${px.x}px`,
              top: `${px.y}px`,
              width: `${px.w}px`,
              height: `${px.h}px`,
              transform: slot.cardRotation ? `rotate(${slot.cardRotation}deg)` : undefined,
              borderRadius: slot.shape === 'circle' ? '9999px' : undefined,
              clipPath: polygonClip,
            }}
            className={`absolute pointer-events-auto transition-shadow cursor-pointer ${
              isFloating ? (isSelected ? 'z-[25] touch-none' : 'z-20 touch-none') : 'z-10'
            } ${
              isSelected
                ? 'ring-2 ring-[hsl(var(--primary))] shadow-lg'
                : 'hover:ring-2 hover:ring-[hsla(var(--primary),0.6)]'
            }`}
            onPointerDown={
              isFloating
                ? (e) => startDrag(e, { kind: 'slot', id: slot.slotId, mode: 'move', origRect: { ...slot.rect } })
                : undefined
            }
            onPointerMove={isFloating ? moveDrag : undefined}
            onPointerUp={
              isFloating
                ? (e) =>
                    endDrag(e, () => {
                      if (!hasImg) onOpenSlotSource(slot.slotId);
                      else onSelectSlot(slot.slotId);
                    })
                : undefined
            }
            onClick={
              isFloating
                ? (e) => e.stopPropagation()
                : (e) => {
                    e.stopPropagation();
                    if (!hasImg) onOpenSlotSource(slot.slotId);
                    else onSelectSlot(slot.slotId);
                  }
            }
          >
            {!hasImg &&
              (slot.slotId === 'slot_hero_bg' ? (
                <div
                  className={`absolute inset-0 transition-colors ${
                    isVideoHero ? 'bg-transparent hover:bg-black/15' : 'bg-[hsla(var(--primary),0.05)] hover:bg-[hsla(var(--primary),0.10)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenSlotSource(slot.slotId);
                    }}
                    className={`absolute top-2 start-2 sm:top-3 sm:start-3 z-30 px-2 py-1 sm:px-3 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-semibold shadow-md border backdrop-blur-md flex items-center gap-1 cursor-pointer transition-colors ${
                      isVideoHero
                        ? 'bg-black/75 text-white border-white/25 hover:bg-black/90'
                        : 'bg-[hsla(var(--card),0.92)] text-[hsl(var(--primary))] border-[hsla(var(--primary),0.45)] hover:bg-[hsl(var(--primary))] hover:text-white'
                    }`}
                  >
                    {isVideoHero ? (
                      <span>{videoActiveLabel}</span>
                    ) : (
                      <>
                        <span className="text-xs sm:text-sm font-bold leading-none">+</span>
                        <span>{addPhotoLabel}</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div
                  style={{ borderRadius: slot.shape === 'circle' ? '9999px' : undefined }}
                  className={`absolute inset-0 flex flex-col items-center justify-center gap-1 transition-colors p-2 bg-[hsla(var(--primary),0.09)] hover:bg-[hsla(var(--primary),0.18)] text-[hsl(var(--primary))] ${
                    isFloating ? 'pt-4' : ''
                  }`}
                >
                  <span className="text-lg sm:text-xl font-bold leading-none">+</span>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-center leading-tight">{addPhotoLabel}</span>
                </div>
              ))}

            {isFloating && (
              <span
                className={`absolute ${
                  hasImg ? 'bottom-1.5 start-1.5' : 'top-1 start-1'
                } px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-semibold pointer-events-none`}
              >
                {floatingBadgeLabel}
              </span>
            )}

            {/* Corner Resize Handle for Floating Cards */}
            {isFloating && isSelected && (
              <button
                type="button"
                aria-label="Resize card"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startDrag(e, { kind: 'slot', id: slot.slotId, mode: 'resize', origRect: { ...slot.rect } });
                }}
                onPointerMove={moveDrag}
                onPointerUp={(e) => endDrag(e, () => {})}
                onClick={(e) => e.stopPropagation()}
                className="absolute -bottom-2 -end-2 w-7 h-7 rounded-full bg-[hsl(var(--primary))] text-white border-2 border-white shadow flex items-center justify-center cursor-nwse-resize touch-none z-40"
              >
                <Move className="w-3 h-3" />
              </button>
            )}

            {/* Quick Action Floating Toolbar */}
            {(hasImg || isFloating) && isSelected && (
              <div
                className={`absolute ${
                  toolbarInsideTop ? 'top-2' : '-top-11'
                } start-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/85 backdrop-blur-md border border-white/20 rounded-full px-2 py-1 shadow-elevated z-40`}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {hasImg && (
                  <button
                    type="button"
                    title="Edit / Crop"
                    onClick={() => onOpenEditor(slot.slotId)}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="Replace / Pick Photo"
                  onClick={() => onOpenSlotSource(slot.slotId)}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                {hasImg && (
                  <>
                    <button
                      type="button"
                      title="Zoom In"
                      onClick={() => onQuickZoom(slot.slotId, 0.15)}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Zoom Out"
                      onClick={() => onQuickZoom(slot.slotId, -0.15)}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Rotate 90°"
                      onClick={() => onQuickRotate(slot.slotId)}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Clear Photo"
                      onClick={() => onRemoveImage(slot.slotId)}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-amber-300 hover:bg-amber-500/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                {isFloating && (
                  <button
                    type="button"
                    title="Delete Floating Card"
                    onClick={() => onDeleteFloatingSlot(slot.slotId)}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-rose-300 hover:bg-rose-500/30"
                  >
                    ✕
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Interactive Draggable/Resizable Text Boxes */}
      {textElements
        .filter((t) => t.visible)
        .map((txt) => {
          const px = computeRectPixels(txt.rect, displayW, displayH, layoutSettings);
          const isSelected = selectedTextId === txt.id;
          return (
            <div
              key={txt.id}
              style={{ left: `${px.x}px`, top: `${px.y}px`, width: `${px.w}px`, height: `${px.h}px` }}
              onPointerDown={(e) => startDrag(e, { kind: 'text', id: txt.id, mode: 'move', origRect: { ...txt.rect } })}
              onPointerMove={moveDrag}
              onPointerUp={(e) => endDrag(e, () => onSelectText(txt.id))}
              onClick={(e) => e.stopPropagation()}
              className={`absolute pointer-events-auto cursor-move touch-none rounded-md transition-shadow ${
                isSelected ? 'ring-2 ring-amber-400 z-30' : 'hover:ring-1 hover:ring-amber-300/60 z-20'
              }`}
            >
              {isSelected && (
                <button
                  type="button"
                  aria-label="Resize text box"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    startDrag(e, { kind: 'text', id: txt.id, mode: 'resize', origRect: { ...txt.rect } });
                  }}
                  onPointerMove={moveDrag}
                  onPointerUp={(e) => endDrag(e, () => {})}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute -bottom-2 -end-2 w-6 h-6 rounded-full bg-amber-500 text-white border-2 border-white shadow flex items-center justify-center cursor-nwse-resize touch-none"
                >
                  <Move className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        })}

      {/* Interactive Draggable/Resizable Swatch Bar */}
      {swatchBar.enabled && (
        <div
          style={(() => {
            const px = computeRectPixels(swatchBar.rect, displayW, displayH, layoutSettings);
            return { left: `${px.x}px`, top: `${px.y}px`, width: `${px.w}px`, height: `${px.h}px` };
          })()}
          onPointerDown={(e) => startDrag(e, { kind: 'swatch', mode: 'move', origRect: { ...swatchBar.rect } })}
          onPointerMove={moveDrag}
          onPointerUp={(e) => endDrag(e, () => onSelectSwatch())}
          onClick={(e) => e.stopPropagation()}
          className={`absolute pointer-events-auto cursor-move touch-none rounded-lg transition-shadow ${
            selectedSwatch ? 'ring-2 ring-emerald-400 z-30' : 'hover:ring-1 hover:ring-emerald-300/60 z-20'
          }`}
        >
          {selectedSwatch && (
            <button
              type="button"
              aria-label="Resize swatch bar"
              onPointerDown={(e) => {
                e.stopPropagation();
                startDrag(e, { kind: 'swatch', mode: 'resize', origRect: { ...swatchBar.rect } });
              }}
              onPointerMove={moveDrag}
              onPointerUp={(e) => endDrag(e, () => {})}
              onClick={(e) => e.stopPropagation()}
              className="absolute -bottom-2 -end-2 w-6 h-6 rounded-full bg-emerald-500 text-white border-2 border-white shadow flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <Move className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
