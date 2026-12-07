import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Layers, RotateCcw } from 'lucide-react';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { fmtNum, fmtPct, getDict } from '../../i18n/translations';
import type { CoverageGap, CoverageReport, FrameRecord, Language } from '../../types/project';

interface CoverageCanvasProps {
  lang: Language;
  overviewFrame?: FrameRecord;
  frames: FrameRecord[];
  coverage?: CoverageReport;
  selectedFrameId: string | null;
  onSelectFrame: (id: string) => void;
  onOpenManual: (id: string) => void;
  onCaptureGap: (gap: CoverageGap) => void;
}

function footprintPath(frame: FrameRecord): Path2D | undefined {
  const points = frame.reg?.footprint;
  if (frame.removed || !points || points.length < 3) return;
  const path = new Path2D();
  path.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) path.lineTo(point.x, point.y);
  path.closePath();
  return path;
}

export function CoverageCanvas({
  lang, overviewFrame, frames, coverage, selectedFrameId, onSelectFrame, onOpenManual, onCaptureGap,
}: CoverageCanvasProps) {
  const dict = getDict(lang);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const layout = useRef({ x: 0, y: 0, scale: 0 });
  const overviewUrl = useBlobUrl(overviewFrame?.blobKey);
  const [image, setImage] = useState<HTMLImageElement>();
  const [cam, setCam] = useState({ zoom: 1, cx: 0.5, cy: 0.5 });

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    moved: boolean;
    pinching: boolean;
    startPt: { x: number; y: number };
    lastPinchDist: number;
    startCam: { zoom: number; cx: number; cy: number };
  } | null>(null);
  const lastTapRef = useRef<{ time: number; frameId: string | null }>({ time: 0, frameId: null });

  useEffect(() => {
    setCam({ zoom: 1, cx: 0.5, cy: 0.5 });
  }, [overviewFrame?.id]);

  useEffect(() => {
    setImage(undefined);
    if (!overviewUrl) return;
    const next = new Image();
    next.onload = () => setImage(next);
    next.src = overviewUrl;
    return () => { next.onload = null; };
  }, [overviewUrl]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!stage || !canvas || !ctx) return;
    const draw = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      layout.current = { x: 0, y: 0, scale: 0 };
      if (!image || width <= 24 || height <= 24) return;
      const { naturalWidth: imageWidth, naturalHeight: imageHeight } = image;
      const padding = width < 500 ? 12 : 24;
      const baseScale = Math.min((width - padding * 2) / imageWidth, (height - padding * 2) / imageHeight);
      const scale = baseScale * cam.zoom;
      if (scale <= 0) return;
      const x = width * 0.5 - cam.cx * imageWidth * scale;
      const y = height * 0.5 - cam.cy * imageHeight * scale;
      layout.current = { x, y, scale };
      ctx.setTransform(scale * ratio, 0, 0, scale * ratio, x * ratio, y * ratio);
      ctx.drawImage(image, 0, 0);
      ctx.beginPath();
      ctx.rect(0, 0, imageWidth, imageHeight);
      ctx.clip();
      if (coverage && coverage.gridW > 0 && coverage.cellPx > 0) {
        ctx.fillStyle = 'rgba(16,185,129,.18)';
        for (let i = 0; i < coverage.gainGrid.length; i++) {
          if (coverage.gainGrid[i] < 1.5) continue;
          const col = i % coverage.gridW;
          const row = Math.floor(i / coverage.gridW);
          ctx.fillRect(col * coverage.cellPx, row * coverage.cellPx, coverage.cellPx, coverage.cellPx);
        }
      }
      for (const frame of frames) {
        const outline = footprintPath(frame);
        if (!outline) continue;
        const accepted = frame.reg?.status === 'verified' || frame.reg?.status === 'manual';
        const selected = frame.id === selectedFrameId;
        ctx.strokeStyle = selected ? '#38bdf8' : accepted ? '#10b981' : '#f59e0b';
        ctx.lineWidth = (selected ? 3 : 1.5) / scale;
        ctx.stroke(outline);
      }
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([5 / scale, 4 / scale]);
      for (const gap of coverage?.gaps ?? []) ctx.strokeRect(gap.x, gap.y, gap.w, gap.h);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [coverage, frames, image, selectedFrameId, cam]);

  const hitAtClient = (clientX: number, clientY: number): { frame?: FrameRecord; gap?: CoverageGap } => {
    const canvas = canvasRef.current;
    if (!canvas) return {};
    const { x, y, scale } = layout.current;
    const bounds = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx || !scale) return {};
    const px = (clientX - bounds.left - x) / scale;
    const py = (clientY - bounds.top - y) / scale;

    ctx.save();
    ctx.resetTransform();
    let frame: FrameRecord | undefined;
    for (let i = frames.length - 1; i >= 0; i--) {
      const path = footprintPath(frames[i]);
      if (path && ctx.isPointInPath(path, px, py)) {
        frame = frames[i];
        break;
      }
    }
    ctx.restore();
    if (frame) return { frame };

    const gapTol = 12 / scale;
    const gap = coverage?.gaps.find(
      (g) => px >= g.x - gapTol && px <= g.x + g.w + gapTol && py >= g.y - gapTol && py <= g.y + g.h + gapTol
    );
    return { gap };
  };

  const handlePointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(ev.pointerId);
    pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      gestureRef.current = {
        moved: true,
        pinching: true,
        startPt: { x: ev.clientX, y: ev.clientY },
        lastPinchDist: dist,
        startCam: cam,
      };
      return;
    }

    gestureRef.current = {
      moved: false,
      pinching: false,
      startPt: { x: ev.clientX, y: ev.clientY },
      lastPinchDist: 0,
      startCam: cam,
    };
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(ev.pointerId)) return;
    pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const g = gestureRef.current;
    if (!g || !image) return;

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (g.lastPinchDist > 0 && dist > 0) {
        setCam((c) => ({ ...c, zoom: Math.max(0.8, Math.min(8, c.zoom * (dist / g.lastPinchDist))) }));
      }
      g.lastPinchDist = dist;
      g.pinching = true;
      g.moved = true;
      return;
    }

    const dx = ev.clientX - g.startPt.x;
    const dy = ev.clientY - g.startPt.y;
    if (Math.hypot(dx, dy) > 6) {
      g.moved = true;
      const scale = layout.current.scale || 1;
      setCam({
        ...g.startCam,
        cx: Math.max(0.05, Math.min(0.95, g.startCam.cx - dx / (image.naturalWidth * scale))),
        cy: Math.max(0.05, Math.min(0.95, g.startCam.cy - dy / (image.naturalHeight * scale))),
      });
    }
  };

  const handlePointerEnd = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture?.(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
    const had = pointersRef.current.has(ev.pointerId);
    pointersRef.current.delete(ev.pointerId);
    const g = gestureRef.current;

    if (pointersRef.current.size === 0) {
      if (had && ev.type === 'pointerup' && g && !g.moved && !g.pinching) {
        const hit = hitAtClient(ev.clientX, ev.clientY);
        if (hit.frame) {
          const now = Date.now();
          if (lastTapRef.current.frameId === hit.frame.id && now - lastTapRef.current.time < 340) {
            lastTapRef.current = { time: 0, frameId: null };
            onOpenManual(hit.frame.id);
          } else {
            lastTapRef.current = { time: now, frameId: hit.frame.id };
            onSelectFrame(hit.frame.id);
          }
        } else if (hit.gap) {
          onCaptureGap(hit.gap);
        }
      }
      gestureRef.current = null;
    } else if (pointersRef.current.size < 2 && g) {
      g.lastPinchDist = 0;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-[#0f1623]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="inline-flex items-center gap-1.5 font-semibold">
            <Layers aria-hidden="true" className="h-3.5 w-3.5 text-sky-500" /> {dict.coverageSummary}
          </h2>
          {coverage ? (
            <>
              <span>
                {dict.coveredPct} <bdi dir="ltr">{fmtPct(coverage.coveredFrac, 1)}</bdi>
              </span>
              <span>
                {dict.meanGain} <bdi dir="ltr">{fmtNum(coverage.meanGain, 2)}×</bdi>
              </span>
            </>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">{dict.registerAction}</span>
          )}
        </div>
        {cam.zoom !== 1 && (
          <button
            type="button"
            onClick={() => setCam({ zoom: 1, cx: 0.5, cy: 0.5 })}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 text-[11px]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{dict.resetView}</span>
          </button>
        )}
      </div>
      <div ref={stageRef} className="relative min-h-0 flex-1 bg-slate-100 dark:bg-[#090d16]">
        <canvas
          ref={canvasRef}
          data-testid="coverage-canvas"
          aria-label={dict.modeCoverage}
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={(e) => {
            e.preventDefault();
            setCam((c) => ({ ...c, zoom: Math.max(0.8, Math.min(8, c.zoom * (e.deltaY < 0 ? 1.15 : 0.87))) }));
          }}
          className="absolute inset-0 h-full w-full"
        />
      </div>
      {coverage && (
        <div className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto border-t border-slate-200 px-4 py-2 text-xs dark:border-slate-800">
          {coverage.gaps.length ? <span>{dict.uncoveredGaps}</span> : <span>{dict.allCoveredNote}</span>}
          {coverage.gaps.map((gap, index) => (
            <button
              key={`${gap.x}-${gap.y}`}
              type="button"
              onClick={() => onCaptureGap(gap)}
              className="rounded border border-slate-300 px-2.5 py-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {dict.captureGapHere} <bdi dir="ltr">{fmtNum(index + 1)} · {fmtPct(gap.areaFrac, 1)}</bdi>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
