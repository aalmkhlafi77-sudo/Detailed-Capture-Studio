import React, { useEffect, useRef, useState } from 'react';
import { RotateCw, RefreshCw, X, Check } from 'lucide-react';
import { drawTransformedImage } from '../engine/imageTransform';
import { DEFAULT_TRANSFORM } from '../engine/templateSchema';
import type { ImageTransformState } from '../types/template';

interface ImageEditorModalProps {
  open: boolean;
  lang: 'ar' | 'en';
  slotAspect: number;
  image: HTMLImageElement | null;
  transform: ImageTransformState;
  onClose: () => void;
  onSave: (nextTransform: ImageTransformState) => void;
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  open,
  lang,
  slotAspect,
  image,
  transform,
  onClose,
  onSave,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [t, setT] = useState<ImageTransformState>({ ...DEFAULT_TRANSFORM(), ...transform });
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({ x: 0, y: 0, panX: 0, panY: 0 });
  const pinchStartDistRef = useRef(0);
  const pinchStartZoomRef = useRef(1);

  const isAr = lang === 'ar';

  useEffect(() => {
    if (open) {
      setT({ ...DEFAULT_TRANSFORM(), ...transform });
    }
  }, [open, transform]);

  useEffect(() => {
    if (!open || !canvasRef.current || !image) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let boxW = 320;
    let boxH = boxW / slotAspect;
    if (boxH > 320) {
      boxH = 320;
      boxW = boxH * slotAspect;
    }
    canvas.width = Math.round(boxW);
    canvas.height = Math.round(boxH);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawTransformedImage(ctx, image, 0, 0, canvas.width, canvas.height, t);
  }, [open, image, slotAspect, t]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);

    if (activePointers.current.size === 1) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX: t.panX, panY: t.panY };
    } else if (activePointers.current.size === 2) {
      const pts = Array.from(activePointers.current.values());
      pinchStartDistRef.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoomRef.current = t.zoom;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const canvas = e.currentTarget;

    if (activePointers.current.size === 2 && pinchStartDistRef.current > 0) {
      const pts = Array.from(activePointers.current.values());
      const curDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = curDist / pinchStartDistRef.current;
      const nextZoom = Math.max(0.5, Math.min(4, +(pinchStartZoomRef.current * ratio).toFixed(2)));
      setT((prev) => ({ ...prev, zoom: nextZoom }));
    } else if (activePointers.current.size === 1) {
      const dx = ((e.clientX - dragStartRef.current.x) / canvas.width) * 100;
      const dy = ((e.clientY - dragStartRef.current.y) / canvas.height) * 100;
      setT((prev) => ({
        ...prev,
        panX: Math.max(-100, Math.min(100, Math.round(dragStartRef.current.panX + dx))),
        panY: Math.max(-100, Math.min(100, Math.round(dragStartRef.current.panY + dy))),
      }));
    }
  };

  const releasePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size === 1) {
      const rem = Array.from(activePointers.current.values())[0];
      dragStartRef.current = { x: rem.x, y: rem.y, panX: t.panX, panY: t.panY };
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
            {isAr ? 'تحرير الصورة داخل الإطار' : 'Edit Image Inside Frame'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex justify-center bg-[#090712] p-4 rounded-2xl border border-[hsl(var(--border))] overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={releasePointer}
            onPointerCancel={releasePointer}
            className="touch-none cursor-grab active:cursor-grabbing rounded-lg border border-white/20"
          />
        </div>

        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setT((prev) => ({ ...prev, fitMode: 'cover' }))}
            className={`btn-secondary px-3 py-1.5 text-xs ${t.fitMode === 'cover' ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]' : ''}`}
          >
            {isAr ? 'ملء (Fill)' : 'Fill'}
          </button>
          <button
            type="button"
            onClick={() => setT((prev) => ({ ...prev, fitMode: 'contain' }))}
            className={`btn-secondary px-3 py-1.5 text-xs ${t.fitMode === 'contain' ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]' : ''}`}
          >
            {isAr ? 'احتواء (Contain)' : 'Contain'}
          </button>
          <button
            type="button"
            onClick={() => setT(DEFAULT_TRANSFORM())}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'إعادة ضبط' : 'Reset'}</span>
          </button>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
              <span>{isAr ? 'التكبير (Zoom)' : 'Zoom'}</span>
              <span className="font-mono tabular-nums">{Math.round(t.zoom * 100)}%</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="4"
              step="0.05"
              value={t.zoom}
              onChange={(e) => setT((prev) => ({ ...prev, zoom: parseFloat(e.target.value) }))}
              className="w-full accent-[hsl(var(--primary))]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
                <span>{isAr ? 'إزاحة أفقية X' : 'Pan X'}</span>
                <span className="font-mono tabular-nums">{Math.round(t.panX)}%</span>
              </div>
              <input
                type="range"
                min="-100"
                max="100"
                value={t.panX}
                onChange={(e) => setT((prev) => ({ ...prev, panX: parseFloat(e.target.value) }))}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[hsl(var(--muted-foreground))]">
                <span>{isAr ? 'إزاحة رأسية Y' : 'Pan Y'}</span>
                <span className="font-mono tabular-nums">{Math.round(t.panY)}%</span>
              </div>
              <input
                type="range"
                min="-100"
                max="100"
                value={t.panY}
                onChange={(e) => setT((prev) => ({ ...prev, panY: parseFloat(e.target.value) }))}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setT((prev) => ({ ...prev, rotation: (prev.rotation + 90) % 360 }))}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>90°</span>
            </button>
            <button
              type="button"
              onClick={() => setT((prev) => ({ ...prev, flipX: !prev.flipX }))}
              className={`btn-secondary px-3 py-1.5 text-xs ${t.flipX ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]' : ''}`}
            >
              {isAr ? 'قلب أفقي' : 'Flip H'}
            </button>
            <button
              type="button"
              onClick={() => setT((prev) => ({ ...prev, flipY: !prev.flipY }))}
              className={`btn-secondary px-3 py-1.5 text-xs ${t.flipY ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]' : ''}`}
            >
              {isAr ? 'قلب رأسي' : 'Flip V'}
            </button>
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[hsl(var(--border))]">
          <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-sm">
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button type="button" onClick={() => onSave(t)} className="btn-primary px-5 py-2 text-sm">
            <Check className="w-4 h-4" />
            <span>{isAr ? 'تطبيق وحفظ' : 'Apply'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
