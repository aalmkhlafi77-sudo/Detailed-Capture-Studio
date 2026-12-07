import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Layers, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { fmtNum, fmtPct, getDict } from '../../i18n/translations';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import type { CoverageGap, CoverageReport, FrameRecord, Language } from '../../types/project';

interface CoverageCanvasProps {
  lang: Language;
  overviewFrame?: FrameRecord;
  frames: FrameRecord[];
  coverage?: CoverageReport;
  selectedFrameId: string | null;
  onSelectFrame: (id: string | null) => void;
  onOpenManual: (id: string) => void;
  onCaptureGap: (gap: CoverageGap) => void;
}

export const CoverageCanvas: React.FC<CoverageCanvasProps> = ({
  lang,
  overviewFrame,
  frames,
  coverage,
  selectedFrameId,
  onSelectFrame,
  onOpenManual,
  onCaptureGap,
}) => {
  const dict = getDict(lang);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const ovUrl = useBlobUrl(overviewFrame?.blobKey);
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const ovW = Math.max(1, overviewFrame?.meta.width ?? 100);
  const ovH = Math.max(1, overviewFrame?.meta.height ?? 100);

  const closeups = useMemo(
    () => frames.filter((f) => f.role === 'closeup' && !f.removed),
    [frames]
  );

  // Render real coverage.gainGrid onto a crisp heatmap canvas overlay
  useEffect(() => {
    const canvas = heatmapCanvasRef.current;
    if (!canvas || !coverage || !showHeatmap || coverage.gridW <= 0 || coverage.gridH <= 0) return;

    canvas.width = coverage.gridW;
    canvas.height = coverage.gridH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(coverage.gridW, coverage.gridH);
    const data = imgData.data;
    const grid = coverage.gainGrid;

    for (let i = 0; i < grid.length; i++) {
      const g = grid[i];
      const p = i * 4;
      if (g >= 3.0) {
        // High detail gain (>= 3.0x): emerald green
        data[p] = 16;
        data[p + 1] = 185;
        data[p + 2] = 129;
        data[p + 3] = 105;
      } else if (g >= 1.5) {
        // Verified covered (>= 1.5x): sky teal
        data[p] = 14;
        data[p + 1] = 165;
        data[p + 2] = 233;
        data[p + 3] = 95;
      } else {
        // Uncovered gap (< 1.5x): subtle amber-red tint
        data[p] = 220;
        data[p + 1] = 38;
        data[p + 2] = 38;
        data[p + 3] = 72;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, [coverage, showHeatmap]);

  return (
    <div className="relative flex-1 flex flex-col min-h-0 bg-slate-100 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 overflow-hidden select-none">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-white dark:bg-[#0f1623] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
            {dict.modeCoverage}
          </h2>
          <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>{fmtNum(closeups.length)} {lang === 'ar' ? 'لقطة' : 'close-ups'}</span>
            {coverage && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {fmtPct(coverage.coveredFrac, 1)} {dict.coveredWord}
                </span>
                <span aria-hidden="true"> · </span>
                <span>{dict.meanGain}: {fmtNum(coverage.meanGain, 2)}x</span>
                <span aria-hidden="true"> · </span>
                <span>{dict.uncoveredGaps}: {fmtNum(coverage.gaps.length)}</span>
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {coverage && (
            <button
              type="button"
              onClick={() => setShowHeatmap((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                showHeatmap
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'تظليل التغطية' : 'Heatmap'}
            </button>
          )}

          <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg p-0.5 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono tabular-nums px-1.5">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                aria-label={dict.resetView}
                onClick={() => setZoom(1)}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Viewport */}
      <div
        className="relative flex-1 overflow-auto flex items-center justify-center p-4 sm:p-6"
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.15 : 0.15;
            setZoom((z) => Math.max(0.5, Math.min(4, Number((z + delta).toFixed(2)))));
          }
        }}
      >
        {overviewFrame && ovUrl ? (
          <div
            className="relative shadow-xl rounded-lg overflow-hidden border border-slate-300 dark:border-slate-800 bg-black shrink-0"
            style={{
              width: `min(92%, ${Math.round(920 * zoom)}px)`,
              aspectRatio: `${ovW} / ${ovH}`,
            }}
          >
            <img
              src={ovUrl}
              alt={overviewFrame.name}
              className="w-full h-full object-contain block select-none pointer-events-none"
            />

            {/* Coverage Heatmap Canvas */}
            {coverage && showHeatmap && (
              <canvas
                ref={heatmapCanvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
                style={{ imageRendering: 'auto' }}
              />
            )}

            {/* Registered Close-up Footprint Polygons in Exact Overview Pixel Coordinates */}
            <svg
              viewBox={`0 0 ${ovW} ${ovH}`}
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              {closeups.map((frame) => {
                const isSelected = frame.id === selectedFrameId;
                const fp = frame.reg?.footprint;
                const stroke = isSelected
                  ? '#ef4444'
                  : frame.reg?.status === 'verified' || frame.reg?.status === 'manual'
                    ? '#10b981'
                    : frame.reg?.status === 'uncertain'
                      ? '#f59e0b'
                      : '#94a3b8';
                const fill = isSelected
                  ? 'rgba(239, 68, 68, 0.18)'
                  : frame.reg?.status === 'verified' || frame.reg?.status === 'manual'
                    ? 'rgba(16, 185, 129, 0.10)'
                    : 'rgba(245, 158, 11, 0.08)';

                if (fp && fp.length === 4) {
                  const pts = fp.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <g key={frame.id}>
                      <polygon
                        points={pts}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={Math.max(2, ovW * (isSelected ? 0.004 : 0.0025))}
                        className="pointer-events-auto cursor-pointer"
                        onClick={() => onSelectFrame(frame.id)}
                        onDoubleClick={() => onOpenManual(frame.id)}
                      />
                    </g>
                  );
                }

                if (frame.hint) {
                  return (
                    <rect
                      key={frame.id}
                      x={frame.hint.x}
                      y={frame.hint.y}
                      width={frame.hint.w}
                      height={frame.hint.h}
                      fill={fill}
                      stroke={stroke}
                      strokeDasharray={`${ovW * 0.006} ${ovW * 0.004}`}
                      strokeWidth={Math.max(2, ovW * 0.0025)}
                      className="pointer-events-auto cursor-pointer"
                      onClick={() => onSelectFrame(frame.id)}
                      onDoubleClick={() => onOpenManual(frame.id)}
                    />
                  );
                }

                return null;
              })}
            </svg>

            {/* Uncovered Gaps in Exact Overview Pixel Coordinates */}
            {coverage?.gaps.map((gap, idx) => {
              const leftPct = Math.max(0, Math.min(95, (gap.x / ovW) * 100));
              const topPct = Math.max(0, Math.min(95, (gap.y / ovH) * 100));
              const widthPct = Math.max(5, Math.min(100 - leftPct, (gap.w / ovW) * 100));
              const heightPct = Math.max(5, Math.min(100 - topPct, (gap.h / ovH) * 100));
              return (
                <button
                  key={`gap-${idx}`}
                  type="button"
                  onClick={() => onCaptureGap(gap)}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  title={`${dict.captureGapHere} (${fmtPct(gap.areaFrac, 1)})`}
                  className="absolute border-2 border-dashed border-red-400/90 bg-red-600/15 hover:bg-red-600/30 transition-colors rounded flex items-center justify-center group cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1 rounded bg-black/80 text-white text-[10px] font-medium px-1.5 py-0.5 opacity-90 group-hover:opacity-100 shadow">
                    <Camera className="w-3 h-3 text-red-400" />
                    <span className="hidden sm:inline">{dict.captureGapHere}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 text-slate-500 p-8 text-center">
            <Layers className="w-8 h-8 opacity-50" />
            <p className="text-sm font-medium">
              {lang === 'ar' ? 'لا توجد صورة شاملة محملة' : 'No Overview Frame Loaded'}
            </p>
          </div>
        )}
      </div>

      {/* Footer Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-[#0f1623] border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
            <span>{dict.status_verified}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
            <span>{dict.status_uncertain}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs border border-dashed border-red-500 bg-red-500/20 inline-block" />
            <span>{dict.uncoveredGaps}</span>
          </span>
        </div>
        <span>
          {lang === 'ar'
            ? 'انقر نقراً مزدوجاً على أي إطار للمحاذاة اليدوية أو انقر على فجوة للتصوير'
            : 'Double-click any frame footprint for manual alignment, or click a gap to capture'}
        </span>
      </div>
    </div>
  );
};
