import React, { useRef, useState } from 'react';
import { Camera, FolderOpen, ImagePlus, X } from 'lucide-react';
import { CameraCaptureModal } from '../../capture/CameraCaptureModal';
import type { Language } from '../../../types/project';

interface SlotSourceModalProps {
  open: boolean;
  lang: Language;
  projectAssets: Array<{ assetId: string; objectUrl: string; fileName: string }>;
  onClose: () => void;
  onFilePicked: (file: File) => void;
  onSelectExistingAsset: (assetId: string) => void;
}

export const SlotSourceModal: React.FC<SlotSourceModalProps> = ({
  open,
  lang,
  projectAssets,
  onClose,
  onFilePicked,
  onSelectExistingAsset,
}) => {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [showAssetsPicker, setShowAssetsPicker] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const isAr = lang === 'ar';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-4 shadow-elevated overflow-hidden"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <h3 className="font-display text-base font-bold text-[hsl(var(--card-foreground))]">
            {isAr ? 'إضافة صورة للخانة' : 'Add Image to Slot'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            className="w-full btn-secondary py-3 px-4 flex items-center justify-start gap-3 text-sm font-semibold"
          >
            <Camera className="w-5 h-5 text-[hsl(var(--primary))]" />
            <span>{isAr ? 'التقاط بالكاميرا' : 'Capture with Camera'}</span>
          </button>

          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="w-full btn-secondary py-3 px-4 flex items-center justify-start gap-3 text-sm font-semibold"
          >
            <ImagePlus className="w-5 h-5 text-[hsl(var(--accent))]" />
            <span>{isAr ? 'رفع من الجهاز' : 'Upload from Device'}</span>
          </button>
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                onFilePicked(file);
                onClose();
              }
            }}
          />

          <button
            type="button"
            onClick={() => setShowAssetsPicker(!showAssetsPicker)}
            className="w-full btn-secondary py-3 px-4 flex items-center justify-start gap-3 text-sm font-semibold"
          >
            <FolderOpen className="w-5 h-5 text-[hsl(var(--secondary))]" />
            <span>{isAr ? 'اختيار صورة من المشروع الحالي' : 'Choose from Project Media'}</span>
          </button>

          {showAssetsPicker && (
            <div className="max-h-48 overflow-y-auto p-2 rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.5)]">
              {projectAssets.length === 0 ? (
                <p className="text-xs text-[hsl(var(--muted-foreground))] text-center py-4">
                  {isAr ? 'لا توجد صور مرفوعة في هذا المشروع بعد.' : 'No project media yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {projectAssets.map((a) => (
                    <button
                      key={a.assetId}
                      type="button"
                      onClick={() => {
                        onSelectExistingAsset(a.assetId);
                        onClose();
                      }}
                      className="aspect-square rounded-xl overflow-hidden border border-[hsl(var(--border))] hover:border-[hsl(var(--primary))] transition-colors"
                    >
                      <img src={a.objectUrl} alt={a.fileName} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pt-2 flex justify-end">
          <button type="button" onClick={onClose} className="btn-secondary px-5 py-2 text-sm">
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
        </div>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          lang={lang}
          singleShot
          onClose={() => setCameraOpen(false)}
          onCaptured={(files: File[]) => {
            setCameraOpen(false);
            if (files[0]) {
              onFilePicked(files[0]);
              onClose();
            }
          }}
        />
      )}
    </div>
  );
};
