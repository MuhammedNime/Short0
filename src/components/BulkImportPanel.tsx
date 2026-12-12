import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FileUp,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  generateAiSceneSvg,
  generateSlidePuzzleIllustration,
} from '../services/aiClient';
import { insertMidRollBreakSlides } from '../utils/compilationBuilder';
import { buildFullStudioBackup, restoreFullStudioBackup } from '../storage/backupVault';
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
  CHANNEL_SAMPLE_SLIDES,
  ProjectWorkspaceType,
  QUIZ_CATEGORIES,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  SlideType,
  WORKSPACE_TYPES,
  inferProjectWorkspaceType,
} from '../types/quiz';
import { DuplicateMatchItem, findDuplicateMatches } from '../utils/duplicateDetector';
import { fileToImportText } from '../utils/fileImport';
import {
  BulkSplitMode,
  FlexibleImportFormat,
  parseFlexibleBulkImportText,
} from '../utils/flexibleBulkParser';
import { saveOrDownloadBlob } from '../utils/nativeDownload';
import { generateProjectSrt } from '../utils/subtitleExport';
import { DuplicateDecision, DuplicateWarningBanner } from './DuplicateWarningBanner';

interface BulkImportPanelProps {
  workspaceType?: ProjectWorkspaceType;
  project: QuizProject;
  onReplaceSlides: (slides: QuestionSlide[]) => void;
  onAppendSlides: (slides: QuestionSlide[]) => void;
  onImportFullProject: (project: QuizProject) => void;
  onSavedToVault?: () => void;
  onOpenVault?: () => void;
}

type ImportDestination = 'project' | 'folder' | 'both';

const QUICK_FOLDER_EMOJIS = [
  '📁',
  '🕌',
  '🌙',
  '💡',
  '🎯',
  '🎬',
  '💬',
  '📌',
  '⭐',
  '📚',
  '🔥',
  '🧮',
  '📖',
  '⚽',
  '🏛️',
];

const SLIDE_BADGE_NAMES: Record<SlideType, string> = {
  multiple: '4 خيارات',
  multiple3: '3 خيارات',
  trueFalse: 'صح/خطأ',
  clues: 'تلميحات',
  versus: 'VS مقارنة',
  oddOneOut: 'أوجد المختلف',
  emojiPuzzle: 'لغز إيموجي',
  elimination: 'إقصاء',
  higherLower: 'أعلى/أقل',
  tierList: 'تير ليست',
  fakeText: 'محادثة شات',
  stroopTest: 'ستروب',
  memoryFlash: 'الذاكرة',
  wouldYouRather: 'لو خيّروك',
  bracket: 'تصفيات',
  wordCipher: 'شفرة',
  opticalIllusion: 'خداع بصري',
  barRace: 'سباق أرقام',
  blitzRush: 'السرعة الخاطف ⚡',
  silhouetteGuess: 'خمّن من الظل 🕶️',
  connectionLink: 'ما الرابط؟ 🔗',
  teamBattle: 'مواجهة الفريقين ⚔️',
  storyScene: 'مشهد قصة',
  topList: 'توب / قائمة',
  quoteCard: 'اقتباس / فكرة',
  dialogue: 'حوار ثنائي',
  reminderKaraoke: 'دعاء / تذكير',
  stickmanScene: 'ستيكمان',
};

const SAMPLE_TEXT = `ما هي عاصمة دولة قطر؟
الكويت
* الدوحة
المنامة
مسقط
تقع مدينة الدوحة على ساحل الخليج العربي

كم عدد ألوان قوس قزح؟
5 ألوان
6 ألوان
* 7 ألوان
8 ألوان`;

const SAMPLE_TEXT_3 = `ما هو أطول نهر في قارة أفريقيا؟
* نهر النيل
نهر الأمازون
نهر دجلة
يمتد عبر عدة دول أفريقية حتى يصب في البحر المتوسط

أي كوكب يُعرف بالكوكب الأحمر؟
كوكب المشتري
* كوكب المريخ
كوكب عطارد`;

const SAMPLE_REMINDER_TEXT = `اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ
— حديث شريف

رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ
— سورة البقرة: 201

حَسْبِيَ اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ عَلَيْهِ تَوَكَّلْتُ وَهُوَ رَبُّ الْعَرْشِ الْعَظِيمِ
— سورة التوبة: 129

سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ
— كلمتان خفيفتان على اللسان`;

const SAMPLE_STICKMAN_TEXT = `[مندهش] هل تعلم أن 80% من وقتك يضيع في البدايات المؤجلة؟
الخطوة الأولى دائماً تبدو الأصعب

[يفكر] العقل البشري يخشى المهام الكبيرة عندما يراها ككتلة واحدة
قسّم الهدف الكبير إلى 10 دقائق فقط

[يشرح] قاعدة الدقيقتين تكسر حاجز التسويف فوراً
ابدأ بأصغر فعل ممكن الآن

[يتساءل] ماذا لو استمررت لمدة 21 يوماً دون انقطاع؟
ستتحول الخطوة الصغيرة إلى عادة راسخة

[يحتفل] النجاح لا يحتاج معجزة بل استمراراً ذكياً كل يوم!
ابدأ اليوم وشاركنا هدفك في التعليقات`;

