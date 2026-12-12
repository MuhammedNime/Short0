import {
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  PresetId,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  TemplateSettings,
  TimingSettings,
  VideoAspectRatio,
  applyStudioThemePreset,
  cloneAudioSettings,
  createUniqueId,
  getTotalDuration,
} from '../types/quiz';
import {
  generateYouTubeChaptersFromProject,
  insertMidRollBreakSlides,
} from './compilationBuilder';

/**
 * Pure non-destructive layout & typography adapter for switching any template cleanly
 * between 9:16 (Vertical Shorts), 16:9 (Horizontal YouTube), and 1:1 (Square Social).
 */
export function adaptTemplateForAspectRatio(
  template: TemplateSettings,
  targetRatio: VideoAspectRatio
): TemplateSettings {
  const prevRatio = template.aspectRatio;
  if (prevRatio === targetRatio) {
    return { ...template };
  }

  const next: TemplateSettings = {
    ...template,
    aspectRatio: targetRatio,
    prizeLadderAmounts: template.prizeLadderAmounts
      ? [...template.prizeLadderAmounts]
      : undefined,
    presenterCommands: template.presenterCommands
      ? { ...template.presenterCommands }
      : undefined,
    avatarAutoBehaviors: template.avatarAutoBehaviors
      ? { ...template.avatarAutoBehaviors }
      : undefined,
  };

  if (targetRatio === '16:9') {
    next.splitScreenEnabled = false;
    next.badgeY = Math.min(18, Math.max(7, template.badgeY ?? 10));
    next.questionY = 25;
    next.questionWidth = Math.max(70, Math.min(88, template.questionWidth || 78));
    next.questionFontSize = Math.min(48, Math.max(36, template.questionFontSize || 42));
    next.optionsLayout = template.optionsLayout === 'vertical' ? 'grid2x2' : template.optionsLayout;
    next.optionsStartY = 47;
    next.optionsWidth = Math.max(72, Math.min(90, template.optionsWidth || 80));
    next.optionHeight = Math.min(106, Math.max(82, template.optionHeight || 92));
    next.optionFontSize = Math.min(36, Math.max(28, template.optionFontSize || 32));
    next.timerY = 40;
    next.dynamicCaptionY = 88;
    next.presenterScale = Math.min(105, Math.max(75, template.presenterScale ?? 90));
    next.wideLayoutMode =
      template.wideLayoutMode && template.wideLayoutMode !== 'centered'
        ? template.wideLayoutMode
        : 'tvSidebar';
  } else if (targetRatio === '9:16') {
    next.wideLayoutMode = 'centered';
    next.badgeY = Math.min(18, Math.max(10, template.badgeY ?? 12));
    next.questionY = 27;
    next.questionWidth = Math.max(82, Math.min(94, template.questionWidth || 88));
    next.questionFontSize = Math.min(54, Math.max(40, template.questionFontSize || 46));
    next.optionsStartY = 48;
    next.optionsWidth = Math.max(84, Math.min(94, template.optionsWidth || 90));
    next.optionHeight = Math.min(126, Math.max(92, template.optionHeight || 104));
    next.optionFontSize = Math.min(40, Math.max(30, template.optionFontSize || 34));
    next.timerY = 41;
    next.dynamicCaptionY = 85;
    next.presenterScale = Math.min(115, Math.max(85, template.presenterScale ?? 96));
  } else {
    // 1:1 Square
    next.splitScreenEnabled = false;
    next.wideLayoutMode = 'centered';
    next.badgeY = 10;
    next.questionY = 25;
    next.questionWidth = 88;
    next.questionFontSize = Math.min(46, Math.max(36, template.questionFontSize || 42));
    next.optionsLayout = template.optionsLayout === 'vertical' ? 'grid2x2' : template.optionsLayout;
    next.optionsStartY = 48;
    next.optionsWidth = 88;
    next.optionHeight = 96;
    next.optionFontSize = Math.min(35, Math.max(27, template.optionFontSize || 31));
    next.timerY = 40;
    next.dynamicCaptionY = 87;
  }

  return next;
}

export interface Escalating3PresetMeta {
  id: string;
  label: string;
  emoji: string;
  description: string;
  category: QuizCategory;
}

export const ESCALATING_3_PRESETS: Escalating3PresetMeta[] = [
  {
    id: 'onlyPuzzleMix',
    label: 'خلطة «لغز فقط» البصرية',
    emoji: '🧩',
    description: 'مستوى سهل (اختلاف بصري) ← متوسط (ذاكرة سريعة) ← عبقري (كلمة مخفية)',
    category: 'general',
  },
  {
    id: 'quranOpticalMix',
    label: 'السور والكلمات المخفية 🕌',
    emoji: '🌙',
    description: 'استخرج اسم السورة المخفي في الشبكة البصرية ثم اختبار الذاكرة والختام العبقري',
    category: 'islamic',
  },
  {
    id: 'smartSpeedMix',
    label: 'تحدي الأذكياء والسرعة ⚡',
    emoji: '🧠',
    description: '3 مستويات متدرجة في التركيز والرياضيات والمنطق مع تشويق التعليقات',
    category: 'math',
  },
];

