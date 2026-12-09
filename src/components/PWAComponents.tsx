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
        className="btn-secondary h-10 px-3.5 text-xs whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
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
          className="btn-secondary h-10 px-3.5 text-xs whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
          <span>{dict.installApp}</span>
        </button>
        {showIosGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 space-y-3 shadow-elevated">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-[hsl(var(--card-foreground))]">{dict.installApp}</h3>
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  aria-label={dict.cancel}
                  className="w-8 h-8 icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[hsl(var(--muted-foreground))] leading-relaxed">
                {lang === 'ar'
                  ? '1. اضغط على زر المشاركة (Share) في سفاري. 2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
                  : '1. Tap the Share button in Safari. 2. Scroll down and tap Add to Home Screen.'}
              </p>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="w-full btn-primary py-2.5 text-sm"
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
    <div className="fixed bottom-12 start-4 z-40 flex items-center gap-2 rounded-full border border-amber-400/50 bg-[hsl(var(--card))] px-3.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 shadow-card">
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

  if (!needRefresh || engineBridge.isBusy()) return null;

  return (
    <div className="fixed bottom-12 end-4 z-50 flex items-center gap-3 rounded-2xl border border-[hsla(var(--primary),0.4)] glass px-4 py-2.5 text-xs shadow-elevated">
      <span className="text-[hsl(var(--foreground))]">{dict.updateAvailable}</span>
      <button
        type="button"
        onClick={() => void updateFn?.(true)}
        className="btn-primary px-3 py-1 text-xs whitespace-nowrap shrink-0"
      >
        <RefreshCw className="w-3 h-3" />
        <span>{dict.updateNow}</span>
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label={dict.cancel}
        className="p-1 text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
