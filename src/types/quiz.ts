export type AnimationStyle = 'scale' | 'pop' | 'slideUp' | 'slideRight' | 'slideLeft' | 'fade';

export type OptionAppearEffect =
  | 'none'
  | 'shake'
  | 'zoomPunch'
  | 'bouncePulse'
  | 'glowFlash'
  | 'shakeAndZoom';

export type VideoAspectRatio = '9:16' | '16:9' | '1:1';

export type RevealStyle =
  | 'highlightGlow'
  | 'scaleCheck'
  | 'dimOthers'
  | 'redWrongGreenCorrect';

export type OptionLayoutMode = 'channel2x2' | 'grid2x2' | 'vertical';

export type OptionLabelStyle = 'arabic' | 'numbers' | 'english' | 'none';

export type TimerStyle =
  | 'channelBox'
  | 'circle'
  | 'neonRing'
  | 'hexBadge'
  | 'pillCountdown'
  | 'bar'
  | 'digits'
  | 'none';

export type TimerUrgentColorMode = 'instant' | 'gradual' | 'flash';

export type TimerPlacement = 'aboveOptions' | 'centerOfOptions' | 'belowOptions' | 'aroundQuestion' | 'free';

export type TimerVisibilityMode =
  | 'afterOptionsBeforeAnswer'
  | 'fromQuestion'
  | 'untilReveal';

export type BoxShapeStyle =
  | 'flat'
  | 'bevel3d'
  | 'inset'
  | 'glass'
  | 'neon'
  | 'millionaireHex'
  | 'pill3d'
  | 'chamfer'
  | 'broadcastBar'
  | 'ticket'
  | 'layeredCard'
  | 'minimalOutline';

export type BoxBorderStyle =
  | 'solid'
  | 'double'
  | 'gradientGold'
  | 'gradientNeon'
  | 'metallicSilver'
  | 'gradientSunset'
  | 'dashedGold'
  | 'cornerBrackets';

export type BackgroundMotion =
  | 'none'
  | 'slowZoom'
  | 'particles'
  | 'zoomAndParticles'
  | 'bouncingBallLoop'
  | 'neonTunnel'
  | 'auroraWaves'
  | 'ringEscape'
  | 'synthwaveGrid'
  | 'matrixQuiz'
  | 'dynamicTension';

export type BackgroundFilterId =
  | 'none'
  | 'grayscale'
  | 'warm'
  | 'sepia'
  | 'cool'
  | 'highContrast'
  | 'vintage';

export type ExplanationCardStyle = 'card' | 'pill' | 'minimal';

export type PrizeLadderStyle = 'topStrip' | 'sideColumn';

export type QuizProgressStyle = 'bar' | 'dots' | 'segments';
export type WaveformStyle = 'bars' | 'mirrorWave' | 'pulseLine';
export type WaveformPosition = 'bottom' | 'underQuestion';
export type IntroHookStyle = 'card' | 'channelBumper' | 'instantViral';
export type EndCtaStyle = 'youtubeBar' | 'likeAndSubscribe' | 'commentChallenge' | 'seamlessLoop';
export type SafeZonePlatform = 'youtube' | 'tiktok' | 'reels';
export type CameraMotionIntensity = 'off' | 'subtle' | 'energetic';
export type WideLayoutMode = 'centered' | 'tvSidebar';

export type SlideType =
  | 'multiple'
  | 'multiple3'
  | 'trueFalse'
  | 'clues'
  | 'versus'
  | 'oddOneOut'
  | 'emojiPuzzle'
  | 'elimination'
  | 'higherLower'
  | 'tierList'
  | 'fakeText'
  | 'stroopTest'
  | 'memoryFlash'
  | 'wouldYouRather'
  | 'bracket'
  | 'wordCipher'
  | 'opticalIllusion'
  | 'barRace'
  | 'storyScene'
  | 'topList'
  | 'quoteCard'
  | 'dialogue'
  | 'reminderKaraoke'
  | 'stickmanScene'
  | 'blitzRush'
  | 'silhouetteGuess'
  | 'connectionLink'
  | 'teamBattle';

export function isNarrativeSlideType(type?: SlideType): boolean {
  return (
    type === 'tierList' ||
    type === 'fakeText' ||
    type === 'storyScene' ||
    type === 'topList' ||
    type === 'quoteCard' ||
    type === 'dialogue' ||
    type === 'reminderKaraoke' ||
    type === 'stickmanScene'
  );
}

export type ReminderMoodId =
  | 'dawnMist'
  | 'starryNight'
  | 'goldenDesert'
  | 'rainCalm'
  | 'emeraldMosque';

export type SceneCharacterAction =
  | 'explain'
  | 'think'
  | 'shock'
  | 'celebrate'
  | 'question'
  | 'pray';

export type SceneActorStyle = 'stickman' | 'animeHero';

export type SlideDifficulty = 'none' | 'easy' | 'medium' | 'hard';

export type QuestionImagePlacement =
  | 'aboveBox'
  | 'insideBox'
  | 'belowBox'
  | 'slideBackground';
export type QuestionImageInsideLayout =
  | 'belowText'
  | 'aboveText'
  | 'sideRight'
  | 'sideLeft'
  | 'backdrop';
export type OptionImagePlacement =
  | 'insideRight'
  | 'insideLeft'
  | 'insideTop'
  | 'coverFill'
  | 'aboveBox'
  | 'belowBox';
export type ImageFitMode = 'cover' | 'contain';

export interface SlideOptionImage {
  dataUrl: string;
  name?: string;
  scale?: number; // 50..160 (%) optional individual multiplier
}

export type QuizCategory =
  | 'general'
  | 'discussion'
  | 'sports'
  | 'geography'
  | 'science'
  | 'history'
  | 'islamic'
  | 'technology'
  | 'literature'
  | 'math';

export interface QuizCategoryMeta {
  id: QuizCategory;
  label: string;
  emoji: string;
  promptHint: string;
}

export const QUIZ_CATEGORIES: QuizCategoryMeta[] = [
  {
    id: 'general',
    label: 'ثقافة عامة',
    emoji: '💡',
    promptHint: 'معلومات عامة وثقافة متنوعة ومفاجآت معرفية',
  },
  {
    id: 'discussion',
    label: 'نقاش وتفاعل',
    emoji: '💬',
    promptHint: 'أسئلة نقاشية وتفاعلية للتعليقات ولو خُيّرت ومواقف حياتية',
  },
  {
    id: 'sports',
    label: 'رياضة',
    emoji: '⚽',
    promptHint: 'كرة القدم، البطولات العالمية، الأرقام القياسية، والرياضات المختلفة',
  },
  {
    id: 'geography',
    label: 'جغرافيا',
    emoji: '🌍',
    promptHint: 'الدول، العواصم، الأنهار، الجبال، المعالم، والخرائط',
  },
  {
    id: 'science',
    label: 'علوم وفضاء',
    emoji: '🔬',
    promptHint: 'الفيزياء، الكيمياء، الأحياء، الفضاء والكواكب، وجسم الإنسان',
  },
  {
    id: 'history',
    label: 'تاريخ',
    emoji: '🏛️',
    promptHint: 'الحضارات القديمة، الشخصيات التاريخية، الأحداث الكبرى، والاكتشافات',
  },
  {
    id: 'islamic',
    label: 'إسلاميات',
    emoji: '🕌',
    promptHint: 'السيرة النبوية، الأنبياء، القرآن الكريم، والتاريخ الإسلامي',
  },
  {
    id: 'technology',
    label: 'تقنية وذكاء',
    emoji: '💻',
    promptHint: 'البرمجة، الذكاء الاصطناعي، الاختراعات الحديثة، والشركات التقنية',
  },
  {
    id: 'literature',
    label: 'لغة وأدب',
    emoji: '📚',
    promptHint: 'اللغة العربية، الأمثال، الشعر، المعاني النادرة، والأدب العالمي',
  },
  {
    id: 'math',
    label: 'رياضيات',
    emoji: '🧮',
    promptHint: 'العمليات الحسابية، الجبر، الكسور، الجذور، والهندسة',
  },
];

export type OptionsAppearMode = 'stagger' | 'allAtOnce' | 'rowByRow';

export type OptionTextAlign = 'auto' | 'center' | 'right' | 'left';
export type QuestionTextAlign = 'center' | 'right' | 'left';
export type ThemeApplyMode = 'bgOnly' | 'full';
export type TimerUnitSuffix = '' | 's' | 'ث';

export type ImageChallengeMode =
  | 'normal'
  | 'blurToClear'
  | 'gradualClear'
  | 'zoomOutReveal'
  | 'tileGridReveal'
  | 'pixelMosaicReveal';

export type PresenterStyle =
  | 'stylized3d'
  | 'clawatar3d'
  | 'stickman'
  | 'animeHero'
  | 'photoMale'
  | 'photoFemale'
  | 'customPhoto';
export type ClawatarCameraPreset = 'face' | 'portrait' | 'upperBody' | 'full' | 'meeting';
export type ClawatarExpression = 'auto' | 'neutral' | 'happy' | 'relaxed' | 'surprised' | 'sad' | 'angry';
export type ClawatarBgMode = 'transparent' | 'white' | 'studio' | 'sakura' | 'cyber';
export type AvatarMotionMode = 'manualThenAuto' | 'autoSmart' | 'manualLocked';
export type AvatarManualStateId =
  | 'idle'
  | 'talking'
  | 'thinking'
  | 'explaining'
  | 'greeting'
  | 'happy'
  | 'surprised'
  | 'confused';

export interface AvatarAutoBehaviors {
  lipSyncWithVoice?: boolean;
  headAndHandsWhileTalking?: boolean;
  autoAwareThinking?: boolean;
  autoAwareCorrectReveal?: boolean;
  autoAwareSuspense?: boolean;
  autoAwareIntroOutro?: boolean;
  naturalBlinkAndBreathing?: boolean;
  autoMicroExpressions?: boolean;
}

export const DEFAULT_AVATAR_AUTO_BEHAVIORS: Required<AvatarAutoBehaviors> = {
  lipSyncWithVoice: true,
  headAndHandsWhileTalking: true,
  autoAwareThinking: true,
  autoAwareCorrectReveal: true,
  autoAwareSuspense: true,
  autoAwareIntroOutro: true,
  naturalBlinkAndBreathing: true,
  autoMicroExpressions: true,
};

export interface ClawatarPhaseActions {
  intro?: string;
  readingQuestion?: string;
  readingOptions?: string;
  thinking?: string;
  suspense?: string;
  reveal?: string;
  outro?: string;
}
export type PresenterGender = 'male' | 'female';
export type PresenterSkinTone = 'fair' | 'warmWheat' | 'olive' | 'tan' | 'deep';
export type PresenterBeardStyle = 'none' | 'stubble' | 'trimmed';
export type PresenterLipSyncMode = 'audioOnly' | 'audioAndReading';

export type PresenterPlacement =
  | 'cornerBottomRight'
  | 'bottomCenter'
  | 'cornerBottomLeft'
  | 'topRight'
  | 'topLeft'
  | 'sideStage'
  | 'floating';
export type PresenterFrameShape = 'cutout' | 'circleCam' | 'broadcastCard';

export type PresenterPoseId =
  | 'waveSpeak'
  | 'explain'
  | 'pointUp'
  | 'pointSide'
  | 'thinkForehead'
  | 'thinkChin'
  | 'tapWatch'
  | 'leanSuspense'
  | 'celebrate'
  | 'pointSubscribe';

export type PresenterGestureCommand = 'auto' | PresenterPoseId;

export const PRESENTER_GESTURE_OPTIONS: {
  id: PresenterPoseId;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'waveSpeak', label: 'ترحيب وتلويح باليد 👋', shortLabel: 'تلويح 👋' },
  { id: 'explain', label: 'تحريك اليدين أثناء الشرح 🤲', shortLabel: 'حركة شرح 🤲' },
  { id: 'pointUp', label: 'إشارة للأعلى نحو السؤال ☝️', shortLabel: 'أشر للسؤال ☝️' },
  { id: 'pointSide', label: 'إشارة نحو الخيارات 👉', shortLabel: 'أشر للخيارات 👉' },
  { id: 'thinkForehead', label: 'يد على الجبين يفكر بعمق 🤔', shortLabel: 'يد على الجبين 🤔' },
  { id: 'thinkChin', label: 'يد على الذقن يفكر 🧐', shortLabel: 'يد على الذقن 🧐' },
  { id: 'tapWatch', label: 'تنبيه للوقت (الساعة ⌚)', shortLabel: 'تنبيه الوقت ⌚' },
  { id: 'leanSuspense', label: 'تشويق وتركيز 😮', shortLabel: 'تشويق 😮' },
  { id: 'celebrate', label: 'احتفال وتشجيع 🙌', shortLabel: 'احتفال 🙌' },
  { id: 'pointSubscribe', label: 'إشارة لزر الاشتراك 🔔', shortLabel: 'زر الاشتراك 🔔' },
];

export interface PresenterPhaseCommands {
  intro?: PresenterGestureCommand;
  readingQuestion?: PresenterGestureCommand;
  readingOptions?: PresenterGestureCommand;
  thinking?: PresenterGestureCommand;
  suspense?: PresenterGestureCommand;
  reveal?: PresenterGestureCommand;
  outro?: PresenterGestureCommand;
}

export interface PresenterActionCue {
  id: string;
  trigger: 'atSecond' | 'readingQuestion' | 'readingOptions' | 'thinking' | 'suspense' | 'reveal';
  atSecond?: number; // seconds from start of slide (when trigger === 'atSecond')
  duration?: number; // cue duration in seconds (default 2.0)
  gesture: PresenterPoseId;
  bubbleText?: string;
}

export type SlideTransitionStyle =
  | 'none'
  | 'fade'
  | 'slideLeft'
  | 'slideRight'
  | 'zoomFade'
  | 'wipeGold'
  | 'whipPanBlur'
  | 'glitchFlash'
  | 'shutterSplit'
  | 'zoomPunch'
  | 'cinemaFlash';

export type SplitScreenPreset =
  | 'parkourRunner'
  | 'satisfactionWaves'
  | 'cosmicWarp'
  | 'customVideo';

export type PresetId =
  | 'channelSand'
  | 'channelNavy'
  | 'channelEmerald'
  | 'channelMath'
  | 'millionaire'
  | 'tvShowGold'
  | 'neonCyber'
  | 'parchmentGold'
  | 'playfulKids'
  | 'royalPurple'
  | 'arcticCyan'
  | 'sunsetCinema'
  | 'ramadanLantern'
  | 'crimsonArena'
  | 'mintEditorial'
  | 'islamicAndalusian'
  | 'cosmicSpace'
  | 'stadiumArena'
  | 'ancientHistory'
  | 'quizProSignature'
  | 'desertMirage'
  | 'matrixTerminal'
  | 'tokyoDrift'
  | 'luxuryMarble'
  | 'oceanAbyss'
  | 'galacticRose'
  | 'espressoLounge'
  | 'comicPop'
  | 'stealthCarbon'
  | 'auroraBorealis'
  | 'goldenQuizShow'
  | 'pastelDream'
  | 'samuraiInk'
  | 'darkCinematic'
  | 'luxuryGold'
  | 'scienceLab'
  | 'natureEmerald'
  | 'minimalClean'
  | 'modernStudio'
  | 'gamingArena'
  | 'techBlue'
  | 'bookArchive'
  | 'mysteryVault'
  | 'vintageClassic'
  | 'emerald'
  | 'navy'
  | 'obsidian'
  | 'podcastStudio'
  | 'documentaryNoir'
  | 'lateNightBroadcast'
  | 'atlasGeography'
  | 'futureObservatory'
  | 'marathonGrandArena'
  | 'obsidianRoyal'
  | 'rubyVelvet'
  | 'cyberGoldHud'
  | 'desertCrescent'
  | 'papyrusScroll'
  | 'midnightCobalt'
  | 'emeraldMosque'
  | 'volcanicMagma'
  | 'neonSynthWave'
  | 'forestSage'
  | 'ivoryEditorial'
  | 'championsNight'
  | 'lavenderStudio'
  | 'candyPop3D'
  | 'quantumPhysics'
  | 'noirCinema16x9';

export type AudioSlotId =
  | 'questionEnter'
  | 'optionEnter'
  | 'countdownTick'
  | 'suspense'
  | 'correctReveal'
  | 'slideTransition'
  | 'narrativeBeat'
  | 'explanationReveal'
  | 'endCardEnter'
  | 'bgMusic';

export type BuiltInSfxId =
  | 'none'
  | 'softPop'
  | 'whoosh'
  | 'click'
  | 'tick'
  | 'channelTick'
  | 'suspenseRiser'
  | 'chime'
  | 'successFanfare'
  | 'calmPulse'
  | 'impactBoom'
  | 'countdownAlarm'
  | 'mysterySparkle'
  | 'arcadeLevelUp'
  | 'glitchSnap'
  | 'cameraShutter'
  | 'coinDrop'
  | 'swooshUp'
  | 'bellDing'
  | 'wrongBuzzer'
  | 'drumRoll'
  | 'typewriter'
  | 'victoryChord'
  | 'magicChime'
  | 'laserZap'
  | 'heartbeat'
  | 'fanfareBrass'
  | 'clockChime'
  | 'swipeCard'
  | 'popDouble'
  | 'cyberBeep'
  | 'dramaticHit'
  | 'crowdCheer'
  | 'gongStrike'
  | 'magicWand'
  | 'woodBlock'
  | 'glitchDrop'
  | 'risingTension';

export type BuiltInBgMusicId =
  | 'none'
  | 'bgQuizPulse'
  | 'bgUpbeatArcade'
  | 'bgMysteryTension'
  | 'bgLoFiChill'
  | 'bgCinematicAmbient'
  | 'bgIslamicCalm'
  | 'bgEpicTrailer'
  | 'bgSportsStadium'
  | 'bgDarkDetective'
  | 'bgWarmAcoustic'
  | 'bgCyberSynth'
  | 'bgQuizGoldShow'
  | 'bgFastTikTok'
  | 'bgDocumentaryKeys';

export type AmbientSoundId =
  | 'none'
  | 'spiritualPad'
  | 'oldSouk'
  | 'desertWind'
  | 'caravanJourney'
  | 'documentaryDepth'
  | 'gentleRain'
  | 'nightCrickets'
  | 'forestBirds'
  | 'oceanWaves'
  | 'cracklingFire'
  | 'quizCrowd'
  | 'stadiumAmbience';

export type AmbientSoundCategory = 'all' | 'heritage' | 'nature' | 'crowd';

export interface AmbientSoundConfig {
  id: AmbientSoundId;
  sourceType?: 'builtin' | 'custom';
  customFileName?: string;
  customDataUrl?: string;
  duration?: number;
  volume: number; // 0 to 1
  autoDuck?: boolean;
}

export interface AmbientSoundPresetMeta {
  id: AmbientSoundId;
  label: string;
  subtitle: string;
  category: Exclude<AmbientSoundCategory, 'all'>;
  emoji: string;
  defaultVolume: number;
}

export const AMBIENT_SOUND_PRESETS: AmbientSoundPresetMeta[] = [
  {
    id: 'spiritualPad',
    label: 'خشوع وأجواء روحانية',
    subtitle: 'خلفية هادئة ومهيبة تناسب السيرة والقرآن والقصص الدينية',
    category: 'heritage',
    emoji: '🕌',
    defaultVolume: 0.3,
  },
  {
    id: 'oldSouk',
    label: 'أجواء سوق عربي قديم',
    subtitle: 'همس تجار وحركة أسواق تراثية بعيدة للقصص التاريخية',
    category: 'heritage',
    emoji: '🏺',
    defaultVolume: 0.34,
  },
  {
    id: 'desertWind',
    label: 'رياح الصحراء والرمال',
    subtitle: 'نسيم صحراوي دافئ للغزوات وقصص الأنبياء والصحابة',
    category: 'heritage',
    emoji: '🏜️',
    defaultVolume: 0.34,
  },
  {
    id: 'caravanJourney',
    label: 'مسير قافلة تاريخية',
    subtitle: 'رياح هادئة مع إيقاع مسير خفيف على الرمال',
    category: 'heritage',
    emoji: '🐪',
    defaultVolume: 0.34,
  },
  {
    id: 'documentaryDepth',
    label: 'عمق وثائقي قصصي',
    subtitle: 'نبض سينمائي هادئ يعزز التركيز والتأمل في السرد',
    category: 'heritage',
    emoji: '🎬',
    defaultVolume: 0.28,
  },
  {
    id: 'gentleRain',
    label: 'مطر هادئ وقطرات دافئة',
    subtitle: 'أصوات مطر ناعمة مريحة للتأمل والمعلومات الدينية',
    category: 'nature',
    emoji: '🌧️',
    defaultVolume: 0.32,
  },
  {
    id: 'nightCrickets',
    label: 'سكون الليل والبادية',
    subtitle: 'هدوء ليلي عميق مع أصوات الطبيعة الليلية',
    category: 'nature',
    emoji: '🌙',
    defaultVolume: 0.32,
  },
  {
    id: 'forestBirds',
    label: 'طبيعة وعصافير الصباح',
    subtitle: 'حفيف أشجار لطيف وزقزقة عصافير بعيدة',
    category: 'nature',
    emoji: '🌿',
    defaultVolume: 0.32,
  },
  {
    id: 'oceanWaves',
    label: 'أمواج البحر الهادئة',
    subtitle: 'تلاطم أمواج منتظم يضيف عمقاً وبصراً صوتياً',
    category: 'nature',
    emoji: '🌊',
    defaultVolume: 0.32,
  },
  {
    id: 'cracklingFire',
    label: 'دفء نار الحطب',
    subtitle: 'فرقعة نار هادئة مثالية لحكايات السمر والتاريخ',
    category: 'nature',
    emoji: '🔥',
    defaultVolume: 0.34,
  },
  {
    id: 'quizCrowd',
    label: 'جمهور استوديو المسابقات',
    subtitle: 'همس وترقّب جمهور التحدي داخل الاستوديو',
    category: 'crowd',
    emoji: '🎙️',
    defaultVolume: 0.35,
  },
  {
    id: 'stadiumAmbience',
    label: 'حماس الجماهير والملعب',
    subtitle: 'أجواء جماهيرية واسعة للمسابقات الرياضية والتحديات الكبرى',
    category: 'crowd',
    emoji: '🏟️',
    defaultVolume: 0.32,
  },
];

export interface SlideAudioClip {
  fileName: string;
  dataUrl: string;
  duration: number; // exact duration in seconds
}

export interface SlideVoiceover {
  question?: SlideAudioClip;
  options?: [
    SlideAudioClip | undefined,
    SlideAudioClip | undefined,
    SlideAudioClip | undefined,
    SlideAudioClip | undefined
  ];
  answer?: SlideAudioClip;
  explanation?: SlideAudioClip;
  engagement?: SlideAudioClip;
}

export type BrandLogoAnimation = 'none' | 'pulse' | 'float' | 'glow' | 'spin';

export type BrandCornerPosition =
  | 'topRight'
  | 'topLeft'
  | 'bottomRight'
  | 'bottomLeft'
  | 'custom';

export interface QuestionSlide {
  id: string;
  slideType?: SlideType;
  disabled?: boolean; // opt-in: skip slide in timeline/preview/video export without deleting it
  category?: QuizCategory;
  difficulty?: SlideDifficulty;
  badgeText: string;
  question: string;
  imageDataUrl?: string;
  imageName?: string;
  revealImageDataUrl?: string; // optional visual reveal/proof illustration displayed when answer unlocks
  revealImageName?: string;
  imageChallengeMode?: ImageChallengeMode;
  imageBlurStrength?: number; // 10..50
  imagePlacement?: QuestionImagePlacement;
  imageInsideLayout?: QuestionImageInsideLayout;
  imageScale?: number; // 40..180 (%)
  imageFit?: ImageFitMode;
  imageBorderRadius?: number; // 0..48
  imageOffsetX?: number; // -200..200
  imageOffsetY?: number; // -200..200
  slideBgDataUrl?: string;
  slideBgName?: string;
  slideBgVideoDataUrl?: string;
  slideBgVideoName?: string;
  slideBgDimOpacity?: number; // 0..0.85
  slideBgBlur?: number; // 0..24
  slideBgFit?: ImageFitMode;
  sceneSfxId?: BuiltInSfxId;
  sceneSfxVolume?: number; // 0..1
  options: [string, string, string, string];
  optionImages?: [
    SlideOptionImage | undefined,
    SlideOptionImage | undefined,
    SlideOptionImage | undefined,
    SlideOptionImage | undefined
  ];
  optionImagePlacement?: OptionImagePlacement;
  optionImageScale?: number; // 40..180 (%)
  optionImageFit?: ImageFitMode;
  optionImageRadius?: number; // 0..36
  optionImageOffsetX?: number; // -120..120
  optionImageOffsetY?: number; // -120..120
  correctIndex: 0 | 1 | 2 | 3;
  explanationText?: string;
  explanationSource?: string;
  spokenQuestion?: string;
  spokenOptions?: [string, string, string, string];
  spokenAnswer?: string;
  episodeCliffhanger?: string;
  commentBaitCliffhanger?: boolean; // skip answer reveal and invite viewers to comment
  fakeoutPlotTwist?: boolean; // brief decoy reveal before snapping to the real correct answer
  sceneDurationSec?: number; // preferred scene duration (seconds) for narrative/reminder/stickman modes
  speakerNames?: [string, string]; // optional speaker labels for dialogue mode
  reminderMood?: ReminderMoodId; // atmospheric mood for reminderKaraoke slides
  reminderWordTimings?: ReminderWordTiming[]; // audio-synced per-word start/end seconds
  sceneAction?: SceneCharacterAction; // per-slide character pose/emotion for stickmanScene
  sceneActorStyle?: SceneActorStyle; // stickman vs animeHero for stickmanScene slides
  sceneCameraMotion?: SceneCameraMotion; // camera motion preset for stickmanScene slides
  voiceover?: SlideVoiceover;
  presenterCues?: PresenterActionCue[];
  engagementCtaText?: string; // opt-in post-answer Like/Subscribe/Comment callout before next question
  engagementCtaDuration?: number; // preferred duration (sec) when no custom audio clip is attached
  spotDiffTarget?: { xPct: number; yPct: number; radiusPct?: number; label?: string }; // pinpoint reveal highlight for visual spot-diff images
  cipherVisualMode?: 'tiles' | 'opticalGrid'; // classic tiles vs camouflaged optical letter grid
  secondaryQuestion?: string; // optional translated/second-language caption line
  secondaryExplanation?: string; // optional translated/second-language answer explanation line
  thinkingDuration?: number; // optional per-slide countdown seconds override (1..60)
}

export interface ReminderWordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export type SceneCameraMotion = 'static' | 'zoomIn' | 'zoomOut' | 'panLeft' | 'shake';

export interface AudioSlotConfig {
  sourceType: 'builtin' | 'custom';
  builtinId: BuiltInSfxId;
  bgPresetId?: BuiltInBgMusicId;
  customFileName?: string;
  customDataUrl?: string;
  duration?: number;
  volume: number; // 0 to 1
}

export type AudioSettings = Record<AudioSlotId, AudioSlotConfig> & {
  ambient?: AmbientSoundConfig;
};

export type StudioLayerId =
  | 'introHook'
  | 'background'
  | 'badge'
  | 'question'
  | 'slideMedia'
  | 'options'
  | 'explanation'
  | 'timer'
  | 'presenter'
  | 'brand'
  | 'captions'
  | 'overlays';

