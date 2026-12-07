import type { ProjectRecord, Language } from '../types/project';

export type WorkflowStageId = 'overview' | 'capture' | 'register' | 'coverage' | 'fuse' | 'edit' | 'export';

export interface WorkflowStageMeta {
  id: WorkflowStageId;
  index: number;
  titleKey: string;
  descriptionKey: string;
  isComplete: (p: ProjectRecord) => boolean;
  getHint: (p: ProjectRecord, lang: Language) => string;
}

export const WORKFLOW_STAGES: WorkflowStageMeta[] = [
  {
    id: 'overview',
    index: 1,
    titleKey: 'stage1Name',
    descriptionKey: 'stage1Desc',
    isComplete: (p) => {
      const ov = p.frames.find((f) => f.role === 'overview' && !f.removed);
      return !!ov && ov.meta.width > 0;
    },
    getHint: (p, lang) => {
      const ov = p.frames.find((f) => f.role === 'overview' && !f.removed);
      if (!ov) {
        return lang === 'ar'
          ? 'المطلوب: التقاط أو رفع الصورة الشاملة المرجعية للمشروع.'
          : 'Required: Capture or upload the wide overview reference photograph.';
      }
      return lang === 'ar' ? 'تم حفظ الصورة الشاملة بنجاح.' : 'Overview photograph successfully saved.';
    },
  },
  {
    id: 'capture',
    index: 2,
    titleKey: 'stage2Name',
    descriptionKey: 'stage2Desc',
    isComplete: (p) => {
      const closeups = p.frames.filter((f) => f.role === 'closeup' && !f.removed);
      return closeups.length >= 1;
    },
    getHint: (p, lang) => {
      const count = p.frames.filter((f) => f.role === 'closeup' && !f.removed).length;
      if (count === 0) {
        return lang === 'ar'
          ? 'المطلوب: إضافة لقطة قريبة واحدة على الأقل متداخلة مع الصورة الشاملة.'
          : 'Required: Add at least 1 overlapping close-up photo.';
      }
      return lang === 'ar'
        ? `تم حفظ ${count} لقطة قريبة. يمكنك إضافة المزيد أو الانتقال للمحاذاة.`
        : `${count} close-up(s) saved. You can add more or proceed to alignment.`;
    },
  },
  {
    id: 'register',
    index: 3,
    titleKey: 'stage3Name',
    descriptionKey: 'stage3Desc',
    isComplete: (p) => {
      const verified = p.frames.filter(
        (f) => f.role === 'closeup' && !f.removed && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
      );
      return verified.length >= 1;
    },
    getHint: (p, lang) => {
      const verified = p.frames.filter(
        (f) => f.role === 'closeup' && !f.removed && (f.reg?.status === 'verified' || f.reg?.status === 'manual')
      ).length;
      if (verified === 0) {
        return lang === 'ar'
          ? 'المطلوب: تشغيل "تحليل ومحاذاة" لاعتماد اللقطات القريبة.'
          : 'Required: Run "Analyze & Register" to verify close-up alignments.';
      }
      return lang === 'ar'
        ? `تم اعتماد ${verified} لقطة بنجاح للمحاذاة.`
        : `${verified} close-up(s) successfully verified and aligned.`;
    },
  },
  {
    id: 'coverage',
    index: 4,
    titleKey: 'stage4Name',
    descriptionKey: 'stage4Desc',
    isComplete: (p) => {
      return !!p.coverage;
    },
    getHint: (p, lang) => {
      if (!p.coverage) {
        return lang === 'ar'
          ? 'المطلوب: مراجعة خريطة التغطية للتأكد من شمولية التفاصيل.'
          : 'Required: Review coverage map to check detail distribution.';
      }
      const cov = Math.round(p.coverage.coveredFrac * 100);
      return lang === 'ar'
        ? `نسبة التغطية الموثقة: ${cov}%. يمكنك سد الفجوات أو المتابعة للدمج.`
        : `Verified coverage: ${cov}%. You can capture gaps or proceed to fusion.`;
    },
  },
  {
    id: 'fuse',
    index: 5,
    titleKey: 'stage5Name',
    descriptionKey: 'stage5Desc',
    isComplete: (p) => {
      return !!p.result && !p.result.stale;
    },
    getHint: (p, lang) => {
      if (!p.result || p.result.stale) {
        return lang === 'ar'
          ? 'المطلوب: تشغيل "دمج الصورة النهائية" لإنشاء هرم التكبير العميق.'
          : 'Required: Run "Fuse Final Image" to construct the deep-zoom pyramid.';
      }
      return lang === 'ar' ? 'تم دمج الصورة النهائية وبناء البلاطات بنجاح.' : 'Final image fusion completed successfully.';
    },
  },
  {
    id: 'edit',
    index: 6,
    titleKey: 'stage6Name',
    descriptionKey: 'stage6Desc',
    isComplete: (p) => {
      return !!p.result && !p.result.stale;
    },
    getHint: (p, lang) => {
      return lang === 'ar'
        ? 'اختياري: استعراض التكبير العميق، ضبط الألوان، أو إجراء قياسات معايرة.'
        : 'Optional: Inspect deep zoom, adjust colors, or perform calibrated measurements.';
    },
  },
  {
    id: 'export',
    index: 7,
    titleKey: 'stage7Name',
    descriptionKey: 'stage7Desc',
    isComplete: (p) => {
      return !!p.result;
    },
    getHint: (p, lang) => {
      return lang === 'ar'
        ? 'المطلوب: تصدير الصورة النهائية كملف مسطح، هرم DZI، أو معرض تفاعلي.'
        : 'Required: Export final image as flat output, DZI pyramid, or gallery package.';
    },
  },
];

export function determineActiveWorkflowStage(project: ProjectRecord): WorkflowStageId {
  for (const st of WORKFLOW_STAGES) {
    if (!st.isComplete(project)) {
      return st.id;
    }
  }
  return 'export';
}
