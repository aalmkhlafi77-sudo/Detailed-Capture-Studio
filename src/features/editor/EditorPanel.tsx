import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlipHorizontal, FlipVertical, Redo2, RotateCcw, RotateCw, Ruler, Trash2, Undo2 } from 'lucide-react';
import { makeEditTransform, mapCanvasToExportPoint, mapExportToCanvasPoint } from '../../engine/edits';
import { computeMeasurement } from '../../engine/measure';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { fmtNum, getDict } from '../../i18n/translations';
import type {
  CalibrationRef,
  Language,
  MeasurementItem,
  ProjectEdits,
  ProjectRecord,
} from '../../types/project';

interface Props {
  lang: Language;
  project: ProjectRecord;
  canUndo: boolean;
  canRedo: boolean;
  onUpdateEdits: (next: ProjectEdits, recordHistory?: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onResetEdits: () => void;
  onUpdateCalibration: (cal?: CalibrationRef) => void;
  onUpdateMeasurements: (list: MeasurementItem[]) => void;
}

export const EditorPanel: React.FC<Props> = ({
  lang,
  project,
  canUndo,
  canRedo,
  onUpdateEdits,
  onUndo,
  onRedo,
  onResetEdits,
  onUpdateCalibration,
  onUpdateMeasurements,
}) => {
  const dict = getDict(lang);
  const ovFrame = project.frames.find((f) => f.role === 'overview');
  const lowestTileKey = project.result
    ? `projects/${project.id}/runs/${project.result.runId}/tiles/0/0_0`
    : undefined;
  const fallbackOvKey = ovFrame?.blobKey;
  const stageUrl = useBlobUrl(lowestTileKey ?? fallbackOvKey);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [tool, setTool] = useState<'none' | 'calibrate' | 'measure'>('none');
  const [draftStart, setDraftStart] = useState<{ x: number; y: number } | null>(null);
  const [calLengthInput, setCalLengthInput] = useState<string>(String(project.calibration?.length ?? 10));
  const [calUnit, setCalUnit] = useState<'mm' | 'cm' | 'm'>(project.calibration?.unit ?? 'cm');
  const [measureLabel, setMeasureLabel] = useState('');

  useEffect(() => {
    if (!stageUrl) { setImgEl(null); return; }
    const img = new Image();
    img.onload = () => setImgEl(img);
    img.src = stageUrl;
  }, [stageUrl]);

  const baseW = project.result?.width ?? ovFrame?.meta.width ?? 100;
  const baseH = project.result?.height ?? ovFrame?.meta.height ?? 100;
  const scaleX = project.result?.scaleX ?? 1;
  const scaleY = project.result?.scaleY ?? 1;

  const editTransform = useMemo(
    () => makeEditTransform(project.edits, baseW, baseH),
    [project.edits, baseW, baseH]
  );

  // Draw live non-destructive preview + calibrated measurements
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl) return;
    const parent = canvas.parentElement;
    const cw = Math.max(300, parent?.clientWidth ?? 640);
    const ch = Math.max(240, parent?.clientHeight ?? 440);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);

    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const fit = Math.min((cw - 24) / editTransform.w, (ch - 24) / editTransform.h);
    const drawW = editTransform.w * fit;
    const drawH = editTransform.h * fit;
    const ox = (cw - drawW) * 0.5;
    const oy = (ch - drawH) * 0.5;

    // CSS-accelerated tonal preview matching edits
    const c = project.edits.color;
    const bright = Math.pow(2, c.exposure / 2.2);
    const con = 1 + c.contrast;
    const sat = 1 + c.saturation;
    ctx.save();
    ctx.filter = `brightness(${bright.toFixed(3)}) contrast(${con.toFixed(3)}) saturate(${sat.toFixed(3)})`;

    ctx.beginPath();
    ctx.rect(ox, oy, drawW, drawH);
    ctx.clip();

    // Draw base image transformed via affine/edit matrix
    const cr = project.edits.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    ctx.translate(ox + drawW * 0.5, oy + drawH * 0.5);
    const rotRad = ((project.edits.rot90 * 90 + project.edits.angle) * Math.PI) / 180;
    ctx.rotate(rotRad);
    ctx.scale(project.edits.flipH ? -1 : 1, project.edits.flipV ? -1 : 1);
    const baseFitW = (baseW / cr.w) * fit;
    const baseFitH = (baseH / cr.h) * fit;
    ctx.drawImage(
      imgEl,
      -baseFitW * (cr.x + cr.w * 0.5),
      -baseFitH * (cr.y + cr.h * 0.5),
      baseFitW,
      baseFitH
    );
    ctx.restore();

    // Draw calibration & measurement lines mapped through EditTransform
    const toScreen = (cx: number, cy: number) => {
      const ep = mapCanvasToExportPoint({ x: cx, y: cy }, scaleX, scaleY, editTransform);
      return { x: ox + ep.x * fit, y: oy + ep.y * fit };
    };

    if (project.calibration) {
      const cal = project.calibration;
      const p1 = toScreen(cal.x1, cal.y1);
      const p2 = toScreen(cal.x2, cal.y2);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.fillStyle = '#0284c7';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(`REF: ${cal.length} ${cal.unit}`, (p1.x + p2.x) * 0.5 + 6, (p1.y + p2.y) * 0.5 - 6);
      ctx.restore();
    }

    for (const m of project.measurements) {
      const p1 = toScreen(m.x1, m.y1);
      const p2 = toScreen(m.x2, m.y2);
      const res = computeMeasurement(m.x1, m.y1, m.x2, m.y2, project.calibration, project.frames);
      const text =
        res.calibrated && res.value !== undefined
          ? `${m.label}: ${res.value.toFixed(1)} ± ${res.sigma?.toFixed(1) ?? '0.0'} ${res.unit}`
          : `${m.label}: ${Math.round(res.canvasPx)} px`;
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      for (const pt of [p1, p2]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(text).width + 10;
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      ctx.fillStyle = 'rgba(9,13,22,0.85)';
      ctx.fillRect(mx - tw * 0.5, my - 22, tw, 18);
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(text, mx - tw * 0.5 + 5, my - 9);
      ctx.restore();
    }

    if (draftStart) {
      const p1 = toScreen(draftStart.x, draftStart.y);
      ctx.save();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(p1.x, p1.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }, [imgEl, editTransform, project.edits, project.calibration, project.measurements, project.frames, baseW, baseH, scaleX, scaleY, draftStart]);

  const handleStageClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (tool === 'none') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;
    const fit = Math.min((cw - 24) / editTransform.w, (ch - 24) / editTransform.h);
    const ox = (cw - editTransform.w * fit) * 0.5;
    const oy = (ch - editTransform.h * fit) * 0.5;
    const ex = (ev.clientX - rect.left - ox) / fit;
    const ey = (ev.clientY - rect.top - oy) / fit;
    const canvasPt = mapExportToCanvasPoint({ x: ex, y: ey }, scaleX, scaleY, editTransform);

    if (!draftStart) {
      setDraftStart(canvasPt);
      return;
    }

    if (tool === 'calibrate') {
      const len = Math.max(0.01, Number(calLengthInput) || 10);
      onUpdateCalibration({
        x1: draftStart.x,
        y1: draftStart.y,
        x2: canvasPt.x,
        y2: canvasPt.y,
        length: len,
        unit: calUnit,
      });
      setDraftStart(null);
      setTool('none');
    } else if (tool === 'measure') {
      const label = measureLabel.trim() || `M-${project.measurements.length + 1}`;
      onUpdateMeasurements([
        ...project.measurements,
        {
          id: `msr_${Date.now().toString(36)}`,
          label,
          x1: draftStart.x,
          y1: draftStart.y,
          x2: canvasPt.x,
          y2: canvasPt.y,
          createdAt: new Date().toISOString(),
        },
      ]);
      setMeasureLabel('');
      setDraftStart(null);
    }
  };

  const patchColor = (k: keyof ProjectEdits['color'], val: number) => {
    onUpdateEdits({ ...project.edits, color: { ...project.edits.color, [k]: val } }, true);
  };

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
      {/* Left/Main Interactive Preview */}
      <div className="lg:col-span-8 flex flex-col min-h-[280px] bg-slate-100 dark:bg-[#070b12]">
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, rot90: (project.edits.rot90 + 1) % 4 }, true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{dict.rotate90}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, flipH: !project.edits.flipH }, true)}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs ${
                project.edits.flipH ? 'border-sky-500 bg-sky-500/10 text-sky-500' : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <FlipHorizontal className="w-3.5 h-3.5" />
              <span>{dict.flipH}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, flipV: !project.edits.flipV }, true)}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs ${
                project.edits.flipV ? 'border-sky-500 bg-sky-500/10 text-sky-500' : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <FlipVertical className="w-3.5 h-3.5" />
              <span>{dict.flipV}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{dict.undo}</span>
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs disabled:opacity-40"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>{dict.redo}</span>
            </button>
            <button
              type="button"
              onClick={onResetEdits}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{dict.resetEdits}</span>
            </button>
          </div>
        </div>

        <div className="relative flex-1 min-h-[260px]">
          <canvas
            ref={canvasRef}
            data-testid="edit-stage-canvas"
            onClick={handleStageClick}
            className={`w-full h-full block ${tool === 'none' ? 'cursor-default' : 'cursor-crosshair'}`}
          />
          {tool !== 'none' && (
            <div className="absolute top-3 start-3 rounded-md bg-black/80 text-white px-3 py-1.5 text-xs">
              {draftStart
                ? (lang === 'ar' ? 'انقر نقطة النهاية' : 'Click second endpoint')
                : (lang === 'ar' ? 'انقر نقطة البداية' : 'Click first endpoint')}
            </div>
          )}
        </div>
      </div>

      {/* Right Edit & Measurement Controls */}
      <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-s border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] overflow-y-auto p-4 space-y-5">
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">{dict.editsColor}</h3>
          {(
            [
              { key: 'exposure', label: 'Exposure (EV)', min: -1.5, max: 1.5, step: 0.05 },
              { key: 'contrast', label: 'Contrast', min: -0.4, max: 0.4, step: 0.02 },
              { key: 'saturation', label: 'Saturation', min: -0.8, max: 0.8, step: 0.04 },
              { key: 'temperature', label: 'Temperature', min: -0.35, max: 0.35, step: 0.02 },
              { key: 'highlights', label: 'Highlights', min: -0.6, max: 0.6, step: 0.04 },
              { key: 'shadows', label: 'Shadows', min: -0.6, max: 0.6, step: 0.04 },
            ] as const
          ).map((s) => (
            <label key={s.key} className="block space-y-1 text-xs">
              <div className="flex justify-between font-mono tabular-nums text-slate-500">
                <span>{s.label}</span>
                <span>{fmtNum(project.edits.color[s.key], 2)}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={project.edits.color[s.key]}
                onChange={(e) => patchColor(s.key, Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </label>
          ))}

          <label className="block space-y-1 text-xs pt-1">
            <div className="flex justify-between font-mono tabular-nums text-slate-500">
              <span>{dict.straighten}</span>
              <span>{fmtNum(project.edits.angle, 1)}°</span>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={0.2}
              value={project.edits.angle}
              onChange={(e) => onUpdateEdits({ ...project.edits, angle: Number(e.target.value) }, true)}
              className="w-full accent-sky-600"
            />
          </label>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">{dict.measurementsSection}</h3>

          <div className="flex items-center gap-2">
            <input
              type="number"
              step="any"
              value={calLengthInput}
              onChange={(e) => setCalLengthInput(e.target.value)}
              aria-label={dict.referenceLength}
              className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-2 py-1 text-xs font-mono tabular-nums"
            />
            <select
              aria-label={dict.unitLabel}
              value={calUnit}
              onChange={(e) => setCalUnit(e.target.value as 'mm' | 'cm' | 'm')}
              className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-2 py-1 text-xs"
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="m">m</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setTool(tool === 'calibrate' ? 'none' : 'calibrate');
              }}
              className={`flex-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                tool === 'calibrate' ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300' : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              {dict.setCalibrationTool}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={measureLabel}
              onChange={(e) => setMeasureLabel(e.target.value)}
              placeholder={lang === 'ar' ? 'تسمية القياس' : 'Label (e.g. Medallion width)'}
              className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-2.5 py-1 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setTool(tool === 'measure' ? 'none' : 'measure');
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                tool === 'measure' ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" />
              <span>{dict.addMeasureTool}</span>
            </button>
          </div>

          {project.measurements.length > 0 && (
            <ul className="space-y-1.5 text-xs">
              {project.measurements.map((m) => {
                const res = computeMeasurement(m.x1, m.y1, m.x2, m.y2, project.calibration, project.frames);
                return (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{m.label}</div>
                      <div className="font-mono tabular-nums text-slate-500">
                        {res.calibrated && res.value !== undefined
                          ? `${res.value.toFixed(1)} ± ${res.sigma?.toFixed(1) ?? '0.0'} ${res.unit}`
                          : `${Math.round(res.canvasPx)} px`}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${m.label}`}
                      onClick={() => onUpdateMeasurements(project.measurements.filter((x) => x.id !== m.id))}
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {dict.measureDisclaimer}
          </p>
        </div>
      </aside>
    </div>
  );
};