export type StudioFontFamily =
  | 'Cairo'
  | 'Tajawal'
  | 'Amiri'
  | 'Almarai'
  | 'IBM Plex Sans Arabic'
  | 'Rubik'
  | 'Readex Pro'
  | 'Noto Kufi Arabic'
  | 'Changa'
  | 'El Messiri'
  | 'Lalezar'
  | 'Marhey'
  | 'Reem Kufi'
  | 'Aref Ruqaa'
  | 'Mada';

export interface StudioFontOption {
  id: StudioFontFamily;
  label: string;
  tag: string;
  serif?: boolean;
}

export const STUDIO_FONT_OPTIONS: StudioFontOption[] = [
  { id: 'Cairo', label: 'القاهرة (Cairo)', tag: 'عصري ومتوازن' },
  { id: 'Tajawal', label: 'تجوال (Tajawal)', tag: 'أنيق ومقروء' },
  { id: 'Amiri', label: 'أميري (Amiri)', tag: 'تراثي وكلاسيكي', serif: true },
  { id: 'Almarai', label: 'المراعي (Almarai)', tag: 'هندسي واضح' },
  { id: 'IBM Plex Sans Arabic', label: 'آي بي إم بلكس (IBM Plex)', tag: 'تقني ووثائقي' },
  { id: 'Rubik', label: 'روبيك (Rubik)', tag: 'عريض وحماسي' },
  { id: 'Readex Pro', label: 'ريديكس برو (Readex)', tag: 'تحريري مريح' },
  { id: 'Noto Kufi Arabic', label: 'نوتو كوفي (Noto Kufi)', tag: 'كوفي متقن' },
  { id: 'Changa', label: 'شانغا (Changa)', tag: 'رياضي وجريء' },
  { id: 'El Messiri', label: 'المسيري (El Messiri)', tag: 'أدبي وفخم', serif: true },
  { id: 'Lalezar', label: 'لاليزار (Lalezar)', tag: 'عناوين شورتس ضخمة' },
  { id: 'Marhey', label: 'مرحي (Marhey)', tag: 'شبابي ومرِح' },
  { id: 'Reem Kufi', label: 'ريم كوفي (Reem Kufi)', tag: 'كوفي فني عصري' },
  { id: 'Aref Ruqaa', label: 'عارف رقعة (Aref Ruqaa)', tag: 'خط رقعة يدوي', serif: true },
  { id: 'Mada', label: 'مدى (Mada)', tag: 'بسيط ومختصر' },
];

const STUDIO_FONT_SET = new Set<string>(STUDIO_FONT_OPTIONS.map((f) => f.id));

export function isValidStudioFontFamily(val: unknown): val is StudioFontFamily {
  return typeof val === 'string' && STUDIO_FONT_SET.has(val);
}

export function getFontFamilyCss(font?: string): string {
  const clean = isValidStudioFontFamily(font) ? font : 'Cairo';
  const meta = STUDIO_FONT_OPTIONS.find((f) => f.id === clean);
  return `'${clean}', 'Cairo', ${meta?.serif ? 'serif' : 'sans-serif'}`;
}

export interface TemplateSettings {
  aspectRatio: VideoAspectRatio;

  backgroundType: 'preset' | 'custom' | 'color' | 'video';
  presetId: PresetId;
  customBgDataUrl?: string;
  customBgName?: string;
  customBgVideoDataUrl?: string;
  customBgVideoName?: string;
  solidBgColor: string;
  bgDimOpacity: number; // 0 to 0.75

  fontFamily: StudioFontFamily;

  freeLayoutMode?: boolean;
  themeApplyMode?: ThemeApplyMode;
  hiddenLayers?: Partial<Record<StudioLayerId, boolean>>;
  lockedLayers?: Partial<Record<StudioLayerId, boolean>>;

  showBadge: boolean;
  badgeX?: number; // percentage 10..90
  badgeY: number; // percentage 0..100
  badgeBorderRadius?: number; // px
  badgeBgColor: string;
  badgeTextColor: string;

  questionX?: number; // percentage 15..85
  questionY: number; // percentage 0..100
  questionWidth: number; // percentage 30..98
  questionHeightPct: number; // 0 = auto height, >0 = fixed channel height pct (e.g. 16)
  questionFontSize: number; // px on 1080x1920
  questionTextAlign?: QuestionTextAlign;
  questionTextColor: string;
  questionBoxColor: string;
  questionBoxOpacity: number; // 0..1
  questionBorderColor: string;
  questionBorderWidth: number;
  questionBorderRadius: number;
  questionAnim: AnimationStyle;

  optionsLayout: OptionLayoutMode;
  optionsX?: number; // percentage 15..85
  optionsStartY: number; // percentage 0..100
  optionsWidth: number; // percentage 35..100
  optionsGap: number; // vertical row gap px
  optionsColGap?: number; // 0 = match optionsGap, >0 = independent horizontal column gap px
  optionHeight: number; // px on 1080x1920
  optionFontSize: number; // px on 1080x1920
  optionLabelStyle: OptionLabelStyle;
  optionTextColor: string;
  optionBoxColor: string;
  optionBoxOpacity: number; // 0..1
  optionBorderColor: string;
  optionBorderWidth: number;
  optionBorderRadius: number;
  optionLabelBgColor: string;
  optionLabelTextColor: string;
  optionAnim: AnimationStyle;
  optionAppearEffect?: OptionAppearEffect;
  optionAppearEffectIntensity?: number; // 0.4..1.5
  optionAppearSfx?: BuiltInSfxId;
  optionAppearSfxVolume?: number; // 0.1..1

  boxGloss: boolean;
  enhanceAppearance: boolean;

  timerStyle: TimerStyle;
  timerPlacement?: TimerPlacement;
  timerX?: number; // percentage 5..95
  timerY: number; // percentage 5..95
  timerVisibilityMode?: TimerVisibilityMode;
  timerUrgentPulse?: boolean;
  timerUrgentThreshold?: number; // seconds 1..8
  timerUrgentColor?: string;
  timerUrgentColorMode?: TimerUrgentColorMode;
  timerUrgentRushBanner?: boolean;
  timerUrgentRushText?: string;
  timerUrgentDoubleBeat?: boolean;
  timerUnitSuffix?: TimerUnitSuffix;
  timerOpacity?: number; // 0.2..1
  timerBorderColor?: string;
  timerBorderWidth?: number; // -1 = inherit from questionBorderWidth
  questionToOptionsGap?: number; // extra spacing px 0..180
  optionsCenterGap?: number; // extra spacing px 0..140 when centered
  timerColor: string;
  timerBgColor: string;
  timerMatchBackground: boolean;
  useTimerVideo: boolean;

  correctColor: string;
  wrongColor: string;
  revealStyle: RevealStyle;
  showExplanationOnReveal: boolean;
  explanationBgColor?: string;
  explanationTextColor?: string;
  explanationX?: number; // percentage 5..95
  explanationY?: number; // percentage 5..95 (undefined = automatic placement below options)
  explanationWidth?: number; // percentage 30..98 (undefined = follow options/stage width)
  explanationOffsetY?: number;
  explanationDuration?: number; // 0 = full reveal hold, 1..10s = custom display seconds
  explanationFontFamily?: 'inherit' | StudioFontFamily;
  explanationFontSize?: number; // 22..42 px
  explanationStyle?: ExplanationCardStyle;
  showSafeGuides: boolean;
  safeZonePlatform?: SafeZonePlatform;

  showEndCard: boolean;
  endCardText: string;
  endCtaText?: string;
  seamlessLoopBridgeText?: string;
  autoFitText?: boolean;

  brandLogoDataUrl?: string;
  brandLogoName?: string;
  brandLogoAnim: BrandLogoAnimation;
  brandLogoSize: number; // px on canvas
  brandLogoPosition: BrandCornerPosition;
  brandLogoX?: number; // percentage 5..95 (when custom)
  brandLogoY?: number; // percentage 5..95 (when custom)
  brandHandleText: string;
  brandChannelName?: string;
  showChannelName?: boolean;
  brandAccentColor?: string;
  brandOpacity: number; // 0.2..1
  showProgressCounter: boolean;
  quizProgressStyle?: QuizProgressStyle;
  showAudioWaveform?: boolean;
  waveformStyle?: WaveformStyle;
  waveformColor?: string;
  waveformPosition?: WaveformPosition;
  showVideoProgressBar?: boolean;
  videoProgressBarColor?: string;

  // Additive Visual, Depth, Scale & Millionaire Upgrades
  boxStyle?: BoxShapeStyle;
  borderStyle?: BoxBorderStyle;
  shadowIntensity?: number; // 0..1.5
  glowIntensity?: number; // 0..1
  globalScale?: number; // 0.75..1.25
  timerScale?: number; // 0.5..1.8
  badgeScale?: number; // 0.6..1.8
  bgMotion?: BackgroundMotion;
  bgFilter?: BackgroundFilterId;
  bgFilterIntensity?: number; // 0..1
  bgFilterTarget?: 'background' | 'all';
  revealConfetti?: boolean;
  revealShockwave?: boolean;
  highlightSpokenOption?: boolean;
  spokenOptionColor?: string;
  showIntroHook?: boolean;
  introHookStyle?: IntroHookStyle;
  introBumperSubtitle?: string;
  introHookTemplateId?: string;
  introHookBadge?: string;
  introHookAccentColor?: string;
  introHookText?: string;
  introHookDuration?: number; // 0.6..6.0s
  introHookAudio?: SlideAudioClip;
  introHookSfx?: BuiltInSfxId;
  showEndSubscribeCta?: boolean;
  endCtaStyle?: EndCtaStyle;
  endCommentPollText?: string;
  dualVoiceEnabled?: boolean;
  secondaryAiVoice?:
    | 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'
    | 'Aoede' | 'Leda' | 'Orus' | 'Callirrhoe' | 'Autonoe'
    | 'Enceladus' | 'Iapetus' | 'Umbriel' | 'Algieba' | 'Despina'
    | 'Erinome' | 'Algenib' | 'Rasalgethi' | 'Laomedeia' | 'Achernar'
    | 'Alnilam' | 'Schedar' | 'Gacrux' | 'Pulcherrima' | 'Achird'
    | 'Zubenelgenubi' | 'Vindemiatrix' | 'Sadachbia' | 'Sadaltager' | 'Sulafat';
  showPrizeLadder?: boolean;
  prizeLadderStyle?: PrizeLadderStyle;
  prizeLadderTitle?: string;
  prizeLadderAmounts?: string[];
  slideTransition?: SlideTransitionStyle;
  optionsAppearMode?: OptionsAppearMode;
  optionTextAlign?: OptionTextAlign;
  optionsRtlColumns?: boolean;

  // Lifelike Interactive Studio Presenter & Growth Hooks
  presenterEnabled?: boolean;
  presenterStyle?: PresenterStyle;
  presenterPhotoDataUrl?: string;
  presenterPhotoName?: string;
  presenterPlacement?: PresenterPlacement;
  presenterScale?: number; // 50..180 (%)
  presenterX?: number; // % 5..95
  presenterY?: number; // % 5..95
  presenterFrameShape?: PresenterFrameShape;
  presenterIntroFullscreen?: boolean;
  presenterOutroFullscreen?: boolean;
  presenterStudioMic?: boolean;
  presenterName?: string;
  presenterMouthY?: number; // 20..48 (% vertical lip line on portrait photo, default 31.2)
  presenterTalkIntensity?: number; // 0..100 (%) mild to expressive mouth motion
  presenterContinuousTalk?: boolean; // legacy toggle kept for compat
  presenterLipSyncMode?: PresenterLipSyncMode; // audioOnly vs audioAndReading
  presenterExpressiveness?: number; // 20..150 (%) overall gesture & brow energy
  presenterGender?: PresenterGender;
  presenterSkinTone?: PresenterSkinTone;
  presenterHairColor?: string;
  presenterEyeColor?: string;
  presenterSuitColor?: string;
  presenterTieColor?: string;
  presenterBeard?: PresenterBeardStyle;
  presenterGlasses?: boolean;
  presenterCommands?: PresenterPhaseCommands;

  // Clawatar 3D VRM Avatar Presenter Settings
  clawatarModelId?: string;
  clawatarCustomModelUrl?: string;
  clawatarCustomModelName?: string;
  clawatarCameraPreset?: ClawatarCameraPreset;
  clawatarExpression?: ClawatarExpression;
  clawatarDefaultAction?: string;
  clawatarPhaseActions?: ClawatarPhaseActions;
  clawatarYawDeg?: number;
  clawatarScaleZoom?: number;
  clawatarBgMode?: ClawatarBgMode;

  // Dedicated Avatar Motion Tab Controls
  avatarMotionMode?: AvatarMotionMode;
  avatarManualState?: AvatarManualStateId;
  avatarAutoBehaviors?: AvatarAutoBehaviors;

  endCardAudio?: SlideAudioClip;
  introFlashTeaser?: boolean;
  introFlashHookText?: string;
  showLiveScoreboard?: boolean;
  scoreBoardLabel?: string;
  showDynamicCaptions?: boolean;
  dynamicCaptionStyle?: DynamicCaptionStyle;
  dynamicCaptionY?: number;
  cameraMotionIntensity?: CameraMotionIntensity;
  aiPresenter?: AiPresenterOverlay;
  splitScreenEnabled?: boolean;
  splitScreenPreset?: SplitScreenPreset;
  splitScreenVideoDataUrl?: string;
  splitScreenVideoName?: string;
  showIqMeter?: boolean;
  iqStartValue?: number;
  urgentTensionMode?: boolean;
  showLiveChatReactions?: boolean;
  wideLayoutMode?: WideLayoutMode;
  midRollEveryN?: number;
  midRollPromptText?: string;
  midEngagementEveryN?: number; // 0 = off, 1 = after every slide except last, N = every N slides
  midEngagementText?: string;
  midEngagementAudio?: SlideAudioClip;
  showEndQrCode?: boolean;
  endQrUrl?: string;
  endQrLabel?: string;
  showDualCaptions?: boolean; // draw secondary translated subtitle line beneath primary dynamic captions
  autoLevelAudio?: boolean; // automatically normalize speech/TTS loudness across clips during export

  // Opt-in Long-Form & Visual Retention Upgrades (all false/off by default)
  roundThemeShift?: boolean; // subtle atmospheric round palette accent cycling across long videos
  roundThemeInterval?: number; // slides per round (default 5)
  roundDividerBanner?: boolean; // optional round header badge ("الجولة 2 ⚡")
  questionKaraokeHighlight?: boolean; // word-by-word spoken highlight inside question text
  questionKaraokeColor?: string; // highlight color for active spoken question word
  imageSmartBackdrop?: boolean; // blurred mirror backdrop behind non-matching question/reveal images
  imageCinematicZoom?: boolean; // gentle Ken Burns motion & sheen on question/reveal images
  correctRevealSheen?: boolean; // extra glossy light beam + corner star glints on revealed answer
}

export type DynamicCaptionStyle = 'pillKaraoke' | 'boldYellow' | 'cleanGlass' | 'viralPop';

export type AiPresenterBgMode =
  | 'original'
  | 'transparent'
  | 'white'
  | 'color'
  | 'customImage';

export type AiPresenterScope =
  | 'fullTimeline'
  | 'intro'
  | 'outro'
  | 'allSlides'
  | 'slide';

export interface AiPresenterOverlay {
  enabled: boolean;
  provider: 'tavus';
  videoId: string;
  replicaId: string;
  replicaName: string;
  script: string;
  voiceSource: 'script' | 'audioUrl' | 'localAudio';
  transparentRequested?: boolean;
  fastRequested?: boolean;
  mimeType: 'video/mp4' | 'video/webm';
  naturalDuration: number;
  mediaKey: string;
  scope: AiPresenterScope;
  targetSlideIndex?: number;
  placement: PresenterPlacement;
  x: number;
  y: number;
  scale: number;
  frameShape: PresenterFrameShape;
  bgMode: AiPresenterBgMode;
  bgColor?: string;
  customBgDataUrl?: string;
  trimStart: number;
  trimEnd: number;
  startOffset: number;
  displayDuration: number;
  volume: number;
  showNameBadge?: boolean;
  displayName?: string;
  fullscreenInIntro?: boolean;
  fullscreenInOutro?: boolean;
  muteOtherVoices?: boolean;
  afterSpeechBehavior?: 'stayIdle' | 'loop' | 'hide';
  startPhase?: 'timelineStart' | 'firstQuestion';
}

export interface TimingSettings {
  autoSyncWithAudio: boolean; // Auto-advance to next element when uploaded audio finishes
  audioEndGap: number; // small pause after audio finishes (seconds)
  autoDuckMusic: boolean; // Automatically lower background music while presenter speaks
  bgMusicDuckRatio: number; // 0.1..0.6 target music level during speech
  introHold: number; // seconds before question enters (0 = instant with voice)
  questionReadDelay: number; // fallback seconds after question enters if no custom audio
  optionStaggerDelay: number; // fallback seconds between each option if no custom audio
  thinkingDuration: number; // countdown seconds after Option 4
  suspenseDuration: number; // suspense pulse seconds after timer before answer reveal
  revealHoldDuration: number; // seconds correct answer stays highlighted
  transitionGap: number; // seconds between slides
  escalatingSpeed?: boolean; // Gradually shorten countdown on later questions
  escalatingStepSeconds?: number; // Reduction per question (e.g. 0.5 or 1.0)
  escalatingMinSeconds?: number; // Minimum floor (e.g. 2.0s)
  storySceneDuration?: number; // Duration fallback for narrative story scenes
  voiceSpeed?: number; // Playback rate multiplier (0.75..1.35) for TTS voiceovers
}

export interface ProjectPublishKit {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
  pinnedComment: string;
}

export type ProjectWorkspaceType =
  | 'quiz4'
  | 'viralTrends'
  | 'quiz3'
  | 'trueFalse'
  | 'clues'
  | 'versus'
  | 'math'
  | 'reminder'
  | 'stickman'
  | 'narrative';

export interface WorkspaceTypeMeta {
  id: ProjectWorkspaceType;
  label: string;
  shortLabel: string;
  description: string;
  defaultSlideType: SlideType;
  group: 'quiz' | 'spiritual' | 'story';
}

export const WORKSPACE_TYPES: WorkspaceTypeMeta[] = [
  {
    id: 'quiz4',
    label: 'مسابقة 4 خيارات',
    shortLabel: '4 خيارات',
    description: 'أسئلة اختيار من متعدد بأربع إجابات',
    defaultSlideType: 'multiple',
    group: 'quiz',
  },
  {
    id: 'viralTrends',
    label: '🔥 ألعاب وتحديات (13)',
    shortLabel: 'ألعاب وتحديات 🔥',
    description: 'أوجد المختلف، شات واتساب، ذاكرة، ستروب، إيموجي، لو خيّروك % والمزيد',
    defaultSlideType: 'oddOneOut',
    group: 'quiz',
  },
  {
    id: 'quiz3',
    label: 'مسابقة 3 خيارات',
    shortLabel: '3 خيارات',
    description: 'أسئلة سريعة بثلاثة خيارات مركزة',
    defaultSlideType: 'multiple3',
    group: 'quiz',
  },
  {
    id: 'trueFalse',
    label: 'صح أم خطأ',
    shortLabel: 'صح / خطأ',
    description: 'تحدي سريع بين خياري صح أو خطأ',
    defaultSlideType: 'trueFalse',
    group: 'quiz',
  },
  {
    id: 'clues',
    label: 'تحدي 3 تلميحات',
    shortLabel: '3 تلميحات',
    description: 'ثلاثة تلميحات متدرجة قبل كشف الجواب',
    defaultSlideType: 'clues',
    group: 'quiz',
  },
  {
    id: 'versus',
    label: 'مقارنة VS / لو خيّروك',
    shortLabel: 'مقارنة VS',
    description: 'مقارنة بين طرفين أو تصويت تفاعلي',
    defaultSlideType: 'versus',
    group: 'quiz',
  },
  {
    id: 'math',
    label: 'مسائل رياضيات',
    shortLabel: 'رياضيات',
    description: 'معادلات رياضية مع سبورة وتنسيق خاص',
    defaultSlideType: 'multiple',
    group: 'quiz',
  },
  {
    id: 'reminder',
    label: 'دعاء وتذكير خام',
    shortLabel: 'دعاء خام',
    description: 'أدعية وأذكار وآيات بكاريوكي وخط أميري',
    defaultSlideType: 'reminderKaraoke',
    group: 'spiritual',
  },
  {
    id: 'stickman',
    label: 'قصص ستيكمان / أنيمي',
    shortLabel: 'ستيكمان / أنيمي',
    description: 'مشاهد قصصية بشخصية 2D وتعابير متفاعلة',
    defaultSlideType: 'stickmanScene',
    group: 'story',
  },
  {
    id: 'narrative',
    label: 'وثائقي، توب 5 وحوار',
    shortLabel: 'وثائقي وحوار',
    description: 'مشاهد وثائقية، قوائم عد، حكم وحوار ثنائي',
    defaultSlideType: 'storyScene',
    group: 'story',
  },
];

export interface ViralGameMeta {
  id: SlideType;
  label: string;
  shortLabel: string;
  emoji: string;
  description: string;
  projectTitle: string;
}

export const VIRAL_GAME_OPTIONS: ViralGameMeta[] = [
  {
    id: 'oddOneOut',
    label: 'أوجد المختلف 👀',
    shortLabel: 'أوجد المختلف',
    emoji: '👀',
    description: 'شبكة رموز وإيموجي لاكتشاف الرمز الدخيل قبل انتهاء الوقت',
    projectTitle: 'أوجد المختلف 👀',
  },
  {
    id: 'emojiPuzzle',
    label: 'لغز إيموجي 🧩',
    shortLabel: 'لغز إيموجي',
    emoji: '🧩',
    description: 'خمّن الفيلم أو الدولة أو المثل من رموز الإيموجي',
    projectTitle: 'لغز إيموجي 🧩',
  },
  {
    id: 'elimination',
    label: 'إقصاء تدريجي 🚪',
    shortLabel: 'إقصاء تدريجي',
    emoji: '🚪',
    description: 'الأبواب الأربعة: يُقصى الخطأ تدريجياً ويبقى الباب الناجي',
    projectTitle: 'إقصاء تدريجي 🚪',
  },
  {
    id: 'higherLower',
    label: 'أعلى أم أقل ⚖️',
    shortLabel: 'أعلى أم أقل',
    emoji: '⚖️',
    description: 'قارن بين قيمتين وتوقّع هل الثاني أعلى أم أقل',
    projectTitle: 'أعلى أم أقل ⚖️',
  },
  {
    id: 'memoryFlash',
    label: 'ومضة الذاكرة 🧠',
    shortLabel: 'ومضة الذاكرة',
    emoji: '🧠',
    description: 'احفظ مواقع 9 رموز قبل اختفائها وتذكّر موقع الهدف',
    projectTitle: 'ومضة الذاكرة 🧠',
  },
  {
    id: 'stroopTest',
    label: 'اختبار ستروب 🎨',
    shortLabel: 'اختبار ستروب',
    emoji: '🎨',
    description: 'انطق لون الخط المعاكس للكلمة لاختبار سرعة التركيز',
    projectTitle: 'اختبار ستروب 🎨',
  },
  {
    id: 'wordCipher',
    label: 'شفرة الحروف 🔤',
    shortLabel: 'شفرة الحروف',
    emoji: '🔤',
    description: 'حروف ناقصة تنكشف تدريجياً لتخمين الكلمة السرية',
    projectTitle: 'شفرة الحروف 🔤',
  },
  {
    id: 'opticalIllusion',
    label: 'خداع بصري 🌀',
    shortLabel: 'خداع بصري',
    emoji: '🌀',
    description: 'تثبيت النظر على النقطة المركزية واكتشاف الخدعة',
    projectTitle: 'خداع بصري 🌀',
  },
  {
    id: 'wouldYouRather',
    label: 'لو خيّروك % 🤔',
    shortLabel: 'لو خيّروك %',
    emoji: '🤔',
    description: 'اختياران محيّران مع عرض نسب تصويت الجمهور %',
    projectTitle: 'لو خيّروك % 🤔',
  },
  {
    id: 'bracket',
    label: 'شجرة التصفيات 🏟️',
    shortLabel: 'شجرة التصفيات',
    emoji: '🏟️',
    description: 'بطولة إقصائية بين 4 منافسين حتى التتويج بالكأس',
    projectTitle: 'شجرة التصفيات 🏟️',
  },
  {
    id: 'barRace',
    label: 'سباق الأرقام 📊',
    shortLabel: 'سباق الأرقام',
    emoji: '📊',
    description: 'أشرطة متصاعدة تتنافس بالأرقام حتى المركز الأول',
    projectTitle: 'سباق الأرقام 📊',
  },
  {
    id: 'tierList',
    label: 'تير ليست S-C 🏆',
    shortLabel: 'تير ليست',
    emoji: '🏆',
    description: 'ترتيب 4 عناصر من المستوى الأسطوري S إلى C',
    projectTitle: 'تير ليست S-C 🏆',
  },
  {
    id: 'fakeText',
    label: 'محادثة شات 💬',
    shortLabel: 'محادثة شات',
    emoji: '💬',
    description: 'محادثة واتساب درامية أو لغز بنهاية مفاجئة',
    projectTitle: 'محادثة شات 💬',
  },
  {
    id: 'blitzRush',
    label: 'تحدي الـ 60 ثانية ⚡',
    shortLabel: 'تحدي سريع ⚡',
    emoji: '⚡',
    description: 'أسئلة سريعة متلاحقة بإيقاع خاطف ومؤقت مشحون',
    projectTitle: 'تحدي الـ 60 ثانية ⚡',
  },
  {
    id: 'silhouetteGuess',
    label: 'تخمين الظل/الخريطة 🗺️',
    shortLabel: 'تخمين الظل 🗺️',
    emoji: '🗺️',
    description: 'صورة مظللة غامضة تنكشف بالألوان الكاملة مع الإجابة',
    projectTitle: 'تخمين الظل والخريطة 🗺️',
  },
  {
    id: 'connectionLink',
    label: 'الرابط المشترك 🔗',
    shortLabel: 'الرابط المشترك 🔗',
    emoji: '🔗',
    description: '4 كلمات أو دلائل يجمعها رابط سري واحد ينكشف بنهاية الوقت',
    projectTitle: 'تحدي الرابط المشترك 🔗',
  },
  {
    id: 'teamBattle',
    label: 'مبارزة فريقين 🟥🟦',
    shortLabel: 'فريقين 🟥🟦',
    emoji: '⚔️',
    description: 'منافسة حماسية بين الفريق الأحمر والأزرق مع عداد نقاط متراكم',
    projectTitle: 'مبارزة الفريقين 🟥🟦',
  },
];

export type StudioMode = 'quiz' | 'storyStudio';

export type StoryCameraMotion = 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'breathing';
export type StoryAtmosphere = 'none' | 'goldenDust' | 'starlight' | 'lanternGlow' | 'rain';
export type StoryCharacterPosition = 'right' | 'left' | 'center';
export type StoryCharacterExpression = 'calm' | 'happy' | 'serious' | 'surprised';
export type StoryDialogueStyle = 'cinematicBar' | 'speechBubble' | 'subtitleMinimal';
export type StoryPortraitFrameStyle = 'arch' | 'portraitCard' | 'circle' | 'roundedCine';

