export type Language = 'en' | 'ar';
export type ThemeMode = 'dark' | 'light';

export type ProjectCategory =
  | 'carpet'
  | 'textiles'
  | 'paintings'
  | 'documents'
  | 'maps'
  | 'flat_products'
  | 'surfaces'
  | 'custom';

export type FrameStatus =
  | 'pending'
  | 'processing'
  | 'verified'
  | 'uncertain'
  | 'rejected'
  | 'manual';

export type PerformancePreset = 'low_memory' | 'balanced' | 'high_performance';
export type MeasureUnit = 'px' | 'mm' | 'cm' | 'm';

export interface ExifTelemetry {
  make?: string;
  model?: string;
  lens?: string;
  focalLength?: number;
  focalLength35?: number;
  fNumber?: number;
  exposureTime?: string;
  iso?: number;
  dateTime?: string;
}

export interface ImageMeta {
  format: 'jpeg' | 'png' | 'webp' | 'tiff' | 'heic' | 'unknown';
  mime: string;
  fileSize: number;
  storedW: number;
  storedH: number;
  width: number;   // oriented width
  height: number;  // oriented height
  bitDepth: number;
  orientation: number; // 1..8
  colorSpace: 'sRGB' | 'Display P3' | 'Adobe RGB' | 'unknown';
  hasIcc: boolean;
  truncated: boolean;
  exif: ExifTelemetry;
}

export interface FrameQuality {
  gw: number;
  gh: number;
  sigmaMap: number[];
  sharpSigma: number;   // median blur sigma in native px (-1 if unmeasurable)
  bestSigma: number;    // 10th percentile blur sigma
  texturedFrac: number; // fraction of cells with measurable texture
  clipHi: number;       // 0..1 fraction near 255
  clipLo: number;       // 0..1 fraction near 0
  meanLuma: number;     // 0..1
  glareFrac: number;    // largest contiguous blown-out region fraction
  noise: number;        // Immerkaer noise estimate
}

