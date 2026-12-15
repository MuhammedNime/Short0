import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  FileUp,
  Image,
  Loader2,
  Paperclip,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  AiVoiceName,
  composeStudioFromBrief,
  generateSlidePuzzleIllustration,
  generateSlideVoiceoverSafe,
} from '../services/aiClient';
import { addQuestionsToBank, getAllBankQuestions } from '../storage/questionBankVault';
import {
  PresetId,
  QuestionSlide,
  SlideType,
  TemplateSettings,
  TimingSettings,
} from '../types/quiz';
import { fileToImportText } from '../utils/fileImport';
import {
  AiStudioDirectorPlan,
  DirectorAspectRatioPref,
  DirectorTogglePref,
  materializeDirectorProject,
} from '../utils/studioDirectorBuilder';

export interface AiDirectorComposerProps {
  existingQuestions?: string[];
  hasExistingSlides?: boolean;
  voiceName: AiVoiceName;
  targetFolderId?: string;
  onVoiceChange: (voice: AiVoiceName) => void;
  onInsertSlides: (
    slides: QuestionSlide[],
    mode: 'append' | 'replace',
    enableAutoSync: boolean,
    warningMessage?: string,
    themePreset?: boolean | 'math' | 'islamic' | PresetId,
    hookTemplatePatch?: Partial<TemplateSettings>,
    timingPatch?: Partial<TimingSettings>
  ) => void;
  onSavedToBank?: () => void;
  sharedIntentText?: { id: number; text: string } | null;
}

const SLIDE_TYPE_ARABIC: Partial<Record<SlideType, string>> = {
  clues: '🔍 لغز 3 تلميحات',
  multiple: '🎯 4 خيارات',
  multiple3: '🎯 3 خيارات',
  trueFalse: '✓✗ صح / خطأ',
  oddOneOut: '👀 أوجد المختلف',
  wordCipher: '🔐 كلمة مخفية',
  memoryFlash: '⚡ ذاكرة خاطفة',
  emojiPuzzle: '🧩 إيموجي',
  connectionLink: '🔗 الرابط السري',
  versus: '🆚 مقارنة VS',
  wouldYouRather: '⚖️ لو خيروك',
  stroopTest: '🎨 ستروب',
  higherLower: '📊 أعلى/أقل',
  elimination: '❌ استبعاد',
  storyScene: '🎬 مشهد قصصي',
  quoteCard: '💬 بطاقة حكمة',
  dialogue: '🎙️ حوار ثنائي',
  stickmanScene: '🕺 مشهد ستيكمان',
  reminderKaraoke: '🌙 تذكير خام',
  teamBattle: '⚔️ تحدي فريقين',
  silhouetteGuess: '👤 تخمين الظل',
};

const STARTER_DIRECTOR_PROMPTS: Array<{
  id: string;
  emoji: string;
  title: string;
  brief: string;
}> = [
  {
    id: 'detective-proof',
    emoji: '🕵️',
    title: 'ألغاز تحقيق + كشف اللغز بالصور',
    brief:
      'صمّم 6 ألغاز تحقيق ذكية متدرجة من السهل للعبقري، كل لغز مكون من 3 تلميحات ثم كشف اللغز، مع صورة توضيحية لكل لغز وصورة خاصة لدليل كشف اللغز، وصوت وثائقي عميق في قالب 16:9.',
  },
  {
    id: 'shorts-mix-3',
    emoji: '⚡',
    title: 'خلطة شورتس 3 أنواع متنوعة',
    brief:
      'أنتج شورتس 9:16 سريع من 3 فقرات: الأولى أوجد المختلف سهلة مع دعوة لايك، الثانية اختبار ذاكرة خاطفة مع دعوة اشتراك، الثالثة كلمة مخفية عبقري مع تشويق للتعليقات وصوت حماسي.',
  },
  {
    id: 'transform-attached',
    emoji: '📋',
    title: 'تحويل أسئلتي المرفقة لإنتاج كامل',
    brief:
      'استورد الأسئلة المرفقة وحوّلها إلى فيديو مسابقات احترافي متنوّع (مزيج بين 3 تلميحات و4 خيارات)، وأكمل كشف اللغز والتنسيق والفواصل كل 5 أسئلة مع التعليق الصوتي.',
  },
  {
    id: 'marathon-10',
    emoji: '🏆',
    title: 'ماراثون 10 ألغاز بصرية ومعرفية',
    brief:
      'أنشئ ماراثون ذكاء 16:9 مكون من 10 فقرات تمزج بين الكلمات المخفية واللغز البصري وألغاز التحقيق والإيموجي مع فاصل منتصف الفيديو وهوك مشوق وصور توضيحية.',
  },
];

