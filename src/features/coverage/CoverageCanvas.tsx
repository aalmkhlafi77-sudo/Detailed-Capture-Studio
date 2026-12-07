import React, { useState } from 'react';
import { FrameRecord, CoverageReport, CoverageGap, Language } from '../../types/project';
import { useBlobUrl } from '../../hooks/useBlobUrl';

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

export function CoverageCanvas({
  lang,
  overviewFrame,
  frames,
  coverage,
  selectedFrameId,
  onSelectFrame,
  onOpenManual,
  onCaptureGap,
}: CoverageCanvasProps) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const ovUrl = useBlobUrl(overviewFrame?.blobKey);

  const closeups = frames.filter((f) => f.role === 'closeup');

  return (
    <div className="relative flex-1 flex flex-col h-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-900 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-200">
            {lang === 'ar' ? 'خريطة التغطية والمساحة' : 'Coverage & Detail Map'}
          </h2>
          <span className="text-xs text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full">
            {closeups.length} {lang === 'ar' ? 'لقطة مقربة' : 'Close-ups'}
          </span>
          {coverage && (
            <span className="text-xs text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-2 py-0.5 rounded-full font-mono">
              {Math.round(coverage.coveredFrac * 100)}% {lang === 'ar' ? 'مغطى' : 'Covered'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHeatmap(!showHeatmap)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors border ${
              showHeatmap
                ? 'bg-sky-600 border-sky-500 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {lang === 'ar' ? 'خريطة الحرارة' : 'Detail Heatmap'}
          </button>

          <div className="flex items-center gap-1 bg-slate-800 rounded-lg p-0.5 border border-slate-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.2, z - 0.25))}
              className="px-2 py-1 text-xs text-slate-300 hover:text-white"
            >
              -
            </button>
            <span className="text-xs font-mono text-slate-300 px-1">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(5, z + 0.25))}
              className="px-2 py-1 text-xs text-slate-300 hover:text-white"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div
        className="relative flex-1 overflow-auto flex items-center justify-center p-6 bg-slate-950"
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY > 0 ? -0.15 : 0.15;
          setZoom((z) => Math.max(0.2, Math.min(5, z + delta)));
        }}
      >
        <div
          className="relative transition-transform duration-75 origin-center shadow-2xl rounded-lg overflow-hidden border border-slate-800 bg-slate-900"
          style={{
            transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
            maxWidth: '90vw',
            maxHeight: '80vh',
          }}
        >
          {overviewFrame && ovUrl ? (
            <img
              src={ovUrl}
              alt={overviewFrame.name}
              className="block max-w-full max-h-[75vh] object-contain select-none"
            />
          ) : (
            <div className="flex flex-col items-center justify-center w-[600px] h-[400px] text-slate-400 p-8 text-center">
              <p className="text-sm font-medium">
                {lang === 'ar' ? 'لا توجد صورة عامة رئيسية' : 'No Overview Frame Loaded'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {lang === 'ar' ? 'قم بإنشاء مشروع أو تحميل صورة رئيسية' : 'Create a project or load an overview image.'}
              </p>
            </div>
          )}

          {/* Render Close-up Footprints or Pins */}
          {overviewFrame &&
            closeups.map((frame) => {
              const isSelected = frame.id === selectedFrameId;
              const hint = frame.hint || { x: 20 + Math.random() * 60, y: 20 + Math.random() * 60, w: 15, h: 15 };
              return (
                <div
                  key={frame.id}
                  onClick={() => onSelectFrame(frame.id)}
                  onDoubleClick={() => onOpenManual(frame.id)}
                  className={`absolute border-2 cursor-pointer transition-all rounded ${
                    isSelected
                      ? 'border-red-500 bg-red-500/20 ring-2 ring-red-400'
                      : frame.reg?.status === 'verified'
                      ? 'border-emerald-500 bg-emerald-500/10 hover:border-emerald-400'
                      : 'border-amber-500 bg-amber-500/10 hover:border-amber-400'
                  }`}
                  style={{
                    left: `${hint.x}%`,
                    top: `${hint.y}%`,
                    width: `${Math.max(8, hint.w)}%`,
                    height: `${Math.max(8, hint.h)}%`,
                  }}
                  title={`${frame.name} (${frame.reg?.status || 'pending'})`}
                >
                  <div className="absolute top-0 left-0 bg-black/70 text-white text-[10px] px-1 font-mono truncate max-w-full">
                    {frame.name}
                  </div>
                </div>
              );
            })}

          {/* Render Coverage Gaps if heatmap is enabled */}
          {showHeatmap &&
            coverage?.gaps?.map((gap, idx) => (
              <button
                key={`gap-${idx}`}
                type="button"
                onClick={() => onCaptureGap(gap)}
                className="absolute border-2 border-dashed border-red-400/80 bg-red-500/20 hover:bg-red-500/40 transition-colors rounded flex items-center justify-center group cursor-pointer"
                style={{
                  left: `${gap.x * 100}%`,
                  top: `${gap.y * 100}%`,
                  width: `${Math.max(6, gap.w * 100)}%`,
                  height: `${Math.max(6, gap.h * 100)}%`,
                }}
                title={lang === 'ar' ? 'منطقة تحتاج تغطية مقربة - انقر للتصوير' : 'Coverage gap - Click to capture'}
              >
                <span className="opacity-0 group-hover:opacity-100 bg-black/80 text-red-300 text-[10px] px-1.5 py-0.5 rounded font-mono whitespace-nowrap shadow">
                  {lang === 'ar' ? 'فجوة تغطية' : 'Capture Gap'}
                </span>
              </button>
            ))}
        </div>
      </div>

      {/* Footer Legend & Info */}
      <div className="flex items-center justify-between px-4 py-2 bg-slate-900 border-t border-slate-800 text-xs text-slate-400 shrink-0">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            {lang === 'ar' ? 'موثق' : 'Verified'}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            {lang === 'ar' ? 'قيد المعالجة / تحذير' : 'Pending / Warning'}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            {lang === 'ar' ? 'فجوة تغطية مطلوبة' : 'Coverage Gap'}
          </span>
        </div>
        <div>
          {lang === 'ar'
            ? 'انقر نقراً مزدوجاً على أي لقطة لفتح المطابقة اليدوية'
            : 'Double-click any close-up frame to open manual alignment'}
        </div>
      </div>
    </div>
  );
}
