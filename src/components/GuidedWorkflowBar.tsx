import React from 'react';
import { Check, ChevronLeft, ChevronRight, Compass, Sliders } from 'lucide-react';
import { WORKFLOW_STAGES, WorkflowStageId } from '../utils/workflowEngine';
import { getDict } from '../i18n/translations';
import type { Language, ProjectRecord } from '../types/project';

interface Props {
  lang: Language;
  project: ProjectRecord;
  activeStage: WorkflowStageId;
  workflowMode: 'guided' | 'advanced';
  onSelectStage: (stage: WorkflowStageId) => void;
  onToggleMode: (mode: 'guided' | 'advanced') => void;
  onNextStage: () => void;
  onPrevStage: () => void;
}

export const GuidedWorkflowBar: React.FC<Props> = ({
  lang,
  project,
  activeStage,
  workflowMode,
  onSelectStage,
  onToggleMode,
  onNextStage,
  onPrevStage,
}) => {
  const dict = getDict(lang);
  const activeMeta = WORKFLOW_STAGES.find((s) => s.id === activeStage) ?? WORKFLOW_STAGES[0];
  const activeIdx = activeMeta.index - 1;

  return (
    <div className="bg-slate-900 border-b border-slate-800 text-slate-100 px-3 sm:px-5 py-2.5 shrink-0 flex flex-col gap-2.5">
      {/* Top Bar: Mode Switcher & Stage Progress */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            type="button"
            onClick={() => onToggleMode('guided')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              workflowMode === 'guided'
                ? 'bg-[#C62828] text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{dict.guidedMode}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleMode('advanced')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              workflowMode === 'advanced'
                ? 'bg-slate-800 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{dict.advancedStudio}</span>
          </button>
        </div>

        {workflowMode === 'guided' && (
          <div className="hidden md:flex items-center gap-1 overflow-x-auto py-1">
            {WORKFLOW_STAGES.map((st, idx) => {
              const complete = st.isComplete(project);
              const current = st.id === activeStage;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStage(st.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                    current
                      ? 'bg-sky-600 text-white shadow'
                      : complete
                      ? 'bg-emerald-950/60 border border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/60'
                      : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/30">
                    {complete ? <Check className="w-2.5 h-2.5" /> : st.index}
                  </span>
                  <span className="whitespace-nowrap">{dict[st.titleKey as keyof typeof dict] || st.id}</span>
                  {idx < WORKFLOW_STAGES.length - 1 && <span className="text-slate-600 ms-1">›</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Guided Mode Stage Banner */}
      {workflowMode === 'guided' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/70 border border-slate-800/80 rounded-lg p-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-sky-400 bg-sky-950/80 px-2 py-0.5 rounded border border-sky-800/60">
                Step {activeMeta.index} of 7
              </span>
              <h3 className="text-sm font-semibold text-slate-100">
                {dict[activeMeta.titleKey as keyof typeof dict]}
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              {activeMeta.getHint(project, lang)}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={onPrevStage}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              <span>{dict.guidedPrev}</span>
            </button>
            <button
              type="button"
              disabled={activeIdx === WORKFLOW_STAGES.length - 1}
              onClick={onNextStage}
              className="inline-flex items-center gap-1 rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <span>{dict.guidedNext}</span>
              {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
