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
    <div className="glass border-b border-[hsla(var(--border),0.65)] text-[hsl(var(--foreground))] px-3 sm:px-5 py-2.5 shrink-0 flex flex-col gap-2">
      {/* Row 1: Mode Switcher + Desktop XL Full Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 bg-[hsla(var(--muted),0.65)] p-1 rounded-full border border-[hsl(var(--border))] shrink-0">
          <button
            type="button"
            onClick={() => onToggleMode('guided')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              workflowMode === 'guided'
                ? 'bg-gradient-to-r from-[hsl(var(--primary))] to-[hsl(var(--accent))] text-white shadow-xs'
                : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.guidedMode}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleMode('advanced')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              workflowMode === 'advanced'
                ? 'bg-[hsl(var(--card))] text-[hsl(var(--foreground))] border border-[hsla(var(--primary),0.45)] shadow-xs'
                : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>{dict.advancedStudio}</span>
          </button>
        </div>

        {/* Full labeled stepper on >= 1280px (xl) wrapping cleanly when needed so it never overlaps the mode toggle */}
        {workflowMode === 'guided' && (
          <div className="hidden xl:flex flex-wrap items-center justify-end gap-1 min-w-0">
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
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all shrink-0 cursor-pointer ${
                      current
                        ? 'bg-gradient-to-r from-[hsl(var(--primary))] to-[hsl(var(--accent))] text-white shadow-xs'
                        : st.needsRerun
                          ? 'bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-300'
                          : st.complete
                            ? 'bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                            : locked
                              ? 'bg-[hsla(var(--muted),0.4)] text-[hsl(var(--muted-foreground))] opacity-55 cursor-not-allowed'
                              : 'bg-[hsla(var(--muted),0.75)] text-[hsl(var(--foreground))] hover:bg-[hsla(var(--primary),0.14)]'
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
                    <span className="text-[hsl(var(--muted-foreground))] opacity-45 text-xs">›</span>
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
                className={`min-h-[30px] flex items-center justify-center gap-1 px-1 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                  current
                    ? 'bg-gradient-to-r from-[hsl(var(--primary))] to-[hsl(var(--accent))] text-white shadow-xs'
                    : st.needsRerun
                      ? 'bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-300'
                      : st.complete
                        ? 'bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : locked
                          ? 'bg-[hsla(var(--muted),0.4)] text-[hsl(var(--muted-foreground))] opacity-55 cursor-not-allowed'
                          : 'bg-[hsla(var(--muted),0.75)] text-[hsl(var(--foreground))]'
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-[hsla(var(--card),0.8)] border border-[hsl(var(--border))] px-3.5 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold text-[hsl(var(--primary))] bg-[hsla(var(--primary),0.14)] px-2.5 py-0.5 rounded-full border border-[hsla(var(--primary),0.3)] shrink-0">
                <bdi dir="ltr">
                  {dict.stepLabelPrefix} {activeMeta.index} {dict.stepOfLabel} {evaluation.stages.length}
                </bdi>
              </span>
              <h2 className="font-display text-xs sm:text-sm font-semibold truncate">
                {dict[activeMeta.titleKey as keyof typeof dict]}
              </h2>
              {activeMeta.needsRerun && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  {dict.needsRecomputeTag}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-[hsl(var(--muted-foreground))] leading-snug">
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
              className="btn-secondary min-h-[38px] sm:min-h-[34px] px-3.5 py-1.5 text-xs whitespace-nowrap"
            >
              {lang === 'ar' ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              <span>{dict.guidedPrev}</span>
            </button>
            <button
              type="button"
              disabled={!canClickNext}
              onClick={onNextStage}
              title={activeMeta.blockedReason}
              className="btn-primary min-h-[38px] sm:min-h-[34px] px-4 py-1.5 text-xs whitespace-nowrap"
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
