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
 * Strict 3-zone Top Bar Contract:
 * [Brand wordmark (1-line)] — [Clean text nav links] — [1 primary action]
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
    <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0b1120]/95 backdrop-blur-sm px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-6 shrink-0 z-30">
      {/* Zone 1: Single-line brand wordmark */}
      <button
        type="button"
        onClick={onGoHome}
        className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 min-w-0 truncate max-w-[44vw] sm:max-w-none hover:text-sky-600 dark:hover:text-sky-400 transition-colors text-start"
      >
        {dict.appName}
      </button>

      {/* Zone 2: Concise text navigation links */}
      <nav aria-label="Primary navigation" className="flex items-center gap-3 sm:gap-7 text-xs sm:text-sm font-medium shrink-0">
        <button
          type="button"
          onClick={onGoHome}
          className={`whitespace-nowrap shrink-0 transition-colors ${
            activeRoute === 'home'
              ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-sky-500 decoration-2'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          {dict.projectsNav}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className={`whitespace-nowrap shrink-0 transition-colors ${
            activeRoute === 'settings'
              ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-sky-500 decoration-2'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          {dict.settingsNav}
        </button>
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onPrimaryAction}
          className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          {primaryLabel}
        </button>
      </div>
    </header>
  );
};
