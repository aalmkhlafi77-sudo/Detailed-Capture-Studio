import React, { useState } from 'react';
import { HardDrive, RotateCcw, Trash2 } from 'lucide-react';
import { fmtBytes, getDict } from '../i18n/translations';
import {
  cleanupOrphanedFiles,
  DEFAULT_APP_SETTINGS,
  type StorageSummary,
} from '../storage/projectDb';
import type { AppSettings, MeasureUnit, PerformancePreset } from '../types/project';

interface Props {
  settings: AppSettings;
  storageSummary: StorageSummary | null;
  onUpdate: (next: AppSettings) => Promise<void>;
  onRefreshStorage: () => Promise<void>;
  onBack: () => void;
  onToast: (kind: 'info' | 'success' | 'warning' | 'error', text: string) => void;
  onOpenDiagnostic: () => void;
}

export const SettingsDialog: React.FC<Props> = ({
  settings,
  storageSummary,
  onUpdate,
  onRefreshStorage,
  onBack,
  onToast,
  onOpenDiagnostic,
}) => {
  const dict = getDict(settings.language);
  const [tab, setTab] = useState<'general' | 'engine' | 'licenses'>('general');

  const patch = (partial: Partial<AppSettings>) => {
    void onUpdate({ ...settings, ...partial });
  };

  return (
    <main className="flex-1 overflow-y-auto px-4 lg:px-8 py-6 max-w-4xl w-full mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {dict.settingsNav}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {dict.appTagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
            {(['general', 'engine', 'licenses'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === t
                    ? 'bg-white dark:bg-[#0f1623] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t === 'general' ? dict.settingsNav : t === 'engine' ? dict.engineInfo : dict.licensesTab}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {dict.backToProjects}
          </button>
        </div>
      </div>

      {tab === 'general' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] divide-y divide-slate-200 dark:divide-slate-800">
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="st-lang" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.languageLabel}
              </label>
              <select
                id="st-lang"
                value={settings.language}
                onChange={(e) => patch({ language: e.target.value as 'en' | 'ar' })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm"
              >
                <option value="en">English (LTR)</option>
                <option value="ar">العربية (RTL)</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-theme" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.themeLabel}
              </label>
              <select
                id="st-theme"
                value={settings.theme}
                onChange={(e) => patch({ theme: e.target.value as 'dark' | 'light' })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm"
              >
                <option value="dark">{dict.themeDark}</option>
                <option value="light">{dict.themeLight}</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-preset" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.perfPreset}
              </label>
              <select
                id="st-preset"
                value={settings.defaultPreset}
                onChange={(e) => patch({ defaultPreset: e.target.value as PerformancePreset })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm"
              >
                <option value="low_memory">{dict.presetLow}</option>
                <option value="balanced">{dict.presetBalanced}</option>
                <option value="high_performance">{dict.presetHigh}</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-tile" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.tileSizeLabel}
              </label>
              <select
                id="st-tile"
                value={settings.defaultTileSize}
                onChange={(e) => patch({ defaultTileSize: Number(e.target.value) as 256 | 512 | 1024 })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm font-mono tabular-nums"
              >
                <option value={256}>256 px</option>
                <option value={512}>512 px</option>
                <option value={1024}>1024 px</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-fmt" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.defaultFormatSub}
              </label>
              <select
                id="st-fmt"
                value={settings.defaultExportFormat}
                onChange={(e) => patch({ defaultExportFormat: e.target.value as AppSettings['defaultExportFormat'] })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm"
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="webp">WebP</option>
                <option value="tiff">TIFF</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-unit" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {dict.unitLabel}
              </label>
              <select
                id="st-unit"
                value={settings.defaultUnit}
                onChange={(e) => patch({ defaultUnit: e.target.value as MeasureUnit })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090d16] px-3 py-2 text-sm"
              >
                <option value="px">px</option>
                <option value="mm">mm</option>
                <option value="cm">cm</option>
                <option value="m">m</option>
              </select>
            </div>
          </div>

          <div className="p-5 space-y-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-sm font-medium">{dict.autosaveLabel}</span>
              <input
                type="checkbox"
                checked={settings.autosave}
                onChange={(e) => patch({ autosave: e.target.checked })}
                className="h-4 w-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-sm font-medium">{dict.stripExifToggle}</span>
              <input
                type="checkbox"
                checked={settings.stripExifOnExport}
                onChange={(e) => patch({ stripExifOnExport: e.target.checked })}
                className="h-4 w-4 accent-sky-600"
              />
            </label>
          </div>

          <div className="p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <HardDrive className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="tabular-nums">
                {storageSummary ? (
                  <>
                    <bdi dir="ltr">{fmtBytes(storageSummary.appBytes)}</bdi> (<bdi dir="ltr">{storageSummary.backend}</bdi>)
                  </>
                ) : (
                  dict.checkingStorage
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(import.meta.env.DEV || (typeof window !== 'undefined' && window.location.search.includes('diag=1'))) && (
                <button
                  type="button"
                  onClick={onOpenDiagnostic}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/60 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-400 hover:bg-sky-500/20"
                >
                  <span>{settings.language === 'ar' ? 'فحص التخزين (للمطور)' : 'Storage Diagnostic (Dev)'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const removed = await cleanupOrphanedFiles();
                  await onRefreshStorage();
                  onToast('info', `${dict.cleanedFilesPrefix} ${removed} ${dict.cleanedFilesSuffix}`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{dict.clearCacheBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void onUpdate({ ...DEFAULT_APP_SETTINGS });
                  onToast('info', dict.defaultsRestoredMsg);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{dict.resetSettingsBtn}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === 'engine' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="text-slate-500">{dict.cvRuntimeLabel}</div>
              <div className="font-semibold" dir="ltr">OpenCV.js WASM (@techstark/opencv-js 5.0) + Web Worker</div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="text-slate-500">{dict.featurePipelineLabel}</div>
              <div className="font-semibold" dir="ltr">Multi-level Tiled ORB + USAC_MAGSAC + Guided DLT + ZNCC Dense Gate</div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="text-slate-500">{dict.storageEngineLabel}</div>
              <div className="font-semibold">
                <bdi dir="ltr">{storageSummary?.backend ?? (settings.language === 'ar' ? 'جارٍ الكشف' : 'Detecting')}</bdi> + IndexedDB
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="text-slate-500">{dict.nativeTargetLabel}</div>
              <div className="font-semibold font-mono" dir="ltr">native/wasm_bridge.cpp · native/CMakeLists.txt</div>
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {dict.engineHonestyNote}
          </p>
        </section>
      )}

      {tab === 'licenses' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{dict.attributionsHeading}</div>
          <ul className="space-y-1.5 list-disc ps-5">
            <li>
              {settings.language === 'ar'
                ? 'خوارزميات نواة التصوير فائق التفاصيل — محفوظة بإسنادها في ملف THIRD-PARTY-LICENSES.md'
                : 'Detailed Capture Core Algorithms — Upstream project attribution preserved in THIRD-PARTY-LICENSES.md'}
            </li>
            <li>OpenCV.js (@techstark/opencv-js) — Apache License 2.0</li>
            <li>OpenSeadragon — New BSD License</li>
            <li>JSZip — MIT / GPLv3 Dual License</li>
            <li>UTIF.js — MIT License</li>
            <li>React, Lucide React, Tailwind CSS, vite-plugin-pwa — MIT License</li>
          </ul>
        </section>
      )}
    </main>
  );
};
