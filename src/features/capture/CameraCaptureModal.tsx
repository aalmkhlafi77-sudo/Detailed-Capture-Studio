import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, Play, RefreshCw, RotateCcw, Trash2, VideoOff, X } from 'lucide-react';
import { fmtDims, getDict } from '../../i18n/translations';
import type { CoverageGap, Language } from '../../types/project';

interface Props {
  lang: Language;
  singleShot?: boolean;
  targetGap?: CoverageGap | null;
  overviewWidth?: number;
  overviewHeight?: number;
  onClose: () => void;
  onCaptured: (files: File[]) => void;
}

interface CapturedShot {
  id: string;
  file: File;
  url: string;
  width: number;
  height: number;
}

type ResPreset = '1280x720' | '1920x1080' | '3840x2160';
type StreamStatus = 'initializing' | 'ready' | 'error';

export const CameraCaptureModal: React.FC<Props> = ({
  lang,
  singleShot = false,
  targetGap,
  overviewWidth = 1,
  overviewHeight = 1,
  onClose,
  onCaptured,
}) => {
  const dict = getDict(lang);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionSeqRef = useRef(0);
  const trackedUrlsRef = useRef<Set<string>>(new Set());

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [resPreset, setResPreset] = useState<ResPreset>('1920x1080');
  const [zoomCap, setZoomCap] = useState<{ min: number; max: number; step: number; value: number } | null>(null);
  const [focusModes, setFocusModes] = useState<string[]>([]);
  const [focusLocked, setFocusLocked] = useState(false);

  const [streamStatus, setStreamStatus] = useState<StreamStatus>('initializing');
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [restartTick, setRestartTick] = useState(0);

  // Multi-shot review queue OR singleShot review preview before confirming
  const [shots, setShots] = useState<CapturedShot[]>([]);
  const [reviewShot, setReviewShot] = useState<CapturedShot | null>(null);

  const createTrackedUrl = useCallback((blob: Blob): string => {
    const url = URL.createObjectURL(blob);
    trackedUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeTrackedUrl = useCallback((url?: string | null) => {
    if (!url) return;
    if (trackedUrlsRef.current.has(url)) {
      trackedUrlsRef.current.delete(url);
    }
    URL.revokeObjectURL(url);
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Revoke any remaining tracked Object URLs on unmount (fixes D02 leak)
  useEffect(() => {
    const urls = trackedUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const markReadyIfFrameValid = useCallback(() => {
    const v = videoRef.current;
    if (!v) return false;
    if (v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2) {
      setStreamStatus('ready');
      setPlaybackBlocked(false);
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    let mounted = true;
    const seq = ++sessionSeqRef.current;

    async function acquireStreamWithFallback(): Promise<{ stream: MediaStream; downgraded: boolean }> {
      const [rw, rh] = resPreset.split('x').map(Number);
      const baseDevice = selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : { facingMode: 'environment' as const };
      const attempts: Array<{ constraints: MediaTrackConstraints; downgraded: boolean }> = [
        { constraints: { ...baseDevice, width: { ideal: rw }, height: { ideal: rh } }, downgraded: false },
        ...(resPreset !== '1280x720'
          ? [{ constraints: { ...baseDevice, width: { ideal: 1280 }, height: { ideal: 720 } }, downgraded: true }]
          : []),
        { constraints: { ...baseDevice }, downgraded: true },
        ...(selectedDeviceId ? [] : [{ constraints: {}, downgraded: true }]),
      ];

      let lastErr: unknown = null;
      for (const att of attempts) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: att.constraints, audio: false });
          return { stream, downgraded: att.downgraded };
        } catch (err) {
          lastErr = err;
          const name = err instanceof DOMException ? err.name : '';
          if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') {
            throw err;
          }
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error('Camera failed');
    }

    async function startCamera() {
      stopStream();
      setStreamStatus('initializing');
      setCameraError(null);
      setCaptureError(null);
      setPlaybackBlocked(false);
      setResolutionNote(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        if (mounted && seq === sessionSeqRef.current) {
          setStreamStatus('error');
          setCameraError(dict.cameraNotAvailable);
        }
        return;
      }

      try {
        const { stream, downgraded } = await acquireStreamWithFallback();
        if (!mounted || seq !== sessionSeqRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (downgraded) {
          setResolutionNote(dict.cameraResFallback);
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            if (!mounted || seq !== sessionSeqRef.current) return;
            setStreamStatus('error');
            setCameraError(dict.cameraDisconnected);
          };
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          try {
            await video.play();
          } catch {
            if (mounted && seq === sessionSeqRef.current) {
              setPlaybackBlocked(true);
            }
          }
          if (mounted && seq === sessionSeqRef.current) {
            markReadyIfFrameValid();
          }
        }

        const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (mounted && seq === sessionSeqRef.current) {
          setDevices(list.filter((d) => d.kind === 'videoinput'));
        }

        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            zoom?: { min: number; max: number; step: number };
            focusMode?: string[];
          };
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            const cur = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom ?? caps.zoom.min;
            setZoomCap({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1, value: cur });
          } else {
            setZoomCap(null);
          }
          setFocusModes(Array.isArray(caps.focusMode) ? caps.focusMode : []);
        }
      } catch {
        if (mounted && seq === sessionSeqRef.current) {
          setStreamStatus('error');
          setCameraError(dict.cameraNotAvailable);
        }
      }
    }

    // In singleShot review mode, keep stream paused/off until retake
    if (singleShot && reviewShot) {
      stopStream();
      return () => {
        mounted = false;
      };
    }

    void startCamera();
    return () => {
      mounted = false;
      stopStream();
    };
  }, [
    selectedDeviceId,
    resPreset,
    restartTick,
    singleShot,
    reviewShot,
    dict.cameraNotAvailable,
    dict.cameraDisconnected,
    dict.cameraResFallback,
    markReadyIfFrameValid,
    stopStream,
  ]);

  const applyTrackConstraint = async (advanced: Record<string, unknown>) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      await track.applyConstraints({ advanced: [advanced] } as unknown as MediaTrackConstraints);
    } catch {
      // Hardware rejected constraint silently; UI stays stable
    }
  };

  const handleManualPlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.play();
      setPlaybackBlocked(false);
      markReadyIfFrameValid();
    } catch {
      setPlaybackBlocked(true);
    }
  };

  const handleCapture = async () => {
    if (capturing) return;
    const video = videoRef.current;
    if (!video || streamStatus !== 'ready' || video.videoWidth <= 0 || video.videoHeight <= 0) {
      setCaptureError(dict.cameraCaptureFailed);
      return;
    }

    setCapturing(true);
    setCaptureError(null);
    const c = document.createElement('canvas');
    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      c.width = vw;
      c.height = vh;
      const ctx = c.getContext('2d');
      if (!ctx) {
        setCaptureError(dict.cameraCaptureFailed);
        return;
      }
      ctx.drawImage(video, 0, 0, vw, vh);
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.94));
      if (!blob || blob.size === 0) {
        setCaptureError(dict.cameraCaptureFailed);
        return;
      }

      const fname = `capture_${Date.now()}.jpg`;
      const file = new File([blob], fname, { type: 'image/jpeg' });
      const shot: CapturedShot = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        url: createTrackedUrl(file),
        width: vw,
        height: vh,
      };

      if (singleShot) {
        // Show review confirmation instead of blind immediate close (DC23-A03)
        stopStream();
        setReviewShot(shot);
        return;
      }

      setShots((prev) => [...prev, shot]);
    } catch {
      setCaptureError(dict.cameraCaptureFailed);
    } finally {
      c.width = 0;
      c.height = 0;
      setCapturing(false);
    }
  };

  const clearMultiShots = () => {
    setShots((prev) => {
      prev.forEach((s) => revokeTrackedUrl(s.url));
      return [];
    });
  };

  const handleCloseModal = () => {
    stopStream();
    if (reviewShot) revokeTrackedUrl(reviewShot.url);
    clearMultiShots();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cam-modal-title"
        className="w-full max-w-3xl max-h-[94dvh] rounded-xl border border-slate-700 bg-[#0b1120] text-slate-100 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-4 sm:px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <h2 id="cam-modal-title" className="text-sm sm:text-base font-semibold truncate">
            {singleShot ? dict.cameraOverviewTitle : dict.cameraTitle}
          </h2>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label={dict.cancel}
            className="p-1.5 rounded-lg hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 sm:p-4 space-y-3 sm:space-y-4 overflow-y-auto flex-1 min-h-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {singleShot && reviewShot ? (
            <div className="space-y-3">
              <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black border border-slate-800 flex items-center justify-center">
                <img
                  src={reviewShot.url}
                  alt={reviewShot.file.name}
                  className="w-full h-full object-contain"
                />
                <div
                  dir="ltr"
                  className="pointer-events-none absolute bottom-2 start-2 rounded bg-black/75 px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-200"
                >
                  {fmtDims(reviewShot.width, reviewShot.height)}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    revokeTrackedUrl(reviewShot.url);
                    setReviewShot(null);
                    setCaptureError(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{dict.retakePhoto}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const file = reviewShot.file;
                    stopStream();
                    onCaptured([file]);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{dict.usePhoto}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black border border-slate-800 flex items-center justify-center">
                {cameraError ? (
                  <div className="text-center p-5 space-y-3 max-w-md">
                    <VideoOff className="w-8 h-8 text-slate-500 mx-auto" />
                    <p className="text-xs sm:text-sm text-slate-300">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setRestartTick((n) => n + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-800"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{dict.retakePhoto}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      onLoadedMetadata={() => markReadyIfFrameValid()}
                      onCanPlay={() => markReadyIfFrameValid()}
                      onPlaying={() => markReadyIfFrameValid()}
                      onResize={() => markReadyIfFrameValid()}
                      className="w-full h-full object-contain"
                    />
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                      {Array.from({ length: 9 }).map((_, idx) => (
                        <div key={idx} className="border border-white/10" />
                      ))}
                    </div>
                    {streamStatus === 'initializing' && (
                      <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 text-xs text-slate-200 p-4">
                        {playbackBlocked ? (
                          <button
                            type="button"
                            onClick={() => void handleManualPlay()}
                            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-xs font-semibold text-white"
                          >
                            <Play className="w-4 h-4" />
                            <span>{dict.cameraTapToStart}</span>
                          </button>
                        ) : (
                          <>
                            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                            <span>{dict.cameraInitializing}</span>
                          </>
                        )}
                      </div>
                    )}
                    {targetGap && (
                      <div className="pointer-events-none absolute top-3 start-3 rounded-md bg-black/75 border border-sky-500/40 px-2.5 py-1 text-xs text-sky-200 font-mono tabular-nums">
                        {dict.targetRegion}:{' '}
                        <bdi dir="ltr">
                          ({Math.round((targetGap.cx / overviewWidth) * 100)}%, {Math.round((targetGap.cy / overviewHeight) * 100)}%)
                        </bdi>
                      </div>
                    )}
                  </>
                )}
              </div>

              {captureError && (
                <div role="alert" className="rounded-lg border border-red-800/70 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                  {captureError}
                </div>
              )}

              {resolutionNote && !cameraError && (
                <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-1.5 text-[11px] text-amber-200">
                  {resolutionNote}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {devices.length > 1 && (
                    <select
                      aria-label={dict.switchCamera}
                      value={selectedDeviceId}
                      onChange={(e) => setSelectedDeviceId(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs max-w-[180px]"
                    >
                      {devices.map((d, idx) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `${dict.switchCamera} ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label={dict.resolutionLabel}
                    value={resPreset}
                    onChange={(e) => setResPreset(e.target.value as ResPreset)}
                    dir="ltr"
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums"
                  >
                    <option value="1280x720">1280 × 720</option>
                    <option value="1920x1080">1920 × 1080</option>
                    <option value="3840x2160">3840 × 2160</option>
                  </select>

                  {zoomCap && (
                    <label className="flex items-center gap-2 text-xs text-slate-300 px-1.5">
                      <span>
                        {dict.cameraZoomLabel} <bdi dir="ltr">{zoomCap.value.toFixed(1)}x</bdi>
                      </span>
                      <input
                        type="range"
                        min={zoomCap.min}
                        max={zoomCap.max}
                        step={zoomCap.step}
                        value={zoomCap.value}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setZoomCap({ ...zoomCap, value: val });
                          void applyTrackConstraint({ zoom: val });
                        }}
                        className="w-20 sm:w-24 accent-sky-500"
                      />
                    </label>
                  )}

                  {focusModes.includes('manual') && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !focusLocked;
                        setFocusLocked(next);
                        void applyTrackConstraint({ focusMode: next ? 'manual' : 'continuous' });
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                        focusLocked ? 'border-sky-500 bg-sky-500/20 text-sky-200' : 'border-slate-700 text-slate-300'
                      }`}
                    >
                      {focusLocked ? dict.afLocked : dict.afContinuous}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={streamStatus !== 'ready' || capturing || !!cameraError}
                  onClick={() => void handleCapture()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] disabled:opacity-40 px-4 py-2 text-sm font-semibold text-white shrink-0"
                >
                  {capturing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  <span>{dict.captureFrame}</span>
                </button>
              </div>

              <p className="text-xs text-slate-400">
                {singleShot ? dict.cameraOverviewHint : dict.cameraCloseupHint}
              </p>

              {!singleShot && shots.length > 0 && (
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex items-center gap-3 overflow-x-auto pb-1">
                    {shots.map((s) => (
                      <div key={s.id} className="relative shrink-0 w-24 h-16 rounded border border-slate-700 overflow-hidden bg-slate-900">
                        <img src={s.url} alt={s.file.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`${dict.removeFrame} ${s.file.name}`}
                          onClick={() => {
                            revokeTrackedUrl(s.url);
                            setShots((prev) => prev.filter((x) => x.id !== s.id));
                          }}
                          className="absolute top-1 end-1 p-0.5 rounded bg-black/75 text-red-300 hover:text-red-200"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={clearMultiShots}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{dict.clearPoints}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const files = shots.map((s) => s.file);
                        stopStream();
                        clearMultiShots();
                        onCaptured(files);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {dict.finishAddFrames} ({shots.length})
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
