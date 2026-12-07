import type { FrameRecord, Language, ProjectRecord, ProjectWorkflowState, WorkflowMode, WorkflowStageId } from '../types/project';

export type { WorkflowMode, WorkflowStageId };

export interface WorkflowStageDefinition {
  id: WorkflowStageId;
  index: number;
  titleKey: string;
  descriptionKey: string;
}

export interface WorkflowStageStatus extends WorkflowStageDefinition {
  complete: boolean;
  needsRerun: boolean;
  canEnter: boolean;
  canProceedNext: boolean;
  blockedReason?: string;
  hint: string;
}

export interface WorkflowEvaluation {
  stages: WorkflowStageStatus[];
  overviewFrame?: FrameRecord;
  closeupsCount: number;
  readyCount: number;
  pendingCount: number;
  uncertainCount: number;
  rejectedCount: number;
  coverageAccepted: boolean;
  allComplete: boolean;
}

export const WORKFLOW_STAGES: WorkflowStageDefinition[] = [
  { id: 'overview', index: 1, titleKey: 'stage1Name', descriptionKey: 'stage1Desc' },
  { id: 'capture', index: 2, titleKey: 'stage2Name', descriptionKey: 'stage2Desc' },
  { id: 'register', index: 3, titleKey: 'stage3Name', descriptionKey: 'stage3Desc' },
  { id: 'coverage', index: 4, titleKey: 'stage4Name', descriptionKey: 'stage4Desc' },
  { id: 'fuse', index: 5, titleKey: 'stage5Name', descriptionKey: 'stage5Desc' },
  { id: 'edit', index: 6, titleKey: 'stage6Name', descriptionKey: 'stage6Desc' },
  { id: 'export', index: 7, titleKey: 'stage7Name', descriptionKey: 'stage7Desc' },
];

export function getOverviewFrame(project: ProjectRecord): FrameRecord | undefined {
  return project.frames.find((f) => f.role === 'overview' && !f.removed);
}

export function getCloseupFrames(project: ProjectRecord): FrameRecord[] {
  return project.frames.filter((f) => f.role === 'closeup' && !f.removed);
}

export function getReadyCloseupFrames(project: ProjectRecord): FrameRecord[] {
  return project.frames.filter(
    (f) =>
      f.role === 'closeup' &&
      !f.removed &&
      f.included &&
      (f.reg?.status === 'verified' || f.reg?.status === 'manual')
  );
}

export function isCoverageExplicitlyAccepted(project: ProjectRecord): boolean {
  if (!project.coverage || !project.workflow?.coverageAccepted) return false;
  if (!project.workflow.coverageReportStamp) return false;
  return project.workflow.coverageReportStamp === project.coverage.updatedAt;
}

