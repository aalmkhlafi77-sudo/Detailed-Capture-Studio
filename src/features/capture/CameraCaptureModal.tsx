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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cam-modal-title"
        className="w-full max-w-3xl max-h-[94dvh] rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--card-foreground))] shadow-elevated overflow-hidden flex flex-col"
      >
        <div className="px-5 sm:px-6 py-3.5 border-b border-[hsl(var(--border))] flex items-center justify-between gap-4 shrink-0">
          <h2 id="cam-modal-title" className="text-sm sm:text-base font-display font-bold truncate gradient-text">
            {singleShot ? dict.cameraOverviewTitle : dict.cameraTitle}
          </h2>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label={dict.cancel}
            className="icon-btn w-8 h-8 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto flex-1 min-h-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {singleShot && reviewShot ? (
            <div className="space-y-3.5">
              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0a0710] border border-[hsl(var(--border))] flex items-center justify-center">
                <img
                  src={reviewShot.url}
                  alt={reviewShot.file.name}
                  className="w-full h-full object-contain"
                />
                <div
                  dir="ltr"
                  className="pointer-events-none absolute bottom-2.5 start-2.5 rounded-full bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-mono tabular-nums text-white"
                >
                  {fmtDims(reviewShot.width, reviewShot.height)}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    revokeTrackedUrl(reviewShot.url);
                    setReviewShot(null);
                    setCaptureError(null);
                  }}
                  className="btn-secondary px-4 py-2 text-xs"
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
                  className="btn-primary px-5 py-2 text-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{dict.usePhoto}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0a0710] border border-[hsl(var(--border))] flex items-center justify-center">
                {cameraError ? (
                  <div className="text-center p-5 space-y-3 max-w-md">
                    <VideoOff className="w-8 h-8 text-white/50 mx-auto" />
                    <p className="text-xs sm:text-sm text-white/85">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setRestartTick((n) => n + 1)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-white px-4 py-1.5 text-xs font-semibold transition-colors"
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
                      <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center gap-2 text-xs text-white p-4">
                        {playbackBlocked ? (
                          <button
                            type="button"
                            onClick={() => void handleManualPlay()}
                            className="btn-primary px-5 py-2 text-xs"
                          >
                            <Play className="w-4 h-4" />
                            <span>{dict.cameraTapToStart}</span>
                          </button>
                        ) : (
                          <>
                            <Loader2 className="w-6 h-6 animate-spin text-[hsl(var(--primary))]" />
                            <span>{dict.cameraInitializing}</span>
                          </>
                        )}
                      </div>
                    )}
                    {targetGap && (
                      <div className="pointer-events-none absolute top-3 start-3 rounded-full bg-black/75 border border-[hsla(var(--primary),0.6)] px-3 py-1 text-xs text-white font-mono tabular-nums">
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
                <div role="alert" className="rounded-2xl border border-rose-400/50 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-300">
                  {captureError}
                </div>
              )}

              {resolutionNote && !cameraError && (
                <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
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
                      className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 text-xs max-w-[180px] focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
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
                    className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--foreground))] px-3 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:border-[hsl(var(--primary))] focus:ring-2 focus:ring-[hsla(var(--primary),0.25)]"
                  >
                    <option value="1280x720">1280 × 720</option>
                    <option value="1920x1080">1920 × 1080</option>
                    <option value="3840x2160">3840 × 2160</option>
                  </select>

                  {zoomCap && (
                    <label className="flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))] px-1.5">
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
                        className="w-20 sm:w-24 accent-[hsl(var(--primary))]"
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
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        focusLocked
                          ? 'border-[hsl(var(--primary))] bg-[hsla(var(--primary),0.15)] text-[hsl(var(--primary))]'
                          : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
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
                  className="btn-primary px-5 py-2 text-sm shrink-0"
                >
                  {capturing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  <span>{dict.captureFrame}</span>
                </button>
              </div>

              <p className="text-xs text-[hsl(var(--muted-foreground))]">
                {singleShot ? dict.cameraOverviewHint : dict.cameraCloseupHint}
              </p>

              {!singleShot && shots.length > 0 && (
                <div className="pt-3.5 border-t border-[hsl(var(--border))] space-y-3">
                  <div className="flex items-center gap-3 overflow-x-auto pb-1">
                    {shots.map((s) => (
                      <div key={s.id} className="relative shrink-0 w-24 h-16 rounded-xl border border-[hsl(var(--border))] overflow-hidden bg-[#0a0710]">
                        <img src={s.url} alt={s.file.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`${dict.removeFrame} ${s.file.name}`}
                          onClick={() => {
                            revokeTrackedUrl(s.url);
                            setShots((prev) => prev.filter((x) => x.id !== s.id));
                          }}
                          className="absolute top-1 end-1 p-1 rounded-full bg-black/75 text-rose-300 hover:text-rose-200"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={clearMultiShots}
                      className="btn-secondary px-3.5 py-1.5 text-xs"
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
                      className="btn-primary px-4 py-1.5 text-xs"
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
