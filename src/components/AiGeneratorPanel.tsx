import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Brain,
  Calculator,
  CheckCircle2,
  Circle,
  Clapperboard,
  Cloud,
  Download,
  ExternalLink,
  FolderTree,
  Loader2,
  LogOut,
  Maximize2,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Video,
  Volume2,
  Zap,
} from 'lucide-react';
import { BUILTIN_SFX_OPTIONS, soundEngine } from '../audio/soundEngine';
import {
  AI_VOICE_OPTIONS,
  AiQuizContentType,
  AiVoiceMode,
  AiVoiceName,
  adviseQuestionBankPlan,
  generateAiQuizSlides,
  generateAiSceneSvg,
  generateSingleTtsClip,
  generateSlidePuzzleIllustration,
  generateSlideVoiceoverSafe,
} from '../services/aiClient';
import { insertMidRollBreakSlides } from '../utils/compilationBuilder';
import {
  ESCALATING_3_PRESETS,
  buildAlternating20MarathonPackage,
  buildEscalating3ShortsPackage,
} from '../utils/marathonBlueprints';
import {
  CloudSyncMeta,
  deleteCloudBankQuestion,
  getCloudSyncMeta,
  pushBankQuestionsToCloud,
  signInWithGoogleForSync,
  signOutFirebaseUser,
  subscribeFirebaseUser,
  syncQuestionBankWithCloud,
  updateCloudBankQuestionUsed,
} from '../services/firebaseClient';
import {
  getWebLoginBaseUrl,
  launchWebLinkLoginForApk,
} from '../services/youtubeClient';
import {
  BankFolder,
  BankQuestionItem,
  BankStatsSummary,
  addQuestionsToBank,
  bankItemToQuestionSlide,
  buildFolderBreadcrumb,
  clearBankQuestions,
  deleteBankQuestion,
  getAllBankFolders,
  getAllBankQuestions,
  getBankQuestions,
  getBankStats,
  markBankQuestionsUsed,
  seedAllStarterBanksIfNeeded,
} from '../storage/questionBankVault';
import {
  BuiltInSfxId,
  HOOK_TEMPLATES,
  HookTemplatePreset,
  PresetId,
  ProjectWorkspaceType,
  QUIZ_CATEGORIES,
  QuestionSlide,
  QuizCategory,
  ReminderMoodId,
  SceneActorStyle,
  SlideAudioClip,
  SlideType,
  TemplateSettings,
  TimingSettings,
  VIRAL_GAME_OPTIONS,
  WORKSPACE_TYPES,
} from '../types/quiz';
import { isAndroidNativeApp, saveOrDownloadBlob } from '../utils/nativeDownload';
import { DuplicateMatchItem, findDuplicateMatches } from '../utils/duplicateDetector';
import { DuplicateDecision, DuplicateWarningBanner } from './DuplicateWarningBanner';
import { TtsQuotaBanner } from './TtsQuotaBanner';
import { AiDirectorComposer } from './AiDirectorComposer';

interface AiGeneratorPanelProps {
  workspaceType?: ProjectWorkspaceType;
  activeSlideType?: SlideType;
  voiceName: AiVoiceName;
  existingQuestions?: string[];
  vaultRefreshTrigger?: number;
  aiPresenterConfigured?: boolean;
  hasAiPresenter?: boolean;
  hasExistingSlides?: boolean;
  currentTemplate?: Pick<
    TemplateSettings,
    | 'aspectRatio'
    | 'showIntroHook'
    | 'introHookStyle'
    | 'introHookTemplateId'
    | 'introHookText'
    | 'introHookDuration'
    | 'introHookSfx'
    | 'introHookBadge'
    | 'introHookAccentColor'
    | 'introFlashTeaser'
    | 'introFlashHookText'
    | 'wideLayoutMode'
  >;
  onOpenAiPresenterStudio?: () => void;
  onOpenLargeVault?: () => void;
  onVoiceChange: (voice: AiVoiceName) => void;
  onApplyHookOnly?: (hookPatch: Partial<TemplateSettings>) => void;
  onInsertSlides: (
    slides: QuestionSlide[],
    mode: 'append' | 'replace',
    enableAutoSync: boolean,
    warningMessage?: string,
    themePreset?: boolean | 'math' | 'islamic' | PresetId,
    hookTemplatePatch?: Partial<TemplateSettings>,
    timingPatch?: Partial<TimingSettings>
  ) => void;
  sharedIntentText?: { id: number; text: string } | null;
}

interface LongformVideoBlueprint {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  presetId: PresetId;
  contentType: AiQuizContentType;
  category: QuizCategory;
  count: number;
  difficulty: string;
  topic: string;
}

const LONGFORM_VIDEO_BLUEPRINTS: LongformVideoBlueprint[] = [
  {
    id: 'onlypuzzle-alternating-20',
    title: 'ماراثون «لغز فقط» المتنوع (20 لغز · 9 د)',
    subtitle: 'ألغاز بصرية + كلمات مخفية + ذاكرة + تحقيق + فواصل كل 5 ألغاز وفصول جاهزة 16:9',
    emoji: '🧩',
    presetId: 'marathonGrandArena',
    contentType: 'clues',
    category: 'general',
    count: 20,
    difficulty: 'متوسط',
    topic:
      'ماراثون 20 لغزاً متنوعاً (ملاحظة وذاكرة وكلمات مخفية وألغاز تحقيق) بأسلوب متصاعد من السهل للعبقري',
  },
  {
    id: 'marathon-grand-20',
    title: 'الماراثون التلفزيوني (20 سؤال)',
    subtitle: 'تحدي ثقافة عامة متصاعد الصعوبة بأجواء مسرح البطولة الكبرى 16:9',
    emoji: '🏆',
    presetId: 'marathonGrandArena',
    contentType: 'general',
    category: 'general',
    count: 20,
    difficulty: 'متوسط',
    topic:
      'مسابقة ماراثون ثقافية شاملة: أسئلة متدرجة من السهل إلى العبقري في العلوم والتاريخ والعواصم والرياضة',
  },
  {
    id: 'podcast-debate-15',
    title: 'بودكاست النقاش والمواقف (15 موقف)',
    subtitle: 'أسئلة نقاشية عميقة تحفز المشاهدين على التعليق والمشاركة',
    emoji: '🎙️',
    presetId: 'podcastStudio',
    contentType: 'general',
    category: 'discussion',
    count: 15,
    difficulty: 'متوسط',
    topic:
      'نقاشات حياتية ومهنية عميقة: مواقف محيّرة في الصداقة والعمل والنجاح والتقنية تثير الجدل الراقي',
  },
  {
    id: 'doc-investigation-15',
    title: 'التحقيق الوثائقي والأسرار (15 لغز)',
    subtitle: 'ألغاز تاريخية وحقائق خفية بأجواء أرشيف التحقيقات الكلاسيكي',
    emoji: '🎞️',
    presetId: 'documentaryNoir',
    contentType: 'clues',
    category: 'history',
    count: 15,
    difficulty: 'صعب',
    topic: 'ألغاز تاريخية كبرى واكتشافات غامضة وحضارات مفقودة عبر التلميحات الذكية',
  },
  {
    id: 'atlas-geo-20',
    title: 'جولة أطلس العالم (20 محطة)',
    subtitle: 'عواصم نادرة ومعالم وأنهار وحدود دولية لحلقات الجغرافيا الطويلة',
    emoji: '🗺️',
    presetId: 'atlasGeography',
    contentType: 'general',
    category: 'geography',
    count: 20,
    difficulty: 'متوسط',
    topic: 'رحلة أطلس العالم: عواصم صعبة وأنهار ومضائق وعجائب جغرافية في القارات الخمس',
  },
  {
    id: 'future-space-15',
    title: 'سهرة الفضاء والمستقبل (15 حقيقة)',
    subtitle: 'تحديات الفيزياء والكواكب والذكاء الاصطناعي بأسلوب بصري مستقبلي',
    emoji: '🛸',
    presetId: 'futureObservatory',
    contentType: 'trueFalse',
    category: 'science',
    count: 15,
    difficulty: 'متوسط',
    topic:
      'حقائق مذهلة وأساطير شائعة حول الفضاء والثقوب السوداء والذكاء الاصطناعي وتقنيات المستقبل',
  },
  {
    id: 'podcast-dual-dialogue-10',
    title: 'بودكاست ثنائي متحاور (10 فقرات 🎙️)',
    subtitle: 'حوار شيّق بين مقدم ومحلل بصوتين مختلفين بالذكاء الاصطناعي في استوديو 16:9',
    emoji: '🎙️',
    presetId: 'podcastStudio',
    contentType: 'dialogue',
    category: 'discussion',
    count: 10,
    difficulty: 'متوسط',
    topic:
      'بودكاست حواري عميق بين مقدم ومحلل: كيف تصنع عاداتك اليومية والذكاء العاطفي مستقبلك المهني؟',
  },
  {
    id: 'documentary-storyboard-10',
    title: 'فيلم وثائقي مرسوم (10 مشاهد 🎬)',
    subtitle: 'مشاهد وثائقية متصلة مع رسوم مشهدية وحركة كاميرا سينمائية تلقائية',
    emoji: '🎬',
    presetId: 'documentaryNoir',
    contentType: 'storyScene',
    category: 'history',
    count: 10,
    difficulty: 'متوسط',
    topic:
      'وثائقي مشوق: أسرار الحضارات والابتكارات التي غيّرت تاريخ العالم من الأمس إلى اليوم',
  },
  {
    id: 'night-story-12',
    title: 'حلقة قصصية ستيكمان (12 مشهد)',
    subtitle: 'سلسلة مشاهد متصلة بالشخصية المتحركة لموضوع توعوي أو علمي متكامل',
    emoji: '🌃',
    presetId: 'lateNightBroadcast',
    contentType: 'stickmanScene',
    category: 'technology',
    count: 12,
    difficulty: 'متوسط',
    topic:
      'قصة وثائقية مصورة من 12 مشهداً مترابطاً حول كيف تغير الخوارزميات والذكاء الاصطناعي حياتنا اليومية',
  },
];

type AiPanelSubTab = 'director' | 'direct' | 'bank';
type ConsultMsg = { id: string; role: 'user' | 'assistant'; text: string };

const CATEGORY_SUGGESTIONS: Record<QuizCategory, string[]> = {
  general: [
    'معلومات عامة وحقائق مذهلة غير متوقعة',
    'تحدي سرعة البديهة والألغاز الذكية',
    'أوائل واختراعات غيّرت حياة البشر',
    'مقارنات غريبة في الطبيعة والعالم',
  ],
  discussion: [
    'أسئلة للنقاش ومواقف حياتية للتعليقات',
    'لو خُيّرت: اختيارات محيّرة بين قيمتين',
    'موقف في الصداقة والعمل: ماذا تختار ولماذا؟',
    'نقاش حول التقنية والهواتف وتأثيرها اليومي',
  ],
  sports: [
    'أرقام قياسية في كأس العالم ودوري الأبطال',
    'نجوم وأساطير كرة القدم عبر التاريخ',
    'معلومات خفية عن المنتخبات والأندية العربية',
    'قوانين ومواقف تحكيمية مثيرة للجدل',
  ],
  geography: [
    'عواصم ودول عربية وعالمية صعبة',
    'أطول الأنهار وأعمق البحار والمضائق',
    'معالم عالمية ودول غريبة على الخريطة',
    'أعلام وعملات ومواقع جغرافية مدهشة',
  ],
  science: [
    'الفضاء والكواكب والثقوب السوداء',
    'أسرار جسم الإنسان والدماغ المدهشة',
    'حقائق فيزيائية وكيميائية تصعب تصديقها',
    'غرائب عالم الحيوان والكائنات البحرية',
  ],
  history: [
    'أسرار الحضارات القديمة (الفراعنة وبابل)',
    'شخصيات وقادة غيروا مجرى التاريخ',
    'معلومات نادرة من التاريخ الإسلامي والعربي',
    'اكتشافات وأحداث تاريخية شهيرة',
  ],
  islamic: [
    'أسئلة في السيرة النبوية والغزوات',
    'قصص الأنبياء وسور القرآن الكريم',
    'مواقف الصحابة والتابعين المضيئة',
    'معلومات دينية وثقافة إسلامية ميسّرة',
  ],
  technology: [
    'أسرار الذكاء الاصطناعي وتطور التكنولوجيا',
    'قصص تأسيس أشهر الشركات والتطبيقات',
    'حقائق مدهشة عن الإنترنت والأمن السيبراني',
    'مخترعو التقنية الحديثة وأجهزتنا اليومية',
  ],
  literature: [
    'أمثال وحكم عربية أصيلة ومعانيها',
    'معاني مفردات عربية نادرة وفصيحة',
    'أشهر شعراء العرب وقصائدهم الخالدة',
    'أسئلة ذكية في البلاغة والنحو السهل',
  ],
  math: [
    'كسور وجذور تربيعية سهلة وممتعة',
    'معادلات جبرية سريعة (قيمة س)',
    'قوى وأسس وحساب ذهني سريع',
    'مساحة ومحيط الأشكال الهندسية',
  ],
};

const MATH_SUGGESTIONS = CATEGORY_SUGGESTIONS.math;

const TRUE_FALSE_SUGGESTIONS = [
  'حقائق علمية مدهشة (صح أم خطأ)',
  'معلومات تاريخية وإسلامية',
  'معلومات غريبة عن جسم الإنسان',
  'عجائب الفضاء والطبيعة',
];

const CLUES_SUGGESTIONS = [
  'دول وعواصم عربية وعالمية',
  'شخصيات وعلماء عبر التاريخ',
  'حيوانات ومخلوقات مدهشة',
  'اختراعات وأشياء يومية شهيرة',
];