export interface StoryCharacterProfile {
  id: string;
  name: string;
  roleTitle: string;
  avatarUrl: string;
  voiceName:
    | 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'
    | 'Aoede' | 'Leda' | 'Orus' | 'Callirrhoe' | 'Autonoe'
    | 'Enceladus' | 'Iapetus' | 'Umbriel' | 'Algieba' | 'Despina'
    | 'Erinome' | 'Algenib' | 'Rasalgethi' | 'Laomedeia' | 'Achernar'
    | 'Alnilam' | 'Schedar' | 'Gacrux' | 'Pulcherrima' | 'Achird'
    | 'Zubenelgenubi' | 'Vindemiatrix' | 'Sadachbia' | 'Sadaltager' | 'Sulafat';
  accentColor: string;
}

export interface StoryDialogueLine {
  id: string;
  speakerId: string; // character profile id or 'wise_narrator'
  position: StoryCharacterPosition;
  expression: StoryCharacterExpression;
  text: string;
  durationSec?: number;
  voiceClip?: SlideAudioClip;
}

export interface StoryScene {
  id: string;
  title: string;
  locationId: string;
  customLocationUrl?: string;
  customLocationName?: string;
  cameraMotion: StoryCameraMotion;
  atmosphere: StoryAtmosphere;
  sceneBannerText?: string;
  characterIds: string[]; // up to 3 visible characters in the scene
  lines: StoryDialogueLine[];
  transition?: SlideTransitionStyle;
}

export interface StoryCinemaSettings {
  dialogueStyle: StoryDialogueStyle;
  showSceneHeader: boolean;
  showCastNames: boolean;
  showWaveform: boolean;
  dimInactiveSpeakers: boolean;
  portraitFrameStyle: StoryPortraitFrameStyle;
  endMoralTitle: string;
  endMoralSubtitle: string;
  endCardDuration: number;
  sceneTitleHold: number;
  lineGap: number;
  autoCameraCuts?: boolean;
  cinematicLetterbox?: boolean;
}

export interface QuizProject {
  id: string;
  name: string;
  workspaceType?: ProjectWorkspaceType;
  primaryGameType?: SlideType;
  studioMode?: StudioMode;
  schemaVersion?: number;
  preferredAiVoice?:
    | 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'
    | 'Aoede' | 'Leda' | 'Orus' | 'Callirrhoe' | 'Autonoe'
    | 'Enceladus' | 'Iapetus' | 'Umbriel' | 'Algieba' | 'Despina'
    | 'Erinome' | 'Algenib' | 'Rasalgethi' | 'Laomedeia' | 'Achernar'
    | 'Alnilam' | 'Schedar' | 'Gacrux' | 'Pulcherrima' | 'Achird'
    | 'Zubenelgenubi' | 'Vindemiatrix' | 'Sadachbia' | 'Sadaltager' | 'Sulafat';
  slides: QuestionSlide[];
  storyTitle?: string;
  storyCharacters?: StoryCharacterProfile[];
  storyScenes?: StoryScene[];
  storySettings?: StoryCinemaSettings;
  template: TemplateSettings;
  timing: TimingSettings;
  audio: AudioSettings;
  publishKit?: ProjectPublishKit;
  updatedAt: number;
}

export interface PresetBackdropInfo {
  id: PresetId;
  label: string;
  src?: string;
  wideSrc?: string;
  gradientInner?: string;
  gradientOuter?: string;
  gradientStop?: number;
  swatchColor: string;
}

