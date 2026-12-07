import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

interface Props {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastHub: React.FC<Props> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed top-14 sm:top-auto sm:bottom-12 end-3 sm:end-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-1.5rem)] sm:w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => {
        const Icon = t.kind === 'error' || t.kind === 'warning' ? AlertCircle : t.kind === 'success' ? CheckCircle2 : Info;
        const tone =
          t.kind === 'error'
            ? 'border-red-300 dark:border-red-900/70 bg-white dark:bg-[#171117] text-red-700 dark:text-red-300'
            : t.kind === 'warning'
              ? 'border-amber-300 dark:border-amber-800/70 bg-white dark:bg-[#18140d] text-amber-800 dark:text-amber-300'
              : t.kind === 'success'
                ? 'border-emerald-300 dark:border-emerald-800/70 bg-white dark:bg-[#0e1915] text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f1623] text-slate-800 dark:text-slate-200';
        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm shadow-lg ${tone}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="flex-1 leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
