import React from 'react';
import { BrandLogo } from './BrandLogo';
import { getDict } from '../i18n/translations';
import type { Language } from '../types/project';

interface TopBarProps {
  lang: Language;
  activeRoute: 'home' | 'workspace' | 'settings';
  onGoHome: () => void;
  onOpenSettings: () => void;
  onPrimaryAction: () => void;
  primaryLabel: string;
}

/**
 * Strict 3-zone Top Bar Contract styled with VELORA glassmorphism,
 * gradient wordmark, animated underline nav links, and pill gradient CTA.
 */
export const TopBar: React.FC<TopBarProps> = ({
  lang,
  activeRoute,
  onGoHome,
  onOpenSettings,
  onPrimaryAction,
  primaryLabel,
}) => {
  const dict = getDict(lang);

  return (
    <header className="glass sticky top-0 z-30 shrink-0 border-b border-[hsla(var(--border),0.65)]">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-1.5 px-2.5 sm:gap-8 sm:px-6 lg:px-8">
        {/* Zone 1: Magic Studio RTL mark + localized accessible home action */}
        <button
          type="button"
          onClick={onGoHome}
          aria-label={lang === 'ar' ? 'ماجيك ستوديو — الرئيسية' : 'Magic Studio — Home'}
          className="inline-flex min-w-0 items-center rounded-xl py-1 text-start transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))] cursor-pointer shrink-0"
        >
          <BrandLogo />
        </button>

        {/* Zone 2: Concise text navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-2.5 sm:gap-7 shrink-0">
          <button
            type="button"
            onClick={onGoHome}
            aria-current={activeRoute === 'home' ? 'page' : undefined}
            className="nav-link font-body inline-flex h-9 items-center px-1 text-xs sm:text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            {dict.projectsNav}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-current={activeRoute === 'settings' ? 'page' : undefined}
            className="nav-link font-body inline-flex h-9 items-center px-1 text-xs sm:text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            {dict.settingsNav}
          </button>
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onPrimaryAction}
            className="btn-primary h-9 sm:h-10 px-3 sm:px-5 text-xs sm:text-sm whitespace-nowrap shrink-0"
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </header>
  );
};