function withBasePath(relPath: string): string {
  const base =
    (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relPath.replace(/^\/+/, '')}`;
}

export const PRESENTER_PORTRAIT_URLS = {
  photoMale: withBasePath('src/assets/images/presenter_male_studio_1795630067519.jpg'),
  photoFemale: withBasePath('src/assets/images/presenter_female_studio_1795630068123.jpg'),
} as const;

export const PRESET_BACKDROPS: PresetBackdropInfo[] = [
  {
    id: 'channelSand',
    label: 'قالب القناة الرملي',
    src: withBasePath('src/assets/images/template_channel_sand.jpg'),
    swatchColor: '#EDD6A2',
  },
  {
    id: 'channelNavy',
    label: 'الكحلي الملكي (القناة)',
    gradientInner: '#2b3a6b',
    gradientOuter: '#0b1230',
    gradientStop: 0.7,
    swatchColor: '#1f2a4d',
  },
  {
    id: 'channelEmerald',
    label: 'الزمردي الكلاسيكي (القناة)',
    gradientInner: '#1e6b55',
    gradientOuter: '#0a2a22',
    gradientStop: 0.75,
    swatchColor: '#1e6b55',
  },
  {
    id: 'channelMath',
    label: 'سبورة الرياضيات 🧮',
    src: withBasePath('src/assets/images/math_board_vertical_1795360665242.jpg'),
    wideSrc: withBasePath('src/assets/images/math_board_wide_1795360665477.jpg'),
    swatchColor: '#113328',
  },
  {
    id: 'millionaire',
    label: 'من سيربح المليون 💎',
    gradientInner: '#1a3b8e',
    gradientOuter: '#050b24',
    gradientStop: 0.72,
    swatchColor: '#10286b',
  },
  {
    id: 'tvShowGold',
    label: 'بث المسابقات الذهبي 📺',
    gradientInner: '#2a2461',
    gradientOuter: '#08091a',
    gradientStop: 0.72,
    swatchColor: '#251e57',
  },
  {
    id: 'neonCyber',
    label: 'النيون الحماسي ⚡',
    gradientInner: '#171b3d',
    gradientOuter: '#050712',
    gradientStop: 0.75,
    swatchColor: '#0e1633',
  },
  {
    id: 'parchmentGold',
    label: 'المخطوطة الدافئة 📜',
    gradientInner: '#f5e8ca',
    gradientOuter: '#cbb079',
    gradientStop: 0.85,
    swatchColor: '#e8d4a2',
  },
  {
    id: 'playfulKids',
    label: 'ألوان مبهجة 3D 🎨',
    gradientInner: '#2563eb',
    gradientOuter: '#0f766e',
    gradientStop: 0.82,
    swatchColor: '#1d4ed8',
  },
  {
    id: 'royalPurple',
    label: 'البنفسجي الملكي 👑',
    gradientInner: '#4c1d95',
    gradientOuter: '#120529',
    gradientStop: 0.74,
    swatchColor: '#3b1578',
  },
  {
    id: 'arcticCyan',
    label: 'الجليدي الزجاجي ❄️',
    gradientInner: '#0e4f73',
    gradientOuter: '#041422',
    gradientStop: 0.76,
    swatchColor: '#0c3f5c',
  },
  {
    id: 'sunsetCinema',
    label: 'الغروب السينمائي 🌅',
    gradientInner: '#7c2146',
    gradientOuter: '#17071b',
    gradientStop: 0.75,
    swatchColor: '#5c1836',
  },
  {
    id: 'ramadanLantern',
    label: 'ليالي رمضانية 🌙',
    gradientInner: '#163c4a',
    gradientOuter: '#050f18',
    gradientStop: 0.76,
    swatchColor: '#12323f',
  },
  {
    id: 'crimsonArena',
    label: 'حلبة التحدي 🔥',
    gradientInner: '#7a1222',
    gradientOuter: '#140307',
    gradientStop: 0.72,
    swatchColor: '#5c0e1a',
  },
  {
    id: 'mintEditorial',
    label: 'النعناعي العصري 🌿',
    gradientInner: '#e6f7ee',
    gradientOuter: '#b4dfc9',
    gradientStop: 0.86,
    swatchColor: '#d2efe0',
  },
  {
    id: 'islamicAndalusian',
    label: 'أندلسي وفوانيس 🕌',
    src: withBasePath('src/assets/images/backdrop_islamic_vert_1795621389166.jpg'),
    wideSrc: withBasePath('src/assets/images/backdrop_islamic_wide_1795621389546.jpg'),
    swatchColor: '#0e3a38',
  },
  {
    id: 'cosmicSpace',
    label: 'مجرة الفضاء العميق 🌌',
    src: withBasePath('src/assets/images/backdrop_space_vert_1795621389909.jpg'),
    wideSrc: withBasePath('src/assets/images/backdrop_space_wide_1795621390941.jpg'),
    swatchColor: '#0c1330',
  },
  {
    id: 'stadiumArena',
    label: 'ملعب الأبطال ⚽',
    src: withBasePath('src/assets/images/backdrop_stadium_vert_1795621390645.jpg'),
    wideSrc: withBasePath('src/assets/images/backdrop_stadium_wide_1795621390744.jpg'),
    swatchColor: '#0d2638',
  },
  {
    id: 'ancientHistory',
    label: 'كنوز التاريخ 📜',
    src: withBasePath('src/assets/images/backdrop_history_vert_1795621392312.jpg'),
    wideSrc: withBasePath('src/assets/images/backdrop_history_wide_1795621392014.jpg'),
    swatchColor: '#3b2814',
  },
  {
    id: 'quizProSignature',
    label: 'كويز برو التوقيعي 💎',
    gradientInner: '#064e3b',
    gradientOuter: '#030807',
    gradientStop: 0.76,
    swatchColor: '#00B050',
  },
  {
    id: 'desertMirage',
    label: 'سراب الصحراء الذهبي 🏜️',
    gradientInner: '#9a3412',
    gradientOuter: '#1c0d06',
    gradientStop: 0.76,
    swatchColor: '#c2410c',
  },
  {
    id: 'matrixTerminal',
    label: 'مصفوفة الشفرة 💻',
    gradientInner: '#052e16',
    gradientOuter: '#020604',
    gradientStop: 0.75,
    swatchColor: '#16a34a',
  },
  {
    id: 'tokyoDrift',
    label: 'طوكيو سينثويف 🌆',
    gradientInner: '#581c87',
    gradientOuter: '#090314',
    gradientStop: 0.74,
    swatchColor: '#db2777',
  },
  {
    id: 'luxuryMarble',
    label: 'الرخام الملكي 🏛️',
    gradientInner: '#faf7f0',
    gradientOuter: '#dfd5c0',
    gradientStop: 0.85,
    swatchColor: '#efe7d4',
  },
  {
    id: 'oceanAbyss',
    label: 'أعماق المحيط 🌊',
    gradientInner: '#0f4c5c',
    gradientOuter: '#020e17',
    gradientStop: 0.76,
    swatchColor: '#0ea5e9',
  },
  {
    id: 'galacticRose',
    label: 'السديم الوردي 🌸',
    gradientInner: '#6b2152',
    gradientOuter: '#120411',
    gradientStop: 0.75,
    swatchColor: '#f472b6',
  },
  {
    id: 'espressoLounge',
    label: 'مقهى الإسبريسو ☕',
    gradientInner: '#4a2c18',
    gradientOuter: '#120904',
    gradientStop: 0.78,
    swatchColor: '#78350f',
  },
  {
    id: 'comicPop',
    label: 'كوميكس بوب 💥',
    gradientInner: '#1d4ed8',
    gradientOuter: '#0f172a',
    gradientStop: 0.76,
    swatchColor: '#facc15',
  },
  {
    id: 'stealthCarbon',
    label: 'كاربون رياضي 🏎️',
    gradientInner: '#27272a',
    gradientOuter: '#09090b',
    gradientStop: 0.76,
    swatchColor: '#ef4444',
  },
  {
    id: 'auroraBorealis',
    label: 'الشفق القطبي ✨',
    gradientInner: '#0f4a45',
    gradientOuter: '#060c1f',
    gradientStop: 0.76,
    swatchColor: '#2dd4bf',
  },
  {
    id: 'goldenQuizShow',
    label: 'مسرح الأضواء 🎭',
    gradientInner: '#5c1222',
    gradientOuter: '#100308',
    gradientStop: 0.75,
    swatchColor: '#fbbf24',
  },
  {
    id: 'pastelDream',
    label: 'باستيل ناعم ☁️',
    gradientInner: '#fdf2f8',
    gradientOuter: '#ddd6fe',
    gradientStop: 0.85,
    swatchColor: '#e9d5ff',
  },
  {
    id: 'samuraiInk',
    label: 'حبر الساموراي ⛩️',
    gradientInner: '#292524',
    gradientOuter: '#0c0a09',
    gradientStop: 0.76,
    swatchColor: '#dc2626',
  },
  {
    id: 'darkCinematic',
    label: 'السينمائي الداكن 🎬',
    gradientInner: '#1f2937',
    gradientOuter: '#05070b',
    gradientStop: 0.72,
    swatchColor: '#111827',
  },
  {
    id: 'luxuryGold',
    label: 'الذهبي الفخم 👑',
    gradientInner: '#3f2e12',
    gradientOuter: '#0c0803',
    gradientStop: 0.74,
    swatchColor: '#d4af37',
  },
  {
    id: 'scienceLab',
    label: 'الثيم العلمي 🔬',
    gradientInner: '#0f3c5c',
    gradientOuter: '#04121f',
    gradientStop: 0.76,
    swatchColor: '#0284c7',
  },
  {
    id: 'natureEmerald',
    label: 'الطبيعة الهادئة 🌿',
    gradientInner: '#1c4d36',
    gradientOuter: '#071b12',
    gradientStop: 0.78,
    swatchColor: '#16a34a',
  },
  {
    id: 'minimalClean',
    label: 'البسيط Minimal ◽',
    gradientInner: '#f8fafc',
    gradientOuter: '#e2e8f0',
    gradientStop: 0.88,
    swatchColor: '#f1f5f9',
  },
  {
    id: 'modernStudio',
    label: 'الحديث Modern 💠',
    gradientInner: '#272748',
    gradientOuter: '#0b0c18',
    gradientStop: 0.76,
    swatchColor: '#6366f1',
  },
  {
    id: 'gamingArena',
    label: 'الألعاب Gaming 🎮',
    gradientInner: '#3b0764',
    gradientOuter: '#090314',
    gradientStop: 0.74,
    swatchColor: '#a855f7',
  },
  {
    id: 'techBlue',
    label: 'الأزرق التقني 💻',
    gradientInner: '#0f2b5b',
    gradientOuter: '#030b1c',
    gradientStop: 0.74,
    swatchColor: '#2563eb',
  },
  {
    id: 'bookArchive',
    label: 'الورق والكتب 📚',
    gradientInner: '#fdf6e7',
    gradientOuter: '#dfd0b4',
    gradientStop: 0.86,
    swatchColor: '#f3e5c8',
  },
  {
    id: 'mysteryVault',
    label: 'الألغاز والغموض 🕵️',
    gradientInner: '#261438',
    gradientOuter: '#07040c',
    gradientStop: 0.74,
    swatchColor: '#7c3aed',
  },
  {
    id: 'vintageClassic',
    label: 'كلاسيكي Vintage 🎞️',
    gradientInner: '#422c1d',
    gradientOuter: '#140c07',
    gradientStop: 0.78,
    swatchColor: '#92400e',
  },
  {
    id: 'emerald',
    label: 'الزمرد الذهبي',
    src: withBasePath('src/assets/images/template_emerald_studio_1795289851480.jpg'),
    swatchColor: '#10b981',
  },
  {
    id: 'navy',
    label: 'الأزرق الليلي',
    src: withBasePath('src/assets/images/template_navy_classic_1795289852308.jpg'),
    swatchColor: '#1e3a8a',
  },
  {
    id: 'obsidian',
    label: 'البرونز الداكن',
    src: withBasePath('src/assets/images/template_warm_obsidian_1795289851537.jpg'),
    swatchColor: '#78350f',
  },
  {
    id: 'podcastStudio',
    label: 'استوديو البودكاست الدافئ 🎙️',
    src: withBasePath('src/assets/images/bg_wide_podcast_studio_1796232775318.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_podcast_studio_1796232775318.jpg'),
    swatchColor: '#92400e',
  },
  {
    id: 'documentaryNoir',
    label: 'الأرشيف الوثائقي والتحقيق 🎞️',
    src: withBasePath('src/assets/images/bg_wide_doc_noir_1796232776109.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_doc_noir_1796232776109.jpg'),
    swatchColor: '#b45309',
  },
  {
    id: 'lateNightBroadcast',
    label: 'استوديو البث المسائي 🌃',
    src: withBasePath('src/assets/images/bg_wide_night_broadcast_1796232777301.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_night_broadcast_1796232777301.jpg'),
    swatchColor: '#1e3a8a',
  },
  {
    id: 'atlasGeography',
    label: 'أطلس العالم والخرائط 🗺️',
    src: withBasePath('src/assets/images/bg_wide_world_atlas_1796232777858.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_world_atlas_1796232777858.jpg'),
    swatchColor: '#0f2942',
  },
  {
    id: 'futureObservatory',
    label: 'المرصد المستقبلي والفضاء 🔭',
    src: withBasePath('src/assets/images/bg_wide_future_holo_1796232777891.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_future_holo_1796232777891.jpg'),
    swatchColor: '#0f766e',
  },
  {
    id: 'marathonGrandArena',
    label: 'ساحة الماراثون الكبرى 16:9 🏆',
    src: withBasePath('src/assets/images/bg_wide_grand_arena_1796232778585.jpg'),
    wideSrc: withBasePath('src/assets/images/bg_wide_grand_arena_1796232778585.jpg'),
    swatchColor: '#1d4ed8',
  },
  {
    id: 'obsidianRoyal',
    label: 'الزمرد الياقوتي الملكي 💠',
    gradientInner: '#132a63',
    gradientOuter: '#060c20',
    gradientStop: 0.74,
    swatchColor: '#0b1530',
  },
  {
    id: 'rubyVelvet',
    label: 'المخمل الياقوتي الذهبي 🍷',
    gradientInner: '#6b0f26',
    gradientOuter: '#140308',
    gradientStop: 0.75,
    swatchColor: '#881337',
  },
  {
    id: 'cyberGoldHud',
    label: 'السايبر الذهبي HUD ⚙️',
    gradientInner: '#1e293b',
    gradientOuter: '#060911',
    gradientStop: 0.76,
    swatchColor: '#eab308',
  },
  {
    id: 'desertCrescent',
    label: 'الهلال الصحراوي الفاخر 🌙',
    gradientInner: '#1b3a36',
    gradientOuter: '#071210',
    gradientStop: 0.76,
    swatchColor: '#e0a96d',
  },
  {
    id: 'papyrusScroll',
    label: 'بردية الحكمة القديمة 📜',
    gradientInner: '#faf0dc',
    gradientOuter: '#d4be94',
    gradientStop: 0.86,
    swatchColor: '#e8d7b4',
  },
  {
    id: 'midnightCobalt',
    label: 'استوديو الكوبالت التلفزيوني 📺',
    gradientInner: '#1d4ed8',
    gradientOuter: '#050b24',
    gradientStop: 0.72,
    swatchColor: '#1e40af',
  },
  {
    id: 'emeraldMosque',
    label: 'الزخرفة الزمردية الملكية 🕌',
    gradientInner: '#0d543e',
    gradientOuter: '#031710',
    gradientStop: 0.75,
    swatchColor: '#047857',
  },
  {
    id: 'volcanicMagma',
    label: 'الحمم البركانية الحماسية 🌋',
    gradientInner: '#9a3412',
    gradientOuter: '#140502',
    gradientStop: 0.74,
    swatchColor: '#ea580c',
  },
  {
    id: 'neonSynthWave',
    label: 'ريترو سينثويف 80s 📼',
    gradientInner: '#701a75',
    gradientOuter: '#090319',
    gradientStop: 0.74,
    swatchColor: '#d946ef',
  },
  {
    id: 'forestSage',
    label: 'المريمية الهادئة Minimal 🍃',
    gradientInner: '#eef6f0',
    gradientOuter: '#c7dfd0',
    gradientStop: 0.86,
    swatchColor: '#d8eadf',
  },
  {
    id: 'ivoryEditorial',
    label: 'التحريري العاجي الصافي 📰',
    gradientInner: '#faf8f4',
    gradientOuter: '#e3ddd2',
    gradientStop: 0.88,
    swatchColor: '#f1ede4',
  },
  {
    id: 'championsNight',
    label: 'ليالي الأبطال الأوروبية ⚽',
    gradientInner: '#17388a',
    gradientOuter: '#040a1f',
    gradientStop: 0.73,
    swatchColor: '#0ea5e9',
  },
  {
    id: 'lavenderStudio',
    label: 'اللافندر العصري الناعم 💜',
    gradientInner: '#3b337e',
    gradientOuter: '#0d0a24',
    gradientStop: 0.76,
    swatchColor: '#818cf8',
  },
  {
    id: 'candyPop3D',
    label: 'الحلوى المبهجة 3D 🍭',
    gradientInner: '#be185d',
    gradientOuter: '#2d0b42',
    gradientStop: 0.76,
    swatchColor: '#f43f5e',
  },
  {
    id: 'quantumPhysics',
    label: 'مختبر الفيزياء الكمية ⚛️',
    gradientInner: '#0e496b',
    gradientOuter: '#020b14',
    gradientStop: 0.76,
    swatchColor: '#06b6d4',
  },
  {
    id: 'noirCinema16x9',
    label: 'نوار التحقيقات العريض 16:9 🕵️',
    gradientInner: '#29231f',
    gradientOuter: '#070605',
    gradientStop: 0.75,
    swatchColor: '#f59e0b',
  },
];

export const DEFAULT_PRIZE_LADDER: string[] = [
  '100$',
  '200$',
  '300$',
  '500$',
  '1,000$',
  '2,000$',
  '4,000$',
  '8,000$',
  '16,000$',
  '32,000$',
  '64,000$',
  '125,000$',
  '250,000$',
  '500,000$',
  '1,000,000$',
];

export function getSlidePrizeTiers(slideCount: number, customAmounts?: string[]): string[] {
  const count = Math.max(1, slideCount);
  const raw = Array.isArray(customAmounts)
    ? customAmounts.map((s) => s.trim()).filter(Boolean)
    : [];
  const source = raw.length > 0 ? raw : DEFAULT_PRIZE_LADDER;

  if (count === source.length) {
    return source;
  }
  if (count === 1) {
    return [source[source.length - 1]];
  }
  if (count < source.length) {
    const picked: string[] = [];
    for (let i = 0; i < count; i++) {
      const idx =
        i === count - 1
          ? source.length - 1
          : Math.round((i / (count - 1)) * (source.length - 1));
      picked.push(source[idx]);
    }
    return picked;
  }
  const expanded: string[] = [];
  for (let i = 0; i < count; i++) {
    expanded.push(source[Math.min(i, source.length - 1)]);
  }
  return expanded;
}

export const CHANNEL_THEME_ORDER: ('channelSand' | 'channelNavy' | 'channelEmerald' | 'channelMath')[] = [
  'channelSand',
  'channelNavy',
  'channelEmerald',
  'channelMath',
];

export const STUDIO_THEME_ORDER: PresetId[] = [
  'marathonGrandArena',
  'podcastStudio',
  'documentaryNoir',
  'lateNightBroadcast',
  'atlasGeography',
  'futureObservatory',
  'darkCinematic',
  'luxuryGold',
  'tvShowGold',
  'millionaire',
  'goldenQuizShow',
  'neonCyber',
  'gamingArena',
  'tokyoDrift',
  'scienceLab',
  'techBlue',
  'stadiumArena',
  'crimsonArena',
  'stealthCarbon',
  'ancientHistory',
  'bookArchive',
  'parchmentGold',
  'vintageClassic',
  'islamicAndalusian',
  'ramadanLantern',
  'minimalClean',
  'modernStudio',
  'mintEditorial',
  'luxuryMarble',
  'quizProSignature',
  'cosmicSpace',
  'natureEmerald',
  'oceanAbyss',
  'auroraBorealis',
  'mysteryVault',
  'royalPurple',
  'galacticRose',
  'arcticCyan',
  'sunsetCinema',
  'desertMirage',
  'matrixTerminal',
  'espressoLounge',
  'comicPop',
  'pastelDream',
  'samuraiInk',
  'playfulKids',
  'obsidianRoyal',
  'rubyVelvet',
  'cyberGoldHud',
  'desertCrescent',
  'papyrusScroll',
  'midnightCobalt',
  'emeraldMosque',
  'volcanicMagma',
  'neonSynthWave',
  'forestSage',
  'ivoryEditorial',
  'championsNight',
  'lavenderStudio',
  'candyPop3D',
  'quantumPhysics',
  'noirCinema16x9',
  'channelSand',
  'channelNavy',
  'channelEmerald',
  'channelMath',
];

export function getCanvasDimensions(template?: Pick<TemplateSettings, 'aspectRatio'>): {
  width: number;
  height: number;
} {
  if (template?.aspectRatio === '16:9') {
    return { width: 1920, height: 1080 };
  }
  if (template?.aspectRatio === '1:1') {
    return { width: 1080, height: 1080 };
  }
  return { width: 1080, height: 1920 };
}

export function applyChannelThemePreset(
  current: TemplateSettings,
  themeId: 'channelSand' | 'channelNavy' | 'channelEmerald' | 'channelMath'
): TemplateSettings {
  const baseReset: Partial<TemplateSettings> = {
    boxStyle: 'flat',
    borderStyle: 'solid',
    shadowIntensity: 1,
    glowIntensity: 0,
    showPrizeLadder: false,
  };
  if (themeId === 'channelMath') {
    return {
      ...current,
      ...baseReset,
      backgroundType: 'preset',
      presetId: 'channelMath',
      bgDimOpacity: 0.12,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#102a22',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#edd6a2',
      questionBorderWidth: 4,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#13352b',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#edd6a2',
      optionBorderWidth: 4,
      optionLabelBgColor: '#edd6a2',
      optionLabelTextColor: '#0e241d',
      correctColor: '#00B050',
      wrongColor: '#DC2626',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#0f2820',
      timerColor: '#EDD6A2',
    };
  }
  if (themeId === 'channelNavy') {
    return {
      ...current,
      ...baseReset,
      backgroundType: 'preset',
      presetId: 'channelNavy',
      bgDimOpacity: 0,
      boxGloss: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1f2a4d',
      questionBoxOpacity: 1,
      questionBorderColor: '#d4a73a',
      questionBorderWidth: 5,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#1f2a4d',
      optionBoxOpacity: 1,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 5,
      optionLabelBgColor: '#d4a73a',
      optionLabelTextColor: '#0b1230',
      correctColor: '#00B050',
      timerMatchBackground: true,
      timerBgColor: '#131d42',
      timerColor: '#FFFFFF',
    };
  }
  if (themeId === 'channelEmerald') {
    return {
      ...current,
      ...baseReset,
      backgroundType: 'preset',
      presetId: 'channelEmerald',
      bgDimOpacity: 0,
      boxGloss: true,
      questionTextColor: '#12342b',
      questionBoxColor: '#f3efd9',
      questionBoxOpacity: 1,
      questionBorderColor: '#c9a24a',
      questionBorderWidth: 5,
      optionTextColor: '#12342b',
      optionBoxColor: '#f3efd9',
      optionBoxOpacity: 1,
      optionBorderColor: '#c9a24a',
      optionBorderWidth: 5,
      optionLabelBgColor: '#c9a24a',
      optionLabelTextColor: '#12342b',
      correctColor: '#00B050',
      timerMatchBackground: true,
      timerBgColor: '#0e3b2f',
      timerColor: '#FFFFFF',
    };
  }
  return {
    ...current,
    ...baseReset,
    backgroundType: 'preset',
    presetId: 'channelSand',
    bgDimOpacity: 0,
    boxGloss: true,
    questionTextColor: '#000000',
    questionBoxColor: '#EDD6A2',
    questionBoxOpacity: 1,
    questionBorderColor: '#FFFFFF',
    questionBorderWidth: 5,
    optionTextColor: '#000000',
    optionBoxColor: '#EDD6A2',
    optionBoxOpacity: 1,
    optionBorderColor: '#FFFFFF',
    optionBorderWidth: 5,
    optionLabelBgColor: '#d4a73a',
    optionLabelTextColor: '#000000',
    correctColor: '#00B050',
    timerMatchBackground: true,
    timerBgColor: '#F2E3BA',
    timerColor: '#000000',
  };
}

const THEME_LAYER_DEFAULTS: Partial<Record<PresetId, Partial<TemplateSettings>>> = {
  channelSand: {
    timerStyle: 'channelBox',
    badgeBgColor: '#d4a73a',
    badgeTextColor: '#000000',
    explanationBgColor: '#1e293b',
    explanationTextColor: '#f8fafc',
    slideTransition: 'fade',
    videoProgressBarColor: '#d4a73a',
  },
  channelNavy: {
    timerStyle: 'channelBox',
    badgeBgColor: '#d4a73a',
    badgeTextColor: '#0b1230',
    explanationBgColor: '#0f172a',
    explanationTextColor: '#f8fafc',
    slideTransition: 'fade',
    videoProgressBarColor: '#d4a73a',
  },
  channelEmerald: {
    timerStyle: 'channelBox',
    badgeBgColor: '#c9a24a',
    badgeTextColor: '#12342b',
    explanationBgColor: '#064e3b',
    explanationTextColor: '#ecfdf5',
    slideTransition: 'fade',
    videoProgressBarColor: '#c9a24a',
  },
  channelMath: {
    timerStyle: 'circle',
    badgeBgColor: '#edd6a2',
    badgeTextColor: '#0e241d',
    explanationBgColor: '#0b221b',
    explanationTextColor: '#fef3c7',
    slideTransition: 'fade',
    videoProgressBarColor: '#edd6a2',
  },
  millionaire: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#e5b84b',
    badgeTextColor: '#050b24',
    explanationBgColor: '#050b24',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#e5b84b',
  },
  tvShowGold: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#facc15',
    badgeTextColor: '#1e1b4b',
    explanationBgColor: '#141136',
    explanationTextColor: '#fef9c3',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#facc15',
  },
  neonCyber: {
    timerStyle: 'neonRing',
    badgeBgColor: '#22d3ee',
    badgeTextColor: '#050712',
    explanationBgColor: '#090d1f',
    explanationTextColor: '#cffafe',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#22d3ee',
  },
  parchmentGold: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#b58428',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#3f2c14',
    explanationTextColor: '#fef3c7',
    slideTransition: 'fade',
    videoProgressBarColor: '#b58428',
  },
  playfulKids: {
    timerStyle: 'circle',
    badgeBgColor: '#fde047',
    badgeTextColor: '#0f172a',
    explanationBgColor: '#0f172a',
    explanationTextColor: '#fef9c3',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#facc15',
  },
  royalPurple: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#fbbf24',
    badgeTextColor: '#210a45',
    explanationBgColor: '#1e0840',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#fbbf24',
  },
  arcticCyan: {
    timerStyle: 'circle',
    badgeBgColor: '#38bdf8',
    badgeTextColor: '#041422',
    explanationBgColor: '#062033',
    explanationTextColor: '#e0f2fe',
    slideTransition: 'fade',
    videoProgressBarColor: '#38bdf8',
  },
  sunsetCinema: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#fb923c',
    badgeTextColor: '#1e0b1f',
    explanationBgColor: '#250b24',
    explanationTextColor: '#ffedd5',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#fb923c',
  },
  ramadanLantern: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#eab308',
    badgeTextColor: '#050f18',
    explanationBgColor: '#071b24',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#eab308',
  },
  crimsonArena: {
    timerStyle: 'neonRing',
    badgeBgColor: '#f43f5e',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#2a070f',
    explanationTextColor: '#ffe4e6',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#f43f5e',
  },
  mintEditorial: {
    timerStyle: 'circle',
    badgeBgColor: '#047857',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#064e3b',
    explanationTextColor: '#ecfdf5',
    slideTransition: 'fade',
    videoProgressBarColor: '#059669',
  },
  islamicAndalusian: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#eab308',
    badgeTextColor: '#0c2422',
    explanationBgColor: '#072220',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#eab308',
  },
  cosmicSpace: {
    timerStyle: 'neonRing',
    badgeBgColor: '#38bdf8',
    badgeTextColor: '#071028',
    explanationBgColor: '#071129',
    explanationTextColor: '#e0f2fe',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#38bdf8',
  },
  stadiumArena: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#22c55e',
    badgeTextColor: '#052e16',
    explanationBgColor: '#072617',
    explanationTextColor: '#dcfce7',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#22c55e',
  },
  ancientHistory: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#c99742',
    badgeTextColor: '#1f150a',
    explanationBgColor: '#24180c',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#d9a441',
  },
  quizProSignature: {
    timerStyle: 'circle',
    badgeBgColor: '#00B050',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#062c20',
    explanationTextColor: '#d1fae5',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#00B050',
  },
  desertMirage: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#f59e0b',
    badgeTextColor: '#1f1006',
    explanationBgColor: '#241207',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#f59e0b',
  },
  matrixTerminal: {
    timerStyle: 'neonRing',
    badgeBgColor: '#22c55e',
    badgeTextColor: '#020604',
    explanationBgColor: '#031c0d',
    explanationTextColor: '#bbf7d0',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#22c55e',
  },
  tokyoDrift: {
    timerStyle: 'neonRing',
    badgeBgColor: '#ec4899',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#1a0633',
    explanationTextColor: '#fce7f3',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#f472b6',
  },
  luxuryMarble: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#c59b27',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#292116',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#c59b27',
  },
  oceanAbyss: {
    timerStyle: 'circle',
    badgeBgColor: '#06b6d4',
    badgeTextColor: '#031520',
    explanationBgColor: '#041a29',
    explanationTextColor: '#cffafe',
    slideTransition: 'fade',
    videoProgressBarColor: '#22d3ee',
  },
  galacticRose: {
    timerStyle: 'neonRing',
    badgeBgColor: '#f472b6',
    badgeTextColor: '#1f081d',
    explanationBgColor: '#240921',
    explanationTextColor: '#fce7f3',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#f472b6',
  },
  espressoLounge: {
    timerStyle: 'circle',
    badgeBgColor: '#d97706',
    badgeTextColor: '#1c1008',
    explanationBgColor: '#211309',
    explanationTextColor: '#fef3c7',
    slideTransition: 'fade',
    videoProgressBarColor: '#f59e0b',
  },
  comicPop: {
    timerStyle: 'circle',
    badgeBgColor: '#facc15',
    badgeTextColor: '#0f172a',
    explanationBgColor: '#0f172a',
    explanationTextColor: '#fef08a',
    slideTransition: 'pop' as SlideTransitionStyle,
    videoProgressBarColor: '#facc15',
  },
  stealthCarbon: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#ef4444',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#18181b',
    explanationTextColor: '#fecaca',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#ef4444',
  },
  auroraBorealis: {
    timerStyle: 'neonRing',
    badgeBgColor: '#2dd4bf',
    badgeTextColor: '#061522',
    explanationBgColor: '#071a26',
    explanationTextColor: '#ccfbf1',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#2dd4bf',
  },
  goldenQuizShow: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#fbbf24',
    badgeTextColor: '#2e0914',
    explanationBgColor: '#2b0912',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#fbbf24',
  },
  pastelDream: {
    timerStyle: 'circle',
    badgeBgColor: '#a855f7',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#3b0764',
    explanationTextColor: '#f3e8ff',
    slideTransition: 'fade',
    videoProgressBarColor: '#a855f7',
  },
  samuraiInk: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#dc2626',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#1c1917',
    explanationTextColor: '#fecaca',
    slideTransition: 'slideLeft',
    videoProgressBarColor: '#dc2626',
  },
  podcastStudio: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#f59e0b',
    badgeTextColor: '#1c1208',
    explanationBgColor: '#1c140e',
    explanationTextColor: '#fef3c7',
    slideTransition: 'fade',
    videoProgressBarColor: '#f59e0b',
  },
  documentaryNoir: {
    timerStyle: 'channelBox',
    badgeBgColor: '#d97706',
    badgeTextColor: '#0f172a',
    explanationBgColor: '#0f1318',
    explanationTextColor: '#fde68a',
    slideTransition: 'shutterSplit',
    videoProgressBarColor: '#d97706',
  },
  lateNightBroadcast: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#eab308',
    badgeTextColor: '#0a142e',
    explanationBgColor: '#0a132b',
    explanationTextColor: '#e0f2fe',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#38bdf8',
  },
  atlasGeography: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#d4af37',
    badgeTextColor: '#071426',
    explanationBgColor: '#08182e',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#d4af37',
  },
  futureObservatory: {
    timerStyle: 'neonRing',
    badgeBgColor: '#2dd4bf',
    badgeTextColor: '#041418',
    explanationBgColor: '#061a20',
    explanationTextColor: '#ccfbf1',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#2dd4bf',
  },
  marathonGrandArena: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#facc15',
    badgeTextColor: '#091538',
    explanationBgColor: '#091538',
    explanationTextColor: '#fef9c3',
    slideTransition: 'whipPanBlur',
    videoProgressBarColor: '#facc15',
  },
  obsidianRoyal: {
    timerStyle: 'neonRing',
    badgeBgColor: '#38bdf8',
    badgeTextColor: '#061028',
    explanationBgColor: '#081430',
    explanationTextColor: '#e0f2fe',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#38bdf8',
  },
  rubyVelvet: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#f59e0b',
    badgeTextColor: '#2a0610',
    explanationBgColor: '#2d0611',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#fb7185',
  },
  cyberGoldHud: {
    timerStyle: 'neonRing',
    badgeBgColor: '#facc15',
    badgeTextColor: '#090d16',
    explanationBgColor: '#0b1220',
    explanationTextColor: '#fef08a',
    slideTransition: 'glitchFlash',
    videoProgressBarColor: '#facc15',
  },
  desertCrescent: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#e0a96d',
    badgeTextColor: '#0a1917',
    explanationBgColor: '#0e2420',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#e0a96d',
  },
  papyrusScroll: {
    timerStyle: 'channelBox',
    badgeBgColor: '#92400e',
    badgeTextColor: '#fef3c7',
    explanationBgColor: '#fffbeb',
    explanationTextColor: '#451a03',
    slideTransition: 'fade',
    videoProgressBarColor: '#b45309',
  },
  midnightCobalt: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#facc15',
    badgeTextColor: '#081438',
    explanationBgColor: '#071436',
    explanationTextColor: '#f8fafc',
    slideTransition: 'shutterSplit',
    videoProgressBarColor: '#60a5fa',
  },
  emeraldMosque: {
    timerStyle: 'hexBadge',
    badgeBgColor: '#d4af37',
    badgeTextColor: '#042117',
    explanationBgColor: '#05261b',
    explanationTextColor: '#fef3c7',
    slideTransition: 'wipeGold',
    videoProgressBarColor: '#d4af37',
  },
  volcanicMagma: {
    timerStyle: 'neonRing',
    badgeBgColor: '#f97316',
    badgeTextColor: '#1a0602',
    explanationBgColor: '#230a04',
    explanationTextColor: '#ffedd5',
    slideTransition: 'zoomPunch',
    videoProgressBarColor: '#f97316',
  },
  neonSynthWave: {
    timerStyle: 'neonRing',
    badgeBgColor: '#ec4899',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#1a062e',
    explanationTextColor: '#fae8ff',
    slideTransition: 'glitchFlash',
    videoProgressBarColor: '#22d3ee',
  },
  forestSage: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#15803d',
    badgeTextColor: '#FFFFFF',
    explanationBgColor: '#ffffff',
    explanationTextColor: '#14532d',
    slideTransition: 'fade',
    videoProgressBarColor: '#16a34a',
  },
  ivoryEditorial: {
    timerStyle: 'channelBox',
    badgeBgColor: '#1e293b',
    badgeTextColor: '#faf8f4',
    explanationBgColor: '#ffffff',
    explanationTextColor: '#0f172a',
    slideTransition: 'fade',
    videoProgressBarColor: '#0f172a',
  },
  championsNight: {
    timerStyle: 'pillCountdown',
    badgeBgColor: '#38bdf8',
    badgeTextColor: '#04102b',
    explanationBgColor: '#07173b',
    explanationTextColor: '#e0f2fe',
    slideTransition: 'whipPanBlur',
    videoProgressBarColor: '#38bdf8',
  },
  lavenderStudio: {
    timerStyle: 'circle',
    badgeBgColor: '#a78bfa',
    badgeTextColor: '#110b2e',
    explanationBgColor: '#17123d',
    explanationTextColor: '#ede9fe',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#a78bfa',
  },
  candyPop3D: {
    timerStyle: 'circle',
    badgeBgColor: '#facc15',
    badgeTextColor: '#4c0519',
    explanationBgColor: '#4a0d38',
    explanationTextColor: '#fdf2f8',
    slideTransition: 'zoomPunch',
    videoProgressBarColor: '#facc15',
  },
  quantumPhysics: {
    timerStyle: 'neonRing',
    badgeBgColor: '#06b6d4',
    badgeTextColor: '#031520',
    explanationBgColor: '#062030',
    explanationTextColor: '#cffafe',
    slideTransition: 'zoomFade',
    videoProgressBarColor: '#22d3ee',
  },
  noirCinema16x9: {
    timerStyle: 'channelBox',
    badgeBgColor: '#f59e0b',
    badgeTextColor: '#140f0a',
    explanationBgColor: '#14110f',
    explanationTextColor: '#fef3c7',
    slideTransition: 'shutterSplit',
    videoProgressBarColor: '#f59e0b',
  },
};

export function applyStudioThemePreset(
  current: TemplateSettings,
  presetId: PresetId
): TemplateSettings {
  const raw = applyStudioThemePresetInternal(current, presetId);
  const extras = THEME_LAYER_DEFAULTS[presetId];
  const merged = extras
    ? {
        ...raw,
        ...extras,
        slideTransition:
          extras.slideTransition && (extras.slideTransition as string) === 'pop'
            ? 'zoomFade'
            : extras.slideTransition || raw.slideTransition || 'fade',
      }
    : raw;
  return {
    ...merged,
    freeLayoutMode: false,
    // Keep the user's channel logo, handle, name, and avatar setup intact across themes
    brandLogoDataUrl: current.brandLogoDataUrl,
    brandLogoName: current.brandLogoName,
    brandHandleText: current.brandHandleText,
    brandChannelName: current.brandChannelName,
    showChannelName: current.showChannelName,
    brandAccentColor: current.brandAccentColor,
    brandLogoPosition: current.brandLogoPosition,
    brandLogoX: current.brandLogoX,
    brandLogoY: current.brandLogoY,
    brandLogoSize: current.brandLogoSize,
    brandLogoAnim: current.brandLogoAnim,
    brandOpacity: current.brandOpacity,
  };
}

export function resetThemeToPresetOriginal(
  current: TemplateSettings,
  preserveBrandIdentity = true
): TemplateSettings {
  const base: TemplateSettings = preserveBrandIdentity
    ? {
        ...DEFAULT_TEMPLATE,
        aspectRatio: current.aspectRatio,
        brandLogoDataUrl: current.brandLogoDataUrl,
        brandLogoName: current.brandLogoName,
        brandHandleText: current.brandHandleText,
        brandChannelName: current.brandChannelName,
        showChannelName: current.showChannelName,
        brandAccentColor: current.brandAccentColor,
        brandLogoPosition: current.brandLogoPosition,
        brandLogoX: current.brandLogoX,
        brandLogoY: current.brandLogoY,
        brandLogoSize: current.brandLogoSize,
        brandLogoAnim: current.brandLogoAnim,
        brandOpacity: current.brandOpacity,
        presenterEnabled: current.presenterEnabled,
        presenterStyle: current.presenterStyle,
        clawatarModelId: current.clawatarModelId,
        clawatarCustomModelUrl: current.clawatarCustomModelUrl,
        clawatarCustomModelName: current.clawatarCustomModelName,
        avatarMotionMode: current.avatarMotionMode,
        avatarManualState: current.avatarManualState,
        avatarAutoBehaviors: current.avatarAutoBehaviors,
      }
    : { ...DEFAULT_TEMPLATE, aspectRatio: current.aspectRatio };
  return applyStudioThemePreset(base, current.presetId);
}

export function applyCustomTemplateSettings(
  current: TemplateSettings,
  customTpl: Partial<TemplateSettings>,
  options?: {
    preserveChannelIdentity?: boolean;
    preserveLayoutPositions?: boolean;
  }
): TemplateSettings {
  const preserveIdentity = options?.preserveChannelIdentity ?? true;
  const preserveLayout = options?.preserveLayoutPositions ?? false;
  const next: TemplateSettings = {
    ...current,
    ...customTpl,
  };
  if (preserveIdentity) {
    next.brandLogoDataUrl = current.brandLogoDataUrl;
    next.brandLogoName = current.brandLogoName;
    next.brandHandleText = current.brandHandleText;
    next.brandChannelName = current.brandChannelName;
    next.showChannelName = current.showChannelName;
    next.brandAccentColor = current.brandAccentColor;
    next.brandLogoPosition = current.brandLogoPosition;
    next.brandLogoX = current.brandLogoX;
    next.brandLogoY = current.brandLogoY;
    next.brandLogoSize = current.brandLogoSize;
    next.brandLogoAnim = current.brandLogoAnim;
    next.brandOpacity = current.brandOpacity;
  }
  if (preserveLayout) {
    next.aspectRatio = current.aspectRatio;
    next.questionX = current.questionX;
    next.questionY = current.questionY;
    next.questionWidth = current.questionWidth;
    next.optionsX = current.optionsX;
    next.optionsStartY = current.optionsStartY;
    next.optionsWidth = current.optionsWidth;
    next.timerX = current.timerX;
    next.timerY = current.timerY;
    next.badgeX = current.badgeX;
    next.badgeY = current.badgeY;
    next.explanationX = current.explanationX;
    next.explanationY = current.explanationY;
    next.explanationWidth = current.explanationWidth;
    next.explanationOffsetY = current.explanationOffsetY;
  }
  return next;
}

function applyStudioThemePresetInternal(
  current: TemplateSettings,
  presetId: PresetId
): TemplateSettings {
  if (
    presetId === 'channelSand' ||
    presetId === 'channelNavy' ||
    presetId === 'channelEmerald' ||
    presetId === 'channelMath'
  ) {
    return applyChannelThemePreset(current, presetId);
  }

  if (presetId === 'millionaire') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'millionaire',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'millionaireHex',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#091a4a',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#e5b84b',
      questionBorderWidth: 5,
      questionBorderRadius: 28,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#0b2059',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d4a73a',
      optionLabelTextColor: '#050b24',
      correctColor: '#00B050',
      wrongColor: '#DC2626',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#091a4a',
      timerColor: '#EDD6A2',
      showPrizeLadder: true,
      prizeLadderStyle: current.prizeLadderStyle || 'topStrip',
      prizeLadderTitle: current.prizeLadderTitle || 'الجائزة',
      prizeLadderAmounts:
        current.prizeLadderAmounts && current.prizeLadderAmounts.length > 0
          ? current.prizeLadderAmounts
          : [...DEFAULT_PRIZE_LADDER],
      highlightSpokenOption: true,
    };
  }

  if (presetId === 'tvShowGold') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'tvShowGold',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.25,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1e1b4b',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#facc15',
      questionBorderWidth: 5,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#25215c',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#eab308',
      optionBorderWidth: 4,
      optionLabelBgColor: '#facc15',
      optionLabelTextColor: '#1e1b4b',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#1e1b4b',
      timerColor: '#fde047',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'neonCyber') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'neonCyber',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      boxStyle: 'neon',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.1,
      glowIntensity: 0.85,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#F8FAFC',
      questionBoxColor: '#0b1024',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#22d3ee',
      questionBorderWidth: 4,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#0e142d',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#a855f7',
      optionBorderWidth: 4,
      optionLabelBgColor: '#22d3ee',
      optionLabelTextColor: '#050712',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#0b1024',
      timerColor: '#22d3ee',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'parchmentGold') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'parchmentGold',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Amiri',
      boxStyle: 'inset',
      borderStyle: 'double',
      shadowIntensity: 0.9,
      glowIntensity: 0.1,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#2c1e0f',
      questionBoxColor: '#f7edd4',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#b58428',
      questionBorderWidth: 5,
      optionTextColor: '#2c1e0f',
      optionBoxColor: '#f5e9cb',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#b58428',
      optionBorderWidth: 4,
      optionLabelBgColor: '#b58428',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#15803d',
      wrongColor: '#b91c1c',
      revealStyle: 'dimOthers',
      timerMatchBackground: true,
      timerBgColor: '#ebd7a7',
      timerColor: '#2c1e0f',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'playfulKids') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'playfulKids',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'bevel3d',
      borderStyle: 'solid',
      shadowIntensity: 1.2,
      glowIntensity: 0.25,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#0f172a',
      questionBoxColor: '#fef08a',
      questionBoxOpacity: 1,
      questionBorderColor: '#FFFFFF',
      questionBorderWidth: 6,
      optionTextColor: '#0f172a',
      optionBoxColor: '#ffffff',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 5,
      optionLabelBgColor: '#f59e0b',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#16a34a',
      wrongColor: '#ef4444',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#1d4ed8',
      timerColor: '#FFFFFF',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'royalPurple') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'royalPurple',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'pill3d',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#291059',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#fbbf24',
      questionBorderWidth: 5,
      questionBorderRadius: 48,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#341670',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#f59e0b',
      optionBorderWidth: 4,
      optionBorderRadius: 36,
      optionLabelBgColor: '#fbbf24',
      optionLabelTextColor: '#1e0b40',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#291059',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'arcticCyan') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'arcticCyan',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Tajawal',
      boxStyle: 'glass',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.05,
      glowIntensity: 0.3,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F0F9FF',
      questionBoxColor: '#0c3b5e',
      questionBoxOpacity: 0.85,
      questionBorderColor: '#7dd3fc',
      questionBorderWidth: 4,
      questionBorderRadius: 36,
      optionTextColor: '#F0F9FF',
      optionBoxColor: '#0f466e',
      optionBoxOpacity: 0.84,
      optionBorderColor: '#bae6fd',
      optionBorderWidth: 4,
      optionBorderRadius: 28,
      optionLabelBgColor: '#38bdf8',
      optionLabelTextColor: '#041422',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'scaleCheck',
      timerMatchBackground: true,
      timerBgColor: '#0c3b5e',
      timerColor: '#bae6fd',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'sunsetCinema') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'sunsetCinema',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'broadcastBar',
      borderStyle: 'gradientSunset',
      shadowIntensity: 1.2,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFF7ED',
      questionBoxColor: '#3f1232',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#fb7185',
      questionBorderWidth: 4,
      questionBorderRadius: 30,
      optionTextColor: '#FFF7ED',
      optionBoxColor: '#4c163b',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#f59e0b',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#f97316',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#e11d48',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#3f1232',
      timerColor: '#fed7aa',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'ramadanLantern') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'ramadanLantern',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Amiri',
      boxStyle: 'layeredCard',
      borderStyle: 'dashedGold',
      shadowIntensity: 1.15,
      glowIntensity: 0.25,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#0e2d3b',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#eab308',
      questionBorderWidth: 4,
      questionBorderRadius: 34,
      optionTextColor: '#FEF3C7',
      optionBoxColor: '#133a4b',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#eab308',
      optionLabelTextColor: '#081d26',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#0e2d3b',
      timerColor: '#FDE68A',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'crimsonArena') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'crimsonArena',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'chamfer',
      borderStyle: 'cornerBrackets',
      shadowIntensity: 1.25,
      glowIntensity: 0.4,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#2d0811',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#f43f5e',
      questionBorderWidth: 4,
      questionBorderRadius: 18,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#3a0b16',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#fb7185',
      optionBorderWidth: 4,
      optionBorderRadius: 16,
      optionLabelBgColor: '#f43f5e',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#16a34a',
      wrongColor: '#991b1b',
      revealStyle: 'scaleCheck',
      timerMatchBackground: true,
      timerBgColor: '#2d0811',
      timerColor: '#fecdd3',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'mintEditorial') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'mintEditorial',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Tajawal',
      boxStyle: 'ticket',
      borderStyle: 'solid',
      shadowIntensity: 0.85,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#064e3b',
      questionBoxColor: '#ffffff',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#10b981',
      questionBorderWidth: 4,
      questionBorderRadius: 28,
      optionTextColor: '#064e3b',
      optionBoxColor: '#ffffff',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#34d399',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#10b981',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#059669',
      wrongColor: '#e11d48',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#065f46',
      timerColor: '#064e3b',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'islamicAndalusian') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'islamicAndalusian',
      bgDimOpacity: 0.22,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Amiri',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.3,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#0a2b29',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#eab308',
      questionBorderWidth: 4,
      questionBorderRadius: 34,
      optionTextColor: '#FEF3C7',
      optionBoxColor: '#0e3633',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#eab308',
      optionLabelTextColor: '#081e1c',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#0a2b29',
      timerColor: '#FDE68A',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'cosmicSpace') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'cosmicSpace',
      bgDimOpacity: 0.2,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.2,
      glowIntensity: 0.55,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F8FAFC',
      questionBoxColor: '#0c1538',
      questionBoxOpacity: 0.86,
      questionBorderColor: '#38bdf8',
      questionBorderWidth: 4,
      questionBorderRadius: 34,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#111d4a',
      optionBoxOpacity: 0.86,
      optionBorderColor: '#a855f7',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#38bdf8',
      optionLabelTextColor: '#050b24',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      timerMatchBackground: true,
      timerBgColor: '#0c1538',
      timerColor: '#7dd3fc',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'stadiumArena') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'stadiumArena',
      bgDimOpacity: 0.24,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'chamfer',
      borderStyle: 'cornerBrackets',
      shadowIntensity: 1.25,
      glowIntensity: 0.4,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#091f2c',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#22c55e',
      questionBorderWidth: 4,
      questionBorderRadius: 20,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#0e2b3c',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 4,
      optionBorderRadius: 18,
      optionLabelBgColor: '#22c55e',
      optionLabelTextColor: '#041410',
      correctColor: '#16a34a',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#091f2c',
      timerColor: '#86efac',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'ancientHistory') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'ancientHistory',
      bgDimOpacity: 0.22,
      bgMotion: 'slowZoom',
      fontFamily: 'Amiri',
      boxStyle: 'inset',
      borderStyle: 'double',
      shadowIntensity: 1.1,
      glowIntensity: 0.15,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#291a0a',
      questionBoxColor: '#f5e7c4',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#a16207',
      questionBorderWidth: 5,
      questionBorderRadius: 28,
      optionTextColor: '#291a0a',
      optionBoxColor: '#f3e2b8',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#a16207',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#a16207',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#15803d',
      wrongColor: '#b91c1c',
      revealStyle: 'dimOthers',
      timerMatchBackground: true,
      timerBgColor: '#3b2814',
      timerColor: '#FEF3C7',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'quizProSignature') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'quizProSignature',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.25,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#062b21',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#00B050',
      questionBorderWidth: 5,
      questionBorderRadius: 34,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#09382b',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#00B050',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#00B050',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#062b21',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'desertMirage') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'desertMirage',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Amiri',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientSunset',
      shadowIntensity: 1.15,
      glowIntensity: 0.25,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#3d190b',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#f59e0b',
      questionBorderWidth: 4,
      questionBorderRadius: 32,
      optionTextColor: '#FFFBEB',
      optionBoxColor: '#4c200e',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#fbbf24',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#f59e0b',
      optionLabelTextColor: '#1c0d06',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#3d190b',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'matrixTerminal') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'matrixTerminal',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Tajawal',
      boxStyle: 'chamfer',
      borderStyle: 'cornerBrackets',
      shadowIntensity: 1.1,
      glowIntensity: 0.75,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#dcfce7',
      questionBoxColor: '#03170b',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#22c55e',
      questionBorderWidth: 4,
      questionBorderRadius: 14,
      optionTextColor: '#dcfce7',
      optionBoxColor: '#052110',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#16a34a',
      optionBorderWidth: 3,
      optionBorderRadius: 12,
      optionLabelBgColor: '#22c55e',
      optionLabelTextColor: '#020d06',
      correctColor: '#22c55e',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#03170b',
      timerColor: '#4ade80',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'tokyoDrift') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'tokyoDrift',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'neon',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.2,
      glowIntensity: 0.85,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1c0933',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#ec4899',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#240b42',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#06b6d4',
      optionBorderWidth: 4,
      optionBorderRadius: 20,
      optionLabelBgColor: '#ec4899',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      timerMatchBackground: true,
      timerBgColor: '#1c0933',
      timerColor: '#22d3ee',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'luxuryMarble') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'luxuryMarble',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Tajawal',
      boxStyle: 'inset',
      borderStyle: 'double',
      shadowIntensity: 0.85,
      glowIntensity: 0.1,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#1e1b18',
      questionBoxColor: '#ffffff',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#c59b27',
      questionBorderWidth: 5,
      questionBorderRadius: 32,
      optionTextColor: '#1e1b18',
      optionBoxColor: '#fcfaf5',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#d4af37',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#c59b27',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#059669',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#f3ebd8',
      timerColor: '#1e1b18',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'oceanAbyss') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'oceanAbyss',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'glass',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.15,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F0FDFA',
      questionBoxColor: '#062c3b',
      questionBoxOpacity: 0.88,
      questionBorderColor: '#06b6d4',
      questionBorderWidth: 4,
      questionBorderRadius: 34,
      optionTextColor: '#F0FDFA',
      optionBoxColor: '#083647',
      optionBoxOpacity: 0.88,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#06b6d4',
      optionLabelTextColor: '#02151e',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#062c3b',
      timerColor: '#67e8f9',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'galacticRose') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'galacticRose',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'pill3d',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.2,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFF1F2',
      questionBoxColor: '#360c2a',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#f472b6',
      questionBorderWidth: 4,
      questionBorderRadius: 44,
      optionTextColor: '#FFF1F2',
      optionBoxColor: '#421034',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#c084fc',
      optionBorderWidth: 4,
      optionBorderRadius: 34,
      optionLabelBgColor: '#f472b6',
      optionLabelTextColor: '#1c0416',
      correctColor: '#10b981',
      wrongColor: '#e11d48',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#360c2a',
      timerColor: '#fbcfe8',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'espressoLounge') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'espressoLounge',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Amiri',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.15,
      glowIntensity: 0.15,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#29150b',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#d97706',
      questionBorderWidth: 4,
      questionBorderRadius: 30,
      optionTextColor: '#FEF3C7',
      optionBoxColor: '#361c0f',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#b45309',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#d97706',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'dimOthers',
      timerMatchBackground: true,
      timerBgColor: '#29150b',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'comicPop') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'comicPop',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'bevel3d',
      borderStyle: 'solid',
      shadowIntensity: 1.35,
      glowIntensity: 0.2,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#0f172a',
      questionBoxColor: '#facc15',
      questionBoxOpacity: 1,
      questionBorderColor: '#FFFFFF',
      questionBorderWidth: 6,
      questionBorderRadius: 26,
      optionTextColor: '#0f172a',
      optionBoxColor: '#ffffff',
      optionBoxOpacity: 1,
      optionBorderColor: '#facc15',
      optionBorderWidth: 5,
      optionBorderRadius: 22,
      optionLabelBgColor: '#ef4444',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#16a34a',
      wrongColor: '#ef4444',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#1e3a8a',
      timerColor: '#facc15',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'stealthCarbon') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'stealthCarbon',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Cairo',
      boxStyle: 'chamfer',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.25,
      glowIntensity: 0.3,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F4F4F5',
      questionBoxColor: '#18181b',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#ef4444',
      questionBorderWidth: 4,
      questionBorderRadius: 16,
      optionTextColor: '#F4F4F5',
      optionBoxColor: '#27272a',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#71717a',
      optionBorderWidth: 4,
      optionBorderRadius: 14,
      optionLabelBgColor: '#ef4444',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#22c55e',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#18181b',
      timerColor: '#fca5a5',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'auroraBorealis') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'auroraBorealis',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Tajawal',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.15,
      glowIntensity: 0.5,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F0FDFA',
      questionBoxColor: '#09242b',
      questionBoxOpacity: 0.88,
      questionBorderColor: '#2dd4bf',
      questionBorderWidth: 4,
      questionBorderRadius: 34,
      optionTextColor: '#F0FDFA',
      optionBoxColor: '#0c2d36',
      optionBoxOpacity: 0.88,
      optionBorderColor: '#818cf8',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelBgColor: '#2dd4bf',
      optionLabelTextColor: '#041418',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      timerMatchBackground: true,
      timerBgColor: '#09242b',
      timerColor: '#99f6e4',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'goldenQuizShow') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'goldenQuizShow',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'broadcastBar',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.25,
      glowIntensity: 0.4,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#360b16',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#fbbf24',
      questionBorderWidth: 5,
      questionBorderRadius: 30,
      optionTextColor: '#FFFBEB',
      optionBoxColor: '#450f1d',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#f59e0b',
      optionBorderWidth: 4,
      optionBorderRadius: 24,
      optionLabelBgColor: '#fbbf24',
      optionLabelTextColor: '#26050d',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#360b16',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'pastelDream') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'pastelDream',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Tajawal',
      boxStyle: 'pill3d',
      borderStyle: 'solid',
      shadowIntensity: 0.85,
      glowIntensity: 0.15,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#3b0764',
      questionBoxColor: '#ffffff',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#c084fc',
      questionBorderWidth: 5,
      questionBorderRadius: 42,
      optionTextColor: '#3b0764',
      optionBoxColor: '#ffffff',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#f472b6',
      optionBorderWidth: 4,
      optionBorderRadius: 30,
      optionLabelBgColor: '#a855f7',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      timerMatchBackground: true,
      timerBgColor: '#f3e8ff',
      timerColor: '#4c1d95',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'samuraiInk') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'samuraiInk',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Cairo',
      boxStyle: 'chamfer',
      borderStyle: 'double',
      shadowIntensity: 1.25,
      glowIntensity: 0.25,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FAFAF9',
      questionBoxColor: '#1c1917',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#dc2626',
      questionBorderWidth: 5,
      questionBorderRadius: 16,
      optionTextColor: '#FAFAF9',
      optionBoxColor: '#292524',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#d4a73a',
      optionBorderWidth: 4,
      optionBorderRadius: 14,
      optionLabelBgColor: '#dc2626',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#16a34a',
      wrongColor: '#991b1b',
      revealStyle: 'redWrongGreenCorrect',
      timerMatchBackground: true,
      timerBgColor: '#1c1917',
      timerColor: '#fecaca',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'darkCinematic') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'darkCinematic',
      bgDimOpacity: 0.05,
      bgMotion: 'slowZoom',
      fontFamily: 'Cairo',
      boxStyle: 'glass',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.35,
      glowIntensity: 0.25,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F8FAFC',
      questionBoxColor: '#0f172a',
      questionBoxOpacity: 0.9,
      questionBorderColor: '#94a3b8',
      questionBorderWidth: 3,
      questionBorderRadius: 24,
      optionTextColor: '#F1F5F9',
      optionBoxColor: '#111827',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#475569',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#e2e8f0',
      optionLabelTextColor: '#0f172a',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      timerStyle: 'pillCountdown',
      timerMatchBackground: true,
      timerBgColor: '#0f172a',
      timerColor: '#f8fafc',
      explanationBgColor: '#090d16',
      explanationTextColor: '#f1f5f9',
      badgeBgColor: '#e2e8f0',
      badgeTextColor: '#0f172a',
      slideTransition: 'fade',
      videoProgressBarColor: '#94a3b8',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'luxuryGold') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'luxuryGold',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.3,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FEF9C3',
      questionBoxColor: '#1a1206',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#d4af37',
      questionBorderWidth: 5,
      questionBorderRadius: 26,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#241908',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#c59b27',
      optionBorderWidth: 4,
      optionBorderRadius: 22,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d4af37',
      optionLabelTextColor: '#1a1206',
      correctColor: '#00B050',
      wrongColor: '#dc2626',
      revealStyle: 'highlightGlow',
      revealConfetti: true,
      timerStyle: 'hexBadge',
      timerMatchBackground: true,
      timerBgColor: '#1a1206',
      timerColor: '#fcd34d',
      explanationBgColor: '#231807',
      explanationTextColor: '#fef3c7',
      badgeBgColor: '#d4af37',
      badgeTextColor: '#1a1206',
      slideTransition: 'wipeGold',
      videoProgressBarColor: '#d4af37',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'scienceLab') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'scienceLab',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Tajawal',
      boxStyle: 'chamfer',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.05,
      glowIntensity: 0.55,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F0F9FF',
      questionBoxColor: '#082038',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#38bdf8',
      questionBorderWidth: 4,
      questionBorderRadius: 22,
      optionTextColor: '#E0F2FE',
      optionBoxColor: '#0b2b4a',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#0ea5e9',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#38bdf8',
      optionLabelTextColor: '#04121f',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      timerStyle: 'circle',
      timerMatchBackground: true,
      timerBgColor: '#082038',
      timerColor: '#7dd3fc',
      explanationBgColor: '#051a2e',
      explanationTextColor: '#bae6fd',
      badgeBgColor: '#0ea5e9',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'zoomFade',
      videoProgressBarColor: '#38bdf8',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'natureEmerald') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'natureEmerald',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Tajawal',
      boxStyle: 'layeredCard',
      borderStyle: 'solid',
      shadowIntensity: 0.95,
      glowIntensity: 0.15,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#ECFDF5',
      questionBoxColor: '#0f2f21',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#4ade80',
      questionBorderWidth: 4,
      questionBorderRadius: 30,
      optionTextColor: '#ECFDF5',
      optionBoxColor: '#143d2b',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#34d399',
      optionBorderWidth: 3,
      optionBorderRadius: 24,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#4ade80',
      optionLabelTextColor: '#052e16',
      correctColor: '#16a34a',
      wrongColor: '#dc2626',
      revealStyle: 'scaleCheck',
      timerStyle: 'circle',
      timerMatchBackground: true,
      timerBgColor: '#0f2f21',
      timerColor: '#a7f3d0',
      explanationBgColor: '#092418',
      explanationTextColor: '#d1fae5',
      badgeBgColor: '#22c55e',
      badgeTextColor: '#052e16',
      slideTransition: 'fade',
      videoProgressBarColor: '#4ade80',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'minimalClean') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'minimalClean',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Tajawal',
      boxStyle: 'minimalOutline',
      borderStyle: 'solid',
      shadowIntensity: 0.45,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#0F172A',
      questionBoxColor: '#FFFFFF',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#0f172a',
      questionBorderWidth: 3,
      questionBorderRadius: 20,
      optionTextColor: '#0F172A',
      optionBoxColor: '#FFFFFF',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#cbd5e1',
      optionBorderWidth: 3,
      optionBorderRadius: 16,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#0f172a',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#16a34a',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      timerStyle: 'circle',
      timerMatchBackground: false,
      timerBgColor: '#0f172a',
      timerColor: '#FFFFFF',
      explanationBgColor: '#0f172a',
      explanationTextColor: '#f8fafc',
      badgeBgColor: '#0f172a',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'fade',
      videoProgressBarColor: '#0f172a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'modernStudio') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'modernStudio',
      bgDimOpacity: 0,
      bgMotion: 'slowZoom',
      fontFamily: 'Cairo',
      boxStyle: 'glass',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.1,
      glowIntensity: 0.3,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1e1b4b',
      questionBoxOpacity: 0.88,
      questionBorderColor: '#818cf8',
      questionBorderWidth: 4,
      questionBorderRadius: 30,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#171936',
      optionBoxOpacity: 0.9,
      optionBorderColor: '#6366f1',
      optionBorderWidth: 3,
      optionBorderRadius: 24,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#6366f1',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      timerStyle: 'pillCountdown',
      timerMatchBackground: true,
      timerBgColor: '#1e1b4b',
      timerColor: '#c7d2fe',
      explanationBgColor: '#131333',
      explanationTextColor: '#e0e7ff',
      badgeBgColor: '#6366f1',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'zoomFade',
      videoProgressBarColor: '#818cf8',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'gamingArena') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'gamingArena',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Cairo',
      boxStyle: 'chamfer',
      borderStyle: 'cornerBrackets',
      shadowIntensity: 1.25,
      glowIntensity: 0.85,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#140929',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#a855f7',
      questionBorderWidth: 5,
      questionBorderRadius: 18,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#1b0d38',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#22d3ee',
      optionBorderWidth: 4,
      optionBorderRadius: 14,
      optionLabelStyle: 'english',
      optionLabelBgColor: '#a855f7',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#22c55e',
      wrongColor: '#f43f5e',
      revealStyle: 'redWrongGreenCorrect',
      revealConfetti: true,
      timerStyle: 'neonRing',
      timerMatchBackground: true,
      timerBgColor: '#140929',
      timerColor: '#22d3ee',
      explanationBgColor: '#1c0a3b',
      explanationTextColor: '#f3e8ff',
      badgeBgColor: '#a855f7',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'slideLeft',
      videoProgressBarColor: '#a855f7',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'techBlue') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'techBlue',
      bgDimOpacity: 0,
      bgMotion: 'particles',
      fontFamily: 'Tajawal',
      boxStyle: 'broadcastBar',
      borderStyle: 'metallicSilver',
      shadowIntensity: 1.1,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F8FAFC',
      questionBoxColor: '#091a3d',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#3b82f6',
      questionBorderWidth: 4,
      questionBorderRadius: 20,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#0d224f',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#60a5fa',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#2563eb',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      timerStyle: 'circle',
      timerMatchBackground: true,
      timerBgColor: '#091a3d',
      timerColor: '#93c5fd',
      explanationBgColor: '#06122c',
      explanationTextColor: '#dbeafe',
      badgeBgColor: '#2563eb',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'slideRight',
      videoProgressBarColor: '#3b82f6',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'bookArchive') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'bookArchive',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Amiri',
      boxStyle: 'ticket',
      borderStyle: 'double',
      shadowIntensity: 0.85,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#1F2937',
      questionBoxColor: '#fffdf7',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#92400e',
      questionBorderWidth: 4,
      questionBorderRadius: 20,
      optionTextColor: '#1F2937',
      optionBoxColor: '#fef9ee',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#b45309',
      optionBorderWidth: 3,
      optionBorderRadius: 16,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#92400e',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#15803d',
      wrongColor: '#b91c1c',
      revealStyle: 'dimOthers',
      timerStyle: 'channelBox',
      timerMatchBackground: false,
      timerBgColor: '#78350f',
      timerColor: '#fef3c7',
      explanationBgColor: '#451a03',
      explanationTextColor: '#fef3c7',
      badgeBgColor: '#92400e',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'fade',
      videoProgressBarColor: '#b45309',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'mysteryVault') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'mysteryVault',
      bgDimOpacity: 0,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'inset',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.35,
      glowIntensity: 0.55,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#F5F3FF',
      questionBoxColor: '#160b24',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#8b5cf6',
      questionBorderWidth: 4,
      questionBorderRadius: 26,
      optionTextColor: '#EDE9FE',
      optionBoxColor: '#1e1033',
      optionBoxOpacity: 0.95,
      optionBorderColor: '#a78bfa',
      optionBorderWidth: 3,
      optionBorderRadius: 22,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#7c3aed',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#e11d48',
      revealStyle: 'highlightGlow',
      timerStyle: 'neonRing',
      timerMatchBackground: true,
      timerBgColor: '#160b24',
      timerColor: '#ddd6fe',
      explanationBgColor: '#140924',
      explanationTextColor: '#ede9fe',
      badgeBgColor: '#7c3aed',
      badgeTextColor: '#FFFFFF',
      slideTransition: 'zoomFade',
      videoProgressBarColor: '#8b5cf6',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'vintageClassic') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'vintageClassic',
      bgDimOpacity: 0.04,
      bgMotion: 'slowZoom',
      fontFamily: 'Amiri',
      boxStyle: 'bevel3d',
      borderStyle: 'dashedGold',
      shadowIntensity: 1.1,
      glowIntensity: 0.15,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#2b1b11',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#d97706',
      questionBorderWidth: 5,
      questionBorderRadius: 24,
      optionTextColor: '#FEF3C7',
      optionBoxColor: '#362216',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#b45309',
      optionBorderWidth: 4,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d97706',
      optionLabelTextColor: '#1c1008',
      correctColor: '#16a34a',
      wrongColor: '#dc2626',
      revealStyle: 'dimOthers',
      timerStyle: 'hexBadge',
      timerMatchBackground: true,
      timerBgColor: '#2b1b11',
      timerColor: '#fde68a',
      explanationBgColor: '#1f130c',
      explanationTextColor: '#fef3c7',
      badgeBgColor: '#d97706',
      badgeTextColor: '#1c1008',
      slideTransition: 'fade',
      videoProgressBarColor: '#d97706',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'podcastStudio') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'podcastStudio',
      bgDimOpacity: 0.24,
      bgMotion: 'slowZoom',
      fontFamily: 'Tajawal',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.2,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#1e1510',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#f59e0b',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#FEF3C7',
      optionBoxColor: '#281c15',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#d97706',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#f59e0b',
      optionLabelTextColor: '#1c1208',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'dimOthers',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#1e1510',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'documentaryNoir') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'documentaryNoir',
      bgDimOpacity: 0.22,
      bgMotion: 'slowZoom',
      fontFamily: 'Amiri',
      boxStyle: 'broadcastBar',
      borderStyle: 'double',
      shadowIntensity: 1.35,
      glowIntensity: 0.15,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#11161d',
      questionBoxOpacity: 0.93,
      questionBorderColor: '#d97706',
      questionBorderWidth: 4,
      questionBorderRadius: 18,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#171d26',
      optionBoxOpacity: 0.93,
      optionBorderColor: '#92400e',
      optionBorderWidth: 3,
      optionBorderRadius: 16,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d97706',
      optionLabelTextColor: '#0f172a',
      correctColor: '#16a34a',
      wrongColor: '#dc2626',
      revealStyle: 'dimOthers',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#11161d',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'lateNightBroadcast') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'lateNightBroadcast',
      bgDimOpacity: 0.2,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'broadcastBar',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.25,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#0b1736',
      questionBoxOpacity: 0.91,
      questionBorderColor: '#eab308',
      questionBorderWidth: 4,
      questionBorderRadius: 22,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#10204a',
      optionBoxOpacity: 0.91,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#eab308',
      optionLabelTextColor: '#0a142e',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'redWrongGreenCorrect',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#0b1736',
      timerColor: '#fde047',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'atlasGeography') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'atlasGeography',
      bgDimOpacity: 0.18,
      bgMotion: 'slowZoom',
      fontFamily: 'Cairo',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.25,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#081b33',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#d4af37',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#0c2544',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#c59b27',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d4af37',
      optionLabelTextColor: '#071426',
      correctColor: '#00B050',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#081b33',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'futureObservatory') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'futureObservatory',
      bgDimOpacity: 0.18,
      bgMotion: 'auroraWaves',
      fontFamily: 'Tajawal',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.2,
      glowIntensity: 0.55,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#F0FDFA',
      questionBoxColor: '#071c24',
      questionBoxOpacity: 0.88,
      questionBorderColor: '#2dd4bf',
      questionBorderWidth: 4,
      questionBorderRadius: 26,
      optionTextColor: '#ECFEFF',
      optionBoxColor: '#0b252e',
      optionBoxOpacity: 0.88,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#2dd4bf',
      optionLabelTextColor: '#041418',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#071c24',
      timerColor: '#99f6e4',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'marathonGrandArena') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'marathonGrandArena',
      bgDimOpacity: 0.16,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'millionaireHex',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.3,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#0b1840',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#facc15',
      questionBorderWidth: 5,
      questionBorderRadius: 26,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#0f2156',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#60a5fa',
      optionBorderWidth: 4,
      optionBorderRadius: 22,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#facc15',
      optionLabelTextColor: '#091538',
      correctColor: '#00B050',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      revealConfetti: true,
      showIqMeter: true,
      iqStartValue: current.iqStartValue || 90,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#0b1840',
      timerColor: '#fef08a',
      showPrizeLadder: true,
      prizeLadderStyle: current.prizeLadderStyle || 'topStrip',
    };
  }

  if (presetId === 'obsidianRoyal') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'obsidianRoyal',
      bgDimOpacity: 0.08,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Cairo',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.25,
      glowIntensity: 0.42,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#0b183a',
      questionBoxOpacity: 0.92,
      questionBorderColor: '#38bdf8',
      questionBorderWidth: 4,
      questionBorderRadius: 26,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#10224f',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#facc15',
      optionBorderWidth: 3,
      optionBorderRadius: 22,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#38bdf8',
      optionLabelTextColor: '#061028',
      correctColor: '#00B050',
      wrongColor: '#ef4444',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#0b183a',
      timerColor: '#e0f2fe',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'rubyVelvet') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'rubyVelvet',
      bgDimOpacity: 0.08,
      bgMotion: 'particles',
      fontFamily: 'El Messiri',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.3,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#3a0715',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#f59e0b',
      questionBorderWidth: 4,
      questionBorderRadius: 26,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#4c0b1d',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#fb7185',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#f59e0b',
      optionLabelTextColor: '#2a0610',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#3a0715',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'cyberGoldHud') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'cyberGoldHud',
      bgDimOpacity: 0.1,
      bgMotion: 'neonTunnel',
      fontFamily: 'IBM Plex Sans Arabic',
      boxStyle: 'chamfer',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.25,
      glowIntensity: 0.55,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#0f172a',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#facc15',
      questionBorderWidth: 4,
      questionBorderRadius: 16,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#131d33',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#22d3ee',
      optionBorderWidth: 3,
      optionBorderRadius: 14,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#facc15',
      optionLabelTextColor: '#090d16',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#0f172a',
      timerColor: '#fef08a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'desertCrescent') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'desertCrescent',
      bgDimOpacity: 0.08,
      bgMotion: 'slowZoom',
      fontFamily: 'Reem Kufi',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.2,
      glowIntensity: 0.3,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#0f2824',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#e0a96d',
      questionBorderWidth: 4,
      questionBorderRadius: 26,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#15342f',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#c88d55',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#e0a96d',
      optionLabelTextColor: '#0a1917',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#0f2824',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'papyrusScroll') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'papyrusScroll',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Aref Ruqaa',
      boxStyle: 'flat',
      borderStyle: 'double',
      shadowIntensity: 0.9,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#3b1806',
      questionBoxColor: '#fff9ec',
      questionBoxOpacity: 0.96,
      questionBorderColor: '#92400e',
      questionBorderWidth: 4,
      questionBorderRadius: 22,
      optionTextColor: '#451a03',
      optionBoxColor: '#fef5e2',
      optionBoxOpacity: 0.96,
      optionBorderColor: '#b45309',
      optionBorderWidth: 3,
      optionBorderRadius: 18,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#92400e',
      optionLabelTextColor: '#fef3c7',
      correctColor: '#15803d',
      wrongColor: '#b91c1c',
      revealStyle: 'redWrongGreenCorrect',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#fff9ec',
      timerColor: '#78350f',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'midnightCobalt') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'midnightCobalt',
      bgDimOpacity: 0.08,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Changa',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.3,
      glowIntensity: 0.4,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#091844',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#facc15',
      questionBorderWidth: 5,
      questionBorderRadius: 24,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#0e2461',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#60a5fa',
      optionBorderWidth: 4,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#facc15',
      optionLabelTextColor: '#081438',
      correctColor: '#00B050',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      revealConfetti: true,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#091844',
      timerColor: '#fef08a',
      showPrizeLadder: true,
      prizeLadderStyle: current.prizeLadderStyle || 'topStrip',
    };
  }

  if (presetId === 'emeraldMosque') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'emeraldMosque',
      bgDimOpacity: 0.1,
      bgMotion: 'particles',
      fontFamily: 'Amiri',
      boxStyle: 'millionaireHex',
      borderStyle: 'double',
      shadowIntensity: 1.2,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFBEB',
      questionBoxColor: '#04291d',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#d4af37',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#063626',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#d4af37',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#d4af37',
      optionLabelTextColor: '#042117',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'highlightGlow',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#04291d',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'volcanicMagma') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'volcanicMagma',
      bgDimOpacity: 0.1,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Lalezar',
      boxStyle: 'chamfer',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.35,
      glowIntensity: 0.52,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#260b04',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#f97316',
      questionBorderWidth: 5,
      questionBorderRadius: 18,
      optionTextColor: '#FFF7ED',
      optionBoxColor: '#361006',
      optionBoxOpacity: 0.92,
      optionBorderColor: '#fb923c',
      optionBorderWidth: 3,
      optionBorderRadius: 16,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#f97316',
      optionLabelTextColor: '#1a0602',
      correctColor: '#22c55e',
      wrongColor: '#dc2626',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#260b04',
      timerColor: '#fed7aa',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'neonSynthWave') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'neonSynthWave',
      bgDimOpacity: 0.1,
      bgMotion: 'neonTunnel',
      fontFamily: 'Rubik',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.3,
      glowIntensity: 0.65,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1d0736',
      questionBoxOpacity: 0.9,
      questionBorderColor: '#ec4899',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#FAF5FF',
      optionBoxColor: '#290b4a',
      optionBoxOpacity: 0.88,
      optionBorderColor: '#22d3ee',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'english',
      optionLabelBgColor: '#ec4899',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#1d0736',
      timerColor: '#f0abfc',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'forestSage') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'forestSage',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Readex Pro',
      boxStyle: 'pill3d',
      borderStyle: 'solid',
      shadowIntensity: 0.85,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#052e16',
      questionBoxColor: '#ffffff',
      questionBoxOpacity: 0.97,
      questionBorderColor: '#16a34a',
      questionBorderWidth: 3,
      questionBorderRadius: 28,
      optionTextColor: '#14532d',
      optionBoxColor: '#f8fcf9',
      optionBoxOpacity: 0.97,
      optionBorderColor: '#4ade80',
      optionBorderWidth: 3,
      optionBorderRadius: 28,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#15803d',
      optionLabelTextColor: '#FFFFFF',
      correctColor: '#00B050',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#ffffff',
      timerColor: '#14532d',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'ivoryEditorial') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'ivoryEditorial',
      bgDimOpacity: 0,
      bgMotion: 'none',
      fontFamily: 'Mada',
      boxStyle: 'flat',
      borderStyle: 'solid',
      shadowIntensity: 0.7,
      glowIntensity: 0,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#0f172a',
      questionBoxColor: '#ffffff',
      questionBoxOpacity: 0.98,
      questionBorderColor: '#1e293b',
      questionBorderWidth: 3,
      questionBorderRadius: 18,
      optionTextColor: '#1e293b',
      optionBoxColor: '#ffffff',
      optionBoxOpacity: 0.98,
      optionBorderColor: '#94a3b8',
      optionBorderWidth: 2,
      optionBorderRadius: 14,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#0f172a',
      optionLabelTextColor: '#faf8f4',
      correctColor: '#00B050',
      wrongColor: '#dc2626',
      revealStyle: 'redWrongGreenCorrect',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#ffffff',
      timerColor: '#0f172a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'championsNight') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'championsNight',
      bgDimOpacity: 0.08,
      bgMotion: 'zoomAndParticles',
      fontFamily: 'Changa',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.3,
      glowIntensity: 0.45,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#07173d',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#38bdf8',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#F8FAFC',
      optionBoxColor: '#0b2257',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#cbd5e1',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#38bdf8',
      optionLabelTextColor: '#04102b',
      correctColor: '#00B050',
      wrongColor: '#ef4444',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#07173d',
      timerColor: '#bae6fd',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'lavenderStudio') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'lavenderStudio',
      bgDimOpacity: 0.08,
      bgMotion: 'auroraWaves',
      fontFamily: 'Almarai',
      boxStyle: 'glass',
      borderStyle: 'solid',
      shadowIntensity: 1.15,
      glowIntensity: 0.35,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#1b1647',
      questionBoxOpacity: 0.9,
      questionBorderColor: '#a78bfa',
      questionBorderWidth: 4,
      questionBorderRadius: 28,
      optionTextColor: '#F5F3FF',
      optionBoxColor: '#231d59',
      optionBoxOpacity: 0.9,
      optionBorderColor: '#c4b5fd',
      optionBorderWidth: 3,
      optionBorderRadius: 24,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#a78bfa',
      optionLabelTextColor: '#110b2e',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'highlightGlow',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#1b1647',
      timerColor: '#ede9fe',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'candyPop3D') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'candyPop3D',
      bgDimOpacity: 0.05,
      bgMotion: 'particles',
      fontFamily: 'Marhey',
      boxStyle: 'bevel3d',
      borderStyle: 'solid',
      shadowIntensity: 1.25,
      glowIntensity: 0.4,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#FFFFFF',
      questionBoxColor: '#4c0d39',
      questionBoxOpacity: 0.94,
      questionBorderColor: '#facc15',
      questionBorderWidth: 5,
      questionBorderRadius: 30,
      optionTextColor: '#FFFFFF',
      optionBoxColor: '#66124d',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#34d399',
      optionBorderWidth: 4,
      optionBorderRadius: 26,
      optionLabelStyle: 'numbers',
      optionLabelBgColor: '#facc15',
      optionLabelTextColor: '#4c0519',
      correctColor: '#22c55e',
      wrongColor: '#fb7185',
      revealStyle: 'scaleCheck',
      revealConfetti: true,
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#4c0d39',
      timerColor: '#fef08a',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'quantumPhysics') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'quantumPhysics',
      bgDimOpacity: 0.08,
      bgMotion: 'auroraWaves',
      fontFamily: 'IBM Plex Sans Arabic',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      shadowIntensity: 1.2,
      glowIntensity: 0.48,
      boxGloss: true,
      enhanceAppearance: true,
      questionTextColor: '#ECFEFF',
      questionBoxColor: '#072233',
      questionBoxOpacity: 0.91,
      questionBorderColor: '#06b6d4',
      questionBorderWidth: 4,
      questionBorderRadius: 24,
      optionTextColor: '#F0F9FF',
      optionBoxColor: '#0a2d42',
      optionBoxOpacity: 0.9,
      optionBorderColor: '#38bdf8',
      optionBorderWidth: 3,
      optionBorderRadius: 20,
      optionLabelStyle: 'english',
      optionLabelBgColor: '#06b6d4',
      optionLabelTextColor: '#031520',
      correctColor: '#10b981',
      wrongColor: '#f43f5e',
      revealStyle: 'scaleCheck',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#072233',
      timerColor: '#a5f3fc',
      showPrizeLadder: false,
    };
  }

  if (presetId === 'noirCinema16x9') {
    return {
      ...current,
      backgroundType: 'preset',
      presetId: 'noirCinema16x9',
      bgDimOpacity: 0.12,
      bgMotion: 'slowZoom',
      fontFamily: 'Noto Kufi Arabic',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      shadowIntensity: 1.3,
      glowIntensity: 0.25,
      boxGloss: false,
      enhanceAppearance: true,
      questionTextColor: '#FEF3C7',
      questionBoxColor: '#181412',
      questionBoxOpacity: 0.95,
      questionBorderColor: '#f59e0b',
      questionBorderWidth: 4,
      questionBorderRadius: 20,
      optionTextColor: '#F5F5F4',
      optionBoxColor: '#211c19',
      optionBoxOpacity: 0.94,
      optionBorderColor: '#d97706',
      optionBorderWidth: 3,
      optionBorderRadius: 16,
      optionLabelStyle: 'arabic',
      optionLabelBgColor: '#f59e0b',
      optionLabelTextColor: '#140f0a',
      correctColor: '#10b981',
      wrongColor: '#ef4444',
      revealStyle: 'redWrongGreenCorrect',
      showExplanationOnReveal: true,
      showVideoProgressBar: true,
      timerMatchBackground: true,
      timerBgColor: '#181412',
      timerColor: '#fde68a',
      showPrizeLadder: false,
    };
  }

  const preset = PRESET_BACKDROPS.find((p) => p.id === presetId);
  return {
    ...current,
    backgroundType: 'preset',
    presetId,
    timerMatchBackground: true,
    timerBgColor: preset?.swatchColor ?? current.timerBgColor,
    timerColor: '#FFFFFF',
  };
}

export function applyThemeBackgroundOnly(
  current: TemplateSettings,
  presetId: PresetId
): TemplateSettings {
  const preset = PRESET_BACKDROPS.find((p) => p.id === presetId);
  return {
    ...current,
    backgroundType: 'preset',
    presetId,
    timerBgColor: current.timerMatchBackground
      ? preset?.swatchColor ?? current.timerBgColor
      : current.timerBgColor,
  };
}

export const DEFAULT_TEMPLATE: TemplateSettings = {
  aspectRatio: '9:16',

  backgroundType: 'preset',
  presetId: 'channelSand',
  solidBgColor: '#0c0c0c',
  bgDimOpacity: 0,

  fontFamily: 'Cairo',
  freeLayoutMode: false,
  themeApplyMode: 'bgOnly',

  showBadge: false,
  badgeX: 50,
  badgeY: 11,
  badgeBorderRadius: 33,
  badgeBgColor: '#d4a73a',
  badgeTextColor: '#000000',

  questionX: 50,
  questionY: 29,
  questionWidth: 78,
  questionHeightPct: 16,
  questionFontSize: 66,
  questionTextAlign: 'center',
  questionTextColor: '#000000',
  questionBoxColor: '#EDD6A2',
  questionBoxOpacity: 1,
  questionBorderColor: '#FFFFFF',
  questionBorderWidth: 5,
  questionBorderRadius: 48,
  questionAnim: 'pop',

  optionsLayout: 'channel2x2',
  optionsX: 50,
  optionsStartY: 51,
  optionsWidth: 94,
  optionsGap: 26,
  optionsColGap: 0,
  optionHeight: 146,
  optionFontSize: 50,
  optionLabelStyle: 'none',
  optionTextColor: '#000000',
  optionBoxColor: '#EDD6A2',
  optionBoxOpacity: 1,
  optionBorderColor: '#FFFFFF',
  optionBorderWidth: 5,
  optionBorderRadius: 32,
  optionLabelBgColor: '#d4a73a',
  optionLabelTextColor: '#000000',
  optionAnim: 'pop',
  optionAppearEffect: 'none',
  optionAppearEffectIntensity: 1,
  optionAppearSfx: 'none',
  optionAppearSfxVolume: 0.45,

  boxGloss: true,
  enhanceAppearance: true,

  timerStyle: 'channelBox',
  timerPlacement: 'aboveOptions',
  timerX: 50,
  timerY: 43,
  timerVisibilityMode: 'afterOptionsBeforeAnswer',
  timerUrgentPulse: true,
  timerUrgentThreshold: 3,
  timerUrgentColor: '#EF4444',
  timerUrgentColorMode: 'instant',
  timerUrgentRushBanner: false,
  timerUrgentRushText: 'الوقت ينفد! 🔥',
  timerUrgentDoubleBeat: false,
  timerUnitSuffix: '',
  timerOpacity: 1,
  timerBorderColor: '',
  timerBorderWidth: -1,
  questionToOptionsGap: 0,
  optionsCenterGap: 24,
  timerColor: '#000000',
  timerBgColor: '#F2E3BA',
  timerMatchBackground: true,
  useTimerVideo: true,

  correctColor: '#00B050',
  wrongColor: '#DC2626',
  revealStyle: 'dimOthers',
  showExplanationOnReveal: false,
  explanationBgColor: '',
  explanationTextColor: '#FFFFFF',
  explanationOffsetY: 0,
  explanationDuration: 0,
  explanationFontFamily: 'inherit',
  explanationFontSize: 30,
  explanationStyle: 'card',
  showSafeGuides: false,
  safeZonePlatform: 'youtube',

  showEndCard: true,
  endCardText: 'شكراً لمشاهدتكم',
  endCtaText: '',
  seamlessLoopBridgeText: 'والسبب وراء الإجابة في بداية الفيديو...',
  autoFitText: false,

  brandLogoAnim: 'pulse',
  brandLogoSize: 108,
  brandLogoPosition: 'topRight',
  brandLogoX: 88,
  brandLogoY: 10,
  brandHandleText: '',
  brandChannelName: '',
  showChannelName: true,
  brandAccentColor: '',
  brandOpacity: 0.92,
  showProgressCounter: false,
  quizProgressStyle: 'dots',
  showAudioWaveform: false,
  waveformStyle: 'bars',
  waveformColor: '',
  waveformPosition: 'bottom',
  showVideoProgressBar: false,
  videoProgressBarColor: '',

  boxStyle: 'flat',
  borderStyle: 'solid',
  shadowIntensity: 1,
  glowIntensity: 0,
  globalScale: 1,
  timerScale: 1,
  badgeScale: 1,
  bgMotion: 'none',
  bgFilter: 'none',
  bgFilterIntensity: 0.85,
  bgFilterTarget: 'background',
  revealConfetti: false,
  revealShockwave: false,
  highlightSpokenOption: true,
  spokenOptionColor: '',
  showIntroHook: false,
  introHookStyle: 'card',
  introBumperSubtitle: 'هل يمكنك حل جميع الأسئلة؟',
  introHookTemplateId: 'smartEnough',
  introHookBadge: '',
  introHookAccentColor: '',
  introHookText: 'اختبر معلوماتك الآن!',
  introHookDuration: 1.2,
  introHookSfx: 'whoosh',
  showEndSubscribeCta: false,
  endCtaStyle: 'likeAndSubscribe',
  endCommentPollText: '',
  dualVoiceEnabled: false,
  secondaryAiVoice: 'Puck',
  showPrizeLadder: false,
  prizeLadderStyle: 'topStrip',
  prizeLadderTitle: 'الجائزة',
  prizeLadderAmounts: [...DEFAULT_PRIZE_LADDER],
  slideTransition: 'fade',
  optionsAppearMode: 'stagger',
  optionTextAlign: 'auto',
  optionsRtlColumns: true,

  presenterEnabled: false,
  presenterStyle: 'stylized3d',
  presenterPlacement: 'bottomCenter',
  midEngagementEveryN: 0,
  midEngagementText: 'لو حلّيت السؤال صح 👍 حط لايك واشترك! 🔔',
  presenterScale: 100,
  presenterX: 50,
  presenterY: 80,
  presenterFrameShape: 'broadcastCard',
  presenterIntroFullscreen: true,
  presenterOutroFullscreen: true,
  presenterStudioMic: true,
  presenterName: 'مذيع الاستوديو',
  presenterMouthY: 31.2,
  presenterTalkIntensity: 70,
  presenterContinuousTalk: true,
  presenterLipSyncMode: 'audioAndReading',
  presenterExpressiveness: 100,
  presenterGender: 'male',
  presenterSkinTone: 'warmWheat',
  presenterHairColor: '#1c1816',
  presenterEyeColor: '#4b2f1c',
  presenterSuitColor: '#14284b',
  presenterTieColor: '#d4a73a',
  presenterBeard: 'trimmed',
  presenterGlasses: false,
  presenterCommands: {
    intro: 'auto',
    readingQuestion: 'auto',
    readingOptions: 'auto',
    thinking: 'auto',
    suspense: 'auto',
    reveal: 'auto',
    outro: 'auto',
  },
  clawatarModelId: 'base_female.vrm',
  clawatarCameraPreset: 'upperBody',
  clawatarExpression: 'auto',
  clawatarDefaultAction: 'auto',
  clawatarYawDeg: 0,
  clawatarScaleZoom: 1,
  clawatarBgMode: 'transparent',
  avatarMotionMode: 'manualThenAuto',
  avatarManualState: 'greeting',
  avatarAutoBehaviors: { ...DEFAULT_AVATAR_AUTO_BEHAVIORS },

  introFlashTeaser: false,
  introFlashHookText: '92% يغلطون في السؤال الأخير! ⚠️',
  showLiveScoreboard: false,
  scoreBoardLabel: 'تحدي الذكاء',
  showDynamicCaptions: false,
  dynamicCaptionStyle: 'pillKaraoke',
  dynamicCaptionY: 85,
  cameraMotionIntensity: 'off',
  splitScreenEnabled: false,
  splitScreenPreset: 'parkourRunner',
  showIqMeter: false,
  iqStartValue: 90,
  urgentTensionMode: false,
  showLiveChatReactions: false,
  wideLayoutMode: 'centered',
  showEndQrCode: false,
  endQrUrl: '',
  endQrLabel: 'امسح للمتابعة والتحدي',
  showDualCaptions: false,
  autoLevelAudio: true,
  roundThemeShift: false,
  roundThemeInterval: 5,
  roundDividerBanner: false,
  questionKaraokeHighlight: false,
  questionKaraokeColor: '#FACC15',
  imageSmartBackdrop: false,
  imageCinematicZoom: false,
  correctRevealSheen: false,
};

export const DEFAULT_TIMING: TimingSettings = {
  autoSyncWithAudio: true,
  audioEndGap: 0.15,
  autoDuckMusic: true,
  bgMusicDuckRatio: 0.22,
  introHold: 0,
  questionReadDelay: 0.75,
  optionStaggerDelay: 0.45,
  thinkingDuration: 5,
  suspenseDuration: 1.6,
  revealHoldDuration: 3.0,
  transitionGap: 0.35,
  escalatingSpeed: false,
  escalatingStepSeconds: 0.5,
  escalatingMinSeconds: 2.0,
  voiceSpeed: 1.0,
};

export const DEFAULT_AUDIO: AudioSettings = {
  questionEnter: {
    sourceType: 'builtin',
    builtinId: 'softPop',
    volume: 0.75,
  },
  optionEnter: {
    sourceType: 'builtin',
    builtinId: 'softPop',
    volume: 0.8,
  },
  countdownTick: {
    sourceType: 'builtin',
    builtinId: 'channelTick',
    volume: 0.65,
  },
  suspense: {
    sourceType: 'builtin',
    builtinId: 'suspenseRiser',
    volume: 0.75,
  },
  correctReveal: {
    sourceType: 'builtin',
    builtinId: 'successFanfare',
    volume: 0.85,
  },
  slideTransition: {
    sourceType: 'builtin',
    builtinId: 'whoosh',
    volume: 0.65,
  },
  narrativeBeat: {
    sourceType: 'builtin',
    builtinId: 'typewriter',
    volume: 0.6,
  },
  explanationReveal: {
    sourceType: 'builtin',
    builtinId: 'magicChime',
    volume: 0.6,
  },
  endCardEnter: {
    sourceType: 'builtin',
    builtinId: 'victoryChord',
    volume: 0.75,
  },
  bgMusic: {
    sourceType: 'builtin',
    builtinId: 'none',
    bgPresetId: 'bgQuizPulse',
    volume: 0.18,
  },
  ambient: {
    id: 'none',
    sourceType: 'builtin',
    volume: 0.34,
    autoDuck: true,
  },
};

export const CHANNEL_SAMPLE_SLIDES: QuestionSlide[] = [
  {
    id: 'channel-slide-1',
    badgeText: 'السؤال 1',
    question: 'كم عدد أركان الإسلام؟',
    options: ['خمسة', 'ثلاثة', 'أربعة', 'ستة'],
    correctIndex: 0,
    explanationText: 'أركان الإسلام خمسة تبدأ بالشهادتين',
  },
  {
    id: 'channel-slide-2',
    badgeText: 'السؤال 2',
    question: 'ما هي أطول سورة في القرآن الكريم؟',
    options: ['آل عمران', 'البقرة', 'النساء', 'المائدة'],
    correctIndex: 1,
    explanationText: 'سورة البقرة أطول سور القرآن بـ 286 آية',
  },
  {
    id: 'channel-slide-3',
    badgeText: 'السؤال 3',
    question: 'في أي شهر يصوم المسلمون؟',
    options: ['شعبان', 'محرم', 'رمضان', 'رجب'],
    correctIndex: 2,
    explanationText: 'شهر رمضان المبارك هو الشهر التاسع في التقويم الهجري',
  },
  {
    id: 'channel-slide-4',
    badgeText: 'السؤال 4',
    question: 'كم عدد سور القرآن الكريم؟',
    options: ['100', '120', '99', '114'],
    correctIndex: 3,
    explanationText: 'عدد سور القرآن الكريم 114 سورة',
  },
];

export const DEFAULT_SLIDES: QuestionSlide[] = CHANNEL_SAMPLE_SLIDES.map((s) => ({
  ...s,
  options: [...s.options] as [string, string, string, string],
}));

export function createUniqueId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`;
}

