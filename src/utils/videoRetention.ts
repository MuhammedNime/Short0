import { deepCloneProject } from '../storage/projectStore';
import {
  QuestionSlide,
  QuizProject,
  SlideDifficulty,
  createUniqueId,
  isNarrativeSlideType,
} from '../types/quiz';

export type TranslationLanguageCode = 'en' | 'fr' | 'es' | 'tr' | 'de';

export interface TranslatableLanguageOption {
  code: TranslationLanguageCode;
  nameNative: string;
  nameAr: string;
  ttsPromptLanguage: string;
  direction: 'ltr';
}

export const TRANSLATABLE_VIDEO_LANGUAGES: TranslatableLanguageOption[] = [
  {
    code: 'en',
    nameNative: 'English',
    nameAr: 'الإنجليزية',
    ttsPromptLanguage: 'English',
    direction: 'ltr',
  },
  {
    code: 'fr',
    nameNative: 'Français',
    nameAr: 'الفرنسية',
    ttsPromptLanguage: 'French',
    direction: 'ltr',
  },
  {
    code: 'es',
    nameNative: 'Español',
    nameAr: 'الإسبانية',
    ttsPromptLanguage: 'Spanish',
    direction: 'ltr',
  },
  {
    code: 'tr',
    nameNative: 'Türkçe',
    nameAr: 'التركية',
    ttsPromptLanguage: 'Turkish',
    direction: 'ltr',
  },
  {
    code: 'de',
    nameNative: 'Deutsch',
    nameAr: 'الألمانية',
    ttsPromptLanguage: 'German',
    direction: 'ltr',
  },
];

export interface TranslatedVideoProjectPayload {
  projectName?: string;
  introHookText?: string;
  introHookBadge?: string;
  introBumperSubtitle?: string;
  endCardText?: string;
  endCtaText?: string;
  endCommentPollText?: string;
  scoreBoardLabel?: string;
  slides: Array<{
    badgeText?: string;
    question: string;
    options: string[];
    explanationText?: string;
  }>;
}

const RTL_SCRIPT_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF]/;
const LATIN_SCRIPT_REGEX = /[A-Za-zÀ-ÖØ-öø-ÿĞğŞşİıÇçÖöÜü]/;

/**
 * Determines natural Canvas text direction so English/French/Spanish/Turkish/German
 * cloned videos render punctuation and numbers cleanly in LTR while Arabic keeps RTL.
 */
export function resolveCanvasDirection(text?: string): CanvasDirection {
  const sample = (text || '').trim();
  if (!sample) return 'rtl';
  if (RTL_SCRIPT_REGEX.test(sample)) return 'rtl';
  if (LATIN_SCRIPT_REGEX.test(sample)) return 'ltr';
  return 'rtl';
}

/**
 * Builds a classic viral Shorts escalation difficulty curve (Easy 90% -> Medium 40% -> Hard 1%)
 * across non-narrative quiz slides in a single click.
 */
export function applyViralEscalationToSlides(
  slides: QuestionSlide[],
  options?: { enableLastCliffhanger?: boolean }
): QuestionSlide[] {
  const quizIndices = slides
    .map((s, idx) => (isNarrativeSlideType(s.slideType) ? -1 : idx))
    .filter((idx) => idx >= 0);

  if (quizIndices.length === 0) return slides;

  const totalQuiz = quizIndices.length;
  const easyEnd = totalQuiz === 1 ? 0 : Math.max(1, Math.floor(totalQuiz * 0.35));
  const hardCount = totalQuiz >= 6 ? 2 : 1;
  const hardStart = Math.max(easyEnd, totalQuiz - hardCount);
  const lastQuizIdx = quizIndices[quizIndices.length - 1];

  const tierBySlideIndex = new Map<number, SlideDifficulty>();
  quizIndices.forEach((slideIdx, pos) => {
    if (totalQuiz === 1) {
      tierBySlideIndex.set(slideIdx, 'hard');
    } else if (pos < easyEnd) {
      tierBySlideIndex.set(slideIdx, 'easy');
    } else if (pos >= hardStart) {
      tierBySlideIndex.set(slideIdx, 'hard');
    } else {
      tierBySlideIndex.set(slideIdx, 'medium');
    }
  });

  return slides.map((s, idx) => {
    const tier = tierBySlideIndex.get(idx);
    if (!tier) return s;
    const isLastQuiz = idx === lastQuizIdx;
    return {
      ...s,
      difficulty: tier,
      ...(typeof options?.enableLastCliffhanger === 'boolean' && isLastQuiz
        ? { commentBaitCliffhanger: options.enableLastCliffhanger }
        : {}),
    };
  });
}

export interface ShortsTitleFitResult {
  length: number;
  maxOptimal: number;
  maxAcceptable: number;
  status: 'optimal' | 'acceptable' | 'truncated';
  hint: string;
}

