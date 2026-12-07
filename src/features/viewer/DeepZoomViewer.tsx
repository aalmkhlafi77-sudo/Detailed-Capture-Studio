import React, { useEffect, useMemo, useRef, useState } from 'react';
import OpenSeadragon from 'openseadragon';
import {
  Ban,
  Check,
  Crosshair,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import { inspectFusionPoint } from '../../engine/fusion';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { fmtNum, getDict, translateStatus } from '../../i18n/translations';
import { getBlob } from '../../storage/opfs';
import type { FrameRecord, Language, ProjectRecord, SourceOverride } from '../../types/project';

interface Props {
  lang: Language;
  project: ProjectRecord;
  mode: 'viewer' | 'compare' | 'sourcemap';
  onGoCoverage: () => void;
  onAddOverride: (ov: SourceOverride) => Promise<void>;
  onClearOverrides: () => Promise<void>;
  onOpenFrameInspector: (frameId: string) => void;
}

type CompareStyle = 'split_v' | 'split_h' | 'side_by_side' | 'original' | 'fused' | 'toggle';

const SOURCE_PALETTE = [
  '#38bdf8', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#84cc16',
];

export const DeepZoomViewer: React.FC<Props> = ({
  lang,
  project,
  mode,
  onGoCoverage,
  onAddOverride,
  onClearOverrides,
  onOpenFrameInspector,
}) => {
  const dict = getDict(lang);
  const manifest = project.result;
  const ovFrame = project.frames.find((f) => f.role === 'overview');
  const ovUrl = useBlobUrl(ovFrame?.blobKey);

  // OpenSeadragon refs for Deep Zoom tab
  const osdContainerRef = useRef<HTMLDivElement | null>(null);
  const osdViewerRef = useRef<OpenSeadragon.Viewer | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const [osdZoomPct, setOsdZoomPct] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Compare & Source Map canvas refs
  const compareCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [compareStyle, setCompareStyle] = useState<CompareStyle>('split_v');
  const [splitPos, setSplitPos] = useState(0.5);
  const [toggleFused, setToggleFused] = useState(true);
  const [cam, setCam] = useState<{ cx: number; cy: number; zoom: number }>({ cx: 0.5, cy: 0.5, zoom: 1 });
  const [draggingCam, setDraggingCam] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);

  // Loaded overview + base fused pyramid level images + high-res tile cache for Compare & Source Map
  const [ovImg, setOvImg] = useState<HTMLImageElement | null>(null);
  const tileCacheRef = useRef<Map<string, HTMLImageElement | 'loading'>>(new Map());
  const [, setTileTick] = useState(0);

  // Source inspection state
  const [showColorOverlay, setShowColorOverlay] = useState(true);
  const [inspected, setInspected] = useState<{
    ox: number;
    oy: number;
    data: ReturnType<typeof inspectFusionPoint>;
  } | null>(null);
  const [sourcePreviewFrame, setSourcePreviewFrame] = useState<{ frame: FrameRecord; fx: number; fy: number } | null>(null);

  useEffect(() => {
    if (!ovUrl) { setOvImg(null); return; }
    const img = new Image();
    img.onload = () => setOvImg(img);
    img.src = ovUrl;
  }, [ovUrl]);

  // Initialize OpenSeadragon when in Deep Zoom mode and manifest exists
  useEffect(() => {
    if (mode !== 'viewer' || !manifest || !osdContainerRef.current) return;
    const el = osdContainerRef.current;

    const ts = new OpenSeadragon.TileSource({
      width: manifest.width,
      height: manifest.height,
      tileSize: manifest.tileSize,
      tileOverlap: 0,
      minLevel: 0,
      maxLevel: manifest.maxLevel,
    });
    ts.getTileUrl = (level: number, x: number, y: number) => `${level}/${x}_${y}`;
    ts.downloadTileStart = (context) => {
      const job = context as unknown as {
        src: string;
        finish: (data: unknown, request?: unknown, dataType?: string) => void;
        fail?: (message: string, request?: unknown) => void;
      };
      const tileKey = job.src;
      getBlob(`projects/${project.id}/runs/${manifest.runId}/tiles/${tileKey}`)
        .then((blob) => {
          if (!blob) {
            if (job.fail) job.fail('Tile missing', null);
            else context.finish(null, undefined as unknown as XMLHttpRequest, 'Tile missing');
            return;
          }
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            // The decoded image is retained by the element; release the blob
            // URL immediately so long zoom sessions do not accumulate them.
            job.finish(img, null, 'image');
            URL.revokeObjectURL(url);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            if (job.fail) job.fail('Decode failed', null);
            else context.finish(null, undefined as unknown as XMLHttpRequest, 'Decode failed');
          };
          img.src = url;
        })
        .catch(() => {
          if (job.fail) job.fail('Storage error', null);
          else context.finish(null, undefined as unknown as XMLHttpRequest, 'Storage error');
        });
    };

    const viewer = OpenSeadragon({
      element: el,
      tileSources: [ts],
      showNavigationControl: false,
      showNavigator: true,
      navigatorPosition: 'BOTTOM_RIGHT',
      minZoomImageRatio: 0.5,
      maxZoomPixelRatio: 4,
      animationTime: 0.35,
      springStiffness: 12,
      gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true, scrollToZoom: true },
      gestureSettingsTouch: { pinchToZoom: true, dblClickToZoom: true },
    });

    const updateZoomReadout = () => {
      try {
        const z = viewer.viewport.getZoom(true);
        const iz = viewer.viewport.viewportToImageZoom(z);
        setOsdZoomPct(Math.round(iz * 100));
      } catch {
        // ignore pre-open
      }
    };
    viewer.addHandler('open', updateZoomReadout);
    viewer.addHandler('zoom', updateZoomReadout);
    osdViewerRef.current = viewer;

    return () => {
      osdViewerRef.current = null;
      viewer.destroy();
    };
  }, [mode, manifest?.runId, project.id, manifest?.width, manifest?.height, manifest?.tileSize, manifest?.maxLevel]);

  // Clear compare tile cache when run changes
  useEffect(() => {
    tileCacheRef.current.clear();
  }, [manifest?.runId]);

  // Redraw the compare / source-map canvas when the stage resizes (window
  // resize, drawer toggles, device rotation) — previously it kept stale
  // canvas pixel dimensions until some unrelated state change.
  useEffect(() => {
    if (mode !== 'compare' && mode !== 'sourcemap') return;
    const parent = compareCanvasRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') {
      const onWin = () => setTileTick((t) => t + 1);
      window.addEventListener('resize', onWin);
      return () => window.removeEventListener('resize', onWin);
    }
    const ro = new ResizeObserver(() => setTileTick((t) => t + 1));
    ro.observe(parent);
    return () => ro.disconnect();
  }, [mode]);

  const requestCompareTile = (level: number, c: number, r: number): HTMLImageElement | null => {
    if (!manifest) return null;
    const key = `${manifest.runId}/${level}/${c}_${r}`;
    const hit = tileCacheRef.current.get(key);
    if (hit && hit !== 'loading') return hit;
    if (hit === 'loading') return null;
    tileCacheRef.current.set(key, 'loading');
    getBlob(`projects/${project.id}/runs/${manifest.runId}/tiles/${level}/${c}_${r}`)
      .then((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          tileCacheRef.current.set(key, img);
          setTileTick((t) => t + 1);
        };
        img.src = url;
      })
      .catch(() => undefined);
    return null;
  };

  // Draw synchronized Compare & Source Map canvas stage
  useEffect(() => {
    if ((mode !== 'compare' && mode !== 'sourcemap') || !manifest || !compareCanvasRef.current) return;
    const canvas = compareCanvasRef.current;
    const parent = canvas.parentElement;
    const vw = Math.max(320, parent?.clientWidth ?? 800);
    const vh = Math.max(240, parent?.clientHeight ?? 500);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const drawFusedRegion = (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      viewCam: typeof cam,
      clip?: { x: number; y: number; w: number; h: number }
    ) => {
      ctx.save();
      ctx.beginPath();
      if (clip) ctx.rect(clip.x, clip.y, clip.w, clip.h);
      else ctx.rect(rx, ry, rw, rh);
      ctx.clip();

      const fit = Math.min((rw - 16) / manifest.width, (rh - 16) / manifest.height);
      const scale = fit * viewCam.zoom;
      const cxPx = viewCam.cx * manifest.width;
      const cyPx = viewCam.cy * manifest.height;

      let level = manifest.maxLevel;
      while (level > 0 && scale < (1 / (1 << (manifest.maxLevel - level))) * 0.72) {
        level--;
      }
      const div = 1 << (manifest.maxLevel - level);
      const lw = Math.max(1, Math.ceil(manifest.width / div));
      const lh = Math.max(1, Math.ceil(manifest.height / div));
      const leftImg = cxPx - (rw * 0.5) / scale;
      const topImg = cyPx - (rh * 0.5) / scale;
      const rightImg = cxPx + (rw * 0.5) / scale;
      const bottomImg = cyPx + (rh * 0.5) / scale;

      const baseTile = requestCompareTile(0, 0, 0);
      if (baseTile) {
        ctx.drawImage(
          baseTile,
          rx + (0 - cxPx) * scale + rw * 0.5,
          ry + (0 - cyPx) * scale + rh * 0.5,
          manifest.width * scale,
          manifest.height * scale
        );
      }

      const c0 = Math.max(0, Math.floor(leftImg / (manifest.tileSize * div)));
      const r0 = Math.max(0, Math.floor(topImg / (manifest.tileSize * div)));
      const c1 = Math.min(Math.ceil(lw / manifest.tileSize) - 1, Math.floor(rightImg / (manifest.tileSize * div)));
      const r1 = Math.min(Math.ceil(lh / manifest.tileSize) - 1, Math.floor(bottomImg / (manifest.tileSize * div)));

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const tile = requestCompareTile(level, c, r);
          if (!tile) continue;
          const dx = rx + (c * manifest.tileSize * div - cxPx) * scale + rw * 0.5;
          const dy = ry + (r * manifest.tileSize * div - cyPx) * scale + rh * 0.5;
          ctx.drawImage(tile, dx, dy, tile.naturalWidth * div * scale + 0.5, tile.naturalHeight * div * scale + 0.5);
        }
      }

      if (mode === 'sourcemap' && showColorOverlay) {
        // Colorized provenance overlay directly from manifest.labelGrid
        const offC = document.createElement('canvas');
        offC.width = manifest.seamW;
        offC.height = manifest.seamH;
        const oCtx = offC.getContext('2d')!;
        const imgData = oCtx.createImageData(manifest.seamW, manifest.seamH);
        const d = imgData.data;
        for (let i = 0; i < manifest.labelGrid.length; i++) {
          const lbl = manifest.labelGrid[i];
          const p = i * 4;
          if (lbl === 0) {
            d[p] = 100; d[p + 1] = 116; d[p + 2] = 139; d[p + 3] = 75;
          } else {
            const hex = SOURCE_PALETTE[(lbl - 1) % SOURCE_PALETTE.length];
            d[p] = parseInt(hex.slice(1, 3), 16);
            d[p + 1] = parseInt(hex.slice(3, 5), 16);
            d[p + 2] = parseInt(hex.slice(5, 7), 16);
            d[p + 3] = 95;
          }
        }
        oCtx.putImageData(imgData, 0, 0);
        ctx.drawImage(
          offC,
          rx + (0 - cxPx) * scale + rw * 0.5,
          ry + (0 - cyPx) * scale + rh * 0.5,
          manifest.width * scale,
          manifest.height * scale
        );
        offC.width = 0;
        offC.height = 0;
      }

      if (mode === 'sourcemap' && inspected) {
        const ix = rx + (inspected.ox - cxPx) * scale + rw * 0.5;
        const iy = ry + (inspected.oy - cyPx) * scale + rh * 0.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ix, iy, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.arc(ix, iy, 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawOverviewRegion = (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      viewCam: typeof cam,
      clip?: { x: number; y: number; w: number; h: number }
    ) => {
      if (!ovImg) return;
      ctx.save();
      ctx.beginPath();
      if (clip) ctx.rect(clip.x, clip.y, clip.w, clip.h);
      else ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      const fit = Math.min((rw - 16) / manifest.width, (rh - 16) / manifest.height);
      const scale = fit * viewCam.zoom;
      const cxPx = viewCam.cx * manifest.width;
      const cyPx = viewCam.cy * manifest.height;
      // Draw overview upscaled cleanly without any synthetic sharpening so comparison is 100% honest
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(
        ovImg,
        rx + (0 - cxPx) * scale + rw * 0.5,
        ry + (0 - cyPx) * scale + rh * 0.5,
        manifest.width * scale,
        manifest.height * scale
      );
      ctx.restore();
    };

    if (mode === 'sourcemap') {
      drawFusedRegion(0, 0, vw, vh, cam);
      return;
    }

    if (compareStyle === 'original') {
      drawOverviewRegion(0, 0, vw, vh, cam);
    } else if (compareStyle === 'fused' || (compareStyle === 'toggle' && toggleFused)) {
      drawFusedRegion(0, 0, vw, vh, cam);
    } else if (compareStyle === 'toggle') {
      drawOverviewRegion(0, 0, vw, vh, cam);
    } else if (compareStyle === 'side_by_side') {
      const half = Math.floor(vw * 0.5);
      drawOverviewRegion(0, 0, half, vh, cam);
      drawFusedRegion(half, 0, vw - half, vh, cam);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.fillRect(half - 1, 0, 2, vh);
    } else if (compareStyle === 'split_v') {
      const sx = Math.round(vw * splitPos);
      drawOverviewRegion(0, 0, vw, vh, cam, { x: 0, y: 0, w: sx, h: vh });
      drawFusedRegion(0, 0, vw, vh, cam, { x: sx, y: 0, w: vw - sx, h: vh });
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(sx - 1, 0, 2, vh);
    } else if (compareStyle === 'split_h') {
      const sy = Math.round(vh * splitPos);
      drawOverviewRegion(0, 0, vw, vh, cam, { x: 0, y: 0, w: vw, h: sy });
      drawFusedRegion(0, 0, vw, vh, cam, { x: 0, y: sy, w: vw, h: vh - sy });
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, sy - 1, vw, 2);
    }
  });

  // Preview CSS filter string matching non-destructive color edits cleanly inside OpenSeadragon
  const previewFilter = useMemo(() => {
    const c = project.edits.color;
    const b = Math.pow(2, c.exposure / 2.2);
    const con = 1 + c.contrast;
    const sat = 1 + c.saturation;
    return `brightness(${b.toFixed(3)}) contrast(${con.toFixed(3)}) saturate(${sat.toFixed(3)})`;
  }, [project.edits.color]);

  if (!manifest) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-3">
        <Layers className="w-8 h-8 text-slate-400" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{dict.noFusionYetTitle}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{dict.noFusionYetBody}</p>
        <button
          type="button"
          onClick={onGoCoverage}
          className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {dict.modeCoverage}
        </button>
      </div>
    );
  }

  const handleCanvasClickSource = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode !== 'sourcemap' || !compareCanvasRef.current) return;
    const rect = compareCanvasRef.current.getBoundingClientRect();
    const fit = Math.min((rect.width - 16) / manifest.width, (rect.height - 16) / manifest.height);
    const scale = fit * cam.zoom;
    const cxPx = cam.cx * manifest.width;
    const cyPx = cam.cy * manifest.height;
    const ox = (ev.clientX - rect.left - rect.width * 0.5) / scale + cxPx;
    const oy = (ev.clientY - rect.top - rect.height * 0.5) / scale + cyPx;
    if (ox < 0 || oy < 0 || ox > manifest.width || oy > manifest.height) return;
    const data = inspectFusionPoint(manifest, project.frames, ox, oy);
    setInspected({ ox, oy, data });
  };

  return (
    <div ref={stageWrapperRef} className="flex-1 flex flex-col min-h-0">
      {/* Toolbar */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] flex flex-wrap items-center justify-between gap-2">
        {mode === 'viewer' && (
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => osdViewerRef.current?.viewport.zoomBy(0.75)}
                className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono tabular-nums px-2">{osdZoomPct}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => osdViewerRef.current?.viewport.zoomBy(1.35)}
                className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => osdViewerRef.current?.viewport.goHome()}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium"
              >
                {dict.fitScreen}
              </button>
              <button
                type="button"
                onClick={() => {
                  const v = osdViewerRef.current;
                  if (!v) return;
                  v.viewport.zoomTo(v.viewport.imageToViewportZoom(1.0));
                }}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-mono tabular-nums"
              >
                {dict.zoom100}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {fmtNum(manifest.width)} × {fmtNum(manifest.height)} px · {fmtNum(manifest.stats.outputMP, 1)} MP · {fmtNum(manifest.scale, 2)}x
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    void stageWrapperRef.current?.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => undefined);
                  } else {
                    void document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => undefined);
                  }
                }}
                aria-label={dict.fullscreen}
                className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </>
        )}

        {mode === 'compare' && (
          <>
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
              {(
                [
                  { id: 'split_v', label: dict.compareSplitV },
                  { id: 'split_h', label: dict.compareSplitH },
                  { id: 'side_by_side', label: dict.compareSideBySide },
                  { id: 'original', label: dict.compareOriginal },
                  { id: 'fused', label: dict.compareFused },
                  { id: 'toggle', label: dict.compareToggle },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCompareStyle(opt.id);
                    if (opt.id === 'toggle') setToggleFused((v) => !v);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    compareStyle === opt.id
                      ? 'bg-white dark:bg-[#0f1623] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {(compareStyle === 'split_v' || compareStyle === 'split_h') && (
                <input
                  type="range"
                  aria-label="Comparison divider position"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  className="w-28 accent-sky-600"
                />
              )}
              <button
                type="button"
                onClick={() => setCam((c) => ({ ...c, zoom: Math.min(8, c.zoom * 1.4) }))}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCam({ cx: 0.5, cy: 0.5, zoom: 1 })}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}

        {mode === 'sourcemap' && (
          <>
            <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-sky-500" />
              <span>{dict.sourceInspectHint}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowColorOverlay((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                  showColorOverlay ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-300' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Color Map</span>
              </button>
              {project.edits.overrides.length > 0 && (
                <button
                  type="button"
                  onClick={() => void onClearOverrides()}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium"
                >
                  {dict.clearOverrides} ({project.edits.overrides.length})
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Main Viewer Surface */}
      {mode === 'viewer' ? (
        <div
          ref={osdContainerRef}
          data-testid="osd-viewer"
          style={{ filter: previewFilter }}
          className="flex-1 min-h-[300px] bg-slate-950 relative"
        />
      ) : (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
          <div className={`${mode === 'sourcemap' && inspected ? 'lg:col-span-8' : 'lg:col-span-12'} relative min-h-[300px] bg-[#070b12]`}>
            <canvas
              ref={compareCanvasRef}
              data-testid={mode === 'compare' ? 'compare-stage' : 'source-map-canvas'}
              onMouseDown={(e) => setDraggingCam({ x: e.clientX, y: e.clientY, cx: cam.cx, cy: cam.cy })}
              onMouseMove={(e) => {
                if (!draggingCam || !compareCanvasRef.current) return;
                const dx = e.clientX - draggingCam.x;
                const dy = e.clientY - draggingCam.y;
                const rect = compareCanvasRef.current.getBoundingClientRect();
                const fit = Math.min((rect.width - 16) / manifest.width, (rect.height - 16) / manifest.height);
                const s = fit * cam.zoom;
                setCam((c) => ({
                  ...c,
                  cx: Math.max(0, Math.min(1, draggingCam.cx - dx / (manifest.width * s))),
                  cy: Math.max(0, Math.min(1, draggingCam.cy - dy / (manifest.height * s))),
                }));
              }}
              onMouseUp={(e) => {
                const moved = draggingCam ? Math.hypot(e.clientX - draggingCam.x, e.clientY - draggingCam.y) : 0;
                setDraggingCam(null);
                if (moved < 4) handleCanvasClickSource(e);
              }}
              onWheel={(e) => {
                e.preventDefault();
                setCam((c) => ({ ...c, zoom: Math.max(0.6, Math.min(12, c.zoom * (e.deltaY < 0 ? 1.2 : 0.84))) }));
              }}
              className="w-full h-full block cursor-grab active:cursor-grabbing"
            />
          </div>

          {mode === 'sourcemap' && inspected && (
            <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-s border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-4 space-y-4 overflow-y-auto text-xs">
              <div className="space-y-1">
                <div className="text-slate-500">Selected Output Coordinate</div>
                <div className="font-mono tabular-nums font-semibold">
                  ({Math.round(inspected.ox)}, {Math.round(inspected.oy)}) px
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                {inspected.data.isOverviewOnly ? (
                  <div className="font-medium text-amber-600 dark:text-amber-300">
                    {dict.fallbackOverviewLabel}
                  </div>
                ) : inspected.data.source ? (
                  <>
                    <div className="font-semibold text-sm">{inspected.data.source.name}</div>
                    <div className="text-slate-500 font-mono tabular-nums">
                      Source ({Math.round(inspected.data.source.fx)}, {Math.round(inspected.data.source.fy)}) · {fmtNum(inspected.data.source.scale, 2)}x · {translateStatus(inspected.data.source.status as FrameRecord['reg'] extends { status: infer S } ? S : never, lang)}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const f = project.frames.find((x) => x.id === inspected.data.source!.id);
                          if (f) {
                            setSourcePreviewFrame({ frame: f, fx: inspected.data.source!.fx, fy: inspected.data.source!.fy });
                            onOpenFrameInspector(f.id);
                          }
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 font-medium"
                      >
                        {dict.viewSource100}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onAddOverride({
                            id: `ov_${Date.now()}`,
                            frameId: inspected.data.source!.id,
                            x: inspected.data.canvas.x,
                            y: inspected.data.canvas.y,
                            r: Math.max(40, Math.min(manifest.overviewWidth, manifest.overviewHeight) * 0.08),
                            mode: 'exclude',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 px-2 py-1"
                      >
                        <Ban className="w-3 h-3" />
                        <span>{dict.excludeSourceHere}</span>
                      </button>
                    </div>
                  </>
                ) : null}
              </div>

              {inspected.data.candidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-600 dark:text-slate-300">Candidate Sources at Point</div>
                  {inspected.data.candidates.map((cand) => (
                    <div
                      key={cand.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {cand.name} {cand.used ? '(Active)' : ''}
                        </div>
                        <div className="text-slate-500 font-mono tabular-nums">
                          {fmtNum(cand.scale, 2)}x
                        </div>
                      </div>
                      {!cand.used && (
                        <button
                          type="button"
                          onClick={() =>
                            void onAddOverride({
                              id: `ov_${Date.now()}`,
                              frameId: cand.id,
                              x: inspected.data.canvas.x,
                              y: inspected.data.canvas.y,
                              r: Math.max(40, Math.min(manifest.overviewWidth, manifest.overviewHeight) * 0.08),
                              mode: 'prefer',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/50 text-sky-600 dark:text-sky-300 px-2 py-1 shrink-0"
                        >
                          <Check className="w-3 h-3" />
                          <span>{dict.preferSourceHere}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {sourcePreviewFrame && (
        <SourceLightboxModal
          frame={sourcePreviewFrame.frame}
          fx={sourcePreviewFrame.fx}
          fy={sourcePreviewFrame.fy}
          onClose={() => setSourcePreviewFrame(null)}
        />
      )}
    </div>
  );
};

const SourceLightboxModal: React.FC<{
  frame: FrameRecord;
  fx: number;
  fy: number;
  onClose: () => void;
}> = ({ frame, fx, fy, onClose }) => {
  const url = useBlobUrl(frame.blobKey);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="max-w-3xl w-full rounded-xl border border-slate-700 bg-[#0b1120] text-slate-100 overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between text-sm">
          <span className="font-semibold">
            {frame.name} — ({Math.round(fx)}, {Math.round(fy)}) px
          </span>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 flex items-center justify-center max-h-[75vh] overflow-auto">
          {url && (
            <img
              src={url}
              alt={frame.name}
              className="max-w-full h-auto rounded border border-slate-800"
            />
          )}
        </div>
      </div>
    </div>
  );
};
