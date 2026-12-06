import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { engineBridge } from '../engine/EngineBridge';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { getDict } from '../i18n/translations';
import type { Language } from '../types/project';

export const PWAInstallButton: React.FC<{ lang: Language }> = ({ lang }) => {
  const dict = getDict(lang);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{dict.installApp}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIosGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{dict.installApp}</span>
        </button>
        {showIosGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{dict.installApp}</h3>
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  aria-label={dict.cancel}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'ar'
                  ? '1. اضغط على زر المشاركة (Share) في سفاري. 2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
                  : '1. Tap the Share button in Safari. 2. Scroll down and tap Add to Home Screen.'}
              </p>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="w-full rounded-lg bg-slate-900 dark:bg-sky-600 text-white py-2 text-sm font-medium"
              >
                {dict.cancel}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ lang: Language }> = ({ lang }) => {
  const isOnline = useOnlineStatus();
  const dict = getDict(lang);
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 start-4 z-40 flex items-center gap-2 rounded-lg border border-amber-400/50 bg-amber-50 dark:bg-[#1f1709] px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 shadow-md">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{dict.offlineBadge}</span>
    </div>
  );
};

export const UpdatePromptBanner: React.FC<{ lang: Language }> = ({ lang }) => {
  const dict = getDict(lang);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateFn, setUpdateFn] = useState<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setNeedRefresh(true);
        },
      });
      setUpdateFn(() => updateSW);
    } catch {
      // Service worker registration skipped in restricted preview contexts
    }
  }, []);

  // Honor prompt-to-update: do not interrupt active processing jobs
  if (!needRefresh || engineBridge.isBusy()) return null;

  return (
    <div className="fixed bottom-4 end-4 z-50 flex items-center gap-3 rounded-lg border border-sky-500/40 bg-white dark:bg-[#0f1623] px-4 py-2.5 text-xs shadow-xl">
      <span className="text-slate-800 dark:text-slate-200">{dict.updateAvailable}</span>
      <button
        type="button"
        onClick={() => void updateFn?.(true)}
        className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-500 whitespace-nowrap shrink-0"
      >
        <RefreshCw className="w-3 h-3" />
        <span>{dict.updateNow}</span>
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label={dict.cancel}
        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