export function evaluateShortsTitleFit(
  title: string,
  aspectRatio: '9:16' | '16:9' | '1:1'
): ShortsTitleFitResult {
  const clean = title.trim();
  const len = clean.length;
  const isVertical = aspectRatio !== '16:9';
  const maxOptimal = isVertical ? 48 : 60;
  const maxAcceptable = isVertical ? 65 : 76;

  if (len === 0) {
    return {
      length: 0,
      maxOptimal,
      maxAcceptable,
      status: 'optimal',
      hint: isVertical ? 'الطول المثالي للشورتس: 35–48 حرفاً' : 'الطول المثالي لليوتيوب: 45–60 حرفاً',
    };
  }

  if (len <= maxOptimal) {
    return {
      length: len,
      maxOptimal,
      maxAcceptable,
      status: 'optimal',
      hint: isVertical
        ? 'طول مثالي — يظهر كاملاً بدون قص على شاشة Shorts'
        : 'طول مثالي — يظهر كاملاً في نتائج البحث',
    };
  }

  if (len <= maxAcceptable) {
    return {
      length: len,
      maxOptimal,
      maxAcceptable,
      status: 'acceptable',
      hint: isVertical
        ? 'طول جيد — قد تُختصر آخر كلمتين في بعض الهواتف الصغيرة'
        : 'طول جيد — قريب من الحد الأقصى قبل الاقتطاع',
    };
  }

  return {
    length: len,
    maxOptimal,
    maxAcceptable,
    status: 'truncated',
    hint: isVertical
      ? 'طويل جداً للشورتس — يُنصح باختصاره إلى ≤ 65 حرفاً لتجنب (...) في التغذية'
      : 'طويل — قد يُقتطع في واجهة الهواتف (≤ 76 حرفاً أفضل)',
  };
}

export function buildOfflineTitleVariants(
  slides: QuestionSlide[],
  aspectRatio: '9:16' | '16:9' | '1:1'
): Array<{ angle: string; title: string }> {
  const isShorts = aspectRatio !== '16:9';
  const suffix = isShorts ? ' #Shorts' : '';
  const firstQ = (slides[0]?.question || 'تحدي المعلومات')
    .replace(/\s+/g, ' ')
    .replace(/[؟?!.]+$/g, '')
    .trim();
  const shortTopic = firstQ.length > 34 ? `${firstQ.slice(0, 32).trim()}..` : firstQ;
  const countLabel = slides.length > 1 ? `${slides.length} أسئلة` : 'تحدي سريع';

  return [
    {
      angle: 'تحدي 1%',
      title: `99% يفشلون في حل ${countLabel}! هل أنت من 1%؟${suffix}`.slice(0, 96),
    },
    {
      angle: 'فضول مباشر',
      title: `${shortTopic}؟ اختبر ذكاءك الآن!${suffix}`.slice(0, 96),
    },
    {
      angle: 'سرعة وتركيز',
      title: `تحدي الـ 5 ثواني: هل تعرف الإجابة الصحيحة؟${suffix}`.slice(0, 96),
    },
  ];
}

export function buildTranslatedProjectClone(
  sourceProject: QuizProject,
  translated: TranslatedVideoProjectPayload,
  targetLang: TranslationLanguageCode
): QuizProject {
  const cloned = deepCloneProject(sourceProject);
  const langMeta =
    TRANSLATABLE_VIDEO_LANGUAGES.find((l) => l.code === targetLang) ||
    TRANSLATABLE_VIDEO_LANGUAGES[0];

  cloned.id = createUniqueId('proj');
  cloned.updatedAt = Date.now();
  cloned.name =
    (translated.projectName || '').trim() ||
    `${sourceProject.name} (${langMeta.nameNative})`;
  cloned.publishKit = undefined;

  // Clear Arabic presenter video & baked audio clips because spoken language changed
  cloned.template = {
    ...cloned.template,
    introHookText: translated.introHookText?.trim() || cloned.template.introHookText,
    introHookBadge:
      translated.introHookBadge !== undefined
        ? translated.introHookBadge.trim()
        : cloned.template.introHookBadge,
    introBumperSubtitle:
      translated.introBumperSubtitle !== undefined
        ? translated.introBumperSubtitle.trim()
        : cloned.template.introBumperSubtitle,
    endCardText: translated.endCardText?.trim() || cloned.template.endCardText,
    endCtaText:
      translated.endCtaText !== undefined
        ? translated.endCtaText.trim()
        : cloned.template.endCtaText,
    endCommentPollText:
      translated.endCommentPollText !== undefined
        ? translated.endCommentPollText.trim()
        : cloned.template.endCommentPollText,
    scoreBoardLabel:
      translated.scoreBoardLabel !== undefined
        ? translated.scoreBoardLabel.trim()
        : cloned.template.scoreBoardLabel,
    introHookAudio: undefined,
    endCardAudio: undefined,
    aiPresenter: cloned.template.aiPresenter
      ? {
          ...cloned.template.aiPresenter,
          enabled: false,
          volume: 0,
        }
      : undefined,
  };

  cloned.slides = cloned.slides.map((slide, idx) => {
    const tr = translated.slides[idx];
    if (!tr) {
      return { ...slide, voiceover: undefined };
    }

    const nextOptions: [string, string, string, string] = [
      typeof tr.options?.[0] === 'string' && tr.options[0].trim()
        ? tr.options[0].trim()
        : slide.options[0],
      typeof tr.options?.[1] === 'string' && tr.options[1].trim()
        ? tr.options[1].trim()
        : slide.options[1],
      typeof tr.options?.[2] === 'string' && tr.options[2].trim()
        ? tr.options[2].trim()
        : slide.options[2],
      typeof tr.options?.[3] === 'string' && tr.options[3].trim()
        ? tr.options[3].trim()
        : slide.options[3],
    ];

    return {
      ...slide,
      badgeText: tr.badgeText !== undefined ? tr.badgeText.trim() : slide.badgeText,
      question: tr.question?.trim() ? tr.question.trim() : slide.question,
      options: nextOptions,
      explanationText:
        tr.explanationText !== undefined
          ? tr.explanationText.trim()
          : slide.explanationText,
      voiceover: undefined,
    };
  });

  return cloned;
}
