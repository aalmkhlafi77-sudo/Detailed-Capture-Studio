import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Layers } from 'lucide-react';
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
      const scale = Math.min((width - padding * 2) / imageWidth, (height - padding * 2) / imageHeight);
      if (scale <= 0) return;
      const x = (width - imageWidth * scale) / 2;
      const y = (height - imageHeight * scale) / 2;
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
  }, [coverage, frames, image, selectedFrameId]);

  const hitFrame = (event: MouseEvent<HTMLCanvasElement>) => {
    const { x, y, scale } = layout.current;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ctx = event.currentTarget.getContext('2d');
    if (!ctx || !scale) return;
    const px = (event.clientX - bounds.left - x) / scale;
    const py = (event.clientY - bounds.top - y) / scale;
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
    return frame;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-[#0f1623]">
        <h2 className="inline-flex items-center gap-1.5 font-semibold">
          <Layers aria-hidden="true" className="h-3.5 w-3.5 text-sky-500" /> {dict.coverageSummary}
        </h2>
        {coverage ? (
          <>
            <span>{dict.coveredPct} {fmtPct(coverage.coveredFrac, 1)}</span>
            <span>{dict.meanGain} {fmtNum(coverage.meanGain, 2)}×</span>
          </>
        ) : <span className="text-slate-500 dark:text-slate-400">{dict.registerAction}</span>}
      </div>
      <div ref={stageRef} className="relative min-h-0 flex-1 bg-slate-100 dark:bg-[#090d16]">
        <canvas
          ref={canvasRef}
          data-testid="coverage-canvas"
          aria-label={dict.modeCoverage}
          className="absolute inset-0 h-full w-full"
          onClick={(event) => { const frame = hitFrame(event); if (frame) onSelectFrame(frame.id); }}
          onDoubleClick={(event) => { const frame = hitFrame(event); if (frame) onOpenManual(frame.id); }}
        />
      </div>
      {coverage && (
        <div className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto border-t border-slate-200 px-4 py-2 text-xs dark:border-slate-800">
          {coverage.gaps.length ? <span>{dict.uncoveredGaps}</span> : <span>{dict.allCoveredNote}</span>}
          {coverage.gaps.map((gap, index) => (
            <button key={`${gap.x}-${gap.y}`} type="button" onClick={() => onCaptureGap(gap)}
              className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
              {dict.captureGapHere} {fmtNum(index + 1)} · {fmtPct(gap.areaFrac, 1)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