export function evaluateWorkflow(project: ProjectRecord, lang: Language = 'en'): WorkflowEvaluation {
  const ov = getOverviewFrame(project);
  const closeups = getCloseupFrames(project);
  const ready = getReadyCloseupFrames(project);
  const pendingCount = closeups.filter(
    (f) => f.included && (!f.reg || f.reg.status === 'pending' || f.reg.status === 'processing')
  ).length;
  const uncertainCount = closeups.filter((f) => f.reg?.status === 'uncertain').length;
  const rejectedCount = closeups.filter((f) => f.reg?.status === 'rejected').length;

  const stage1Complete = Boolean(ov && ov.meta.width > 0 && ov.meta.height > 0);
  const stage2Complete = closeups.length >= 1;
  const stage3Complete = ready.length >= 1;
  const hasCoverage = Boolean(project.coverage);
  const gapCount = project.coverage?.gaps.length ?? 0;
  const coverageAccepted = isCoverageExplicitlyAccepted(project);
  const stage4Complete = hasCoverage && (gapCount === 0 || coverageAccepted);
  const stage5Complete = Boolean(project.result && !project.result.stale);
  const stage6Complete = stage5Complete && Boolean(project.workflow?.reviewVisited);
  const stage7Complete = stage5Complete;

  const stage3NeedsRerun = stage3Complete && pendingCount > 0;
  const stage4NeedsRerun = hasCoverage && pendingCount > 0;
  const stage5NeedsRerun = Boolean(project.result?.stale);

  const stage3Blocked = !stage3Complete
    ? lang === 'ar'
      ? 'قم بتشغيل «تحليل ومحاذاة» أو المحاذاة اليدوية لاعتماد لقطة واحدة على الأقل قبل المتابعة.'
      : 'Run "Analyze & Register" or Manual Align to approve at least 1 close-up before continuing.'
    : undefined;

  const stage4Blocked = !hasCoverage
    ? lang === 'ar'
      ? 'يلزم توفر تقرير التغطية بعد المحاذاة أولاً.'
      : 'Coverage report is required from alignment first.'
    : gapCount > 0 && !coverageAccepted
      ? lang === 'ar'
        ? `توجد ${gapCount} فجوة غير مغطاة. صوّر الفجوات أو اعتمد التغطية الحالية للمتابعة.`
        : `${gapCount} uncovered gap(s) remain. Capture a gap or accept current coverage to continue.`
      : undefined;

  const stage5Blocked = !stage5Complete
    ? project.result?.stale
      ? lang === 'ar'
        ? 'نتيجة الدمج الحالية قديمة بعد تعديل اللقطات. شغّل «إعادة الحساب» أولاً.'
        : 'Current fusion is stale after frame changes. Run Recompute before continuing.'
      : lang === 'ar'
        ? 'شغّل «دمج الصورة النهائية» لبناء هرم التكبير العميق قبل المراجعة.'
        : 'Run "Fuse Final Image" to build the deep-zoom pyramid before reviewing.'
    : undefined;

  const covPct = project.coverage ? Math.round(project.coverage.coveredFrac * 100) : 0;

  const stages: WorkflowStageStatus[] = [
    {
      ...WORKFLOW_STAGES[0],
      complete: stage1Complete,
      needsRerun: false,
      canEnter: true,
      canProceedNext: stage1Complete,
      blockedReason: stage1Complete
        ? undefined
        : lang === 'ar'
          ? 'المطلوب حفظ الصورة الشاملة المرجعية للمشروع.'
          : 'Save a valid wide overview image first.',
      hint: stage1Complete
        ? lang === 'ar'
          ? `تم حفظ الصورة الشاملة (${ov!.meta.width} × ${ov!.meta.height} px).`
          : `Overview saved (${ov!.meta.width} × ${ov!.meta.height} px).`
        : lang === 'ar'
          ? 'المطلوب: التقاط أو رفع الصورة الشاملة المرجعية للمشروع.'
          : 'Required: Capture or upload the wide overview reference photograph.',
    },
    {
      ...WORKFLOW_STAGES[1],
      complete: stage2Complete,
      needsRerun: false,
      canEnter: stage1Complete,
      canProceedNext: stage2Complete,
      blockedReason: stage2Complete
        ? undefined
        : lang === 'ar'
          ? 'أضف لقطة قريبة واحدة على الأقل وتأكد من حفظها قبل التحليل.'
          : 'Capture or add at least 1 saved close-up photo before analysis.',
      hint: stage2Complete
        ? lang === 'ar'
          ? `تم حفظ ${closeups.length} لقطة قريبة بنجاح في التخزين المحلي.`
          : `${closeups.length} close-up photo(s) verified in local storage.`
        : lang === 'ar'
          ? 'المطلوب: التقاط أو إضافة لقطة قريبة متداخلة مع الصورة الشاملة.'
          : 'Required: Capture or add overlapping close-up photos.',
    },
    {
      ...WORKFLOW_STAGES[2],
      complete: stage3Complete,
      needsRerun: stage3NeedsRerun,
      canEnter: stage1Complete && stage2Complete,
      canProceedNext: stage3Complete,
      blockedReason: stage3Blocked,
      hint: !stage3Complete
        ? lang === 'ar'
          ? 'المطلوب: تشغيل «تحليل ومحاذاة» لاعتماد اللقطات (أو المحاذاة اليدوية للقطات غير المؤكدة).'
          : 'Required: Run "Analyze & Register" (or Align Manually for uncertain frames).'
        : pendingCount > 0
          ? lang === 'ar'
            ? `${ready.length} موثقة · ${pendingCount} بانتظار التحليل.`
            : `${ready.length} approved · ${pendingCount} pending analysis.`
          : lang === 'ar'
            ? `تم اعتماد ${ready.length} من ${closeups.length} لقطة بنجاح.`
            : `${ready.length} of ${closeups.length} close-ups approved for fusion.`,
    },
    {
      ...WORKFLOW_STAGES[3],
      complete: stage4Complete,
      needsRerun: stage4NeedsRerun,
      canEnter: stage1Complete && stage2Complete && stage3Complete,
      canProceedNext: stage4Complete,
      blockedReason: stage4Blocked,
      hint: !hasCoverage
        ? lang === 'ar'
          ? 'شغّل التحليل لحساب خريطة التغطية وكسب التفاصيل.'
          : 'Run registration analysis to compute coverage and detail gain.'
        : gapCount > 0 && !coverageAccepted
          ? lang === 'ar'
            ? `التغطية الحالية ${covPct}% مع وجود ${gapCount} فجوة. صوّر الفجوات أو اعتمد التغطية للمتابعة.`
            : `Coverage is ${covPct}% with ${gapCount} uncovered gap(s). Capture gaps or accept coverage.`
          : lang === 'ar'
            ? `التغطية المعتمدة: ${covPct}% (${gapCount} فجوات متبقية).`
            : `Coverage ready: ${covPct}% (${gapCount} gap(s)).`,
    },
    {
      ...WORKFLOW_STAGES[4],
      complete: stage5Complete,
      needsRerun: stage5NeedsRerun,
      canEnter: stage1Complete && stage2Complete && stage3Complete && stage4Complete,
      canProceedNext: stage5Complete,
      blockedReason: stage5Blocked,
      hint: stage5Complete
        ? lang === 'ar'
          ? `تم الدمج: ${project.result!.width} × ${project.result!.height} px.`
          : `Fused pyramid ready: ${project.result!.width} × ${project.result!.height} px.`
        : project.result?.stale
          ? lang === 'ar'
            ? 'اللقطات تغيرت بعد آخر دمج — أعد تشغيل الدمج لتحديث النتيجة.'
            : 'Close-ups or overrides changed — recompute fusion to update output.'
          : lang === 'ar'
            ? 'المطلوب: تشغيل «دمج الصورة النهائية» لإنشاء هرم التكبير العميق.'
            : 'Required: Run "Fuse Final Image" to construct the deep-zoom output.',
    },
    {
      ...WORKFLOW_STAGES[5],
      complete: stage6Complete,
      needsRerun: false,
      canEnter: stage5Complete,
      canProceedNext: stage5Complete,
      blockedReason: stage5Blocked,
      hint: lang === 'ar'
        ? 'استعرض التكبير العميق والمقارنة وخريطة المصادر واضبط الألوان أو القياسات.'
        : 'Inspect deep zoom, compare views, source provenance, color edits, and measurements.',
    },
    {
      ...WORKFLOW_STAGES[6],
      complete: stage7Complete,
      needsRerun: false,
      canEnter: stage5Complete,
      canProceedNext: true,
      blockedReason: stage5Blocked,
      hint: lang === 'ar'
        ? 'صدّر الصورة المسطحة أو هرم التكبير DZI أو حزمة المعرض أو النسخة الاحتياطية.'
        : 'Export flat image, DZI pyramid, product gallery, or full project backup.',
    },
  ];

  return {
    stages,
    overviewFrame: ov,
    closeupsCount: closeups.length,
    readyCount: ready.length,
    pendingCount,
    uncertainCount,
    rejectedCount,
    coverageAccepted,
    allComplete: stage1Complete && stage2Complete && stage3Complete && stage4Complete && stage5Complete,
  };
}