const VERSUS_SUGGESTIONS = [
  'أيهما تفضل للنقاش (لو خيّروك بين خيارين)',
  'أيهما أكبر أو أسرع أو أقدم في الطبيعة',
  'مقارنات علمية وفيزيائية مذهلة',
  'دول ومدن ومباني تاريخية شهيرة',
];

const REMINDER_SUGGESTIONS = [
  'تذكير هادئ بالطمأنينة وحسن الظن بالله',
  'أذكار الصباح والمساء وراحة القلب',
  'آيات السكينة والصبر عند الشدائد',
  'فضل الصلاة على النبي ﷺ والاستغفار',
];

const STICKMAN_SUGGESTIONS = [
  'لماذا يمر الوقت بسرعة كلما كبرنا؟',
  'خدعة نفسية ذكية تجعلك تنجز مهامك فوراً',
  'قصة طريفة وعبرة عن الصبر والتخطيط',
  'حقيقة علمية مدهشة عن دماغ الإنسان أثناء النوم',
];

const ODD_ONE_OUT_SUGGESTIONS = [
  'فواكه وطعام متشابه في الألوان 👀',
  'أعلام وعواصم أو حيوانات مخفية',
  'إيموجي الوجوه والتعبيرات الدقيقة',
  'تحدي عيون الصقر السريع للمتابعين',
];

const EMOJI_PUZZLE_SUGGESTIONS = [
  'أفلام ومسلسلات عربية وعالمية شهيرة',
  'دول ومدن ومعالم مشهورة بالإيموجي',
  'أمثال وحكم عربية شهيرة بالرموز',
  'مأكولات وأندية ولاعبين عالميين',
];

const ELIMINATION_SUGGESTIONS = [
  'أبواب النجاة: معلومة واحدة صحيحة و3 أفخاخ',
  'خدع تاريخية وجغرافية يُقصى فيها الخطأ تدريجياً',
  'مقالب علمية شائعة (أين الحقيقة الوحيدة؟)',
  'اختبار تركيز: أي خيار ينجو حتى النهاية؟',
];

const HIGHER_LOWER_SUGGESTIONS = [
  'أيهما أطول أو أعلى أو أسرع حول العالم؟',
  'مقارنة ثروات أو أعمار أو سنوات تاريخية',
  'أرقام قياسية في الكواكب والحيوانات',
  'أيهما أكبر مساحة أو عدد سكان؟',
];

const TIER_LIST_SUGGESTIONS = [
  'تصنيف أقوى الحيوانات أو المفترسات S-A-B-C',
  'تصنيف اللغات أو الدول أو العواصم للعيش S-A-B-C',
  'ترتيب العادات اليومية والأطعمة الصحية S-A-B-C',
  'أقوى الاختراعات البشرية عبر التاريخ',
];

const ESCALATING3_SUGGESTIONS = [
  'تحدي 3 مستويات: ثقافة عامة (سهل 90% ← مستحيل 1%)',
  'تحدي 3 مستويات في الجغرافيا والأعلام',
  'تحدي 3 مستويات في المعلومات الإسلامية والسيرة',
  'تحدي 3 مستويات ذكاء وألغاز للمتابعين',
];

const FAKE_TEXT_SUGGESTIONS = [
  'محادثة واتساب غامضة تنتهي بكشف كذبة في آخر رسالة',
  'محادثة مدير وموظف تنتهي برد ذكي وطريف',
  'رسالة من رقم مجهول تثير الرعب ثم تنتهي بمقلب',
];

const STROOP_TEST_SUGGESTIONS = [
  'انطق لون الحبر الحقيقي لا الكلمة المكتوبة (متدرج)',
  'اختبار تركيز سريع بالألوان العربية للمتابعين',
];

const MEMORY_FLASH_SUGGESTIONS = [
  'احفظ مواقع 9 رموز فواكه وحيوانات خلال 3 ثوانٍ',
  'أين كان التاج والألماس في الشبكة؟ (سهل ← عبقري)',
];

const WOULD_YOU_RATHER_SUGGESTIONS = [
  'لو خيّروك في قدرات خارقة مع نسب تصويت %',
  'لو خيّروك في قرارات المال والسفر %',
];

const BRACKET_SUGGESTIONS = [
  'بطولة تصفيات أقوى 4 أكلات عربية شهيرة 🏆',
  'بطولة تصفيات أقوى 4 تطبيقات أو أندية كرة قدم',
];

const WORD_CIPHER_SUGGESTIONS = [
  'خمّن الدولة أو العاصمة العربية من الحروف الناقصة',
  'خمّن اسم الحيوان أو العالم المسلم من التلميح والحروف',
];

const OPTICAL_ILLUSION_SUGGESTIONS = [
  'حدّق في النقطة المركزية 5 ثوانٍ واكتشف الخداع البصري',
  'هل الدوائر تتحرك فعلاً أم عقلك يخدعك؟',
];

const BAR_RACE_SUGGESTIONS = [
  'سباق أطول الأبراج والأنهار في العالم بالأرقام',
  'سباق أسرع الحيوانات والمركبات (كم/ساعة)',
];

const DIALOGUE_SUGGESTIONS = [
  'نقاش ثنائي: هل الذكاء الاصطناعي يهدد الإبداع البشري أم يضاعفه؟',
  'حوار بودكاست: عادات صباحية بسيطة تغيّر يومك بالكامل',
  'مناظرة ممتعة: العمل الحر عن بُعد أم الوظيفة المستقرة؟',
];

const STORY_SCENE_SUGGESTIONS = [
  'قصة وثائقية: كيف تأسست أشهر الاختراعات بالصدفة؟',
  'رحلة تاريخية مصورة: لغز المكتبة المفقودة وأسرار العلماء',
  'سلسلة مشاهد: ماذا يحدث لجسمك خلال 24 ساعة بدون نوم؟',
];

const ZOOM_MYSTERY_SUGGESTIONS = [
  'معالم عالمية وحيوانات مشهورة بتحدي الزوم العكسي 🔎',
  'فواكه وأدوات وكواكب مموّهة تكشف عند انتهاء الوقت',
];

const SPOT_DIFF_SUGGESTIONS = [
  'أوجد الخطأ البصري في مشهد الفضاء والكواكب 🆚',
  'اكتشف الاختلاف الدقيق في مشهد المدينة والحديقة',
];

const REMINDER_MOOD_CHOICES: { id: ReminderMoodId; label: string }[] = [
  { id: 'dawnMist', label: '🌅 فجر وخشوع' },
  { id: 'starryNight', label: '🌌 ليل ونجوم' },
  { id: 'emeraldMosque', label: '🕌 زمردي روحاني' },
  { id: 'rainCalm', label: '🌧️ مطر وسكينة' },
  { id: 'goldenDesert', label: '🏜️ غسق ذهبي' },
];

function buildStarterReminderPack(mood: ReminderMoodId): QuestionSlide[] {
  const seed = Date.now();
  const moods: ReminderMoodId[] = [mood, mood === 'dawnMist' ? 'starryNight' : 'dawnMist', 'emeraldMosque'];
  return [
    {
      id: `rem-pack-${seed}-1`,
      badgeText: 'تذكير 1',
      slideType: 'reminderKaraoke',
      question: 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ',
      options: ['', '', '', ''],
      correctIndex: 0,
      explanationSource: 'سورة الرعد - الآية 28',
      explanationText: 'لا تحمل همّ الغد وحدك، فالسّكينة تبدأ حين تذكر مَن يدبّر أمرك بلطفه.',
      reminderMood: moods[0],
      sceneDurationSec: 7.5,
    },
    {
      id: `rem-pack-${seed}-2`,
      badgeText: 'تذكير 2',
      slideType: 'reminderKaraoke',
      question: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا',
      options: ['', '', '', ''],
      correctIndex: 0,
      explanationSource: 'سورة الشرح - الآيتان 5-6',
      explanationText: 'كلّ ضيق يحيط بك اليوم سيُبدّله الله فرجاً واسعاً من حيث لا تحتسب.',
      reminderMood: moods[1],
      sceneDurationSec: 7.5,
    },
    {
      id: `rem-pack-${seed}-3`,
      badgeText: 'تذكير 3',
      slideType: 'reminderKaraoke',
      question: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ صَلَاةً تَنْفَرِجُ بِهَا الْكُرُوبُ',
      options: ['', '', '', ''],
      correctIndex: 0,
      explanationSource: 'ذِكر مبارك',
      explanationText: 'عطّر لسانك بالصلاة على النبي ﷺ في يومك، فهي نورٌ للقلب ومفتاحُ تيسير.',
      reminderMood: moods[2],
      sceneDurationSec: 7.5,
    },
  ];
}

function buildStarterStickmanPack(actorStyle: SceneActorStyle): QuestionSlide[] {
  const seed = Date.now();
  return [
    {
      id: `stk-pack-${seed}-1`,
      badgeText: 'المشهد 1',
      slideType: 'stickmanScene',
      question: 'هل لاحظت يوماً لماذا يبدو يوم الطفولة طويلاً جداً بينما يمر أسبوعك الآن كلمح البصر؟',
      options: [
        'عقلك يسجّل التجارب الجديدة بتفصيل عالٍ',
        'الروتين المتكرر يجعل الدماغ يضغط الذكريات',
        'لهذا شعرت أن إجازة الصيف قديماً كانت دهراً كاملاً!',
        '',
      ],
      correctIndex: 0,
      explanationText: 'السر ليس في الساعة.. بل في عدد الأشياء الجديدة التي تعيشها!',
      sceneAction: 'question',
      sceneActorStyle: actorStyle,
      sceneDurationSec: 6.8,
    },
    {
      id: `stk-pack-${seed}-2`,
      badgeText: 'المشهد 2',
      slideType: 'stickmanScene',
      question: 'في تجربة علمية غريبة، لاحظ الباحثون أن تعلم مهارة صغيرة واحدة كل أسبوع يضاعف إحساسك بطول اليوم!',
      options: [
        'جرّب طريقاً جديداً لعملك أو مدرستك',
        'تعلّم 5 دقائق من هواية لم تجربها من قبل',
        'دماغك يفتح ملفات ذاكرة جديدة فوراً',
        '',
      ],
      correctIndex: 0,
      explanationText: 'كل تجربة جديدة تضيف عمراً إضافياً لذاكرتك!',
      sceneAction: 'shock',
      sceneActorStyle: actorStyle,
      sceneDurationSec: 7,
    },
    {
      id: `stk-pack-${seed}-3`,
      badgeText: 'المشهد 3',
      slideType: 'stickmanScene',
      question: 'النتيجة؟ لا تنتظر عطلة كبرى لتشعر بالحياة — اصنع لحظة مختلفة في يومك العادي اليوم!',
      options: [
        'كسر الروتين يعيد لعقلك شغفه',
        'دوّن أجمل لحظة جديدة في نهاية يومك',
        'شارك الفيديو مع صديق يشعر أن الوقت يطير!',
        '',
      ],
      correctIndex: 0,
      explanationText: 'ابدأ اليوم بخطوة صغيرة مختلفة ولاحظ الفرق!',
      sceneAction: 'celebrate',
      sceneActorStyle: actorStyle,
      sceneDurationSec: 6.5,
    },
  ];
}

const RANDOM_DISCUSSION_AND_QUIZ_IDEAS = [
  'سؤال للنقاش عن الصداقة والثقة والمواقف اليومية',
  'سؤال للنقاش: لو خيّروك في قرار مصيري بالعمل أو المال',
  'سؤال للنقاش عن التقنية والهواتف الذكية وتأثيرها علينا',
  'تحدي عواصم وأنهار جغرافية غير معروفة للجميع',
  'حقائق مذهلة عن الفضاء والكواكب والثقوب السوداء',
  'أرقام قياسية ومفاجآت من تاريخ كأس العالم',
  'سيرة نبوية وقصص الصحابة بأسلوب مشوق',
  'أسئلة ذكاء ومعاني كلمات عربية أصيلة',
];

function mapWorkspaceToContentType(
  ws?: ProjectWorkspaceType,
  activeSlideType?: SlideType
): AiQuizContentType {
  switch (ws) {
    case 'viralTrends':
      if (activeSlideType && VIRAL_GAME_OPTIONS.some((g) => g.id === activeSlideType)) {
        return activeSlideType as AiQuizContentType;
      }
      return 'oddOneOut';
    case 'quiz3':
      return 'multiple3';
    case 'trueFalse':
      return 'trueFalse';
    case 'clues':
      return 'clues';
    case 'versus':
      return 'versus';
    case 'math':
      return 'math';
    case 'reminder':
      return 'reminderKaraoke';
    case 'stickman':
      return 'stickmanScene';
    default:
      return 'general';
  }
}

