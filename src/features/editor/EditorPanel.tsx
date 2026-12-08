import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crop,
  FlipHorizontal,
  FlipVertical,
  Loader2,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  applyEditColorRGBA,
  makeEditTransform,
  mapCanvasToExportPoint,
  mapExportToCanvasPoint,
} from '../../engine/edits';
import { computeMeasurement } from '../../engine/measure';
import { assemblePreviewCanvas } from '../../engine/previewStage';
import { getDict, fmtNum } from '../../i18n/translations';
import { getBlob } from '../../storage/opfs';
import type {
  CalibrationRef,
  CropRect,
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

type ToolMode = 'none' | 'calibrate' | 'measure' | 'crop';

interface ViewCam {
  zoom: number;
  cx: number;
  cy: number;
}

interface Pt {
  x: number;
  y: number;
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

  const [tool, setTool] = useState<ToolMode>('none');
  const [draftStart, setDraftStart] = useState<Pt | null>(null);
  const [cropDraft, setCropDraft] = useState<{ start: Pt; end: Pt } | null>(null);
  const [calLengthInput, setCalLengthInput] = useState<string>(String(project.calibration?.length ?? 10));
  const [calUnit, setCalUnit] = useState<'mm' | 'cm' | 'm'>(project.calibration?.unit ?? 'cm');
  const [measureLabel, setMeasureLabel] = useState('');
  const [cam, setCam] = useState<ViewCam>({ zoom: 1, cx: 0.5, cy: 0.5 });

  // Base preview canvas loaded from stitched fusion tiles (<=1400px) or overview fallback
  const [baseBuffer, setBaseBuffer] = useState<{
    canvas: HTMLCanvasElement;
    w: number;
    h: number;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tintedBufferRef = useRef<HTMLCanvasElement | null>(null);
  const pointersRef = useRef<Map<number, Pt>>(new Map());
  const gestureRef = useRef<{
    moved: boolean;
    pinching: boolean;
    startPt: Pt;
    lastPinchDist: number;
    startCam: ViewCam;
  } | null>(null);

  // Sync calibration fields & reset transient draft tools when switching projects (DC23-D03)
  useEffect(() => {
    setTool('none');
    setDraftStart(null);
    setCropDraft(null);
    setMeasureLabel('');
    setCam({ zoom: 1, cx: 0.5, cy: 0.5 });
  }, [project.id]);

  useEffect(() => {
    setCalLengthInput(String(project.calibration?.length ?? 10));
    setCalUnit(project.calibration?.unit ?? 'cm');
  }, [project.id, project.calibration?.length, project.calibration?.unit]);

  // Load real intermediate-level stitched fusion preview or overview image (DC23-B01)
  useEffect(() => {
    let active = true;
    let currentCanvas: HTMLCanvasElement | null = null;
    setPreviewLoading(true);
    setPreviewError(null);
    setBaseBuffer(null);

    async function loadStage() {
      try {
        if (project.result) {
          const stitched = await assemblePreviewCanvas(project.id, project.result, 1400);
          if (!active) {
            if (stitched) {
              stitched.canvas.width = 0;
              stitched.canvas.height = 0;
            }
            return;
          }
          if (stitched) {
            currentCanvas = stitched.canvas;
            setBaseBuffer({ canvas: stitched.canvas, w: stitched.width, h: stitched.height });
            setPreviewLoading(false);
            return;
          }
        }

        if (!ovFrame?.blobKey) {
          if (active) {
            setPreviewLoading(false);
            setPreviewError(dict.previewLoadFailed);
          }
          return;
        }

        const ovBlob = await getBlob(ovFrame.blobKey);
        if (!active) return;
        if (!ovBlob) {
          setPreviewLoading(false);
          setPreviewError(dict.previewLoadFailed);
          return;
        }

        const url = URL.createObjectURL(ovBlob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Decode failed'));
            el.src = url;
          });
          if (!active) return;
          const scale = Math.min(1, 1400 / Math.max(1, img.naturalWidth, img.naturalHeight));
          const tw = Math.max(1, Math.round(img.naturalWidth * scale));
          const th = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement('canvas');
          c.width = tw;
          c.height = th;
          c.getContext('2d')!.drawImage(img, 0, 0, tw, th);
          currentCanvas = c;
          setBaseBuffer({ canvas: c, w: tw, h: th });
          setPreviewLoading(false);
        } finally {
          URL.revokeObjectURL(url);
        }
      } catch {
        if (active) {
          setPreviewLoading(false);
          setPreviewError(dict.previewLoadFailed);
        }
      }
    }

    void loadStage();

    return () => {
      active = false;
      if (currentCanvas) {
        currentCanvas.width = 0;
        currentCanvas.height = 0;
      }
    };
  }, [project.id, project.result?.runId, project.result, ovFrame?.blobKey, dict.previewLoadFailed]);

  const baseW = project.result?.width ?? ovFrame?.meta.width ?? 100;
  const baseH = project.result?.height ?? ovFrame?.meta.height ?? 100;
  const scaleX = project.result?.scaleX ?? 1;
  const scaleY = project.result?.scaleY ?? 1;

  // When Crop tool is active, show uncropped frame so user can adjust the crop box freely
  const activeTransform = useMemo(() => {
    const editsForView = tool === 'crop' ? { ...project.edits, crop: undefined } : project.edits;
    return makeEditTransform(editsForView, baseW, baseH);
  }, [project.edits, baseW, baseH, tool]);

  // Apply EXACT flatExport tonal matrix + highlights/shadows onto cached preview buffer (DC23-B02)
  const tintedCanvas = useMemo(() => {
    if (!baseBuffer) return null;
    if (!activeTransform.hasColor) return baseBuffer.canvas;

    let out = tintedBufferRef.current;
    if (!out) {
      out = document.createElement('canvas');
      tintedBufferRef.current = out;
    }
    out.width = baseBuffer.w;
    out.height = baseBuffer.h;
    const oCtx = out.getContext('2d')!;
    oCtx.clearRect(0, 0, baseBuffer.w, baseBuffer.h);
    oCtx.drawImage(baseBuffer.canvas, 0, 0);
    const imgData = oCtx.getImageData(0, 0, baseBuffer.w, baseBuffer.h);
    applyEditColorRGBA(imgData.data, activeTransform);
    oCtx.putImageData(imgData, 0, 0);
    return out;
  }, [baseBuffer, activeTransform]);

  useEffect(() => {
    return () => {
      if (tintedBufferRef.current) {
        tintedBufferRef.current.width = 0;
        tintedBufferRef.current.height = 0;
        tintedBufferRef.current = null;
      }
    };
  }, []);

  const getStageMetrics = (cw: number, ch: number) => {
    const fitBase = Math.min((cw - 24) / activeTransform.w, (ch - 24) / activeTransform.h);
    const fit = fitBase * cam.zoom;
    const ox = cw * 0.5 - cam.cx * activeTransform.w * fit;
    const oy = ch * 0.5 - cam.cy * activeTransform.h * fit;
    return { fit, ox, oy };
  };

  // Draw live non-destructive preview + calibrated measurements + crop marquee
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !baseBuffer || !tintedCanvas) return;

    const render = () => {
      const parent = canvas.parentElement;
      const cw = Math.max(280, parent?.clientWidth ?? 640);
      const ch = Math.max(220, parent?.clientHeight ?? 440);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);

      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const { fit, ox, oy } = getStageMetrics(cw, ch);
      const drawW = activeTransform.w * fit;
      const drawH = activeTransform.h * fit;

      // Exact geometric match to flatExport / makeEditTransform matrix
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, drawW, drawH);
      ctx.clip();
      const M = activeTransform.M;
      const sx = baseW / baseBuffer.w;
      const sy = baseH / baseBuffer.h;
      ctx.transform(
        fit * M[0] * sx,
        fit * M[3] * sx,
        fit * M[1] * sy,
        fit * M[4] * sy,
        ox + fit * M[2],
        oy + fit * M[5]
      );
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tintedCanvas, 0, 0);
      ctx.restore();

      // Crop overlay when crop tool is active
      if (tool === 'crop') {
        const cr: CropRect = cropDraft
          ? {
              x: Math.min(cropDraft.start.x, cropDraft.end.x),
              y: Math.min(cropDraft.start.y, cropDraft.end.y),
              w: Math.max(0.02, Math.abs(cropDraft.end.x - cropDraft.start.x)),
              h: Math.max(0.02, Math.abs(cropDraft.end.y - cropDraft.start.y)),
            }
          : project.edits.crop ?? { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };

        const rx = ox + cr.x * drawW;
        const ry = oy + cr.y * drawH;
        const rw = cr.w * drawW;
        const rh = cr.h * drawH;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.rect(ox, oy, drawW, drawH);
        ctx.rect(rx, ry, rw, rh);
        ctx.fill('evenodd');
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
      }

      // Draw calibration & measurement lines mapped through activeTransform
      const toScreen = (cx: number, cy: number) => {
        const ep = mapCanvasToExportPoint({ x: cx, y: cy }, scaleX, scaleY, activeTransform);
        return { x: ox + ep.x * fit, y: oy + ep.y * fit };
      };

      if (project.calibration) {
        const cal = project.calibration;
        const p1 = toScreen(cal.x1, cal.y1);
        const p2 = toScreen(cal.x2, cal.y2);
        ctx.save();
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.fillStyle = '#a855f7';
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
        ctx.fillStyle = 'rgba(14, 10, 22, 0.88)';
        ctx.fillRect(mx - tw * 0.5, my - 22, tw, 18);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(text, mx - tw * 0.5 + 5, my - 9);
        ctx.restore();
      }

      if (draftStart) {
        const p1 = toScreen(draftStart.x, draftStart.y);
        ctx.save();
        ctx.fillStyle = '#c084fc';
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    render();
    const parent = canvas.parentElement;
    if (parent && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(render);
      ro.observe(parent);
      return () => ro.disconnect();
    }
  }, [
    baseBuffer,
    tintedCanvas,
    activeTransform,
    project.edits,
    project.calibration,
    project.measurements,
    project.frames,
    baseW,
    baseH,
    scaleX,
    scaleY,
    draftStart,
    cropDraft,
    tool,
    cam,
  ]);

  const screenToNormInStage = (clientX: number, clientY: number): Pt | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { fit, ox, oy } = getStageMetrics(rect.width, rect.height);
    const drawW = activeTransform.w * fit;
    const drawH = activeTransform.h * fit;
    if (drawW <= 0 || drawH <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left - ox) / drawW)),
      y: Math.max(0, Math.min(1, (clientY - rect.top - oy) / drawH)),
    };
  };

  const commitTapPoint = (clientX: number, clientY: number) => {
    if (tool !== 'calibrate' && tool !== 'measure') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { fit, ox, oy } = getStageMetrics(rect.width, rect.height);
    const ex = (clientX - rect.left - ox) / fit;
    const ey = (clientY - rect.top - oy) / fit;
    const canvasPt = mapExportToCanvasPoint({ x: ex, y: ey }, scaleX, scaleY, activeTransform);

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

    if (tool === 'crop') {
      const norm = screenToNormInStage(ev.clientX, ev.clientY);
      if (norm) setCropDraft({ start: norm, end: norm });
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
    const canvas = canvasRef.current;
    if (!g || !canvas) return;

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (g.lastPinchDist > 0 && dist > 0) {
        const factor = dist / g.lastPinchDist;
        setCam((c) => ({ ...c, zoom: Math.max(0.8, Math.min(8, c.zoom * factor)) }));
      }
      g.lastPinchDist = dist;
      g.pinching = true;
      g.moved = true;
      return;
    }

    const dx = ev.clientX - g.startPt.x;
    const dy = ev.clientY - g.startPt.y;
    if (Math.hypot(dx, dy) > 5) {
      g.moved = true;
    }

    if (tool === 'crop' && cropDraft) {
      const norm = screenToNormInStage(ev.clientX, ev.clientY);
      if (norm) setCropDraft((d) => (d ? { ...d, end: norm } : null));
      return;
    }

    if (tool === 'none' && g.moved) {
      const rect = canvas.getBoundingClientRect();
      const { fit } = getStageMetrics(rect.width, rect.height);
      setCam({
        ...g.startCam,
        cx: Math.max(0.05, Math.min(0.95, g.startCam.cx - dx / Math.max(1, activeTransform.w * fit))),
        cy: Math.max(0.05, Math.min(0.95, g.startCam.cy - dy / Math.max(1, activeTransform.h * fit))),
      });
    }
  };

  const handlePointerEnd = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture?.(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
    const hadPointer = pointersRef.current.has(ev.pointerId);
    pointersRef.current.delete(ev.pointerId);
    const g = gestureRef.current;

    if (pointersRef.current.size === 0) {
      if (tool === 'crop' && cropDraft && g && !g.pinching) {
        const x = Math.min(cropDraft.start.x, cropDraft.end.x);
        const y = Math.min(cropDraft.start.y, cropDraft.end.y);
        const w = Math.abs(cropDraft.end.x - cropDraft.start.x);
        const h = Math.abs(cropDraft.end.y - cropDraft.start.y);
        setCropDraft(null);
        if (w >= 0.05 && h >= 0.05) {
          onUpdateEdits(
            {
              ...project.edits,
              crop: {
                x: Math.round(x * 1000) / 1000,
                y: Math.round(y * 1000) / 1000,
                w: Math.round(w * 1000) / 1000,
                h: Math.round(h * 1000) / 1000,
              },
            },
            true
          );
          setTool('none');
        }
      } else if (hadPointer && ev.type === 'pointerup' && g && !g.moved && !g.pinching) {
        commitTapPoint(ev.clientX, ev.clientY);
      }
      gestureRef.current = null;
    } else if (pointersRef.current.size < 2 && g) {
      g.lastPinchDist = 0;
    }
  };

  const patchColor = (k: keyof ProjectEdits['color'], val: number) => {
    onUpdateEdits({ ...project.edits, color: { ...project.edits.color, [k]: val } }, true);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
      {/* Left/Main Interactive Preview */}
      <div className="lg:col-span-8 flex flex-col h-[52dvh] min-h-[270px] lg:h-auto lg:min-h-0 shrink-0 bg-[hsla(var(--muted),0.35)] dark:bg-[#0a0710]">
        <div className="px-3 sm:px-4 py-2 glass border-x-0 border-t-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, rot90: (project.edits.rot90 + 1) % 4 }, true)}
              className="btn-secondary px-3 py-1 text-xs"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{dict.rotate90}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, flipH: !project.edits.flipH }, true)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                project.edits.flipH
                  ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.14)] text-[hsl(var(--primary))]'
                  : 'border-[hsl(var(--border))] text-[hsl(var(--foreground))] hover:bg-[hsla(var(--muted),0.6)]'
              }`}
            >
              <FlipHorizontal className="w-3.5 h-3.5" />
              <span>{dict.flipH}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateEdits({ ...project.edits, flipV: !project.edits.flipV }, true)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                project.edits.flipV
                  ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.14)] text-[hsl(var(--primary))]'
                  : 'border-[hsl(var(--border))] text-[hsl(var(--foreground))] hover:bg-[hsla(var(--muted),0.6)]'
              }`}
            >
              <FlipVertical className="w-3.5 h-3.5" />
              <span>{dict.flipV}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setCropDraft(null);
                setTool(tool === 'crop' ? 'none' : 'crop');
              }}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                tool === 'crop' || project.edits.crop
                  ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.14)] text-[hsl(var(--primary))]'
                  : 'border-[hsl(var(--border))] text-[hsl(var(--foreground))] hover:bg-[hsla(var(--muted),0.6)]'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{dict.cropTool}</span>
            </button>
            {project.edits.crop && (
              <button
                type="button"
                onClick={() => onUpdateEdits({ ...project.edits, crop: undefined }, true)}
                className="btn-secondary px-2.5 py-1 text-xs text-[hsl(var(--muted-foreground))]"
              >
                <span>{dict.clearCrop}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setCam((c) => ({ ...c, zoom: Math.max(0.8, c.zoom * 0.8) }))}
              className="icon-btn w-7 h-7"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setCam((c) => ({ ...c, zoom: Math.min(8, c.zoom * 1.25) }))}
              className="icon-btn w-7 h-7"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {cam.zoom !== 1 && (
              <button
                type="button"
                onClick={() => setCam({ zoom: 1, cx: 0.5, cy: 0.5 })}
                className="btn-secondary px-2.5 py-1 text-xs"
              >
                {dict.resetView}
              </button>
            )}
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{dict.undo}</span>
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>{dict.redo}</span>
            </button>
            <button
              type="button"
              onClick={onResetEdits}
              className="btn-secondary px-2.5 py-1 text-xs text-[hsl(var(--muted-foreground))]"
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
            data-preview-w={baseBuffer?.w ?? 0}
            data-preview-h={baseBuffer?.h ?? 0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onWheel={(e) => {
              e.preventDefault();
              setCam((c) => ({ ...c, zoom: Math.max(0.8, Math.min(8, c.zoom * (e.deltaY < 0 ? 1.15 : 0.87))) }));
            }}
            style={{ touchAction: 'none' }}
            className={`w-full h-full block ${tool === 'none' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
          />
          {previewLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[hsla(var(--background),0.8)] backdrop-blur-xs text-xs text-[hsl(var(--muted-foreground))]">
              <Loader2 className="w-5 h-5 animate-spin text-[hsl(var(--primary))]" />
              <span>{dict.loadingPreview}</span>
            </div>
          )}
          {!previewLoading && previewError && (
            <div className="absolute inset-0 flex items-center justify-center p-4 text-xs text-rose-600 dark:text-rose-400">
              {previewError}
            </div>
          )}
          {tool !== 'none' && (
            <div className="pointer-events-none absolute top-3 start-3 rounded-full bg-black/80 border border-white/15 text-white px-3.5 py-1.5 text-xs shadow">
              {tool === 'crop'
                ? dict.cropHint
                : draftStart
                  ? dict.clickSecondPoint
                  : dict.clickFirstPoint}
            </div>
          )}
        </div>
      </div>

      {/* Right Edit & Measurement Controls */}
      <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-s border-[hsl(var(--border))] bg-[hsl(var(--card))] lg:overflow-y-auto p-4 sm:p-5 space-y-5 shrink-0">
        <div className="space-y-3">
          <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[hsl(var(--primary))]">{dict.editsColor}</h3>
          {(
            [
              { key: 'exposure', label: dict.exposureLabel, min: -1.5, max: 1.5, step: 0.05 },
              { key: 'contrast', label: dict.contrastLabel, min: -0.4, max: 0.4, step: 0.02 },
              { key: 'saturation', label: dict.saturationLabel, min: -0.8, max: 0.8, step: 0.04 },
              { key: 'temperature', label: dict.temperatureLabel, min: -0.35, max: 0.35, step: 0.02 },
              { key: 'tint', label: dict.tintLabel, min: -0.35, max: 0.35, step: 0.02 },
              { key: 'highlights', label: dict.highlightsLabel, min: -0.6, max: 0.6, step: 0.04 },
              { key: 'shadows', label: dict.shadowsLabel, min: -0.6, max: 0.6, step: 0.04 },
            ] as const
          ).map((s) => (
            <label key={s.key} className="block space-y-1 text-xs">
              <div className="flex justify-between tabular-nums text-[hsl(var(--muted-foreground))]">
                <span>{s.label}</span>
                <span dir="ltr" className="font-mono">{fmtNum(project.edits.color[s.key], 2)}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={project.edits.color[s.key]}
                onChange={(e) => patchColor(s.key, Number(e.target.value))}
                className="w-full accent-[hsl(var(--primary))]"
              />
            </label>
          ))}

          <label className="block space-y-1 text-xs pt-1">
            <div className="flex justify-between tabular-nums text-[hsl(var(--muted-foreground))]">
              <span>{dict.straighten}</span>
              <span dir="ltr" className="font-mono">{fmtNum(project.edits.angle, 1)}°</span>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={0.2}
              value={project.edits.angle}
              onChange={(e) => onUpdateEdits({ ...project.edits, angle: Number(e.target.value) }, true)}
              className="w-full accent-[hsl(var(--primary))]"
            />
          </label>
        </div>

        <div className="pt-4 border-t border-[hsl(var(--border))] space-y-3">
          <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[hsl(var(--primary))]">{dict.measurementsSection}</h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="number"
                step="any"
                value={calLengthInput}
                onChange={(e) => setCalLengthInput(e.target.value)}
                aria-label={dict.referenceLength}
                className="w-20 rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-2.5 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:border-[hsl(var(--primary))]"
              />
              <select
                aria-label={dict.unitLabel}
                value={calUnit}
                onChange={(e) => setCalUnit(e.target.value as 'mm' | 'cm' | 'm')}
                className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-2.5 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
              >
                <option value="mm">mm</option>
                <option value="cm">cm</option>
                <option value="m">m</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setCropDraft(null);
                setTool(tool === 'calibrate' ? 'none' : 'calibrate');
              }}
              className={`flex-1 min-w-[140px] whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                tool === 'calibrate'
                  ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]'
                  : 'border-[hsl(var(--border))] hover:bg-[hsla(var(--muted),0.6)]'
              }`}
            >
              {dict.setCalibrationTool}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={measureLabel}
              onChange={(e) => setMeasureLabel(e.target.value)}
              placeholder={dict.measurePlaceholder}
              className="flex-1 min-w-[130px] rounded-xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.55)] text-[hsl(var(--foreground))] px-3 py-1.5 text-xs focus:outline-none focus:border-[hsl(var(--primary))]"
            />
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setCropDraft(null);
                setTool(tool === 'measure' ? 'none' : 'measure');
              }}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                tool === 'measure'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'border-[hsl(var(--border))] hover:bg-[hsla(var(--muted),0.6)]'
              }`}
            >
              <Ruler className="w-3.5 h-3.5 shrink-0" />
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
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.35)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{m.label}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-[hsl(var(--muted-foreground))]">
                        {res.calibrated && res.value !== undefined
                          ? `${res.value.toFixed(1)} ± ${res.sigma?.toFixed(1) ?? '0.0'} ${res.unit}`
                          : `${Math.round(res.canvasPx)} px`}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`${dict.deleteLabel} ${m.label}`}
                      onClick={() => onUpdateMeasurements(project.measurements.filter((x) => x.id !== m.id))}
                      className="p-1.5 rounded-full text-[hsl(var(--muted-foreground))] hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="text-[11px] text-[hsl(var(--muted-foreground))] leading-relaxed">
            {dict.measureDisclaimer}
          </p>
        </div>
      </aside>
    </div>
  );
};