export function determineFallbackWorkflowStage(project: ProjectRecord): WorkflowStageId {
  const evalRes = evaluateWorkflow(project, 'en');
  for (const st of evalRes.stages) {
    if (st.id === 'edit' || st.id === 'export') {
      if (project.result && !project.result.stale) {
        return project.workflow?.reviewVisited ? 'export' : 'edit';
      }
      return 'fuse';
    }
    if (!st.complete) {
      return st.id;
    }
  }
  return 'export';
}

export function determineActiveWorkflowStage(project: ProjectRecord): WorkflowStageId {
  const savedStage = project.workflow?.activeStage;
  const evalRes = evaluateWorkflow(project, 'en');
  if (savedStage) {
    const matched = evalRes.stages.find((s) => s.id === savedStage);
    if (matched && matched.canEnter) {
      return savedStage;
    }
  }
  return determineFallbackWorkflowStage(project);
}

export function patchProjectWorkflow(
  project: ProjectRecord,
  patch: Partial<ProjectWorkflowState>
): ProjectRecord {
  const current: ProjectWorkflowState = project.workflow ?? {
    mode: 'guided',
    activeStage: determineFallbackWorkflowStage(project),
    coverageAccepted: false,
  };
  return {
    ...project,
    workflow: {
      ...current,
      ...patch,
    },
  };
}
