import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, Trash2, VideoOff, X } from 'lucide-react';
import { getDict } from '../../i18n/translations';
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

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [resPreset, setResPreset] = useState<'1280x720' | '1920x1080' | '3840x2160'>('1920x1080');
  const [zoomCap, setZoomCap] = useState<{ min: number; max: number; step: number; value: number } | null>(null);
  const [focusModes, setFocusModes] = useState<string[]>([]);
  const [focusLocked, setFocusLocked] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [shots, setShots] = useState<CapturedShot[]>([]);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;
    async function startCamera() {
      stopStream();
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(dict.cameraNotAvailable);
        return;
      }
      const [rw, rh] = resPreset.split('x').map(Number);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: selectedDeviceId ? { exact: selectedDeviceId } : undefined,
            facingMode: selectedDeviceId ? undefined : 'environment',
            width: { ideal: rw },
            height: { ideal: rh },
          },
          audio: false,
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }

        const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (mounted) {
          setDevices(list.filter((d) => d.kind === 'videoinput'));
        }

        const track = stream.getVideoTracks()[0];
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
        if (mounted) setCameraError(dict.cameraNotAvailable);
      }
    }
    void startCamera();
    return () => {
      mounted = false;
      stopStream();
    };
  }, [selectedDeviceId, resPreset, dict.cameraNotAvailable]);

  useEffect(() => {
    return () => {
      shots.forEach((s) => URL.revokeObjectURL(s.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyTrackConstraint = async (advanced: Record<string, unknown>) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      await track.applyConstraints({ advanced: [advanced] } as unknown as MediaTrackConstraints);
    } catch {
      // Hardware rejected constraint silently; UI remains safe
    }
  };

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.94));
    c.width = 0;
    c.height = 0;
    if (!blob) return;

    const fname = `capture_${Date.now()}.jpg`;
    const file = new File([blob], fname, { type: 'image/jpeg' });
    if (singleShot) {
      stopStream();
      onCaptured([file]);
      return;
    }

    setShots((prev) => [
      ...prev,
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        file,
        url: URL.createObjectURL(file),
        width: video.videoWidth,
        height: video.videoHeight,
      },
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cam-modal-title"
        className="w-full max-w-3xl rounded-xl border border-slate-700 bg-[#0b1120] text-slate-100 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
          <h2 id="cam-modal-title" className="text-base font-semibold">
            {dict.cameraTitle}
          </h2>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label={dict.cancel}
            className="p-1.5 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black border border-slate-800 flex items-center justify-center">
            {cameraError ? (
              <div className="text-center p-6 space-y-2 max-w-md">
                <VideoOff className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm text-slate-300">{cameraError}</p>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-contain"
                />
                {/* Rule-of-thirds & framing guide overlay */}
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/10" />
                  ))}
                </div>
                {targetGap && (
                  <div className="pointer-events-none absolute top-3 start-3 rounded-md bg-black/75 border border-sky-500/40 px-2.5 py-1 text-xs text-sky-200 font-mono tabular-nums">
                    Target region: ({Math.round((targetGap.cx / overviewWidth) * 100)}%, {Math.round((targetGap.cy / overviewHeight) * 100)}%)
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {devices.length > 1 && (
                <select
                  aria-label={dict.switchCamera}
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  {devices.map((d, idx) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label={dict.resolutionLabel}
                value={resPreset}
                onChange={(e) => setResPreset(e.target.value as '1280x720' | '1920x1080' | '3840x2160')}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              >
                <option value="1280x720">1280 × 720</option>
                <option value="1920x1080">1920 × 1080</option>
                <option value="3840x2160">3840 × 2160</option>
              </select>

              {zoomCap && (
                <label className="flex items-center gap-2 text-xs text-slate-300 px-2">
                  <span>Zoom {zoomCap.value.toFixed(1)}x</span>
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
                    className="w-24 accent-sky-500"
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
                  {focusLocked ? 'AF Locked' : 'Continuous AF'}
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!!cameraError}
              onClick={() => void handleCapture()}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-4 py-2 text-sm font-semibold text-white"
            >
              <Camera className="w-4 h-4" />
              <span>{dict.captureFrame}</span>
            </button>
          </div>

          <p className="text-xs text-slate-400">
            {lang === 'ar'
              ? 'حافظ على تداخل 20-35% بين اللقطات القريبة وتجنب الوهج الساطع والاهتزاز.'
              : 'Keep 20–35% overlap between adjacent close-ups, hold steady, and avoid specular glare.'}
          </p>

          {!singleShot && shots.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-3">
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {shots.map((s) => (
                  <div key={s.id} className="relative shrink-0 w-24 h-16 rounded border border-slate-700 overflow-hidden bg-slate-900">
                    <img src={s.url} alt={s.file.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      aria-label={`Remove ${s.file.name}`}
                      onClick={() => {
                        URL.revokeObjectURL(s.url);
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
                  onClick={() => setShots([])}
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
                    onCaptured(files);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{dict.finishAddFrames} ({shots.length})</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
