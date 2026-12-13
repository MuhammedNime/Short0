import {
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  QuestionSlide,
  QuizProject,
  TemplateSettings,
  cloneAudioSettings,
  createUniqueId,
  getActiveExportSlides,
} from '../types/quiz';

export function resolveDefaultSelectedSlideIndices(slides: QuestionSlide[]): number[] {
  if (slides.length === 0) return [];
  const enabledIndices = slides
    .map((s, i) => (s.disabled ? -1 : i))
    .filter((i) => i >= 0);
  const pool = enabledIndices.length > 0 ? enabledIndices : slides.map((_, i) => i);
  const count = Math.min(2, pool.length);
  return pool.slice(0, count);
}

export function resolveSelectedSlides(
  slides: QuestionSlide[],
  selectedIndices: number[]
): QuestionSlide[] {
  const uniqueSorted = Array.from(
    new Set(
      selectedIndices.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < slides.length
      )
    )
  ).sort((a, b) => a - b);

  return uniqueSorted.map((idx) => {
    const sl = slides[idx];
    return sl.disabled ? { ...sl, disabled: false } : sl;
  });
}

export function buildEffectiveSelectionTemplate(
  baseTemplate: TemplateSettings,
  includeIntroAndEnd: boolean
): TemplateSettings {
  if (includeIntroAndEnd) return baseTemplate;
  return {
    ...baseTemplate,
    showIntroHook: false,
    showEndCard: false,
  };
}

export interface MergedProjectsResult {
  mergedProject: QuizProject;
  includedProjectCount: number;
  skippedStoryCount: number;
}

export function mergeQuizProjectsForCombinedExport(
  sourceProjects: QuizProject[],
  options?: {
    title?: string;
    includeRoundDividers?: boolean;
  }
): MergedProjectsResult {
  const quizProjects = sourceProjects.filter((p) => p.studioMode !== 'storyStudio');
  const skippedStoryCount = sourceProjects.length - quizProjects.length;
  if (quizProjects.length === 0) {
    throw new Error('اختر مشروع مسابقات واحداً على الأقل للدمج في فيديو واحد.');
  }

  const base = quizProjects[0];
  const combinedSlides: QuestionSlide[] = [];
  const includeDividers = Boolean(options?.includeRoundDividers);

  quizProjects.forEach((proj, pIdx) => {
    const active = getActiveExportSlides(proj.slides);
    if (active.length === 0) return;

    if (includeDividers && quizProjects.length > 1) {
      combinedSlides.push({
        id: createUniqueId(`batch-div-${pIdx + 1}`),
        slideType: 'quoteCard',
        badgeText: `المشروع ${pIdx + 1} من ${quizProjects.length}`,
        question: (proj.name || `الجزء ${pIdx + 1}`).trim(),
        options: [`${active.length} شرائح`, '', '', ''],
        correctIndex: 0,
        explanationText: '',
        sceneDurationSec: 2.0,
      });
    }

    active.forEach((sl, sIdx) => {
      combinedSlides.push({
        ...sl,
        id: createUniqueId(`merged-${pIdx + 1}-${sIdx + 1}`),
        options: [...sl.options] as [string, string, string, string],
      });
    });
  });

  if (combinedSlides.length === 0) {
    throw new Error('لا توجد شرائح مفعّلة في المشاريع المختارة للدمج.');
  }

  const cleanTitle =
    (options?.title || '').trim() ||
    quizProjects.map((p) => p.name).filter(Boolean).slice(0, 2).join(' + ') ||
    `تصدير مدمج (${quizProjects.length} مشاريع)`;

  const mergedProject: QuizProject = {
    ...base,
    id: createUniqueId('batch-merged'),
    name: cleanTitle,
    studioMode: 'quiz',
    template: {
      ...DEFAULT_TEMPLATE,
      ...base.template,
    },
    timing: {
      ...DEFAULT_TIMING,
      ...base.timing,
    },
    audio: cloneAudioSettings(base.audio || DEFAULT_AUDIO),
    slides: combinedSlides,
    updatedAt: Date.now(),
  };

  return {
    mergedProject,
    includedProjectCount: quizProjects.length,
    skippedStoryCount,
  };
}