const SAMPLE_RIDDLES_WITH_REVEAL = `اللغز 1: رجل يعيش في الطابق العاشر، يصعد بالمصعد للعاشر فقط عندما تمطر السماء!
تلميح 1: يتعلق الأمر بطول الرجل وأزرار المصعد
تلميح 2: في الأيام العادية ينزل في السابع ويكمل على الدرج
الحل: لأنه قصير القامة ولا يصل للزر 10 إلا باستخدام مظلته
كشف اللغز: في الأيام الممطرة يحمل مظلة طويلة تمكنه من ضغط الزر رقم 10 بسهولة.

اللغز 2: جريمة في القصر: وُجد شخص في وسط غرفة دافئة وعلى أرضيتها بركة ماء وحبل بالسقف دون أي كرسي!
تلميح: الغرفة فارغة تماماً ودافئة جداً
الحل: وقف على قالب جليد كبير ثم ذاب!
كشف اللغز: صعد فوق قالب جليد سميك وعندما ذاب بفعل الدفء تحول إلى بركة ماء على الأرض.

اللغز 3: مدن بلا بيوت، وأنهار بلا ماء، وطرق بلا سيارات.. ما هي؟
الحل: الخريطة
كشف اللغز: الخريطة تجمع أسماء القارات والمدن والأنهار مرسومةً على الورق أو الشاشة!`;

function buildIndentedFolders(folders: BankFolder[]): Array<{ id: string; label: string; category?: QuizCategory }> {
  const byParent = new Map<string | null, BankFolder[]>();
  for (const f of folders) {
    const p = f.parentId || null;
    const arr = byParent.get(p) ?? [];
    arr.push(f);
    byParent.set(p, arr);
  }
  const out: Array<{ id: string; label: string; category?: QuizCategory }> = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const f of byParent.get(parentId) ?? []) {
      if (visited.has(f.id)) continue;
      visited.add(f.id);
      const prefix = depth > 0 ? `${'— '.repeat(depth)}` : '';
      out.push({ id: f.id, label: `${prefix}${f.emoji || '📁'} ${f.name}`, category: f.category });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const f of folders) {
    if (!visited.has(f.id)) {
      out.push({ id: f.id, label: `${f.emoji || '📁'} ${f.name}`, category: f.category });
    }
  }
  return out;
}

