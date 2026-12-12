import {
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  EndCtaStyle,
  PresetId,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  ReminderMoodId,
  SceneCharacterAction,
  SlideDifficulty,
  SlideType,
  TemplateSettings,
  TimingSettings,
  VideoAspectRatio,
  WideLayoutMode,
  applyStudioThemePreset,
  cloneAudioSettings,
  createUniqueId,
  getTotalDuration,
  isNarrativeSlideType,
} from '../types/quiz';
import {
  generateYouTubeChaptersFromProject,
  insertMidRollBreakSlides,
} from './compilationBuilder';

export type DirectorAiVoice = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
export type DirectorTimingProfile = 'fastShorts' | 'balanced' | 'marathonLong';
export type DirectorAspectRatioPref = 'auto' | VideoAspectRatio;
export type DirectorTogglePref = 'auto' | 'always' | 'none';

export interface AiStudioDirectorSlide {
  slideType: SlideType;
  category: QuizCategory;
  difficulty: SlideDifficulty;
  badgeText: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanationText: string;
  cipherVisualMode?: 'tiles' | 'opticalGrid';
  engagementCtaText?: string;
  commentBaitCliffhanger?: boolean;
  visualPromptHint?: string;
  revealVisualHint?: string;
  sceneDurationSec?: number;
  speakerNames?: [string, string];
  sceneAction?: SceneCharacterAction;
  reminderMood?: ReminderMoodId;
}

export interface AiStudioDirectorPlan {
  projectTitle: string;
  directorSummary: string;
  aspectRatio: VideoAspectRatio;
  presetId: PresetId;
  wideLayoutMode: WideLayoutMode;
  preferredAiVoice: DirectorAiVoice;
  timingProfile: DirectorTimingProfile;
  introHookText: string;
  introBumperSubtitle?: string;
  endCardText: string;
  endCtaStyle: EndCtaStyle;
  insertMidRollEvery: number;
  shouldGenerateImages: boolean;
  shouldGenerateRevealImages: boolean;
  shouldGenerateVoice: boolean;
  slides: AiStudioDirectorSlide[];
}

export interface DirectorBuildOverrides {
  aspectRatioPref?: DirectorAspectRatioPref;
  imagePref?: DirectorTogglePref;
  revealImagePref?: DirectorTogglePref;
  voicePref?: DirectorTogglePref;
  midRollEveryOverride?: number | 'auto';
}

export interface DirectorVisualTask {
  slideId: string;
  slideIndex: number;
  question: string;
  categoryLabel: string;
  questionHint?: string;
  revealHint?: string;
  explanationText: string;
}

export interface MaterializedDirectorProject {
  project: QuizProject;
  slides: QuestionSlide[];
  templatePatch: Partial<TemplateSettings>;
  timingPatch: Partial<TimingSettings>;
  presetId: PresetId;
  chaptersText: string;
  totalDurationSec: number;
  estimatedMinutes: number;
  visualTasks: DirectorVisualTask[];
  shouldGenerateImages: boolean;
  shouldGenerateRevealImages: boolean;
  shouldGenerateVoice: boolean;
}

export const VALID_DIRECTOR_SLIDE_TYPES = new Set<SlideType>([
  'multiple',
  'multiple3',
  'trueFalse',
  'clues',
  'versus',
  'oddOneOut',
  'emojiPuzzle',
  'elimination',
  'higherLower',
  'tierList',
  'fakeText',
  'stroopTest',
  'memoryFlash',
  'wouldYouRather',
  'bracket',
  'wordCipher',
  'opticalIllusion',
  'barRace',
  'storyScene',
  'topList',
  'quoteCard',
  'dialogue',
  'reminderKaraoke',
  'stickmanScene',
  'blitzRush',
  'silhouetteGuess',
  'connectionLink',
  'teamBattle',
]);