export interface Escalating3BuildResult {
  project: QuizProject;
  slides: QuestionSlide[];
  templatePatch: Partial<TemplateSettings>;
  timingPatch: Partial<TimingSettings>;
}

/**
 * Builds the viral 3-level escalating Shorts formula ("لغز فقط" Shorts DNA):
 * 🟢 Level 1 (Easy -> Like CTA) -> 🟡 Level 2 (Medium -> Subscribe CTA) -> 🔴 Level 3 (Genius -> Comment CTA)
 */
export function buildEscalating3ShortsPackage(opts?: {
  presetPackId?: string;
  topic?: string;
  category?: QuizCategory;
  presetId?: PresetId;
  cliffhangerOnFinal?: boolean;
}): Escalating3BuildResult {
  const packId = opts?.presetPackId || 'onlyPuzzleMix';
  const packMeta =
    ESCALATING_3_PRESETS.find((p) => p.id === packId) ?? ESCALATING_3_PRESETS[0];
  const category = opts?.category ?? packMeta.category;
  const cliffOnLast = opts?.cliffhangerOnFinal ?? false;

  let slides: QuestionSlide[];
  let hookText = '98% يفشلون في اللغز الثالث! هل تصل للنهاية؟ 🔥';

  if (packId === 'quranOpticalMix') {
    hookText = 'المسلم الذكي فقط يكتشف السورة الثالثة! 🕌🔥';
    slides = [
      {
        id: createUniqueId('esc3-q1'),
        slideType: 'wordCipher',
        cipherVisualMode: 'opticalGrid',
        category: 'islamic',
        difficulty: 'easy',
        badgeText: '🟢 المستوى 1 · سهل (90% ينجحون)',
        question: 'استخرج اسم السورة القرآنية المخفية داخل الشبكة البصرية!',
        options: ['الفاتحة', 'تُسمى أم الكتاب والسبع المثاني', '7 حروف', ''],
        correctIndex: 0,
        explanationText: 'سورة الفاتحة هي أعظم سورة في القرآن الكريم.',
        engagementCtaText: 'لو استخرجتها قبل انتهاء الوقت 👍 حط لايك بسرعة!',
        engagementCtaDuration: 2.0,
      },
      {
        id: createUniqueId('esc3-q2'),
        slideType: 'memoryFlash',
        category: 'islamic',
        difficulty: 'medium',
        badgeText: '🟡 المستوى 2 · متوسط (40% فقط)',
        question: 'احفظ الأماكن خلال ثانيتين! أين يقع رمز المصحف 📖؟',
        options: ['🕌 🌙 ⭐ 📿 🕋 📖 🕊️ 🌴 💡', '📖', '6', ''],
        correctIndex: 0,
        explanationText: 'المصحف 📖 كان في الخانة رقم 6!',
        engagementCtaText: 'ممتاز! هل وصلت للمستوى الأصعب؟ اشترك بالقناة الآن 🔔',
        engagementCtaDuration: 2.1,
      },
      {
        id: createUniqueId('esc3-q3'),
        slideType: 'wordCipher',
        cipherVisualMode: 'opticalGrid',
        category: 'islamic',
        difficulty: 'hard',
        badgeText: '🔴 المستوى 3 · عبقري (1% فقط!)',
        question: 'اختبار قوة النظر: استخرج اسم السورة التي تعدل ثلث القرآن!',
        options: ['الإخلاص', 'سورة قصيرة تصف وحدانية الله عز وجل', '7 حروف', ''],
        correctIndex: 0,
        explanationText: 'سورة الإخلاص (قل هو الله أحد) تعدل ثلث القرآن في الأجر.',
        commentBaitCliffhanger: cliffOnLast,
        engagementCtaText: cliffOnLast
          ? 'اكتب اسم السورة في التعليقات الآن إذا اكتشفتها! 👇💬'
          : 'العبقري فقط يحل الثالث! اكتب كم من 3 جمعت بالتعليقات 👇',
        engagementCtaDuration: 2.2,
      },
    ];
  } else if (packId === 'smartSpeedMix') {
    hookText = 'تحدي الـ 1%: أجب على المستويات الثلاثة دون خطأ! ⚡';
    slides = [
      {
        id: createUniqueId('esc3-s1'),
        slideType: 'oddOneOut',
        category: 'math',
        difficulty: 'easy',
        badgeText: '🟢 المستوى 1 · سهل (90% ينجحون)',
        question: 'أوجد الرمز المختلف وسط الشبكة قبل انتهاء العداد! 👀',
        options: ['🔷', '🔹', 'ركّز في الحجم والشكل', ''],
        correctIndex: 1,
        explanationText: 'المعين الصغير 🔹 هو العنصر الدخيل!',
        engagementCtaText: 'حلّيت الأول بسهولة؟ 👍 حط لايك وتابع التحدي!',
        engagementCtaDuration: 2.0,
      },
      {
        id: createUniqueId('esc3-s2'),
        slideType: 'stroopTest',
        category: 'general',
        difficulty: 'medium',
        badgeText: '🟡 المستوى 2 · متوسط (40% فقط)',
        question: 'اختبار الدماغ: انطق لون الحبر الحقيقي ولا تقرأ الكلمة! 🎨',
        options: ['أخضر', 'أصفر', 'اللون الحقيقي هو: أصفر 🟡', ''],
        correctIndex: 0,
        explanationText: 'الدماغ يميل لقراءة النص أولاً قبل تمييز اللون!',
        engagementCtaText: 'صمدت أمام خدعة الدماغ؟ اشترك معنا للمستوى الأخير! 🔔',
        engagementCtaDuration: 2.0,
      },
      {
        id: createUniqueId('esc3-s3'),
        slideType: 'multiple',
        category: 'math',
        difficulty: 'hard',
        badgeText: '🔴 المستوى 3 · عبقري (1% فقط!)',
        question: 'لغز حسابي سريع: إذا كان $2 + 3 = 10$ و $7 + 2 = 63$ فكم يساوي $6 + 5$؟',
        options: ['66', '55', '30', '61'],
        correctIndex: 0,
        explanationText: 'القاعدة: اجمع الرقمين ثم اضرب بالرقم الأول ← (6+5)×6 = 66.',
        commentBaitCliffhanger: cliffOnLast,
        engagementCtaText: 'فكّيت شفرة المعادلة؟ اكتب نتيجتك من 3 بالتعليقات 👇💬',
        engagementCtaDuration: 2.2,
      },
    ];
  } else {
    slides = [
      {
        id: createUniqueId('esc3-m1'),
        slideType: 'oddOneOut',
        category: 'general',
        difficulty: 'easy',
        badgeText: '🟢 المستوى 1 · سهل (90% ينجحون)',
        question: 'قوة الملاحظة: اكتشف التفاحة المختلفة خلال 4 ثوانٍ! 👀',
        options: ['🍎', '🍅', 'تلميح: واحدة منها ليست تفاحة!', ''],
        correctIndex: 1,
        explanationText: 'الطماطم 🍅 كانت متخفية وسط التفاح الأحمر!',
        engagementCtaText: 'لو لقيتها في ثانية 👍 اضغط لايك بسرعة!',
        engagementCtaDuration: 2.0,
      },
      {
        id: createUniqueId('esc3-m2'),
        slideType: 'memoryFlash',
        category: 'general',
        difficulty: 'medium',
        badgeText: '🟡 المستوى 2 · متوسط (40% فقط)',
        question: 'احفظ أماكن الرموز! أين اختبأ رمز الألماس 💎؟',
        options: ['⚡ 🔥 💎 🦁 👑 🚀 🎯 🌙 🧩', '💎', '3', ''],
        correctIndex: 0,
        explanationText: 'رمز الألماس 💎 كان في الخانة رقم 3!',
        engagementCtaText: 'ذاكرتك قوية؟ اشترك معنا وجرّب لغز العباقرة! 🔔',
        engagementCtaDuration: 2.0,
      },
      {
        id: createUniqueId('esc3-m3'),
        slideType: 'wordCipher',
        cipherVisualMode: 'opticalGrid',
        category: 'general',
        difficulty: 'hard',
        badgeText: '🔴 المستوى 3 · عبقري (1% فقط!)',
        question: 'العباقرة فقط: استخرج الكلمة السرية من داخل الخطوط المموهة!',
        options: ['القدس', 'مدينة تاريخية مقدسة عريقة', '5 حروف', ''],
        correctIndex: 0,
        explanationText: 'الكلمة السرية المخفية هي: القدس 🇵🇸',
        commentBaitCliffhanger: cliffOnLast,
        engagementCtaText: 'كم من 3 حلّيت صح؟ اكتبها في التعليقات الآن 👇💬',
        engagementCtaDuration: 2.2,
      },
    ];
  }

  const styledTemplate = applyStudioThemePreset(
    {
      ...DEFAULT_TEMPLATE,
      aspectRatio: '9:16',
      showIntroHook: true,
      introHookStyle: 'instantViral',
      introHookText: hookText,
      introHookDuration: 1.4,
      showVideoProgressBar: true,
      showProgressCounter: true,
      showIqMeter: true,
      iqStartValue: 95,
      showDynamicCaptions: true,
      dynamicCaptionStyle: 'viralPop',
      showEndCard: true,
      endCardText: 'كم جبت من 3؟ اكتب نتيجتك في التعليقات! 🏆',
      endCtaStyle: 'commentChallenge',
      showEndSubscribeCta: true,
    },
    opts?.presetId || 'neonCyber'
  );

  const timing: TimingSettings = {
    ...DEFAULT_TIMING,
    thinkingDuration: 5,
    suspenseDuration: 0.9,
    revealHoldDuration: 2.4,
    escalatingSpeed: true,
    escalatingStepSeconds: 0.5,
    escalatingMinSeconds: 3.0,
  };

  const project: QuizProject = {
    id: createUniqueId('esc3'),
    name: `${packMeta.emoji} ${opts?.topic?.trim() || packMeta.label} (شورتس 9:16)`,
    workspaceType: 'viralTrends',
    primaryGameType: slides[0].slideType,
    schemaVersion: 9,
    preferredAiVoice: 'Puck',
    slides,
    template: styledTemplate,
    timing,
    audio: cloneAudioSettings(DEFAULT_AUDIO),
    updatedAt: Date.now(),
  };

  return {
    project,
    slides,
    templatePatch: styledTemplate,
    timingPatch: timing,
  };
}