export function cloneAudioSettings(source: AudioSettings): AudioSettings {
  return {
    questionEnter: { ...(source.questionEnter ?? DEFAULT_AUDIO.questionEnter) },
    optionEnter: { ...(source.optionEnter ?? DEFAULT_AUDIO.optionEnter) },
    countdownTick: { ...(source.countdownTick ?? DEFAULT_AUDIO.countdownTick) },
    suspense: { ...(source.suspense ?? DEFAULT_AUDIO.suspense) },
    correctReveal: { ...(source.correctReveal ?? DEFAULT_AUDIO.correctReveal) },
    slideTransition: { ...(source.slideTransition ?? DEFAULT_AUDIO.slideTransition) },
    narrativeBeat: { ...(source.narrativeBeat ?? DEFAULT_AUDIO.narrativeBeat) },
    explanationReveal: { ...(source.explanationReveal ?? DEFAULT_AUDIO.explanationReveal) },
    endCardEnter: { ...(source.endCardEnter ?? DEFAULT_AUDIO.endCardEnter) },
    bgMusic: { ...(source.bgMusic ?? DEFAULT_AUDIO.bgMusic) },
    ambient: source.ambient
      ? { ...source.ambient }
      : {
          id: 'none',
          sourceType: 'builtin',
          volume: 0.34,
          autoDuck: true,
        },
  };
}

