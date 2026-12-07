import React from 'react';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Compass, Lock, Sliders } from 'lucide-react';
import { evaluateWorkflow, WorkflowStageId } from '../utils/workflowEngine';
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
  const evaluation = evaluateWorkflow(project, lang);
  const activeMeta = evaluation.stages.find((s) => s.id === activeStage) ?? evaluation.stages[0];
  const activeIdx = activeMeta.index - 1;
  const isLast = activeIdx >= evaluation.stages.length - 1;
  const canClickNext = !isLast && activeMeta.canProceedNext;

  return (
    <div className="bg-white dark:bg-[#0f1623] border-b border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 px-3 sm:px-5 py-2 shrink-0 flex flex-col gap-2">
      {/* Row 1: Mode Switcher + Desktop XL Full Stepper */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-[#090d16] p-1 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onToggleMode('guided')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              workflowMode === 'guided'
                ? 'bg-[#C62828] hover:bg-[#AD1F1F] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.guidedMode}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleMode('advanced')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              workflowMode === 'advanced'
                ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.advancedStudio}</span>
          </button>
        </div>

        {/* Full labeled stepper on >= 1280px (xl) where all 7 labels fit without clipping */}
        {workflowMode === 'guided' && (
          <div className="hidden xl:flex flex-1 min-w-0 items-center justify-end gap-1">
            {evaluation.stages.map((st, idx) => {
              const current = st.id === activeStage;
              const locked = !st.canEnter;
              return (
                <React.Fragment key={st.id}>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onSelectStage(st.id)}
                    title={!st.canEnter ? st.blockedReason : st.hint}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors shrink-0 ${
                      current
                        ? 'bg-sky-600 text-white shadow-xs'
                        : st.needsRerun
                          ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                          : st.complete
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                            : locked
                              ? 'bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/15 dark:bg-black/30 shrink-0">
                      {locked ? (
                        <Lock className="w-2.5 h-2.5" />
                      ) : st.complete && !st.needsRerun ? (
                        <Check className="w-2.5 h-2.5" />
                      ) : (
                        st.index
                      )}
                    </span>
                    <span className="whitespace-nowrap">
                      {dict[st.titleKey as keyof typeof dict] || st.id}
                    </span>
                  </button>
                  {idx < evaluation.stages.length - 1 && (
                    <span className="text-slate-300 dark:text-slate-700 text-xs">›</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact 7-stage progress strip for < xl (mobile & tablet) — zero horizontal clipping */}
      {workflowMode === 'guided' && (
        <div className="grid xl:hidden grid-cols-7 gap-1">
          {evaluation.stages.map((st) => {
            const current = st.id === activeStage;
            const locked = !st.canEnter;
            return (
              <button
                key={st.id}
                type="button"
                disabled={locked}
                onClick={() => onSelectStage(st.id)}
                title={String(dict[st.titleKey as keyof typeof dict] || st.id)}
                aria-label={String(dict[st.titleKey as keyof typeof dict] || st.id)}
                className={`min-h-[30px] flex items-center justify-center gap-1 px-1 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  current
                    ? 'bg-sky-600 text-white shadow-xs'
                    : st.needsRerun
                      ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                      : st.complete
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                        : locked
                          ? 'bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {locked ? (
                  <Lock className="w-3 h-3" />
                ) : st.complete && !st.needsRerun ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <span>{st.index}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Row 2/3: Active Stage Context & Prev / Next Controls */}
      {workflowMode === 'guided' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold text-sky-700 dark:text-sky-300 bg-sky-100 dark:bg-sky-950/70 px-2 py-0.5 rounded border border-sky-200 dark:border-sky-800/60 shrink-0">
                <bdi dir="ltr">
                  {dict.stepLabelPrefix} {activeMeta.index} {dict.stepOfLabel} {evaluation.stages.length}
                </bdi>
              </span>
              <h2 className="text-xs sm:text-sm font-semibold truncate">
                {dict[activeMeta.titleKey as keyof typeof dict]}
              </h2>
              {activeMeta.needsRerun && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  {dict.needsRecomputeTag}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 leading-snug">
              {activeMeta.hint}
            </p>
            {!isLast && !activeMeta.canProceedNext && activeMeta.blockedReason && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>{activeMeta.blockedReason}</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={onPrevStage}
              className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              <span>{dict.guidedPrev}</span>
            </button>
            <button
              type="button"
              disabled={!canClickNext}
              onClick={onNextStage}
              title={activeMeta.blockedReason}
              className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-[34px] rounded-lg bg-[#C62828] hover:bg-[#AD1F1F] active:bg-[#8F1818] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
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