export const VALID_DIRECTOR_PRESETS = new Set<PresetId>([
  'marathonGrandArena',
  'neonCyber',
  'goldenQuizShow',
  'luxuryGold',
  'natureEmerald',
  'emerald',
  'islamicAndalusian',
  'documentaryNoir',
  'podcastStudio',
  'atlasGeography',
  'futureObservatory',
  'mysteryVault',
  'ancientHistory',
  'cosmicSpace',
  'modernStudio',
  'channelMath',
  'ramadanLantern',
  'crimsonArena',
  'quizProSignature',
  'darkCinematic',
]);

const VALID_VOICES = new Set<DirectorAiVoice>(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
const VALID_CATEGORIES = new Set<QuizCategory>([
  'general',
  'discussion',
  'sports',
  'geography',
  'science',
  'history',
  'islamic',
  'technology',
  'literature',
  'math',
]);
const VALID_END_CTA = new Set<EndCtaStyle>([
  'youtubeBar',
  'likeAndSubscribe',
  'commentChallenge',
  'seamlessLoop',
]);
const VALID_SCENE_ACTIONS = new Set<SceneCharacterAction>([
  'explain',
  'think',
  'shock',
  'celebrate',
  'question',
  'pray',
]);
const VALID_REMINDER_MOODS = new Set<ReminderMoodId>([
  'dawnMist',
  'starryNight',
  'goldenDesert',
  'rainCalm',
  'emeraldMosque',
]);

const CATEGORY_ARABIC_LABEL: Record<QuizCategory, string> = {
  general: 'ثقافة عامة وألغاز',
  discussion: 'نقاش وتفاعل',
  sports: 'رياضة',
  geography: 'جغرافيا',
  science: 'علوم وفضاء',
  history: 'تاريخ',
  islamic: 'إسلاميات',
  technology: 'تقنية وذكاء',
  literature: 'لغة وأدب',
  math: 'رياضيات',
};

const SLIDE_TYPES_NEEDING_PUZZLE_ART = new Set<SlideType>([
  'clues',
  'storyScene',
  'silhouetteGuess',
  'opticalIllusion',
  'connectionLink',
]);

function cleanText(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v.trim() : v == null ? fallback : String(v).trim();
}

export function normalizeDirectorSlide(
  raw: Record<string, unknown>,
  idx: number
): AiStudioDirectorSlide | null {
  const question = cleanText(raw.question);
  if (!question) return null;

  const rawType = cleanText(raw.slideType, 'multiple') as SlideType;
  const slideType: SlideType = VALID_DIRECTOR_SLIDE_TYPES.has(rawType) ? rawType : 'multiple';

  const rawCat = cleanText(raw.category, 'general') as QuizCategory;
  const category: QuizCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'general';

  const rawDiff = cleanText(raw.difficulty, 'medium');
  const difficulty: SlideDifficulty =
    rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' ? rawDiff : 'medium';

  const rawOpts = Array.isArray(raw.options) ? raw.options.map((x) => cleanText(x)) : [];
  let opts: [string, string, string, string] = [
    rawOpts[0] || '',
    rawOpts[1] || '',
    rawOpts[2] || '',
    rawOpts[3] || '',
  ];

  const numIdx = Number(raw.correctIndex);
  let correctIndex = (
    Number.isFinite(numIdx) ? Math.max(0, Math.min(3, Math.round(numIdx))) : 0
  ) as 0 | 1 | 2 | 3;

  if (slideType === 'clues') {
    opts = [
      opts[0] || 'التلميح الأول يقرّب الفكرة',
      opts[1] || 'التلميح الثاني يكشف صفة مهمة',
      opts[2] || 'التلميح الثالث مفتاح الحل الأخير',
      opts[3] || cleanText(raw.explanationText, 'الحل الصحيح'),
    ];
    correctIndex = 3;
  } else if (slideType === 'trueFalse') {
    opts = [opts[0] || 'صحيح', opts[1] || 'خطأ', '', ''];
    correctIndex = (correctIndex === 1 ? 1 : 0) as 0 | 1;
  } else if (slideType === 'multiple3') {
    opts = [opts[0] || 'خيار 1', opts[1] || 'خيار 2', opts[2] || 'خيار 3', ''];
    correctIndex = (Math.min(2, correctIndex) as 0 | 1 | 2);
  } else if (slideType === 'oddOneOut') {
    opts = [opts[0] || '🍎', opts[1] || '🍅', opts[2] || 'ركّز في الاختلاف الدقيق', ''];
    correctIndex = 1;
  } else if (slideType === 'wordCipher') {
    const secretWord = opts[0] || 'القدس';
    const cleanLen = secretWord.replace(/\s+/g, '').length || 4;
    opts = [secretWord, opts[1] || 'تلميح سريع للكلمة المخفية', opts[2] || `${cleanLen} حروف`, ''];
    correctIndex = 0;
  } else if (slideType === 'memoryFlash') {
    const grid = opts[0] || '⚡ 🔥 💎 🦁 👑 🚀 🎯 🌙 🧩';
    const targetEmoji = opts[1] || '💎';
    const slotNum = opts[2] || '3';
    opts = [grid, targetEmoji, slotNum, ''];
    correctIndex = 0;
  } else if (slideType === 'emojiPuzzle') {
    opts = [opts[0] || '🔍 🧠 💡', opts[1] || 'تلميح الإيموجي', opts[2] || 'الحل', ''];
    correctIndex = 2;
  } else if (slideType === 'versus') {
    opts = [opts[0] || 'الطرف الأول', opts[1] || 'الطرف الثاني', opts[2] || 'أيهما يتفوق؟', ''];
    correctIndex = (correctIndex === 1 ? 1 : 0) as 0 | 1;
  } else if (slideType === 'wouldYouRather') {
    const pct = Math.max(10, Math.min(90, Number(opts[2]) || 62));
    opts = [opts[0] || 'الخيار الأول', opts[1] || 'الخيار الثاني', String(pct), ''];
    correctIndex = (pct < 50 ? 1 : 0) as 0 | 1;
  } else if (slideType === 'connectionLink') {
    opts = [
      opts[0] || 'عنصر 1',
      opts[1] || 'عنصر 2',
      opts[2] || 'عنصر 3',
      opts[3] || 'الرابط المشترك',
    ];
    correctIndex = 3;
  } else if (slideType === 'multiple' || slideType === 'elimination') {
    opts = [
      opts[0] || 'الخيار الأول',
      opts[1] || 'الخيار الثاني',
      opts[2] || 'الخيار الثالث',
      opts[3] || 'الخيار الرابع',
    ];
  }

  const badgeFallback =
    difficulty === 'easy'
      ? `🟢 سهل · فقرة ${idx + 1}`
      : difficulty === 'hard'
        ? `🔴 عبقري · فقرة ${idx + 1}`
        : `🟡 متوسط · فقرة ${idx + 1}`;

  const rawCipher = cleanText(raw.cipherVisualMode);
  const cipherVisualMode: 'tiles' | 'opticalGrid' | undefined =
    slideType === 'wordCipher'
      ? rawCipher === 'tiles'
        ? 'tiles'
        : 'opticalGrid'
      : undefined;

  const rawAction = cleanText(raw.sceneAction) as SceneCharacterAction;
  const sceneAction = VALID_SCENE_ACTIONS.has(rawAction) ? rawAction : undefined;
  const rawMood = cleanText(raw.reminderMood) as ReminderMoodId;
  const reminderMood = VALID_REMINDER_MOODS.has(rawMood) ? rawMood : undefined;

  const speakerArr = Array.isArray(raw.speakerNames) ? raw.speakerNames : undefined;
  const speakerNames: [string, string] | undefined =
    speakerArr && speakerArr.length >= 2
      ? [cleanText(speakerArr[0], 'المقدم'), cleanText(speakerArr[1], 'المحلل')]
      : undefined;

  const rawDur = Number(raw.sceneDurationSec);
  const sceneDurationSec =
    Number.isFinite(rawDur) && rawDur >= 2 && rawDur <= 30 ? rawDur : undefined;

  return {
    slideType,
    category,
    difficulty,
    badgeText: cleanText(raw.badgeText, badgeFallback),
    question,
    options: opts,
    correctIndex,
    explanationText: cleanText(raw.explanationText, ''),
    ...(cipherVisualMode ? { cipherVisualMode } : {}),
    ...(cleanText(raw.engagementCtaText)
      ? { engagementCtaText: cleanText(raw.engagementCtaText) }
      : {}),
    ...(raw.commentBaitCliffhanger === true ? { commentBaitCliffhanger: true } : {}),
    ...(cleanText(raw.visualPromptHint) ? { visualPromptHint: cleanText(raw.visualPromptHint) } : {}),
    ...(cleanText(raw.revealVisualHint) ? { revealVisualHint: cleanText(raw.revealVisualHint) } : {}),
    ...(sceneDurationSec ? { sceneDurationSec } : {}),
    ...(speakerNames ? { speakerNames } : {}),
    ...(sceneAction ? { sceneAction } : {}),
    ...(reminderMood ? { reminderMood } : {}),
  };
}

export function normalizeDirectorPlan(
  rawPlan: Record<string, unknown>,
  fallbackBrief = ''
): AiStudioDirectorPlan {
  const rawSlides = Array.isArray(rawPlan.slides) ? rawPlan.slides : [];
  const slides: AiStudioDirectorSlide[] = rawSlides
    .map((s, i) =>
      s && typeof s === 'object' ? normalizeDirectorSlide(s as Record<string, unknown>, i) : null
    )
    .filter((s): s is AiStudioDirectorSlide => s !== null)
    .slice(0, 60);

  const rawRatio = cleanText(rawPlan.aspectRatio);
  const aspectRatio: VideoAspectRatio =
    rawRatio === '16:9' || rawRatio === '1:1' || rawRatio === '9:16'
      ? rawRatio
      : slides.length >= 8
        ? '16:9'
        : '9:16';

  const rawPreset = cleanText(rawPlan.presetId) as PresetId;
  const presetId: PresetId = VALID_DIRECTOR_PRESETS.has(rawPreset)
    ? rawPreset
    : aspectRatio === '16:9'
      ? 'marathonGrandArena'
      : 'neonCyber';

  const rawWide = cleanText(rawPlan.wideLayoutMode);
  const wideLayoutMode: WideLayoutMode =
    aspectRatio === '16:9'
      ? rawWide === 'centered'
        ? 'centered'
        : 'tvSidebar'
      : 'centered';

  const rawVoice = cleanText(rawPlan.preferredAiVoice) as DirectorAiVoice;
  const preferredAiVoice: DirectorAiVoice = VALID_VOICES.has(rawVoice)
    ? rawVoice
    : aspectRatio === '16:9'
      ? 'Charon'
      : 'Puck';

  const rawTiming = cleanText(rawPlan.timingProfile) as DirectorTimingProfile;
  const timingProfile: DirectorTimingProfile =
    rawTiming === 'fastShorts' || rawTiming === 'balanced' || rawTiming === 'marathonLong'
      ? rawTiming
      : aspectRatio === '9:16' && slides.length <= 5
        ? 'fastShorts'
        : slides.length >= 10
          ? 'marathonLong'
          : 'balanced';

  const rawEndCta = cleanText(rawPlan.endCtaStyle) as EndCtaStyle;
  const endCtaStyle: EndCtaStyle = VALID_END_CTA.has(rawEndCta)
    ? rawEndCta
    : 'commentChallenge';

  const rawMidRoll = Number(rawPlan.insertMidRollEvery);
  const insertMidRollEvery =
    Number.isFinite(rawMidRoll) && rawMidRoll >= 3 && rawMidRoll <= 12
      ? Math.round(rawMidRoll)
      : slides.length >= 10
        ? 5
        : 0;

  return {
    projectTitle:
      cleanText(rawPlan.projectTitle) ||
      cleanText(fallbackBrief).slice(0, 48) ||
      `إنتاج ذكي (${slides.length} فقرات)`,
    directorSummary:
      cleanText(rawPlan.directorSummary) ||
      `تم تصميم ${slides.length} فقرات متكاملة بتنسيق ${aspectRatio} مع الإخراج البصري والصوتي.`,
    aspectRatio,
    presetId,
    wideLayoutMode,
    preferredAiVoice,
    timingProfile,
    introHookText:
      cleanText(rawPlan.introHookText) ||
      (slides.length <= 4
        ? '98% يفشلون في اللغز الأخير! هل تكمل التحدي؟ 🔥'
        : `تحدي ذكاء متكامل من ${slides.length} مراحل — هل أنت مستعد؟ 🏆`),
    introBumperSubtitle: cleanText(rawPlan.introBumperSubtitle) || undefined,
    endCardText:
      cleanText(rawPlan.endCardText) ||
      `كم نقطة جمعت من ${slides.length}؟ اكتب نتيجتك في التعليقات! 🏆`,
    endCtaStyle,
    insertMidRollEvery,
    shouldGenerateImages: Boolean(rawPlan.shouldGenerateImages),
    shouldGenerateRevealImages: Boolean(rawPlan.shouldGenerateRevealImages),
    shouldGenerateVoice: rawPlan.shouldGenerateVoice !== false,
    slides,
  };
}

export function timingFromDirectorProfile(profile: DirectorTimingProfile): TimingSettings {
  if (profile === 'fastShorts') {
    return {
      ...DEFAULT_TIMING,
      introHold: 0.3,
      questionReadDelay: 2.2,
      optionStaggerDelay: 0.9,
      thinkingDuration: 5,
      suspenseDuration: 0.9,
      revealHoldDuration: 2.6,
      transitionGap: 0.4,
      storySceneDuration: 4.0,
      escalatingSpeed: true,
      escalatingStepSeconds: 0.4,
      escalatingMinSeconds: 3.0,
    };
  }
  if (profile === 'marathonLong') {
    return {
      ...DEFAULT_TIMING,
      introHold: 0.5,
      questionReadDelay: 3.3,
      optionStaggerDelay: 1.35,
      thinkingDuration: 11,
      suspenseDuration: 1.7,
      revealHoldDuration: 4.6,
      transitionGap: 0.65,
      storySceneDuration: 4.8,
      escalatingSpeed: false,
    };
  }
  return {
    ...DEFAULT_TIMING,
    introHold: 0.4,
    questionReadDelay: 2.7,
    optionStaggerDelay: 1.1,
    thinkingDuration: 7,
    suspenseDuration: 1.2,
    revealHoldDuration: 3.6,
    transitionGap: 0.5,
    storySceneDuration: 4.4,
    escalatingSpeed: false,
  };
}

/**
 * Converts a validated AI Director plan + optional user overrides into full Studio entities
 * ready for immediate preview, visual art generation, voice synthesis, and project insertion.
 */
export function materializeDirectorProject(
  plan: AiStudioDirectorPlan,
  overrides?: DirectorBuildOverrides
): MaterializedDirectorProject {
  const aspectRatio: VideoAspectRatio =
    overrides?.aspectRatioPref && overrides.aspectRatioPref !== 'auto'
      ? overrides.aspectRatioPref
      : plan.aspectRatio;

  const wideLayoutMode: WideLayoutMode =
    aspectRatio === '16:9' ? (plan.wideLayoutMode === 'centered' ? 'centered' : 'tvSidebar') : 'centered';

  const presetId: PresetId = VALID_DIRECTOR_PRESETS.has(plan.presetId)
    ? plan.presetId
    : aspectRatio === '16:9'
      ? 'marathonGrandArena'
      : 'neonCyber';

  const shouldGenerateImages =
    overrides?.imagePref === 'always'
      ? true
      : overrides?.imagePref === 'none'
        ? false
        : plan.shouldGenerateImages;

  const shouldGenerateRevealImages =
    overrides?.revealImagePref === 'always'
      ? true
      : overrides?.revealImagePref === 'none'
        ? false
        : plan.shouldGenerateRevealImages;

  const shouldGenerateVoice =
    overrides?.voicePref === 'always'
      ? true
      : overrides?.voicePref === 'none'
        ? false
        : plan.shouldGenerateVoice;

  const visualTasks: DirectorVisualTask[] = [];
  const rawSlides: QuestionSlide[] = plan.slides.map((s, idx) => {
    const id = createUniqueId(`dir-s${idx + 1}`);
    const wantsMainArt =
      shouldGenerateImages ||
      Boolean(s.visualPromptHint && s.visualPromptHint.length > 4) ||
      SLIDE_TYPES_NEEDING_PUZZLE_ART.has(s.slideType);
    const wantsRevealArt =
      !isNarrativeSlideType(s.slideType) &&
      (shouldGenerateRevealImages || Boolean(s.revealVisualHint && s.revealVisualHint.length > 4));

    if ((wantsMainArt || wantsRevealArt) && overrides?.imagePref !== 'none') {
      visualTasks.push({
        slideId: id,
        slideIndex: idx,
        question: s.question,
        categoryLabel: CATEGORY_ARABIC_LABEL[s.category] || 'ألغاز وتفكير',
        questionHint: wantsMainArt
          ? s.visualPromptHint || s.question
          : undefined,
        revealHint:
          wantsRevealArt && overrides?.revealImagePref !== 'none'
            ? s.revealVisualHint ||
              `${s.explanationText || s.options[s.correctIndex] || ''} (دليل وكشف اللغز)`
            : undefined,
        explanationText: s.explanationText,
      });
    } else if (wantsRevealArt && overrides?.revealImagePref !== 'none') {
      visualTasks.push({
        slideId: id,
        slideIndex: idx,
        question: s.question,
        categoryLabel: CATEGORY_ARABIC_LABEL[s.category] || 'ألغاز وتفكير',
        revealHint:
          s.revealVisualHint ||
          `${s.explanationText || s.options[s.correctIndex] || ''} (دليل وكشف اللغز)`,
        explanationText: s.explanationText,
      });
    }

    return {
      id,
      slideType: s.slideType,
      category: s.category,
      difficulty: s.difficulty,
      badgeText: s.badgeText,
      question: s.question,
      options: [...s.options] as [string, string, string, string],
      correctIndex: s.correctIndex,
      explanationText: s.explanationText,
      ...(s.cipherVisualMode ? { cipherVisualMode: s.cipherVisualMode } : {}),
      ...(s.engagementCtaText
        ? {
            engagementCtaText: s.engagementCtaText,
            engagementCtaDuration: 2.2,
          }
        : {}),
      ...(s.commentBaitCliffhanger ? { commentBaitCliffhanger: true } : {}),
      ...(s.sceneDurationSec ? { sceneDurationSec: s.sceneDurationSec } : {}),
      ...(s.speakerNames ? { speakerNames: s.speakerNames } : {}),
      ...(s.sceneAction ? { sceneAction: s.sceneAction } : {}),
      ...(s.reminderMood ? { reminderMood: s.reminderMood } : {}),
    };
  });

  const effectiveMidRoll =
    overrides?.midRollEveryOverride !== undefined && overrides.midRollEveryOverride !== 'auto'
      ? overrides.midRollEveryOverride
      : plan.insertMidRollEvery;

  const finalSlides =
    effectiveMidRoll >= 3 && rawSlides.length >= effectiveMidRoll + 2
      ? insertMidRollBreakSlides(
          rawSlides,
          effectiveMidRoll,
          '⚡ استراحة سريعة — اضغط لايك وتابع المستوى الأصعب!'
        )
      : rawSlides;

  const hasCluesOrExplanations = finalSlides.some((s) => Boolean(s.explanationText?.trim()));
  const styledTemplate = applyStudioThemePreset(
    {
      ...DEFAULT_TEMPLATE,
      aspectRatio,
      wideLayoutMode,
      splitScreenEnabled: aspectRatio === '16:9' ? false : DEFAULT_TEMPLATE.splitScreenEnabled,
      showIntroHook: true,
      introHookStyle: aspectRatio === '16:9' ? 'channelBumper' : 'instantViral',
      introHookText: plan.introHookText,
      introBumperSubtitle: plan.introBumperSubtitle || (aspectRatio === '16:9' ? plan.directorSummary.slice(0, 72) : undefined),
      introHookDuration: aspectRatio === '16:9' ? 2.6 : 1.5,
      showVideoProgressBar: true,
      showProgressCounter: true,
      showExplanationOnReveal: hasCluesOrExplanations ? true : DEFAULT_TEMPLATE.showExplanationOnReveal,
      showIqMeter: finalSlides.length >= 3,
      iqStartValue: 92,
      showDynamicCaptions: true,
      dynamicCaptionStyle: aspectRatio === '16:9' ? 'pillKaraoke' : 'viralPop',
      dynamicCaptionY: aspectRatio === '16:9' ? 89 : 85,
      showEndCard: true,
      endCardText: plan.endCardText,
      endCtaStyle: plan.endCtaStyle,
      showEndSubscribeCta: true,
    },
    presetId
  );

  // Respect aspect ratio layout geometry cleanly
  if (aspectRatio === '16:9') {
    styledTemplate.questionY = 25;
    styledTemplate.optionsStartY = 47;
    styledTemplate.timerY = 40;
    styledTemplate.wideLayoutMode = wideLayoutMode;
    styledTemplate.splitScreenEnabled = false;
  } else if (aspectRatio === '1:1') {
    styledTemplate.questionY = 25;
    styledTemplate.optionsStartY = 48;
    styledTemplate.timerY = 40;
    styledTemplate.splitScreenEnabled = false;
    styledTemplate.wideLayoutMode = 'centered';
  } else {
    styledTemplate.wideLayoutMode = 'centered';
  }

  const timing = timingFromDirectorProfile(plan.timingProfile);
  const project: QuizProject = {
    id: createUniqueId('director-proj'),
    name: plan.projectTitle,
    workspaceType: finalSlides.every((s) => isNarrativeSlideType(s.slideType))
      ? 'narrative'
      : 'quiz4',
    primaryGameType: finalSlides[0]?.slideType || 'multiple',
    schemaVersion: 9,
    preferredAiVoice: plan.preferredAiVoice,
    slides: finalSlides,
    template: styledTemplate,
    timing,
    audio: cloneAudioSettings(DEFAULT_AUDIO),
    updatedAt: Date.now(),
  };

  const totalDurationSec = getTotalDuration(
    finalSlides,
    timing,
    project.audio,
    styledTemplate
  );
  const { chaptersText } = generateYouTubeChaptersFromProject(project);

  return {
    project,
    slides: finalSlides,
    templatePatch: styledTemplate,
    timingPatch: timing,
    presetId,
    chaptersText,
    totalDurationSec,
    estimatedMinutes: Math.round((totalDurationSec / 60) * 10) / 10,
    visualTasks,
    shouldGenerateImages,
    shouldGenerateRevealImages,
    shouldGenerateVoice,
  };
}
