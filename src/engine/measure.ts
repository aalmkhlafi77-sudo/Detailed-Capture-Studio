// Calibrated measurement and 1-sigma uncertainty propagation ported from core/src/export.cpp::measure().
import type { CalibrationRef, FrameRecord } from '../types/project';

export interface MeasureOutput {
  canvasPx: number;
  calibrated: boolean;
  value?: number;
  unit?: 'mm' | 'cm' | 'm';
  sigma?: number;
  relativeSigma?: number;
}

export function computeMeasurement(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  calibration?: CalibrationRef,
  frames: readonly FrameRecord[] = []
): MeasureOutput {
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (!calibration || calibration.length <= 0) {
    return { canvasPx: d, calibrated: false };
  }
  const rd = Math.hypot(calibration.x2 - calibration.x1, calibration.y2 - calibration.y1);
  if (rd <= 1) {
    return { canvasPx: d, calibrated: false };
  }

  const len = calibration.length;
  const lenSigma = calibration.lengthSigma ?? 0;
  const ep = calibration.endpointSigmaPx ?? 1.5;

  let acc = 0;
  let n = 0;
  for (const f of frames) {
    if (f.role === 'closeup' && f.reg?.rmsPx !== undefined && Number.isFinite(f.reg.rmsPx)) {
      acc += f.reg.rmsPx;
      n++;
    }
  }
  const reg = n > 0 ? Math.max(0.5, acc / n) : 0.5;
  const e2 = ep * ep + reg * reg;
  const value = (d * len) / rd;
  const rel = Math.sqrt(
    (lenSigma / len) ** 2 +
      (2 * e2) / (rd * rd) +
      (2 * e2) / Math.max(1.0, d * d)
  );

  return {
    canvasPx: d,
    calibrated: true,
    value,
    unit: calibration.unit,
    sigma: value * rel,
    relativeSigma: rel,
  };
}