export interface AlternatingMarathonResult {
  project: QuizProject;
  slides: QuestionSlide[];
  templatePatch: Partial<TemplateSettings>;
  timingPatch: Partial<TimingSettings>;
  chaptersText: string;
  totalDurationSec: number;
  estimatedMinutes: number;
}

/**
 * Builds a complete 20-riddle Alternating Long-Form YouTube Marathon (16:9 · ~9:00 minutes)
 * modeled on the high-retention formula of "لغز فقط":
 * - Alternates across Detective Clues, Optical Camouflaged Words, Odd-One-Out, Memory Flash, Emoji Puzzles & Visual Spot-Diff
 * - Escalates smoothly across 4 Difficulty Tiers (1-5 Easy, 6-10 Medium, 11-15 Hard, 16-20 Genius)
 * - Auto-inserts Mid-Roll Bumper cards every 5 riddles + strategic Like / Subscribe / Comment CTAs
 * - Computes copy-ready YouTube Chapters
 */
export function buildAlternating20MarathonPackage(opts?: {
  topic?: string;
  presetId?: PresetId;
  targetCount?: number;
}): AlternatingMarathonResult {
  const safeCount = Math.max(5, Math.min(60, Math.round(Number(opts?.targetCount ?? 20) || 20)));

  const rawPool: QuestionSlide[] = [
    // --- STAGE 1: EASY WARM-UP (1..5) ---
    {
      id: createUniqueId('mar20-1'),
      slideType: 'oddOneOut',
      category: 'general',
      difficulty: 'easy',
      badgeText: '🟢 المرحلة 1 · لغز 1/20 (ملاحظة)',
      question: 'ابدأ التسخين: أين الثمرة المختلفة وسط المجموعة؟ 👀',
      options: ['🍋', '🍐', 'اختبار سرعة العين الأول', ''],
      correctIndex: 1,
      explanationText: 'الكمثرى 🍐 مختلفة عن الليمون الأصفر!',
    },
    {
      id: createUniqueId('mar20-2'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'easy',
      badgeText: '🟢 المرحلة 1 · لغز 2/20 (تحقيق)',
      question: 'لغز المحقق: أي حيوان لا يشرب الماء طوال حياته تقريباً؟ 🔍',
      options: [
        'يعيش في صحاري أستراليا الجافة',
        'يستخلص الرطوبة كاملة من البذور التي يأكلها',
        'يشبه الفأر القافز بذيل طويل',
        'الجرذ الكنغري',
      ],
      correctIndex: 3,
      explanationText: 'الجرذ الكنغري يستمد الماء من أكسدة الطعام داخل جسمه!',
    },
    {
      id: createUniqueId('mar20-3'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'geography',
      difficulty: 'easy',
      badgeText: '🟢 المرحلة 1 · لغز 3/20 (خداع بصري)',
      question: 'استخرج اسم العاصمة العربية المخفية داخل الشبكة البصرية!',
      options: ['دمشق', 'أقدم عاصمة مأهولة بالتاريخ', '4 حروف', ''],
      correctIndex: 0,
      explanationText: 'دمشق الفيحاء من أقدم المدن المأهولة في العالم.',
    },
    {
      id: createUniqueId('mar20-4'),
      slideType: 'emojiPuzzle',
      category: 'science',
      difficulty: 'easy',
      badgeText: '🟢 المرحلة 1 · لغز 4/20 (إيموجي)',
      question: 'فكّ شيفرة الإيموجي: ما هذا الكوكب؟ 🪐',
      options: ['🔴 🏜️ 🚀', 'الكوكب الرابع في المجموعة الشمسية', 'المريخ', ''],
      correctIndex: 2,
      explanationText: 'يُلقب المريخ بالكوكب الأحمر لكثرة أكسيد الحديد على سطحه.',
      engagementCtaText: 'إذا حلّيت أول 4 ألغاز 👍 اضغط لايك لنكمل التحدي!',
      engagementCtaDuration: 2.3,
    },
    {
      id: createUniqueId('mar20-5'),
      slideType: 'memoryFlash',
      category: 'general',
      difficulty: 'easy',
      badgeText: '🟢 المرحلة 1 · لغز 5/20 (ذاكرة)',
      question: 'احفظ الخريطة البصرية! في أي خانة كان رمز الصاروخ 🚀؟',
      options: ['⚽ 🎯 🔥 💡 🚀 👑 🍎 ⭐ 💎', '🚀', '5', ''],
      correctIndex: 0,
      explanationText: 'الصاروخ 🚀 كان في المنتصف تماماً (الخانة #5).',
    },

    // --- STAGE 2: MEDIUM CHALLENGE (6..10) ---
    {
      id: createUniqueId('mar20-6'),
      slideType: 'clues',
      category: 'history',
      difficulty: 'medium',
      badgeText: '🟡 المرحلة 2 · لغز 6/20 (تحقيق)',
      question: 'قضية غامضة: أي من الشخصيات الثلاث لم تكن في رحلة القمر؟ 🔍',
      options: [
        'نيل أرمسترونغ — قائد أبولو 11',
        'باز ألدرين — ثاني من مشى على القمر',
        'يوري غاغارين — أول إنسان في الفضاء عام 1961',
        'يوري غاغارين',
      ],
      correctIndex: 3,
      explanationText: 'غاغارين طار في مدار الأرض السوفيتي ولم يهبط على القمر.',
    },
    {
      id: createUniqueId('mar20-7'),
      slideType: 'oddOneOut',
      category: 'general',
      difficulty: 'medium',
      badgeText: '🟡 المرحلة 2 · لغز 7/20 (ملاحظة)',
      question: 'يزداد التمويه الآن! أين الوجه المختلف خلال 8 ثوانٍ؟ 👀',
      options: ['😀', '😃', 'انظر بدقة إلى شكل العينين', ''],
      correctIndex: 1,
      explanationText: 'الوجه ذو العينين الواسعتين 😃 هو الدخيل الوحيد!',
    },
    {
      id: createUniqueId('mar20-8'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'islamic',
      difficulty: 'medium',
      badgeText: '🟡 المرحلة 2 · لغز 8/20 (سورة مخفية)',
      question: 'قوة بصرك في القرآن: استخرج اسم السورة المخفية في الخطوط!',
      options: ['الكهف', 'سورة يُستحب قراءتها كل يوم جمعة', '5 حروف', ''],
      correctIndex: 0,
      explanationText: 'سورة الكهف نور ما بين الجمعتين.',
    },
    {
      id: createUniqueId('mar20-9'),
      slideType: 'connectionLink',
      category: 'general',
      difficulty: 'medium',
      badgeText: '🟡 المرحلة 2 · لغز 9/20 (رابط مشترك)',
      question: 'ما الشيء الواحد الذي يجمع هذه الكلمات الأربع؟ 🔗',
      options: ['نهر', 'مفتاح', 'ساعة', 'خريطة'],
      correctIndex: 0,
      explanationText: 'جميعها لها «عين» أو «رأس» أو تشير للمسار والوقت!',
    },
    {
      id: createUniqueId('mar20-10'),
      slideType: 'multiple',
      category: 'science',
      difficulty: 'medium',
      badgeText: '🟡 المرحلة 2 · لغز 10/20 (خدعة منطق)',
      question: 'لغز الغواصة: سقطت قطعة ذهب في حوض ماء مالح ثم حلو.. أين تغرق أسرع؟',
      options: ['في الماء الحلو', 'في الماء المالح', 'لا تغرق في الحالتين', 'تغرق بنفس السرعة'],
      correctIndex: 0,
      explanationText: 'الماء الحلو أقل كثافة من المالح لذلك تقل قوة الطفو وتغرق أسرع!',
      engagementCtaText: 'منتصف الماراثون! اشترك الآن وفعّل الجرس لتحدياتنا 🔔',
      engagementCtaDuration: 2.5,
    },

    // --- STAGE 3: HARD BRAIN TEASERS (11..15) ---
    {
      id: createUniqueId('mar20-11'),
      slideType: 'memoryFlash',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🟠 المرحلة 3 · لغز 11/20 (ذاكرة متقدمة)',
      question: 'ركّز بسرعة! أين اختفى المفتاح الذهبي 🔑 قبل اختفاء الشبكة؟',
      options: ['🧭 🕰️ 🏺 🔑 🛡️ 🗡️ 📜 🪙 🔭', '🔑', '4', ''],
      correctIndex: 0,
      explanationText: 'المفتاح الذهبي 🔑 كان في الخانة #4.',
    },
    {
      id: createUniqueId('mar20-12'),
      slideType: 'stroopTest',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🟠 المرحلة 3 · لغز 12/20 (ستروب)',
      question: 'تحدي الفصل الدماغي: ما لون الحبر الفعلي أمامك؟ 🎨',
      options: ['أزرق', 'أحمر', 'اللون الصحيح هو: أحمر 🔴', ''],
      correctIndex: 0,
      explanationText: 'تغلب التركيز البصري على قراءة الكلمة المضللة.',
    },
    {
      id: createUniqueId('mar20-13'),
      slideType: 'emojiPuzzle',
      category: 'literature',
      difficulty: 'hard',
      badgeText: '🟠 المرحلة 3 · لغز 13/20 (مثل عربي)',
      question: 'خمّن المثل العربي الشهير من رموز الإيموجي! 🧩',
      options: ['⏰ ⚔️ ✂️', 'حكمة مشهورة عن قيمة الزمن', 'الوقت كالسيف', ''],
      correctIndex: 2,
      explanationText: 'الوقت كالسيف إن لم تقطعه قطعك!',
    },
    {
      id: createUniqueId('mar20-14'),
      slideType: 'clues',
      category: 'technology',
      difficulty: 'hard',
      badgeText: '🟠 المرحلة 3 · لغز 14/20 (ألغاز ذكاء)',
      question: 'لغز المحقق الذكي: شيء كلما أخذت منه كَبُر واتسع.. ما هو؟ 🔍',
      options: [
        'يزداد حجمه كلما أزلت منه',
        'تراه في الأرض أو الجدران',
        'لا يمكن لمسه أو وزنه بمفرده',
        'الحفرة',
      ],
      correctIndex: 3,
      explanationText: 'الحفرة تكبر كلما أخذت من ترابها!',
    },
    {
      id: createUniqueId('mar20-15'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'science',
      difficulty: 'hard',
      badgeText: '🟠 المرحلة 3 · لغز 15/20 (بصري صعب)',
      question: 'مستوى صعب: استخرج اسم المعدن السائل الوحيد المخفي بالشبكة!',
      options: ['الزئبق', 'معدن فضي سائل في حرارة الغرفة', '6 حروف', ''],
      correctIndex: 0,
      explanationText: 'الزئبق هو الفلز الوحيد الذي يبقى سائلاً في درجة حرارة الغرفة.',
      engagementCtaText: 'كم لغزاً حلّيت حتى الآن؟ اكتب نتيجتك قبل المرحلة التالية 👇💬',
      engagementCtaDuration: 2.5,
    },

    // --- STAGE 4: GENIUS FINALE (16..20) ---
    {
      id: createUniqueId('mar20-16'),
      slideType: 'oddOneOut',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🔴 المرحلة 4 · لغز 16/20 (دقة قصوى)',
      question: 'للمحترفين فقط: أي قمر في الصفوف يختلف عن البقية؟ 👀',
      options: ['🌕', '🌖', 'الفرق طفيف جداً في الحافة اليمنى!', ''],
      correctIndex: 1,
      explanationText: 'القمر الأحدب 🌖 ناقص قليلاً مقارنة بالبدر المكتمل 🌕!',
    },
    {
      id: createUniqueId('mar20-17'),
      slideType: 'higherLower',
      category: 'geography',
      difficulty: 'hard',
      badgeText: '🔴 المرحلة 4 · لغز 17/20 (مقارنة)',
      question: 'أيهما يمتلك خطاً ساحلياً أطول: إندونيسيا أم روسيا؟ ⚖️',
      options: ['روسيا', '37,653 كم', 'إندونيسيا', '54,716 كم'],
      correctIndex: 0,
      explanationText: 'إندونيسيا تضم آلاف الجزر بساحل يتجاوز 54 ألف كم!',
    },
    {
      id: createUniqueId('mar20-18'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🔴 المرحلة 4 · لغز 18/20 (جريمة غامضة)',
      question: 'جريمة في القصر: قال الطاهي كنت أجهز العشاء، والبستاني يسقي الزرع رغم المطر!',
      options: [
        'الضحية وجدت في غرفة المكتب مساءً',
        'السماء كانت تمطر بغزارة وقت الجريمة',
        'من يكذب في شهادته بوضوح؟',
        'البستاني (لا يسقي أحد تحت المطر!)',
      ],
      correctIndex: 3,
      explanationText: 'سقي الحديقة أثناء المطر الغزير كذبة واضحة كشفت البستاني!',
    },
    {
      id: createUniqueId('mar20-19'),
      slideType: 'memoryFlash',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🔴 المرحلة 4 · لغز 19/20 (ذاكرة العباقرة)',
      question: 'تركيز فولاذي: في أي رقم كان رمز الساعة الرملية ⏳؟',
      options: ['⌚ ⏰ ⏱️ ⏳ 🕰️ 🔔 📢 🧲 🧭', '⏳', '4', ''],
      correctIndex: 0,
      explanationText: 'الساعة الرملية ⏳ كانت في الخانة #4 وسط الساعات المتشابهة!',
    },
    {
      id: createUniqueId('mar20-20'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'general',
      difficulty: 'hard',
      badgeText: '👑 اللغز 20 · عبقري (1%)',
      question: 'اللغز الأسطوري: استخرج الكلمة التي إذا كُسرت عَمِلَت وإذا عُقِلَت نَطَقَت!',
      options: ['البيضة', 'تنتج حياة وتنكسر بضربة خفيفة', '6 حروف', ''],
      correctIndex: 0,
      explanationText: 'البيضة لا تستعمل في الطعام إلا بعد كسرها! 🏆',
    },

    // --- EXTRA MARATHON EXPANSION PACK (21..30 FOR 25/30/40+ MARATHONS) ---
    {
      id: createUniqueId('mar20-21'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🕵️ لغز محقق إضافي (منطق)',
      question: 'سر المصعد الغريب: رجل يعيش في الطابق العاشر، يصعد للمصعد للعاشر فقط عندما تمطر!',
      options: [
        'الرجل قصير القامة ولا يصل لزر الطابق العاشر بيده',
        'لا أحد غيره يسكن الطابق العاشر',
        'يستخدم مظلته المبللة للضغط على الزر العلوي!',
        'لأنه قصير القامة ويستعمل المظلة للضغط على الزر',
      ],
      correctIndex: 3,
      explanationText: 'كشف اللغز: في الأيام الممطرة يحمل مظلة تمكنه من ضغط الزر العلوي رقم 10!',
    },
    {
      id: createUniqueId('mar20-22'),
      slideType: 'oddOneOut',
      category: 'general',
      difficulty: 'hard',
      badgeText: '👁️ قوة ملاحظة إضافية',
      question: 'دقة عين الصقر: أي نجمة في الصفوف تختلف عن البقية؟ ✨',
      options: ['⭐', '🌟', 'واحدة فقط لها وهج متقاطع إضافي', ''],
      correctIndex: 1,
      explanationText: 'النجمة المتوهجة 🌟 هي العنصر المختلف وسط النجوم العادية!',
    },
    {
      id: createUniqueId('mar20-23'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🔍 لغز الغرفة المغلقة',
      question: 'جريمة الشتاء: وُجد شخص في وسط غرفة دافئة وعلى أرضيتها بركة ماء وحبل بالسقف!',
      options: [
        'لا توجد أي كراسٍ أو طاولات في الغرفة',
        'الشمس دخلت من النافذة عصراً',
        'الماء على الأرض هو ما كان يقف فوقه الضحية',
        'وقف على قالب جليد كبير ثم ذاب!',
      ],
      correctIndex: 3,
      explanationText: 'كشف اللغز: صعد فوق لوح جليد سميك، وعندما ذاب الجليد تحوّل إلى بركة الماء!',
    },
    {
      id: createUniqueId('mar20-24'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🧩 كلمة مموهة متقدمة',
      question: 'اختبار البصر السريع: استخرج اسم الكوكب الملقب بنجمة الصباح والمساء!',
      options: ['الزهرة', 'ألمع كوكب يرى بالعين المجردة بعد القمر', '6 حروف', ''],
      correctIndex: 0,
      explanationText: 'كوكب الزهرة يعكس ضوء الشمس بكثافة بسبب غلافه الغازي الكثيف.',
    },
    {
      id: createUniqueId('mar20-25'),
      slideType: 'multiple',
      category: 'math',
      difficulty: 'hard',
      badgeText: '🧮 لغز حسابي خادع',
      question: 'سباق الماراثون: إذا تجاوزتَ المتسابق الذي في المركز الثاني، فما مركزك الآن؟',
      options: ['المركز الثاني', 'المركز الأول', 'المركز الثالث', 'الأخير'],
      correctIndex: 0,
      explanationText: 'كشف اللغز: عندما تتجاوز صاحب المركز الثاني فإنك تأخذ مكانه (الثاني) لا الأول!',
      engagementCtaText: 'وصلت للغز 25! 🔥 اضغط لايك واكتب كم نقطة جمعت حتى الآن!',
      engagementCtaDuration: 2.4,
    },
    {
      id: createUniqueId('mar20-26'),
      slideType: 'memoryFlash',
      category: 'general',
      difficulty: 'hard',
      badgeText: '⚡ ذاكرة خاطفة (متقدم)',
      question: 'اختبار 3 ثوانٍ: في أي خانة كان رمز البوصلة 🧭؟',
      options: ['🗺️ ⛵ 🏝️ 🦜 ⚓ 🧭 🪙 🔭 🌴', '🧭', '6', ''],
      correctIndex: 0,
      explanationText: 'البوصلة 🧭 كانت في الخانة #6 بجوار المرساة ⚓!',
    },
    {
      id: createUniqueId('mar20-27'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'hard',
      badgeText: '🕵️ تحقيق ذكي',
      question: 'المشتبه به الكاذب: سرقت لوحة نادرة يوم الأحد، وقال الحارس كنت أستمع لمباراة الثلاثاء!',
      options: [
        'السرقة وقعت صباح يوم الأحد',
        'الحارس زعم أن الكهرباء انقطعت فلم ير اللص',
        'راجع اليوم الذي ذكره الحارس في تبريره',
        'الحارس (يدّعي متابعة مباراة يوم الثلاثاء أثناء سرقة الأحد!)',
      ],
      correctIndex: 3,
      explanationText: 'كشف اللغز: التناقض الفاضح في التوقيت والكهرباء المقطوعة أوقع بالحارس فوراً!',
    },
    {
      id: createUniqueId('mar20-28'),
      slideType: 'emojiPuzzle',
      category: 'geography',
      difficulty: 'hard',
      badgeText: '🌍 إيموجي العجائب',
      question: 'ما هي هذه الأعجوبة الأثرية من رموز الإيموجي؟ 🏜️',
      options: ['🏜️ 🔺 🐪', 'بنيت منذ آلاف السنين في الجيزة', 'الأهرامات', ''],
      correctIndex: 2,
      explanationText: 'أهرامات الجيزة المصرية هي الأعجوبة الوحيدة الباقية من عجائب الدنيا السبع القديمة.',
    },
    {
      id: createUniqueId('mar20-29'),
      slideType: 'wordCipher',
      cipherVisualMode: 'opticalGrid',
      category: 'islamic',
      difficulty: 'hard',
      badgeText: '🌙 تحدي العباقرة (إسلامي)',
      question: 'استخرج اسم النبي الذي سُخِّر له الريح والجن وتعلّم منطق الطير!',
      options: ['سليمان', 'طلب ملكاً لا ينبغي لأحد من بعده', '6 حروف', ''],
      correctIndex: 0,
      explanationText: 'نبي الله سليمان عليه السلام آتاه الله ملكاً عظيماً وفهّمَه لغة الطير والنمل.',
    },
    {
      id: createUniqueId('mar20-30'),
      slideType: 'clues',
      category: 'general',
      difficulty: 'hard',
      badgeText: '👑 لغز القمة 30',
      question: 'لغز القمة: مدن بلا بيوت، وأنهار بلا ماء، وطرق بلا سيارات.. ما هي؟ 🔍',
      options: [
        'تُطبع على الورق أو تُعرض في الهاتف',
        'يستخدمها المسافرون لمعرفة الاتجاهات',
        'تجتمع فيها القارات والمحيطات مصغّرة',
        'الخريطة',
      ],
      correctIndex: 3,
      explanationText: 'كشف اللغز: الخريطة تضم أسماء المدن والأنهار والطرق دون وجودها مادياً!',
    },
  ];

  // Build exact targetCount slides cleanly with fresh IDs and scaled stages/badges
  const selectedSlides: QuestionSlide[] = [];
  for (let i = 0; i < safeCount; i++) {
    const src = rawPool[i % rawPool.length];
    const progressRatio = safeCount > 1 ? i / (safeCount - 1) : 1;
    const difficulty =
      progressRatio < 0.28 ? 'easy' : progressRatio < 0.62 ? 'medium' : 'hard';
    const stageLabel =
      i === safeCount - 1
        ? `👑 اللغز الأخير ${i + 1}/${safeCount} · عبقري (1%)`
        : difficulty === 'easy'
          ? `🟢 المرحلة 1 · لغز ${i + 1}/${safeCount}`
          : difficulty === 'medium'
            ? `🟡 المرحلة 2 · لغز ${i + 1}/${safeCount}`
            : `🔴 المرحلة 3 · لغز ${i + 1}/${safeCount}`;

    const clone: QuestionSlide = {
      ...src,
      id: createUniqueId(`mar-${i + 1}`),
      difficulty,
      badgeText: stageLabel,
      options: [...src.options] as [string, string, string, string],
    };

    if (i === safeCount - 1) {
      clone.engagementCtaText = `كم جبت من ${safeCount}؟ اكتب نتيجتك وتحدّ أصدقاءك في التعليقات! 🏆💬`;
      clone.engagementCtaDuration = 3.0;
    }

    selectedSlides.push(clone);
  }

  // Auto-insert Mid-Roll Transition Bumpers every 5 riddles
  const slidesWithBumpers = insertMidRollBreakSlides(
    selectedSlides,
    5,
    'الانتقال للمستوى التالي ⚡ هل ما زلت بلا أخطاء؟'
  );

  const styledTemplate = applyStudioThemePreset(
    {
      ...DEFAULT_TEMPLATE,
      aspectRatio: '16:9',
      wideLayoutMode: 'tvSidebar',
      showIntroHook: true,
      introHookStyle: 'channelBumper',
      introHookText:
        opts?.topic?.trim() || `ماراثون العباقرة: ${safeCount} لغزاً متنوعاً في قوة الملاحظة والذكاء!`,
      introBumperSubtitle: 'مستويات متصاعدة · اختبر نظرك وذاكرتك ومنطقك 🧠🔥',
      introHookDuration: 2.8,
      showVideoProgressBar: true,
      showProgressCounter: true,
      showExplanationOnReveal: true,
      showIqMeter: true,
      iqStartValue: 88,
      showDynamicCaptions: true,
      dynamicCaptionStyle: 'pillKaraoke',
      dynamicCaptionY: 89,
      showEndCard: true,
      endCardText: `تهانينا على إكمال الماراثون! كم نقطة جمعت من ${safeCount}؟ 🏆`,
      endCtaStyle: 'likeAndSubscribe',
      showEndSubscribeCta: true,
    },
    opts?.presetId || 'marathonGrandArena'
  );

  // Calibrated long-form pacing: ~25s per riddle
  const timing: TimingSettings = {
    ...DEFAULT_TIMING,
    introHold: 0.5,
    questionReadDelay: 3.4,
    optionStaggerDelay: 1.4,
    thinkingDuration: 12,
    suspenseDuration: 1.8,
    revealHoldDuration: 4.5,
    transitionGap: 0.65,
    storySceneDuration: 4.8,
    escalatingSpeed: false,
  };

  const approxMinutes = Math.max(2, Math.round((safeCount * 25) / 60));
  const project: QuizProject = {
    id: createUniqueId(`marathon${safeCount}`),
    name: opts?.topic?.trim() || `🏆 ماراثون الـ ${safeCount} لغزاً المتنوع (16:9 · ~${approxMinutes} د)`,
    workspaceType: 'quiz4',
    schemaVersion: 9,
    preferredAiVoice: 'Charon',
    slides: slidesWithBumpers,
    template: styledTemplate,
    timing,
    audio: cloneAudioSettings(DEFAULT_AUDIO),
    updatedAt: Date.now(),
  };

  const totalDurationSec = getTotalDuration(slidesWithBumpers, timing, project.audio, styledTemplate);
  const { chaptersText } = generateYouTubeChaptersFromProject(project);

  return {
    project,
    slides: slidesWithBumpers,
    templatePatch: styledTemplate,
    timingPatch: timing,
    chaptersText,
    totalDurationSec,
    estimatedMinutes: Math.round((totalDurationSec / 60) * 10) / 10,
  };
}