export function cloneDefaultAudio(): AudioSettings {
  return cloneAudioSettings(DEFAULT_AUDIO);
}

export function inferProjectWorkspaceType(
  project?: Partial<QuizProject> | null
): ProjectWorkspaceType {
  const validIds: ProjectWorkspaceType[] = [
    'quiz4',
    'viralTrends',
    'quiz3',
    'trueFalse',
    'clues',
    'versus',
    'math',
    'reminder',
    'stickman',
    'narrative',
  ];
  if (project?.workspaceType && validIds.includes(project.workspaceType)) {
    return project.workspaceType;
  }
  const firstType = project?.slides?.[0]?.slideType;
  if (
    firstType === 'oddOneOut' ||
    firstType === 'emojiPuzzle' ||
    firstType === 'elimination' ||
    firstType === 'higherLower' ||
    firstType === 'tierList' ||
    firstType === 'fakeText' ||
    firstType === 'stroopTest' ||
    firstType === 'memoryFlash' ||
    firstType === 'wouldYouRather' ||
    firstType === 'bracket' ||
    firstType === 'wordCipher' ||
    firstType === 'opticalIllusion' ||
    firstType === 'barRace' ||
    firstType === 'blitzRush' ||
    firstType === 'silhouetteGuess' ||
    firstType === 'connectionLink' ||
    firstType === 'teamBattle'
  ) {
    return 'viralTrends';
  }
  if (firstType === 'multiple3') return 'quiz3';
  if (firstType === 'trueFalse') return 'trueFalse';
  if (firstType === 'clues') return 'clues';
  if (firstType === 'versus') return 'versus';
  if (firstType === 'reminderKaraoke') return 'reminder';
  if (firstType === 'stickmanScene') return 'stickman';
  if (
    firstType === 'storyScene' ||
    firstType === 'topList' ||
    firstType === 'quoteCard' ||
    firstType === 'dialogue'
  ) {
    return 'narrative';
  }
  if (project?.template?.presetId === 'channelMath') {
    return 'math';
  }
  return 'quiz4';
}

