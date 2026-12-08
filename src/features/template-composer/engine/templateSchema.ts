import type { ExportSettings, ImageTransformState, LayoutSettings } from '../types/template';

export const SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 35 * 1024 * 1024; // 35 MB safety cap

export const DEFAULT_TRANSFORM = (): ImageTransformState => ({
  fitMode: 'cover',
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
});

export const DEFAULT_LAYOUT_SETTINGS = (): LayoutSettings => ({
  margin: 0.035,
  gap: 0.018,
  borderRadius: 12,
  borderWidth: 0,
  borderColor: '#ffffff',
  shadowBlur: 0,
  emptySlotMode: 'transparent',
  emptySlotColor: 'rgba(139, 92, 246, 0.12)',
  emptySlotBorderColor: 'rgba(139, 92, 246, 0.45)',
  bgType: 'solid',
  bgColor: '#ffffff',
  bgGradientEnd: '#f1ecf9',
  textCardBg: 'rgba(245, 243, 252, 0.92)',
});

export const DEFAULT_EXPORT_SETTINGS = (): ExportSettings => ({
  mimeType: 'image/png',
  scale: 1,
  quality: 0.92,
  filename: 'magic-studio-template',
});

export const RATIO_PRESETS = [
  { group: 'catSquare', items: [{ id: '1:1', label: '1:1', w: 1080, h: 1080 }] },
  {
    group: 'catPortrait',
    items: [
      { id: '2:3', label: '2:3', w: 1000, h: 1500 },
      { id: '3:4', label: '3:4', w: 1080, h: 1440 },
      { id: '3:5', label: '3:5', w: 1080, h: 1800 },
      { id: '4:5', label: '4:5', w: 1080, h: 1350 },
    ],
  },
  {
    group: 'catLandscape',
    items: [
      { id: '3:2', label: '3:2', w: 1500, h: 1000 },
      { id: '4:3', label: '4:3', w: 1440, h: 1080 },
      { id: '5:3', label: '5:3', w: 1500, h: 900 },
      { id: '5:4', label: '5:4', w: 1350, h: 1080 },
      { id: '16:9', label: '16:9', w: 1920, h: 1080 },
      { id: '16:10', label: '16:10', w: 1600, h: 1000 },
    ],
  },
  {
    group: 'catQuick',
    items: [
      { id: '1080x1080', label: '1080×1080', w: 1080, h: 1080 },
      { id: '1080x1350', label: '1080×1350', w: 1080, h: 1350 },
      { id: '1080x1920', label: '1080×1920', w: 1080, h: 1920 },
      { id: '1920x1080', label: '1920×1080', w: 1920, h: 1080 },
      { id: '1600x1200', label: '1600×1200', w: 1600, h: 1200 },
      { id: '2048x2048', label: '2048×2048', w: 2048, h: 2048 },
    ],
  },
];