export const AiGeneratorPanel: React.FC<AiGeneratorPanelProps> = ({
  workspaceType,
  activeSlideType,
  voiceName,
  existingQuestions = [],
  vaultRefreshTrigger = 0,
  aiPresenterConfigured = false,
  hasAiPresenter = false,
  hasExistingSlides = false,
  currentTemplate,
  onOpenAiPresenterStudio,
  onOpenLargeVault,
  onVoiceChange,
  onApplyHookOnly,
  onInsertSlides,
  sharedIntentText,
}) => {
  const defaultHookPreset = HOOK_TEMPLATES[0];
  const workspaceMeta = workspaceType
    ? WORKSPACE_TYPES.find((w) => w.id === workspaceType)
    : undefined;
  const [subTab, setSubTab] = useState<AiPanelSubTab>('director');
  useEffect(() => {
    if (sharedIntentText && sharedIntentText.text.trim()) {
      setSubTab('director');
    }
  }, [sharedIntentText]);
  const [selectedCategory, setSelectedCategory] = useState<QuizCategory>(() =>
    workspaceType === 'reminder'
      ? 'islamic'
      : workspaceType === 'math'
        ? 'math'
        : 'general'
  );
  const [contentType, setContentType] = useState<AiQuizContentType>(() =>
    mapWorkspaceToContentType(workspaceType, activeSlideType)
  );
  const [reminderMood, setReminderMood] = useState<ReminderMoodId>('dawnMist');
  const [sceneActorStyle, setSceneActorStyle] = useState<SceneActorStyle>('stickman');
  const [autoApplyMathTheme, setAutoApplyMathTheme] = useState(true);
  const [autoApplyIslamicTheme, setAutoApplyIslamicTheme] = useState(true);
  const [videoFormatMode, setVideoFormatMode] = useState<'shorts' | 'longform'>(() =>
    currentTemplate?.aspectRatio === '16:9' ? 'longform' : 'shorts'
  );
  const [selectedLongformPresetId, setSelectedLongformPresetId] = useState<PresetId | null>(() =>
    currentTemplate?.aspectRatio === '16:9' ? 'marathonGrandArena' : null
  );
  const [applyLongformStyling, setApplyLongformStyling] = useState(true);
  const [enableWideTvSidebar, setEnableWideTvSidebar] = useState(
    () => currentTemplate?.wideLayoutMode === 'tvSidebar'
  );
  const [autoMidRollBreaks, setAutoMidRollBreaks] = useState(false);
  const [autoSceneVisuals, setAutoSceneVisuals] = useState(true);
  const [autoAllRiddleIllustrations, setAutoAllRiddleIllustrations] = useState(false);
  const [marathonCount, setMarathonCount] = useState<number>(20);
  const [escalatingPresetId, setEscalatingPresetId] = useState<string>('onlyPuzzleMix');
  const [escalatingCliffLast, setEscalatingCliffLast] = useState<boolean>(false);
  const [secondaryVoiceName, setSecondaryVoiceName] = useState<AiVoiceName>(() =>
    voiceName === 'Puck' ? 'Charon' : 'Puck'
  );
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(() => (currentTemplate?.aspectRatio === '16:9' ? 15 : 2));
  const [difficulty, setDifficulty] = useState('متوسط');
  const [withVoice, setWithVoice] = useState(true);
  const [voiceMode, setVoiceMode] = useState<AiVoiceMode>('full');
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingAiReview, setPendingAiReview] = useState<{
    slides: QuestionSlide[];
    insertMode: 'append' | 'replace';
    topicLabel: string;
    matches: DuplicateMatchItem[];
  } | null>(null);
  const [dupDecisions, setDupDecisions] = useState<Record<number, DuplicateDecision>>({});

  // Hook Templates State (intro slide + custom SFX)
  const [hookEnabled, setHookEnabled] = useState<boolean>(() =>
    currentTemplate ? (currentTemplate.showIntroHook ?? true) : true
  );
  const [selectedHookId, setSelectedHookId] = useState<string>(() =>
    currentTemplate?.showIntroHook && currentTemplate.introHookTemplateId
      ? currentTemplate.introHookTemplateId
      : defaultHookPreset.id
  );
  const [hookText, setHookText] = useState<string>(() =>
    currentTemplate?.showIntroHook && currentTemplate.introHookText
      ? currentTemplate.introHookText
      : defaultHookPreset.hookText
  );
  const [hookSfx, setHookSfx] = useState<BuiltInSfxId>(() =>
    currentTemplate?.showIntroHook && currentTemplate.introHookSfx
      ? currentTemplate.introHookSfx
      : defaultHookPreset.sfxId
  );
  const [hookDuration, setHookDuration] = useState<number>(() =>
    currentTemplate?.showIntroHook && currentTemplate.introHookDuration
      ? currentTemplate.introHookDuration
      : defaultHookPreset.duration
  );
  const [hookFlashTeaser, setHookFlashTeaser] = useState<boolean>(() =>
    Boolean(currentTemplate?.showIntroHook && currentTemplate.introFlashTeaser)
  );
  const [hookFlashText, setHookFlashText] = useState<string>(
    () => currentTemplate?.introFlashHookText || '90% يخطئون في السؤال الأخير! ⚠️'
  );
  const [isApplyingHook, setIsApplyingHook] = useState(false);

  // Bank Vault & Consultation State
  const [bankFolders, setBankFolders] = useState<BankFolder[]>([]);
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [bankStats, setBankStats] = useState<BankStatsSummary | null>(null);
  const [bankItems, setBankItems] = useState<BankQuestionItem[]>([]);
  const [bankFilterCat, setBankFilterCat] = useState<QuizCategory | 'all'>('all');
  const [bankFilterStatus, setBankFilterStatus] = useState<'all' | 'unused' | 'used'>('all');
  const [bankSearch, setBankSearch] = useState('');
  const [bankDisplayLimit, setBankDisplayLimit] = useState(30);

  // Consultation Chat & Batch Generation State
  const [batchTargetCount, setBatchTargetCount] = useState<number>(100);
  const [consultInput, setConsultInput] = useState('');
  const [consultMessages, setConsultMessages] = useState<ConsultMsg[]>([]);
  const [plannedSubtopics, setPlannedSubtopics] = useState<string[]>([]);
  const [newSubtopicInput, setNewSubtopicInput] = useState('');
  const [isConsulting, setIsConsulting] = useState(false);
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    saved: number;
    target: number;
    skippedDupes: number;
    currentLabel: string;
  } | null>(null);
  const [bankActionId, setBankActionId] = useState<string | null>(null);
  const [bankNotice, setBankNotice] = useState('');
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [cloudSyncMeta, setCloudSyncMeta] = useState<CloudSyncMeta | null>(() => getCloudSyncMeta());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const lastSyncedUidRef = useRef<string | null>(null);
  const batchAbortRef = useRef(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!workspaceType) return;
    setContentType(mapWorkspaceToContentType(workspaceType, activeSlideType));
    if (workspaceType === 'reminder') {
      setSelectedCategory('islamic');
      setHookEnabled(false);
    } else if (workspaceType === 'math') {
      setSelectedCategory('math');
    } else if (workspaceType === 'stickman') {
      setHookEnabled(false);
    }
  }, [workspaceType, activeSlideType]);

  const selectedCategoryMeta = useMemo(
    () => QUIZ_CATEGORIES.find((c) => c.id === selectedCategory) ?? QUIZ_CATEGORIES[0],
    [selectedCategory]
  );

  const refreshBank = useCallback(async () => {
    try {
      await seedAllStarterBanksIfNeeded(false);
    } catch {
      // continue reading existing bank items
    }
    const [stats, items, folders] = await Promise.all([
      getBankStats(),
      getBankQuestions({
        category: bankFilterCat,
        status: bankFilterStatus,
        search: bankSearch,
      }),
      getAllBankFolders(),
    ]);
    setBankStats(stats);
    setBankItems(items);
    setBankFolders(folders);
  }, [bankFilterCat, bankFilterStatus, bankSearch]);

  useEffect(() => {
    void refreshBank();
  }, [refreshBank, vaultRefreshTrigger]);

  useEffect(() => {
    return subscribeFirebaseUser((user) => {
      setCloudUser(user);
      if (user && lastSyncedUidRef.current !== user.uid) {
        lastSyncedUidRef.current = user.uid;
        void syncQuestionBankWithCloud({ includeStarterBank: false })
          .then(() => {
            setCloudSyncMeta(getCloudSyncMeta());
            return refreshBank();
          })
          .catch(() => {});
      } else if (!user) {
        lastSyncedUidRef.current = null;
      }
    });
  }, [refreshBank]);

  const handleCloudSyncNow = async (includeStarterBank = false) => {
    if (isCloudSyncing) return;
    setIsCloudSyncing(true);
    setBankNotice('');
    try {
      const targetUser = cloudUser ?? (await signInWithGoogleForSync());
      if (!targetUser) return;
      const syncRes = await syncQuestionBankWithCloud({ includeStarterBank });
      setCloudSyncMeta(getCloudSyncMeta());
      await refreshBank();
      setBankNotice(
        `تمت المزامنة مع Firebase (${targetUser.email || 'حسابك'}): استُرجع ${syncRes.pulled} سؤالاً ورُفع ${syncRes.pushed} سؤالاً${
          syncRes.skippedStarterCount > 0
            ? ` (تم توفير حصة السحابة بتخطي ${syncRes.skippedStarterCount} سؤالاً مدمجاً غير معدّل)`
            : ''
        }.`
      );
    } catch (err) {
      setBankNotice(
        err instanceof Error ? err.message : 'تعذر إتمام المزامنة مع السحابة.'
      );
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const handleSelectCategory = (catId: QuizCategory) => {
    setSelectedCategory(catId);
    if (catId === 'math') {
      setContentType('math');
    } else if (contentType === 'math') {
      setContentType('general');
    }
    if (subTab === 'bank') {
      setBankFilterCat(catId);
      setBankDisplayLimit(30);
    }
  };

  const suggestions =
    contentType === 'math'
      ? MATH_SUGGESTIONS
      : contentType === 'trueFalse'
        ? TRUE_FALSE_SUGGESTIONS
        : contentType === 'clues'
          ? CLUES_SUGGESTIONS
          : contentType === 'versus'
            ? VERSUS_SUGGESTIONS
            : contentType === 'oddOneOut'
              ? ODD_ONE_OUT_SUGGESTIONS
              : contentType === 'emojiPuzzle'
                ? EMOJI_PUZZLE_SUGGESTIONS
                : contentType === 'elimination'
                  ? ELIMINATION_SUGGESTIONS
                  : contentType === 'higherLower'
                    ? HIGHER_LOWER_SUGGESTIONS
                    : contentType === 'tierList'
                      ? TIER_LIST_SUGGESTIONS
                      : contentType === 'fakeText'
                        ? FAKE_TEXT_SUGGESTIONS
                        : contentType === 'stroopTest'
                          ? STROOP_TEST_SUGGESTIONS
                          : contentType === 'memoryFlash'
                            ? MEMORY_FLASH_SUGGESTIONS
                            : contentType === 'wouldYouRather'
                              ? WOULD_YOU_RATHER_SUGGESTIONS
                              : contentType === 'bracket'
                                ? BRACKET_SUGGESTIONS
                                : contentType === 'wordCipher'
                                  ? WORD_CIPHER_SUGGESTIONS
                                  : contentType === 'opticalIllusion'
                                    ? OPTICAL_ILLUSION_SUGGESTIONS
                                    : contentType === 'barRace'
                                      ? BAR_RACE_SUGGESTIONS
                                      : contentType === 'escalating3'
                                        ? ESCALATING3_SUGGESTIONS
                                        : contentType === 'reminderKaraoke'
                                          ? REMINDER_SUGGESTIONS
                                          : contentType === 'stickmanScene'
                                            ? STICKMAN_SUGGESTIONS
                                            : contentType === 'dialogue'
                                              ? DIALOGUE_SUGGESTIONS
                                              : contentType === 'storyScene'
                                                ? STORY_SCENE_SUGGESTIONS
                                                : contentType === 'zoomMystery'
                                                  ? ZOOM_MYSTERY_SUGGESTIONS
                                                  : contentType === 'spotDiff'
                                                    ? SPOT_DIFF_SUGGESTIONS
                                                    : contentType === 'blitzRush'
                                                      ? [
                                                          'عواصم العالم السريعة (3 ثوانٍ)',
                                                          'معلومات رياضية خاطفة',
                                                          'رموز الكيمياء والأرقام بسرعة البرق',
                                                        ]
                                                      : contentType === 'silhouetteGuess'
                                                        ? [
                                                            'خمّن المعالم العالمية الشهيرة من ظلها',
                                                            'خمّن الحيوانات البرية من الظل',
                                                            'أدوات واختراعات معروفة من ظلها',
                                                          ]
                                                        : contentType === 'connectionLink'
                                                          ? [
                                                              '4 كلمات عربية بينها رابط خفي ذكي',
                                                              'مدن وشخصيات يجمعها قاسم مشترك مدهش',
                                                              'أشياء يومية بوظيفة مشتركة غير متوقعة',
                                                            ]
                                                          : contentType === 'teamBattle'
                                                            ? [
                                                                'تحدي معلومات: الفريق الأحمر ضد الأزرق',
                                                                'مواجهة كرة القدم والتاريخ بين فريقين',
                                                                'منافسة علمية سريعة بين فريقين',
                                                              ]
                                                            : CATEGORY_SUGGESTIONS[selectedCategory] ?? CATEGORY_SUGGESTIONS.general;

  const activeHookPreset = useMemo(
    () => HOOK_TEMPLATES.find((h) => h.id === selectedHookId),
    [selectedHookId]
  );

  const handleSelectHookPreset = (preset: HookTemplatePreset) => {
    setHookEnabled(true);
    setSelectedHookId(preset.id);
    setHookText(preset.hookText);
    setHookSfx(preset.sfxId);
    setHookDuration(preset.duration);
    setHookFlashTeaser(Boolean(preset.flashTeaser));
    if (preset.flashText) {
      setHookFlashText(preset.flashText);
    }
    soundEngine.previewBuiltInSfx(preset.sfxId, 0.72);
  };

  const buildHookTemplatePatch = async (
    allowTts: boolean
  ): Promise<{ patch: Partial<TemplateSettings>; ttsWarning?: string }> => {
    const cleanText = hookText.trim();
    if (!hookEnabled || !cleanText) {
      return {
        patch: {
          showIntroHook: false,
          introHookAudio: undefined,
        },
      };
    }

    let hookAudioClip: SlideAudioClip | undefined;
    let ttsWarning: string | undefined;

    if (allowTts && withVoice) {
      try {
        setStatusText('جارٍ توليد صوت مقدمة الهوك بالذكاء الاصطناعي...');
        hookAudioClip = await generateSingleTtsClip(cleanText, voiceName, 'hook-voice.wav');
      } catch (err) {
        ttsWarning =
          err instanceof Error
            ? `تمت إضافة مقدمة الهوك بالمؤثر الصوتي (تعذر تعليق الهوك: ${err.message})`
            : 'تمت إضافة مقدمة الهوك بالمؤثر الصوتي.';
      }
    }

    return {
      patch: {
        showIntroHook: true,
        introHookStyle: currentTemplate?.introHookStyle === 'channelBumper' ? 'channelBumper' : 'card',
        introHookTemplateId: selectedHookId || 'custom',
        introHookText: cleanText,
        introHookDuration: Math.max(1.2, hookDuration),
        introHookSfx: hookSfx,
        introHookBadge: activeHookPreset?.badge || 'تحدي سريع ⚡',
        introHookAccentColor: activeHookPreset?.accentColor || '#f59e0b',
        introFlashTeaser: hookFlashTeaser,
        ...(hookFlashTeaser
          ? {
              introFlashHookText:
                hookFlashText.trim() || activeHookPreset?.flashText || '90% يخطئون في السؤال الأخير! ⚠️',
            }
          : {}),
        introHookAudio: hookAudioClip,
      },
      ttsWarning,
    };
  };

  const handleApplyHookToCurrent = async () => {
    if (!onApplyHookOnly || isApplyingHook || isGenerating) return;
    setIsApplyingHook(true);
    setErrorMsg('');
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    try {
      const { patch, ttsWarning } = await buildHookTemplatePatch(withVoice);
      onApplyHookOnly(patch);
      if (patch.showIntroHook && hookSfx !== 'none') {
        soundEngine.previewBuiltInSfx(hookSfx, 0.7);
      }
      setStatusText(
        ttsWarning ||
          (patch.showIntroHook
            ? 'تم تطبيق قالب الهوك كشريحة مقدمة على الفيديو الحالي ✓'
            : 'تم إيقاف شريحة المقدمة على الفيديو الحالي.')
      );
      window.setTimeout(() => setStatusText(''), 2600);
    } finally {
      setIsApplyingHook(false);
    }
  };

  const finalizeAiInsert = async (
    slidesToInsert: QuestionSlide[],
    insertMode: 'append' | 'replace',
    topicLabel: string
  ) => {
    if (slidesToInsert.length === 0) {
      setStatusText('');
      setErrorMsg('تم استبعاد جميع الأسئلة المكررة ولم يتبقَّ أسئلة جديدة للإدراج.');
      setPendingAiReview(null);
      return;
    }

    setIsGenerating(true);
    setErrorMsg('');
    try {
      const folderPath = targetFolderId ? buildFolderBreadcrumb(targetFolderId, bankFolders) : undefined;
      const directSaved = await addQuestionsToBank(
        slidesToInsert,
        selectedCategory,
        topicLabel.slice(0, 48),
        true,
        targetFolderId || undefined,
        folderPath
      );
      if (cloudUser && directSaved.addedItems.length > 0) {
        void pushBankQuestionsToCloud(directSaved.addedItems).catch(() => {});
      }
      void refreshBank();

      const shouldApplyMath = (contentType === 'math' || selectedCategory === 'math') && autoApplyMathTheme;
      const shouldApplyIslamic =
        (selectedCategory === 'islamic' || contentType === 'reminderKaraoke') &&
        autoApplyIslamicTheme;
      const isLongformActive = videoFormatMode === 'longform' && applyLongformStyling;
      const themePreset: PresetId | 'math' | 'islamic' | false = shouldApplyMath
        ? 'math'
        : shouldApplyIslamic
          ? 'islamic'
          : isLongformActive
            ? selectedLongformPresetId || 'marathonGrandArena'
            : false;

      const longformTemplatePatch: Partial<TemplateSettings> = isLongformActive
        ? {
            aspectRatio: '16:9',
            showVideoProgressBar: true,
            showExplanationOnReveal: true,
            showIqMeter:
              contentType !== 'stickmanScene' &&
              contentType !== 'reminderKaraoke' &&
              contentType !== 'dialogue' &&
              contentType !== 'storyScene',
            ...(enableWideTvSidebar ? { wideLayoutMode: 'tvSidebar' as const } : {}),
          }
        : {};

      let workingSlides = slidesToInsert;
      const shouldDrawSceneVisuals =
        autoSceneVisuals &&
        (contentType === 'storyScene' ||
          contentType === 'zoomMystery' ||
          contentType === 'spotDiff' ||
          contentType === 'silhouetteGuess');
      if (shouldDrawSceneVisuals) {
        const illustrated: QuestionSlide[] = [];
        for (let i = 0; i < workingSlides.length; i++) {
          const sl = workingSlides[i];
          setStatusText(
            `جارٍ رسم مشهد الذكاء الاصطناعي (${i + 1} من ${workingSlides.length})...`
          );
          try {
            if (contentType === 'zoomMystery') {
              const correctAns = sl.options?.[sl.correctIndex] || '';
              const res = await generateSlidePuzzleIllustration(
                sl.question,
                selectedCategoryMeta.label,
                correctAns
              );
              illustrated.push({
                ...sl,
                imageDataUrl: res.dataUrl,
                imageName: res.imageName,
                imagePlacement: 'aboveBox',
                imageFit: 'contain',
              });
            } else {
              const svgMode =
                contentType === 'spotDiff'
                  ? 'spotDiff'
                  : contentType === 'silhouetteGuess'
                    ? 'silhouette'
                    : 'documentary';
              const subjectPrompt =
                contentType === 'silhouetteGuess'
                  ? sl.options?.[0] || sl.question
                  : sl.question;
              const hint =
                contentType === 'spotDiff'
                  ? sl.options?.[sl.correctIndex] || sl.explanationText
                  : contentType === 'silhouetteGuess'
                    ? sl.options?.[1] || sl.explanationText
                    : sl.options?.filter(Boolean).join('، ') || sl.explanationText;
              const res = await generateAiSceneSvg(
                subjectPrompt,
                svgMode,
                selectedCategoryMeta.label,
                hint
              );
              illustrated.push({
                ...sl,
                imageDataUrl: res.dataUrl,
                imageName: res.imageName,
                imagePlacement: 'aboveBox',
                imageFit: 'contain',
              });
            }
          } catch {
            illustrated.push(sl);
          }
        }
        workingSlides = illustrated;
      } else if (autoAllRiddleIllustrations) {
        const illustrated: QuestionSlide[] = [];
        for (let i = 0; i < workingSlides.length; i++) {
          const sl = workingSlides[i];
          setStatusText(
            `🎨 جارٍ رسم صورة توضيحية ذكية للغز (${i + 1} من ${workingSlides.length})...`
          );
          try {
            const correctAns =
              sl.slideType === 'clues'
                ? sl.options?.[3] || sl.explanationText || ''
                : sl.options?.[sl.correctIndex] || sl.explanationText || '';
            const res = await generateSlidePuzzleIllustration(
              sl.question,
              selectedCategoryMeta.label,
              correctAns
            );
            illustrated.push({
              ...sl,
              imageDataUrl: res.dataUrl,
              imageName: res.imageName,
              imagePlacement: 'aboveBox',
              imageFit: 'contain',
            });
          } catch {
            illustrated.push(sl);
          }
        }
        workingSlides = illustrated;
      }

      if (autoMidRollBreaks && workingSlides.length >= 8) {
        workingSlides = insertMidRollBreakSlides(workingSlides, 5);
      }

      if (withVoice) {
        const resultSlides: QuestionSlide[] = [];
        let quotaWarning: string | undefined;

        for (let i = 0; i < workingSlides.length; i++) {
          if (quotaWarning) {
            resultSlides.push(workingSlides[i]);
            continue;
          }

          const res = await generateSlideVoiceoverSafe(
            workingSlides[i],
            voiceName,
            voiceMode,
            (stepLabel) =>
              setStatusText(`المشهد ${i + 1} من ${workingSlides.length}: ${stepLabel}`),
            workingSlides[i].slideType === 'dialogue' ? secondaryVoiceName : undefined
          );
          resultSlides.push(res.slide);

          if (res.warning) {
            quotaWarning = res.warning;
          }
        }

        const hookRes = await buildHookTemplatePatch(!quotaWarning);
        const finalPatch: Partial<TemplateSettings> = {
          ...longformTemplatePatch,
          ...hookRes.patch,
          ...(contentType === 'reminderKaraoke' ? { fontFamily: 'Amiri' as const } : {}),
        };
        onInsertSlides(
          resultSlides,
          insertMode,
          true,
          quotaWarning ?? hookRes.ttsWarning,
          themePreset,
          finalPatch
        );
      } else {
        const hookRes = await buildHookTemplatePatch(false);
        const finalPatch: Partial<TemplateSettings> = {
          ...longformTemplatePatch,
          ...hookRes.patch,
          ...(contentType === 'reminderKaraoke' ? { fontFamily: 'Amiri' as const } : {}),
        };
        onInsertSlides(workingSlides, insertMode, false, undefined, themePreset, finalPatch);
      }

      setPendingAiReview(null);
      setDupDecisions({});
      setStatusText('');
      window.dispatchEvent(new CustomEvent('shortvedio:presenter-demo', { detail: { pose: 'celebrate' } }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء الإدراج، حاول مجدداً.');
      setStatusText('');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async (insertMode: 'append' | 'replace') => {
    const trimmed = topic.trim() || selectedCategoryMeta.promptHint;

    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }

    const effectiveCount = contentType === 'escalating3' ? Math.max(3, count) : count;
    setErrorMsg('');
    setPendingAiReview(null);
    setIsGenerating(true);
    setStatusText(`جارٍ تأليف ${effectiveCount} أسئلة (${selectedCategoryMeta.label}) بالذكاء الاصطناعي...`);
    window.dispatchEvent(new CustomEvent('shortvedio:presenter-demo', { detail: { pose: 'thinkForehead' } }));

    try {
      const slides = await generateAiQuizSlides(
        trimmed,
        effectiveCount,
        difficulty,
        contentType,
        existingQuestions,
        selectedCategory,
        {
          reminderMood,
          sceneActorStyle,
          onProgress: (done, total) => {
            if (total > 10) {
              setStatusText(`جارٍ تأليف الفيديو الطويل (${done} / ${total} سؤال)...`);
            }
          },
        }
      );

      setStatusText('جارٍ فحص التكرار الدلالي مع البنك والمشاريع المحفوظة...');
      const matches = await findDuplicateMatches(slides, {
        currentSlides: existingQuestions.map((q) => ({ question: q }) as QuestionSlide),
        includeBank: true,
        includeSavedProjects: true,
      });

      if (matches.length > 0) {
        const initDecisions: Record<number, DuplicateDecision> = {};
        matches.forEach((m) => {
          initDecisions[m.candidateIndex] = 'pending';
        });
        setDupDecisions(initDecisions);
        setPendingAiReview({ slides, insertMode, topicLabel: trimmed, matches });
        setStatusText('');
        setIsGenerating(false);
        return;
      }

      await finalizeAiInsert(slides, insertMode, trimmed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'حدث خطأ أثناء التوليد، حاول مجدداً.'
      );
      setStatusText('');
      setIsGenerating(false);
    }
  };

  const handleBuildEscalating3Pack = async (insertMode: 'append' | 'replace' = 'replace') => {
    setErrorMsg('');
    setPendingAiReview(null);
    setIsGenerating(true);
    setStatusText('جارٍ تجهيز باقة الشورتس التصاعدية (3 مستويات: سهل ← متوسط ← عبقري)...');
    try {
      const pkg = buildEscalating3ShortsPackage({
        presetPackId: escalatingPresetId,
        topic: topic.trim() || undefined,
        cliffhangerOnFinal: escalatingCliffLast,
      });

      let finalSlides = pkg.slides;
      let warningMsg: string | undefined;

      if (withVoice) {
        const voiced: QuestionSlide[] = [];
        for (let i = 0; i < pkg.slides.length; i++) {
          if (warningMsg) {
            voiced.push(pkg.slides[i]);
            continue;
          }
          const res = await generateSlideVoiceoverSafe(
            pkg.slides[i],
            voiceName,
            voiceMode,
            (stepLabel) => setStatusText(`المستوى ${i + 1} من 3: ${stepLabel}`)
          );
          voiced.push(res.slide);
          if (res.warning) warningMsg = res.warning;
        }
        finalSlides = voiced;
      }

      onInsertSlides(
        finalSlides,
        insertMode,
        withVoice && !warningMsg,
        warningMsg ??
          'تم تجهيز شورتس الـ 3 مستويات (9:16) مع ربط اللايك والاشتراك والتعليقات بنجاح!',
        false,
        pkg.templatePatch,
        pkg.timingPatch
      );
      setStatusText('');
      window.dispatchEvent(
        new CustomEvent('shortvedio:presenter-demo', { detail: { pose: 'celebrate' } })
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز باقة الشورتس التصاعدية.');
      setStatusText('');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleBuildAlternating20Pack = (insertMode: 'append' | 'replace' = 'replace') => {
    setErrorMsg('');
    setPendingAiReview(null);
    const safeMarathonCount = Math.max(5, Math.min(60, Math.round(Number(marathonCount) || 20)));
    const pkg = buildAlternating20MarathonPackage({
      topic: topic.trim() || undefined,
      presetId: selectedLongformPresetId ?? 'marathonGrandArena',
      targetCount: safeMarathonCount,
    });
    try {
      void navigator.clipboard?.writeText(pkg.chaptersText).catch(() => {});
    } catch {
      // ignore clipboard errors
    }
    const bumperCount = Math.max(0, Math.ceil(safeMarathonCount / 5) - 1);
    onInsertSlides(
      pkg.slides,
      insertMode,
      false,
      `تم بناء ماراثون الـ ${safeMarathonCount} لغزاً المتنوع (~${pkg.estimatedMinutes} دقيقة · 16:9) مع ${bumperCount} فواصل تفاعلية ونسخ فصول يوتيوب تلقائياً!`,
      false,
      pkg.templatePatch,
      pkg.timingPatch
    );
    window.dispatchEvent(
      new CustomEvent('shortvedio:presenter-demo', { detail: { pose: 'celebrate' } })
    );
  };

  const handleConsultAi = async (customMessage?: string) => {
    if (isConsulting || isBatchGenerating) return;
    const msg =
      (customMessage ?? consultInput).trim() ||
      `أريد تجهيز ${batchTargetCount} سؤال متنوع في مجال ${selectedCategoryMeta.label} بدون تكرار.`;

    setConsultInput('');
    setBankNotice('');
    setIsConsulting(true);
    setConsultMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: msg },
    ]);

    try {
      const res = await adviseQuestionBankPlan({
        category: selectedCategory,
        targetCount: batchTargetCount,
        userMessage: msg,
        existingSubtopics: plannedSubtopics,
      });
      setPlannedSubtopics(res.subtopics);
      setConsultMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: res.reply },
      ]);
    } finally {
      setIsConsulting(false);
    }
  };

  const handleStartBatchGeneration = async () => {
    if (isBatchGenerating) return;

    let activeSubtopics = [...plannedSubtopics];
    if (activeSubtopics.length === 0) {
      const plan = await adviseQuestionBankPlan({
        category: selectedCategory,
        targetCount: batchTargetCount,
        userMessage: consultInput.trim() || `تجهيز ${batchTargetCount} سؤال في ${selectedCategoryMeta.label}`,
      });
      activeSubtopics = plan.subtopics;
      setPlannedSubtopics(plan.subtopics);
      setConsultMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: plan.reply },
      ]);
    }

    batchAbortRef.current = false;
    setIsBatchGenerating(true);
    setBankNotice('');

    const target = batchTargetCount;
    let savedTotal = 0;
    let skippedTotal = 0;
    let consecutiveFailures = 0;
    let round = 0;
    const batchSize = 10;

    setBatchProgress({
      saved: 0,
      target,
      skippedDupes: 0,
      currentLabel: 'جارٍ بدء التوليد وتجهيز الذاكرة...',
    });

    try {
      const maxRounds = Math.ceil(target / batchSize) + 8;
      while (!batchAbortRef.current && savedTotal < target && round < maxRounds) {
        const subtopic = activeSubtopics[round % activeSubtopics.length] || selectedCategoryMeta.label;
        const neededNow = Math.min(batchSize, target - savedTotal);
        const promptForBatch = `${selectedCategoryMeta.label} — محور: ${subtopic} (دفعة رقم ${round + 1})`;

        setBatchProgress({
          saved: savedTotal,
          target,
          skippedDupes: skippedTotal,
          currentLabel: `توليد دفعة (${round + 1}): ${subtopic}...`,
        });

        try {
          const generatedSlides = await generateAiQuizSlides(
            promptForBatch,
            neededNow,
            difficulty,
            contentType,
            existingQuestions,
            selectedCategory,
            { reminderMood, sceneActorStyle }
          );
          consecutiveFailures = 0;

          const folderPath = targetFolderId ? buildFolderBreadcrumb(targetFolderId, bankFolders) : undefined;
          const storeRes = await addQuestionsToBank(
            generatedSlides,
            selectedCategory,
            subtopic,
            false,
            targetFolderId || undefined,
            folderPath
          );
          if (cloudUser && storeRes.addedItems.length > 0) {
            void pushBankQuestionsToCloud(storeRes.addedItems).catch(() => {});
          }
          savedTotal += storeRes.addedItems.length;
          skippedTotal += storeRes.skippedDuplicates;

          setBatchProgress({
            saved: savedTotal,
            target,
            skippedDupes: skippedTotal,
            currentLabel: `تم حفظ ${savedTotal} / ${target} سؤال جديد في الذاكرة`,
          });
          await refreshBank();
        } catch (err) {
          consecutiveFailures += 1;
          const msg = err instanceof Error ? err.message : 'تعذر توليد الدفعة';
          if (consecutiveFailures >= 3) {
            setBankNotice(`توقف التوليد مؤقتاً بعد حفظ ${savedTotal} سؤالاً: ${msg}`);
            break;
          }
          setBatchProgress({
            saved: savedTotal,
            target,
            skippedDupes: skippedTotal,
            currentLabel: `انتظار قصير لتخفيف الضغط ثم استكمال الدفعات...`,
          });
          await new Promise((r) => setTimeout(r, 2200));
        }

        round += 1;
        if (!batchAbortRef.current && savedTotal < target) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }

      if (batchAbortRef.current) {
        setBankNotice(`تم إيقاف التوليد وحفظ ${savedTotal} سؤالاً جديداً في الذاكرة بنجاح.`);
      } else if (savedTotal > 0) {
        setBankNotice(
          `اكتمل الحفظ! أضيف ${savedTotal} سؤالاً جديداً في «${selectedCategoryMeta.label}» (تجاوز ${skippedTotal} مكرراً).`
        );
      }
    } finally {
      setIsBatchGenerating(false);
      setBatchProgress(null);
      await refreshBank();
    }
  };

  const handleUseBankQuestion = async (item: BankQuestionItem, insertMode: 'append' | 'replace' = 'append') => {
    if (bankActionId) return;
    setBankActionId(item.id);
    setBankNotice('');
    try {
      try {
        soundEngine.getContext();
      } catch {
        // ignore
      }

      let slide = bankItemToQuestionSlide(item);
      let warningMsg: string | undefined;

      if (withVoice) {
        const res = await generateSlideVoiceoverSafe(slide, voiceName, voiceMode);
        slide = res.slide;
        warningMsg = res.warning;
      }

      await markBankQuestionsUsed([item.id], true);
      if (cloudUser) {
        void updateCloudBankQuestionUsed(item.id, true, item).catch(() => {});
      }
      await refreshBank();

      const shouldApplyMath = item.category === 'math' && autoApplyMathTheme;
      const shouldApplyIslamic = item.category === 'islamic' && autoApplyIslamicTheme;
      const themePreset: 'math' | 'islamic' | false = shouldApplyMath
        ? 'math'
        : shouldApplyIslamic
          ? 'islamic'
          : false;
      const hookRes = await buildHookTemplatePatch(withVoice && !warningMsg);
      onInsertSlides(
        [slide],
        insertMode,
        withVoice || Boolean(hookRes.patch.showIntroHook),
        warningMsg ?? hookRes.ttsWarning,
        themePreset,
        hookRes.patch
      );
    } finally {
      setBankActionId(null);
    }
  };

  const handlePickRandomUnused = async () => {
    const pool = bankItems.filter((item) => !item.usedInVideo);
    if (pool.length === 0) {
      setBankNotice('لا توجد أسئلة غير مستخدمة ضمن الفلتر الحالي. ولّد دفعة جديدة أو بدّل الفلتر.');
      return;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    await handleUseBankQuestion(picked, 'append');
  };

  const handleExportBankJson = async () => {
    const all = await getAllBankQuestions();
    if (all.length === 0) {
      setBankNotice('الذاكرة فارغة حالياً.');
      return;
    }
    const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
    await saveOrDownloadBlob(
      blob,
      `question-bank-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    setBankNotice(`تم تصدير نسخة احتياطية تحتوي ${all.length} سؤالاً.`);
  };

  const handleInsertStarterPack = async (kind: 'reminder' | 'stickman') => {
    if (isGenerating || isBatchGenerating) return;
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    const starterSlides =
      kind === 'reminder'
        ? buildStarterReminderPack(reminderMood)
        : buildStarterStickmanPack(sceneActorStyle);

    setErrorMsg('');
    setIsGenerating(true);
    try {
      if (withVoice) {
        const voiced: QuestionSlide[] = [];
        let quotaWarning: string | undefined;
        for (let i = 0; i < starterSlides.length; i++) {
          if (quotaWarning) {
            voiced.push(starterSlides[i]);
            continue;
          }
          const res = await generateSlideVoiceoverSafe(
            starterSlides[i],
            voiceName,
            voiceMode,
            (stepLabel) =>
              setStatusText(`المشهد ${i + 1} من ${starterSlides.length}: ${stepLabel}`)
          );
          voiced.push(res.slide);
          if (res.warning) quotaWarning = res.warning;
        }
        onInsertSlides(
          voiced,
          'replace',
          true,
          quotaWarning,
          kind === 'reminder' ? 'islamic' : false,
          kind === 'reminder' ? { fontFamily: 'Amiri', showIntroHook: false } : undefined
        );
      } else {
        onInsertSlides(
          starterSlides,
          'replace',
          false,
          undefined,
          kind === 'reminder' ? 'islamic' : false,
          kind === 'reminder' ? { fontFamily: 'Amiri', showIntroHook: false } : undefined
        );
      }
      setStatusText('');
      window.dispatchEvent(
        new CustomEvent('shortvedio:presenter-demo', { detail: { pose: 'celebrate' } })
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الباقة الجاهزة.');
      setStatusText('');
    } finally {
      setIsGenerating(false);
    }
  };

  const fullVoiceCountLabel =
    contentType === 'reminderKaraoke'
      ? 'تلاوة هادئة (1)'
      : contentType === 'dialogue'
        ? 'حوار بصوتين (4-6)'
        : contentType === 'stickmanScene' || contentType === 'storyScene' || contentType === 'tierList'
          ? 'سرد المشهد (1)'
          : contentType === 'oddOneOut' || contentType === 'emojiPuzzle' || contentType === 'silhouetteGuess'
            ? '+التحدي والحل (3)'
            : contentType === 'trueFalse' || contentType === 'versus' || contentType === 'higherLower' || contentType === 'teamBattle'
              ? '+الطرفين (4)'
              : contentType === 'clues' || contentType === 'multiple3'
                ? '+3 عناصر (5)'
                : '+4 خيارات (6)';

  const visibleBankItems = bankItems.slice(0, bankDisplayLimit);

  return (
    <div className="flex flex-col gap-3.5 pb-6">
      {/* Header + Sub-Tab Switcher */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-bold text-[var(--ptxt)]">
              الذكاء الاصطناعي وبنك الأسئلة
            </h2>
            <p className="text-[11px] text-[var(--pmuted)]">
              ذاكرة تمنع التكرار وتصل إلى +2000 سؤال مصنف مع تتبع ✅
            </p>
          </div>
          {bankStats && (
            <span className="px-2 py-1 rounded-lg bg-[#00B050]/12 border border-[#00B050]/35 text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] whitespace-nowrap">
              الذاكرة: {bankStats.total}
            </span>
          )}
        </div>

        {onOpenAiPresenterStudio && (
          <button
            type="button"
            onClick={onOpenAiPresenterStudio}
            className="flex items-center justify-between gap-2 w-full px-3 py-2.5 rounded-xl bg-gradient-to-l from-[#00B050]/18 via-[var(--surface)] to-[#d4a73a]/12 hover:border-[#00B050] border border-[#00B050]/50 text-xs font-extrabold text-[var(--ptxt)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Video className="w-4 h-4 text-[#00B050] shrink-0" />
              <span className="truncate">استوديو الراوي الذكي البشري (Tavus AI Presenter)</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                hasAiPresenter
                  ? 'bg-[#00B050] text-white'
                  : aiPresenterConfigured
                    ? 'bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40'
                    : 'bg-[var(--panel)] text-[var(--pmuted)] border border-[var(--pline)]'
              }`}
            >
              {hasAiPresenter ? 'مُدرج ✓' : aiPresenterConfigured ? 'متصل ✓ · افتح' : 'فتح'}
            </span>
          </button>
        )}

        {onOpenLargeVault && (
          <button
            type="button"
            onClick={onOpenLargeVault}
            className="flex items-center justify-between gap-2 w-full px-3 py-2.5 rounded-xl bg-[#00B050]/12 hover:bg-[#00B050]/20 border border-[#00B050]/45 text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FolderTree className="w-4 h-4 shrink-0" />
              <span>فتح مكتبة الذاكرة الكبيرة (مجلدات متداخلة وإضافة يدوية)</span>
            </span>
            <Maximize2 className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <button
            type="button"
            disabled={isGenerating || isBatchGenerating}
            onClick={() => setSubTab('director')}
            className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              subTab === 'director'
                ? 'bg-[#00B050] text-white'
                : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">المخرج الذكي</span>
          </button>
          <button
            type="button"
            disabled={isGenerating || isBatchGenerating}
            onClick={() => setSubTab('direct')}
            className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              subTab === 'direct'
                ? 'bg-[#00B050] text-white'
                : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">توليد مباشر</span>
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => setSubTab('bank')}
            className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              subTab === 'bank'
                ? 'bg-[#00B050] text-white'
                : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Brain className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">بنك الذاكرة</span>
          </button>
        </div>

        {/* Target Folder Picker for Saving Generated Questions */}
        {bankFolders.length > 0 && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <span className="text-[11px] font-bold text-[var(--pmuted)] whitespace-nowrap">
              حفظ في مجلد:
            </span>
            <select
              value={targetFolderId}
              disabled={isGenerating || isBatchGenerating}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="flex-1 min-w-0 bg-[var(--panel)] border border-[var(--pline)] rounded-lg px-2 py-1 text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
            >
              <option value="">بدون مجلد محدد</option>
              {bankFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.emoji || '📁'} {buildFolderBreadcrumb(f.id, bankFolders) || f.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ================= SUB-TAB 0: AI STUDIO DIRECTOR COMPOSER ================= */}
      {subTab === 'director' && (
        <AiDirectorComposer
          existingQuestions={existingQuestions}
          hasExistingSlides={hasExistingSlides}
          voiceName={voiceName}
          targetFolderId={targetFolderId}
          onVoiceChange={onVoiceChange}
          onInsertSlides={onInsertSlides}
          onSavedToBank={() => {
            void refreshBank();
          }}
          sharedIntentText={sharedIntentText}
        />
      )}

      {/* Category Selector (Hidden in dedicated Reminder, Math, or AI Director tabs) */}
      {subTab !== 'director' && workspaceType !== 'reminder' && workspaceType !== 'math' && (
        <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-[var(--ptxt)]">المجال / التصنيف المطلوب:</span>
            <span className="text-[#00B050] dark:text-[#6ee7b7] font-bold">
              {selectedCategoryMeta.emoji} {selectedCategoryMeta.label}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1">
            {QUIZ_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              const catCount = bankStats?.byCategory?.[cat.id]?.total ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={isGenerating || isBatchGenerating}
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  <span className="truncate">
                    {cat.emoji} {cat.label}
                  </span>
                  {catCount > 0 && (
                    <span className="font-mono-nums text-[9px] opacity-80 shrink-0">
                      {catCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Content Mode Switch: Unlocked for viralTrends (all 13 games) & narrative */}
      {subTab !== 'director' && (
      <div className="flex flex-col gap-2">
        {workspaceType === 'viralTrends' ? (
          <div className="flex flex-col gap-1.5 p-1.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center justify-between px-1 text-[11px]">
              <span className="font-bold text-[var(--pmuted)]">اختر اللعبة / التحدي للتوليد:</span>
              <span className="font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                {VIRAL_GAME_OPTIONS.find((g) => g.id === contentType)?.label ||
                  (contentType === 'escalating3' ? 'تحدي 3 مستويات 📈' : 'أوجد المختلف 👀')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
              {[
                ...VIRAL_GAME_OPTIONS.map((g) => ({
                  id: g.id as AiQuizContentType,
                  label: g.label,
                })),
                { id: 'zoomMystery' as AiQuizContentType, label: 'تحدي الزوم العكسي 🔎' },
                { id: 'spotDiff' as AiQuizContentType, label: 'أوجد الفرق / الخطأ 🆚' },
                { id: 'escalating3' as AiQuizContentType, label: 'تحدي 3 مستويات 📈' },
              ].map((modeBtn) => {
                const active = contentType === modeBtn.id;
                return (
                  <button
                    key={modeBtn.id}
                    type="button"
                    disabled={isGenerating || isBatchGenerating}
                    onClick={() => {
                      setContentType(modeBtn.id);
                      if (modeBtn.id === 'escalating3' && count < 3) {
                        setCount(3);
                      }
                    }}
                    className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-colors whitespace-nowrap truncate cursor-pointer ${
                      active
                        ? 'bg-[#00B050] text-white'
                        : 'bg-[var(--panel)]/70 text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {modeBtn.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : workspaceMeta && workspaceType !== 'narrative' ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-[11px]">
            <span className="text-[var(--pmuted)]">نوع التوليد المعزول:</span>
            <span className="font-extrabold text-[#00B050] dark:text-[#6ee7b7] truncate">
              {workspaceMeta.label}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            {(
              [
                { id: 'general', label: 'ثقافة (4 خيارات)', icon: 'sparkles' },
                { id: 'multiple3', label: '3 خيارات 🎯', icon: 'none' },
                { id: 'trueFalse', label: 'صح أم خطأ ✓✗', icon: 'none' },
                { id: 'clues', label: '3 تلميحات 🔍', icon: 'none' },
                { id: 'versus', label: 'مقارنة VS ⚡', icon: 'none' },
                ...VIRAL_GAME_OPTIONS.map((g) => ({
                  id: g.id as AiQuizContentType,
                  label: g.label,
                  icon: 'none' as const,
                })),
                { id: 'zoomMystery', label: 'زوم/تمويه 🔎', icon: 'none' },
                { id: 'spotDiff', label: 'أوجد الفرق 🆚', icon: 'none' },
                { id: 'dialogue', label: 'بودكاست ثنائي 🎙️', icon: 'none' },
                { id: 'storyScene', label: 'وثائقي مرسوم 🎬', icon: 'none' },
                { id: 'escalating3', label: 'تحدي 3 مستويات 📈', icon: 'none' },
                { id: 'math', label: 'رياضيات 🧮', icon: 'calc' },
                { id: 'reminderKaraoke', label: 'تذكير خام 🌙', icon: 'none' },
                { id: 'stickmanScene', label: 'ستيكمان / أنيمي 🕺', icon: 'none' },
              ] as const
            ).map((modeBtn) => {
              const active = contentType === modeBtn.id;
              return (
                <button
                  key={modeBtn.id}
                  type="button"
                  disabled={isGenerating || isBatchGenerating}
                  onClick={() => {
                    setContentType(modeBtn.id);
                    if (modeBtn.id === 'math') {
                      setSelectedCategory('math');
                    } else if (modeBtn.id === 'reminderKaraoke') {
                      setSelectedCategory('islamic');
                      setHookEnabled(false);
                    } else if (modeBtn.id === 'escalating3' && count < 3) {
                      setCount(3);
                    }
                  }}
                  className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--panel)]'
                  }`}
                >
                  {modeBtn.icon === 'sparkles' && <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                  {modeBtn.icon === 'calc' && <Calculator className="w-3.5 h-3.5 shrink-0" />}
                  <span>{modeBtn.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {contentType === 'storyScene' ||
        contentType === 'zoomMystery' ||
        contentType === 'spotDiff' ||
        contentType === 'silhouetteGuess' ? (
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSceneVisuals}
              onChange={(e) => setAutoSceneVisuals(e.target.checked)}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
            <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
              🎨 توليد رسم توضيحي بالذكاء الاصطناعي تلقائياً لكل شريحة (متوافق مع الباقة المجانية)
            </span>
          </label>
        ) : contentType !== 'reminderKaraoke' && contentType !== 'stickmanScene' ? (
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoAllRiddleIllustrations}
              onChange={(e) => setAutoAllRiddleIllustrations(e.target.checked)}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
            <span className="text-[11px] font-bold text-[var(--ptxt)]">
              🎨 رسم صور توضيحية ذكية لجميع الألغاز تلقائياً (تعزز التفاعل والفهم البصري)
            </span>
          </label>
        ) : null}

        {contentType === 'dialogue' && (
          <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/35 text-[11px] font-bold text-sky-300 leading-relaxed">
            🎙️ وضع البودكاست الثنائي ينشئ حواراً متبادلاً بين محاورَين مع تمييز المتحدث النشط ومؤشر صوتي حركي وصوتَين مختلفين بالذكاء!
          </div>
        )}

        {contentType === 'escalating3' && (
          <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/40 text-[11px] font-bold text-amber-300">
            📈 يتم وسم الأسئلة تلقائياً بالتدرج: سهل (90%) ← متوسط (40%) ← مستحيل (1%) لزيادة التحدي في آخر الفيديو!
          </div>
        )}

        {contentType === 'reminderKaraoke' && (
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-emerald-950/20 border border-emerald-500/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-emerald-300">
                🌙 أسلوب «تذكير خام» (كاريوكي كلمة بكلمة + خط أميري)
              </span>
              <button
                type="button"
                disabled={isGenerating || isBatchGenerating}
                onClick={() => void handleInsertStarterPack('reminder')}
                className="px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
              >
                أذكار وتذكير خام جاهز (3 مشاهد) ⚡
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
              {REMINDER_MOOD_CHOICES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isGenerating || isBatchGenerating}
                  onClick={() => setReminderMood(m.id)}
                  className={`py-1.5 px-2 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors ${
                    reminderMood === m.id
                      ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {contentType === 'stickmanScene' && (
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-amber-950/20 border border-amber-500/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-amber-300">
                🕺 أسلوب القصص المصورة (شخصية متحركة + خطوات القصة)
              </span>
              <button
                type="button"
                disabled={isGenerating || isBatchGenerating}
                onClick={() => {
                  setCount(6);
                  const storyIdea =
                    topic.trim() ||
                    'قصة ملهمة من 6 مشاهد مترابطة: من الفكرة البسيطة إلى النجاح الحقيقي خطوة بخطوة';
                  if (!topic.trim()) setTopic(storyIdea);
                  void generateAiQuizSlides(
                    storyIdea,
                    6,
                    difficulty,
                    'stickmanScene',
                    existingQuestions,
                    selectedCategory,
                    { reminderMood, sceneActorStyle }
                  ).then((generated) => finalizeAiInsert(generated, 'replace', storyIdea)).catch((err) => {
                    setErrorMsg(err instanceof Error ? err.message : 'تعذر توليد القصة.');
                  });
                }}
                className="px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
              >
                قصة 6 مشاهد بالذكاء ✨
              </button>
              <button
                type="button"
                disabled={isGenerating || isBatchGenerating}
                onClick={() => void handleInsertStarterPack('stickman')}
                className="px-2.5 py-1 rounded-lg bg-[var(--gold)] hover:brightness-105 disabled:opacity-50 text-black text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
              >
                قصة جاهزة (3 مشاهد) ⚡
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isGenerating || isBatchGenerating}
                onClick={() => setSceneActorStyle('stickman')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                  sceneActorStyle === 'stickman'
                    ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                }`}
              >
                🕺 شخصية ستيكمان (2D)
              </button>
              <button
                type="button"
                disabled={isGenerating || isBatchGenerating}
                onClick={() => setSceneActorStyle('animeHero')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                  sceneActorStyle === 'animeHero'
                    ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                }`}
              >
                🌸 بطل أنيمي تشيبي (2D)
              </button>
            </div>
          </div>
        )}

        {(contentType === 'math' || selectedCategory === 'math') && (
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApplyMathTheme}
              onChange={(e) => setAutoApplyMathTheme(e.target.checked)}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer"
            />
            <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
              تطبيق خلفية سبورة الرياضيات وكشف (3 حمر + أخضر) تلقائياً
            </span>
          </label>
        )}
        {(selectedCategory === 'islamic' || contentType === 'reminderKaraoke') &&
          contentType !== 'math' && (
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApplyIslamicTheme}
              onChange={(e) => setAutoApplyIslamicTheme(e.target.checked)}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer"
            />
            <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
              تطبيق القالب الإسلامي الذهبي تلقائياً لأسئلة الإسلاميات والتذكير 🌙
            </span>
          </label>
        )}
      </div>
      )}

      {/* ================= SUB-TAB 1: DIRECT GENERATION ================= */}
      {subTab === 'direct' && (
        <>
          {/* Video Format Switcher: Shorts 9:16 vs Long-Form 16:9 */}
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-extrabold text-[var(--ptxt)]">مدة وأبعاد الفيديو:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setVideoFormatMode('shorts');
                    if (count > 8) setCount(3);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold cursor-pointer transition-colors ${
                    videoFormatMode === 'shorts'
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  📱 شورتس سريع (9:16)
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setVideoFormatMode('longform');
                    if (count < 10) setCount(15);
                    if (!selectedLongformPresetId) {
                      setSelectedLongformPresetId('marathonGrandArena');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold cursor-pointer transition-colors ${
                    videoFormatMode === 'longform'
                      ? 'bg-[var(--gold)] text-[#0c0c0c]'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  🎥 فيديو طويل يوتيوب (16:9)
                </button>
              </div>
            </div>

            {videoFormatMode === 'longform' && (
              <div className="flex flex-col gap-2 pt-1.5 border-t border-[var(--pline)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--gold)]">
                    أفكار وبرامج جاهزة للفيديو الطويل (اضغط للاختيار الفوري):
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {LONGFORM_VIDEO_BLUEPRINTS.map((bp) => {
                    const isPicked =
                      selectedLongformPresetId === bp.presetId && topic.trim() === bp.topic.trim();
                    return (
                      <button
                        key={bp.id}
                        type="button"
                        disabled={isGenerating}
                        onClick={() => {
                          setSelectedLongformPresetId(bp.presetId);
                          setSelectedCategory(bp.category);
                          if (workspaceType === 'quiz4' || workspaceType === 'narrative') {
                            setContentType(bp.contentType);
                          }
                          setCount(bp.count);
                          setDifficulty(bp.difficulty);
                          setTopic(bp.topic);
                        }}
                        className={`flex flex-col gap-0.5 p-2 rounded-lg border text-right transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-[var(--gold)]/14 border-[var(--gold)]'
                            : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[#00B050]'
                        }`}
                      >
                        <span className="text-[11px] font-extrabold text-[var(--ptxt)] truncate">
                          {bp.emoji} {bp.title}
                        </span>
                        <span className="text-[9.5px] text-[var(--pmuted)] leading-snug line-clamp-2">
                          {bp.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyLongformStyling}
                    onChange={(e) => setApplyLongformStyling(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer shrink-0"
                  />
                  <span className="text-[10.5px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                    تحويل الاستوديو إلى 16:9 + ثيم الباقة المختارة + شريط التقدم وكشف الدليل تلقائياً
                  </span>
                </label>

                {applyLongformStyling && (
                  <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableWideTvSidebar}
                      onChange={(e) => setEnableWideTvSidebar(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer shrink-0"
                    />
                    <span className="text-[10.5px] font-bold text-[var(--ptxt)]">
                      📺 تفعيل وضع الاستوديو التلفزيوني بعمودين (خريطة الأسئلة والنقاط جانباً)
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoMidRollBreaks}
                    onChange={(e) => setAutoMidRollBreaks(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer shrink-0"
                  />
                  <span className="text-[10.5px] font-bold text-[var(--ptxt)]">
                    ☕ إدراج بطاقة استراحة وتفاعل منتصف الفيديو تلقائياً كل 5 أسئلة (عند 8+ شرائح)
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* 1-Click Viral "لغز فقط" Studio Quick Packs (Shorts 9:16 & Marathon 16:9) */}
          <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--gold)]/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span className="text-[11px] font-extrabold text-[var(--ptxt)]">
                  باقات «لغز فقط» الجاهزة بضغطة واحدة (شورتس + طويل 16:9)
                </span>
              </div>
              <span className="text-[10px] font-mono-nums text-[var(--pmuted)]">جاهز للنشر</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {ESCALATING_3_PRESETS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setEscalatingPresetId(pack.id)}
                  className={`flex flex-col gap-0.5 p-2 rounded-lg border text-right cursor-pointer transition-colors ${
                    escalatingPresetId === pack.id
                      ? 'bg-[#00B050]/12 border-[#00B050] text-[var(--ptxt)]'
                      : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--pmuted)]'
                  }`}
                >
                  <span className="text-[10.5px] font-extrabold text-[var(--ptxt)] truncate">
                    {pack.emoji} {pack.label}
                  </span>
                  <span className="text-[9.5px] leading-snug line-clamp-2">{pack.description}</span>
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer">
              <input
                type="checkbox"
                checked={escalatingCliffLast}
                onChange={(e) => setEscalatingCliffLast(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer shrink-0"
              />
              <span className="text-[10px] font-bold text-[var(--ptxt)]">
                💬 إخفاء حل المستوى الثالث (تشويق بالتعليقات لرفع نسبة الإكمال 120%+)
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
              <span className="text-[10.5px] font-bold text-[var(--ptxt)]">
                عدد ألغاز الماراثون (5–60):
              </span>
              <div className="flex items-center gap-1">
                {[15, 20, 25, 30, 40].map((mc) => (
                  <button
                    key={mc}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setMarathonCount(mc)}
                    className={`px-2 py-0.5 rounded text-[10.5px] font-mono-nums font-bold cursor-pointer transition-colors ${
                      marathonCount === mc
                        ? 'bg-[var(--gold)] text-[#0f172a]'
                        : 'bg-[var(--surface)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {mc}
                  </button>
                ))}
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={marathonCount}
                  disabled={isGenerating}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) setMarathonCount(Math.max(5, Math.min(60, v)));
                  }}
                  aria-label="عدد ألغاز الماراثون المخصص"
                  className="w-12 px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] text-[10.5px] font-mono-nums font-bold text-center text-[var(--ptxt)] focus:border-[var(--gold)] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void handleBuildEscalating3Pack('replace')}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>تجهيز شورتس الـ 3 مستويات (9:16)</span>
              </button>

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleBuildAlternating20Pack('replace')}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--gold)]/15 hover:bg-[var(--gold)]/25 border border-[var(--gold)]/55 disabled:opacity-50 text-[var(--gold)] text-[11px] font-bold cursor-pointer transition-colors"
              >
                <Video className="w-3.5 h-3.5" />
                <span>
                  بناء ماراثون الـ {marathonCount} لغزاً (16:9 · ~
                  {Math.max(2, Math.round((marathonCount * 25) / 60))} د)
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[var(--ptxt)]">
                فكرة الفيديو أو الموضوع ({selectedCategoryMeta.label})
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    const pool = RANDOM_DISCUSSION_AND_QUIZ_IDEAS.filter((item) => item !== topic);
                    const pick =
                      pool[Math.floor(Math.random() * pool.length)] ||
                      RANDOM_DISCUSSION_AND_QUIZ_IDEAS[0];
                    setTopic(pick);
                  }}
                  className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[#00B050] cursor-pointer"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>فكرة جديدة</span>
                </button>
                {topic.trim() && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setTopic('')}
                    className="text-[10px] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                  >
                    مسح
                  </button>
                )}
              </div>
            </div>
            <textarea
              rows={3}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              disabled={isGenerating}
              placeholder={`مثال في ${selectedCategoryMeta.label}: ${selectedCategoryMeta.promptHint}...`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-sm text-[var(--ptxt)] placeholder:text-[var(--pmuted)] resize-none leading-relaxed"
            />

            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setTopic(s)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
                <span>
                  {contentType === 'stickmanScene' || contentType === 'reminderKaraoke'
                    ? 'عدد المشاهد'
                    : 'عدد الأسئلة'}
                </span>
                <span className="font-mono-nums text-[#00B050] font-bold">{count}</span>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
                {(videoFormatMode === 'longform'
                  ? contentType === 'stickmanScene' || contentType === 'reminderKaraoke'
                    ? [8, 12, 16, 20, 30]
                    : [10, 15, 20, 25, 30, 40]
                  : contentType === 'stickmanScene' || contentType === 'reminderKaraoke'
                    ? [3, 5, 6, 8]
                    : [1, 2, 3, 5, 8]
                ).map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setCount(n)}
                    className={`flex-1 py-1.5 rounded-md text-xs font-mono-nums font-bold transition-colors cursor-pointer ${
                      count === n
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={count}
                  disabled={isGenerating}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) setCount(Math.max(1, Math.min(60, v)));
                  }}
                  title="عدد مخصص (1 إلى 60)"
                  className="w-11 py-1 px-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-[11px] font-mono-nums font-bold text-center text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--ptxt)]">مستوى الصعوبة</span>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
                {['سهل', 'متوسط', 'صعب'].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setDifficulty(lvl)}
                    className={`flex-1 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                      difficulty === lvl
                        ? 'bg-[var(--panel)] text-[var(--gold)] border border-[var(--pline)]'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ================= SUB-TAB 2: MEMORY VAULT & AI CONSULTANT ================= */}
      {subTab === 'bank' && (
        <div className="flex flex-col gap-3.5">
          {/* Cloud Firebase Sync Card */}
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Cloud className={`w-4 h-4 shrink-0 ${cloudUser ? 'text-[#00B050]' : 'text-[var(--pmuted)]'}`} />
                <span className="text-[11px] font-bold text-[var(--ptxt)] truncate">
                  {cloudUser
                    ? `سحابة Firebase (${cloudUser.email || 'حسابك'})`
                    : 'مزامنة الذاكرة سحابياً (Firebase)'}
                </span>
              </div>
              {cloudUser ? (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isCloudSyncing || !isOnline}
                    onClick={() => void handleCloudSyncNow(false)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isCloudSyncing ? 'animate-spin' : ''}`} />
                    <span>{isCloudSyncing ? 'مزامنة...' : 'مزامنة الآن'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOutFirebaseUser()}
                    title="تسجيل خروج المزامنة"
                    className="p-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                  </button>
                </div>
              ) : isAndroidNativeApp() ? (
                <button
                  type="button"
                  onClick={() => launchWebLinkLoginForApk(getWebLoginBaseUrl())}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold cursor-pointer shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>دخول عبر الموقع</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCloudSyncing || !isOnline}
                  onClick={() => void handleCloudSyncNow(false)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {isCloudSyncing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Cloud className="w-3 h-3" />
                  )}
                  <span>ربط بحساب Google</span>
                </button>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--pmuted)]">
              <span className="flex items-center gap-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !isOnline ? 'bg-amber-400' : cloudUser ? 'bg-[#00B050]' : 'bg-[var(--pmuted)]'
                  }`}
                />
                {!isOnline
                  ? 'وضع أوفلاين (الحفظ محلي الآن)'
                  : cloudSyncMeta
                    ? `آخر مزامنة: ${new Date(cloudSyncMeta.lastSyncedAt).toLocaleTimeString('ar-EG', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : 'الأسئلة المخصصة والمنفذة تُزامَن تلقائياً لحفظ الحصة'}
              </span>
              {cloudUser && isOnline && (
                <button
                  type="button"
                  disabled={isCloudSyncing}
                  onClick={() => void handleCloudSyncNow(true)}
                  className="text-[10px] font-bold text-[#00B050] hover:underline cursor-pointer disabled:opacity-50"
                >
                  نسخ كل البنك
                </button>
              )}
            </div>
          </div>

          {/* Stats Bar */}
          {bankStats && (
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex flex-col items-center">
                <span className="text-[10px] text-[var(--pmuted)]">إجمالي الذاكرة</span>
                <span className="text-sm font-extrabold font-mono-nums text-[var(--ptxt)]">
                  {bankStats.total}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex flex-col items-center">
                <span className="text-[10px] text-[var(--pmuted)]">متاح (جديد)</span>
                <span className="text-sm font-extrabold font-mono-nums text-[var(--gold)]">
                  {bankStats.unused}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/35 flex flex-col items-center">
                <span className="text-[10px] text-[#00B050] dark:text-[#6ee7b7]">تم تنفيذه ✅</span>
                <span className="text-sm font-extrabold font-mono-nums text-[#00B050] dark:text-[#6ee7b7]">
                  {bankStats.used}
                </span>
              </div>
            </div>
          )}

          {/* AI Consultation & Batch Builder */}
          <div className="p-3 rounded-xl bg-[var(--surface)] border border-[#00B050]/35 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <MessageSquareText className="w-4 h-4 text-[#00B050]" />
                <span className="text-xs font-extrabold text-[var(--ptxt)]">
                  استشارة الذكاء وتجهيز دفعات الذاكرة
                </span>
              </div>
              <span className="text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                {selectedCategoryMeta.emoji} {selectedCategoryMeta.label}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--pmuted)]">حجم الدفعة المطلوبة:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {[25, 50, 100, 200].map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={isBatchGenerating}
                    onClick={() => setBatchTargetCount(n)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono-nums font-bold cursor-pointer ${
                      batchTargetCount === n
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Mini Consultation Chat Thread */}
            {consultMessages.length > 0 && (
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto p-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {consultMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`px-2.5 py-2 rounded-lg text-[11px] leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#00B050]/15 text-[var(--ptxt)] self-start'
                        : 'bg-[var(--surface)] text-[var(--ptxt)] border border-[var(--pline)]'
                    }`}
                  >
                    <span className="font-bold text-[#00B050] ml-1">
                      {m.role === 'user' ? 'أنت:' : 'المستشار الذكي:'}
                    </span>
                    {m.text}
                  </div>
                ))}
              </div>
            )}

            {/* Planned Subtopics Chips */}
            {plannedSubtopics.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold text-[var(--pmuted)]">
                  المحاور المعتمدة للتوزيع (لمنع التكرار):
                </span>
                <div className="flex flex-wrap gap-1">
                  {plannedSubtopics.map((sub, i) => (
                    <span
                      key={`${sub}-${i}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-[10px] text-[var(--ptxt)]"
                    >
                      <span>{sub}</span>
                      {!isBatchGenerating && (
                        <button
                          type="button"
                          onClick={() =>
                            setPlannedSubtopics((prev) => prev.filter((_, idx) => idx !== i))
                          }
                          className="text-[var(--pmuted)] hover:text-rose-400 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newSubtopicInput}
                    disabled={isBatchGenerating}
                    onChange={(e) => setNewSubtopicInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newSubtopicInput.trim()) {
                        e.preventDefault();
                        setPlannedSubtopics((prev) => [...prev, newSubtopicInput.trim()]);
                        setNewSubtopicInput('');
                      }
                    }}
                    placeholder="إضافة محور إضافي..."
                    className="flex-1 px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isBatchGenerating || !newSubtopicInput.trim()}
                    onClick={() => {
                      if (!newSubtopicInput.trim()) return;
                      setPlannedSubtopics((prev) => [...prev, newSubtopicInput.trim()]);
                      setNewSubtopicInput('');
                    }}
                    className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[10px] font-bold text-[#00B050] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Chat Input + Consult Button */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={consultInput}
                disabled={isConsulting || isBatchGenerating}
                onChange={(e) => setConsultInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleConsultAi();
                  }
                }}
                placeholder={`اكتب ملاحظتك للذكاء (مثلاً: ركز على ${selectedCategoryMeta.label}...)`}
                className="flex-1 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
              <button
                type="button"
                disabled={isConsulting || isBatchGenerating}
                onClick={() => void handleConsultAi()}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[#00B050]/50 hover:border-[#00B050] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {isConsulting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>استشارة الذكاء</span>
              </button>
            </div>

            {/* Batch Start / Stop Button */}
            {!isBatchGenerating ? (
              <button
                type="button"
                disabled={isConsulting}
                onClick={() => void handleStartBatchGeneration()}
                className="flex items-center justify-center gap-1.5 w-full py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {plannedSubtopics.length > 0
                    ? `اعتماد وتوليد ${batchTargetCount} سؤال في «${selectedCategoryMeta.label}» الآن`
                    : `اقتراح وتوليد ${batchTargetCount} سؤال بالذاكرة الآن`}
                </span>
              </button>
            ) : (
              <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#00B050] dark:text-[#6ee7b7] truncate">
                    {batchProgress?.currentLabel || 'جارٍ التوليد...'}
                  </span>
                  <span className="font-mono-nums font-extrabold text-[var(--ptxt)] shrink-0">
                    {batchProgress?.saved ?? 0} / {batchProgress?.target ?? batchTargetCount}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--panel)] overflow-hidden">
                  <div
                    className="h-full bg-[#00B050] transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((batchProgress?.saved ?? 0) /
                            Math.max(1, batchProgress?.target ?? batchTargetCount)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    batchAbortRef.current = true;
                  }}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>إيقاف مؤقت (مع حفظ ما تم توليده)</span>
                </button>
              </div>
            )}

            {bankNotice && (
              <div className="px-3 py-2 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 text-[11px] text-[#00B050] dark:text-[#6ee7b7] leading-relaxed">
                {bankNotice}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hook Templates Card (Opening Intro Slide + Custom SFX) — hidden for pure spiritual reminders */}
      {workspaceType !== 'reminder' && (
        <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-4 h-4 text-[var(--gold)] shrink-0" />
              <div className="flex flex-col">
                <span className="text-xs font-extrabold text-[var(--ptxt)]">
                  قوالب الهوك للمقدمة (Hook Templates)
                </span>
                <span className="text-[10px] text-[var(--pmuted)]">
                  شريحة مقدمة خاطفة في أول الفيديو مع مؤثر صوتي مخصص
                </span>
              </div>
            </div>

            <label className="flex items-center gap-1.5 cursor-pointer shrink-0">
              <span className="text-[10px] font-bold text-[var(--pmuted)]">
                {hookEnabled ? 'مفعّل' : 'معطّل'}
              </span>
              <input
                type="checkbox"
                checked={hookEnabled}
                disabled={isGenerating || isApplyingHook}
                onChange={(e) => setHookEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#00B050] rounded cursor-pointer"
              />
            </label>
          </div>

          {hookEnabled && (
            <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--pline)]">
              <div className="grid grid-cols-2 gap-1.5">
                {HOOK_TEMPLATES.map((tpl) => {
                  const isSelected = selectedHookId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={isGenerating || isApplyingHook}
                      onClick={() => handleSelectHookPreset(tpl)}
                      className={`flex flex-col items-start gap-0.5 p-2 rounded-lg border text-right transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#00B050]/16 border-[#00B050] text-[var(--ptxt)]'
                          : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span className="text-[11px] font-extrabold truncate">
                          {tpl.emoji} {tpl.title}
                        </span>
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#00B050] shrink-0" />}
                      </div>
                      <span className="text-[9px] text-[var(--pmuted)] truncate w-full">
                        {tpl.sfxLabel} · {tpl.duration.toFixed(1)}ث
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-[var(--pmuted)]">
                  <span>نص جملة الهوك في بداية الفيديو</span>
                  <button
                    type="button"
                    disabled={isGenerating || isApplyingHook}
                    onClick={() => setHookEnabled(false)}
                    className="text-rose-400 hover:underline cursor-pointer"
                  >
                    بدون مقدمة
                  </button>
                </div>
                <input
                  type="text"
                  value={hookText}
                  disabled={isGenerating || isApplyingHook}
                  onChange={(e) => {
                    setHookText(e.target.value);
                    setSelectedHookId('custom');
                  }}
                  placeholder="مثال: هل أنت ذكي بما يكفي؟ اختبر نفسك الآن!"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-[var(--pmuted)]">المؤثر الصوتي للهوك</span>
                  <div className="flex items-center gap-1">
                    <select
                      value={hookSfx}
                      disabled={isGenerating || isApplyingHook}
                      onChange={(e) => setHookSfx(e.target.value as BuiltInSfxId)}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                    >
                      {BUILTIN_SFX_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={hookSfx === 'none'}
                      onClick={() => soundEngine.previewBuiltInSfx(hookSfx, 0.78)}
                      title="معاينة المؤثر الصوتي"
                      className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-40 text-[10px] font-bold text-[#00B050] cursor-pointer shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>سماع</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-[var(--pmuted)]">مدة شريحة المقدمة</span>
                  <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                    {[1.4, 1.8, 2.2, 2.8].map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={isGenerating || isApplyingHook}
                        onClick={() => setHookDuration(d)}
                        className={`py-1 rounded-md text-[10px] font-mono-nums font-bold cursor-pointer ${
                          Math.abs(hookDuration - d) < 0.08
                            ? 'bg-[#00B050] text-white'
                            : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                        }`}
                      >
                        {d}ث
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer">
                <span className="text-[11px] font-semibold text-[var(--ptxt)]">
                  تفعيل ومضة التشويق الخاطفة بأول نصف ثانية ⚡
                </span>
                <input
                  type="checkbox"
                  checked={hookFlashTeaser}
                  disabled={isGenerating || isApplyingHook}
                  onChange={(e) => setHookFlashTeaser(e.target.checked)}
                  className="w-4 h-4 accent-[#00B050] rounded cursor-pointer"
                />
              </label>

              {hasExistingSlides && onApplyHookOnly && (
                <button
                  type="button"
                  disabled={isGenerating || isApplyingHook || !hookText.trim()}
                  onClick={() => void handleApplyHookToCurrent()}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 hover:border-[#00B050] disabled:opacity-50 text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
                >
                  {isApplyingHook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5" />
                  )}
                  <span>تطبيق الهوك على الفيديو الحالي الآن</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* AI Voiceover Settings (Shared for direct generation AND 1-click bank->video) */}
      {subTab !== 'director' && (
      <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#00B050]" />
            <span className="text-xs font-bold text-[var(--ptxt)]">
              توليد تعليق صوتي بالذكاء الاصطناعي عند الإضافة للفيديو
            </span>
          </div>
          <input
            type="checkbox"
            checked={withVoice}
            disabled={isGenerating}
            onChange={(e) => setWithVoice(e.target.checked)}
            className="w-4 h-4 accent-[#00B050] rounded cursor-pointer"
          />
        </label>

        {withVoice && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--pline)]">
            <TtsQuotaBanner />
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--pmuted)]">
                {contentType === 'dialogue'
                  ? 'صوت المتحدث الأول (المقدم)'
                  : 'نبرة المذيع الصوتي'}
              </span>
              <select
                value={voiceName}
                disabled={isGenerating}
                onChange={(e) => onVoiceChange(e.target.value as AiVoiceName)}
                className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              >
                {AI_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            {contentType === 'dialogue' && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#00B050] dark:text-[#6ee7b7] font-bold">
                  صوت المتحدث الثاني (المحلل / الضيف)
                </span>
                <select
                  value={secondaryVoiceName}
                  disabled={isGenerating}
                  onChange={(e) => setSecondaryVoiceName(e.target.value as AiVoiceName)}
                  className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                >
                  {AI_VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--pmuted)]">
                نطاق التعليق الصوتي (الباقة المجانية 10 مقاطع يومياً / المدفوعة مفتوحة)
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setVoiceMode('questionOnly')}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    voiceMode === 'questionOnly'
                      ? 'bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  السؤال فقط (1)
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setVoiceMode('questionAndAnswer')}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    voiceMode === 'questionAndAnswer'
                      ? 'bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  السؤال والحل (2)
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setVoiceMode('full')}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    voiceMode === 'full'
                      ? 'bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {fullVoiceCountLabel}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Stored Bank List (Visible in Bank Tab) */}
      {subTab === 'bank' && (
        <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[var(--ptxt)]">
              بنك الأسئلة المحفوظة ({bankItems.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handlePickRandomUnused()}
                disabled={Boolean(bankActionId)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold cursor-pointer"
              >
                <Shuffle className="w-3 h-3" />
                <span>سحب سؤال عشوائي للفيديو</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportBankJson()}
                title="نسخ احتياطي للأسئلة بصيغة JSON"
                className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bankSearch}
                onChange={(e) => {
                  setBankSearch(e.target.value);
                  setBankDisplayLimit(30);
                }}
                placeholder="ابحث داخل بنك الأسئلة..."
                className="w-full pr-8 pl-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={bankFilterCat}
                onChange={(e) => {
                  setBankFilterCat(e.target.value as QuizCategory | 'all');
                  setBankDisplayLimit(30);
                }}
                className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
              >
                <option value="all">كل المجالات</option>
                {QUIZ_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>

              <select
                value={bankFilterStatus}
                onChange={(e) => {
                  setBankFilterStatus(e.target.value as 'all' | 'unused' | 'used');
                  setBankDisplayLimit(30);
                }}
                className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
              >
                <option value="all">كل الحالات</option>
                <option value="unused">غير مستخدم فقط</option>
                <option value="used">تم تنفيذه ✅ فقط</option>
              </select>
            </div>
          </div>

          {bankItems.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--pmuted)] leading-relaxed">
              لا توجد أسئلة محفوظة في هذا الفلتر بعد. اضغط «استشارة الذكاء» أو «اقتراح وتوليد 100 سؤال الآن» لبناء ذاكرتك الضخمة!
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[380px] overflow-y-auto pr-0.5">
              {visibleBankItems.map((item) => {
                const catMeta =
                  QUIZ_CATEGORIES.find((c) => c.id === item.category) ?? QUIZ_CATEGORIES[0];
                const isWorking = bankActionId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-xl border transition-colors flex flex-col gap-1.5 ${
                      item.usedInVideo
                        ? 'bg-[#00B050]/12 border-[#00B050]/55'
                        : 'bg-[var(--panel)] border-[var(--pline)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] font-bold">
                          {catMeta.emoji} {catMeta.label}
                        </span>
                        {item.topicTag && (
                          <span className="text-[var(--pmuted)] truncate max-w-[140px]">
                            {item.topicTag}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const nextUsed = !item.usedInVideo;
                          void markBankQuestionsUsed([item.id], nextUsed).then(() => {
                            if (cloudUser) {
                              void updateCloudBankQuestionUsed(item.id, nextUsed, item).catch(() => {});
                            }
                            return refreshBank();
                          });
                        }}
                        title={item.usedInVideo ? 'تم تنفيذه كفيديو (اضغط للإلغاء)' : 'تحديد كمنفّذ'}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 cursor-pointer ${
                          item.usedInVideo
                            ? 'bg-[#00B050] text-white'
                            : 'bg-[var(--surface)] text-[var(--pmuted)] border border-[var(--pline)]'
                        }`}
                      >
                        {item.usedInVideo ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>تم تنفيذه</span>
                          </>
                        ) : (
                          <>
                            <Circle className="w-3 h-3" />
                            <span>جديد</span>
                          </>
                        )}
                      </button>
                    </div>

                    <p className="text-xs font-bold text-[var(--ptxt)] leading-relaxed">
                      {item.question}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-[#00B050] dark:text-[#6ee7b7] truncate">
                        الحل:{' '}
                        {item.slideType === 'clues'
                          ? item.options[3]
                          : item.slideType === 'oddOneOut'
                            ? item.options[1]
                            : item.slideType === 'emojiPuzzle'
                              ? item.options[2]
                              : item.slideType === 'higherLower'
                                ? `${item.correctIndex === 1 ? '⬇️ أقل' : '⬆️ أعلى'} (${item.options[3] || ''})`
                                : item.slideType === 'tierList'
                                  ? item.options[0] || ''
                                  : item.options[item.correctIndex] || ''}
                      </span>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(bankActionId)}
                          onClick={() => void handleUseBankQuestion(item, 'append')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[10px] font-bold cursor-pointer"
                        >
                          {isWorking ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3 fill-current" />
                          )}
                          <span>تحويل لفيديو</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(bankActionId)}
                          onClick={() => void handleUseBankQuestion(item, 'replace')}
                          title="استبدال أسئلة الفيديو الحالية بهذا السؤال"
                          className="px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                        >
                          بدء جديد
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void deleteBankQuestion(item.id).then(() => {
                              if (cloudUser) {
                                void deleteCloudBankQuestion(item.id).catch(() => {});
                              }
                              return refreshBank();
                            });
                          }}
                          title="حذف من الذاكرة"
                          className="p-1 rounded-lg text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {bankItems.length > bankDisplayLimit && (
                <button
                  type="button"
                  onClick={() => setBankDisplayLimit((n) => n + 40)}
                  className="py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold text-[#00B050] cursor-pointer"
                >
                  عرض المزيد ({bankItems.length - bankDisplayLimit} متبقي)
                </button>
              )}

              {bankItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void clearBankQuestions(bankFilterCat).then(refreshBank);
                  }}
                  className="mt-1 py-1.5 rounded-lg border border-rose-500/30 text-[10px] text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  {bankFilterCat === 'all'
                    ? 'مسح كل الذاكرة'
                    : `مسح أسئلة تصنيف (${QUIZ_CATEGORIES.find((c) => c.id === bankFilterCat)?.label})`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {subTab !== 'director' && statusText && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/35 text-xs text-[#00B050] dark:text-[#6ee7b7]">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{statusText}</span>
        </div>
      )}

      {subTab !== 'director' && errorMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errorMsg}
        </div>
      )}

      {subTab === 'direct' && pendingAiReview && (
        <DuplicateWarningBanner
          matches={pendingAiReview.matches}
          decisions={dupDecisions}
          onDecisionChange={(idx, d) =>
            setDupDecisions((prev) => ({ ...prev, [idx]: d }))
          }
          onAcceptAll={() => {
            const all: Record<number, DuplicateDecision> = {};
            pendingAiReview.matches.forEach((m) => {
              all[m.candidateIndex] = 'keep';
            });
            setDupDecisions(all);
          }}
          onSkipAll={() => {
            const all: Record<number, DuplicateDecision> = {};
            pendingAiReview.matches.forEach((m) => {
              all[m.candidateIndex] = 'skip';
            });
            setDupDecisions(all);
          }}
          onConfirmApply={() => {
            const approved = pendingAiReview.slides.filter(
              (_, idx) => dupDecisions[idx] !== 'skip'
            );
            void finalizeAiInsert(
              approved,
              pendingAiReview.insertMode,
              pendingAiReview.topicLabel
            );
          }}
          onDismiss={() => setPendingAiReview(null)}
          confirmLabel="اعتماد الأسئلة ومتابعة التجهيز"
        />
      )}

      {/* Action Buttons for Direct Tab */}
      {subTab === 'direct' && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerate('replace')}
            className="flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>توليد واستبدال الأسئلة</span>
          </button>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerate('append')}
            className="flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl bg-[var(--surface)] hover:border-[var(--gold)] disabled:opacity-50 text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
          >
            <span>توليد وإضافة للقائمة</span>
          </button>
        </div>
      )}
    </div>
  );
};