export const BulkImportPanel: React.FC<BulkImportPanelProps> = ({
  workspaceType,
  project,
  onReplaceSlides,
  onAppendSlides,
  onImportFullProject,
  onSavedToVault,
  onOpenVault,
}) => {
  const resolvedWorkspace = workspaceType ?? inferProjectWorkspaceType(project);
  const workspaceMeta = WORKSPACE_TYPES.find((w) => w.id === resolvedWorkspace);
  const isReminderMode = resolvedWorkspace === 'reminder';
  const isStoryMode = resolvedWorkspace === 'stickman' || resolvedWorkspace === 'narrative';

  const getDefaultFormatForWorkspace = useCallback((): FlexibleImportFormat => {
    if (resolvedWorkspace === 'reminder') return 'reminderKaraoke';
    if (resolvedWorkspace === 'stickman') return 'stickmanScene';
    if (resolvedWorkspace === 'narrative') return 'storyScene';
    if (resolvedWorkspace === 'quiz3') return 'multiple3';
    if (resolvedWorkspace === 'trueFalse') return 'trueFalse';
    if (resolvedWorkspace === 'versus') return 'versus';
    if (resolvedWorkspace === 'clues') return 'clues';
    return 'auto';
  }, [resolvedWorkspace]);

  const [rawText, setRawText] = useState('');
  const [destination, setDestination] = useState<ImportDestination>('project');
  const [importFormat, setImportFormat] = useState<FlexibleImportFormat>(getDefaultFormatForWorkspace);
  const [splitMode, setSplitMode] = useState<BulkSplitMode>('auto');
  const [importCategory, setImportCategory] = useState<QuizCategory>(() =>
    isReminderMode ? 'islamic' : 'general'
  );
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [autoIllustrateOnImport, setAutoIllustrateOnImport] = useState(false);
  const [illustrateStyle, setIllustrateStyle] = useState<'puzzle' | 'documentary' | 'spotDiff'>('puzzle');
  const [autoMidRollOnImport, setAutoMidRollOnImport] = useState(false);
  const [isBatchIllustrating, setIsBatchIllustrating] = useState(false);

  // Folders state + inline folder creator
  const [folders, setFolders] = useState<BankFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderEmoji, setNewFolderEmoji] = useState('📁');
  const [newFolderParentId, setNewFolderParentId] = useState<string>('');
  const [newFolderCategory, setNewFolderCategory] = useState<QuizCategory>('general');

  // Preview & feedback
  const [excludedIndices, setExcludedIndices] = useState<Set<number>>(() => new Set());
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    slides: QuestionSlide[];
    mode: 'replace' | 'append';
    matches: DuplicateMatchItem[];
  } | null>(null);
  const [dupDecisions, setDupDecisions] = useState<Record<number, DuplicateDecision>>({});
  const projectFileRef = useRef<HTMLInputElement | null>(null);
  const questionsFileRef = useRef<HTMLInputElement | null>(null);

  const loadFolders = useCallback(async () => {
    const list = await getAllBankFolders();
    setFolders(list);
  }, []);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    setImportFormat(getDefaultFormatForWorkspace());
    setImportCategory(resolvedWorkspace === 'reminder' ? 'islamic' : 'general');
    setPendingImport(null);
    setFeedback(null);
    setErrorFeedback(null);
  }, [resolvedWorkspace, getDefaultFormatForWorkspace]);

  useEffect(() => {
    setExcludedIndices(new Set());
  }, [rawText, importFormat, splitMode, importCategory]);

  const folderOptions = useMemo(() => buildIndentedFolders(folders), [folders]);

  const selectedFolderBreadcrumb = useMemo(
    () => (selectedFolderId ? buildFolderBreadcrumb(selectedFolderId, folders) : ''),
    [selectedFolderId, folders]
  );

  const allParsedSlides = useMemo(
    () =>
      parseFlexibleBulkImportText(rawText, {
        defaultCategory: importCategory,
        formatOverride: importFormat,
        splitMode,
      }),
    [rawText, importCategory, importFormat, splitMode]
  );

  const activeParsedSlides = useMemo(
    () => allParsedSlides.filter((_, idx) => !excludedIndices.has(idx)),
    [allParsedSlides, excludedIndices]
  );

  const handleCreateCustomFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) {
      setErrorFeedback('اكتب اسم المجلد الجديد أولاً.');
      return;
    }
    setErrorFeedback(null);
    try {
      const created = await createBankFolder({
        name: clean,
        parentId: newFolderParentId || null,
        category: newFolderCategory,
        emoji: newFolderEmoji,
      });
      if (firebaseAuth.currentUser) {
        void pushBankFoldersToCloud([created]).catch(() => {});
      }
      await loadFolders();
      setSelectedFolderId(created.id);
      if (created.category) setImportCategory(created.category);
      if (destination === 'project') {
        setDestination('folder');
      }
      setNewFolderName('');
      setIsCreatingFolder(false);
      setFeedback(`تم إنشاء مجلد «${created.emoji || '📁'} ${created.name}» واختياره للحفظ.`);
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'تعذر إنشاء المجلد.');
    }
  };

  const handleSaveCurrentProjectToFolder = async () => {
    if (project.slides.length === 0) return;
    setErrorFeedback(null);
    setFeedback(null);
    try {
      const fId = selectedFolderId || undefined;
      const fPath = fId ? buildFolderBreadcrumb(fId, folders) : '';
      const res = await addQuestionsToBank(
        project.slides,
        importCategory,
        fPath || project.name || 'من الاستوديو',
        false,
        fId,
        fPath,
        { allowDuplicates }
      );
      if (firebaseAuth.currentUser && res.addedItems.length > 0) {
        void pushBankQuestionsToCloud(res.addedItems).catch(() => {});
      }
      onSavedToVault?.();
      setFeedback(
        `تم حفظ ${res.addedItems.length} شريحة من المشروع الحالي داخل ${
          fPath ? `مجلد «${fPath}»` : 'الذاكرة (بدون مجلد)'
        }${res.skippedDuplicates > 0 ? ` — تم تخطي ${res.skippedDuplicates} مكرراً` : ''}.`
      );
    } catch {
      setErrorFeedback('تعذر حفظ شرائح المشروع في الذاكرة.');
    }
  };

  const handleQuestionsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorFeedback(null);
    try {
      setFeedback('جارٍ قراءة الملف...');
      const lower = file.name.toLowerCase();
      if (
        lower.endsWith('.json') ||
        lower.endsWith('.txt') ||
        lower.endsWith('.md') ||
        lower.endsWith('.srt')
      ) {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        if (!text.trim()) {
          setFeedback(null);
          setErrorFeedback('الملف فارغ.');
        } else {
          setRawText(text);
          setFeedback('تم استيراد النص من الملف. راجع العناصر المستخرجة ثم اختر وجهة الإرسال.');
        }
        e.target.value = '';
        return;
      }

      const res = await fileToImportText(file);
      if (res.count === 0) {
        const fallbackText = (await file.text()).replace(/^\uFEFF/, '');
        if (fallbackText.trim()) {
          setRawText(fallbackText);
          setFeedback('تم تحميل محتوى الملف للمعاينة، اختر النمط أو الفاصل المناسب بالأسفل.');
        } else {
          setFeedback(null);
          setErrorFeedback('تعذر استخراج عناصر من الملف.');
        }
      } else {
        setRawText(res.text);
        setFeedback(
          `تمت قراءة ${res.count} عنصر من الملف، راجعها بالأسفل ثم أرسلها للمشروع أو المجلد.` +
            (res.missing > 0
              ? ` (${res.missing} بدون علامة إجابة، اعتُبر الأول صحيحاً ويمكنك تعديلها بنجمة *)`
              : '')
        );
      }
    } catch {
      setFeedback(null);
      setErrorFeedback('تعذرت قراءة الملف. يدعم الاستيراد Word (.docx), Excel (.xlsx), CSV, JSON, TXT.');
    }
    e.target.value = '';
  };

  const saveSlidesToTargetFolder = async (slidesToSave: QuestionSlide[]) => {
    const fId = selectedFolderId || undefined;
    const fPath = fId ? buildFolderBreadcrumb(fId, folders) : '';
    const res = await addQuestionsToBank(
      slidesToSave,
      importCategory,
      fPath || 'استيراد سريع',
      false,
      fId,
      fPath,
      { allowDuplicates }
    );
    if (firebaseAuth.currentUser && res.addedItems.length > 0) {
      void pushBankQuestionsToCloud(res.addedItems).catch(() => {});
    }
    onSavedToVault?.();
    return { addedCount: res.addedItems.length, skippedDuplicates: res.skippedDuplicates, fPath };
  };

  const enrichSlidesWithAiIllustrations = async (
    inputSlides: QuestionSlide[],
    style: 'puzzle' | 'documentary' | 'spotDiff'
  ): Promise<{ slides: QuestionSlide[]; generatedCount: number }> => {
    const out: QuestionSlide[] = [];
    let generatedCount = 0;
    const targets = inputSlides.filter((s) => !s.imageDataUrl && !s.disabled);
    let done = 0;

    for (const s of inputSlides) {
      if (s.imageDataUrl || s.disabled || (s.badgeText || '').includes('استراحة')) {
        out.push(s);
        continue;
      }
      done += 1;
      setFeedback(`🎨 جارٍ رسم صورة توضيحية ذكية (${done} من ${targets.length})...`);
      const ansHint = s.options?.[s.correctIndex] || s.explanationText || '';
      try {
        if (style === 'puzzle') {
          const res = await generateSlidePuzzleIllustration(
            s.question,
            s.category || importCategory || 'general',
            ansHint
          );
          generatedCount += 1;
          out.push({
            ...s,
            imageDataUrl: res.dataUrl,
            imageName: res.imageName || 'puzzle-illustration.png',
            imagePlacement: s.imagePlacement || 'aboveBox',
          });
        } else {
          const res = await generateAiSceneSvg(
            s.question,
            style === 'spotDiff' ? 'spotDiff' : 'documentary',
            s.category || importCategory || 'general',
            ansHint
          );
          generatedCount += 1;
          out.push({
            ...s,
            imageDataUrl: res.dataUrl,
            imageName: res.imageName || (style === 'spotDiff' ? 'spot-diff.png' : 'documentary-scene.png'),
            imagePlacement: s.imagePlacement || 'aboveBox',
            spotDiffTarget:
              s.spotDiffTarget ??
              (style === 'spotDiff'
                ? { xPct: 66, yPct: 48, radiusPct: 14, label: ansHint || '' }
                : undefined),
          });
        }
      } catch {
        out.push(s);
      }
    }

    return { slides: out, generatedCount };
  };

  const handleBatchIllustrateProject = async () => {
    if (project.slides.length === 0 || isBatchIllustrating) return;
    setErrorFeedback(null);
    setIsBatchIllustrating(true);
    try {
      const { slides: enriched, generatedCount } = await enrichSlidesWithAiIllustrations(
        project.slides,
        illustrateStyle
      );
      if (generatedCount > 0) {
        onReplaceSlides(enriched);
        setFeedback(`تم توليد ${generatedCount} صورة توضيحية ذكية لشرائح المشروع الحالي ✓`);
      } else {
        setFeedback('جميع الشرائح النشطة تحتوي بالفعل على صور توضيحية.');
      }
    } catch {
      setErrorFeedback('تعذر توليد بعض الصور التوضيحية تلقائياً.');
    } finally {
      setIsBatchIllustrating(false);
    }
  };

  const finalizeImport = async (slidesToUse: QuestionSlide[], mode: 'replace' | 'append') => {
    if (slidesToUse.length === 0) {
      setFeedback(null);
      setErrorFeedback('لم يتم العثور على عناصر جديدة للإرسال.');
      setPendingImport(null);
      return;
    }

    let finalSlides = slidesToUse;
    if (autoIllustrateOnImport) {
      setIsBatchIllustrating(true);
      try {
        const res = await enrichSlidesWithAiIllustrations(finalSlides, illustrateStyle);
        finalSlides = res.slides;
      } finally {
        setIsBatchIllustrating(false);
      }
    }

    if (autoMidRollOnImport && finalSlides.length >= 8) {
      finalSlides = insertMidRollBreakSlides(
        finalSlides,
        5,
        'استعد للمرحلة التالية ⚡ هل ما زلت بلا أخطاء؟'
      );
    }

    const sendToProject = destination === 'project' || destination === 'both';
    const sendToFolder = destination === 'folder' || destination === 'both';

    if (sendToProject) {
      if (mode === 'replace') {
        onReplaceSlides(finalSlides);
      } else {
        onAppendSlides(finalSlides);
      }
    }

    let folderSummary = '';
    if (sendToFolder) {
      const folderRes = await saveSlidesToTargetFolder(finalSlides);
      folderSummary = `وحُفظ ${folderRes.addedCount} عنصر في ${
        folderRes.fPath ? `مجلد «${folderRes.fPath}»` : 'الذاكرة'
      }${folderRes.skippedDuplicates > 0 ? ` (تجاوز ${folderRes.skippedDuplicates} مكرر)` : ''}`;
    }

    if (sendToProject && sendToFolder) {
      setFeedback(
        `تمت ${mode === 'replace' ? 'استبدال' : 'إضافة'} ${finalSlides.length} عنصر للمشروع ${folderSummary}.`
      );
    } else if (sendToFolder) {
      setFeedback(`تم الحفظ بنجاح: أُرسل ${folderSummary.replace(/^وحُفظ\s*/, '')}.`);
    } else {
      setFeedback(
        mode === 'replace'
          ? `تم استبدال القائمة بـ ${finalSlides.length} عنصر.`
          : `تمت إضافة ${finalSlides.length} عنصر إلى المشروع الحالي.`
      );
    }

    setErrorFeedback(null);
    setPendingImport(null);
    setDupDecisions({});
    setRawText('');
  };

  const handleImport = async (mode: 'replace' | 'append') => {
    setErrorFeedback(null);
    if (activeParsedSlides.length === 0) {
      setFeedback(null);
      setErrorFeedback(
        'اكتب أو الصق أي محتوى فوق (أسئلة بخيارات، سطر بـ | ، سطرين سؤال وجواب، أذكار، مشاهد، أو JSON).'
      );
      return;
    }

    const sendToProject = destination === 'project' || destination === 'both';
    if (allowDuplicates || !sendToProject || isReminderMode || isStoryMode) {
      await finalizeImport(activeParsedSlides, mode);
      return;
    }

    const matches = await findDuplicateMatches(activeParsedSlides, {
      currentSlides: mode === 'append' ? project.slides : [],
      includeBank: true,
      includeSavedProjects: true,
      excludeProjectId: project.id,
    });

    if (matches.length > 0) {
      const initialDecisions: Record<number, DuplicateDecision> = {};
      matches.forEach((m) => {
        initialDecisions[m.candidateIndex] = 'pending';
      });
      setDupDecisions(initialDecisions);
      setPendingImport({ slides: activeParsedSlides, mode, matches });
      return;
    }

    await finalizeImport(activeParsedSlides, mode);
  };

  const handleApplyDuplicateReview = () => {
    if (!pendingImport) return;
    const filtered = pendingImport.slides.filter((_, idx) => dupDecisions[idx] !== 'skip');
    void finalizeImport(filtered, pendingImport.mode);
  };

  const handleLoadChannelSamples = () => {
    const cloned = CHANNEL_SAMPLE_SLIDES.map((s, i) => ({
      ...s,
      id: `channel-slide-${Date.now()}-${i}`,
      options: [...s.options] as [string, string, string, string],
    }));
    onReplaceSlides(cloned);
    setFeedback('تم تحميل أسئلة القناة الافتراضية الأربعة بنجاح.');
  };

  const handleExportSrtSubtitles = async () => {
    const srtText = generateProjectSrt(
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    const blob = new Blob([srtText], { type: 'text/plain;charset=utf-8' });
    const fileName = `subtitles-${Date.now()}.srt`;
    const res = await saveOrDownloadBlob(blob, fileName, 'text/plain');
    if (res.ok) {
      setFeedback(`تم تصدير ملف الترجمة (${fileName}) بنجاح ✓`);
    }
  };

  const handleDownloadBackup = async () => {
    const json = JSON.stringify(project, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const fileName = `quizpro-reels-project-${Date.now()}.json`;
    const res = await saveOrDownloadBlob(blob, fileName, 'application/json');
    if (res.savedNatively && res.ok) {
      setFeedback(`تم حفظ النسخة الاحتياطية في التنزيلات: ${fileName}`);
    }
  };

  const handleDownloadFullWorkspaceBackup = async () => {
    try {
      const bundle = await buildFullStudioBackup(project);
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const fileName = `shorts-studio-backup-${Date.now()}.json`;
      const res = await saveOrDownloadBlob(blob, fileName, 'application/json');
      if (res.ok) {
        setFeedback(
          `تم حفظ النسخة الشاملة (${bundle.projects.length} مشاريع و ${bundle.customPresets.length} ستايل).`
        );
      }
    } catch {
      setErrorFeedback('تعذر تجهيز النسخة الشاملة.');
    }
  };

  const handleLoadBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const restored = await restoreFullStudioBackup(content);
      onImportFullProject(restored.activeProject);
      setFeedback(
        restored.restoredProjectsCount > 1 || restored.restoredPresetsCount > 0
          ? `تمت استعادة ${restored.restoredProjectsCount} مشروع و ${restored.restoredPresetsCount} ستايل بنجاح.`
          : 'تم استرجاع ملف المشروع بنجاح مع القالب والأصوات.'
      );
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'تعذر قراءة ملف المشروع.');
    }
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 1) Destination + Flexible Folder Bar */}
      <section className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-[var(--ptxt)]">
            وجهة الإرسال والحفظ المرنة
          </span>
          {onOpenVault && (
            <button
              type="button"
              onClick={onOpenVault}
              className="flex items-center gap-1 text-[11px] font-bold text-[#00B050] hover:underline cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>فتح مكتبة المجلدات</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
          {(
            [
              { id: 'project', label: 'المشروع الحالي' },
              { id: 'folder', label: 'مجلد بالذاكرة فقط' },
              { id: 'both', label: 'المشروع + المجلد' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDestination(opt.id)}
              className={`py-1.5 px-1.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                destination === opt.id
                  ? 'bg-[#00B050] text-white'
                  : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Folder Selector + Quick Inline Folder Creator */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <select
              value={selectedFolderId}
              onChange={(e) => {
                const fid = e.target.value;
                setSelectedFolderId(fid);
                const found = folders.find((f) => f.id === fid);
                if (found?.category) setImportCategory(found.category);
                if (fid && destination === 'project') {
                  setDestination('both');
                }
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
            >
              <option value="">📂 اختر مجلد الحفظ (أو بدون مجلد)</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setIsCreatingFolder((v) => !v);
                setNewFolderParentId(selectedFolderId);
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                isCreatingFolder
                  ? 'bg-[#00B050] border-[#00B050] text-white'
                  : 'bg-[var(--panel)] border-[#00B050]/45 text-[#00B050] dark:text-[#6ee7b7] hover:border-[#00B050]'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>مجلد جديد</span>
            </button>
          </div>

          {isCreatingFolder && (
            <form
              onSubmit={(e) => void handleCreateCustomFolder(e)}
              className="p-2.5 rounded-xl bg-[var(--panel)] border border-[#00B050]/60 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                  إنشاء مجلد باسمك لحفظ الأسئلة والمحتوى بداخله
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreatingFolder(false)}
                  className="text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={newFolderEmoji}
                  onChange={(e) => setNewFolderEmoji(e.target.value)}
                  className="px-1.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs"
                >
                  {QUICK_FOLDER_EMOJIS.map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="اسم المجلد (مثال: أسئلة رمضان، قصص أنبياء، نصوصي...)"
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newFolderParentId}
                  onChange={(e) => setNewFolderParentId(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                >
                  <option value="">كمجلد رئيسي</option>
                  {folderOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      داخل: {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={newFolderCategory}
                  onChange={(e) => setNewFolderCategory(e.target.value as QuizCategory)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                >
                  {QUIZ_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsCreatingFolder(false)}
                  className="px-2.5 py-1 rounded-lg text-[11px] text-[var(--pmuted)] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1 px-3 py-1 rounded-lg bg-[#00B050] text-white text-[11px] font-bold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>إنشاء واختيار</span>
                </button>
              </div>
            </form>
          )}

          {project.slides.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSaveCurrentProjectToFolder()}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--panel)] hover:border-[#00B050] border border-[var(--pline)] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>
                احفظ شرائح المشروع الحالي ({project.slides.length}) في{' '}
                {selectedFolderBreadcrumb ? `«${selectedFolderBreadcrumb}»` : 'الذاكرة'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 2) Flexible Text / File Import Section */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--ptxt)]">
            {isReminderMode
              ? 'استيراد أدعية / آيات مرن 🌙'
              : isStoryMode
                ? `استيراد مشاهد (${workspaceMeta?.shortLabel || 'القصة'}) دفعة واحدة`
                : `استيراد مرن لأي محتوى (${workspaceMeta?.shortLabel || 'الاستوديو'})`}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {!isReminderMode && !isStoryMode && (
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_RIDDLES_WITH_REVEAL)}
                className="flex items-center gap-1 text-xs text-[#22c55e] hover:underline font-bold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>ألغاز + كشف اللغز 🧩</span>
              </button>
            )}
            {!isReminderMode && !isStoryMode && resolvedWorkspace === 'quiz4' && (
              <button
                type="button"
                onClick={handleLoadChannelSamples}
                className="flex items-center gap-1 text-xs text-[var(--gold)] hover:underline font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>أمثلة القناة (4)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setRawText(
                  isReminderMode
                    ? SAMPLE_REMINDER_TEXT
                    : isStoryMode
                      ? SAMPLE_STICKMAN_TEXT
                      : importFormat === 'multiple3'
                        ? SAMPLE_TEXT_3
                        : SAMPLE_TEXT
                )
              }
              className="flex items-center gap-1 text-xs text-[#00B050] hover:underline font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isReminderMode
                  ? 'أذكار جاهزة'
                  : isStoryMode
                    ? 'قصة 5 مشاهد جاهزة'
                    : 'نموذج نصي'}
              </span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
          يدعم كل التنسيقات تلقائياً: فقرات، جداول <code className="font-mono">CSV</code> (فاصلة أو فاصلة منقوطة)،
          أسئلة مرقمة (<code className="font-mono">1-</code>)، فواصل <code className="font-mono">|</code>، سطرين سؤال وجواب، أو{' '}
          <code className="font-mono">JSON</code>.
        </p>

        {/* Format + Split + Category Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold text-[var(--pmuted)]">نوع المحتوى</label>
            <select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value as FlexibleImportFormat)}
              className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
            >
              <option value="auto">✨ تلقائي ذكي (يكتشف النوع)</option>
              <optgroup label="أسئلة ومسابقات">
                <option value="multiple">4 خيارات</option>
                <option value="multiple3">3 خيارات</option>
                <option value="trueFalse">صح أم خطأ</option>
                <option value="clues">3 تلميحات + الحل</option>
                <option value="versus">مقارنة VS</option>
              </optgroup>
              <optgroup label="قصص، تذكير ومحتوى حر">
                <option value="reminderKaraoke">تذكير ودعاء خام 🌙</option>
                <option value="stickmanScene">ستيكمان / أنيمي 🕺</option>
                <option value="storyScene">مشهد قصة 🎬</option>
                <option value="quoteCard">بطاقة اقتباس / فكرة 💡</option>
                <option value="topList">توب 5 / قائمة 🏆</option>
                <option value="dialogue">حوار ثنائي 🎙️</option>
              </optgroup>
              <optgroup label="ألعاب وتحديات فايرال">
                <option value="blitzRush">تحدي السرعة 3ث ⚡</option>
                <option value="silhouetteGuess">خمّن من الظل 🕶️</option>
                <option value="connectionLink">ما الرابط المشترك؟ 🔗</option>
                <option value="teamBattle">مواجهة الفريقين ⚔️</option>
                <option value="oddOneOut">أوجد المختلف 👀</option>
                <option value="emojiPuzzle">خمّن الإيموجي 🧩</option>
                <option value="elimination">الإقصاء التدريجي 🚪</option>
                <option value="higherLower">أعلى أم أقل ⚖️</option>
                <option value="tierList">تير ليست S-C 🏆</option>
                <option value="fakeText">محادثة شات 💬</option>
                <option value="wouldYouRather">لو خيّروك %</option>
              </optgroup>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold text-[var(--pmuted)]">طريقة التقسيم</label>
            <select
              value={splitMode}
              onChange={(e) => setSplitMode(e.target.value as BulkSplitMode)}
              className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
            >
              <option value="auto">تقسيم ذكي تلقائي</option>
              <option value="paragraphs">كل فقرة = عنصر</option>
              <option value="lines">كل سطر = عنصر مستقل</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold text-[var(--pmuted)]">التصنيف بالذاكرة</label>
            <select
              value={importCategory}
              onChange={(e) => setImportCategory(e.target.value as QuizCategory)}
              className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
            >
              {QUIZ_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji} {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <input
          ref={questionsFileRef}
          type="file"
          accept=".docx,.xlsx,.csv,.txt,.md,.srt,.json"
          onChange={(e) => void handleQuestionsFile(e)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => questionsFileRef.current?.click()}
          className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
        >
          <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
          <span>استيراد من ملف (Word / Excel / CSV / JSON / TXT)</span>
        </button>

        <textarea
          rows={7}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            importFormat === 'reminderKaraoke'
              ? `اللهم أعنّي على ذكرك وشكرك وحسن عبادتك\n— حديث شريف\n\nربنا آتنا في الدنيا حسنة وفي الآخرة حسنة\n— سورة البقرة`
              : importFormat === 'stickmanScene' || importFormat === 'storyScene'
                ? `[مندهش] جملة المشهد الأول هنا...\nنقطة داعمة اختيارية\n\n[يفكر] جملة المشهد الثاني...`
                : `الصق أي صيغة:\n1) سؤال ثم الخيارات تحته مع * قبل الصحيح\n2) أو سطر واحد بـ | مثل: ما عاصمة قطر؟ | الكويت | الدوحة* | مسقط | المنامة\n3) أو سطرين سؤال وجواب أو أفكار مفردة أو JSON`
          }
          className="w-full p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-xs text-[var(--ptxt)] placeholder:text-[var(--pmuted)] leading-relaxed"
        />

        {/* Live Parsed Preview Strip */}
        {allParsedSlides.length > 0 && (
          <div className="rounded-xl bg-[var(--surface)] border border-[#00B050]/40 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsPreviewExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
              >
                {isPreviewExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>معاينة المستخرج ({activeParsedSlides.length} عنصر جاهز)</span>
              </button>
              {excludedIndices.size > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedIndices(new Set())}
                  className="text-[10px] font-bold text-[var(--gold)] hover:underline cursor-pointer"
                >
                  استرجاع المحذوف ({excludedIndices.size})
                </button>
              )}
            </div>

            {isPreviewExpanded && (
              <div className="max-h-44 overflow-y-auto flex flex-col gap-1.5 pr-0.5">
                {allParsedSlides.map((sl, idx) => {
                  if (excludedIndices.has(idx)) return null;
                  const typeName = SLIDE_BADGE_NAMES[sl.slideType || 'multiple'] || 'شريحة';
                  const validOpts = (sl.options || []).filter(Boolean);
                  return (
                    <div
                      key={sl.id}
                      className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px]"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] text-[10px] font-bold">
                            {typeName}
                          </span>
                          <span className="font-bold text-[var(--ptxt)] truncate max-w-[230px]">
                            {sl.question}
                          </span>
                        </div>
                        {validOpts.length > 0 && (
                          <span className="text-[10px] text-[var(--pmuted)] truncate">
                            {validOpts.slice(0, 4).join(' · ')}
                          </span>
                        )}
                        {sl.explanationText && (
                          <span className="text-[10px] text-[#00B050] dark:text-[#6ee7b7] truncate">
                            💡 كشف اللغز: {sl.explanationText}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        title="استبعاد هذا العنصر"
                        onClick={() =>
                          setExcludedIndices((prev) => new Set([...prev, idx]))
                        }
                        className="p-0.5 text-[var(--pmuted)] hover:text-rose-400 shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* AI Illustrative Enrichment & Marathon Options for Transferred Riddles */}
        {!isReminderMode && (
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[11px] font-bold text-[var(--ptxt)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoIllustrateOnImport}
                  onChange={(e) => setAutoIllustrateOnImport(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#00B050]"
                />
                <span>🎨 توليد صور توضيحية ذكية لكل لغز عند النقل</span>
              </label>
              <select
                value={illustrateStyle}
                onChange={(e) =>
                  setIllustrateStyle(e.target.value as 'puzzle' | 'documentary' | 'spotDiff')
                }
                className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[10px] font-bold text-[var(--ptxt)]"
              >
                <option value="puzzle">رسم توضيحي للغز 🧩</option>
                <option value="documentary">مشهد وثائقي سينمائي 🎬</option>
                <option value="spotDiff">صورة اختلاف بصري 🔍</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-[var(--pmuted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoMidRollOnImport}
                onChange={(e) => setAutoMidRollOnImport(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#00B050]"
              />
              <span>☕ إضافة فواصل استراحة تلقائية كل 5 ألغاز (للقوائم 8+)</span>
            </label>

            {project.slides.length > 0 && (
              <button
                type="button"
                disabled={isBatchIllustrating}
                onClick={() => void handleBatchIllustrateProject()}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] hover:border-[#00B050] disabled:opacity-50 border border-[var(--pline)] text-[11px] font-bold text-[var(--ptxt)] transition-colors cursor-pointer"
              >
                {isBatchIllustrating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B050]" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 text-[#00B050]" />
                )}
                <span>
                  {isBatchIllustrating
                    ? 'جارٍ رسم الصور التوضيحية...'
                    : `🎨 رسم صور توضيحية ذكية لشرائح المشروع الحالي (${project.slides.length})`}
                </span>
              </button>
            )}
          </div>
        )}

        <label className="flex items-center gap-2 text-[11px] text-[var(--pmuted)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowDuplicates}
            onChange={(e) => setAllowDuplicates(e.target.checked)}
            className="w-3.5 h-3.5 accent-[#00B050]"
          />
          <span>السماح بالحفظ والإضافة حتى مع تشابه النصوص</span>
        </label>

        {feedback && (
          <div className="px-3 py-2 rounded-lg bg-[#00B050]/12 border border-[#00B050]/35 text-xs text-[#00B050] dark:text-[#6ee7b7]">
            {feedback}
          </div>
        )}

        {errorFeedback && (
          <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-400">
            {errorFeedback}
          </div>
        )}

        {pendingImport && (
          <DuplicateWarningBanner
            matches={pendingImport.matches}
            decisions={dupDecisions}
            onDecisionChange={(idx, d) =>
              setDupDecisions((prev) => ({ ...prev, [idx]: d }))
            }
            onAcceptAll={() => {
              const all: Record<number, DuplicateDecision> = {};
              pendingImport.matches.forEach((m) => {
                all[m.candidateIndex] = 'keep';
              });
              setDupDecisions(all);
            }}
            onSkipAll={() => {
              const all: Record<number, DuplicateDecision> = {};
              pendingImport.matches.forEach((m) => {
                all[m.candidateIndex] = 'skip';
              });
              setDupDecisions(all);
            }}
            onConfirmApply={handleApplyDuplicateReview}
            onDismiss={() => setPendingImport(null)}
            confirmLabel={
              pendingImport.mode === 'replace'
                ? 'استبدال القائمة بالعناصر المعتمدة'
                : 'إضافة العناصر المعتمدة'
            }
          />
        )}

        {destination === 'folder' ? (
          <button
            type="button"
            disabled={activeParsedSlides.length === 0}
            onClick={() => void handleImport('append')}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>
              حفظ ({activeParsedSlides.length}) في{' '}
              {selectedFolderBreadcrumb ? `«${selectedFolderBreadcrumb}»` : 'الذاكرة'}
            </span>
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={activeParsedSlides.length === 0}
              onClick={() => void handleImport('append')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>
                {destination === 'both'
                  ? `للمشروع + المجلد (${activeParsedSlides.length})`
                  : `إضافة للقائمة (${activeParsedSlides.length})`}
              </span>
            </button>
            <button
              type="button"
              disabled={activeParsedSlides.length === 0}
              onClick={() => void handleImport('replace')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] disabled:opacity-45 text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
            >
              <span>
                {destination === 'both'
                  ? 'استبدال المشروع + حفظ'
                  : isReminderMode || isStoryMode
                    ? 'استبدال المشاهد'
                    : 'استبدال الأسئلة'}
              </span>
            </button>
          </div>
        )}

        {(isReminderMode || isStoryMode) && (
          <button
            type="button"
            onClick={() => void handleExportSrtSubtitles()}
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] border border-[var(--pline)] text-xs font-bold text-[var(--gold)] transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>تصدير ملف الترجمة والكتابة المتزامنة (.SRT)</span>
          </button>
        )}
      </section>

      {/* 3) Project Backup Section */}
      <section className="flex flex-col gap-3 border-t border-[var(--pline)] pt-5">
        <h2 className="text-sm font-bold text-[var(--ptxt)]">
          حفظ واسترجاع القالب والمشروع كملف
        </h2>
        <p className="text-xs text-[var(--pmuted)] leading-relaxed">
          يحفظ جميع المشاهد مع القالب والأصوات المخصصة في ملف واحد لفتحه من أي جهاز.
        </p>

        <input
          ref={projectFileRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void handleLoadBackup(e)}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[var(--gold)]" />
            <span>حفظ ملف المشروع</span>
          </button>

          <button
            type="button"
            onClick={() => projectFileRef.current?.click()}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
          >
            <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
            <span>استعادة مشروع / نسخة شاملة</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleDownloadFullWorkspaceBackup()}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#00B050]/12 hover:bg-[#00B050]/20 border border-[#00B050]/40 text-[#00B050] dark:text-[#6ee7b7] text-xs font-bold transition-colors cursor-pointer"
        >
          <Archive className="w-3.5 h-3.5" />
          <span>حفظ نسخة شاملة (كل المشاريع والستايلات)</span>
        </button>
      </section>
    </div>
  );
};