export function createStarterSlideForType(
  slideType: SlideType,
  index = 1,
  blank = false
): QuestionSlide {
  const now = Date.now();
  const uid = `${now}-${Math.random().toString(36).slice(2, 6)}`;

  switch (slideType) {
    case 'oddOneOut':
      return {
        id: `slide-${uid}`,
        badgeText: `أوجد المختلف · ${index}`,
        slideType: 'oddOneOut',
        difficulty: 'easy',
        question: blank ? '' : 'أوجد الرمز المختلف قبل انتهاء الوقت! 👀',
        options: blank ? ['🍎', '🍏', '', ''] : ['🍎', '🍏', 'ركّز في اللون جيداً', ''],
        correctIndex: 1,
        explanationText: blank ? '' : 'التفاحة الخضراء 🍏 هي الوحيدة المختلفة وسط الحمراء!',
      };
    case 'emojiPuzzle':
      return {
        id: `slide-${uid}`,
        badgeText: `لغز إيموجي · ${index}`,
        slideType: 'emojiPuzzle',
        difficulty: 'easy',
        question: blank ? '' : 'خمّن الإجابة من الإيموجي خلال 5 ثوانٍ! 🧩',
        options: blank ? ['👑 🦁', 'فئة اللغز', '', ''] : ['👑 🦁 🌅', 'فيلم كرتون عالمي', 'الأسد الملك', ''],
        correctIndex: 2,
        explanationText: blank ? '' : 'الأسد والتاج يرمزان لفيلم الأسد الملك الشهير!',
      };
    case 'elimination':
      return {
        id: `slide-${uid}`,
        badgeText: `إقصاء تدريجي · ${index}`,
        slideType: 'elimination',
        difficulty: 'medium',
        question: blank ? '' : 'أي كوكب يمطر ألماساً حقيقياً في غلافه؟ 💎',
        options: blank
          ? ['الباب الآمن الأول', 'باب فخ 2', 'باب فخ 3', 'باب فخ 4']
          : ['المريخ', 'نبتون', 'عطارد', 'الزهرة'],
        correctIndex: blank ? 0 : 1,
        explanationText: blank ? '' : 'الضغط الهائل في نبتون يحوّل الكربون إلى ألماس!',
      };
    case 'higherLower':
      return {
        id: `slide-${uid}`,
        badgeText: `أعلى أم أقل · ${index}`,
        slideType: 'higherLower',
        difficulty: 'easy',
        question: blank ? '' : 'هل الثاني أعلى أم أقل؟ ⚖️',
        options: blank
          ? ['', '', '', '']
          : ['برج خليفة', '828 متر', 'برج إيفل', '330 متر'],
        correctIndex: 1,
        explanationText: blank ? '' : 'برج إيفل أقل ارتفاعاً من برج خليفة (330 متر).',
      };
    case 'memoryFlash':
      return {
        id: `slide-${uid}`,
        badgeText: `ذاكرة · ${index}`,
        slideType: 'memoryFlash',
        difficulty: 'easy',
        question: blank ? '' : 'احفظ الأماكن! أين كان رمز التاج 👑؟',
        options: blank
          ? ['🦁 🍎 🚗 ⭐ ⚽ 🔥 👑 🎸 🚀', '👑', '7', '']
          : ['🦁 🍎 🚗 ⭐ ⚽ 🔥 👑 🎸 🚀', '👑', '7', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'كان التاج 👑 في الخانة رقم 7!',
      };
    case 'stroopTest':
      return {
        id: `slide-${uid}`,
        badgeText: `ستروب · ${index}`,
        slideType: 'stroopTest',
        difficulty: 'easy',
        question: blank ? '' : 'انطق لون الخط وليس الكلمة! ⏱️',
        options: blank
          ? ['أحمر', 'أزرق', 'اللون هو: أزرق 🔵', '']
          : ['أحمر', 'أزرق', 'اللون هو: أزرق 🔵', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'الدماغ يقرأ الكلمة أسرع من تمييز لون الحبر!',
      };
    case 'wordCipher':
      return {
        id: `slide-${uid}`,
        badgeText: `شفرة الحروف · ${index}`,
        slideType: 'wordCipher',
        difficulty: 'easy',
        question: blank ? '' : 'أكمل الحروف لتعرف الدولة العربية! 🌍',
        options: blank
          ? ['', '', '', '']
          : ['فلسطين', 'دولة عربية تشتهر بالزيتون والمسجد الأقصى', '6 حروف', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'القدس وفلسطين في القلب دائماً 🇵🇸',
      };
    case 'opticalIllusion':
      return {
        id: `slide-${uid}`,
        badgeText: `خداع بصري · ${index}`,
        slideType: 'opticalIllusion',
        difficulty: 'medium',
        question: blank ? '' : 'حدّق في علامة + بالمنتصف 5 ثوانٍ دون أن ترمش! 🌀',
        options: blank
          ? ['حدّق في النقطة (+) دون حركة', '', 'spiral', '']
          : ['هل الدائرة تدور للداخل أم للخارج؟', 'كلاهما وهم: الحلقات ثابتة ودماغك يخدعك!', 'spiral', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'الحلقات تخلق حركة وهمية عبر تباين الزوايا!',
      };
    case 'wouldYouRather':
      return {
        id: `slide-${uid}`,
        badgeText: `لو خيّروك % · ${index}`,
        slideType: 'wouldYouRather',
        difficulty: 'easy',
        question: blank ? '' : 'لو خيّروك الآن.. أيهما تختار؟ 🤔',
        options: blank
          ? ['', '', '50', '']
          : ['أن تقرأ أفكار الجميع 🧠', 'أن تصبح غير مرئي 👻', '64', ''],
        correctIndex: 0,
        explanationText: blank ? '' : '64% فضّلوا قراءة الأفكار مقابل 36% للاختفاء!',
      };
    case 'bracket':
      return {
        id: `slide-${uid}`,
        badgeText: `تصفيات · ${index}`,
        slideType: 'bracket',
        difficulty: 'easy',
        question: blank ? '' : 'بطولة ملك المائدة العربية! من يفوز بالكأس؟ 🏆',
        options: blank
          ? ['', '', '', '']
          : ['شاورما دجاج', 'مندي لحم', 'بيتزا إيطالية', 'كبسة سعودية'],
        correctIndex: blank ? 0 : 3,
        explanationText: blank ? '' : 'الكبسة تتفوق في النهائي! هل توافق أم لك رأي آخر؟',
      };
    case 'barRace':
      return {
        id: `slide-${uid}`,
        badgeText: `سباق أرقام · ${index}`,
        slideType: 'barRace',
        difficulty: 'easy',
        question: blank ? '' : 'أي برج يتصدر ارتفاعاً في العالم بالمتر؟ 📊',
        options: blank
          ? ['عنصر 1 | 100', 'عنصر 2 | 80', 'عنصر 3 | 60', 'عنصر 4 | 40']
          : ['برج خليفة | 828', 'ميرديكا 118 | 679', 'برج شنغهاي | 632', 'برج الساعة مكة | 601'],
        correctIndex: 0,
        explanationText: blank ? '' : 'برج خليفة في دبي يحافظ على الصدارة بارتفاع 828 متراً!',
      };
    case 'tierList':
      return {
        id: `slide-${uid}`,
        badgeText: `تير ليست · ${index}`,
        slideType: 'tierList',
        difficulty: 'easy',
        question: blank ? '' : 'تصنيف أقوى الحيوانات المفترسة (S إلى C) 🏆',
        options: blank
          ? ['المركز الأسطوري S', 'مرتبة A', 'مرتبة B', 'مرتبة C']
          : ['الأسد الملك', 'النمر السيبيري', 'الفهد الصياد', 'الذئب الرمادي'],
        correctIndex: 0,
        explanationText: blank ? '' : 'هل تتفق مع هذا التصنيف أم تغير الترتيب؟',
        sceneDurationSec: 6.5,
      };
    case 'fakeText':
      return {
        id: `slide-${uid}`,
        badgeText: `شات · ${index}`,
        slideType: 'fakeText',
        difficulty: 'easy',
        question: blank ? '' : 'هل اكتشفت التناقض في هذه المحادثة؟ 💬',
        speakerNames: ['الأخ الأكبر', 'طارق'],
        options: blank
          ? ['', '', '', '']
          : [
              'أين كنت الساعة العاشرة مساءً؟ الخزنة مفتوحة!',
              'والله كنت نائماً في غرفتي من الساعة الثامنة ولم أخرج.',
              'غريب.. كيف أطفأت أنوار الصالة الساعة 10:15 إذاً؟!',
              'انتظر.. كيف عرفت أنها أُطفئت 10:15 وأنت مسافر؟! 😱',
            ],
        correctIndex: 0,
        explanationText: blank ? '' : 'كلاهما يراقب المنزل في نفس التوقيت!',
        sceneDurationSec: 7.5,
      };
    case 'blitzRush':
      return {
        id: `slide-${uid}`,
        badgeText: `بليتز ⚡ ${index}`,
        slideType: 'blitzRush',
        difficulty: 'easy',
        question: blank ? '' : 'سرعة بديهة: ما أسرع كوكب يدور حول نفسه في المجموعة الشمسية؟ ⚡',
        options: blank ? ['', '', '', ''] : ['المريخ', 'المشتري', 'الأرض', 'زحل'],
        correctIndex: blank ? 0 : 1,
        explanationText: blank ? '' : 'يدور المشتري دورة كاملة في أقل من 10 ساعات!',
      };
    case 'silhouetteGuess':
      return {
        id: `slide-${uid}`,
        badgeText: `ظل وخريطة 🗺️ ${index}`,
        slideType: 'silhouetteGuess',
        difficulty: 'medium',
        question: blank ? '' : 'من شكل الظل أو الخريطة: ما اسم هذه الدولة/المعلم؟ 🗺️',
        options: blank ? ['', '', '', ''] : ['إيطاليا', 'قارة أوروبا · شكل الحذاء الشهير', '', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'تشتهر خريطة إيطاليا بشكلها الشبيه بالحذاء وسط البحر المتوسط!',
      };
    case 'connectionLink':
      return {
        id: `slide-${uid}`,
        badgeText: `الرابط المشترك 🔗 ${index}`,
        slideType: 'connectionLink',
        difficulty: 'medium',
        question: blank ? '' : 'ما الرابط المشترك الذي يجمع هذه الكلمات الأربع؟ 🔗',
        options: blank
          ? ['', '', '', '']
          : ['بارد', 'أبيض', 'قطب', 'شتاء'],
        correctIndex: 0,
        explanationText: blank ? '' : 'الرابط المشترك: الثلج ❄️',
      };
    case 'teamBattle':
      return {
        id: `slide-${uid}`,
        badgeText: `مبارزة 🟥🟦 ${index}`,
        slideType: 'teamBattle',
        difficulty: 'easy',
        question: blank ? '' : 'تحدي الفريقين: أي الاختراعين ظهر أولاً في التاريخ؟ ⚔️',
        options: blank
          ? ['خيار الأحمر', 'خيار الأزرق', 'الفريق الأحمر', 'الفريق الأزرق']
          : ['المطبعة (غوتنبرغ)', 'المحرك البخاري', 'الفريق الأحمر', 'الفريق الأزرق'],
        correctIndex: 0,
        explanationText: blank ? '' : 'اخترعت مطبعة غوتنبرغ عام 1440م قبل المحرك البخاري بقرون!',
      };
    case 'multiple3':
      return {
        id: `slide-${uid}`,
        badgeText: `السؤال ${index}`,
        slideType: 'multiple3',
        question: blank ? '' : 'ما هي أكبر قارة في العالم من حيث المساحة؟',
        options: blank ? ['', '', '', ''] : ['آسيا', 'أفريقيا', 'أوروبا', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'تغطي قارة آسيا نحو 30% من مساحة اليابسة على الأرض.',
      };
    case 'trueFalse':
      return {
        id: `slide-${uid}`,
        badgeText: `السؤال ${index}`,
        slideType: 'trueFalse',
        question: blank ? '' : 'هل للشمس لون أبيض حقيقي عند رؤيتها من الفضاء؟',
        options: ['صح', 'خطأ', '', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'تبدو صفراء من الأرض بسبب تشتت الضوء في الغلاف الجوي.',
      };
    case 'clues':
      return {
        id: `slide-${uid}`,
        badgeText: `لغز ${index}`,
        slideType: 'clues',
        question: blank ? '' : 'من أنا؟',
        options: blank
          ? ['التلميح الأول', 'التلميح الثاني', 'التلميح الثالث', 'الإجابة الصحيحة']
          : [
              'عاصمة عربية تقع على ضفاف نهر النيل',
              'تُلقب بمدينة الألف مئذنة',
              'تحتضن الأزهر الشريف وبجوارها الأهرامات',
              'القاهرة',
            ],
        correctIndex: 3,
        explanationText: blank ? '' : 'القاهرة أكبر مدينة عربية من حيث عدد السكان.',
      };
    case 'versus':
      return {
        id: `slide-${uid}`,
        badgeText: `مقارنة ${index}`,
        slideType: 'versus',
        question: blank ? '' : 'لو خُيّرت: أيهما تختار؟',
        options: blank
          ? ['الطرف الأول', 'الطرف الثاني', '', '']
          : ['العيش في الجبال الهادئة', 'العيش على شاطئ البحر', '', ''],
        correctIndex: 0,
        explanationText: blank ? '' : 'اكتب اختيارك في التعليقات!',
      };
    case 'reminderKaraoke':
      return {
        id: `slide-${uid}`,
        badgeText: `تذكير ${index}`,
        slideType: 'reminderKaraoke',
        question: blank
          ? ''
          : 'اللَّهُمَّ إِنِّي أَسْأَلُكَ طُمَأْنِينَةً تَسْكُنُ قَلْبِي وَتَيْسِيرًا لِكُلِّ أَمْرِي',
        options: ['', '', '', ''],
        correctIndex: 0,
        explanationSource: blank ? '' : 'دعاء وذكر مبارك',
        explanationText: blank
          ? ''
          : 'ردّد هذا الدعاء بيقين، فما خاب قلبٌ فوض أمره إلى الله.',
        reminderMood: 'dawnMist',
        sceneDurationSec: 7.5,
      };
    case 'stickmanScene':
      return {
        id: `slide-${uid}`,
        badgeText: `المشهد ${index}`,
        slideType: 'stickmanScene',
        question: blank
          ? ''
          : 'هل لاحظت يوماً لماذا نتذكّر المواقف المحرجة قبل النوم فجأة؟',
        options: blank
          ? ['', '', '', '']
          : [
              'الدماغ يراجع الملفات العاطفية ليلاً',
              'الهدوء يزيل المشتتات فيظهر التوتر الدفين',
              'تنفس ببطء وذكّر نفسك أن الجميع ينسى!',
              '',
            ],
        correctIndex: 0,
        explanationText: blank ? '' : 'دماغك يحاول حمايتك من تكرار الخطأ فقط!',
        sceneAction: 'question',
        sceneActorStyle: 'stickman',
        sceneDurationSec: 6.8,
      };
    case 'topList':
      return {
        id: `slide-${uid}`,
        badgeText: `توب ${index}`,
        slideType: 'topList',
        question: blank ? '' : 'أقوى 4 عادات تصنع فرقاً كبيراً في يومك',
        options: blank
          ? ['', '', '', '']
          : ['الاستيقاظ الباكر', 'القراءة اليومية', 'المشي 30 دقيقة', 'تنظيم الأولويات'],
        correctIndex: 0,
        explanationText: blank ? '' : 'أي عادة تلتزم بها يومياً؟',
        sceneDurationSec: 6.5,
      };
    case 'quoteCard':
      return {
        id: `slide-${uid}`,
        badgeText: `حكمة ${index}`,
        slideType: 'quoteCard',
        question: blank ? '' : 'من لم يتعلّم من صغره لم يتقدّم في كبره.',
        options: blank ? ['', '', '', ''] : ['حكمة عربية مأثورة', '', '', ''],
        correctIndex: 0,
        explanationText: blank ? '' : '',
        sceneDurationSec: 6,
      };
    case 'dialogue':
      return {
        id: `slide-${uid}`,
        badgeText: `حوار ${index}`,
        slideType: 'dialogue',
        question: blank ? '' : 'حوار سريع حول سر النجاح الحقيقي',
        speakerNames: ['المذيع', 'الخبير'],
        options: blank
          ? ['', '', '', '']
          : [
              'ما السر الأول للاستمرار رغم الصعوبات؟',
              'الالتزام بخطوة صغيرة يومياً دون انقطاع.',
              'وهل يكفي الحماس وحده؟',
              'الحماس يبدأ الرحلة، والعادة تُكملها.',
            ],
        correctIndex: 0,
        explanationText: blank ? '' : '',
        sceneDurationSec: 7,
      };
    case 'storyScene':
      return {
        id: `slide-${uid}`,
        badgeText: `المشهد ${index}`,
        slideType: 'storyScene',
        question: blank ? '' : 'اكتشاف مذهل لم ينتبه له أحد في أعماق المحيط الهادئ',
        options: blank
          ? ['', '', '', '']
          : [
              'رصد العلماء أصواتاً غامضة على عمق 11 كيلومتراً',
              'كائنات مضيئة تعيش دون ضوء الشمس نهائياً',
              'سبحان من أبدع هذا العالم الخفي!',
              '',
            ],
        correctIndex: 0,
        explanationText: blank ? '' : 'أكثر من 80% من المحيطات ما زال غير مستكشف.',
        sceneDurationSec: 6.5,
      };
    case 'multiple':
    default:
      return {
        id: `slide-${uid}`,
        badgeText: `السؤال ${index}`,
        slideType: 'multiple',
        question: blank ? '' : 'اكتب نص السؤال الجديد هنا',
        options: blank ? ['', '', '', ''] : ['الجواب الصحيح', 'خيار خاطئ 1', 'خيار خاطئ 2', 'خيار خاطئ 3'],
        correctIndex: 0,
        explanationText: '',
        explanationSource: '',
      };
  }
}

export function createStarterSlideForWorkspace(
  workspaceType: ProjectWorkspaceType,
  index = 1,
  blank = false,
  preferredSlideType?: SlideType
): QuestionSlide {
  const now = Date.now();
  const uid = `${now}-${Math.random().toString(36).slice(2, 6)}`;

  if (preferredSlideType) {
    return createStarterSlideForType(preferredSlideType, index, blank);
  }

  switch (workspaceType) {
    case 'viralTrends':
      return createStarterSlideForType('oddOneOut', index, blank);
    case 'quiz3':
      return createStarterSlideForType('multiple3', index, blank);
    case 'trueFalse':
      return createStarterSlideForType('trueFalse', index, blank);
    case 'clues':
      return createStarterSlideForType('clues', index, blank);
    case 'versus':
      return createStarterSlideForType('versus', index, blank);
    case 'math':
      return {
        id: `slide-${uid}`,
        badgeText: `مسألة ${index}`,
        slideType: 'multiple',
        question: blank ? '' : 'احسب قيمة المقدار: $$\\sqrt{144} + 3^2 = ?$$',
        options: blank ? ['', '', '', ''] : ['21', '18', '24', '15'],
        correctIndex: 0,
        explanationText: blank ? '' : 'جذر 144 يساوي 12، و3 تربيع يساوي 9، والمجموع 21.',
      };
    case 'reminder':
      return createStarterSlideForType('reminderKaraoke', index, blank);
    case 'stickman':
      return createStarterSlideForType('stickmanScene', index, blank);
    case 'narrative':
      return createStarterSlideForType('storyScene', index, blank);
    case 'quiz4':
    default:
      return createStarterSlideForType('multiple', index, blank);
  }
}

export function createDefaultProject(): QuizProject {
  return {
    id: createUniqueId('proj'),
    name: 'مشروع شورتس القناة',
    workspaceType: 'quiz4',
    schemaVersion: 9,
    preferredAiVoice: 'Kore',
    slides: DEFAULT_SLIDES.map((s, idx) => ({
      ...s,
      id: createUniqueId(`slide-${idx + 1}`),
      options: [...s.options] as [string, string, string, string],
    })),
    template: {
      ...DEFAULT_TEMPLATE,
      prizeLadderAmounts: [...(DEFAULT_TEMPLATE.prizeLadderAmounts ?? DEFAULT_PRIZE_LADDER)],
      presenterCommands: DEFAULT_TEMPLATE.presenterCommands
        ? { ...DEFAULT_TEMPLATE.presenterCommands }
        : undefined,
      avatarAutoBehaviors: DEFAULT_TEMPLATE.avatarAutoBehaviors
        ? { ...DEFAULT_TEMPLATE.avatarAutoBehaviors }
        : undefined,
    },
    timing: { ...DEFAULT_TIMING },
    audio: cloneDefaultAudio(),
    updatedAt: 0,
  };
}

export function createBlankNewProject(
  name = 'مشروع جديد',
  workspaceType: ProjectWorkspaceType = 'quiz4'
): QuizProject {
  return createWorkspaceProject(workspaceType, name, true);
}

export function createWorkspaceProject(
  workspaceType: ProjectWorkspaceType,
  customName?: string,
  blankSlide = false,
  overrideSlideType?: SlideType
): QuizProject {
  const now = Date.now();
  const uidSuffix = Math.random().toString(36).slice(2, 6);
  const meta = WORKSPACE_TYPES.find((w) => w.id === workspaceType) ?? WORKSPACE_TYPES[0];
  const gameMeta = overrideSlideType
    ? VIRAL_GAME_OPTIONS.find((g) => g.id === overrideSlideType)
    : undefined;
  const defaultName = customName?.trim() || gameMeta?.projectTitle || `${meta.label}`;

  let template: TemplateSettings = { ...DEFAULT_TEMPLATE };
  let timing: TimingSettings = { ...DEFAULT_TIMING };
  const audio: AudioSettings = cloneDefaultAudio();
  let preferredAiVoice: QuizProject['preferredAiVoice'] = 'Kore';

  if (workspaceType === 'math') {
    template = applyChannelThemePreset(template, 'channelMath');
  } else if (workspaceType === 'reminder') {
    template = {
      ...applyStudioThemePreset(template, 'islamicAndalusian'),
      fontFamily: 'Amiri',
      presenterEnabled: false,
      showIntroHook: false,
      showVideoProgressBar: true,
      showEndSubscribeCta: true,
      endCtaStyle: 'likeAndSubscribe',
      slideTransition: 'fade',
    };
    timing = {
      ...timing,
      autoSyncWithAudio: true,
      revealHoldDuration: 2.0,
    };
    audio.bgMusic = {
      sourceType: 'builtin',
      builtinId: 'none',
      bgPresetId: 'bgIslamicCalm',
      volume: 0.22,
    };
    audio.optionEnter = { sourceType: 'builtin', builtinId: 'none', volume: 0.4 };
    audio.countdownTick = { sourceType: 'builtin', builtinId: 'none', volume: 0.3 };
    audio.suspense = { sourceType: 'builtin', builtinId: 'none', volume: 0.3 };
    preferredAiVoice = 'Zephyr';
  } else if (workspaceType === 'stickman' || workspaceType === 'narrative') {
    template = {
      ...template,
      presenterEnabled: false,
      showIntroHook: false,
    };
    timing = {
      ...timing,
      autoSyncWithAudio: true,
    };
    if (workspaceType === 'stickman') {
      preferredAiVoice = 'Puck';
    }
  }

  const starterSlide = createStarterSlideForWorkspace(
    workspaceType,
    1,
    blankSlide,
    overrideSlideType
  );

  return {
    id: createUniqueId('proj'),
    name: defaultName,
    workspaceType,
    primaryGameType:
      workspaceType === 'viralTrends'
        ? overrideSlideType ?? starterSlide.slideType
        : undefined,
    schemaVersion: 9,
    preferredAiVoice,
    slides: [starterSlide],
    template: {
      ...template,
      prizeLadderAmounts: [...(template.prizeLadderAmounts ?? DEFAULT_PRIZE_LADDER)],
      presenterCommands: template.presenterCommands
        ? { ...template.presenterCommands }
        : undefined,
      avatarAutoBehaviors: template.avatarAutoBehaviors
        ? { ...template.avatarAutoBehaviors }
        : undefined,
    },
    timing,
    audio,
    updatedAt: now,
  };
}

export interface SlideSchedule {
  slideIndex: number;
  startTime: number;
  endTime: number;
  duration: number;
  thinkingDuration: number;
  tQuestionStart: number;
  tOptionStarts: [number, number, number, number];
  tThinkingStart: number;
  tTimerExitStart: number;
  tSuspenseStart: number;
  tRevealStart: number;
  tEngagementStart?: number;
  engagementDuration?: number;
}

export const END_CARD_DURATION = 2.0;

export function getEffectiveThinkingDuration(
  timing: TimingSettings,
  slideIndex: number,
  slide?: Pick<QuestionSlide, 'thinkingDuration'>
): number {
  const customSlideDur = Number(slide?.thinkingDuration);
  if (Number.isFinite(customSlideDur) && customSlideDur > 0) {
    return Math.max(1, Math.min(60, Math.round(customSlideDur * 100) / 100));
  }
  const base = Math.max(0, timing?.thinkingDuration ?? 5);
  if (base <= 0 || !timing?.escalatingSpeed || slideIndex <= 0) {
    return base;
  }
  const step = Math.max(0.25, Math.min(3, timing.escalatingStepSeconds ?? 0.5));
  const floor = Math.max(1.0, Math.min(base, timing.escalatingMinSeconds ?? 2.0));
  const computed = Math.max(floor, base - slideIndex * step);
  return Math.round(computed * 100) / 100;
}

export function getEndCardDuration(
  template?: Pick<
    TemplateSettings,
    'showEndCard' | 'endCardAudio' | 'presenterEnabled' | 'presenterOutroFullscreen'
  >,
  timing?: Pick<TimingSettings, 'autoSyncWithAudio' | 'audioEndGap'>
): number {
  if (!template?.showEndCard) return 0;
  const baseDur =
    template.presenterEnabled && template.presenterOutroFullscreen !== false ? 2.6 : END_CARD_DURATION;
  const auto = timing?.autoSyncWithAudio ?? true;
  const audioDur = template.endCardAudio?.duration ?? 0;
  if (auto && audioDur > 0) {
    const gap = Math.max(0, timing?.audioEndGap ?? 0.15);
    return Math.max(baseDur, audioDur + gap + 0.15);
  }
  return baseDur;
}

export function getVoiceSpeedRate(timing?: Pick<TimingSettings, 'voiceSpeed'>): number {
  const raw = Number(timing?.voiceSpeed);
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  return Math.max(0.75, Math.min(1.35, Math.round(raw * 100) / 100));
}

export function getActiveExportSlides(slides: QuestionSlide[]): QuestionSlide[] {
  if (!Array.isArray(slides)) return [];
  return slides.filter((s) => !s?.disabled);
}

export const DEFAULT_ENGAGEMENT_CTA_TEXT = 'لو حلّيت السؤال صح 👍 حط لايك واشترك! 🔔';

export interface ResolvedEngagementCta {
  active: boolean;
  text: string;
  audioClip?: SlideAudioClip;
  durationSec: number;
  source: 'slide' | 'template' | 'none';
}

export function resolveSlideEngagementCta(
  slide: QuestionSlide | undefined,
  slideIndex: number,
  totalSlides: number,
  template?: Pick<
    TemplateSettings,
    'midEngagementEveryN' | 'midEngagementText' | 'midEngagementAudio'
  >
): ResolvedEngagementCta {
  const slideText = (slide?.engagementCtaText || '').trim();
  const slideClip = slide?.voiceover?.engagement?.dataUrl
    ? slide.voiceover.engagement
    : undefined;

  if (slideText || slideClip) {
    const customDur = Number(slide?.engagementCtaDuration);
    return {
      active: true,
      text: slideText || (template?.midEngagementText || '').trim() || DEFAULT_ENGAGEMENT_CTA_TEXT,
      audioClip: slideClip,
      durationSec: Number.isFinite(customDur) && customDur >= 1.2 ? Math.min(12, customDur) : 2.4,
      source: 'slide',
    };
  }

  const interval = Math.max(0, Math.round(template?.midEngagementEveryN ?? 0));
  const hasNextSlide = totalSlides > 1 && slideIndex < totalSlides - 1;
  if (interval >= 1 && hasNextSlide && (slideIndex + 1) % interval === 0) {
    const tplClip = template?.midEngagementAudio?.dataUrl ? template.midEngagementAudio : undefined;
    const tplText = (template?.midEngagementText || '').trim() || DEFAULT_ENGAGEMENT_CTA_TEXT;
    return {
      active: true,
      text: tplText,
      audioClip: tplClip,
      durationSec: 2.4,
      source: 'template',
    };
  }

  return {
    active: false,
    text: '',
    durationSec: 0,
    source: 'none',
  };
}

export function computeSlideSchedule(
  slide: QuestionSlide,
  slideIndex: number,
  startTime: number,
  timing: TimingSettings,
  audio: AudioSettings,
  template?: Pick<
    TemplateSettings,
    'optionsAppearMode' | 'midEngagementEveryN' | 'midEngagementText' | 'midEngagementAudio'
  >,
  totalSlides = 1
): SlideSchedule {
  const auto = timing?.autoSyncWithAudio ?? true;
  const gap = Math.max(0, timing?.audioEndGap ?? 0.15);
  const voiceRate = getVoiceSpeedRate(timing);
  const scaleVoiceDur = (dur?: number) => (dur && dur > 0 ? dur / voiceRate : 0);
  const engagement = resolveSlideEngagementCta(slide, slideIndex, totalSlides, template);
  const engAudioScaled = scaleVoiceDur(engagement.audioClip?.duration ?? 0);
  const engDur = engagement.active
    ? auto && engAudioScaled > 0
      ? Math.max(1.6, engAudioScaled + gap)
      : Math.max(1.6, engagement.durationSec)
    : 0;

  if (isNarrativeSlideType(slide?.slideType)) {
    const tQuestionStart = Math.max(0, timing?.introHold ?? 0);
    const slideQDur = scaleVoiceDur(slide?.voiceover?.question?.duration ?? 0);
    const slideExpDur = scaleVoiceDur(slide?.voiceover?.explanation?.duration ?? 0);
    const optClips = [0, 1, 2, 3].map((idx) =>
      scaleVoiceDur(slide?.voiceover?.options?.[idx]?.duration ?? 0)
    );
    const hasDialogueOptAudio = slide?.slideType === 'dialogue' && optClips.some((d) => d > 0);
    const wordCount = (slide?.explanationText || slide?.question || '').trim().split(/\s+/).filter(Boolean).length;
    const estimatedSec = Math.max(4.5, Math.min(16, wordCount / 2.2 + 1.4));
    const preferredSec =
      typeof slide?.sceneDurationSec === 'number' && slide.sceneDurationSec > 1
        ? slide.sceneDurationSec
        : estimatedSec;

    if (hasDialogueOptAudio) {
      let cursor = tQuestionStart + (slideQDur > 0 ? slideQDur + gap : 0.25);
      const lineStarts: [number, number, number, number] = [cursor, cursor, cursor, cursor];
      for (let idx = 0; idx < 4; idx++) {
        lineStarts[idx] = cursor;
        const hasText = Boolean((slide?.options?.[idx] || '').trim());
        const d = optClips[idx] > 0 ? optClips[idx] : hasText ? 1.8 : 0;
        if (d > 0) {
          cursor += d + gap;
        }
      }
      const tailSec = slideExpDur > 0 ? slideExpDur + gap + 0.25 : 0.5;
      const measuredDur = Math.max(3.2, cursor - tQuestionStart + tailSec);
      const contentDur = auto ? measuredDur : Math.max(3.2, preferredSec);
      const baseDur = tQuestionStart + contentDur;
      const totalDur = baseDur + engDur;
      return {
        slideIndex,
        startTime,
        endTime: startTime + totalDur,
        duration: totalDur,
        thinkingDuration: 0,
        tQuestionStart,
        tOptionStarts: lineStarts,
        tThinkingStart: baseDur,
        tTimerExitStart: baseDur,
        tSuspenseStart: baseDur,
        tRevealStart: baseDur,
        ...(engagement.active
          ? { tEngagementStart: baseDur, engagementDuration: engDur }
          : {}),
      };
    }

    const spokenDur = slideQDur > 0 ? slideQDur + (slideExpDur > 0 ? slideExpDur + 0.15 : 0) : 0;
    const contentDur =
      auto && spokenDur > 0 ? Math.max(2.8, spokenDur + gap) : Math.max(2.8, preferredSec);
    const stepSpan = contentDur / 4;
    const tOpts: [number, number, number, number] = [
      tQuestionStart + stepSpan * 0.35,
      tQuestionStart + stepSpan * 1.15,
      tQuestionStart + stepSpan * 2.05,
      tQuestionStart + stepSpan * 2.95,
    ];
    const baseDur = tQuestionStart + contentDur;
    const totalDur = baseDur + engDur;
    return {
      slideIndex,
      startTime,
      endTime: startTime + totalDur,
      duration: totalDur,
      thinkingDuration: 0,
      tQuestionStart,
      tOptionStarts: tOpts,
      tThinkingStart: baseDur,
      tTimerExitStart: baseDur,
      tSuspenseStart: baseDur,
      tRevealStart: baseDur,
      ...(engagement.active
        ? { tEngagementStart: baseDur, engagementDuration: engDur }
        : {}),
    };
  }

  const isBlitz = slide?.slideType === 'blitzRush';
  const tQuestionStart = Math.max(0, isBlitz ? Math.min(timing?.introHold ?? 0, 0.1) : timing?.introHold ?? 0);

  const qSlot = audio?.questionEnter;
  const globalQDur =
    qSlot?.sourceType === 'custom' && qSlot.customDataUrl ? qSlot.duration ?? 0 : 0;
  const slideQDur = scaleVoiceDur(slide?.voiceover?.question?.duration ?? 0);
  const qDur = slideQDur > 0 ? slideQDur : globalQDur;
  const baseQDelay = isBlitz
    ? Math.min(0.45, Math.max(0.2, timing?.questionReadDelay ?? 0.45))
    : Math.max(0.2, timing?.questionReadDelay ?? 0.75);
  const qDelay = auto && qDur > 0 ? Math.max(0.35, qDur + gap) : baseQDelay;

  const tOpt0 = tQuestionStart + qDelay;

  const optSlot = audio?.optionEnter;
  const globalOptDur =
    optSlot?.sourceType === 'custom' && optSlot.customDataUrl ? optSlot.duration ?? 0 : 0;

  const optionCount =
    slide?.slideType === 'oddOneOut' ||
    slide?.slideType === 'emojiPuzzle' ||
    slide?.slideType === 'stroopTest' ||
    slide?.slideType === 'memoryFlash' ||
    slide?.slideType === 'wordCipher' ||
    slide?.slideType === 'opticalIllusion' ||
    slide?.slideType === 'silhouetteGuess'
      ? 1
      : slide?.slideType === 'trueFalse' ||
          slide?.slideType === 'versus' ||
          slide?.slideType === 'higherLower' ||
          slide?.slideType === 'wouldYouRather' ||
          slide?.slideType === 'teamBattle'
        ? 2
        : slide?.slideType === 'clues' || slide?.slideType === 'multiple3'
          ? 3
          : 4;
  const appearMode = template?.optionsAppearMode || 'stagger';
  const defaultStagger = isBlitz
    ? Math.min(0.22, Math.max(0.15, timing?.optionStaggerDelay ?? 0.22))
    : Math.max(0.15, timing?.optionStaggerDelay ?? 0.45);
  const tOptions: number[] = [tOpt0];
  let lastOptDuration = defaultStagger;

  const getOptStep = (idx: number): number => {
    const slideOptDur = scaleVoiceDur(slide?.voiceover?.options?.[idx]?.duration ?? 0);
    const optDur = slideOptDur > 0 ? slideOptDur : globalOptDur;
    return auto && optDur > 0 ? Math.max(0.25, optDur + gap) : defaultStagger;
  };

  if (appearMode === 'allAtOnce') {
    let maxStep = defaultStagger;
    for (let i = 0; i < optionCount; i++) {
      tOptions[i] = tOpt0;
      const s = getOptStep(i);
      if (s > maxStep) maxStep = s;
    }
    lastOptDuration = maxStep;
  } else if (appearMode === 'rowByRow' && optionCount >= 3) {
    const row0Step = Math.max(getOptStep(0), getOptStep(1));
    tOptions[0] = tOpt0;
    tOptions[1] = tOpt0;
    tOptions[2] = tOpt0 + row0Step;
    if (optionCount === 4) {
      const row1Step = Math.max(getOptStep(2), getOptStep(3));
      tOptions[3] = tOpt0 + row0Step;
      lastOptDuration = row1Step;
    } else {
      lastOptDuration = getOptStep(2);
    }
  } else {
    for (let i = 0; i < optionCount; i++) {
      const step = getOptStep(i);
      if (i < optionCount - 1) {
        tOptions.push(tOptions[i] + step);
      } else {
        lastOptDuration = step;
      }
    }
  }

  while (tOptions.length < 4) {
    tOptions.push(tOptions[tOptions.length - 1]);
  }

  const hasExplicitSlideTimer =
    typeof slide?.thinkingDuration === 'number' &&
    Number.isFinite(slide.thinkingDuration) &&
    slide.thinkingDuration > 0;
  const rawThinkingDur = getEffectiveThinkingDuration(timing, slideIndex, slide);
  const thinkingDur = isBlitz && !hasExplicitSlideTimer ? Math.min(rawThinkingDur, 3.0) : rawThinkingDur;
  const tThinkingStart = tOptions[optionCount - 1] + lastOptDuration;
  const tTimerExitStart = tThinkingStart + thinkingDur;
  const tSuspenseStart = tTimerExitStart;

  const susSlot = audio?.suspense;
  const customSusDur =
    susSlot?.sourceType === 'custom' && susSlot.customDataUrl ? susSlot.duration ?? 0 : 0;
  const configuredSus = isBlitz
    ? Math.min(0.8, Math.max(0, timing?.suspenseDuration ?? 0.8))
    : Math.max(0, timing?.suspenseDuration ?? 1.6);
  const suspenseDur =
    auto && customSusDur > 0 && configuredSus > 0
      ? Math.max(configuredSus, customSusDur + 0.05)
      : configuredSus;

  const tRevealStart = tSuspenseStart + suspenseDur;

  const revealSlot = audio?.correctReveal;
  const globalAnsDur =
    revealSlot?.sourceType === 'custom' && revealSlot.customDataUrl ? revealSlot.duration ?? 0 : 0;
  const slideAnsDur = scaleVoiceDur(slide?.voiceover?.answer?.duration ?? 0);
  const slideExpDur = scaleVoiceDur(slide?.voiceover?.explanation?.duration ?? 0);
  const ansDur = slideAnsDur > 0 ? slideAnsDur : globalAnsDur;
  const combinedRevealAudioDur =
    ansDur > 0 && slideExpDur > 0
      ? ansDur + 0.15 + slideExpDur
      : Math.max(ansDur, slideExpDur > 0 ? 0.45 + slideExpDur : 0);

  const baseRevealHold = isBlitz
    ? Math.min(1.8, Math.max(0.5, timing?.revealHoldDuration ?? 1.8))
    : Math.max(0.5, timing?.revealHoldDuration ?? 3.0);
  const revealHold =
    auto && combinedRevealAudioDur > 0
      ? Math.max(baseRevealHold, combinedRevealAudioDur + gap)
      : baseRevealHold;

  const baseDuration = tRevealStart + revealHold;
  const duration = baseDuration + engDur;

  return {
    slideIndex,
    startTime,
    endTime: startTime + duration,
    duration,
    thinkingDuration: thinkingDur,
    tQuestionStart,
    tOptionStarts: [tOptions[0], tOptions[1], tOptions[2], tOptions[3]],
    tThinkingStart,
    tTimerExitStart,
    tSuspenseStart,
    tRevealStart,
    ...(engagement.active
      ? { tEngagementStart: baseDuration, engagementDuration: engDur }
      : {}),
  };
}

export function getIntroHookDuration(
  template?: Pick<
    TemplateSettings,
    'showIntroHook' | 'introHookStyle' | 'introHookDuration' | 'introHookAudio' | 'hiddenLayers'
  >,
  timing?: Pick<TimingSettings, 'autoSyncWithAudio' | 'audioEndGap'>
): number {
  if (!template?.showIntroHook || template?.hiddenLayers?.introHook) return 0;
  if (template.introHookStyle === 'instantViral') return 0;
  const rawDur = Number(template.introHookDuration ?? 1.2);
  const baseDur = Math.max(0.5, Math.min(30.0, Number.isFinite(rawDur) ? rawDur : 1.2));
  const auto = timing?.autoSyncWithAudio ?? true;
  const audioDur = template.introHookAudio?.duration ?? 0;
  if (auto && audioDur > 0) {
    const gap = Math.max(0, timing?.audioEndGap ?? 0.15);
    return Math.max(baseDur, audioDur + gap);
  }
  return baseDur;
}

export function computeProjectTimeline(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template?: TemplateSettings
): SlideSchedule[] {
  const schedules: SlideSchedule[] = [];
  let cursor = getIntroHookDuration(template, timing);
  const gap = Math.max(0, timing?.transitionGap ?? 0.35);
  for (let i = 0; i < slides.length; i++) {
    const sched = computeSlideSchedule(slides[i], i, cursor, timing, audio, template, slides.length);
    schedules.push(sched);
    cursor = sched.endTime + (i < slides.length - 1 ? gap : 0);
  }
  return schedules;
}

export function getSlidesContentDuration(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template?: TemplateSettings
): number {
  const schedules = computeProjectTimeline(slides, timing, audio, template);
  if (schedules.length === 0) return 0;
  return schedules[schedules.length - 1].endTime;
}

export function getTotalDuration(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template?: TemplateSettings
): number {
  const contentDur = getSlidesContentDuration(slides, timing, audio, template);
  if (contentDur <= 0) return 0;
  return contentDur + getEndCardDuration(template, timing);
}

export interface ChannelStarterKit {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  accentColor: string;
  presetId: PresetId;
  templatePatch: Partial<TemplateSettings>;
  timingPatch: Partial<TimingSettings>;
}

export const CHANNEL_STARTER_KITS: ChannelStarterKit[] = [
  {
    id: 'islamicHeritage',
    title: 'هوية القناة الإسلامية التراثية',
    subtitle: 'خط أميري، كابشن أنيق، مؤقت كلاسيكي ومدة تفكير مريحة',
    emoji: '🕌',
    accentColor: '#eab308',
    presetId: 'islamicAndalusian',
    templatePatch: {
      fontFamily: 'Amiri',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientGold',
      timerStyle: 'hexBadge',
      showProgressCounter: true,
      showEndSubscribeCta: true,
      endCardText: 'بارك الله فيكم.. شاركونا نتيجتكم في التعليقات',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'cleanGlass',
      dynamicCaptionY: 85,
      revealConfetti: false,
    },
    timingPatch: {
      thinkingDuration: 5,
      suspenseDuration: 1.5,
      revealHoldDuration: 3.2,
    },
  },
  {
    id: 'fastViralChallenge',
    title: 'تحدي شورتس سريع وحماسي',
    subtitle: 'نيون، مؤقت يتسارع، كابشن أصفر بارز ومذيع تفاعلي',
    emoji: '⚡',
    accentColor: '#22d3ee',
    presetId: 'neonCyber',
    templatePatch: {
      fontFamily: 'Cairo',
      boxStyle: 'neon',
      borderStyle: 'gradientNeon',
      timerStyle: 'neonRing',
      showProgressCounter: true,
      showLiveScoreboard: true,
      scoreBoardLabel: 'تحدي الثواني',
      showIntroHook: true,
      introHookStyle: 'card',
      introHookText: '90% يخطئون في السؤال الأخير! 🔥',
      introFlashTeaser: false,
      introFlashHookText: '90% يخطئون في السؤال الأخير! 🔥',
      showVideoProgressBar: true,
      videoProgressBarColor: '#22d3ee',
      showEndSubscribeCta: true,
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 84,
      cameraMotionIntensity: 'subtle',
      revealConfetti: true,
      presenterEnabled: true,
      presenterPlacement: 'bottomCenter',
      presenterScale: 88,
    },
    timingPatch: {
      thinkingDuration: 4,
      escalatingSpeed: false,
      escalatingStepSeconds: 0.5,
      escalatingMinSeconds: 2,
      suspenseDuration: 1.1,
      revealHoldDuration: 2.6,
    },
  },
  {
    id: 'mathBoardAcademy',
    title: 'أكاديمية الرياضيات والألغاز',
    subtitle: 'سبورة خضراء، كابشن كاريوكي، إبراز الخيار وتوضيح الحل',
    emoji: '🧮',
    accentColor: '#EDD6A2',
    presetId: 'channelMath',
    templatePatch: {
      fontFamily: 'Cairo',
      timerStyle: 'circle',
      showExplanationOnReveal: true,
      showProgressCounter: true,
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'pillKaraoke',
      dynamicCaptionY: 86,
      showEndSubscribeCta: true,
      endCardText: 'اكتب نتيجتك من 4 في التعليقات!',
    },
    timingPatch: {
      thinkingDuration: 6,
      suspenseDuration: 1.2,
      revealHoldDuration: 3.8,
    },
  },
  {
    id: 'millionaireShow',
    title: 'برنامج المسابقات الذهبي',
    subtitle: 'سلم جوائز، بطاقات سداسية، مؤقت ذهبي وتشويق تلفزيوني',
    emoji: '💎',
    accentColor: '#facc15',
    presetId: 'millionaire',
    templatePatch: {
      fontFamily: 'Cairo',
      showPrizeLadder: true,
      prizeLadderStyle: 'topStrip',
      timerStyle: 'pillCountdown',
      highlightSpokenOption: true,
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'pillKaraoke',
      dynamicCaptionY: 86,
      revealConfetti: true,
      showEndSubscribeCta: true,
    },
    timingPatch: {
      thinkingDuration: 5,
      suspenseDuration: 2.0,
      revealHoldDuration: 3.2,
    },
  },
  {
    id: 'oddOneOutTrend',
    title: 'قالب ترند أوجد المختلف 👀',
    subtitle: 'نفق نيون متحرك، كابشن تيك توك، هوك بصري خاطف ومؤقت سريع',
    emoji: '👀',
    accentColor: '#38bdf8',
    presetId: 'neonCyber',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'neonTunnel',
      boxStyle: 'neon',
      borderStyle: 'gradientNeon',
      timerStyle: 'neonRing',
      showIntroHook: true,
      introHookStyle: 'card',
      introHookText: 'لديك 5 ثوانٍ لتجد المختلف! 👀🔥',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 85,
      showProgressCounter: true,
      cameraMotionIntensity: 'subtle',
      revealShockwave: true,
      showEndSubscribeCta: true,
      endCtaStyle: 'commentChallenge',
      endCardText: 'كم ثانية استغرقت؟ اكتب في التعليقات! 👇',
    },
    timingPatch: {
      thinkingDuration: 5,
      suspenseDuration: 0.9,
      revealHoldDuration: 2.6,
    },
  },
  {
    id: 'tierEscalation3Levels',
    title: 'تحدي 3 مستويات (سهل ← 1% مستحيل) 🧗',
    subtitle: 'أورورا سينمائية، عداد مستويات واضح وتسريع تدريجي مع ارتفاع الصعوبة',
    emoji: '🧗',
    accentColor: '#f59e0b',
    presetId: 'auroraBorealis',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'auroraWaves',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      timerStyle: 'pillCountdown',
      showLiveScoreboard: true,
      scoreBoardLabel: 'تحدي الـ 1%',
      showProgressCounter: true,
      quizProgressStyle: 'segments',
      showIntroHook: true,
      introHookStyle: 'card',
      introHookText: 'المستوى الثالث يجاوبه 1% فقط! 🤯',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 85,
      revealConfetti: true,
      cameraMotionIntensity: 'energetic',
      showEndSubscribeCta: true,
      endCtaStyle: 'commentChallenge',
      endCardText: 'هل وصلت للمستوى الثالث أم خسرت؟ 👇',
    },
    timingPatch: {
      thinkingDuration: 5,
      escalatingSpeed: false,
      escalatingStepSeconds: 0.8,
      escalatingMinSeconds: 2.5,
      suspenseDuration: 1.2,
      revealHoldDuration: 2.8,
    },
  },
  {
    id: 'eliminationDoors',
    title: 'قالب الأبواب والإقصاء التدريجي 🚪',
    subtitle: 'خلفية كرة مرتدة ساحرة للعين، إقصاء مثير ونتيجة خضراء متفجرة',
    emoji: '🚪',
    accentColor: '#10b981',
    presetId: 'gamingArena',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'bouncingBallLoop',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientNeon',
      timerStyle: 'channelBox',
      revealStyle: 'redWrongGreenCorrect',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 85,
      revealConfetti: true,
      revealShockwave: true,
      showProgressCounter: true,
      cameraMotionIntensity: 'subtle',
      showEndSubscribeCta: true,
      endCtaStyle: 'seamlessLoop',
    },
    timingPatch: {
      thinkingDuration: 6,
      suspenseDuration: 1.2,
      revealHoldDuration: 2.8,
    },
  },
  {
    id: 'fakeChatDrama',
    title: 'محادثات شات ودراما (Fake Text) 💬',
    subtitle: 'تصميم غامق حديث للرسائل المتتابعة + كابشن فيرال + لوب تلقائي',
    emoji: '💬',
    accentColor: '#38bdf8',
    presetId: 'auroraBorealis',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'auroraWaves',
      boxStyle: 'glass',
      borderStyle: 'gradientNeon',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 86,
      showEndSubscribeCta: true,
      endCtaStyle: 'commentChallenge',
      endCardText: 'ما ردة فعلك لو وصلك هذا المسج؟ 👇',
    },
    timingPatch: {
      thinkingDuration: 4,
      suspenseDuration: 0.8,
      revealHoldDuration: 2.4,
    },
  },
  {
    id: 'brainGamesViral',
    title: 'ألعاب العقل (ذاكرة + ستروب + خداع) 🧠',
    subtitle: 'تركيز عالٍ + خلفية نفق نيون + مؤقت سريع لمضاعفة الإعادة فوق 120%',
    emoji: '🧠',
    accentColor: '#a855f7',
    presetId: 'neonCyber',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'neonTunnel',
      boxStyle: 'bevel3d',
      borderStyle: 'gradientGold',
      timerStyle: 'pillCountdown',
      showIntroHook: true,
      introHookStyle: 'card',
      introHookText: '95% يفشلون من أول محاولة! 🧠🔥',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 85,
      revealShockwave: true,
      showEndSubscribeCta: true,
      endCtaStyle: 'seamlessLoop',
    },
    timingPatch: {
      thinkingDuration: 5,
      suspenseDuration: 0.9,
      revealHoldDuration: 2.5,
    },
  },
  {
    id: 'wouldYouRatherVs',
    title: 'لو خيّروك % + بطولة الكأس ⚖️',
    subtitle: 'نسب تصويت مثيرة للجدل + ألوان عالية التباين + دعوة للنقاش بالتعليقات',
    emoji: '⚖️',
    accentColor: '#ec4899',
    presetId: 'gamingArena',
    templatePatch: {
      fontFamily: 'Cairo',
      bgMotion: 'bouncingBallLoop',
      boxStyle: 'layeredCard',
      borderStyle: 'gradientNeon',
      timerStyle: 'neonRing',
      showDynamicCaptions: false,
      dynamicCaptionStyle: 'viralPop',
      dynamicCaptionY: 85,
      revealConfetti: true,
      showEndSubscribeCta: true,
      endCtaStyle: 'commentChallenge',
      endCardText: 'أيهما اخترت؟ اكتب رقمك بالتعليقات 👇',
    },
    timingPatch: {
      thinkingDuration: 5,
      suspenseDuration: 0.9,
      revealHoldDuration: 2.6,
    },
  },
];

export function applyChannelStarterKit(project: QuizProject, kitId: string): QuizProject {
  const kit = CHANNEL_STARTER_KITS.find((k) => k.id === kitId);
  if (!kit) return project;
  const themed = applyStudioThemePreset(project.template, kit.presetId);
  return {
    ...project,
    template: {
      ...themed,
      ...kit.templatePatch,
    },
    timing: {
      ...project.timing,
      ...kit.timingPatch,
    },
    updatedAt: Date.now(),
  };
}

export interface HookTemplatePreset {
  id: string;
  title: string;
  badge: string;
  emoji: string;
  hookText: string;
  sfxId: BuiltInSfxId;
  sfxLabel: string;
  duration: number;
  accentColor: string;
  flashTeaser?: boolean;
  flashText?: string;
}

export const HOOK_TEMPLATES: HookTemplatePreset[] = [
  {
    id: 'smartEnough',
    title: 'هل أنت ذكي بما يكفي؟',
    badge: 'اختبار ذكاء 🧠',
    emoji: '🧠',
    hookText: 'هل أنت ذكي بما يكفي؟ اختبر نفسك الآن!',
    sfxId: 'impactBoom',
    sfxLabel: 'ضربة سينمائية 💥',
    duration: 1.8,
    accentColor: '#f59e0b',
  },
  {
    id: 'tenSeconds',
    title: 'تحدي الـ 10 ثواني',
    badge: 'تحدي السرعة ⚡',
    emoji: '⚡',
    hookText: 'تحدي الـ 10 ثواني: كم سؤال بتلحق تحل؟',
    sfxId: 'countdownAlarm',
    sfxLabel: 'صفارة تحدي 🚨',
    duration: 1.8,
    accentColor: '#22d3ee',
  },
  {
    id: 'ninetyPercentFail',
    title: '90% يخطئون بالأخير',
    badge: 'تحذير ⚠️',
    emoji: '🤯',
    hookText: '90% يخطئون في السؤال الأخير.. هل تنجح؟',
    sfxId: 'suspenseRiser',
    sfxLabel: 'تصاعد تشويقي ⏳',
    duration: 2.1,
    accentColor: '#ef4444',
    flashTeaser: true,
    flashText: '90% يخطئون في السؤال الأخير! ⚠️',
  },
  {
    id: 'geniusOnly',
    title: 'للعباقرة فقط',
    badge: 'مستوى عبقري 🔥',
    emoji: '🔥',
    hookText: 'تحدي العباقرة فقط: أثبت ذكاءك الآن!',
    sfxId: 'arcadeLevelUp',
    sfxLabel: 'انطلاقة حماسية 🎮',
    duration: 1.8,
    accentColor: '#a855f7',
  },
  {
    id: 'cultureCheck',
    title: 'اختبر ثقافتك',
    badge: 'معلومة وتحدي ✨',
    emoji: '✨',
    hookText: 'اختبر ثقافتك في ثوانٍ.. كم نقطة تجمع؟',
    sfxId: 'mysterySparkle',
    sfxLabel: 'وميض تشويق ✨',
    duration: 1.8,
    accentColor: '#10b981',
  },
  {
    id: 'mindBlowing',
    title: 'توقف ثانية!',
    badge: 'معلومة نادرة 👀',
    emoji: '👀',
    hookText: 'توقف ثانية! هل تعرف الإجابة الصحيحة؟',
    sfxId: 'glitchSnap',
    sfxLabel: 'صدمة سريعة ⚡',
    duration: 1.6,
    accentColor: '#ec4899',
  },
  {
    id: 'islamicChallenge',
    title: 'تحدي إسلامي',
    badge: 'نور ومعرفة 🕌',
    emoji: '🕌',
    hookText: 'اختبر معلوماتك الدينية في هذا التحدي!',
    sfxId: 'chime',
    sfxLabel: 'رنة هادئة 🔔',
    duration: 2.0,
    accentColor: '#eab308',
  },
  {
    id: 'legendScore',
    title: 'تحدي الأبطال',
    badge: 'تحدي الأسطورة 🏆',
    emoji: '🏆',
    hookText: 'إذا أجبت على كل الأسئلة صح فأنت أسطورة!',
    sfxId: 'successFanfare',
    sfxLabel: 'نغمة انتصار 🏆',
    duration: 2.0,
    accentColor: '#00B050',
  },
  {
    id: 'scoreBaitChallenge',
    title: 'تحدي الدرجة بالتعليقات',
    badge: 'كم من 10 جبت؟ 💬',
    emoji: '🎯',
    hookText: 'كم من 10 بتجيب؟ اكتب نتيجتك في التعليقات بصراحة!',
    sfxId: 'fanfareBrass',
    sfxLabel: 'بوق تحدي 🎺',
    duration: 2.0,
    accentColor: '#38bdf8',
    flashTeaser: true,
    flashText: 'اكتب درجتك الحقيقية بالتعليقات! 👇',
  },
];

export interface StoryLineSchedule {
  lineIndex: number;
  speakerId: string;
  startTime: number;
  endTime: number;
  duration: number;
}

export interface StorySceneSchedule {
  sceneIndex: number;
  startTime: number;
  endTime: number;
  duration: number;
  titleHold: number;
  lines: StoryLineSchedule[];
}

export function estimateArabicReadingSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.3, Math.min(8.5, 1.15 + words * 0.36));
}

