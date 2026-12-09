import React from 'react';

/** Approved Magic Studio identity: frameless portrait + Arabic/English wordmark. */
export const BrandLogo: React.FC = () => (
  <span data-testid="brand-logo" dir="rtl" className="inline-flex min-w-0 items-center gap-1 sm:gap-2">
    <img
      src="/brand/magic-studio-icon.webp"
      alt=""
      aria-hidden="true"
      width={339}
      height={360}
      decoding="async"
      className="h-8 w-8 shrink-0 object-contain sm:h-10 sm:w-10"
    />
    <span className="flex min-w-0 flex-col items-start leading-tight">
      <span lang="ar" className="block whitespace-nowrap bg-gradient-to-l from-[#FF9470] via-[#F349A8] to-[#923BFF] bg-clip-text font-display text-[12px] font-extrabold text-transparent sm:text-base">
        ماجيك ستوديو
      </span>
      <span lang="en" dir="ltr" className="block whitespace-nowrap text-[7.5px] font-semibold tracking-[0.12em] text-[hsl(var(--muted-foreground))] sm:text-[9.5px]">
        MAGIC STUDIO
      </span>
    </span>
  </span>
);
