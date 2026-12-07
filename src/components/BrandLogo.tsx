import React from 'react';

/** Responsive RTL brand: the approved photographic mark stays on the right. */
export const BrandLogo: React.FC = () => (
  <span data-testid="brand-logo" dir="rtl" className="inline-flex min-w-0 items-center gap-1.5 sm:gap-2">
    <img
      src="/brand/magic-studio-mark.webp"
      alt=""
      aria-hidden="true"
      width={64}
      height={64}
      loading="eager"
      decoding="async"
      className="h-7 w-7 shrink-0 object-contain sm:h-9 sm:w-9"
    />
    <span className="flex min-w-0 flex-col items-start leading-tight">
      <span className="gradient-text block max-w-full truncate whitespace-nowrap font-display text-[12px] font-bold sm:text-base lg:text-lg">
        ماجيك ستوديو
      </span>
      <span dir="ltr" className="hidden text-[10px] font-medium tracking-widest text-[hsl(var(--muted-foreground))] md:block">
        MAGIC STUDIO
      </span>
    </span>
  </span>
);
