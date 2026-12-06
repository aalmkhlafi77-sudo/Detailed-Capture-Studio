import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, Undo2 } from 'lucide-react';
import { applyH3, homographyFromPointsDLT, validateHomography } from '../../engine/geom';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { fmtNum, getDict } from '../../i18n/translations';
import type { FrameRecord, Language, ManualPair } from '../../types/project';

interface Props {
  lang: Language;
  overviewFrame?: FrameRecord;
  closeupFrame?: FrameRecord;
  busy: boolean;
  onApply: (frameId: string, pairs: ManualPair[], refine: boolean) => Promise<void>;
}

interface ViewCam {
  zoom: number;
  cx: number;
  cy: number;
}

export const ManualAlignView: React.FC<Props> = ({
  lang,
  overviewFrame,
  closeupFrame,
  busy,
  onApply,
}) => {
  const dict = getDict(lang);
  const ovUrl = useBlobUrl(overviewFrame?.blobKey);
  const clUrl = useBlobUrl(closeupFrame?.blobKey);

  const [ovImg, setOvImg] = useState<HTMLImageElement | null>(null);
  const [clImg, setClImg] = useState<HTMLImageElement | null>(null);
  const [pairs, setPairs] = useState<ManualPair[]>(closeupFrame?.manualPoints ?? []);
  const [pendingClosePt, setPendingClosePt] = useState<{ x: number; y: number } | null>(null);
  const [refine, setRefine] = useState(true);

  const clCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ovCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [clCam, setClCam] = useState<ViewCam>({ zoom: 1, cx: 0.5, cy: 0.5 });
  const [ovCam, setOvCam] = useState<ViewCam>({ zoom: 1, cx: 0.5, cy: 0.5 });

  useEffect(() => {
    setPairs(closeupFrame?.manualPoints ?? []);
    setPendingClosePt(null);
  }, [closeupFrame?.id, closeupFrame?.manualPoints]);

  useEffect(() => {
    if (!ovUrl) { setOvImg(null); return; }
    const i = new Image();
    i.onload = () => setOvImg(i);
    i.src = ovUrl;
  }, [ovUrl]);

  useEffect(() => {
    if (!clUrl) { setClImg(null); return; }
    const i = new Image();
    i.onload = () => setClImg(i);
    i.src = clUrl;
  }, [clUrl]);

  const previewFit = useMemo(() => {
    if (pairs.length < 4 || !closeupFrame) return null;
    const fit = homographyFromPointsDLT(
      pairs.map((p) => ({ x: p.fx, y: p.fy })),
      pairs.map((p) => ({ x: p.ox, y: p.oy }))
    );
    if (!fit.ok) return { ok: false as const, rms: Infinity };
    const check = validateHomography(fit.H, closeupFrame.meta.width, closeupFrame.meta.height);
    if (!check.ok) return { ok: false as const, rms: fit.rms };
    const quad = [
      applyH3(fit.H, 0, 0),
      applyH3(fit.H, closeupFrame.meta.width, 0),
      applyH3(fit.H, closeupFrame.meta.width, closeupFrame.meta.height),
      applyH3(fit.H, 0, closeupFrame.meta.height),
    ];
    return { ok: true as const, rms: fit.rms, scale: check.scale, quad };
  }, [pairs, closeupFrame]);

  // Helper to convert between normalized cam + pixel coordinates
  const getLayout = (canvas: HTMLCanvasElement, imgW: number, imgH: number, cam: ViewCam) => {
    const cw = canvas.clientWidth || 400;
    const ch = canvas.clientHeight || 300;
    const base = Math.min((cw - 16) / imgW, (ch - 16) / imgH);
    const s = base * cam.zoom;
    const ox = cw * 0.5 - cam.cx * imgW * s;
    const oy = ch * 0.5 - cam.cy * imgH * s;
    return { cw, ch, s, ox, oy };
  };

  useEffect(() => {
    const drawPane = (
      canvas: HTMLCanvasElement | null,
      img: HTMLImageElement | null,
      imgW: number,
      imgH: number,
      cam: ViewCam,
      isOverview: boolean
    ) => {
      if (!canvas || !img) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { cw, ch, s, ox, oy } = getLayout(canvas, imgW, imgH, cam);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      ctx.drawImage(img, ox, oy, imgW * s, imgH * s);

      if (isOverview && previewFit?.ok) {
        ctx.save();
        ctx.beginPath();
        previewFit.quad.forEach((p, idx) => {
          const sx = ox + p.x * s;
          const sy = oy + p.y * s;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      pairs.forEach((p, idx) => {
        const px = ox + (isOverview ? p.ox : p.fx) * s;
        const py = oy + (isOverview ? p.oy : p.fy) * s;
        ctx.save();
        ctx.fillStyle = '#0284c7';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), px, py);
        ctx.restore();
      });

      if (!isOverview && pendingClosePt) {
        const px = ox + pendingClosePt.x * s;
        const py = oy + pendingClosePt.y * s;
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    if (closeupFrame && clImg) {
      drawPane(clCanvasRef.current, clImg, closeupFrame.meta.width, closeupFrame.meta.height, clCam, false);
    }
    if (overviewFrame && ovImg) {
      drawPane(ovCanvasRef.current, ovImg, overviewFrame.meta.width, overviewFrame.meta.height, ovCam, true);
    }
  }, [clImg, ovImg, closeupFrame, overviewFrame, pairs, pendingClosePt, clCam, ovCam, previewFit]);

  if (!closeupFrame || !overviewFrame) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
        {dict.selectFramePrompt}
      </div>
    );
  }

  const handleCloseClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const c = clCanvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const { s, ox, oy } = getLayout(c, closeupFrame.meta.width, closeupFrame.meta.height, clCam);
    const fx = Math.max(0, Math.min(closeupFrame.meta.width, (ev.clientX - rect.left - ox) / s));
    const fy = Math.max(0, Math.min(closeupFrame.meta.height, (ev.clientY - rect.top - oy) / s));
    setPendingClosePt({ x: fx, y: fy });
  };

  const handleOverviewClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (!pendingClosePt) return;
    const c = ovCanvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const { s, ox, oy } = getLayout(c, overviewFrame.meta.width, overviewFrame.meta.height, ovCam);
    const oxImg = Math.max(0, Math.min(overviewFrame.meta.width, (ev.clientX - rect.left - ox) / s));
    const oyImg = Math.max(0, Math.min(overviewFrame.meta.height, (ev.clientY - rect.top - oy) / s));
    setPairs((prev) => [
      ...prev,
      {
        id: `mp_${Date.now()}_${prev.length}`,
        fx: Math.round(pendingClosePt.x * 10) / 10,
        fy: Math.round(pendingClosePt.y * 10) / 10,
        ox: Math.round(oxImg * 10) / 10,
        oy: Math.round(oyImg * 10) / 10,
      },
    ]);
    setPendingClosePt(null);
  };

  const handleWheelZoom = (
    ev: React.WheelEvent<HTMLCanvasElement>,
    cam: ViewCam,
    setCam: React.Dispatch<React.SetStateAction<ViewCam>>
  ) => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.2 : 0.84;
    setCam({ ...cam, zoom: Math.max(0.6, Math.min(10, cam.zoom * factor)) });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {pendingClosePt
            ? (lang === 'ar' ? 'انقر الآن على النقطة المقابلة في الصورة الشاملة (يمين).' : 'Now click the matching landmark on the Overview (right).')
            : dict.manualInstructions}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {pairs.length} pts
            {previewFit?.ok && ` · RMS ${fmtNum(previewFit.rms, 1)} px · ${fmtNum(previewFit.scale, 2)}x`}
          </span>

          <button
            type="button"
            disabled={pairs.length === 0}
            onClick={() => setPairs((p) => p.slice(0, -1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>{dict.undoPoint}</span>
          </button>

          <button
            type="button"
            disabled={pairs.length === 0 && !pendingClosePt}
            onClick={() => {
              setPairs([]);
              setPendingClosePt(null);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{dict.clearPoints}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 min-h-[280px] divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-100 dark:bg-[#070b12]">
        <div className="relative min-h-[220px] flex flex-col">
          <div className="px-3 py-1.5 text-xs font-medium bg-white/80 dark:bg-[#0f1623]/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="truncate">{closeupFrame.name}</span>
            <button type="button" onClick={() => setClCam({ zoom: 1, cx: 0.5, cy: 0.5 })} className="text-sky-500 text-xs">
              Reset
            </button>
          </div>
          <canvas
            ref={clCanvasRef}
            data-testid="manual-closeup-canvas"
            onClick={handleCloseClick}
            onWheel={(e) => handleWheelZoom(e, clCam, setClCam)}
            className="flex-1 w-full h-full cursor-crosshair"
          />
        </div>

        <div className="relative min-h-[220px] flex flex-col">
          <div className="px-3 py-1.5 text-xs font-medium bg-white/80 dark:bg-[#0f1623]/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="truncate">{overviewFrame.name}</span>
            <button type="button" onClick={() => setOvCam({ zoom: 1, cx: 0.5, cy: 0.5 })} className="text-sky-500 text-xs">
              Reset
            </button>
          </div>
          <canvas
            ref={ovCanvasRef}
            data-testid="manual-overview-canvas"
            onClick={handleOverviewClick}
            onWheel={(e) => handleWheelZoom(e, ovCam, setOvCam)}
            className="flex-1 w-full h-full cursor-crosshair"
          />
        </div>
      </div>

      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={refine}
            onChange={(e) => setRefine(e.target.checked)}
            className="h-3.5 w-3.5 accent-sky-600"
          />
          <span>{dict.refineAutomatically}</span>
        </label>

        <button
          type="button"
          disabled={busy || pairs.length < 4 || !previewFit?.ok}
          onClick={() => void onApply(closeupFrame.id, pairs, refine)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white px-4 py-1.5 text-xs font-semibold"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{dict.applyManual}</span>
        </button>
      </div>
    </div>
  );
};
