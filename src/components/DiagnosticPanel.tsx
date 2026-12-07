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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-xl border border-slate-700 bg-[#0f1623] text-slate-100 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-semibold">DC25 Storage & Mobile Persistence Diagnostic</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-400">
              Run automated storage verification across OPFS, IndexedDB, and project record persistence.
            </p>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRun()}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {running ? 'Running Diagnostics...' : 'Run Storage Audit'}
            </button>
          </div>

          {report && (
            <div className="space-y-4 pt-2 border-t border-slate-800">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded bg-slate-900 p-2.5 border border-slate-800">
                  <div className="text-slate-400 text-[10px]">Secure Context</div>
                  <div className="font-semibold text-emerald-400">{String(report.environment.isSecureContext)}</div>
                </div>
                <div className="rounded bg-slate-900 p-2.5 border border-slate-800">
                  <div className="text-slate-400 text-[10px]">OPFS Support</div>
                  <div className="font-semibold text-sky-400">{String(report.environment.opfsAvailable)}</div>
                </div>
                <div className="rounded bg-slate-900 p-2.5 border border-slate-800">
                  <div className="text-slate-400 text-[10px]">IndexedDB Support</div>
                  <div className="font-semibold text-sky-400">{String(report.environment.idbAvailable)}</div>
                </div>
                <div className="rounded bg-slate-900 p-2.5 border border-slate-800">
                  <div className="text-slate-400 text-[10px]">Storage Used</div>
                  <div className="font-semibold text-slate-200">{report.environment.quotaUsedMB ?? 0} MB</div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-300">Diagnostic Pipeline Steps:</h3>
                {report.steps.map((st, i) => (
                  <div key={i} className="flex items-center justify-between p-2.5 rounded bg-slate-900/80 border border-slate-800 text-xs">
                    <div className="flex items-center gap-2">
                      {st.status === 'success' ? (
                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />
                      )}
                      <div>
                        <span className="font-medium">{st.step}</span>
                        <div className="text-[11px] text-slate-400">{st.message}</div>
                      </div>
                    </div>
                    {st.durationMs !== undefined && (
                      <span className="text-[10px] font-mono text-slate-500">{st.durationMs}ms</span>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="text-xs font-mono">
                  Status: <span className="font-bold text-emerald-400">{report.status}</span>
                </div>
                <button
                  type="button"
                  onClick={copyReport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium"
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
