import React from 'react';
import { Layers, Sparkles, X } from 'lucide-react';
import { getDict } from '../../i18n/translations';
import type { Language } from '../../types/project';

interface NewProjectChooserDialogProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onSelectCapture: () => void;
  onSelectTemplate: () => void;
}

export const NewProjectChooserDialog: React.FC<NewProjectChooserDialogProps> = ({
  open,
  lang,
  onClose,
  onSelectCapture,
  onSelectTemplate,
}) => {
  const dict = getDict(lang);
  const isAr = lang === 'ar';

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-5 shadow-elevated overflow-hidden"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
          <h2 className="font-display text-lg font-bold gradient-text">
            {dict.selectProjectType}
          </h2>
          <button type="button" onClick={onClose} aria-label={dict.cancel} className="w-8 h-8 icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={onSelectCapture}
            className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] hover:bg-[hsla(var(--primary),0.12)] hover:border-[hsl(var(--primary))] p-5 text-start transition-all cursor-pointer flex flex-col justify-between gap-4 group"
          >
            <div className="w-12 h-12 rounded-full gradient-bg text-white flex items-center justify-center shadow-glow">
              <Layers className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display font-bold text-sm text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--primary))]">
                {isAr ? 'تصوير فائق التفاصيل' : 'Detailed Capture Studio'}
              </h3>
              <p className="text-xs text-[hsl(var(--muted-foreground))] leading-relaxed">
                {dict.chooseDetailedCapture}
              </p>
            </div>
            <span className="text-xs font-semibold text-[hsl(var(--primary))]">
              {isAr ? 'ابدأ المشروع ←' : 'Start Studio →'}
            </span>
          </button>

          <button
            type="button"
            onClick={onSelectTemplate}
            className="rounded-2xl border border-[hsl(var(--border))] bg-[hsla(var(--muted),0.4)] hover:bg-[hsla(var(--accent),0.12)] hover:border-[hsl(var(--accent))] p-5 text-start transition-all cursor-pointer flex flex-col justify-between gap-4 group"
          >
            <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-[hsl(var(--accent))] to-[hsl(var(--primary))] text-white flex items-center justify-center shadow-glow">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display font-bold text-sm text-[hsl(var(--card-foreground))] group-hover:text-[hsl(var(--accent))]">
                {isAr ? 'مصمم القوالب الاحترافي' : 'Template Composer'}
              </h3>
              <p className="text-xs text-[hsl(var(--muted-foreground))] leading-relaxed">
                {dict.chooseTemplateComposer}
              </p>
            </div>
            <span className="text-xs font-semibold text-[hsl(var(--accent))]">
              {isAr ? 'ابدأ التصميم ←' : 'Start Composer →'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
