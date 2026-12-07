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
      className="fixed top-16 sm:top-auto sm:bottom-12 end-3 sm:end-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-1.5rem)] sm:w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => {
        const Icon = t.kind === 'error' || t.kind === 'warning' ? AlertCircle : t.kind === 'success' ? CheckCircle2 : Info;
        const tone =
          t.kind === 'error'
            ? 'border-red-300 dark:border-red-900/70 bg-[hsl(var(--card))] text-red-700 dark:text-red-300'
            : t.kind === 'warning'
              ? 'border-amber-300 dark:border-amber-800/70 bg-[hsl(var(--card))] text-amber-800 dark:text-amber-300'
              : t.kind === 'success'
                ? 'border-emerald-300 dark:border-emerald-800/70 bg-[hsl(var(--card))] text-emerald-800 dark:text-emerald-300'
                : 'border-[hsl(var(--border))] glass text-[hsl(var(--card-foreground))]';
        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs sm:text-sm shadow-elevated ${tone}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="flex-1 leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
