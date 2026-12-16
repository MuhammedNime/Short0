import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookmarkPlus,
  BookOpenCheck,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  FolderPlus,
  ImagePlus,
  Layers,
  Loader2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Split,
  Timer,
  Trash2,
  TrendingUp,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { BUILTIN_SFX_OPTIONS, soundEngine } from '../audio/soundEngine';
import { insertMidRollBreakSlides, isAutoMidRollSlide, removeAutoMidRollSlides } from '../utils/compilationBuilder';
import { triggerHaptic } from '../utils/haptics';
import { applyViralEscalationToSlides } from '../utils/videoRetention';
import {
  AI_VOICE_OPTIONS,
  AiApiError,
  AiVoiceMode,
  AiVoiceName,
  alignReminderAudioWords,
  generateAiSceneSvg,
  generateSingleTtsClip,
  generateSlidePuzzleIllustration,
  generateSlideVoiceoverSafe,
  generateVerifiedEvidence,
  prepareArabicTtsFields,
} from '../services/aiClient';
import { readFileAsDataUrl } from '../storage/projectStore';
import {
  BankFolder,
  addQuestionsToBank,
  buildFolderBreadcrumb,
  createBankFolder,
  getAllBankFolders,
} from '../storage/questionBankVault';
import {
  firebaseAuth,
  pushBankFoldersToCloud,
  pushBankQuestionsToCloud,
} from '../services/firebaseClient';
import {
  BuiltInSfxId,
  DEFAULT_ENGAGEMENT_CTA_TEXT,
  ImageChallengeMode,
  ImageFitMode,
  OptionImagePlacement,
  PRESENTER_GESTURE_OPTIONS,
  PresenterActionCue,
  PresenterPoseId,
  ProjectWorkspaceType,
  QUIZ_CATEGORIES,
  QuestionImageInsideLayout,
  QuestionImagePlacement,
  QuestionSlide,
  QuizCategory,
  ReminderMoodId,
  ReminderWordTiming,
  SceneActorStyle,
  SceneCameraMotion,
  SceneCharacterAction,
  SlideAudioClip,
  SlideDifficulty,
  SlideOptionImage,
  SlideType,
  TemplateSettings,
  TimingSettings,
  VIRAL_GAME_OPTIONS,
  WORKSPACE_TYPES,
  createStarterSlideForType,
  isNarrativeSlideType,
} from '../types/quiz';
import {
  getSlideSpokenAnswer,
  getSlideSpokenExplanation,
  getSlideSpokenOption,
  getSlideSpokenQuestion,
} from '../utils/arabicPronunciation';
import { MathFieldInput } from './MathFieldInput';
import { MicRecordButton } from './MicRecordButton';
import { TtsQuotaBanner } from './TtsQuotaBanner';

interface SlidesEditorPanelProps {
  slides: QuestionSlide[];
  activeIndex: number;
  workspaceType?: ProjectWorkspaceType;
  aiVoiceName: AiVoiceName;
  onAiVoiceChange: (voice: AiVoiceName) => void;
  template?: TemplateSettings;
  onUpdateTemplate?: (next: TemplateSettings) => void;
  timing?: TimingSettings;
  onUpdateTiming?: (next: TimingSettings) => void;
  onSelectSlide: (idx: number) => void;
  onUpdateSlide: (idx: number, updated: QuestionSlide) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onReorderSlide?: (fromIdx: number, toIdx: number) => void;
  onUpdateAllSlides?: (updater: (slides: QuestionSlide[]) => QuestionSlide[]) => void;
  onSplitSlideToProject?: (idx: number) => void;
  hasAiPresenter?: boolean;
  onOpenAiPresenterStudio?: () => void;
  onSavedToVault?: () => void;
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];

const SLIDE_CARD_TYPE_LABELS: Record<SlideType, string> = {
  multiple: '4 خيارات',
  multiple3: '3 خيارات',
  trueFalse: 'صح وخطأ',
  clues: '3 تلميحات',
  versus: 'مقارنة VS',
  oddOneOut: 'أوجد المختلف',
  emojiPuzzle: 'لغز إيموجي',
  elimination: 'إقصاء تدريجي',
  higherLower: 'أعلى أم أقل',
  tierList: 'تير ليست',
  fakeText: 'محادثة شات',
  stroopTest: 'اختبار ستروب',
  memoryFlash: 'ومضة الذاكرة',
  wouldYouRather: 'لو خيّروك %',
  bracket: 'شجرة التصفيات',
  wordCipher: 'شفرة الحروف',
  opticalIllusion: 'خداع بصري',
  barRace: 'سباق الأرقام',
  blitzRush: 'السرعة 3ث ⚡',
  silhouetteGuess: 'خمّن من الظل 🕶️',
  connectionLink: 'ما الرابط؟ 🔗',
  teamBattle: 'مواجهة الفريقين ⚔️',
  storyScene: 'مشهد قصة',
  topList: 'توب 5 / قائمة',
  quoteCard: 'بطاقة اقتباس',
  dialogue: 'حوار ثنائي',
  reminderKaraoke: 'تذكير خام',
  stickmanScene: 'ستيكمان',
};

