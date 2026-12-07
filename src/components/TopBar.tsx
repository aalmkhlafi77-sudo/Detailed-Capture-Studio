import React from 'react';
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
    <header className="h-16 glass border-b border-[hsla(var(--border),0.65)] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-8 shrink-0 z-30">
      {/* Zone 1: Single-line brand wordmark with VELORA emblem */}
      <button
        type="button"
        onClick={onGoHome}
        className="inline-flex items-center gap-2 font-display text-sm sm:text-xl font-bold tracking-tight min-w-0 max-w-[44vw] sm:max-w-none hover:opacity-90 transition-opacity text-start cursor-pointer"
      >
        <svg className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="url(#studioLogoGrad)" strokeWidth="2" aria-hidden="true">
          <defs>
            <linearGradient id="studioLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="hsl(280, 70%, 65%)" />
              <stop offset="100%" stopColor="hsl(340, 75%, 70%)" />
            </linearGradient>
          </defs>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
        <span className="gradient-text truncate">{dict.appName}</span>
      </button>

      {/* Zone 2: Concise text navigation links */}
      <nav aria-label="Primary navigation" className="flex items-center gap-4 sm:gap-8 shrink-0">
        <button
          type="button"
          onClick={onGoHome}
          aria-current={activeRoute === 'home' ? 'page' : undefined}
          className="nav-link font-body text-xs sm:text-sm whitespace-nowrap shrink-0 cursor-pointer"
        >
          {dict.projectsNav}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-current={activeRoute === 'settings' ? 'page' : undefined}
          className="nav-link font-body text-xs sm:text-sm whitespace-nowrap shrink-0 cursor-pointer"
        >
          {dict.settingsNav}
        </button>
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onPrimaryAction}
          className="btn-primary px-3.5 sm:px-5 py-1.5 sm:py-2 text-xs sm:text-sm whitespace-nowrap shrink-0"
        >
          {primaryLabel}
        </button>
      </div>
    </header>
  );
};