export interface ManualPair {
  id: string;
  fx: number; // closeup oriented px
  fy: number;
  ox: number; // overview oriented px
  oy: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface FrameRegistration {
  status: FrameStatus;
  H?: number[];         // 9-element row-major homography: frame oriented px -> overview canvas px
  Halt?: number[];      // alternative placement if repetitive/ambiguous
  k1?: number;
  via?: string;         // 'overview' | 'overview(landmark)' | 'chain' | 'chain+overview' | 'manual' | 'manual+refine' | 'forced'
  scale?: number;       // frame px per canvas px
  effGain?: number;     // sampling gain adjusted by blur sigma ratio
  zncc?: number;        // median dense ZNCC (-1..1)
  texturedFrac?: number;
  exposureRatio?: number;
  maskedFrac?: number;
  maskW?: number;
  maskH?: number;
  maskBits?: string;
  nMatches?: number;
  nInliers?: number;
  rmsPx?: number;
  hullFrac?: number;
  ambiguous?: boolean;
  planarRatio?: number;
  nEpipolar?: number;
  reasons: string[];    // machine reason codes
  warnings: string[];   // machine warning codes
  footprint?: Point2D[]; // 4 overview corners TL, TR, BR, BL
}

export interface FrameRecord {
  id: string;
  role: 'overview' | 'closeup';
  name: string;
  addedAt: string;
  blobKey: string;      // OPFS/IDB key to unmodified original file
  thumbKey?: string;
  meta: ImageMeta;
  quality?: FrameQuality;
  included: boolean;
  removed?: boolean;
  forceAccept?: boolean;
  manualPoints: ManualPair[];
  hint?: { x: number; y: number; w: number; h: number };
  reg?: FrameRegistration;
}

export interface CoverageGap {
  x: number;
  y: number;
  w: number;
  h: number;
  areaFrac: number;
  cx: number;
  cy: number;
  suggestSize: number;
}

export interface CoverageReport {
  gridW: number;
  gridH: number;
  cellPx: number;
  coveredFrac: number;     // fraction of overview area with effective detail gain >= 1.5x
  meanGain: number;
  medianGainCovered: number;
  p80GainCovered: number;
  maxGain: number;
  ge15: number;
  ge20: number;
  ge30: number;
  ge40: number;
  gaps: CoverageGap[];
  gainGrid: number[];      // row-major gridW * gridH floats
  sourceGrid: number[];    // row-major frame index (-1 = overview)
  updatedAt: string;
}

export interface ColorEdits {
  exposure: number;    // -2..2 EV
  contrast: number;    // -0.5..0.5
  saturation: number;  // -1..1
  temperature: number; // -0.5..0.5
  tint: number;        // -0.5..0.5
  highlights: number;  // -1..1
  shadows: number;     // -1..1
}

export interface CropRect {
  x: number; // 0..1
  y: number;
  w: number;
  h: number;
}

export interface SourceOverride {
  id: string;
  frameId: string; // 'overview' or closeup frame ID
  x: number;       // overview px
  y: number;
  r: number;       // overview px radius
  mode: 'prefer' | 'exclude';
}

export interface ProjectEdits {
  rot90: number;      // 0..3
  flipH: boolean;
  flipV: boolean;
  angle: number;      // -15..15 degrees straighten
  crop?: CropRect;
  perspective?: [number, number][]; // 4 normalized points TL, TR, BR, BL
  color: ColorEdits;
  overrides: SourceOverride[];
}

export interface CalibrationRef {
  x1: number; // overview px
  y1: number;
  x2: number;
  y2: number;
  length: number;
  unit: 'mm' | 'cm' | 'm';
  lengthSigma?: number;
  endpointSigmaPx?: number;
}

export interface MeasurementItem {
  id: string;
  label: string;
  note?: string;
  x1: number; // overview px
  y1: number;
  x2: number;
  y2: number;
  createdAt: string;
}

export interface FusionTileProvenance {
  frameId: string;
  fraction: number;
}

export interface FusionManifest {
  runId: string;
  createdAt: string;
  width: number;
  height: number;
  overviewWidth: number;
  overviewHeight: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  tileSize: number;
  maxLevel: number;
  tileFormat: 'png' | 'jpeg' | 'webp';
  seamScale: number;
  seamW: number;
  seamH: number;
  labelGrid: number[]; // seamW * seamH frame indices (0 = overview, 1..N = accepted frames)
  detailGrid: number[]; // seamW * seamH effective detail gain
  frames: Array<{
    label: number;
    id: string;
    name: string;
    H: number[];
    k1: number;
    width: number;
    height: number;
    areaFrac: number;
    scale: number;
    sharpSigma: number;
  }>;
  provenance: Record<string, FusionTileProvenance[]>; // key: "level/col_row" or "col_row" at maxLevel
  stats: {
    outputMP: number;
    overviewMP: number;
    estimatedDetailMP: number;
    closeupAreaFrac: number;
    framesUsed: number;
    blocksTotal: number;
    elapsedMs: number;
    engine: string;
  };
  inputHash: string;
  stale: boolean;
}

export interface FusionSettings {
  preset: PerformancePreset;
  tileSize: 256 | 512 | 1024;
  concurrency: number;
  maxScale: number;
  maxOutputMP: number;
  previewQuality: 'standard' | 'high';
}

export type ProjectStatus = 'draft' | 'registered' | 'fused' | 'processing' | 'error';

export type WorkflowMode = 'guided' | 'advanced';
export type WorkflowStageId = 'overview' | 'capture' | 'register' | 'coverage' | 'fuse' | 'edit' | 'export';

export interface ProjectWorkflowState {
  mode: WorkflowMode;
  activeStage: WorkflowStageId;
  coverageAccepted?: boolean;
  coverageAcceptedAt?: string;
  coverageReportStamp?: string;
  reviewVisited?: boolean;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  category: ProjectCategory;
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;
  frames: FrameRecord[];
  coverage?: CoverageReport;
  result?: FusionManifest;
  edits: ProjectEdits;
  calibration?: CalibrationRef;
  measurements: MeasurementItem[];
  referencePoints: Array<{ id: string; x: number; y: number; label: string }>;
  settings: FusionSettings;
  storageBytes: number;
  planaritySuspect?: boolean;
  lastError?: string;
  workflow?: ProjectWorkflowState;
}

export interface AppSettings {
  language: Language;
  theme: ThemeMode;
  defaultPreset: PerformancePreset;
  defaultTileSize: 256 | 512 | 1024;
  previewQuality: 'standard' | 'high';
  autosave: boolean;
  defaultExportFormat: 'png' | 'jpeg' | 'webp' | 'tiff';
  defaultExportQuality: number;
  defaultUnit: MeasureUnit;
  stripExifOnExport: boolean;
}

export interface SaveState {
  status: 'saved' | 'saving' | 'unsaved' | 'error';
  lastSavedAt?: string;
  error?: string;
}

export interface WorkerProgress {
  stage: string;
  stageIndex: number; // 1..9
  totalStages: number;
  fraction: number; // 0..1
  detail?: string;
}
