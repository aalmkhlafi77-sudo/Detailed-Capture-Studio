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
    <img
      src="/brand/magic-studio-wordmark.webp"
      alt="ماجيك ستوديو — Magic Studio"
      width={560}
      height={166}
      decoding="async"
      className="h-[30px] w-[97px] min-w-0 object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.7)] dark:drop-shadow-none sm:h-[39px] sm:w-[150px]"
    />
    <span className="sr-only">ماجيك ستوديو</span>
  </span>
);
