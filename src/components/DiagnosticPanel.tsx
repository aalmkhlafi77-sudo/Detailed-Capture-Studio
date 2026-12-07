import React, { useState } from 'react';
import { runStorageDiagnostic, StorageDiagnosticReport } from '../utils/storageDiagnostic';
import { Activity, CheckCircle, Copy, ShieldAlert, X } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const DiagnosticPanel: React.FC<Props> = ({ open, onClose }) => {
  const [report, setReport] = useState<StorageDiagnosticReport | null>(null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleRun = async () => {
    setRunning(true);
    try {
      const rep = await runStorageDiagnostic();
      setReport(rep);
    } catch (err) {
      console.error(err);
    } finally {
      setRunning(false);
    }
  };

  const copyReport = () => {
    if (!report) return;
    const text = JSON.stringify(report, null, 2);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-3xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-[hsl(var(--card-foreground))] shadow-elevated flex flex-col overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[hsl(var(--border))] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-[hsl(var(--primary))]" />
            <h2 className="text-base sm:text-lg font-display font-bold gradient-text">
              DC25 Storage & Mobile Persistence Diagnostic
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn w-8 h-8"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[hsl(var(--muted-foreground))]">
              Run automated storage verification across OPFS, IndexedDB, and project record persistence.
            </p>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRun()}
              className="btn-primary px-4 py-2 text-xs shrink-0"
            >
              {running ? 'Running Diagnostics...' : 'Run Storage Audit'}
            </button>
          </div>

          {report && (
            <div className="space-y-4 pt-3 border-t border-[hsl(var(--border))]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-2xl bg-[hsla(var(--muted),0.55)] p-3 border border-[hsl(var(--border))]">
                  <div className="text-[hsl(var(--muted-foreground))] text-[10px]">Secure Context</div>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">{String(report.environment.isSecureContext)}</div>
                </div>
                <div className="rounded-2xl bg-[hsla(var(--muted),0.55)] p-3 border border-[hsl(var(--border))]">
                  <div className="text-[hsl(var(--muted-foreground))] text-[10px]">OPFS Support</div>
                  <div className="font-semibold text-[hsl(var(--primary))]">{String(report.environment.opfsAvailable)}</div>
                </div>
                <div className="rounded-2xl bg-[hsla(var(--muted),0.55)] p-3 border border-[hsl(var(--border))]">
                  <div className="text-[hsl(var(--muted-foreground))] text-[10px]">IndexedDB Support</div>
                  <div className="font-semibold text-[hsl(var(--primary))]">{String(report.environment.idbAvailable)}</div>
                </div>
                <div className="rounded-2xl bg-[hsla(var(--muted),0.55)] p-3 border border-[hsl(var(--border))]">
                  <div className="text-[hsl(var(--muted-foreground))] text-[10px]">Storage Used</div>
                  <div className="font-semibold">{report.environment.quotaUsedMB ?? 0} MB</div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[hsl(var(--muted-foreground))]">Diagnostic Pipeline Steps:</h3>
                {report.steps.map((st, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-2xl bg-[hsla(var(--muted),0.4)] border border-[hsl(var(--border))] text-xs">
                    <div className="flex items-center gap-2.5">
                      {st.status === 'success' ? (
                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                      )}
                      <div>
                        <span className="font-medium">{st.step}</span>
                        <div className="text-[11px] text-[hsl(var(--muted-foreground))]">{st.message}</div>
                      </div>
                    </div>
                    {st.durationMs !== undefined && (
                      <span className="text-[10px] font-mono text-[hsl(var(--muted-foreground))]">{st.durationMs}ms</span>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="text-xs font-mono">
                  Status: <span className="font-bold text-emerald-600 dark:text-emerald-400">{report.status}</span>
                </div>
                <button
                  type="button"
                  onClick={copyReport}
                  className="btn-secondary px-3.5 py-1.5 text-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copied Report!' : 'Copy Diagnostic JSON'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