export const AiDirectorComposer: React.FC<AiDirectorComposerProps> = ({
  existingQuestions = [],
  hasExistingSlides = false,
  voiceName,
  targetFolderId = '',
  onVoiceChange,
  onInsertSlides,
  onSavedToBank,
  sharedIntentText,
}) => {
  const [brief, setBrief] = useState('');
  const [attachedText, setAttachedText] = useState('');
  const [showAttachmentBox, setShowAttachmentBox] = useState(false);

  const lastSharedIdRef = useRef<number>(0);
  useEffect(() => {
    if (!sharedIntentText || !sharedIntentText.text.trim()) return;
    if (sharedIntentText.id === lastSharedIdRef.current) return;
    lastSharedIdRef.current = sharedIntentText.id;
    setAttachedText(sharedIntentText.text.trim().slice(0, 14000));
    setShowAttachmentBox(true);
    setBrief((prev) =>
      prev.trim()
        ? prev
        : 'حوّل النص المرفق إلى شرائح مسابقات مشوقة مع تعليق صوتي وتنسيق جاهز للشورتس.'
    );
  }, [sharedIntentText]);

  const [aspectRatioPref, setAspectRatioPref] = useState<DirectorAspectRatioPref>('auto');
  const [imagePref, setImagePref] = useState<DirectorTogglePref>('auto');
  const [revealImagePref, setRevealImagePref] = useState<DirectorTogglePref>('auto');
  const [voicePref, setVoicePref] = useState<DirectorTogglePref>('auto');
  const [insertMode, setInsertMode] = useState<'replace' | 'append'>(
    hasExistingSlides ? 'replace' : 'replace'
  );

  const [isPlanning, setIsPlanning] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [previewPlan, setPreviewPlan] = useState<AiStudioDirectorPlan | null>(null);
  const [providerBadge, setProviderBadge] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);

  const busy = isPlanning || isExecuting;

  const previewMaterialized = useMemo(() => {
    if (!previewPlan) return null;
    return materializeDirectorProject(previewPlan, {
      aspectRatioPref,
      imagePref,
      revealImagePref,
      voicePref,
    });
  }, [previewPlan, aspectRatioPref, imagePref, revealImagePref, voicePref]);

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const raw = await file.text();
        setAttachedText((prev) => (prev ? `${prev}\n\n${raw.slice(0, 14000)}` : raw.slice(0, 14000)));
        setShowAttachmentBox(true);
      } else {
        const res = await fileToImportText(file);
        const extracted = res.text?.trim() || (await file.text()).trim();
        if (!extracted) {
          setErrorMsg('الملف لا يحتوي على نص واضح للاستيراد.');
          return;
        }
        setAttachedText((prev) =>
          prev ? `${prev}\n\n${extracted.slice(0, 14000)}` : extracted.slice(0, 14000)
        );
        setShowAttachmentBox(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الملف المرفق.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePullFromBank = async () => {
    setErrorMsg('');
    try {
      const all = await getAllBankQuestions();
      const unusedFirst = all.filter((q) => !q.usedInVideo);
      const pool = (unusedFirst.length >= 4 ? unusedFirst : all).slice(0, 10);
      if (pool.length === 0) {
        setErrorMsg('بنك الذاكرة فارغ حالياً.');
        return;
      }
      const formatted = pool
        .map((q, idx) => {
          const opts = q.options.filter(Boolean);
          const ans = opts[q.correctIndex] || '';
          const lines = [
            `سؤال ${idx + 1}: ${q.question}`,
            ...opts.map((o, i) => `${i === q.correctIndex ? '* ' : '- '}${o}`),
            ans ? `الحل: ${ans}` : '',
            q.explanationText ? `كشف اللغز: ${q.explanationText}` : '',
          ].filter(Boolean);
          return lines.join('\n');
        })
        .join('\n\n');
      setAttachedText((prev) => (prev ? `${prev}\n\n${formatted}` : formatted));
      setShowAttachmentBox(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر سحب الأسئلة من البنك.');
    }
  };

  const executeMaterializedPlan = async (planToRun: AiStudioDirectorPlan, targetMode: 'replace' | 'append') => {
    cancelRef.current = false;
    setIsExecuting(true);
    setErrorMsg('');

    const materialized = materializeDirectorProject(planToRun, {
      aspectRatioPref,
      imagePref,
      revealImagePref,
      voicePref,
    });

    const workingSlides = materialized.slides.map((sl) => ({ ...sl }));
    const slideById = new Map<string, number>();
    workingSlides.forEach((s, idx) => slideById.set(s.id, idx));

    const warnings: string[] = [];

    // 1) Question illustrations & Reveal proof illustrations
    const tasks = materialized.visualTasks;
    for (let i = 0; i < tasks.length; i++) {
      if (cancelRef.current) break;
      const t = tasks[i];
      const arrIdx = slideById.get(t.slideId);
      if (arrIdx === undefined) continue;

      if (t.questionHint && materialized.shouldGenerateImages) {
        setStatusText(`🎨 رسم صورة اللغز (${i + 1}/${tasks.length})...`);
        try {
          const art = await generateSlidePuzzleIllustration(
            t.question,
            t.categoryLabel,
            t.questionHint
          );
          workingSlides[arrIdx] = {
            ...workingSlides[arrIdx],
            imageDataUrl: art.dataUrl,
            imageName: art.imageName,
            imageChallengeMode:
              workingSlides[arrIdx].slideType === 'clues' ? 'blurToClear' : 'normal',
            imagePlacement: 'aboveBox',
            imageFit: 'contain',
          };
        } catch (err) {
          warnings.push(
            `تعذر رسم صورة الفقرة ${t.slideIndex + 1}: ${err instanceof Error ? err.message : 'خطأ'}`
          );
        }
      }

      if (cancelRef.current) break;

      if (t.revealHint && materialized.shouldGenerateRevealImages) {
        setStatusText(`🕵️ رسم صورة كشف اللغز (${i + 1}/${tasks.length})...`);
        try {
          const revArt = await generateSlidePuzzleIllustration(
            `توضيح وكشف الحل: ${t.explanationText || t.question}`,
            t.categoryLabel,
            t.revealHint
          );
          workingSlides[arrIdx] = {
            ...workingSlides[arrIdx],
            revealImageDataUrl: revArt.dataUrl,
            revealImageName: revArt.imageName,
          };
        } catch (err) {
          warnings.push(
            `تعذر رسم كشف اللغز للفقرة ${t.slideIndex + 1}: ${err instanceof Error ? err.message : 'خطأ'}`
          );
        }
      }
    }

    // 2) Voiceover generation if enabled
    let anyVoiceAdded = false;
    const chosenVoice: AiVoiceName = planToRun.preferredAiVoice || voiceName || 'Kore';
    if (materialized.shouldGenerateVoice && !cancelRef.current) {
      onVoiceChange(chosenVoice);
      for (let i = 0; i < workingSlides.length; i++) {
        if (cancelRef.current) break;
        const sl = workingSlides[i];
        setStatusText(`🎙️ توليد التعليق الصوتي (${i + 1}/${workingSlides.length})...`);
        const res = await generateSlideVoiceoverSafe(
          sl,
          chosenVoice,
          'full',
          (stepLabel) =>
            setStatusText(`🎙️ (${i + 1}/${workingSlides.length}) ${stepLabel}`)
        );
        workingSlides[i] = res.slide;
        if (
          res.slide.voiceover?.question ||
          res.slide.voiceover?.answer ||
          res.slide.voiceover?.options?.some(Boolean)
        ) {
          anyVoiceAdded = true;
        }
        if (res.warning) {
          warnings.push(res.warning);
          if (res.quotaExhausted) break;
        }
      }
    }

    // 3) Save generated questions to local vault quietly (excluding break dividers)
    try {
      const saveable = workingSlides.filter((s) => !s.id.includes('midroll'));
      if (saveable.length > 0) {
        await addQuestionsToBank(
          saveable,
          saveable[0]?.category || 'general',
          planToRun.projectTitle,
          true,
          targetFolderId || undefined
        );
        onSavedToBank?.();
      }
    } catch {
      // Non-fatal local storage notice
    }

    const summaryNotice = [
      `🎬 تم بناء "${planToRun.projectTitle}" (${workingSlides.length} شريحة · ${materialized.templatePatch.aspectRatio}) بنجاح!`,
      warnings.length > 0 ? `ملاحظة: ${warnings[0]}` : '',
    ]
      .filter(Boolean)
      .join(' — ');

    setStatusText('');
    setIsExecuting(false);
    setPreviewPlan(null);

    onInsertSlides(
      workingSlides,
      targetMode,
      anyVoiceAdded,
      summaryNotice,
      materialized.presetId,
      materialized.templatePatch,
      materialized.timingPatch
    );
  };

  const handleComposePlan = async (autoExecuteAfter: boolean) => {
    if (!brief.trim() && !attachedText.trim()) {
      setErrorMsg('اكتب طلبك للمخرج الذكي أو أرفق نصاً/أسئلة أولاً.');
      return;
    }

    setErrorMsg('');
    setIsPlanning(true);
    setStatusText('🧠 المخرج الذكي يحلل طلبك ويصمم القصة والأنواع والإخراج...');

    try {
      const { plan, model } = await composeStudioFromBrief({
        brief,
        attachedText,
        aspectRatioPref,
        imagePref,
        revealImagePref,
        voicePref,
        avoidQuestions: existingQuestions,
      });

      setProviderBadge(model ? `(${model})` : '');
      setIsPlanning(false);
      setStatusText('');

      if (autoExecuteAfter) {
        await executeMaterializedPlan(plan, insertMode);
      } else {
        setPreviewPlan(plan);
      }
    } catch (err) {
      setIsPlanning(false);
      setStatusText('');
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر الاتصال بالمخرج الذكي، حاول مجدداً.'
      );
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Header Banner */}
      <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--gold)]/40 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clapperboard className="w-4 h-4 text-[var(--gold)] shrink-0" />
            <span className="text-xs font-extrabold text-[var(--ptxt)]">
              المخرج الذكي الشامل (اكتب فكرتك وينفّذ الاستوديو كل شيء)
            </span>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--gold)]/15 text-[var(--gold)] border border-[var(--gold)]/30">
            متكامل
          </span>
        </div>
        <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
          صف طلبك بحرية كاملة — مثلاً خلطة من لغز 3 تلميحات + أوجد المختلف + كلمة مخفية + سؤال من 4 خيارات، أو أرفق أسئلتك ليعيد الذكاء تنسيقها وإضافة كشف اللغز والصور والصوت والقالب.
        </p>
      </div>

      {/* Starter Prompt Chips */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-bold text-[var(--pmuted)]">
          نماذج أوامر سريعة (اضغط للتعبئة أو التعديل):
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {STARTER_DIRECTOR_PROMPTS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => {
                setBrief(item.brief);
                if (item.id === 'transform-attached') {
                  setShowAttachmentBox(true);
                }
              }}
              className={`flex items-center gap-2 p-2 rounded-lg border text-right transition-colors cursor-pointer ${
                brief.trim() === item.brief.trim()
                  ? 'bg-[#00B050]/12 border-[#00B050] text-[var(--ptxt)]'
                  : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)]'
              }`}
            >
              <span className="text-base shrink-0">{item.emoji}</span>
              <span className="text-[11px] font-bold truncate">{item.title}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Free-Form Creative Brief Input */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-extrabold text-[var(--ptxt)]">
            أمرك للمخرج الذكي:
          </label>
          {brief.trim() && !busy && (
            <button
              type="button"
              onClick={() => setBrief('')}
              className="text-[10.5px] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
            >
              مسح النص
            </button>
          )}
        </div>
        <textarea
          rows={4}
          value={brief}
          disabled={busy}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="مثال: اعمل لي تحدي من 8 ألغاز؛ ابدأ بسؤالين أوجد المختلف، ثم 3 ألغاز تحقيق مع كشف اللغز بالصور، ثم كلمتين مخفيتين، ثم سؤال أخير صعب بدون كشف الحل للتعليقات، بصيغة 16:9 وصوت عميق..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-xs sm:text-sm text-[var(--ptxt)] placeholder:text-[var(--pmuted)] leading-relaxed resize-y"
        />
      </div>

      {/* Collapsible Raw Questions / File Attachment Box */}
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] overflow-hidden">
        <button
          type="button"
          disabled={busy}
          onClick={() => setShowAttachmentBox((v) => !v)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-right hover:bg-[var(--panel)]/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
            <span className="text-xs font-bold text-[var(--ptxt)] truncate">
              إرفاق أسئلة / نص خام / ملف (Word · Excel · TXT · بنك الذاكرة)
            </span>
            {attachedText.trim() && (
              <span className="px-1.5 py-0.5 rounded bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] text-[10px] font-mono-nums font-bold shrink-0">
                {attachedText.trim().split('\n').filter(Boolean).length} سطر
              </span>
            )}
          </div>
          {showAttachmentBox ? (
            <ChevronUp className="w-4 h-4 text-[var(--pmuted)] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--pmuted)] shrink-0" />
          )}
        </button>

        {showAttachmentBox && (
          <div className="p-3 pt-0 flex flex-col gap-2.5 border-t border-[var(--pline)]">
            <div className="flex flex-wrap items-center gap-2 pt-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.csv,.tsv,.xlsx,.xls,.docx,.json"
                onChange={(e) => void handleAttachFile(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
                <span>رفع ملف أسئلة</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePullFromBank()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold text-[var(--gold)] cursor-pointer"
              >
                <Brain className="w-3.5 h-3.5" />
                <span>سحب 10 أسئلة من الذاكرة</span>
              </button>

              {attachedText.trim() && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setAttachedText('')}
                  className="mr-auto text-[10.5px] text-rose-400 hover:underline cursor-pointer"
                >
                  تفريغ المرفق
                </button>
              )}
            </div>

            <textarea
              rows={4}
              value={attachedText}
              disabled={busy}
              onChange={(e) => setAttachedText(e.target.value)}
              placeholder="ألصق هنا أسئلة خام، ملاحظات، قائمة ألغاز غير منسقة، أو اسحبها من ملف أو من بنك الذاكرة... وسيقوم الذكاء باستيرادها وتحسينها وتوزيعها داخل الفيديو!"
              className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-xs text-[var(--ptxt)] placeholder:text-[var(--pmuted)] leading-relaxed resize-y"
            />
          </div>
        )}
      </div>

      {/* Compact Studio Overrides Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[var(--pmuted)]">أبعاد الفيديو</span>
          <select
            value={aspectRatioPref}
            disabled={busy}
            onChange={(e) => setAspectRatioPref(e.target.value as DirectorAspectRatioPref)}
            className="bg-[var(--panel)] border border-[var(--pline)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          >
            <option value="auto">🤖 تلقائي</option>
            <option value="9:16">📱 9:16 شورتس</option>
            <option value="16:9">🎥 16:9 طويل</option>
            <option value="1:1">⬜ 1:1 مربع</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[var(--pmuted)]">صور الألغاز</span>
          <select
            value={imagePref}
            disabled={busy}
            onChange={(e) => setImagePref(e.target.value as DirectorTogglePref)}
            className="bg-[var(--panel)] border border-[var(--pline)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          >
            <option value="auto">🤖 حسب الطلب</option>
            <option value="always">🎨 رسم للكل</option>
            <option value="none">🚫 بدون صور</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[var(--pmuted)]">صور كشف اللغز</span>
          <select
            value={revealImagePref}
            disabled={busy}
            onChange={(e) => setRevealImagePref(e.target.value as DirectorTogglePref)}
            className="bg-[var(--panel)] border border-[var(--pline)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          >
            <option value="auto">🤖 حسب الطلب</option>
            <option value="always">🕵️ رسم كشف</option>
            <option value="none">🚫 بدون</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[var(--pmuted)]">التعليق الصوتي</span>
          <select
            value={voicePref}
            disabled={busy}
            onChange={(e) => setVoicePref(e.target.value as DirectorTogglePref)}
            className="bg-[var(--panel)] border border-[var(--pline)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          >
            <option value="auto">🤖 حسب الخطة</option>
            <option value="always">🎙️ توليد صوت</option>
            <option value="none">🔇 بدون صوت</option>
          </select>
        </label>
      </div>

      {/* Insert Mode Picker when project already has slides */}
      {hasExistingSlides && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-[11px]">
          <span className="font-bold text-[var(--pmuted)]">عند الإدراج في الاستوديو:</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setInsertMode('replace')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                insertMode === 'replace'
                  ? 'bg-[#00B050] text-white'
                  : 'bg-[var(--panel)] text-[var(--pmuted)]'
              }`}
            >
              إنشاء مشروع جديد (استبدال)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setInsertMode('append')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold cursor-pointer ${
                insertMode === 'append'
                  ? 'bg-[#00B050] text-white'
                  : 'bg-[var(--panel)] text-[var(--pmuted)]'
              }`}
            >
              إضافة للشرائح الحالية
            </button>
          </div>
        </div>
      )}

      {/* Main Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy || (!brief.trim() && !attachedText.trim())}
          onClick={() => void handleComposePlan(true)}
          className="flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs font-extrabold transition-colors cursor-pointer"
        >
          {isExecuting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Zap className="w-4 h-4" />
          )}
          <span>صمّم ونفّذ الفيديو كاملاً الآن</span>
        </button>

        <button
          type="button"
          disabled={busy || (!brief.trim() && !attachedText.trim())}
          onClick={() => void handleComposePlan(false)}
          className="flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl bg-[var(--surface)] hover:border-[var(--gold)] disabled:opacity-50 text-[var(--ptxt)] border border-[var(--pline)] text-xs font-bold transition-colors cursor-pointer"
        >
          {isPlanning ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Wand2 className="w-4 h-4 text-[var(--gold)]" />
          )}
          <span>صمّم المخطط للمعاينة أولاً</span>
        </button>
      </div>

      {/* Live Progress Bar */}
      {statusText && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/35 text-xs text-[#00B050] dark:text-[#6ee7b7]">
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span className="truncate font-bold">{statusText}</span>
          </div>
          {isExecuting && (
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
              }}
              className="px-2 py-1 rounded-md bg-rose-500/20 text-rose-300 text-[10px] font-bold hover:bg-rose-500/30 shrink-0 cursor-pointer"
            >
              إيقاف
            </button>
          )}
        </div>
      )}

      {/* Error Box */}
      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Interactive Blueprint Preview Card */}
      {previewPlan && previewMaterialized && (
        <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--gold)]/55">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0" />
                <span className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                  {previewPlan.projectTitle} {providerBadge}
                </span>
              </div>
              <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                {previewPlan.directorSummary}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPreviewPlan(null)}
              title="إغلاق المعاينة"
              className="p-1 rounded-lg text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--panel)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Plan Technical Specs Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10.5px]">
            <div className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] flex items-center justify-between">
              <span className="text-[var(--pmuted)]">الأبعاد:</span>
              <span className="font-mono-nums font-extrabold text-[var(--ptxt)]">
                {previewMaterialized.templatePatch.aspectRatio}
              </span>
            </div>
            <div className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] flex items-center justify-between">
              <span className="text-[var(--pmuted)]">المدة التقريبية:</span>
              <span className="font-mono-nums font-extrabold text-[#00B050]">
                {previewMaterialized.estimatedMinutes} د
              </span>
            </div>
            <div className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] flex items-center justify-between">
              <span className="text-[var(--pmuted)]">الصور:</span>
              <span className="font-bold text-[var(--ptxt)] flex items-center gap-1">
                <Image className="w-3 h-3 text-[var(--gold)]" />
                {previewMaterialized.shouldGenerateImages
                  ? previewMaterialized.shouldGenerateRevealImages
                    ? 'لغز + كشف'
                    : 'للألغاز'
                  : 'بدون'}
              </span>
            </div>
            <div className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] flex items-center justify-between">
              <span className="text-[var(--pmuted)]">الصوت:</span>
              <span className="font-bold text-[var(--ptxt)] flex items-center gap-1">
                <Volume2 className="w-3 h-3 text-[#00B050]" />
                {previewMaterialized.shouldGenerateVoice ? previewPlan.preferredAiVoice : 'صامت'}
              </span>
            </div>
          </div>

          {/* Hook Preview */}
          <div className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px]">
            <span className="font-bold text-[var(--gold)]">⚡ الهوك الافتتاحي: </span>
            <span className="text-[var(--ptxt)]">{previewPlan.introHookText}</span>
          </div>

          {/* Slide Breakdown List */}
          <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-0.5">
            {previewPlan.slides.map((sl, idx) => (
              <div
                key={`${idx}-${sl.question.slice(0, 16)}`}
                className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]"
              >
                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-mono-nums font-bold px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] text-[var(--pmuted)]">
                      #{idx + 1}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#00B050]/12 text-[#00B050] dark:text-[#6ee7b7]">
                      {SLIDE_TYPE_ARABIC[sl.slideType] || sl.slideType}
                    </span>
                    {sl.visualPromptHint && (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[var(--gold)]/12 text-[var(--gold)]">
                        🎨 صورة للغز
                      </span>
                    )}
                    {sl.revealVisualHint && (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-400">
                        🕵️ صورة كشف
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] font-bold text-[var(--ptxt)] leading-snug">
                    {sl.question}
                  </p>
                  {sl.explanationText && (
                    <p className="text-[10.5px] text-[var(--pmuted)] leading-snug">
                      <strong className="text-[#00B050]">كشف اللغز:</strong> {sl.explanationText}
                    </p>
                  )}
                </div>

                {previewPlan.slides.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    title="حذف هذه الشريحة من المخطط"
                    onClick={() => {
                      setPreviewPlan((prev) =>
                        prev
                          ? {
                              ...prev,
                              slides: prev.slides.filter((_, sIdx) => sIdx !== idx),
                            }
                          : null
                      );
                    }}
                    className="p-1 rounded text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Execute Blueprint CTA */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void executeMaterializedPlan(previewPlan, insertMode)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>اعتماد وتنفيذ التصميم والصور والصوت ({previewPlan.slides.length})</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => setPreviewPlan(null)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)] hover:border-rose-400 text-[var(--ptxt)] text-xs font-bold cursor-pointer"
            >
              <span>تعديل الطلب وإلغاء المعاينة</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