export function computeStoryLineDuration(
  line: StoryDialogueLine,
  timing?: Pick<TimingSettings, 'autoSyncWithAudio' | 'audioEndGap'>,
  storySettings?: Partial<StoryCinemaSettings>
): number {
  const auto = timing?.autoSyncWithAudio ?? true;
  const gap = Math.max(0.05, storySettings?.lineGap ?? timing?.audioEndGap ?? 0.2);
  const clipDur = line.voiceClip?.dataUrl ? line.voiceClip.duration ?? 0 : 0;
  if (auto && clipDur > 0.1) {
    return Math.max(0.7, clipDur + gap);
  }
  const explicit = Number(line.durationSec);
  if (Number.isFinite(explicit) && explicit >= 0.8) {
    return explicit;
  }
  return estimateArabicReadingSec(line.text || '');
}

export function computeStoryTimeline(
  scenes: StoryScene[] | undefined,
  timing: TimingSettings,
  storySettings?: Partial<StoryCinemaSettings>,
  template?: TemplateSettings
): StorySceneSchedule[] {
  const list = Array.isArray(scenes) ? scenes : [];
  const schedules: StorySceneSchedule[] = [];
  let cursor = getIntroHookDuration(template, timing);
  const sceneGap = Math.max(0, timing?.transitionGap ?? 0.35);
  const titleHold = Math.max(0, Math.min(2.0, storySettings?.sceneTitleHold ?? 0.35));

  for (let sIdx = 0; sIdx < list.length; sIdx++) {
    const scene = list[sIdx];
    const sceneStart = cursor;
    const lineSchedules: StoryLineSchedule[] = [];
    let lineCursor = sceneStart + titleHold;
    const lines = Array.isArray(scene.lines) ? scene.lines : [];

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx];
      const dur = computeStoryLineDuration(line, timing, storySettings);
      lineSchedules.push({
        lineIndex: lIdx,
        speakerId: line.speakerId || 'wise_narrator',
        startTime: lineCursor,
        endTime: lineCursor + dur,
        duration: dur,
      });
      lineCursor += dur;
    }

    if (lineSchedules.length === 0) {
      lineCursor += 2.5;
    }

    const sceneEnd = lineCursor + 0.15;
    schedules.push({
      sceneIndex: sIdx,
      startTime: sceneStart,
      endTime: sceneEnd,
      duration: sceneEnd - sceneStart,
      titleHold,
      lines: lineSchedules,
    });
    cursor = sceneEnd + (sIdx < list.length - 1 ? sceneGap : 0);
  }

  return schedules;
}

export function getStoryContentDuration(
  scenes: StoryScene[] | undefined,
  timing: TimingSettings,
  storySettings?: Partial<StoryCinemaSettings>,
  template?: TemplateSettings
): number {
  const schedules = computeStoryTimeline(scenes, timing, storySettings, template);
  if (schedules.length === 0) return 0;
  return schedules[schedules.length - 1].endTime;
}

export function getStoryTotalDuration(
  scenes: StoryScene[] | undefined,
  timing: TimingSettings,
  storySettings?: Partial<StoryCinemaSettings>,
  template?: TemplateSettings
): number {
  const contentDur = getStoryContentDuration(scenes, timing, storySettings, template);
  if (contentDur <= 0) return 0;
  const endDur = template?.showEndCard
    ? Math.max(1.2, Math.min(5.0, storySettings?.endCardDuration ?? 2.2))
    : 0;
  return contentDur + endDur;
}

export function getProjectTotalDuration(project: QuizProject): number {
  if (project.studioMode === 'storyStudio') {
    return getStoryTotalDuration(
      project.storyScenes,
      project.timing,
      project.storySettings,
      project.template
    );
  }
  return getTotalDuration(project.slides, project.timing, project.audio, project.template);
}