export const SlidesEditorPanel: React.FC<SlidesEditorPanelProps> = ({
  slides,
  activeIndex,
  workspaceType,
  aiVoiceName,
  onAiVoiceChange,
  template,
  onUpdateTemplate,
  timing,
  onUpdateTiming,
  onSelectSlide,
  onUpdateSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onReorderSlide,
  onUpdateAllSlides,
  onSplitSlideToProject,
  hasAiPresenter = false,
  onOpenAiPresenterStudio,
  onSavedToVault,
}) => {
  const workspaceMeta = workspaceType
    ? WORKSPACE_TYPES.find((w) => w.id === workspaceType)
    : undefined;
  const activeSlide = slides[activeIndex] ?? slides[0];
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const [voiceMode, setVoiceMode] = useState<AiVoiceMode>('full');
  const [isVoiceSettingsOpen, setIsVoiceSettingsOpen] = useState(false);
  const [isVoicing, setIsVoicing] = useState(false);
  const [voicingTarget, setVoicingTarget] = useState<string | null>(null);
  const [voiceStepText, setVoiceStepText] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [mathTarget, setMathTarget] = useState<'question' | 0 | 1 | 2 | 3 | null>(null);
  const [showPresenterCuesEditor, setShowPresenterCuesEditor] = useState(false);
  const [showTtsSpokenEditor, setShowTtsSpokenEditor] = useState(false);
  const [isPreparingTts, setIsPreparingTts] = useState(false);
  const [isGeneratingEvidence, setIsGeneratingEvidence] = useState(false);
  const [evidenceNotice, setEvidenceNotice] = useState<string | null>(null);
  const [isAligningAudio, setIsAligningAudio] = useState(false);
  const [alignAudioNotice, setAlignAudioNotice] = useState<string | null>(null);
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [vaultFolders, setVaultFolders] = useState<BankFolder[]>([]);
  const [saveFolderId, setSaveFolderId] = useState('');
  const [saveCategory, setSaveCategory] = useState<QuizCategory>(
    activeSlide?.category || (workspaceType === 'reminder' ? 'islamic' : 'general')
  );
  const [saveCreatingFolder, setSaveCreatingFolder] = useState(false);
  const [saveNewFolderName, setSaveNewFolderName] = useState('');
  const [saveAllowDuplicates, setSaveAllowDuplicates] = useState(false);
  const [saveStatusNotice, setSaveStatusNotice] = useState<string | null>(null);
  const [slideSearchQuery, setSlideSearchQuery] = useState('');
  const [slideSearchOpen, setSlideSearchOpen] = useState(false);

  const openSaveToFolderPopover = async () => {
    const next = !savePopoverOpen;
    setSavePopoverOpen(next);
    setSaveStatusNotice(null);
    if (next) {
      const list = await getAllBankFolders();
      setVaultFolders(list);
      if (activeSlide?.category) {
        setSaveCategory(activeSlide.category);
      }
    }
  };

  const handleSaveSlidesToFolderAction = async (scope: 'current' | 'all') => {
    const targetSlides = scope === 'all' ? slides : [activeSlide];
    let folderId = saveFolderId || undefined;
    let foldersSnapshot = vaultFolders;

    if (saveCreatingFolder && saveNewFolderName.trim()) {
      const created = await createBankFolder({
        name: saveNewFolderName.trim(),
        parentId: folderId || null,
        category: saveCategory,
        emoji: '📁',
      });
      if (firebaseAuth.currentUser) {
        void pushBankFoldersToCloud([created]).catch(() => {});
      }
      folderId = created.id;
      foldersSnapshot = await getAllBankFolders();
      setVaultFolders(foldersSnapshot);
      setSaveFolderId(created.id);
      setSaveNewFolderName('');
      setSaveCreatingFolder(false);
    }

    const folderPath = folderId ? buildFolderBreadcrumb(folderId, foldersSnapshot) : '';
    const res = await addQuestionsToBank(
      targetSlides,
      saveCategory,
      folderPath || 'من الاستوديو',
      false,
      folderId,
      folderPath,
      { allowDuplicates: saveAllowDuplicates }
    );
    if (firebaseAuth.currentUser && res.addedItems.length > 0) {
      void pushBankQuestionsToCloud(res.addedItems).catch(() => {});
    }
    onSavedToVault?.();
    if (res.addedItems.length === 0 && res.skippedDuplicates > 0) {
      setSaveStatusNotice('الشريحة محفوظة مسبقاً (فعّل السماح بالتشابه لحفظ نسخة إضافية).');
    } else {
      setSaveStatusNotice(
        `تم حفظ ${res.addedItems.length} عنصر في ${
          folderPath ? `«${folderPath}»` : 'الذاكرة'
        } ✓`
      );
    }
  };

  const getSceneActionEmoji = (act?: SceneCharacterAction): string => {
    switch (act) {
      case 'shock':
        return '😱';
      case 'think':
        return '🤔';
      case 'question':
        return '❓';
      case 'celebrate':
        return '🙌';
      case 'pray':
        return '🤲';
      default:
        return '🗣️';
    }
  };

  const getCameraMotionLabel = (m?: SceneCameraMotion): string => {
    switch (m) {
      case 'zoomIn':
        return 'تقريب';
      case 'zoomOut':
        return 'تباعد';
      case 'panLeft':
        return 'تمرير';
      case 'shake':
        return 'اهتزاز';
      default:
        return 'ثابت';
    }
  };

  const handleAlignReminderAudioWithAi = async () => {
    const clip = activeSlide.voiceover?.question;
    const text = (activeSlide.question || '').trim();
    if (!clip?.dataUrl) {
      setAlignAudioNotice('أرفق أولاً ملف الصوت أو التلاوة (أو سجّل بصوتك) ثم اضغط المزامنة الذكية.');
      return;
    }
    if (!text) {
      setAlignAudioNotice('اكتب نص الدعاء أو الآية أولاً قبل المزامنة.');
      return;
    }
    setIsAligningAudio(true);
    setAlignAudioNotice(null);
    try {
      const dur = Math.max(2, clip.duration || activeSlide.sceneDurationSec || 6);
      const timings = await alignReminderAudioWords({
        audioDataUrl: clip.dataUrl,
        expectedText: text,
        durationSec: dur,
      });
      if (!timings || timings.length === 0) {
        setAlignAudioNotice('تعذر استخراج توقيت الكلمات من الملف الصوتي، يمكنك تجربة "توزيع متوازن تلقائي".');
        return;
      }
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        reminderWordTimings: timings,
        sceneDurationSec: Math.max(2.5, Math.min(30, Number((dur + 0.35).toFixed(1)))),
      });
      setAlignAudioNotice(`تمت مزامنة ${timings.length} كلمة مع التلاوة بنجاح ✓`);
    } catch (err) {
      setAlignAudioNotice(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام المزامنة الذكية حالياً، تأكد من اتصال الإنترنت.'
      );
    } finally {
      setIsAligningAudio(false);
    }
  };

  const handleApplyUniformReminderTimings = () => {
    const words = (activeSlide.question || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      setAlignAudioNotice('اكتب نص الدعاء أو الآية أولاً.');
      return;
    }
    const clipDur = activeSlide.voiceover?.question?.duration;
    const totalSec = Math.max(
      2.5,
      clipDur && clipDur > 0.5 ? clipDur : activeSlide.sceneDurationSec ?? 6
    );
    const step = totalSec / words.length;
    const timings: ReminderWordTiming[] = words.map((w, i) => ({
      word: w,
      startSec: Number((i * step).toFixed(2)),
      endSec: Number(((i + 1) * step).toFixed(2)),
    }));
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      reminderWordTimings: timings,
      sceneDurationSec: Math.max(2.5, Math.min(30, Number(totalSec.toFixed(1)))),
    });
    setAlignAudioNotice(`تم توزيع ${timings.length} كلمة بالتساوي على ${totalSec.toFixed(1)} ث ✓`);
  };

  if (!activeSlide) return null;

  const activeSlideType: SlideType = activeSlide.slideType || 'multiple';

  const dualVoiceEnabled = Boolean(template?.dualVoiceEnabled);
  const secondaryAiVoice: AiVoiceName =
    template?.secondaryAiVoice || (aiVoiceName === 'Charon' ? 'Kore' : 'Charon');

  const handleGenerateSlideAiVoice = async () => {
    if (!activeSlide.question.trim()) return;
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    setVoiceError('');
    setIsVoicing(true);
    setVoicingTarget('all');
    setVoiceStepText('جارٍ التوليد...');
    try {
      const res = await generateSlideVoiceoverSafe(
        activeSlide,
        aiVoiceName,
        voiceMode,
        (step) => setVoiceStepText(step),
        dualVoiceEnabled || activeSlide.slideType === 'dialogue'
          ? secondaryAiVoice
          : undefined
      );
      onUpdateSlide(activeIndex, res.slide);
      if (res.warning) {
        setVoiceError(res.warning);
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'تعذر توليد الصوت');
    } finally {
      setIsVoicing(false);
      setVoicingTarget(null);
      setVoiceStepText('');
    }
  };

  const setClipOnSlide = (
    slideIdx: number,
    baseSlide: QuestionSlide,
    target: 'question' | 'answer' | 'explanation' | 'engagement' | 0 | 1 | 2 | 3,
    clip: SlideAudioClip | undefined
  ): QuestionSlide => {
    const currentVoiceover = baseSlide.voiceover ?? {};
    let nextSlide: QuestionSlide;

    if (target === 'question') {
      nextSlide = {
        ...baseSlide,
        voiceover: { ...currentVoiceover, question: clip },
      };
    } else if (target === 'answer') {
      nextSlide = {
        ...baseSlide,
        voiceover: { ...currentVoiceover, answer: clip },
      };
    } else if (target === 'explanation') {
      nextSlide = {
        ...baseSlide,
        voiceover: { ...currentVoiceover, explanation: clip },
      };
    } else if (target === 'engagement') {
      nextSlide = {
        ...baseSlide,
        voiceover: { ...currentVoiceover, engagement: clip },
      };
    } else {
      const nextOpts = [
        ...(currentVoiceover.options ?? [undefined, undefined, undefined, undefined]),
      ] as [
        SlideAudioClip | undefined,
        SlideAudioClip | undefined,
        SlideAudioClip | undefined,
        SlideAudioClip | undefined
      ];
      nextOpts[target] = clip;
      nextSlide = {
        ...baseSlide,
        voiceover: { ...currentVoiceover, options: nextOpts },
      };
    }

    onUpdateSlide(slideIdx, nextSlide);
    return nextSlide;
  };

  const handleGenerateSingleFieldVoice = async (
    target: 'question' | 'answer' | 'explanation' | 'engagement' | 0 | 1 | 2 | 3
  ) => {
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    let textToSpeak = '';
    let fileName = 'ai-clip.wav';
    let voiceToUse: AiVoiceName = aiVoiceName;

    if (target === 'question') {
      textToSpeak = getSlideSpokenQuestion(activeSlide);
      fileName = 'ai-question.wav';
    } else if (target === 'answer') {
      textToSpeak = getSlideSpokenAnswer(activeSlide);
      fileName = 'ai-answer.wav';
      if (dualVoiceEnabled) voiceToUse = secondaryAiVoice;
    } else if (target === 'explanation') {
      textToSpeak = getSlideSpokenExplanation(activeSlide);
      fileName = 'ai-explanation.wav';
      voiceToUse = dualVoiceEnabled ? secondaryAiVoice : aiVoiceName;
    } else if (target === 'engagement') {
      textToSpeak =
        (activeSlide.engagementCtaText || '').trim() ||
        (template?.midEngagementText || '').trim() ||
        DEFAULT_ENGAGEMENT_CTA_TEXT;
      fileName = `ai-s${activeIndex + 1}-engagement.wav`;
      voiceToUse = dualVoiceEnabled ? secondaryAiVoice : aiVoiceName;
    } else {
      textToSpeak = getSlideSpokenOption(activeSlide, target);
      fileName = `ai-option-${target + 1}.wav`;
    }

    if (!textToSpeak) {
      setVoiceError('اكتب النص أولاً قبل توليد الصوت.');
      return;
    }

    setVoiceError('');
    setIsVoicing(true);
    setVoicingTarget(String(target));
    try {
      const clip = await generateSingleTtsClip(textToSpeak, voiceToUse, fileName);
      setClipOnSlide(activeIndex, activeSlide, target, clip);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'تعذر توليد الصوت');
    } finally {
      setIsVoicing(false);
      setVoicingTarget(null);
    }
  };

  const handleBatchGenerateMissingVoices = async () => {
    if (isVoicing) return;
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    setVoiceError('');
    setIsVoicing(true);
    setVoicingTarget('batch');

    try {
      let generatedCount = 0;
      for (let sIdx = 0; sIdx < slides.length; sIdx++) {
        let workingSlide: QuestionSlide = {
          ...slides[sIdx],
          voiceover: {
            question: slides[sIdx].voiceover?.question,
            options: [
              ...(slides[sIdx].voiceover?.options ?? [undefined, undefined, undefined, undefined]),
            ] as [
              SlideAudioClip | undefined,
              SlideAudioClip | undefined,
              SlideAudioClip | undefined,
              SlideAudioClip | undefined
            ],
            answer: slides[sIdx].voiceover?.answer,
            explanation: slides[sIdx].voiceover?.explanation,
          },
        };

        const spokenQ = getSlideSpokenQuestion(workingSlide);
        if (spokenQ && !workingSlide.voiceover?.question) {
          setVoiceStepText(`سؤال ${sIdx + 1}/${slides.length}: السؤال...`);
          const clip = await generateSingleTtsClip(
            spokenQ,
            aiVoiceName,
            `ai-q-${sIdx + 1}.wav`
          );
          workingSlide = setClipOnSlide(sIdx, workingSlide, 'question', clip);
          generatedCount += 1;
          await new Promise((r) => setTimeout(r, 240));
        }

        if (voiceMode === 'full') {
          const optCount =
            workingSlide.slideType === 'oddOneOut' || workingSlide.slideType === 'emojiPuzzle'
              ? 1
              : workingSlide.slideType === 'trueFalse' ||
                  workingSlide.slideType === 'versus' ||
                  workingSlide.slideType === 'higherLower'
                ? 2
                : workingSlide.slideType === 'clues' || workingSlide.slideType === 'multiple3'
                  ? 3
                  : 4;
          for (let oIdx = 0; oIdx < optCount; oIdx++) {
            const spokenOpt = getSlideSpokenOption(workingSlide, oIdx);
            if (spokenOpt && !workingSlide.voiceover?.options?.[oIdx]) {
              setVoiceStepText(`سؤال ${sIdx + 1}/${slides.length}: ${oIdx + 1}...`);
              const clip = await generateSingleTtsClip(
                spokenOpt,
                aiVoiceName,
                `ai-s${sIdx + 1}-opt${oIdx + 1}.wav`
              );
              workingSlide = setClipOnSlide(
                sIdx,
                workingSlide,
                oIdx as 0 | 1 | 2 | 3,
                clip
              );
              generatedCount += 1;
              await new Promise((r) => setTimeout(r, 240));
            }
          }
        }

        if ((voiceMode === 'questionAndAnswer' || voiceMode === 'full') && !workingSlide.voiceover?.answer) {
          const spokenAns = getSlideSpokenAnswer(workingSlide);
          if (spokenAns) {
            setVoiceStepText(`سؤال ${sIdx + 1}/${slides.length}: الحل...`);
            const clip = await generateSingleTtsClip(
              spokenAns,
              dualVoiceEnabled ? secondaryAiVoice : aiVoiceName,
              `ai-s${sIdx + 1}-ans.wav`
            );
            workingSlide = setClipOnSlide(sIdx, workingSlide, 'answer', clip);
            generatedCount += 1;
            await new Promise((r) => setTimeout(r, 240));
          }
        }

        if (dualVoiceEnabled && !workingSlide.voiceover?.explanation) {
          const spokenExp = getSlideSpokenExplanation(workingSlide);
          if (spokenExp) {
            setVoiceStepText(`سؤال ${sIdx + 1}/${slides.length}: صوت المعلومة...`);
            const clip = await generateSingleTtsClip(
              spokenExp,
              secondaryAiVoice,
              `ai-s${sIdx + 1}-exp.wav`
            );
            workingSlide = setClipOnSlide(sIdx, workingSlide, 'explanation', clip);
            generatedCount += 1;
            await new Promise((r) => setTimeout(r, 240));
          }
        }
      }

      if (generatedCount === 0) {
        setVoiceError('جميع المقاطع الصوتية المطلوبة موجودة بالفعل على كل الأسئلة.');
      }
    } catch (err) {
      if (err instanceof AiApiError && err.quotaExhausted) {
        setVoiceError(err.message);
      } else {
        setVoiceError(err instanceof Error ? err.message : 'تعذر إكمال التوليد الجماعي للأصوات.');
      }
    } finally {
      setIsVoicing(false);
      setVoicingTarget(null);
      setVoiceStepText('');
    }
  };

  const handleShuffleOptions = () => {
    const isThree = activeSlideType === 'multiple3';
    const indices = isThree ? [0, 1, 2] : [0, 1, 2, 3];
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
    const nextOptions: [string, string, string, string] = isThree
      ? [
          activeSlide.options[indices[0]],
          activeSlide.options[indices[1]],
          activeSlide.options[indices[2]],
          '',
        ]
      : (indices.map((i) => activeSlide.options[i]) as [string, string, string, string]);
    const nextCorrect = Math.max(0, indices.indexOf(activeSlide.correctIndex)) as 0 | 1 | 2 | 3;
    const prevVoOpts = activeSlide.voiceover?.options;
    const nextVoOpts = prevVoOpts
      ? ((isThree
          ? [prevVoOpts[indices[0]], prevVoOpts[indices[1]], prevVoOpts[indices[2]], undefined]
          : indices.map((i) => prevVoOpts[i])) as [
          SlideAudioClip | undefined,
          SlideAudioClip | undefined,
          SlideAudioClip | undefined,
          SlideAudioClip | undefined
        ])
      : undefined;
    const prevOptImgs = activeSlide.optionImages;
    const nextOptImgs = prevOptImgs
      ? ((isThree
          ? [prevOptImgs[indices[0]], prevOptImgs[indices[1]], prevOptImgs[indices[2]], undefined]
          : indices.map((i) => prevOptImgs[i])) as [
          SlideOptionImage | undefined,
          SlideOptionImage | undefined,
          SlideOptionImage | undefined,
          SlideOptionImage | undefined
        ])
      : undefined;

    onUpdateSlide(activeIndex, {
      ...activeSlide,
      options: nextOptions,
      correctIndex: nextCorrect,
      optionImages: nextOptImgs,
      voiceover: activeSlide.voiceover
        ? { ...activeSlide.voiceover, options: nextVoOpts }
        : undefined,
    });
  };

  const updateOption = (optIdx: number, value: string) => {
    const nextOptions: [string, string, string, string] = [...activeSlide.options] as [
      string,
      string,
      string,
      string
    ];
    nextOptions[optIdx] = value;
    onUpdateSlide(activeIndex, { ...activeSlide, options: nextOptions });
  };

  const handleUploadOptionImage = async (
    optIdx: 0 | 1 | 2 | 3,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const nextImgs: [
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined
    ] = [...(activeSlide.optionImages ?? [undefined, undefined, undefined, undefined])] as [
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined
    ];
    nextImgs[optIdx] = {
      dataUrl,
      name: file.name,
      scale: nextImgs[optIdx]?.scale ?? 100,
    };
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      optionImages: nextImgs,
    });
    e.target.value = '';
  };

  const removeOptionImage = (optIdx: 0 | 1 | 2 | 3) => {
    const nextImgs: [
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined
    ] = [...(activeSlide.optionImages ?? [undefined, undefined, undefined, undefined])] as [
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined
    ];
    nextImgs[optIdx] = undefined;
    const hasAny = nextImgs.some((im) => Boolean(im?.dataUrl));
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      optionImages: hasAny ? nextImgs : undefined,
    });
  };

  const updateOptionImageScale = (optIdx: 0 | 1 | 2 | 3, scale: number) => {
    const prev = activeSlide.optionImages?.[optIdx];
    if (!prev) return;
    const nextImgs = [...(activeSlide.optionImages ?? [undefined, undefined, undefined, undefined])] as [
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined,
      SlideOptionImage | undefined
    ];
    nextImgs[optIdx] = {
      ...prev,
      scale: Math.max(50, Math.min(160, Math.round(scale))),
    };
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      optionImages: nextImgs,
    });
  };

  const handleUploadVoiceover = async (
    target: 'question' | 'answer' | 'engagement' | 0 | 1 | 2 | 3,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const duration = await soundEngine.getAudioDuration(dataUrl);
    const clip: SlideAudioClip = {
      fileName: file.name,
      dataUrl,
      duration,
    };

    setClipOnSlide(activeIndex, activeSlide, target, clip);
    e.target.value = '';
  };

  const handleUploadSlideImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      imageDataUrl: dataUrl,
      imageName: file.name,
    });
    e.target.value = '';
  };

  const handleUploadSlideBgImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      slideBgDataUrl: dataUrl,
      slideBgName: file.name,
      slideBgDimOpacity: activeSlide.slideBgDimOpacity ?? 0.36,
      slideBgFit: activeSlide.slideBgFit ?? 'cover',
    });
    e.target.value = '';
  };

  const handleUploadSlideBgVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 32 * 1024 * 1024) {
      setSaveStatusNotice('يفضل أن يكون حجم مقطع فيديو المشهد أقل من 32 ميجابايت لضمان سرعة التصدير.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      slideBgVideoDataUrl: dataUrl,
      slideBgVideoName: file.name,
      slideBgDimOpacity: activeSlide.slideBgDimOpacity ?? 0.34,
      slideBgFit: activeSlide.slideBgFit ?? 'cover',
    });
    e.target.value = '';
  };

  const handleUploadRevealImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    onUpdateSlide(activeIndex, {
      ...activeSlide,
      revealImageDataUrl: dataUrl,
      revealImageName: file.name,
    });
    e.target.value = '';
  };

  const handleGenerateSlideRevealImage = async () => {
    if (isGeneratingImage) return;
    const correctAns =
      activeSlide.slideType === 'clues'
        ? activeSlide.options[3]
        : activeSlide.options[activeSlide.correctIndex];
    const subject = (
      activeSlide.explanationText ||
      correctAns ||
      activeSlide.question ||
      ''
    ).trim();
    if (!subject) {
      setVoiceError('اكتب الحل أو تفسير كشف اللغز أولاً لتوليد صورة التوضيح.');
      return;
    }
    setVoiceError('');
    setIsGeneratingImage(true);
    try {
      const promptTitle = `كشف اللغز وتوضيح الحل: ${correctAns || subject} (${activeSlide.question})`;
      const res = await generateSlidePuzzleIllustration(
        promptTitle,
        activeSlide.category,
        activeSlide.explanationText || correctAns
      );
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        revealImageDataUrl: res.dataUrl,
        revealImageName: res.imageName || 'riddle-reveal-proof.png',
      });
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'تعذر توليد صورة كشف اللغز بالذكاء الاصطناعي.'
      );
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleGenerateSlidePuzzleImage = async () => {
    if (isGeneratingImage) return;
    if (!activeSlide.question.trim()) {
      setVoiceError('اكتب نص السؤال أولاً ثم اضغط توليد صورة اللغز.');
      return;
    }
    setVoiceError('');
    setIsGeneratingImage(true);
    try {
      const correctAns =
        activeSlide.slideType === 'clues'
          ? activeSlide.options[3]
          : activeSlide.options[activeSlide.correctIndex];
      const res = await generateSlidePuzzleIllustration(
        activeSlide.question,
        activeSlide.category,
        correctAns
      );
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        imageDataUrl: res.dataUrl,
        imageName: res.imageName,
        imageChallengeMode:
          activeSlide.imageChallengeMode && activeSlide.imageChallengeMode !== 'normal'
            ? activeSlide.imageChallengeMode
            : 'blurToClear',
      });
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'تعذر توليد صورة اللغز بالذكاء الاصطناعي.'
      );
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleGenerateSlideSceneImage = async (
    mode: 'documentary' | 'spotDiff' | 'silhouette'
  ) => {
    if (isGeneratingImage) return;
    const subjectText =
      mode === 'silhouette'
        ? (activeSlide.options?.[0] || activeSlide.question || '').trim()
        : activeSlide.question.trim();
    if (!subjectText) {
      setVoiceError(
        mode === 'silhouette'
          ? 'اكتب اسم الشيء السري في الحقل الأول أو نص السؤال أولاً لتوليد الظل.'
          : 'اكتب نص المشهد أو السؤال أولاً ثم اضغط توليد الرسم.'
      );
      return;
    }
    setVoiceError('');
    setIsGeneratingImage(true);
    try {
      const hint =
        mode === 'spotDiff'
          ? activeSlide.options?.[activeSlide.correctIndex] || activeSlide.explanationText
          : mode === 'silhouette'
            ? activeSlide.options?.[1] || activeSlide.explanationText
            : activeSlide.options?.filter(Boolean).join('، ') || activeSlide.explanationText;
      const res = await generateAiSceneSvg(
        subjectText,
        mode,
        activeSlide.category,
        hint
      );
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        imageDataUrl: res.dataUrl,
        imageName: res.imageName,
        imageChallengeMode: 'normal',
        imagePlacement: 'aboveBox',
        imageFit: 'contain',
      });
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'تعذر توليد الرسم التوضيحي بالذكاء الاصطناعي.'
      );
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const removeVoiceover = (
    target: 'question' | 'answer' | 'explanation' | 'engagement' | 0 | 1 | 2 | 3
  ) => {
    setClipOnSlide(activeIndex, activeSlide, target, undefined);
  };

  const switchSlideType = (nextType: SlideType) => {
    if (activeSlideType === nextType) return;
    const opts = [...activeSlide.options] as [string, string, string, string];
    const isGeneric =
      !opts[0] ||
      opts[0] === 'الجواب الصحيح' ||
      opts[0] === 'الخيار الأول' ||
      opts[0] === 'صح' ||
      opts[0] === 'الطرف الأول' ||
      opts[0] === 'التلميح الأول';

    if (nextType === 'trueFalse') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'trueFalse',
        options: [isGeneric ? 'صح' : opts[0] || 'صح', isGeneric ? 'خطأ' : opts[1] || 'خطأ', '', ''],
        correctIndex: (activeSlide.correctIndex > 1 ? 0 : activeSlide.correctIndex) as 0 | 1,
      });
      return;
    }

    if (nextType === 'versus') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'versus',
        options: [
          isGeneric ? 'الطرف الأول' : opts[0] || 'الطرف الأول',
          isGeneric ? 'الطرف الثاني' : opts[1] || 'الطرف الثاني',
          '',
          '',
        ],
        correctIndex: (activeSlide.correctIndex > 1 ? 0 : activeSlide.correctIndex) as 0 | 1,
      });
      return;
    }

    if (nextType === 'clues') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'clues',
        options: [
          isGeneric ? 'التلميح الأول' : opts[0] || 'التلميح الأول',
          isGeneric ? 'التلميح الثاني' : opts[1] || 'التلميح الثاني',
          isGeneric ? 'التلميح الثالث' : opts[2] || 'التلميح الثالث',
          isGeneric ? 'الإجابة الصحيحة' : opts[3] || 'الإجابة الصحيحة',
        ],
        correctIndex: 3,
      });
      return;
    }

    if (nextType === 'multiple3') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'multiple3',
        options: [
          isGeneric ? 'الجواب الصحيح' : opts[0] || 'خيار 1',
          isGeneric ? 'خيار خاطئ 1' : opts[1] || 'خيار 2',
          isGeneric ? 'خيار خاطئ 2' : opts[2] || 'خيار 3',
          '',
        ],
        correctIndex: (activeSlide.correctIndex > 2 ? 0 : activeSlide.correctIndex) as 0 | 1 | 2,
      });
      return;
    }

    if (nextType === 'oddOneOut') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'oddOneOut',
        question:
          !activeSlide.question.trim() || isGeneric
            ? 'أوجد الرمز المختلف قبل انتهاء الوقت! 👀'
            : activeSlide.question,
        options: ['🍎', '🍏', 'ركّز في اللون والتفاصيل', ''],
        correctIndex: 1,
      });
      return;
    }

    if (nextType === 'emojiPuzzle') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'emojiPuzzle',
        question:
          !activeSlide.question.trim() || isGeneric
            ? 'خمّن الإجابة من الإيموجي خلال 5 ثوانٍ! 🧩'
            : activeSlide.question,
        options: ['👑 🦁 🌅', 'فيلم كرتون عالمي', 'الأسد الملك', ''],
        correctIndex: 2,
      });
      return;
    }

    if (nextType === 'higherLower') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'higherLower',
        question:
          !activeSlide.question.trim() || isGeneric
            ? 'هل الثاني أعلى أم أقل؟ ⚖️'
            : activeSlide.question,
        options: [
          isGeneric ? 'برج خليفة' : opts[0] || 'برج خليفة',
          '828 متر',
          isGeneric ? 'برج إيفل' : opts[1] || 'برج إيفل',
          '330 متر',
        ],
        correctIndex: 1,
      });
      return;
    }

    if (nextType === 'elimination') {
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: 'elimination',
        options: [
          isGeneric ? 'الباب الآمن الأول' : opts[0] || 'باب 1',
          isGeneric ? 'باب فخ 2' : opts[1] || 'باب 2',
          isGeneric ? 'باب فخ 3' : opts[2] || 'باب 3',
          isGeneric ? 'باب فخ 4' : opts[3] || 'باب 4',
        ],
        correctIndex: activeSlide.correctIndex > 3 ? 0 : activeSlide.correctIndex,
      });
      return;
    }

    if (
      nextType === 'fakeText' ||
      nextType === 'stroopTest' ||
      nextType === 'memoryFlash' ||
      nextType === 'wouldYouRather' ||
      nextType === 'bracket' ||
      nextType === 'wordCipher' ||
      nextType === 'opticalIllusion' ||
      nextType === 'barRace' ||
      nextType === 'blitzRush' ||
      nextType === 'silhouetteGuess' ||
      nextType === 'connectionLink' ||
      nextType === 'teamBattle'
    ) {
      const starter = createStarterSlideForType(nextType, activeIndex + 1, false);
      const keepCustomFour =
        (nextType === 'bracket' ||
          nextType === 'barRace' ||
          nextType === 'fakeText' ||
          nextType === 'blitzRush' ||
          nextType === 'connectionLink') &&
        !isGeneric &&
        opts.filter((o) => Boolean(o.trim())).length >= 2;
      const keepTwoChoices =
        (nextType === 'wouldYouRather' || nextType === 'teamBattle') &&
        !isGeneric &&
        Boolean(opts[0]?.trim() && opts[1]?.trim());
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: nextType,
        question:
          !activeSlide.question.trim() || isGeneric ? starter.question : activeSlide.question,
        options: keepCustomFour
          ? opts
          : keepTwoChoices
            ? nextType === 'teamBattle'
              ? [opts[0], opts[1], opts[2] || 'الفريق الأحمر', opts[3] || 'الفريق الأزرق']
              : [opts[0], opts[1], opts[2] || '64', '']
            : starter.options,
        correctIndex:
          nextType === 'blitzRush'
            ? (activeSlide.correctIndex > 3 ? 0 : activeSlide.correctIndex)
            : nextType === 'teamBattle'
              ? (activeSlide.correctIndex > 1 ? 0 : activeSlide.correctIndex)
              : starter.correctIndex,
        speakerNames:
          nextType === 'fakeText'
            ? activeSlide.speakerNames || starter.speakerNames
            : activeSlide.speakerNames,
        sceneDurationSec:
          nextType === 'fakeText'
            ? activeSlide.sceneDurationSec || starter.sceneDurationSec
            : activeSlide.sceneDurationSec,
        explanationText:
          !activeSlide.explanationText?.trim() ? starter.explanationText : activeSlide.explanationText,
      });
      return;
    }

    if (
      nextType === 'storyScene' ||
      nextType === 'topList' ||
      nextType === 'quoteCard' ||
      nextType === 'dialogue' ||
      nextType === 'reminderKaraoke' ||
      nextType === 'stickmanScene' ||
      nextType === 'tierList'
    ) {
      const cleanedOpts = (
        nextType === 'tierList' && isGeneric
          ? ['المركز الأسطوري S', 'منافس قوي A', 'خيار جيد B', 'مستبعد C']
          : opts.map((o) =>
              ['الجواب الصحيح', 'خيار خاطئ 1', 'خيار خاطئ 2', 'خيار خاطئ 3', 'الخيار الأول', 'صح', 'خطأ', 'الطرف الأول', 'الطرف الثاني', 'التلميح الأول', 'التلميح الثاني', 'التلميح الثالث', 'الإجابة الصحيحة'].includes(o.trim())
                ? ''
                : o
            )
      ) as [string, string, string, string];
      onUpdateSlide(activeIndex, {
        ...activeSlide,
        slideType: nextType,
        options: cleanedOpts,
        sceneDurationSec: activeSlide.sceneDurationSec || (nextType === 'reminderKaraoke' ? 7 : 6),
        reminderMood:
          nextType === 'reminderKaraoke'
            ? activeSlide.reminderMood || 'dawnMist'
            : activeSlide.reminderMood,
        sceneAction:
          nextType === 'stickmanScene'
            ? activeSlide.sceneAction || 'explain'
            : activeSlide.sceneAction,
        sceneActorStyle:
          nextType === 'stickmanScene'
            ? activeSlide.sceneActorStyle || 'stickman'
            : activeSlide.sceneActorStyle,
        speakerNames:
          nextType === 'dialogue'
            ? activeSlide.speakerNames || ['المذيع', 'الخبير']
            : activeSlide.speakerNames,
      });
      return;
    }

    onUpdateSlide(activeIndex, {
      ...activeSlide,
      slideType: 'multiple',
      options: [
        isGeneric ? 'الجواب الصحيح' : opts[0] || 'خيار 1',
        isGeneric ? 'خيار خاطئ 1' : opts[1] || 'خيار 2',
        isGeneric ? 'خيار خاطئ 2' : opts[2] || 'خيار 3',
        isGeneric ? 'خيار خاطئ 3' : opts[3] || 'خيار 4',
      ],
    });
  };

  const isNarrativeMode = isNarrativeSlideType(activeSlideType);
  const lastQuizSlideIdx = (() => {
    for (let i = slides.length - 1; i >= 0; i--) {
      if (!isNarrativeSlideType(slides[i]?.slideType)) return i;
    }
    return -1;
  })();
  const isLastQuizCliffhanger =
    lastQuizSlideIdx >= 0 && Boolean(slides[lastQuizSlideIdx]?.commentBaitCliffhanger);

  const qClip = activeSlide.voiceover?.question;
  const ansClip = activeSlide.voiceover?.answer;
  const activeVoiceLabel =
    AI_VOICE_OPTIONS.find((v) => v.id === aiVoiceName)?.label.split(' ')[0] ?? aiVoiceName;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Row 1: Slide Strip */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--pmuted)]">
            {workspaceType === 'reminder'
              ? `مشاهد التذكير والدعاء (${slides.length})`
              : workspaceType === 'stickman' || workspaceType === 'narrative'
                ? `مشاهد القصة (${slides.length})`
                : workspaceType === 'viralTrends'
                  ? `ألعاب وتحديات (${slides.length})`
                  : `شرائح الأسئلة (${slides.length})`}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {slides.length >= 2 && !isNarrativeMode && onUpdateAllSlides && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateAllSlides((prev) => applyViralEscalationToSlides(prev));
                  }}
                  title="ترتيب تصاعد الصعوبة تلقائياً على شرائح الفيديو: سهل 90% ثم متوسط 40% ثم مستحيل 1%"
                  className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--sand)] border border-[var(--pline)] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-[var(--gold)]" />
                  <span>تصاعد فيروسي (90%←1%)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    if (lastQuizSlideIdx < 0) return;
                    onUpdateAllSlides((prev) =>
                      prev.map((s, idx) =>
                        idx === lastQuizSlideIdx
                          ? { ...s, commentBaitCliffhanger: !s.commentBaitCliffhanger }
                          : s
                      )
                    );
                  }}
                  title="إخفاء إجابة السؤال الأخير لدفع المشاهدين لكتابة الإجابة في التعليقات"
                  className={`flex items-center gap-1 h-8 px-2.5 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isLastQuizCliffhanger
                      ? 'bg-[#d4a73a]/20 border-[#d4a73a] text-[#EDD6A2]'
                      : 'bg-[var(--surface)] hover:border-[#d4a73a] text-[var(--pmuted)] hover:text-[var(--ptxt)] border-[var(--pline)]'
                  }`}
                >
                  <span>تشويق آخر سؤال للتعليقات</span>
                </button>
              </>
            )}
            {onUpdateAllSlides && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateAllSlides((prev) => {
                    const insertAt = Math.min(prev.length, Math.max(0, activeIndex + 1));
                    const breakSlide: QuestionSlide = {
                      ...createStarterSlideForType('quoteCard'),
                      id: `break-cta-${Date.now().toString(36)}`,
                      badgeText: '👍 استراحة تفاعل',
                      question: 'لو عجبك التحدي لحد الآن اضغط لايك واشترك! 🔔',
                      options: ['كم جبت لحد الآن؟ اكتب نتيجتك في التعليقات 👇💬', '', '', ''],
                      explanationText: 'نكمل السؤال التالي فوراً ⚡',
                      sceneDurationSec: 3.4,
                    };
                    const next = [...prev];
                    next.splice(insertAt, 0, breakSlide);
                    return next;
                  });
                  onSelectSlide(Math.min(slides.length, activeIndex + 1));
                }}
                title="إدراج شريحة تفاعل مستقلة (لايك / اشتراك / تعليق) بعد الشريحة الحالية مباشرة"
                className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] text-[var(--ptxt)] border border-[var(--pline)] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>👍 شريحة تفاعل بعد الحالية</span>
              </button>
            )}
            {onUpdateAllSlides && slides.length >= 6 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateAllSlides((prev) => insertMidRollBreakSlides(prev, 5));
                }}
                title="إدراج بطاقة استراحة وتفاعل منتصف الفيديو تلقائياً كل 5 أسئلة"
                className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] text-[var(--ptxt)] border border-[var(--pline)] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>☕ استراحة كل 5 أسئلة</span>
              </button>
            )}
            {onUpdateAllSlides && slides.some((s) => isAutoMidRollSlide(s)) && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateAllSlides((prev) => removeAutoMidRollSlides(prev));
                }}
                title="إزالة بطاقات الاستراحة المضافة تلقائياً"
                className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/35 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>إزالة الاستراحات</span>
              </button>
            )}
            {slides.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  setSlideSearchOpen((v) => {
                    if (v) setSlideSearchQuery('');
                    return !v;
                  });
                }}
                title="بحث وتصفية الشرائح"
                className={`flex items-center gap-1 h-8 px-2 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  slideSearchOpen || slideSearchQuery.trim()
                    ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--pmuted)] hover:text-[var(--ptxt)] border-[var(--pline)]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>بحث</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                onAddSlide();
              }}
              className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/25 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/45 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {workspaceType === 'reminder'
                  ? 'دعاء / تذكير جديد'
                  : workspaceType === 'stickman' || workspaceType === 'narrative'
                    ? 'مشهد جديد'
                    : 'سؤال جديد'}
              </span>
            </button>
          </div>
        </div>

        {(slideSearchOpen || slides.length >= 8) && (
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={slideSearchQuery}
                onChange={(e) => setSlideSearchQuery(e.target.value)}
                placeholder="ابحث داخل الشرائح بالنص أو الخيار..."
                className="w-full pr-8 pl-7 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-[11px] text-[var(--ptxt)] placeholder:text-[var(--pmuted)]"
              />
              {slideSearchQuery && (
                <button
                  type="button"
                  onClick={() => setSlideSearchQuery('')}
                  aria-label="مسح البحث"
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {slides.some((s) => s.disabled) && (
              <span className="px-2 py-1 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[10px] font-bold text-amber-300 whitespace-nowrap shrink-0">
                مستبعدة: {slides.filter((s) => s.disabled).length}
              </span>
            )}
          </div>
        )}

        <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1.5">
          {template?.showIntroHook && onUpdateTemplate && (
            <div className="min-w-[164px] max-w-[196px] flex flex-col justify-between gap-1.5 p-2.5 rounded-xl border border-amber-500/45 bg-amber-500/[0.08] text-right shrink-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-extrabold text-amber-300 truncate">
                  🎬 مقدمة / هوك
                </span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('warning');
                    onUpdateTemplate({
                      ...template,
                      showIntroHook: false,
                      introHookAudio: undefined,
                    });
                  }}
                  title="حذف الهوك فقط دون حذف السؤال الأول"
                  aria-label="حذف الهوك فقط"
                  className="p-0.5 rounded text-amber-300/80 hover:text-rose-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-[11px] text-[var(--ptxt)] truncate leading-snug">
                {(template.introHookText || '').trim() || 'مقدمة تشويقية'}
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-amber-300/90 font-bold truncate">
                  {template.introHookStyle === 'instantViral'
                    ? 'مدمج فوق س1 (0ث)'
                    : `مستقلة · ${(template.introHookDuration ?? 1.8).toFixed(1)}ث`}
                </span>
                {template.introHookStyle === 'instantViral' && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      onUpdateTemplate({
                        ...template,
                        introHookStyle: 'card',
                        introHookDuration: Math.max(1.5, template.introHookDuration ?? 1.8),
                      });
                    }}
                    className="px-1.5 py-0.5 rounded bg-[#00B050]/20 border border-[#00B050]/45 text-[#6ee7b7] font-bold cursor-pointer shrink-0"
                  >
                    فصل
                  </button>
                )}
              </div>
            </div>
          )}
          {slides.map((s, idx) => {
            const qSearch = slideSearchQuery.trim().toLowerCase();
            if (qSearch) {
              const haystack = `${s.question || ''} ${s.badgeText || ''} ${(s.options || []).join(' ')} ${s.explanationText || ''}`.toLowerCase();
              if (!haystack.includes(qSearch)) return null;
            }
            const isActive = idx === activeIndex;
            const sType: SlideType = s.slideType || 'multiple';
            const isReminder = workspaceType === 'reminder' || sType === 'reminderKaraoke';
            const isNarrative =
              workspaceType === 'stickman' ||
              workspaceType === 'narrative' ||
              isNarrativeSlideType(sType);
            const cardTitle = isReminder
              ? `دعاء ${idx + 1}`
              : isNarrative
                ? `مشهد ${idx + 1}`
                : `سؤال ${idx + 1}`;
            const typeLabel = SLIDE_CARD_TYPE_LABELS[sType] || '4 خيارات';
            const hasVoice = Boolean(
              s.voiceover?.question?.dataUrl ||
                s.voiceover?.answer?.dataUrl ||
                s.voiceover?.explanation?.dataUrl
            );
            const hasImage = Boolean(s.imageDataUrl || s.slideBgDataUrl);
            const previewText =
              (s.question || '').trim() ||
              (isReminder ? 'نص الدعاء أو التذكير' : isNarrative ? 'نص المشهد القصصي' : 'سؤال بدون نص');

            return (
              <div
                key={s.id}
                onClick={() => {
                  triggerHaptic('selection');
                  onSelectSlide(idx);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSlide(idx);
                  }
                }}
                className={`min-w-[152px] max-w-[188px] flex flex-col justify-between gap-1.5 p-2.5 rounded-xl border text-right transition-colors shrink-0 cursor-pointer ${
                  s.disabled ? 'opacity-55 border-dashed ' : ''
                }${
                  isActive
                    ? 'bg-[#00B050]/14 border-[#00B050] text-[var(--ptxt)]'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-extrabold font-mono-nums whitespace-nowrap ${
                      s.disabled
                        ? 'line-through text-amber-400'
                        : isActive
                          ? 'text-[#00B050] dark:text-[#6ee7b7]'
                          : 'text-[var(--ptxt)]'
                    }`}
                  >
                    {cardTitle}
                  </span>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        onUpdateSlide(idx, { ...s, disabled: !s.disabled });
                      }}
                      title={s.disabled ? 'تفعيل الشريحة بالتصدير' : 'استبعاد مؤقت من التصدير'}
                      aria-label={s.disabled ? 'تفعيل الشريحة' : 'استبعاد الشريحة'}
                      className={`p-0.5 rounded transition-colors cursor-pointer ${
                        s.disabled
                          ? 'text-amber-400 hover:text-[#00B050]'
                          : 'text-[var(--pmuted)] hover:text-amber-400'
                      }`}
                    >
                      {s.disabled ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>

                    {onSplitSlideToProject && slides.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('selection');
                          onSplitSlideToProject(idx);
                        }}
                        title="فصل هذه الشريحة كمشروع مستقل"
                        aria-label="فصل هذه الشريحة كمشروع مستقل"
                        className="p-0.5 rounded text-[var(--pmuted)] hover:text-[#00B050] transition-colors cursor-pointer"
                      >
                        <Split className="w-3 h-3" />
                      </button>
                    )}

                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('warning');
                          onDeleteSlide(idx);
                        }}
                        title={`حذف الشريحة ${idx + 1}`}
                        aria-label={`حذف الشريحة ${idx + 1}`}
                        className="p-0.5 rounded text-[var(--pmuted)] hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-[var(--ptxt)] opacity-85 truncate leading-snug">
                  {previewText}
                </div>

                <div className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)] truncate">
                  {s.disabled ? (
                    <span className="text-amber-400 font-bold">مستبعدة</span>
                  ) : (
                    <span>{typeLabel}</span>
                  )}
                  {hasVoice && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#00B050] dark:text-[#6ee7b7]">صوت</span>
                    </>
                  )}
                  {hasImage && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--gold)]">صورة</span>
                    </>
                  )}
                  {(s.thinkingDuration ?? 0) > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#00B050] dark:text-[#6ee7b7] font-mono-nums font-bold">
                        {s.thinkingDuration}ث
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Row 2: Active Slide Header + Format Selector + Compact Action Icons */}
      <div className="flex flex-col gap-2 border-t border-[var(--pline)] pt-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--ptxt)] whitespace-nowrap">
            {workspaceType === 'reminder' || activeSlideType === 'reminderKaraoke'
              ? `الدعاء / التذكير ${activeIndex + 1}`
              : workspaceType === 'stickman' ||
                  workspaceType === 'narrative' ||
                  isNarrativeSlideType(activeSlideType)
                ? `المشهد ${activeIndex + 1}`
                : `السؤال ${activeIndex + 1}`}
          </h2>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onUpdateSlide(activeIndex, {
                  ...activeSlide,
                  disabled: !activeSlide.disabled,
                });
              }}
              title={
                activeSlide.disabled
                  ? 'إعادة تفعيل هذه الشريحة لتظهر في الفيديو المُصدّر'
                  : 'استبعاد هذه الشريحة مؤقتاً من التصدير دون حذفها'
              }
              className={`flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSlide.disabled
                  ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                  : 'bg-[var(--surface)] hover:border-amber-400 border-[var(--pline)] text-[var(--ptxt)]'
              }`}
            >
              {activeSlide.disabled ? (
                <EyeOff className="w-3 h-3 text-amber-400" />
              ) : (
                <Eye className="w-3 h-3 text-[var(--pmuted)]" />
              )}
              <span>{activeSlide.disabled ? 'مستبعدة' : 'مفعّلة'}</span>
            </button>

            {(activeSlideType === 'multiple' || activeSlideType === 'multiple3' || activeSlideType === 'blitzRush') && (
              <button
                type="button"
                onClick={handleShuffleOptions}
                title="خلط ترتيب الخيارات عشوائياً"
                className="flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shuffle className="w-3 h-3 text-[var(--gold)]" />
                <span>خلط</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onDuplicateSlide(activeIndex)}
              title="تكرار السؤال"
              className="flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>تكرار</span>
            </button>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => void openSaveToFolderPopover()}
                title="حفظ الشريحة أو كل الشرائح في مجلد بالذاكرة"
                className={`flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  savePopoverOpen
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--surface)] hover:border-[#00B050] border-[var(--pline)] text-[#00B050] dark:text-[#6ee7b7]'
                }`}
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>حفظ بمجلد</span>
              </button>

              {savePopoverOpen && (
                <div className="absolute left-0 top-8 z-40 w-72 p-3 rounded-xl bg-[var(--panel)] border border-[#00B050]/60 shadow-2xl flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                      حفظ في مجلد الذاكرة
                    </span>
                    <button
                      type="button"
                      onClick={() => setSavePopoverOpen(false)}
                      className="text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <select
                      value={saveFolderId}
                      onChange={(e) => {
                        const fid = e.target.value;
                        setSaveFolderId(fid);
                        const found = vaultFolders.find((f) => f.id === fid);
                        if (found?.category) setSaveCategory(found.category);
                      }}
                      className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                    >
                      <option value="">بدون مجلد محدد</option>
                      {vaultFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.emoji || '📁'} {buildFolderBreadcrumb(f.id, vaultFolders)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setSaveCreatingFolder((v) => !v)}
                      title="إنشاء مجلد جديد"
                      className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                        saveCreatingFolder
                          ? 'bg-[#00B050] border-[#00B050] text-white'
                          : 'bg-[var(--surface)] border-[#00B050]/50 text-[#00B050]'
                      }`}
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {saveCreatingFolder && (
                    <input
                      type="text"
                      value={saveNewFolderName}
                      onChange={(e) => setSaveNewFolderName(e.target.value)}
                      placeholder="اكتب اسم المجلد الجديد هنا..."
                      autoFocus
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[#00B050] text-[11px] text-[var(--ptxt)]"
                    />
                  )}

                  <select
                    value={saveCategory}
                    onChange={(e) => setSaveCategory(e.target.value as QuizCategory)}
                    className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                  >
                    {QUIZ_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        التصنيف: {c.emoji} {c.label}
                      </option>
                    ))}
                  </select>

                  <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveAllowDuplicates}
                      onChange={(e) => setSaveAllowDuplicates(e.target.checked)}
                      className="w-3 h-3 accent-[#00B050]"
                    />
                    <span>السماح بالحفظ حتى مع التشابه</span>
                  </label>

                  {saveStatusNotice && (
                    <div className="px-2 py-1 rounded bg-[#00B050]/12 border border-[#00B050]/35 text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                      {saveStatusNotice}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleSaveSlidesToFolderAction('current')}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[11px] font-bold cursor-pointer"
                    >
                      حفظ هذه الشريحة
                    </button>
                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleSaveSlidesToFolderAction('all')}
                        className="py-1.5 px-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                      >
                        الكل ({slides.length})
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {onSplitSlideToProject && slides.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onSplitSlideToProject(activeIndex);
                }}
                title="فصل هذه الشريحة كمشروع مستقل تماماً"
                className="flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Split className="w-3 h-3" />
                <span>فصل كمشروع</span>
              </button>
            )}

            {onReorderSlide && slides.length > 1 && (
              <div className="flex items-center rounded-md border border-[var(--pline)] bg-[var(--surface)] overflow-hidden">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => onReorderSlide(activeIndex, activeIndex - 1)}
                  title="نقل للأمام"
                  aria-label="نقل للأمام"
                  className="h-7 px-1.5 text-[var(--ptxt)] hover:bg-[#00B050]/15 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= slides.length - 1}
                  onClick={() => onReorderSlide(activeIndex, activeIndex + 1)}
                  title="نقل للخلف"
                  aria-label="نقل للخلف"
                  className="h-7 px-1.5 text-[var(--ptxt)] hover:bg-[#00B050]/15 disabled:opacity-35 border-r border-[var(--pline)] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {slides.length > 1 ? (
              <button
                type="button"
                onClick={() => onDeleteSlide(activeIndex)}
                title="حذف هذا السؤال"
                className="flex items-center justify-center h-7 w-7 rounded-md bg-rose-500/12 hover:bg-rose-500/22 text-rose-400 border border-rose-500/35 transition-colors shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    badgeText: 'السؤال 1',
                    question: '',
                    imageDataUrl: undefined,
                    imageName: undefined,
                    imageChallengeMode: 'normal',
                    slideBgDataUrl: undefined,
                    slideBgName: undefined,
                    slideBgDimOpacity: undefined,
                    slideBgBlur: undefined,
                    slideBgFit: undefined,
                    options:
                      activeSlideType === 'trueFalse'
                        ? ['صح', 'خطأ', '', '']
                        : activeSlideType === 'versus'
                          ? ['الطرف الأول', 'الطرف الثاني', '', '']
                          : activeSlideType === 'clues'
                            ? ['التلميح الأول', 'التلميح الثاني', 'التلميح الثالث', 'الإجابة الصحيحة']
                            : activeSlideType === 'oddOneOut'
                              ? ['🍎', '🍏', '', '']
                              : activeSlideType === 'emojiPuzzle'
                                ? ['👑 🦁', 'فئة اللغز', 'الأسد الملك', '']
                                : ['', '', '', ''],
                    optionImages: undefined,
                    correctIndex:
                      activeSlideType === 'clues'
                        ? 3
                        : activeSlideType === 'oddOneOut'
                          ? 1
                          : activeSlideType === 'emojiPuzzle'
                            ? 2
                            : 0,
                    explanationText: '',
                    voiceover: undefined,
                  })
                }
                title="مسح حقول السؤال الحالي"
                className="flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>تفريغ</span>
              </button>
            )}
          </div>
        </div>

        {/* Slide Format Selector: Unlocked for viralTrends (all 13 games) & narrative */}
        {workspaceType === 'viralTrends' ? (
          <div className="flex flex-col gap-1.5 p-1.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center justify-between px-1 text-[10.5px]">
              <span className="font-bold text-[var(--pmuted)]">نوع اللعبة / التحدي:</span>
              <span className="font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                {VIRAL_GAME_OPTIONS.find((g) => g.id === activeSlideType)?.label ||
                  SLIDE_CARD_TYPE_LABELS[activeSlideType]}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
              {VIRAL_GAME_OPTIONS.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    switchSlideType(fmt.id);
                  }}
                  className={`py-1.5 px-1.5 rounded-md text-[10.5px] font-bold transition-colors whitespace-nowrap truncate cursor-pointer ${
                    activeSlideType === fmt.id
                      ? 'bg-[#00B050] text-white'
                      : 'bg-[var(--panel)]/60 text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>
        ) : workspaceMeta && workspaceType !== 'narrative' ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px]">
            <span className="text-[var(--pmuted)]">القسم النشط:</span>
            <span className="font-extrabold text-[#00B050] dark:text-[#6ee7b7] truncate">
              {workspaceMeta.label}
            </span>
          </div>
        ) : workspaceType === 'narrative' ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
            {(
              [
                { id: 'storyScene', label: 'قصة / وثائقي' },
                { id: 'topList', label: 'توب 5 / عد' },
                { id: 'tierList', label: '🏆 تير ليست' },
                { id: 'quoteCard', label: 'حكمة / اقتباس' },
                { id: 'dialogue', label: 'حوار ثنائي' },
              ] as { id: SlideType; label: string }[]
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  switchSlideType(fmt.id);
                }}
                className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeSlideType === fmt.id
                    ? 'bg-[var(--gold)] text-black'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
              {(
                [
                  { id: 'multiple', label: '4 خيارات' },
                  { id: 'multiple3', label: '3 خيارات' },
                  { id: 'trueFalse', label: 'صح أم خطأ' },
                  { id: 'clues', label: '3 تلميحات' },
                  { id: 'versus', label: 'مقارنة VS' },
                  ...VIRAL_GAME_OPTIONS.map((g) => ({ id: g.id, label: g.label })),
                ] as { id: SlideType; label: string }[]
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    switchSlideType(fmt.id);
                  }}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    activeSlideType === fmt.id
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
              {(
                [
                  { id: 'reminderKaraoke', label: '🌙 تذكير خام' },
                  { id: 'stickmanScene', label: '🕺 ستيكمان / أنيمي' },
                  { id: 'storyScene', label: '🎬 قصة / وثائقي' },
                  { id: 'topList', label: '🏆 توب 5 / عد' },
                  { id: 'quoteCard', label: '✨ حكمة / اقتباس' },
                  { id: 'dialogue', label: '💬 حوار ثنائي' },
                ] as { id: SlideType; label: string }[]
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    switchSlideType(fmt.id);
                  }}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    activeSlideType === fmt.id
                      ? 'bg-[var(--gold)] text-black'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Row 3: Collapsible 1-Line AI Voiceover Bar */}
        <div className="flex flex-col rounded-xl bg-[var(--surface)] border border-[var(--pline)] overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                disabled={isVoicing}
                onClick={() => {
                  triggerHaptic('medium');
                  void handleGenerateSlideAiVoice();
                }}
                title="توليد تعليق صوتي بالذكاء الاصطناعي لهذا السؤال"
                className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#00B050]/18 hover:bg-[#00B050]/30 disabled:opacity-50 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/45 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {voicingTarget === 'all' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                <span>{voicingTarget === 'all' ? voiceStepText : 'توليد صوت ذكي'}</span>
              </button>

              {slides.length > 1 && (
                <button
                  type="button"
                  disabled={isVoicing}
                  onClick={() => {
                    triggerHaptic('medium');
                    void handleBatchGenerateMissingVoices();
                  }}
                  title="توليد الأصوات الناقصة لجميع الشرائح دفعة واحدة"
                  className="flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--panel)] hover:border-[#00B050] disabled:opacity-50 text-[var(--ptxt)] border border-[var(--pline)] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {voicingTarget === 'batch' ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#00B050]" />
                  ) : (
                    <Volume2 className="w-3 h-3 text-[#00B050]" />
                  )}
                  <span>{voicingTarget === 'batch' ? voiceStepText : 'للكل'}</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsVoiceSettingsOpen((v) => !v)}
              className="flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--panel)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="text-[var(--gold)]">{activeVoiceLabel}</span>
              {isVoiceSettingsOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {isVoiceSettingsOpen && (
            <div className="flex flex-col gap-2 px-2.5 py-2 border-t border-[var(--pline)]/70 bg-[var(--panel)]/40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--pmuted)] whitespace-nowrap">
                  صوت المذيع الموحد:
                </span>
                <select
                  value={aiVoiceName}
                  disabled={isVoicing}
                  onChange={(e) => onAiVoiceChange(e.target.value as AiVoiceName)}
                  className="px-2.5 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--gold)] font-bold focus:border-[#00B050] focus:outline-none"
                >
                  {AI_VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--pmuted)] whitespace-nowrap">
                  نطاق التوليد:
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--panel)] border border-[var(--pline)]">
                  <button
                    type="button"
                    disabled={isVoicing}
                    onClick={() => setVoiceMode('questionAndAnswer')}
                    className={`px-2 py-1 rounded text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                      voiceMode === 'questionAndAnswer'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    السؤال والحل (2)
                  </button>
                  <button
                    type="button"
                    disabled={isVoicing}
                    onClick={() => setVoiceMode('full')}
                    className={`px-2 py-1 rounded text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                      voiceMode === 'full'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {activeSlideType === 'oddOneOut' || activeSlideType === 'emojiPuzzle'
                      ? '+ التحدي والحل (3)'
                      : activeSlideType === 'trueFalse' || activeSlideType === 'versus' || activeSlideType === 'higherLower'
                        ? '+ الطرفين والحل (4)'
                        : activeSlideType === 'clues' || activeSlideType === 'multiple3'
                          ? '+ 3 عناصر والحل (5)'
                          : '+ 4 خيارات والحل (6)'}
                  </button>
                </div>
              </div>

              {template && onUpdateTemplate && (
                <div className="flex flex-col gap-1.5 pt-1.5 border-t border-[var(--pline)]/60">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[11px] font-bold text-[var(--ptxt)]">
                      تحدي الصوتين: مذيع للسؤال + معلق ثانٍ للحل والمعلومة 🎙️
                    </span>
                    <input
                      type="checkbox"
                      checked={dualVoiceEnabled}
                      onChange={(e) => {
                        triggerHaptic('selection');
                        onUpdateTemplate({
                          ...template,
                          dualVoiceEnabled: e.target.checked,
                        });
                      }}
                      className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer"
                    />
                  </label>
                  {dualVoiceEnabled && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-[var(--pmuted)] whitespace-nowrap">
                        صوت المعلق الثاني (الحل والدليل):
                      </span>
                      <select
                        value={secondaryAiVoice}
                        disabled={isVoicing}
                        onChange={(e) =>
                          onUpdateTemplate({
                            ...template,
                            secondaryAiVoice: e.target.value as AiVoiceName,
                          })
                        }
                        className="px-2.5 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[#6ee7b7] font-bold focus:border-[#00B050] focus:outline-none"
                      >
                        {AI_VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="px-2 pb-2">
            <TtsQuotaBanner compact />
          </div>
        </div>
      </div>

      {voiceError && (
        <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {voiceError}
        </div>
      )}

      {/* Question / Scene Headline Text + MathLive Toggle + Per-Slide Question Audio */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--ptxt)]">
            {activeSlideType === 'reminderKaraoke'
              ? 'نص التذكير / الدعاء (يظهر كاريوكي كلمة بكلمة)'
              : activeSlideType === 'stickmanScene'
                ? 'جملة السرد في مشهد الستيكمان / الأنيمي'
                : activeSlideType === 'tierList'
                  ? 'عنوان التصنيف (ترتيب القوة S / A / B / C)'
                  : activeSlideType === 'quoteCard'
                    ? 'نص الاقتباس / الحكمة'
                    : activeSlideType === 'dialogue'
                      ? 'عنوان مشهد الحوار'
                      : isNarrativeMode
                        ? 'عنوان المشهد الرئيسي'
                        : 'نص السؤال'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMathTarget((t) => (t === 'question' ? null : 'question'))}
              title="فتح محرر معادلات الرياضيات (MathLive)"
              className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-bold cursor-pointer ${
                mathTarget === 'question'
                  ? 'bg-[#00B050] text-white border-[#00B050]'
                  : 'bg-[var(--surface)] hover:border-[var(--gold)] border-[var(--pline)] text-[var(--gold)]'
              }`}
            >
              <Calculator className="w-3 h-3" />
              <span>معادلة ∑</span>
            </button>

            <input
              ref={(el) => {
                fileInputsRef.current['question'] = el;
              }}
              type="file"
              accept="audio/*"
              onChange={(e) => void handleUploadVoiceover('question', e)}
              className="hidden"
            />
            {qClip ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.getContext();
                    void soundEngine.playClip(qClip, 1);
                  }}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-medium cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span className="font-mono-nums">{qClip.duration.toFixed(1)} ث</span>
                </button>
                <button
                  type="button"
                  onClick={() => removeVoiceover('question')}
                  title="حذف صوت السؤال"
                  className="p-1 rounded text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isVoicing}
                  onClick={() => void handleGenerateSingleFieldVoice('question')}
                  title="توليد صوت ذكي للسؤال"
                  className="p-1.5 rounded bg-[#00B050]/15 hover:bg-[#00B050]/28 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 cursor-pointer disabled:opacity-50"
                >
                  {voicingTarget === 'question' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                </button>
                <MicRecordButton
                  label="تسجيل"
                  fileNameBase={`mic-q-${activeIndex + 1}`}
                  disabled={isVoicing}
                  onRecorded={(clip) =>
                    setClipOnSlide(activeIndex, activeSlide, 'question', clip)
                  }
                  onError={(msg) => setVoiceError(msg)}
                />
                <button
                  type="button"
                  onClick={() => fileInputsRef.current['question']?.click()}
                  title="رفع ملف صوتي للسؤال"
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium cursor-pointer"
                >
                  <Upload className="w-3 h-3 text-[#00B050]" />
                  <span>ملف</span>
                </button>
              </>
            )}
          </div>
        </div>
        <textarea
          rows={2}
          value={activeSlide.question}
          onChange={(e) =>
            onUpdateSlide(activeIndex, { ...activeSlide, question: e.target.value })
          }
          placeholder="اكتب السؤال هنا... أو استخدم زر (معادلة ∑) لإدراج الكسور والجذور"
          className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-sm text-[var(--ptxt)] placeholder:text-[var(--pmuted)] resize-none leading-relaxed"
        />
        {mathTarget === 'question' && (
          <MathFieldInput
            initialText={activeSlide.question}
            mode="insertIntoText"
            onApply={(nextText) =>
              onUpdateSlide(activeIndex, { ...activeSlide, question: nextText })
            }
            onClose={() => setMathTarget(null)}
          />
        )}

        {/* Custom Per-Slide Images: Background OR Visual Element */}
        <div className="flex flex-col gap-2 pt-1">
          <input
            ref={(el) => {
              fileInputsRef.current['slideImage'] = el;
            }}
            type="file"
            accept="image/*"
            onChange={(e) => void handleUploadSlideImage(e)}
            className="hidden"
          />
          <input
            ref={(el) => {
              fileInputsRef.current['slideBgImage'] = el;
            }}
            type="file"
            accept="image/*"
            onChange={(e) => void handleUploadSlideBgImage(e)}
            className="hidden"
          />
          <input
            ref={(el) => {
              fileInputsRef.current['slideBgVideo'] = el;
            }}
            type="file"
            accept="video/mp4,video/webm,video/*"
            onChange={(e) => void handleUploadSlideBgVideo(e)}
            className="hidden"
          />
          <input
            ref={(el) => {
              fileInputsRef.current['revealImage'] = el;
            }}
            type="file"
            accept="image/*"
            onChange={(e) => void handleUploadRevealImage(e)}
            className="hidden"
          />

          {/* 0. Per-Slide Video B-Roll Background */}
          {activeSlide.slideBgVideoDataUrl && (
            <div className="flex flex-col gap-2 w-full p-2.5 rounded-lg bg-[var(--surface)] border border-sky-500/45">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-9 h-9 rounded-md bg-sky-500/15 border border-sky-500/45 flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4 text-sky-400" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-sky-400">
                      فيديو خلفية حي (B-Roll)
                    </span>
                    <span className="text-[10px] text-[var(--pmuted)] truncate">
                      {activeSlide.slideBgVideoName || 'مقطع فيديو للمشهد'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['slideBgVideo']?.click()}
                    title="استبدال فيديو المشهد"
                    className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-sky-400 text-[var(--ptxt)] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        slideBgVideoDataUrl: undefined,
                        slideBgVideoName: undefined,
                      })
                    }
                    title="حذف فيديو المشهد"
                    className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-rose-500 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 1. Custom Per-Slide Full Background */}
          {activeSlide.slideBgDataUrl && (
            <div className="flex flex-col gap-2 w-full p-2.5 rounded-lg bg-[var(--surface)] border border-[#00B050]/45">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={activeSlide.slideBgDataUrl}
                    alt="خلفية الشريحة"
                    className="w-9 h-9 rounded-md object-cover border border-[#00B050]/50 shrink-0"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                      خلفية مخصصة لهذه الشريحة
                    </span>
                    <span className="text-[11px] text-[var(--ptxt)] truncate">
                      {activeSlide.slideBgName || 'صورة خلفية من الجهاز'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        imageDataUrl: activeSlide.slideBgDataUrl,
                        imageName: activeSlide.slideBgName,
                        imagePlacement:
                          activeSlide.imagePlacement === 'slideBackground' ||
                          !activeSlide.imagePlacement
                            ? 'aboveBox'
                            : activeSlide.imagePlacement,
                        slideBgDataUrl: activeSlide.imageDataUrl,
                        slideBgName: activeSlide.imageName,
                      })
                    }
                    title="تحويل إلى عنصر مرئي"
                    className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[10px] font-semibold text-[var(--ptxt)] cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span className="hidden sm:inline">كعنصر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['slideBgImage']?.click()}
                    title="استبدال صورة الخلفية"
                    className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        slideBgDataUrl: undefined,
                        slideBgName: undefined,
                        slideBgDimOpacity: undefined,
                        slideBgBlur: undefined,
                        slideBgFit: undefined,
                      })
                    }
                    title="حذف خلفية الشريحة"
                    className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-[var(--panel)]/65 border border-[var(--pline)]/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                    <span className="whitespace-nowrap">تعتيم الخلفية:</span>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.05}
                      value={activeSlide.slideBgDimOpacity ?? 0.36}
                      onChange={(e) =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          slideBgDimOpacity: parseFloat(e.target.value),
                        })
                      }
                      className="flex-1 h-1 accent-[#00B050]"
                    />
                    <span className="font-mono-nums text-[var(--ptxt)] w-8 text-left">
                      {Math.round((activeSlide.slideBgDimOpacity ?? 0.36) * 100)}%
                    </span>
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                    <span className="whitespace-nowrap">ضبابية:</span>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={activeSlide.slideBgBlur ?? 0}
                      onChange={(e) =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          slideBgBlur: parseInt(e.target.value, 10),
                        })
                      }
                      className="flex-1 h-1 accent-[#00B050]"
                    />
                    <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                      {activeSlide.slideBgBlur ?? 0}px
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-[var(--pmuted)] whitespace-nowrap">
                      الاحتواء:
                    </span>
                    <div className="flex rounded bg-[var(--surface)] border border-[var(--pline)] p-0.5">
                      {(
                        [
                          { id: 'cover', label: 'ملء الشاشة' },
                          { id: 'contain', label: 'كاملة' },
                        ] as { id: ImageFitMode; label: string }[]
                      ).map((fm) => (
                        <button
                          key={fm.id}
                          type="button"
                          onClick={() =>
                            onUpdateSlide(activeIndex, {
                              ...activeSlide,
                              slideBgFit: fm.id,
                            })
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            (activeSlide.slideBgFit || 'cover') === fm.id
                              ? 'bg-[#00B050] text-white'
                              : 'text-[var(--pmuted)]'
                          }`}
                        >
                          {fm.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {onUpdateAllSlides && slides.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const bgSnapshot = {
                          slideBgDataUrl: activeSlide.slideBgDataUrl,
                          slideBgName: activeSlide.slideBgName,
                          slideBgDimOpacity: activeSlide.slideBgDimOpacity ?? 0.36,
                          slideBgBlur: activeSlide.slideBgBlur ?? 0,
                          slideBgFit: activeSlide.slideBgFit ?? 'cover',
                        };
                        onUpdateAllSlides((all) => all.map((sl) => ({ ...sl, ...bgSnapshot })));
                      }}
                      className="px-2 py-0.5 rounded bg-[#00B050]/12 border border-[#00B050]/40 text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
                    >
                      تطبيق الخلفية على الكل
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. Slide Visual Element / Illustration */}
          {activeSlide.imageDataUrl ? (
            <div className="flex flex-col gap-2 w-full p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={activeSlide.imageDataUrl}
                    alt="صورة الشريحة"
                    className={`w-9 h-9 rounded-md object-cover border border-[var(--pline)] shrink-0 ${
                      activeSlide.imageChallengeMode &&
                      activeSlide.imageChallengeMode !== 'normal' &&
                      activeSlide.imagePlacement !== 'slideBackground'
                        ? 'blur-[2px]'
                        : ''
                    }`}
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-bold text-[var(--gold)]">
                      {activeSlide.imagePlacement === 'slideBackground'
                        ? 'صورة الشريحة (وضع الخلفية)'
                        : 'عنصر مرئي داخل الشريحة'}
                    </span>
                    <span className="text-[11px] text-[var(--ptxt)] truncate">
                      {activeSlide.imageName || 'صورة مخصصة للشريحة'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        slideBgDataUrl: activeSlide.imageDataUrl,
                        slideBgName: activeSlide.imageName,
                        slideBgDimOpacity: activeSlide.slideBgDimOpacity ?? 0.36,
                        slideBgFit: activeSlide.imageFit ?? activeSlide.slideBgFit ?? 'cover',
                        imageDataUrl: activeSlide.slideBgDataUrl,
                        imageName: activeSlide.slideBgName,
                        imagePlacement:
                          activeSlide.imagePlacement === 'slideBackground'
                            ? 'aboveBox'
                            : activeSlide.imagePlacement,
                      })
                    }
                    title="نقل إلى خلفية الشريحة"
                    className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-semibold text-[var(--ptxt)] cursor-pointer"
                  >
                    <Layers className="w-3 h-3 text-[#00B050]" />
                    <span className="hidden sm:inline">للخلفية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['slideImage']?.click()}
                    title="استبدال الصورة"
                    className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        imageDataUrl: undefined,
                        imageName: undefined,
                        imageChallengeMode: 'normal',
                      })
                    }
                    title="حذف الصورة"
                    className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1.5 border-t border-[var(--pline)]/70">
                {/* Image Placement (Visual Element Positions vs Full Slide Background) */}
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-[var(--ptxt)]">
                    طريقة عرض الصورة في الشريحة:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                    {(
                      [
                        { id: 'aboveBox', label: 'فوق الصندوق' },
                        { id: 'insideBox', label: 'داخل الصندوق' },
                        { id: 'belowBox', label: 'تحت الصندوق' },
                        { id: 'slideBackground', label: 'خلفية للشريحة' },
                      ] as { id: QuestionImagePlacement; label: string }[]
                    ).map((pl) => {
                      const active = (activeSlide.imagePlacement || 'aboveBox') === pl.id;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() =>
                            onUpdateSlide(activeIndex, {
                              ...activeSlide,
                              imagePlacement: pl.id,
                            })
                          }
                          className={`py-1 px-1.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#00B050] text-white'
                              : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                          }`}
                        >
                          {pl.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Inside Box Sub-Layout */}
                {(activeSlide.imagePlacement || 'aboveBox') === 'insideBox' && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] font-medium text-[var(--pmuted)]">
                      ترتيب الصورة داخل صندوق السؤال:
                    </span>
                    <div className="grid grid-cols-5 gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                      {(
                        [
                          { id: 'belowText', label: 'أسفل النص' },
                          { id: 'aboveText', label: 'أعلى النص' },
                          { id: 'sideRight', label: 'يمين' },
                          { id: 'sideLeft', label: 'يسار' },
                          { id: 'backdrop', label: 'خلفية' },
                        ] as { id: QuestionImageInsideLayout; label: string }[]
                      ).map((sub) => {
                        const active = (activeSlide.imageInsideLayout || 'belowText') === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() =>
                              onUpdateSlide(activeIndex, {
                                ...activeSlide,
                                imageInsideLayout: sub.id,
                              })
                            }
                            className={`py-1 px-1 rounded text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                              active
                                ? 'bg-[#00B050] text-white'
                                : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                            }`}
                          >
                            {sub.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Background Dim & Blur when used directly as slideBackground */}
                {activeSlide.imagePlacement === 'slideBackground' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2 rounded-lg bg-[var(--panel)]/65 border border-[#00B050]/35">
                    <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                      <span className="whitespace-nowrap">تعتيم الخلفية:</span>
                      <input
                        type="range"
                        min={0}
                        max={0.85}
                        step={0.05}
                        value={activeSlide.slideBgDimOpacity ?? 0.36}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            slideBgDimOpacity: parseFloat(e.target.value),
                          })
                        }
                        className="flex-1 h-1 accent-[#00B050]"
                      />
                      <span className="font-mono-nums text-[var(--ptxt)] w-8 text-left">
                        {Math.round((activeSlide.slideBgDimOpacity ?? 0.36) * 100)}%
                      </span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                      <span className="whitespace-nowrap">ضبابية:</span>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        step={1}
                        value={activeSlide.slideBgBlur ?? 0}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            slideBgBlur: parseInt(e.target.value, 10),
                          })
                        }
                        className="flex-1 h-1 accent-[#00B050]"
                      />
                      <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                        {activeSlide.slideBgBlur ?? 0}px
                      </span>
                    </label>
                  </div>
                )}

                {/* Size, Fit, Radius, Position Controls */}
                <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-[var(--panel)]/65 border border-[var(--pline)]/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[var(--pmuted)] whitespace-nowrap">
                      حجم الصورة:
                    </span>
                    <div className="flex items-center gap-1 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageScale: Math.max(40, (activeSlide.imageScale ?? 100) - 8),
                          })
                        }
                        title="تصغير الصورة"
                        className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="range"
                        min={40}
                        max={180}
                        step={2}
                        value={activeSlide.imageScale ?? 100}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageScale: parseInt(e.target.value, 10),
                          })
                        }
                        className="flex-1 h-1 accent-[#00B050]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageScale: Math.min(180, (activeSlide.imageScale ?? 100) + 8),
                          })
                        }
                        title="تكبير الصورة"
                        className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="font-mono-nums text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] w-9 text-left">
                      {activeSlide.imageScale ?? 100}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-[var(--pmuted)] whitespace-nowrap">القص:</span>
                      <div className="flex flex-1 rounded bg-[var(--surface)] border border-[var(--pline)] p-0.5">
                        {(
                          [
                            { id: 'cover', label: 'ملء' },
                            { id: 'contain', label: 'كاملة' },
                          ] as { id: ImageFitMode; label: string }[]
                        ).map((fm) => (
                          <button
                            key={fm.id}
                            type="button"
                            onClick={() =>
                              onUpdateSlide(activeIndex, {
                                ...activeSlide,
                                imageFit: fm.id,
                              })
                            }
                            className={`flex-1 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                              (activeSlide.imageFit || 'cover') === fm.id
                                ? 'bg-[#00B050] text-white'
                                : 'text-[var(--pmuted)]'
                            }`}
                          >
                            {fm.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeSlide.imagePlacement !== 'slideBackground' && (
                      <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                        <span className="whitespace-nowrap">الحواف:</span>
                        <input
                          type="range"
                          min={0}
                          max={48}
                          step={2}
                          value={activeSlide.imageBorderRadius ?? 16}
                          onChange={(e) =>
                            onUpdateSlide(activeIndex, {
                              ...activeSlide,
                              imageBorderRadius: parseInt(e.target.value, 10),
                            })
                          }
                          className="flex-1 h-1 accent-[#00B050]"
                        />
                        <span className="font-mono-nums text-[var(--ptxt)] w-5">
                          {activeSlide.imageBorderRadius ?? 16}
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)]">
                      <span className="whitespace-nowrap">أفقي X:</span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={4}
                        value={activeSlide.imageOffsetX ?? 0}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageOffsetX: parseInt(e.target.value, 10),
                          })
                        }
                        className="flex-1 h-1 accent-[#00B050]"
                      />
                      <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                        {activeSlide.imageOffsetX ?? 0}
                      </span>
                    </label>
                    <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)]">
                      <span className="whitespace-nowrap">رأسي Y:</span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={4}
                        value={activeSlide.imageOffsetY ?? 0}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageOffsetY: parseInt(e.target.value, 10),
                          })
                        }
                        className="flex-1 h-1 accent-[#00B050]"
                      />
                      <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                        {activeSlide.imageOffsetY ?? 0}
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          imagePlacement: 'aboveBox',
                          imageInsideLayout: 'belowText',
                          imageScale: 100,
                          imageFit: 'cover',
                          imageBorderRadius: 16,
                          imageOffsetX: 0,
                          imageOffsetY: 0,
                        })
                      }
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-[10px] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>إعادة ضبط</span>
                    </button>

                    {onUpdateAllSlides && slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const snapshot = {
                            imagePlacement: activeSlide.imagePlacement ?? 'aboveBox',
                            imageInsideLayout: activeSlide.imageInsideLayout ?? 'belowText',
                            imageScale: activeSlide.imageScale ?? 100,
                            imageFit: activeSlide.imageFit ?? 'cover',
                            imageBorderRadius: activeSlide.imageBorderRadius ?? 16,
                            imageOffsetX: activeSlide.imageOffsetX ?? 0,
                            imageOffsetY: activeSlide.imageOffsetY ?? 0,
                          };
                          onUpdateAllSlides((all) => all.map((sl) => ({ ...sl, ...snapshot })));
                        }}
                        className="px-2 py-0.5 rounded bg-[#00B050]/12 border border-[#00B050]/40 text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
                      >
                        تطبيق إعدادات الصورة على الكل
                      </button>
                    )}
                  </div>
                </div>

                {/* Blurred Image Challenge (for foreground visual elements) */}
                {activeSlide.imagePlacement !== 'slideBackground' && (
                  <>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] font-semibold text-[var(--gold)]">
                        تحدي الصورة المموّهة:
                      </span>
                      <select
                        value={activeSlide.imageChallengeMode || 'normal'}
                        onChange={(e) =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            imageChallengeMode: e.target.value as ImageChallengeMode,
                          })
                        }
                        className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                      >
                        <option value="normal">عادي (واضحة فوراً)</option>
                        <option value="blurToClear">مموّهة وتنكشف عند الجواب 🔍</option>
                        <option value="gradualClear">توضح تدريجياً أثناء العد ⏳</option>
                        <option value="zoomOutReveal">تكبير عكسي تدريجي (Zoom Out 🔎)</option>
                        <option value="tileGridReveal">كشف المربعات المخفية (Puzzle 🧩)</option>
                        <option value="pixelMosaicReveal">تمويه بكسل متدرج (Mosaic 👾)</option>
                      </select>
                    </div>

                    {activeSlide.imageChallengeMode &&
                      activeSlide.imageChallengeMode !== 'normal' && (
                        <label className="flex items-center gap-2 text-[11px] text-[var(--pmuted)]">
                          <span className="whitespace-nowrap">درجة التمويه:</span>
                          <input
                            type="range"
                            min={12}
                            max={48}
                            step={2}
                            value={activeSlide.imageBlurStrength ?? 28}
                            onChange={(e) =>
                              onUpdateSlide(activeIndex, {
                                ...activeSlide,
                                imageBlurStrength: parseInt(e.target.value, 10),
                              })
                            }
                            className="flex-1 h-1"
                          />
                          <span className="font-mono-nums text-[var(--ptxt)]">
                            {activeSlide.imageBlurStrength ?? 28}
                          </span>
                        </label>
                      )}

                    {/* Spot-the-Difference Pinpoint Ring Coordinates */}
                    <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--pline)]/50">
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                          تحديد دائرة الاختلاف/الهدف بدقة على الصورة 🎯
                        </span>
                        <input
                          type="checkbox"
                          checked={Boolean(activeSlide.spotDiffTarget)}
                          onChange={(e) => {
                            triggerHaptic('selection');
                            onUpdateSlide(activeIndex, {
                              ...activeSlide,
                              spotDiffTarget: e.target.checked
                                ? { xPct: 50, yPct: 50, radiusPct: 12, label: '' }
                                : undefined,
                            });
                          }}
                          className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer"
                        />
                      </label>

                      {activeSlide.spotDiffTarget && (
                        <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                          <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                            <label className="flex flex-col gap-0.5 text-[var(--pmuted)]">
                              <div className="flex justify-between">
                                <span>أفقي (X)</span>
                                <span className="font-mono-nums text-[var(--ptxt)]">
                                  {Math.round(activeSlide.spotDiffTarget.xPct)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={8}
                                max={92}
                                step={1}
                                value={activeSlide.spotDiffTarget.xPct}
                                onChange={(e) =>
                                  onUpdateSlide(activeIndex, {
                                    ...activeSlide,
                                    spotDiffTarget: {
                                      ...activeSlide.spotDiffTarget!,
                                      xPct: parseInt(e.target.value, 10),
                                    },
                                  })
                                }
                              />
                            </label>
                            <label className="flex flex-col gap-0.5 text-[var(--pmuted)]">
                              <div className="flex justify-between">
                                <span>عمودي (Y)</span>
                                <span className="font-mono-nums text-[var(--ptxt)]">
                                  {Math.round(activeSlide.spotDiffTarget.yPct)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={8}
                                max={92}
                                step={1}
                                value={activeSlide.spotDiffTarget.yPct}
                                onChange={(e) =>
                                  onUpdateSlide(activeIndex, {
                                    ...activeSlide,
                                    spotDiffTarget: {
                                      ...activeSlide.spotDiffTarget!,
                                      yPct: parseInt(e.target.value, 10),
                                    },
                                  })
                                }
                              />
                            </label>
                          </div>
                          <div className="flex items-center gap-2 text-[10.5px]">
                            <label className="flex items-center gap-1.5 text-[var(--pmuted)] shrink-0">
                              <span>نصف القطر</span>
                              <input
                                type="range"
                                min={6}
                                max={28}
                                step={1}
                                value={activeSlide.spotDiffTarget.radiusPct ?? 12}
                                onChange={(e) =>
                                  onUpdateSlide(activeIndex, {
                                    ...activeSlide,
                                    spotDiffTarget: {
                                      ...activeSlide.spotDiffTarget!,
                                      radiusPct: parseInt(e.target.value, 10),
                                    },
                                  })
                                }
                                className="w-20"
                              />
                              <span className="font-mono-nums text-[var(--ptxt)]">
                                {Math.round(activeSlide.spotDiffTarget.radiusPct ?? 12)}%
                              </span>
                            </label>
                            <input
                              type="text"
                              value={activeSlide.spotDiffTarget.label || ''}
                              onChange={(e) =>
                                onUpdateSlide(activeIndex, {
                                  ...activeSlide,
                                  spotDiffTarget: {
                                    ...activeSlide.spotDiffTarget!,
                                    label: e.target.value,
                                  },
                                })
                              }
                              placeholder="وصف الاختلاف عند الكشف..."
                              className="flex-1 min-w-0 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] text-[10.5px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}

          {/* Quick Add Buttons Row (Background / Visual Element / AI Puzzle) */}
          <div className="flex flex-wrap items-center gap-1.5 w-full">
            {!activeSlide.slideBgDataUrl && (
              <button
                type="button"
                onClick={() => fileInputsRef.current['slideBgImage']?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] text-[11px] font-medium text-[var(--ptxt)] transition-colors cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-[#00B050]" />
                <span>+ صورة خلفية للشريحة</span>
              </button>
            )}
            {!activeSlide.slideBgVideoDataUrl && (
              <button
                type="button"
                onClick={() => fileInputsRef.current['slideBgVideo']?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-sky-400 border border-[var(--pline)] text-[11px] font-medium text-[var(--ptxt)] transition-colors cursor-pointer"
              >
                <Film className="w-3.5 h-3.5 text-sky-400" />
                <span>+ فيديو B-Roll للمشهد</span>
              </button>
            )}
            <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
              <Volume2 className="w-3 h-3 text-[var(--gold)] shrink-0" />
              <select
                value={activeSlide.sceneSfxId || 'none'}
                onChange={(e) => {
                  const nextSfx = e.target.value as BuiltInSfxId;
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    sceneSfxId: nextSfx === 'none' ? undefined : nextSfx,
                  });
                  if (nextSfx !== 'none') {
                    const ctx = soundEngine.getContext();
                    soundEngine.playBuiltInSfx(nextSfx, activeSlide.sceneSfxVolume ?? 0.55, ctx, ctx.destination, ctx.currentTime);
                  }
                }}
                title="مؤثر صوتي يشتغل عند بداية هذه الشريحة"
                className="bg-transparent text-[10.5px] font-semibold text-[var(--ptxt)] focus:outline-none cursor-pointer"
              >
                <option value="none">مؤثر دخول الشريحة: بدون</option>
                {BUILTIN_SFX_OPTIONS.filter((o) => o.id !== 'none').map((sfx) => (
                  <option key={sfx.id} value={sfx.id}>
                    {sfx.label}
                  </option>
                ))}
              </select>
            </div>
            {!activeSlide.imageDataUrl && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputsRef.current['slideImage']?.click()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[11px] font-medium text-[var(--pmuted)] hover:text-[var(--ptxt)] transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[var(--gold)]" />
                  <span>+ عنصر مرئي من الجهاز</span>
                </button>
                <button
                  type="button"
                  disabled={isGeneratingImage}
                  onClick={() => void handleGenerateSlidePuzzleImage()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050]/12 hover:bg-[#00B050]/22 border border-[#00B050]/45 disabled:opacity-50 text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer"
                >
                  {isGeneratingImage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isGeneratingImage ? 'جارٍ رسم اللغز...' : 'رسم صورة لغز بالذكاء 🔍'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isGeneratingImage}
                  onClick={() =>
                    void handleGenerateSlideSceneImage(
                      activeSlideType === 'storyScene'
                        ? 'documentary'
                        : activeSlideType === 'silhouetteGuess'
                          ? 'silhouette'
                          : 'spotDiff'
                    )
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] disabled:opacity-50 text-[11px] font-bold text-[var(--ptxt)] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
                  <span>
                    {activeSlideType === 'storyScene'
                      ? 'رسم مشهد وثائقي 16:9 🎬'
                      : activeSlideType === 'silhouetteGuess'
                        ? 'توليد ظل شفاف بالذكاء 🕶️'
                        : 'رسم أين الفرق بالذكاء 🆚'}
                  </span>
                </button>
              </>
            )}
          </div>

          {/* 3. Dedicated Answer Reveal Proof Image (crossfades cleanly on reveal) */}
          {activeSlide.revealImageDataUrl ? (
            <div className="flex items-center justify-between gap-2 w-full p-2.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/45">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={activeSlide.revealImageDataUrl}
                  alt="صورة كشف اللغز"
                  className="w-10 h-10 rounded-md object-cover border border-[#00B050]/60 shrink-0"
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-[10.5px] font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                    🔍 صورة كشف اللغز والإثبات (تظهر عند الحل)
                  </span>
                  <span className="text-[11px] text-[var(--ptxt)] truncate">
                    {activeSlide.revealImageName || 'صورة التوضيح عند الكشف'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isGeneratingImage}
                  onClick={() => void handleGenerateSlideRevealImage()}
                  title="إعادة رسم صورة كشف اللغز بالذكاء"
                  className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[#00B050] cursor-pointer"
                >
                  {isGeneratingImage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputsRef.current['revealImage']?.click()}
                  title="استبدال صورة الكشف"
                  className="p-1.5 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      revealImageDataUrl: undefined,
                      revealImageName: undefined,
                    })
                  }
                  title="حذف صورة كشف اللغز"
                  className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 w-full">
              <button
                type="button"
                onClick={() => fileInputsRef.current['revealImage']?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] text-[11px] font-medium text-[var(--ptxt)] transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#00B050]" />
                <span>+ صورة كشف اللغز عند الحل</span>
              </button>
              <button
                type="button"
                disabled={isGeneratingImage}
                onClick={() => void handleGenerateSlideRevealImage()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 hover:bg-[#00B050]/20 border border-[#00B050]/40 disabled:opacity-50 text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer"
              >
                {isGeneratingImage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>✨ رسم صورة كشف اللغز بالذكاء</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Options / Clues / Versus / Narrative Highlights */}
      {isNarrativeMode && (
        <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--gold)]/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--gold)]">
              مدة بقاء هذا المشهد على الشاشة:
            </span>
            <span className="text-xs font-mono-nums font-extrabold text-[var(--ptxt)]">
              {(activeSlide.sceneDurationSec ?? 6).toFixed(1)} ثانية
            </span>
          </div>
          <input
            type="range"
            min={2.5}
            max={25}
            step={0.5}
            value={activeSlide.sceneDurationSec ?? 6}
            onChange={(e) =>
              onUpdateSlide(activeIndex, {
                ...activeSlide,
                sceneDurationSec: parseFloat(e.target.value),
              })
            }
            className="w-full h-1.5 accent-[#00B050]"
          />
          {activeSlideType === 'reminderKaraoke' && (
            <div className="flex flex-col gap-2.5 pt-1 border-t border-[var(--pline)]/60">
              <div className="flex flex-col gap-1.5">
                <span className="text-[10.5px] font-bold text-[var(--pmuted)]">
                  الجو البصري لمشهد التذكير:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'dawnMist', label: '🌅 فجر وخشوع' },
                      { id: 'starryNight', label: '🌌 ليل ونجوم' },
                      { id: 'emeraldMosque', label: '🕌 زمردي روحاني' },
                      { id: 'rainCalm', label: '🌧️ مطر وسكينة' },
                      { id: 'goldenDesert', label: '🏜️ غسق ذهبي' },
                    ] as { id: ReminderMoodId; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, { ...activeSlide, reminderMood: m.id })
                      }
                      className={`py-1.5 px-2 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors ${
                        (activeSlide.reminderMood || 'dawnMist') === m.id
                          ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                          : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Direct Recitation Audio Upload + Word-by-Word AI Alignment */}
              <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[var(--panel)] border border-[#00B050]/35">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                    🎙️ تلاوة الدعاء ومزامنة الكاريوكي كلمة بكلمة
                  </span>
                  {qClip ? (
                    <span className="text-[10px] font-mono-nums font-bold text-[var(--gold)]">
                      ملف مرفق ({qClip.duration.toFixed(1)} ث)
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--pmuted)]">
                      بدون صوت مرفق بعد
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['question']?.click()}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#00B050]" />
                    <span>{qClip ? 'تغيير ملف التلاوة' : 'رفع صوت التلاوة / الدعاء'}</span>
                  </button>
                  <MicRecordButton
                    compact
                    fileNameBase={`dua-mic-${activeIndex + 1}`}
                    disabled={isVoicing || isAligningAudio}
                    onRecorded={(clip) =>
                      setClipOnSlide(activeIndex, activeSlide, 'question', clip)
                    }
                    onError={(msg) => setAlignAudioNotice(msg)}
                  />
                  {qClip && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.getContext();
                        void soundEngine.playClip(qClip, 1);
                      }}
                      className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-bold cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>تشغيل</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isAligningAudio || !qClip}
                    onClick={() => void handleAlignReminderAudioWithAi()}
                    title="استخراج وقت نطق كل كلمة من التلاوة الصوتية بالذكاء الاصطناعي"
                    className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    {isAligningAudio ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isAligningAudio ? 'جارٍ مزامنة الصوت...' : 'مزامنة ذكية مع الصوت (AI)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isAligningAudio}
                    onClick={handleApplyUniformReminderTimings}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--gold)]" />
                    <span>توزيع متوازن تلقائي</span>
                  </button>
                </div>

                {activeSlide.reminderWordTimings && activeSlide.reminderWordTimings.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#00B050]/12 border border-[#00B050]/35 text-[10.5px]">
                    <span className="font-bold text-[#00B050] dark:text-[#6ee7b7] font-mono-nums">
                      ✓ تمت مزامنة {activeSlide.reminderWordTimings.length} كلمة بدقة
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          reminderWordTimings: undefined,
                        })
                      }
                      className="text-rose-400 hover:underline font-bold cursor-pointer"
                    >
                      مسح المزامنة
                    </button>
                  </div>
                )}

                {alignAudioNotice && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]">
                    {alignAudioNotice}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSlideType === 'stickmanScene' && (
            <div className="flex flex-col gap-2.5 pt-1 border-t border-[var(--pline)]/60">
              {/* Visual Storyboard Scene Strip */}
              {slides.length > 1 && (
                <div className="flex flex-col gap-1 p-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                  <div className="flex items-center justify-between text-[10px] font-bold text-[var(--pmuted)]">
                    <span>تسلسل مشاهد القصة (Storyboard · {slides.length} مشاهد):</span>
                    <span className="font-mono-nums text-[var(--gold)]">
                      المشهد {activeIndex + 1} / {slides.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {slides.map((sl, sIdx) => {
                      const cur = sIdx === activeIndex;
                      return (
                        <button
                          key={sl.id}
                          type="button"
                          onClick={() => onSelectSlide(sIdx)}
                          className={`flex flex-col items-start gap-0.5 px-2 py-1.5 rounded-lg border text-right shrink-0 min-w-[84px] max-w-[116px] cursor-pointer transition-colors ${
                            cur
                              ? 'bg-[#00B050]/16 border-[#00B050] text-[var(--ptxt)]'
                              : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full gap-1 text-[10px] font-extrabold">
                            <span>{getSceneActionEmoji(sl.sceneAction)} #{sIdx + 1}</span>
                            <span className="font-mono-nums text-[9px] opacity-80">
                              {(sl.sceneDurationSec ?? 5.5).toFixed(1)}ث
                            </span>
                          </div>
                          <span className="text-[9.5px] truncate w-full">
                            {(sl.question || 'مشهد فارغ').trim()}
                          </span>
                          <span className="text-[9px] text-[var(--gold)] font-semibold">
                            🎥 {getCameraMotionLabel(sl.sceneCameraMotion)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlide(activeIndex, { ...activeSlide, sceneActorStyle: 'stickman' })
                  }
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                    (activeSlide.sceneActorStyle || 'stickman') === 'stickman'
                      ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                  }`}
                >
                  🕺 شخصية ستيكمان
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlide(activeIndex, { ...activeSlide, sceneActorStyle: 'animeHero' })
                  }
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                    activeSlide.sceneActorStyle === 'animeHero'
                      ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                  }`}
                >
                  🌸 بطل أنيمي 2D
                </button>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10.5px] font-bold text-[var(--pmuted)]">
                  حركة وتعابير الشخصية في هذا المشهد:
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'explain', label: '🗣️ يشرح' },
                      { id: 'shock', label: '😱 مندهش' },
                      { id: 'think', label: '🤔 يفكر' },
                      { id: 'question', label: '❓ يتساءل' },
                      { id: 'celebrate', label: '🙌 يحتفل' },
                      { id: 'pray', label: '🤲 خاشع' },
                    ] as { id: SceneCharacterAction; label: string }[]
                  ).map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, { ...activeSlide, sceneAction: act.id })
                      }
                      className={`py-1.5 px-1.5 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                        (activeSlide.sceneAction || 'explain') === act.id
                          ? 'bg-[var(--gold)] text-black border-[var(--gold)]'
                          : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                      }`}
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10.5px] font-bold text-[var(--pmuted)]">
                  حركة الكاميرا لهذا المشهد (Camera Motion):
                </span>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { id: 'static', label: 'ثابت' },
                      { id: 'zoomIn', label: 'تقريب' },
                      { id: 'zoomOut', label: 'تباعد' },
                      { id: 'panLeft', label: 'تمرير' },
                      { id: 'shake', label: 'اهتزاز' },
                    ] as { id: SceneCameraMotion; label: string }[]
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          sceneCameraMotion: cam.id,
                        })
                      }
                      className={`py-1.5 px-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                        (activeSlide.sceneCameraMotion || 'static') === cam.id
                          ? 'bg-[#00B050] text-white border-[#00B050]'
                          : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)]'
                      }`}
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(activeSlideType === 'dialogue' || activeSlideType === 'fakeText') && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--pline)]/60">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-[var(--pmuted)]">اسم المتحدث 1</span>
                <input
                  type="text"
                  value={activeSlide.speakerNames?.[0] ?? (activeSlideType === 'fakeText' ? 'المرسل' : 'المذيع')}
                  onChange={(e) =>
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      speakerNames: [
                        e.target.value,
                        activeSlide.speakerNames?.[1] ??
                          (activeSlideType === 'fakeText' ? 'المستلم' : 'الخبير'),
                      ],
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-[var(--pmuted)]">اسم المتحدث 2</span>
                <input
                  type="text"
                  value={activeSlide.speakerNames?.[1] ?? (activeSlideType === 'fakeText' ? 'المستلم' : 'الخبير')}
                  onChange={(e) =>
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      speakerNames: [
                        activeSlide.speakerNames?.[0] ??
                          (activeSlideType === 'fakeText' ? 'المرسل' : 'المذيع'),
                        e.target.value,
                      ],
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                />
              </label>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--ptxt)]">
            {activeSlideType === 'reminderKaraoke'
              ? 'مصدر التذكير / الآية (اختياري)'
              : activeSlideType === 'tierList'
                ? 'عناصر التصنيف الأربعة (S الأعلى ← C الأقل)'
                : activeSlideType === 'quoteCard'
                  ? 'مصدر الاقتباس / وصف إضافي (اختياري)'
                  : activeSlideType === 'dialogue'
                    ? 'أسطر الحوار المتبادلة (حتى 4 جمل)'
                    : activeSlideType === 'fakeText'
                      ? 'رسائل محادثة الشات (حتى 4 رسائل متبادلة)'
                      : activeSlideType === 'stroopTest'
                        ? 'إعدادات اختبار ستروب (الكلمة · لون الحبر · نص الحل)'
                        : activeSlideType === 'memoryFlash'
                          ? 'إعدادات الذاكرة (9 رموز بمسافة · الهدف · رقم الخانة 1-9)'
                          : activeSlideType === 'wouldYouRather'
                            ? 'خيارا لو خيّروك + نسبة تصويت الخيار الأول (%)'
                            : activeSlideType === 'wordCipher'
                              ? 'إعدادات شفرة الحروف (الكلمة السرية · تلميح 1 · تلميح 2)'
                              : activeSlideType === 'opticalIllusion'
                                ? 'إعدادات الخداع البصري (تعليمة التركيز · الحقيقة · النمط)'
                                : activeSlideType === 'bracket'
                                  ? 'المنافسون الأربعة في التصفيات (حدد البطل بالأخضر 🏆)'
                                  : activeSlideType === 'barRace'
                                    ? 'سباق الأرقام (الاسم | الرقم · حدد الفائز #1 🥇)'
                                    : isNarrativeMode
                                      ? 'نقاط الشاشة الداعمة (تظهر بالتتابع · اتركها فارغة لعرض السرد فقط)'
                                      : activeSlideType === 'oddOneOut'
                                        ? 'إعدادات شبكة الاختلاف (المتكرر · الدخيل · تلميح)'
                                        : activeSlideType === 'emojiPuzzle'
                                          ? 'إعدادات لغز الإيموجي (الرموز · الفئة · الحل النهائي)'
                                          : activeSlideType === 'higherLower'
                                            ? 'المقارنة والأسعار/الأرقام (الأول مقابل الثاني)'
                                            : activeSlideType === 'elimination'
                                              ? 'الأبواب الأربعة (حدد الباب الناجي الوحيد بالأخضر 👑)'
                                              : activeSlideType === 'trueFalse'
                                                ? 'خيارا صح أو خطأ (حدد الإجابة الصحيحة)'
                                                : activeSlideType === 'versus'
                                                  ? 'الطرفان المتنافسان VS (حدد الطرف الفائز بالأخضر)'
                                                    : activeSlideType === 'clues'
                                                      ? 'التلميحات الثلاثة + بطاقة الإجابة النهائية'
                                                      : activeSlideType === 'silhouetteGuess'
                                                        ? 'بطاقة تخمين الظل (الإجابة الصحيحة + تلميح إضافي)'
                                                        : activeSlideType === 'connectionLink'
                                                          ? 'الكلمات الأربع المرتبطة (أدخل الرابط النهائي في التفسير أسفله)'
                                                          : activeSlideType === 'teamBattle'
                                                            ? 'مبارزة الفريقين (الخياران 1-2 للإجابة + حدد الفريق الفائز 🔴/🔵)'
                                                            : activeSlideType === 'blitzRush'
                                                              ? 'الخيارات الأربعة السريعة (وضع البرق 3 ثوانٍ ⚡)'
                                                              : activeSlideType === 'multiple3'
                                                                ? 'الخيارات الثلاثة (حدد الصحيح · ✨ صوت · 🖼️ صورة)'
                                                                : 'الخيارات الأربعة (حدد الصحيح · ✨ صوت · 🖼️ صورة)'}
          </span>
        </div>

        {activeSlideType === 'higherLower' && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <span className="text-[11px] font-bold text-[var(--pmuted)]">
              هل العنصر الثاني أعلى أم أقل من الأول؟
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, { ...activeSlide, correctIndex: 0 });
                }}
                className={`px-3 py-1 rounded-lg border text-xs font-extrabold cursor-pointer ${
                  activeSlide.correctIndex === 0
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                }`}
              >
                ⬆️ أعلى
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, { ...activeSlide, correctIndex: 1 });
                }}
                className={`px-3 py-1 rounded-lg border text-xs font-extrabold cursor-pointer ${
                  activeSlide.correctIndex === 1
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                }`}
              >
                ⬇️ أقل
              </button>
            </div>
          </div>
        )}

        {activeSlideType === 'wordCipher' && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <span className="text-[11px] font-bold text-[var(--pmuted)]">
              نمط عرض الكلمة السرية:
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, { ...activeSlide, cipherVisualMode: 'tiles' });
                }}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  (activeSlide.cipherVisualMode || 'tiles') === 'tiles'
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                }`}
              >
                🔤 مربعات الحروف
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, { ...activeSlide, cipherVisualMode: 'opticalGrid' });
                }}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  activeSlide.cipherVisualMode === 'opticalGrid'
                    ? 'bg-[var(--gold)] border-[var(--gold)] text-[#0c0c0c]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                }`}
              >
                👀 شبكة بصرية مموهة («لغز فقط»)
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {(activeSlideType === 'trueFalse' ||
          activeSlideType === 'versus' ||
          activeSlideType === 'silhouetteGuess'
            ? [0, 1]
            : activeSlideType === 'quoteCard'
              ? [0]
              : activeSlideType === 'clues' ||
                  activeSlideType === 'multiple3' ||
                  activeSlideType === 'oddOneOut' ||
                  activeSlideType === 'emojiPuzzle' ||
                  activeSlideType === 'stroopTest' ||
                  activeSlideType === 'memoryFlash' ||
                  activeSlideType === 'wouldYouRather' ||
                  activeSlideType === 'wordCipher' ||
                  activeSlideType === 'opticalIllusion'
                ? [0, 1, 2]
                : [0, 1, 2, 3]
          ).map((optIdx) => {
            const isClueMode = activeSlideType === 'clues';
            const isVersusMode = activeSlideType === 'versus';
            const isOddMode = activeSlideType === 'oddOneOut';
            const isEmojiMode = activeSlideType === 'emojiPuzzle';
            const isHigherLowerMode = activeSlideType === 'higherLower';
            const isEliminationMode = activeSlideType === 'elimination';
            const isStroopMode = activeSlideType === 'stroopTest';
            const isMemoryMode = activeSlideType === 'memoryFlash';
            const isWouldYouRatherMode = activeSlideType === 'wouldYouRather';
            const isWordCipherMode = activeSlideType === 'wordCipher';
            const isIllusionMode = activeSlideType === 'opticalIllusion';
            const isBracketMode = activeSlideType === 'bracket';
            const isBarRaceMode = activeSlideType === 'barRace';
            const isSilhouetteMode = activeSlideType === 'silhouetteGuess';
            const isConnectionMode = activeSlideType === 'connectionLink';
            const isTeamBattleMode = activeSlideType === 'teamBattle';
            const noWinnerPicker =
              isClueMode ||
              isNarrativeMode ||
              isOddMode ||
              isEmojiMode ||
              isHigherLowerMode ||
              isStroopMode ||
              isMemoryMode ||
              isWouldYouRatherMode ||
              isWordCipherMode ||
              isIllusionMode ||
              isSilhouetteMode ||
              isConnectionMode;
            const isCorrect =
              isOddMode
                ? optIdx === 1
                : isEmojiMode || isStroopMode || isMemoryMode
                  ? optIdx === 2
                  : isHigherLowerMode
                    ? optIdx === 3
                    : isWordCipherMode || isSilhouetteMode
                      ? optIdx === 0
                      : isIllusionMode
                        ? optIdx === 1
                        : isTeamBattleMode
                          ? optIdx < 2 && activeSlide.correctIndex === optIdx
                          : !noWinnerPicker && activeSlide.correctIndex === optIdx;
            const optClip = activeSlide.voiceover?.options?.[optIdx];
            const optImg = activeSlide.optionImages?.[optIdx];
            const inputKey = `opt-${optIdx}`;
            const imgInputKey = `optImg-${optIdx}`;
            const isMathOpen = mathTarget === optIdx;

            const badgeLabel = isNarrativeMode
              ? activeSlideType === 'tierList'
                ? (['S 🏆', 'A 🔥', 'B ⚡', 'C 💤'][optIdx] ?? `${optIdx + 1}`)
                : activeSlideType === 'dialogue' || activeSlideType === 'fakeText'
                  ? optIdx % 2 === 0
                    ? activeSlide.speakerNames?.[0] || (activeSlideType === 'fakeText' ? 'مرسل 1' : 'متحدث 1')
                    : activeSlide.speakerNames?.[1] || (activeSlideType === 'fakeText' ? 'مرسل 2' : 'متحدث 2')
                  : activeSlideType === 'quoteCard'
                    ? 'القائل'
                    : `نقطة ${optIdx + 1}`
              : isOddMode
                ? ['المتكرر', 'الدخيل ✓', 'تلميح'][optIdx] ?? `${optIdx + 1}`
                : isEmojiMode
                  ? ['الإيموجي', 'الفئة', 'الحل ✓'][optIdx] ?? `${optIdx + 1}`
                  : isStroopMode
                    ? ['الكلمة', 'لون الحبر', 'كشف اللون ✓'][optIdx] ?? `${optIdx + 1}`
                    : isMemoryMode
                      ? ['الرموز (9)', 'الهدف', 'رقم الخانة ✓'][optIdx] ?? `${optIdx + 1}`
                      : isWouldYouRatherMode
                        ? ['خيار 1', 'خيار 2', 'نسبة 1 %'][optIdx] ?? `${optIdx + 1}`
                        : isWordCipherMode
                          ? ['الكلمة ✓', 'تلميح 1', 'تلميح 2'][optIdx] ?? `${optIdx + 1}`
                          : isIllusionMode
                            ? ['التعليمة', 'الحقيقة ✓', 'النمط'][optIdx] ?? `${optIdx + 1}`
                            : isHigherLowerMode
                              ? ['العنصر 1', 'قيمة 1', 'العنصر 2', 'قيمة 2 ✓'][optIdx] ?? `${optIdx + 1}`
                              : isSilhouetteMode
                                ? ['الإجابة ✓', 'تلميح'][optIdx] ?? `${optIdx + 1}`
                                : isConnectionMode
                                  ? `كلمة ${optIdx + 1}`
                                  : isTeamBattleMode
                                    ? ['أحمر 🔴', 'أزرق 🔵', 'اسم 1', 'اسم 2'][optIdx] ?? `${optIdx + 1}`
                                    : isClueMode
                                      ? `تلميح ${optIdx + 1}`
                                      : isVersusMode
                                        ? optIdx === 0
                                          ? 'طرف 1'
                                          : 'طرف 2'
                                        : isEliminationMode
                                          ? `باب ${optIdx + 1}`
                                          : isBracketMode
                                            ? `منافس ${optIdx + 1}`
                                            : isBarRaceMode
                                              ? `شريط ${optIdx + 1}`
                                              : OPTION_LETTERS[optIdx];

            const placeholderText = isNarrativeMode
              ? activeSlideType === 'tierList'
                ? ['الأقوى / المركز الأسطوري S...', 'مرتبة A...', 'مرتبة B...', 'أضعف خيار C...'][optIdx]
                : activeSlideType === 'dialogue' || activeSlideType === 'fakeText'
                  ? `رسالة ${optIdx % 2 === 0 ? activeSlide.speakerNames?.[0] || 'المرسل 1' : activeSlide.speakerNames?.[1] || 'المرسل 2'}...`
                  : activeSlideType === 'quoteCard'
                    ? 'اسم القائل أو المرجع...'
                    : `نقطة قصيرة ${optIdx + 1} (اختياري)...`
              : isOddMode
                ? ['الإيموجي أو الرمز المتكرر (مثال: 🍎)...', 'الإيموجي المختلف الذي يكشف الحل (مثال: 🍏)...', 'تلميح بسيط يظهر فوق الشبكة (اختياري)...'][optIdx]
                : isEmojiMode
                  ? ['رموز الإيموجي مفصولة بمسافة (مثال: 👑 🦁)...', 'تلميح الفئة (مثال: فيلم شهير)...', 'الإجابة النهائية التي تنكشف...'][optIdx]
                  : isStroopMode
                    ? ['الكلمة المكتوبة (مثال: أحمر)...', 'لون الحبر الفعلي (مثال: أزرق)...', 'نص الإجابة عند الكشف (مثال: اللون هو: أزرق 🔵)...'][optIdx]
                    : isMemoryMode
                      ? ['9 رموز مفصولة بمسافة (مثال: 🦁 🍎 🚗 ⭐ ⚽ 🔥 👑 🎸 🚀)...', 'الرمز المطلوب تذكره (مثال: 👑)...', 'رقم الخانة الصحيحة من 1 إلى 9 (مثال: 7)...'][optIdx]
                      : isWouldYouRatherMode
                        ? ['الخيار الأول (مثال: قراءة الأفكار)...', 'الخيار الثاني (مثال: الاختفاء)...', 'نسبة تصويت الخيار الأول من 5 إلى 95 (مثال: 64)...'][optIdx]
                        : isWordCipherMode
                          ? ['الكلمة السرية المطلوب تخمينها (مثال: فلسطين)...', 'التلميح الأول الظاهر...', 'تلميح إضافي قصير (اختياري)...'][optIdx]
                          : isIllusionMode
                            ? ['جملة التحدي فوق الخداع (مثال: حدّق في + 5 ثوانٍ)...', 'الحقيقة التي تنكشف بالنهاية...', 'النمط: spiral أو movingDots أو breathingRings...'][optIdx]
                            : isHigherLowerMode
                              ? ['اسم العنصر الأول (مثال: برج خليفة)...', 'قيمته (مثال: 828 متر)...', 'اسم العنصر الثاني (مثال: برج إيفل)...', 'قيمته الحقيقية (مثال: 330 متر)...'][optIdx]
                              : isSilhouetteMode
                                ? ['اسم الشخصية / الحيوان / المعلم (تُكشف عند الإجابة)...', 'تلميح قصير يظهر قبل الكشف (اختياري)...'][optIdx]
                                : isConnectionMode
                                  ? `الكلمة أو الدليل رقم ${optIdx + 1}...`
                                  : isTeamBattleMode
                                    ? [
                                        'جواب أو حجة الفريق الأحمر 🔴...',
                                        'جواب أو حجة الفريق الأزرق 🔵...',
                                        'اسم الفريق الأول (اختياري، افتراضي: الفريق الأحمر)...',
                                        'اسم الفريق الثاني (اختياري، افتراضي: الفريق الأزرق)...',
                                      ][optIdx]
                                    : isClueMode
                                      ? optIdx === 0
                                        ? 'التلميح الأول (غريب أو بعيد قليلاً)'
                                        : optIdx === 1
                                          ? 'التلميح الثاني (أقرب للحل)'
                                          : 'التلميح الثالث (واضح جداً)'
                                      : isVersusMode
                                        ? optIdx === 0
                                          ? 'اسم الطرف الأول (يمين)'
                                          : 'اسم الطرف الثاني (يسار)'
                                        : isEliminationMode
                                          ? isCorrect
                                            ? 'الباب الناجي الصحيح 👑'
                                            : `باب فخ يُقصى ❌ (${optIdx + 1})`
                                          : isBracketMode
                                            ? `اسم المنافس ${optIdx + 1}...`
                                            : isBarRaceMode
                                              ? `الاسم | القيمة الرقمية (مثال: برج خليفة | 828)...`
                                              : isCorrect
                                                ? 'الجواب الصحيح'
                                                : `خيار خاطئ ${optIdx + 1}`;

            const disableTeamNamePicker = isTeamBattleMode && optIdx >= 2;
            return (
              <div key={optIdx} className="flex flex-col gap-1.5">
                <div
                  className={`flex items-center gap-1.5 p-1.5 rounded-xl border transition-colors ${
                    isCorrect
                      ? 'bg-[#00B050]/12 border-[#00B050]'
                      : 'bg-[var(--surface)] border-[var(--pline)]'
                  }`}
                >
                  {noWinnerPicker || disableTeamNamePicker ? (
                    <span className={`flex items-center justify-center min-w-[54px] h-9 px-2 rounded-lg text-[11px] font-bold border shrink-0 ${
                      isCorrect
                        ? 'bg-[#00B050] text-white border-[#00B050]'
                        : 'bg-[var(--panel)] text-[var(--gold)] border-[var(--pline)]'
                    }`}>
                      {badgeLabel}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          correctIndex: optIdx as 0 | 1 | 2 | 3,
                        });
                      }}
                      title="تحديد كإجابة صحيحة"
                      className={`flex items-center justify-center gap-1 min-w-[52px] h-9 px-2 rounded-lg text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                        isCorrect
                          ? 'bg-[#00B050] text-white'
                          : 'bg-[var(--panel)] text-[var(--pmuted)] hover:text-[var(--ptxt)] border border-[var(--pline)]'
                      }`}
                    >
                      {isCorrect ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            {isVersusMode || isTeamBattleMode ? 'فائز' : isEliminationMode ? 'ناجٍ' : 'صحيح'}
                          </span>
                        </>
                      ) : (
                        <span>{badgeLabel}</span>
                      )}
                    </button>
                  )}

                  <input
                    type="text"
                    value={activeSlide.options[optIdx]}
                    onChange={(e) => updateOption(optIdx, e.target.value)}
                    placeholder={placeholderText}
                    className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm text-[var(--ptxt)] placeholder:text-[var(--pmuted)] focus:outline-none"
                  />

                  <input
                    ref={(el) => {
                      fileInputsRef.current[imgInputKey] = el;
                    }}
                    type="file"
                    accept="image/*"
                    onChange={(e) =>
                      void handleUploadOptionImage(optIdx as 0 | 1 | 2 | 3, e)
                    }
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current[imgInputKey]?.click()}
                    title="إضافة أو تغيير صورة الخيار"
                    className={`p-1.5 rounded-lg border shrink-0 cursor-pointer ${
                      optImg?.dataUrl
                        ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                        : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--gold)]'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setMathTarget(isMathOpen ? null : (optIdx as 0 | 1 | 2 | 3))}
                    title="كتابة معادلة رياضيات"
                    className={`p-1.5 rounded-lg border shrink-0 cursor-pointer ${
                      isMathOpen
                        ? 'bg-[#00B050] text-white border-[#00B050]'
                        : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--gold)]'
                    }`}
                  >
                    <Calculator className="w-3.5 h-3.5" />
                  </button>

                  <input
                    ref={(el) => {
                      fileInputsRef.current[inputKey] = el;
                    }}
                    type="file"
                    accept="audio/*"
                    onChange={(e) =>
                      void handleUploadVoiceover(optIdx as 0 | 1 | 2 | 3, e)
                    }
                    className="hidden"
                  />

                  {optClip ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.getContext();
                          void soundEngine.playClip(optClip, 1);
                        }}
                        title="تشغيل الصوت"
                        className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-mono-nums cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{optClip.duration.toFixed(1)}ث</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeVoiceover(optIdx as 0 | 1 | 2 | 3)}
                        title="حذف الصوت"
                        className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isVoicing}
                        onClick={() => void handleGenerateSingleFieldVoice(optIdx as 0 | 1 | 2 | 3)}
                        title="توليد صوت ذكي"
                        className="p-1.5 rounded-lg bg-[#00B050]/15 border border-[#00B050]/40 hover:bg-[#00B050]/30 text-[#00B050] dark:text-[#6ee7b7] cursor-pointer disabled:opacity-50"
                      >
                        {voicingTarget === String(optIdx) ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <MicRecordButton
                        compact
                        fileNameBase={`mic-s${activeIndex + 1}-opt${optIdx + 1}`}
                        disabled={isVoicing}
                        onRecorded={(clip) =>
                          setClipOnSlide(activeIndex, activeSlide, optIdx as 0 | 1 | 2 | 3, clip)
                        }
                        onError={(msg) => setVoiceError(msg)}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputsRef.current[inputKey]?.click()}
                        title="رفع صوت"
                        className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {optImg?.dataUrl && (
                  <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[var(--panel)]/65 border border-[var(--pline)]/80">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={optImg.dataUrl}
                        alt={`صورة خيار ${optIdx + 1}`}
                        className="w-7 h-7 rounded object-cover border border-[var(--pline)] shrink-0"
                      />
                      <span className="text-[10px] text-[var(--pmuted)] truncate">
                        {optImg.name || 'صورة الخيار'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          updateOptionImageScale(optIdx as 0 | 1 | 2 | 3, (optImg.scale ?? 100) - 10)
                        }
                        title="تصغير صورة هذا الخيار"
                        className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] cursor-pointer"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="font-mono-nums text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] w-8 text-center">
                        {optImg.scale ?? 100}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateOptionImageScale(optIdx as 0 | 1 | 2 | 3, (optImg.scale ?? 100) + 10)
                        }
                        title="تكبير صورة هذا الخيار"
                        className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeOptionImage(optIdx as 0 | 1 | 2 | 3)}
                        title="حذف صورة الخيار"
                        className="p-1 rounded text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

                {isMathOpen && (
                  <MathFieldInput
                    initialText={activeSlide.options[optIdx]}
                    mode="replace"
                    onApply={(nextLatex) => updateOption(optIdx, nextLatex)}
                    onClose={() => setMathTarget(null)}
                  />
                )}
              </div>
            );
          })}

          {/* Option Images Shared Placement / Size / Position Controls */}
          {activeSlide.optionImages?.some((im) => Boolean(im?.dataUrl)) && (
            <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[#00B050]/40 mt-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>التحكم بصور الخيارات (المكان والحجم والموضع)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      optionImagePlacement: 'insideRight',
                      optionImageScale: 100,
                      optionImageFit: 'cover',
                      optionImageRadius: 12,
                      optionImageOffsetX: 0,
                      optionImageOffsetY: 0,
                    })
                  }
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] text-[10px] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>إعادة ضبط</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {(
                  [
                    { id: 'insideRight', label: 'داخل (يمين)' },
                    { id: 'insideLeft', label: 'داخل (يسار)' },
                    { id: 'insideTop', label: 'داخل (أعلى)' },
                    { id: 'coverFill', label: 'ملء الصندوق' },
                    { id: 'aboveBox', label: 'فوق الصندوق' },
                    { id: 'belowBox', label: 'تحت الصندوق' },
                  ] as { id: OptionImagePlacement; label: string }[]
                ).map((pl) => {
                  const active = (activeSlide.optionImagePlacement || 'insideRight') === pl.id;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          optionImagePlacement: pl.id,
                        })
                      }
                      className={`py-1 px-1 rounded text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#00B050] text-white'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {pl.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-[var(--pmuted)] whitespace-nowrap">
                  الحجم العام:
                </span>
                <div className="flex items-center gap-1 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageScale: Math.max(40, (activeSlide.optionImageScale ?? 100) - 8),
                      })
                    }
                    className="p-1 rounded bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={40}
                    max={180}
                    step={2}
                    value={activeSlide.optionImageScale ?? 100}
                    onChange={(e) =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageScale: parseInt(e.target.value, 10),
                      })
                    }
                    className="flex-1 h-1 accent-[#00B050]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageScale: Math.min(180, (activeSlide.optionImageScale ?? 100) + 8),
                      })
                    }
                    className="p-1 rounded bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <span className="font-mono-nums text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] w-9 text-left">
                  {activeSlide.optionImageScale ?? 100}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-[var(--pmuted)] whitespace-nowrap">القص:</span>
                  <div className="flex flex-1 rounded bg-[var(--panel)] border border-[var(--pline)] p-0.5">
                    {(
                      [
                        { id: 'cover', label: 'ملء' },
                        { id: 'contain', label: 'كاملة' },
                      ] as { id: ImageFitMode; label: string }[]
                    ).map((fm) => (
                      <button
                        key={fm.id}
                        type="button"
                        onClick={() =>
                          onUpdateSlide(activeIndex, {
                            ...activeSlide,
                            optionImageFit: fm.id,
                          })
                        }
                        className={`flex-1 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          (activeSlide.optionImageFit || 'cover') === fm.id
                            ? 'bg-[#00B050] text-white'
                            : 'text-[var(--pmuted)]'
                        }`}
                      >
                        {fm.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-1.5 text-[10px] text-[var(--pmuted)]">
                  <span className="whitespace-nowrap">الحواف:</span>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    step={2}
                    value={activeSlide.optionImageRadius ?? 12}
                    onChange={(e) =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageRadius: parseInt(e.target.value, 10),
                      })
                    }
                    className="flex-1 h-1 accent-[#00B050]"
                  />
                  <span className="font-mono-nums text-[var(--ptxt)] w-5">
                    {activeSlide.optionImageRadius ?? 12}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)]">
                  <span className="whitespace-nowrap">أفقي X:</span>
                  <input
                    type="range"
                    min={-120}
                    max={120}
                    step={3}
                    value={activeSlide.optionImageOffsetX ?? 0}
                    onChange={(e) =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageOffsetX: parseInt(e.target.value, 10),
                      })
                    }
                    className="flex-1 h-1 accent-[#00B050]"
                  />
                  <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                    {activeSlide.optionImageOffsetX ?? 0}
                  </span>
                </label>
                <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)]">
                  <span className="whitespace-nowrap">رأسي Y:</span>
                  <input
                    type="range"
                    min={-120}
                    max={120}
                    step={3}
                    value={activeSlide.optionImageOffsetY ?? 0}
                    onChange={(e) =>
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        optionImageOffsetY: parseInt(e.target.value, 10),
                      })
                    }
                    className="flex-1 h-1 accent-[#00B050]"
                  />
                  <span className="font-mono-nums text-[var(--ptxt)] w-7 text-left">
                    {activeSlide.optionImageOffsetY ?? 0}
                  </span>
                </label>
              </div>

              {onUpdateAllSlides && slides.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const snapshot = {
                      optionImagePlacement: activeSlide.optionImagePlacement ?? 'insideRight',
                      optionImageScale: activeSlide.optionImageScale ?? 100,
                      optionImageFit: activeSlide.optionImageFit ?? 'cover',
                      optionImageRadius: activeSlide.optionImageRadius ?? 12,
                      optionImageOffsetX: activeSlide.optionImageOffsetX ?? 0,
                      optionImageOffsetY: activeSlide.optionImageOffsetY ?? 0,
                    };
                    onUpdateAllSlides((all) => all.map((sl) => ({ ...sl, ...snapshot })));
                  }}
                  className="self-end px-2.5 py-1 rounded bg-[#00B050]/12 border border-[#00B050]/40 text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
                >
                  تطبيق إعدادات صور الخيارات على الكل
                </button>
              )}
            </div>
          )}

          {/* Dedicated Final Answer Card for 3-Clues Mode (options[3]) */}
          {activeSlideType === 'clues' && (
            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center gap-1.5 p-1.5 rounded-xl border bg-[#00B050]/12 border-[#00B050]">
                <span className="flex items-center justify-center gap-1 min-w-[54px] h-9 px-2 rounded-lg text-[11px] font-bold bg-[#00B050] text-white shrink-0">
                  <Check className="w-3.5 h-3.5" />
                  <span>الإجابة</span>
                </span>
                <input
                  type="text"
                  value={activeSlide.options[3]}
                  onChange={(e) => updateOption(3, e.target.value)}
                  placeholder="الإجابة النهائية التي تنكشف في نهاية العد..."
                  className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm font-bold text-[var(--ptxt)] placeholder:text-[var(--pmuted)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMathTarget(mathTarget === 3 ? null : 3)}
                  title="كتابة معادلة رياضيات"
                  className={`p-1.5 rounded-lg border shrink-0 cursor-pointer ${
                    mathTarget === 3
                      ? 'bg-[#00B050] text-white border-[#00B050]'
                      : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--gold)]'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                </button>
              </div>
              {mathTarget === 3 && (
                <MathFieldInput
                  initialText={activeSlide.options[3]}
                  mode="replace"
                  onApply={(nextLatex) => updateOption(3, nextLatex)}
                  onClose={() => setMathTarget(null)}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Optional Top Badge & Explanation Note + Answer Audio */}
      <div className="flex flex-col gap-3 border-t border-[var(--pline)] pt-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--pmuted)]">
              صوت وتوضيح الناتج الصحيح (اختياري)
            </span>
            <div className="flex items-center gap-1.5">
              <input
                ref={(el) => {
                  fileInputsRef.current['answer'] = el;
                }}
                type="file"
                accept="audio/*"
                onChange={(e) => void handleUploadVoiceover('answer', e)}
                className="hidden"
              />
              {ansClip ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.getContext();
                      void soundEngine.playClip(ansClip, 1);
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-medium cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span className="font-mono-nums">{ansClip.duration.toFixed(1)} ث</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeVoiceover('answer')}
                    title="حذف صوت الحل"
                    className="p-1 rounded text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isVoicing}
                    onClick={() => void handleGenerateSingleFieldVoice('answer')}
                    title="توليد صوت ذكي للحل"
                    className="p-1.5 rounded bg-[#00B050]/15 hover:bg-[#00B050]/28 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 cursor-pointer disabled:opacity-50"
                  >
                    {voicingTarget === 'answer' ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                  </button>
                  <MicRecordButton
                    label="تسجيل"
                    fileNameBase={`mic-s${activeIndex + 1}-ans`}
                    disabled={isVoicing}
                    onRecorded={(clip) =>
                      setClipOnSlide(activeIndex, activeSlide, 'answer', clip)
                    }
                    onError={(msg) => setVoiceError(msg)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['answer']?.click()}
                    title="رفع صوت الحل"
                    className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#00B050]" />
                    <span>ملف</span>
                  </button>
                </>
              )}
            </div>
          </div>
          <input
            type="text"
            value={activeSlide.explanationText ?? ''}
            onChange={(e) =>
              onUpdateSlide(activeIndex, {
                ...activeSlide,
                explanationText: e.target.value,
              })
            }
            placeholder={
              activeSlideType === 'connectionLink'
                ? '🔗 الرابط المشترك بين الكلمات الأربع (يظهر بالمركز عند الكشف)...'
                : 'معلومة سريعة أو دليل مختصر عند كشف الجواب...'
            }
            className={`w-full px-3.5 py-2 rounded-lg bg-[var(--surface)] border focus:border-[#00B050] focus:outline-none text-xs text-[var(--ptxt)] placeholder:text-[var(--pmuted)] ${
              activeSlideType === 'connectionLink'
                ? 'border-[#00B050]/65 font-bold'
                : 'border-[var(--pline)]'
            }`}
          />

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={activeSlide.explanationSource ?? ''}
              onChange={(e) =>
                onUpdateSlide(activeIndex, {
                  ...activeSlide,
                  explanationSource: e.target.value,
                })
              }
              placeholder="المصدر الموثق (اختياري، مثل: سورة البقرة / صحيح البخاري)"
              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-[11px] text-[var(--ptxt)] placeholder:text-[var(--pmuted)]"
            />
            <button
              type="button"
              disabled={isGeneratingEvidence}
              onClick={async () => {
                const ansIdx = activeSlideType === 'clues' ? 3 : activeSlide.correctIndex;
                const ansText = (activeSlide.options[ansIdx] ?? '').trim();
                if (!activeSlide.question.trim() || !ansText) {
                  setEvidenceNotice('اكتب السؤال والإجابة الصحيحة أولاً.');
                  return;
                }
                setEvidenceNotice(null);
                setIsGeneratingEvidence(true);
                try {
                  const res = await generateVerifiedEvidence({
                    question: activeSlide.question,
                    correctAnswer: ansText,
                    category: activeSlide.category,
                  });
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    explanationText: res.fact || activeSlide.explanationText,
                    explanationSource: res.confident ? res.source : '',
                  });
                  setEvidenceNotice(
                    res.confident
                      ? 'تم توليد المعلومة الموثقة بنجاح ✓'
                      : 'تمت كتابة المعلومة دون إضافة مرجع غير متأكد لتفادي أي تلفيق.'
                  );
                } catch (err) {
                  setEvidenceNotice(
                    err instanceof Error ? err.message : 'تعذر توليد بطاقة الدليل والمعلومة.'
                  );
                } finally {
                  setIsGeneratingEvidence(false);
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/25 border border-[#00B050]/35 text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] disabled:opacity-50 cursor-pointer shrink-0"
            >
              {isGeneratingEvidence ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BookOpenCheck className="w-3.5 h-3.5" />
              )}
              <span>توليد دليل موثق ✨</span>
            </button>

            <button
              type="button"
              disabled={isVoicing || !(activeSlide.explanationText || '').trim()}
              onClick={() => {
                triggerHaptic('selection');
                void handleGenerateSingleFieldVoice('explanation');
              }}
              title={
                dualVoiceEnabled
                  ? `توليد تعليق صوتي للمعلومة بصوت المعلق الثاني (${secondaryAiVoice})`
                  : 'توليد تعليق صوتي للمعلومة'
              }
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] text-[11px] font-bold text-[var(--ptxt)] disabled:opacity-45 cursor-pointer shrink-0"
            >
              {voicingTarget === 'explanation' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B050]" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#00B050]" />
              )}
              <span>
                {activeSlide.voiceover?.explanation
                  ? 'تحديث صوت المعلومة'
                  : dualVoiceEnabled
                    ? 'صوت المعلق 2 للمعلومة'
                    : 'توليد صوت المعلومة'}
              </span>
            </button>

            {activeSlide.voiceover?.explanation && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (activeSlide.voiceover?.explanation) {
                      void soundEngine.playClip(activeSlide.voiceover.explanation, 1);
                    }
                  }}
                  title="سماع صوت المعلومة"
                  className="p-1.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] border border-[var(--pline)] text-[#00B050] cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setClipOnSlide(activeIndex, activeSlide, 'explanation', undefined)
                  }
                  title="حذف صوت المعلومة"
                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
          {evidenceNotice && (
            <div className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
              {evidenceNotice}
            </div>
          )}
        </div>

        {/* Simultaneous Dual-Language Subtitles Fields */}
        <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--ptxt)]">
              الترجمة الثنائية المتزامنة للشريحة (Dual Captions 🌐)
            </span>
            <span className="text-[10px] text-[var(--pmuted)]">
              تظهر أسفل الكابشن وتُدمج في ملفات SRT/VTT
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <input
              type="text"
              value={activeSlide.secondaryQuestion || ''}
              onChange={(e) =>
                onUpdateSlide(activeIndex, {
                  ...activeSlide,
                  secondaryQuestion: e.target.value,
                })
              }
              placeholder="ترجمة نص السؤال (English / Français)..."
              dir="auto"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] placeholder:text-[var(--pmuted)] focus:border-[#00B050] focus:outline-none"
            />
            <input
              type="text"
              value={activeSlide.secondaryExplanation || ''}
              onChange={(e) =>
                onUpdateSlide(activeIndex, {
                  ...activeSlide,
                  secondaryExplanation: e.target.value,
                })
              }
              placeholder="ترجمة الشرح أو الحل (عند الكشف)..."
              dir="auto"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] placeholder:text-[var(--pmuted)] focus:border-[#00B050] focus:outline-none"
            />
          </div>
        </div>

        {!isNarrativeMode && (
          <div className="flex flex-col gap-2 p-2.5 rounded-xl border border-[#00B050]/35 bg-[#00B050]/[0.05]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--ptxt)]">
                <Timer className="w-3.5 h-3.5 text-[#00B050]" />
                <span>عداد الثواني قبل الجواب (لهذا السؤال)</span>
              </div>
              <span className="text-[11px] font-extrabold font-mono-nums text-[#00B050] dark:text-[#6ee7b7]">
                {activeSlide.thinkingDuration
                  ? `${activeSlide.thinkingDuration} ث (مخصص)`
                  : `افتراضي المشروع (${timing?.thinkingDuration ?? 5} ث)`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, { ...activeSlide, thinkingDuration: undefined });
                }}
                className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                  !activeSlide.thinkingDuration
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                افتراضي ({timing?.thinkingDuration ?? 5}ث)
              </button>
              {[3, 5, 7, 10, 12, 15].map((sec) => {
                const isSelected = activeSlide.thinkingDuration === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      onUpdateSlide(activeIndex, { ...activeSlide, thinkingDuration: sec });
                    }}
                    className={`px-2 py-1 rounded-lg border text-[10.5px] font-extrabold font-mono-nums cursor-pointer ${
                      isSelected
                        ? 'bg-[#00B050] border-[#00B050] text-white'
                        : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
                    }`}
                  >
                    {sec}ث
                  </button>
                );
              })}
              <label className="mr-auto flex items-center gap-1 text-[10.5px] text-[var(--pmuted)]">
                <span>رقم:</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  value={activeSlide.thinkingDuration ?? timing?.thinkingDuration ?? 5}
                  onChange={(e) => {
                    const raw = parseFloat(e.target.value);
                    if (!Number.isFinite(raw)) return;
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      thinkingDuration: Math.max(1, Math.min(60, raw)),
                    });
                  }}
                  className="w-12 px-1.5 py-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-center text-[11px] font-bold font-mono-nums text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
                <span>ث</span>
              </label>
            </div>
            {onUpdateTiming && timing && activeSlide.thinkingDuration && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateTiming({
                      ...timing,
                      thinkingDuration: activeSlide.thinkingDuration!,
                      escalatingSpeed: false,
                    });
                  }}
                  className="text-[10.5px] font-bold text-[#00B050] dark:text-[#6ee7b7] hover:underline cursor-pointer"
                >
                  تطبيق {activeSlide.thinkingDuration} ث على كل أسئلة المشروع ✓
                </button>
              </div>
            )}
          </div>
        )}

        {!isNarrativeMode && (
          <label className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl border border-amber-500/35 bg-amber-950/20 cursor-pointer">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-amber-200">
                تشويق للتعليقات (بدون كشف الإجابة في الفيديو) 💬❓
              </span>
              <span className="text-[10.5px] text-[var(--pmuted)]">
                يخفي الإجابة الصحيحة والتوضيح عند انتهاء العداد ويدعو المشاهد لكتابة إجابته بالتعليقات (يرفع التفاعل)
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(activeSlide.commentBaitCliffhanger)}
              onChange={(e) =>
                onUpdateSlide(activeIndex, {
                  ...activeSlide,
                  commentBaitCliffhanger: e.target.checked,
                })
              }
              className="w-4 h-4 mt-0.5 accent-amber-500 rounded cursor-pointer shrink-0"
            />
          </label>
        )}

        {!isNarrativeMode &&
          !activeSlide.commentBaitCliffhanger &&
          activeSlideType !== 'clues' &&
          activeSlideType !== 'elimination' && (
            <label className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl border border-purple-500/35 bg-purple-950/20 cursor-pointer">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-bold text-purple-200">
                  خدعة درامية قبل كشف الإجابة (Fakeout Plot Twist 🎭)
                </span>
                <span className="text-[10.5px] text-[var(--pmuted)]">
                  يوهم المشاهد لثانية باختيار خادع ("لحظة... أم هذا؟") ثم ينتقل فجأة للإجابة الصحيحة
                </span>
              </div>
              <input
                type="checkbox"
                checked={Boolean(activeSlide.fakeoutPlotTwist)}
                onChange={(e) =>
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    fakeoutPlotTwist: e.target.checked,
                  })
                }
                className="w-4 h-4 mt-0.5 accent-purple-500 rounded cursor-pointer shrink-0"
              />
            </label>
          )}

        {/* Post-Answer Engagement CTA (Between question audio and next question) */}
        <div className="flex flex-col gap-2 p-2.5 rounded-xl border border-[#00B050]/35 bg-[#00B050]/6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-[var(--ptxt)]">
                تفاعل بين الصوت والصوت بعد هذا السؤال (لايك 👍 · اشتراك 🔔 · تعليق 💬)
              </span>
              <span className="text-[10.5px] text-[var(--pmuted)]">
                يُعرض بانر أنيق مع صوتك أو صوت ذكي مباشرة بعد كشف الجواب وقبل بدء السؤال التالي
              </span>
            </div>
            {(Boolean((activeSlide.engagementCtaText || '').trim()) ||
              Boolean(activeSlide.voiceover?.engagement?.dataUrl)) && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    engagementCtaText: undefined,
                    engagementCtaDuration: undefined,
                    voiceover: activeSlide.voiceover
                      ? { ...activeSlide.voiceover, engagement: undefined }
                      : undefined,
                  })
                }
                className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-[10.5px] font-bold text-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
              >
                إزالة التفاعل
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              'لو حلّيت السؤال صح 👍 حط لايك واشترك! 🔔',
              'كم جبت لحد الآن؟ اكتب نتيجتك بالتعليقات 👇💬',
              'اشترك معنا وفعّل الجرس لتحديات أقوى! 🔔',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onUpdateSlide(activeIndex, {
                    ...activeSlide,
                    engagementCtaText: preset,
                  });
                }}
                className={`px-2 py-1 rounded-lg border text-[10.5px] font-semibold transition-colors cursor-pointer ${
                  activeSlide.engagementCtaText === preset
                    ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={activeSlide.engagementCtaText ?? ''}
            onChange={(e) =>
              onUpdateSlide(activeIndex, {
                ...activeSlide,
                engagementCtaText: e.target.value,
              })
            }
            placeholder="مثال: لو حلّيت السؤال حط لايك واشترك بالتعليقات! (اتركه فارغاً للتعطيل)"
            className="w-full px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={(el) => {
                  fileInputsRef.current['engagement'] = el;
                }}
                type="file"
                accept="audio/*"
                onChange={(e) => void handleUploadVoiceover('engagement', e)}
                className="hidden"
              />
              {activeSlide.voiceover?.engagement?.dataUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeSlide.voiceover?.engagement) {
                        soundEngine.getContext();
                        void soundEngine.playClip(activeSlide.voiceover.engagement, 1);
                      }
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050]/18 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-semibold cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span className="font-mono-nums">
                      تشغيل ({activeSlide.voiceover.engagement.duration.toFixed(1)} ث)
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeVoiceover('engagement')}
                    title="حذف صوت التفاعل"
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 border border-rose-500/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isVoicing}
                    onClick={() => void handleGenerateSingleFieldVoice('engagement')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/28 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/40 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {voicingTarget === 'engagement' ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    <span>توليد صوت التفاعل</span>
                  </button>
                  <MicRecordButton
                    label="تسجيل"
                    fileNameBase={`mic-s${activeIndex + 1}-engage`}
                    disabled={isVoicing}
                    onRecorded={(clip) =>
                      setClipOnSlide(activeIndex, activeSlide, 'engagement', clip)
                    }
                    onError={(msg) => setVoiceError(msg)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputsRef.current['engagement']?.click()}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--ptxt)] text-[11px] font-medium cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#00B050]" />
                    <span>ملف صوتي</span>
                  </button>
                </>
              )}
            </div>

            {!activeSlide.voiceover?.engagement?.dataUrl &&
              Boolean((activeSlide.engagementCtaText || '').trim()) && (
                <div className="flex items-center gap-1 text-[10.5px] text-[var(--pmuted)]">
                  <span>مدة الظهور:</span>
                  {[1.8, 2.4, 3.2, 4.0].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() =>
                        onUpdateSlide(activeIndex, {
                          ...activeSlide,
                          engagementCtaDuration: sec,
                        })
                      }
                      className={`px-1.5 py-0.5 rounded border font-mono-nums cursor-pointer ${
                        Math.abs((activeSlide.engagementCtaDuration ?? 2.4) - sec) < 0.1
                          ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7] font-bold'
                          : 'bg-[var(--surface)] border-[var(--pline)]'
                      }`}
                    >
                      {sec}ث
                    </button>
                  ))}
                </div>
              )}
          </div>
        </div>

        {/* Independent Spoken Arabic TTS Pronunciation Editor (Never changes visual text) */}
        <div className="rounded-xl border border-[var(--pline)] bg-[var(--surface)]/75 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowTtsSpokenEditor((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-right hover:bg-[var(--panel)]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--ptxt)]">
              <Volume2 className="w-3.5 h-3.5 text-[#00B050]" />
              <span>تحسين نطق التعليق الصوتي (TTS منفصل عن نص الشاشة)</span>
            </div>
            {showTtsSpokenEditor ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--pmuted)]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--pmuted)]" />
            )}
          </button>

          {showTtsSpokenEditor && (
            <div className="p-3 border-t border-[var(--pline)] flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] text-[var(--pmuted)]">
                  يُقرأ هذا النص صوتياً فقط مع ضبط التشكيل والرموز دون تغيير النص الظاهر على الفيديو.
                </span>
                <button
                  type="button"
                  disabled={isPreparingTts}
                  onClick={async () => {
                    setIsPreparingTts(true);
                    try {
                      const ansIdx = activeSlideType === 'clues' ? 3 : activeSlide.correctIndex;
                      const ansOpt = (activeSlide.options[ansIdx] ?? '').trim();
                      const res = await prepareArabicTtsFields({
                        question: activeSlide.question,
                        options: activeSlide.options,
                        answer: ansOpt ? `الإجابة الصحيحة هي: ${ansOpt}` : '',
                      });
                      onUpdateSlide(activeIndex, {
                        ...activeSlide,
                        spokenQuestion: res.spokenQuestion,
                        spokenOptions: res.spokenOptions,
                        spokenAnswer: res.spokenAnswer,
                      });
                    } finally {
                      setIsPreparingTts(false);
                    }
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050]/18 hover:bg-[#00B050]/28 border border-[#00B050]/40 text-[10.5px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer disabled:opacity-50"
                >
                  {isPreparingTts ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>تشكيل وضبط النطق بالذكاء ✨</span>
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-[var(--pmuted)]">نطق السؤال الصوتي:</span>
                <input
                  type="text"
                  value={activeSlide.spokenQuestion ?? ''}
                  onChange={(e) =>
                    onUpdateSlide(activeIndex, { ...activeSlide, spokenQuestion: e.target.value })
                  }
                  placeholder={activeSlide.question || 'يُستخدم السؤال الأصلي مع القاموس التلقائي'}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {activeSlide.options.map((opt, oIdx) => {
                  if (!opt.trim() && oIdx >= 2 && (activeSlideType === 'trueFalse' || activeSlideType === 'versus')) {
                    return null;
                  }
                  const currSpoken = activeSlide.spokenOptions?.[oIdx] ?? '';
                  return (
                    <input
                      key={oIdx}
                      type="text"
                      value={currSpoken}
                      onChange={(e) => {
                        const nextArr = [
                          ...(activeSlide.spokenOptions ?? ['', '', '', '']),
                        ] as [string, string, string, string];
                        nextArr[oIdx] = e.target.value;
                        onUpdateSlide(activeIndex, { ...activeSlide, spokenOptions: nextArr });
                      }}
                      placeholder={`نطق ${oIdx + 1}: ${opt || '—'}`}
                      className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                    />
                  );
                })}
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-[var(--pmuted)]">نطق الإجابة الصحيحة الصوتي:</span>
                <input
                  type="text"
                  value={activeSlide.spokenAnswer ?? ''}
                  onChange={(e) =>
                    onUpdateSlide(activeIndex, { ...activeSlide, spokenAnswer: e.target.value })
                  }
                  placeholder="مثال: الإجابة الصحيحة هي: غَزْوَةُ بَدْرٍ"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--pmuted)]">
              عنوان الشارة العلوية (إذا فعّلتها في القالب)
            </span>
            {onUpdateAllSlides && slides.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const raw = (activeSlide.badgeText || 'السؤال 1').trim();
                    const prefix = raw.replace(/\s*\d+\s*$/, '').trim() || 'السؤال';
                    onUpdateAllSlides((all) =>
                      all.map((sl, i) => ({ ...sl, badgeText: `${prefix} ${i + 1}` }))
                    );
                  }}
                  title="ترقيم جميع الشرائح بنفس البادئة (مثل: السؤال 1، السؤال 2...)"
                  className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer whitespace-nowrap"
                >
                  ترقيم الكل تلقائياً
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const txt = activeSlide.badgeText;
                    onUpdateAllSlides((all) => all.map((sl) => ({ ...sl, badgeText: txt })));
                  }}
                  title="تطبيق نفس نص الشارة على جميع الأسئلة"
                  className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer whitespace-nowrap"
                >
                  نسخ للكل
                </button>
              </div>
            )}
          </div>
          <input
            type="text"
            value={activeSlide.badgeText}
            onChange={(e) =>
              onUpdateSlide(activeIndex, { ...activeSlide, badgeText: e.target.value })
            }
            placeholder="مثال: السؤال 1"
            className="w-full px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-xs text-[var(--ptxt)] placeholder:text-[var(--pmuted)]"
          />
        </div>

        {/* Optional Per-Slide Difficulty Pill */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[var(--pmuted)] whitespace-nowrap">
            شارة الصعوبة (اختياري):
          </span>
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
            {(
              [
                { id: 'none', label: 'بدون', dot: '' },
                { id: 'easy', label: 'سهل (90%)', dot: '#22C55E' },
                { id: 'medium', label: 'متوسط (40%)', dot: '#F59E0B' },
                { id: 'hard', label: 'مستحيل (1%)', dot: '#EF4444' },
              ] as { id: SlideDifficulty; label: string; dot: string }[]
            ).map((d) => {
              const active = (activeSlide.difficulty || 'none') === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    onUpdateSlide(activeIndex, { ...activeSlide, difficulty: d.id })
                  }
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {d.dot && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: active ? '#FFFFFF' : d.dot }}
                    />
                  )}
                  <span>{d.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* AI Human Video Presenter Quick Access */}
        {onOpenAiPresenterStudio && (
          <button
            type="button"
            onClick={onOpenAiPresenterStudio}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gradient-to-l from-[#00B050]/15 to-[var(--surface)] border border-[#00B050]/40 text-xs font-extrabold text-[var(--ptxt)] hover:border-[#00B050] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
              <span>الراوي الذكي – AI Presenter (بشري حقيقي)</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                hasAiPresenter
                  ? 'bg-[#00B050]/20 text-[#00B050] dark:text-[#6ee7b7]'
                  : 'bg-[var(--card)] text-[var(--pmuted)]'
              }`}
            >
              {hasAiPresenter ? 'مُدرج ✓' : 'توليد'}
            </span>
          </button>
        )}

        {/* Per-Slide Presenter Action Cues */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPresenterCuesEditor((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--card)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <span>أوامر وحركات المذيع داخل هذا السؤال 🎬</span>
              {(activeSlide.presenterCues?.length ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#00B050]/18 text-[#00B050] text-[10px] font-mono-nums">
                  {activeSlide.presenterCues?.length}
                </span>
              )}
            </span>
            {showPresenterCuesEditor ? (
              <ChevronUp className="w-4 h-4 text-[var(--pmuted)]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--pmuted)]" />
            )}
          </button>

          {showPresenterCuesEditor && (
            <div className="flex flex-col gap-2.5 p-2.5 border-t border-[var(--pline)]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextCue: PresenterActionCue = {
                      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      trigger: 'atSecond',
                      atSecond: 1.5,
                      duration: 2.0,
                      gesture: 'explain',
                      bubbleText: '',
                    };
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      presenterCues: [...(activeSlide.presenterCues ?? []), nextCue],
                    });
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#009644] text-white text-[11px] font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة أمر حركة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextCue: PresenterActionCue = {
                      id: `cue-${Date.now()}-exp`,
                      trigger: 'atSecond',
                      atSecond: 1.5,
                      duration: 2.0,
                      gesture: 'explain',
                      bubbleText: 'ركّز معي!',
                    };
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      presenterCues: [...(activeSlide.presenterCues ?? []), nextCue],
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-[var(--card)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                >
                  + عند 1.5ث حرك يدك 🤲
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextCue: PresenterActionCue = {
                      id: `cue-${Date.now()}-thk`,
                      trigger: 'atSecond',
                      atSecond: 4.0,
                      duration: 2.2,
                      gesture: 'thinkForehead',
                      bubbleText: 'فكّر جيداً...',
                    };
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      presenterCues: [...(activeSlide.presenterCues ?? []), nextCue],
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-[var(--card)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                >
                  + عند 4ث يد على الجبين 🤔
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextCue: PresenterActionCue = {
                      id: `cue-${Date.now()}-wtc`,
                      trigger: 'thinking',
                      gesture: 'tapWatch',
                      bubbleText: 'الوقت يمر!',
                    };
                    onUpdateSlide(activeIndex, {
                      ...activeSlide,
                      presenterCues: [...(activeSlide.presenterCues ?? []), nextCue],
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-[var(--card)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                >
                  + نبه للوقت ⌚
                </button>
              </div>

              {(activeSlide.presenterCues ?? []).length === 0 ? (
                <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  أضف أوامر مخصصة مثل: تحريك اليد عند الثانية 1.5 أو التفكير بالذقن أثناء العد التنازلي مع فقاعة كلام قصيرة.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {(activeSlide.presenterCues ?? []).map((cue, cueIdx) => {
                    const patchCue = (patchObj: Partial<PresenterActionCue>) => {
                      const nextList = (activeSlide.presenterCues ?? []).map((c, idx) =>
                        idx === cueIdx ? { ...c, ...patchObj } : c
                      );
                      onUpdateSlide(activeIndex, { ...activeSlide, presenterCues: nextList });
                    };
                    const removeCue = () => {
                      const nextList = (activeSlide.presenterCues ?? []).filter(
                        (_, idx) => idx !== cueIdx
                      );
                      onUpdateSlide(activeIndex, { ...activeSlide, presenterCues: nextList });
                    };

                    return (
                      <div
                        key={cue.id}
                        className="flex flex-col gap-2 p-2 rounded-lg bg-[var(--card)] border border-[var(--pline)]"
                      >
                        <div className="flex items-center gap-1.5">
                          <select
                            value={cue.trigger}
                            onChange={(e) =>
                              patchCue({
                                trigger: e.target.value as PresenterActionCue['trigger'],
                              })
                            }
                            className="flex-1 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none cursor-pointer"
                          >
                            <option value="atSecond">عند ثانية محددة</option>
                            <option value="readingQuestion">مرحلة قراءة السؤال</option>
                            <option value="readingOptions">مرحلة عرض الخيارات</option>
                            <option value="thinking">مرحلة التفكير والعد</option>
                            <option value="suspense">مرحلة التشويق</option>
                            <option value="reveal">مرحلة كشف الجواب</option>
                          </select>

                          <select
                            value={cue.gesture}
                            onChange={(e) =>
                              patchCue({ gesture: e.target.value as PresenterPoseId })
                            }
                            className="flex-1 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none cursor-pointer"
                          >
                            {PRESENTER_GESTURE_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={removeCue}
                            title="حذف الأمر"
                            className="p-1 rounded text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {cue.trigger === 'atSecond' && (
                            <>
                              <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)] shrink-0">
                                <span>من ث:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={30}
                                  step={0.5}
                                  value={cue.atSecond ?? 1.5}
                                  onChange={(e) =>
                                    patchCue({
                                      atSecond: Math.max(0, parseFloat(e.target.value) || 0),
                                    })
                                  }
                                  className="w-14 px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] font-mono-nums focus:border-[#00B050] focus:outline-none"
                                />
                              </label>
                              <label className="flex items-center gap-1 text-[10px] text-[var(--pmuted)] shrink-0">
                                <span>المدة:</span>
                                <input
                                  type="number"
                                  min={0.5}
                                  max={15}
                                  step={0.5}
                                  value={cue.duration ?? 2.0}
                                  onChange={(e) =>
                                    patchCue({
                                      duration: Math.max(0.5, parseFloat(e.target.value) || 2),
                                    })
                                  }
                                  className="w-14 px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] font-mono-nums focus:border-[#00B050] focus:outline-none"
                                />
                              </label>
                            </>
                          )}
                          <input
                            type="text"
                            value={cue.bubbleText ?? ''}
                            onChange={(e) => patchCue({ bubbleText: e.target.value })}
                            placeholder="فقاعة نصية مثلاً: ركّز!"
                            className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] placeholder:text-[var(--pmuted)] focus:border-[#00B050] focus:outline-none"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
