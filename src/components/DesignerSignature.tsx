import React from 'react';
import { ExternalLink, PenTool } from 'lucide-react';

const DESIGNER_URL = 'https://almkhlafi.carpetbazar.org/';

/** A semantic, keyboard-operable link; never baked into exported photos. */
export const DesignerSignature: React.FC = () => (
  <footer
    data-testid="designer-signature"
    className="relative z-10 shrink-0 border-t border-[hsla(var(--border),0.45)] bg-[hsla(var(--card),0.56)] px-3 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] text-center backdrop-blur-sm"
  >
    <a
      href={DESIGNER_URL}
      target="_blank"
      rel="noopener noreferrer"
      dir="rtl"
      aria-label="تصميم عبدالله المخلافي — فتح الصفحة الشخصية"
      className="group mx-auto inline-flex min-h-6 max-w-full items-center justify-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-medium text-[hsl(var(--muted-foreground))] transition-colors hover:text-[hsl(var(--foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))] sm:gap-2 sm:text-xs"
    >
      <PenTool aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#d6a35d] transition-transform group-hover:-rotate-12" />
      <span className="truncate whitespace-nowrap">
        تصميم عبدالله المخلافي <bdi dir="ltr">© 2026</bdi>
      </span>
      <span className="hidden h-3 w-px shrink-0 bg-gradient-to-b from-[#c056d8] to-[#e58b73] sm:block" aria-hidden="true" />
      <span dir="ltr" className="hidden whitespace-nowrap text-[10px] text-[hsl(var(--muted-foreground))] group-hover:text-[#d6a35d] sm:inline">
        almkhlafi.carpetbazar.org
      </span>
      <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0 opacity-70 group-hover:opacity-100" />
    </a>
  </footer>
);
