import type { Language } from '../../../types/project';
export type { Language };

export interface RelativeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
  role: 'hero' | 'thumb' | 'swatch';
  rect: RelativeRect;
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
  padding: number;
  fontWeight: 'normal' | 'bold';
  align: 'left' | 'center' | 'right';
  visible: boolean;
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
  textCardBg: string;
}

export interface ExportSettings {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  scale: number;
  quality: number;
  filename: string;
}

export interface TemplateProjectRecord {
  schemaVersion: number;
  projectId: string;
  name: string;
  projectType: 'template-composer';
  templateId: string;
  canvas: {
    ratio: string;
    width: number;
    height: number;
  };
  slots: ImageSlotRecord[];
  textElements: TextElementRecord[];
  layoutSettings: LayoutSettings;
  exportSettings: ExportSettings;
  updatedAt: string;
}

export interface CustomTemplateRecord {
  id: string;
  name: string;
  ratio: string;
  slots: Array<{ slotId: string; role: string; rect: RelativeRect }>;
  textElements: TextElementRecord[];
  layoutSettings: LayoutSettings;
  createdAt: string;
}

export interface AssetRecord {
  assetId: string;
  projectId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
}
