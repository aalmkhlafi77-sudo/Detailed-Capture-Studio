import type { Language } from '../../../types/project';
export type { Language };

export interface RelativeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SlotShape = 'rect' | 'circle' | 'polygon';
export type SlotRole = 'hero' | 'thumb' | 'swatch' | 'floating' | 'circle' | 'triangle' | 'banner';

export interface ImageTransformState {
  fitMode: 'cover' | 'contain';
  zoom: number;
  panX: number;
  panY: number;
  rotation: number; // 0, 90, 180, 270
  flipX: boolean;
  flipY: boolean;
}

export interface ImageSlotRecord {
  slotId: string;
  role: SlotRole;
  shape: SlotShape;
  points?: Array<[number, number]> | null;
  rect: RelativeRect;
  opacity: number;
  cardRotation: number;
  assetId: string | null;
  fileName: string;
  naturalWidth: number;
  naturalHeight: number;
  mimeType: string;
  transform: ImageTransformState;
}

export type TextFieldType = 'title' | 'description' | 'code' | 'size' | 'material' | 'color' | 'price' | 'notes' | 'free';

export interface TextElementRecord {
  id: string;
  fieldType: TextFieldType;
  labelAr: string;
  labelEn: string;
  text: string;
  rect: RelativeRect;
  fontSize: number;
  color: string;
  bgColor: string;
  savedBgColor?: string;
  padding: number;
  fontWeight: 'normal' | 'bold';
  align: 'left' | 'center' | 'right';
  visible: boolean;
}

export type SwatchShape = 'circle' | 'rounded' | 'square';

export interface SwatchItem {
  id: string;
  color: string;
  label: string;
}

export interface SwatchBarConfig {
  enabled: boolean;
  shape: SwatchShape;
  size: number;
  gap: number;
  borderWidth: number;
  borderColor: string;
  showLabels: boolean;
  rect: RelativeRect;
  items: SwatchItem[];
}

export interface LayoutSettings {
  margin: number;
  gap: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  shadowBlur: number;
  emptySlotMode: 'transparent' | 'framed';
  emptySlotColor: string;
  emptySlotBorderColor: string;
  bgType: 'solid' | 'gradient' | 'transparent';
  bgColor: string;
  bgGradientEnd: string;
  bgOverlayOpacity: number;
  textCardBg: string;
}

export type EntranceAnimationType = 'none' | 'slideUp' | 'zoomIn' | 'fadeIn';
export type VideoContainerPreference = 'auto' | 'mp4' | 'webm';

export interface ExportSettings {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  scale: number;
  quality: number;
  filename: string;
  videoDurationSec?: number;
  videoSpeed?: number;
  videoEntrance?: EntranceAnimationType;
  videoContainer?: VideoContainerPreference;
}

export interface TemplateProjectRecord {
  schemaVersion: number;
  projectId: string;
  name: string;
  projectType: 'template-composer';
  templateId: string;
  bgVideoAssetId: string | null;
  bgVideoName: string;
  canvas: {
    ratio: string;
    width: number;
    height: number;
  };
  slots: ImageSlotRecord[];
  textElements: TextElementRecord[];
  swatchBar: SwatchBarConfig;
  layoutSettings: LayoutSettings;
  exportSettings: ExportSettings;
  updatedAt: string;
}

export interface CustomTemplateSlotPreset {
  slotId: string;
  role: SlotRole | string;
  shape?: SlotShape;
  points?: Array<[number, number]> | null;
  rect: RelativeRect;
  opacity?: number;
  cardRotation?: number;
}

export interface CustomTemplateRecord {
  id: string;
  name: string;
  ratio: string;
  slots: CustomTemplateSlotPreset[];
  textElements: TextElementRecord[];
  swatchBar?: SwatchBarConfig;
  layoutSettings: LayoutSettings;
  createdAt: string;
}

export interface AssetRecord {
  assetId: string;
  projectId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  kind?: 'image' | 'video';
}
