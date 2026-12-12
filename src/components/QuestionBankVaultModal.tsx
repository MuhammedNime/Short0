import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookmarkPlus,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  Cloud,
  Download,
  Edit3,
  ExternalLink,
  Factory,
  FileText,
  FileUp,
  Film,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Loader2,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import {
  AI_VOICE_OPTIONS,
  AiQuizContentType,
  AiVoiceMode,
  AiVoiceName,
  generateAiQuizSlides,
  generateSlideVoiceoverSafe,
} from '../services/aiClient';
import {
  CloudSyncMeta,
  deleteCloudBankFolder,
  deleteCloudBankQuestion,
  getCloudSyncMeta,
  pushBankFoldersToCloud,
  pushBankQuestionsToCloud,
  renameCloudBankFolder,
  signInWithGoogleForSync,
  signOutFirebaseUser,
  subscribeFirebaseUser,
  syncQuestionBankWithCloud,
  updateCloudBankQuestion,
  updateCloudBankQuestionUsed,
  updateCloudBankQuestionsFolder,
  updateCloudBankQuestionsUsedBatch,
} from '../services/firebaseClient';
import { getWebLoginBaseUrl, launchWebLinkLoginForApk } from '../services/youtubeClient';
import {
  BankFolder,
  BankQuestionItem,
  BankStatsSummary,
  addManualQuestionToBank,
  addQuestionsToBank,
  bankItemToQuestionSlide,
  buildFolderBreadcrumb,
  createBankFolder,
  deleteBankFolder,
  deleteBankQuestion,
  getAllBankFolders,
  getAllBankQuestions,
  getBankQuestions,
  getBankStats,
  markBankQuestionsUsed,
  mergeCloudFoldersIntoVault,
  mergeCloudQuestionsIntoBank,
  moveBankQuestionsToFolder,
  parseManualBulkQuestionsText,
  renameBankFolder,
  seedAllStarterBanksIfNeeded,
  updateBankQuestionItem,
} from '../storage/questionBankVault';
import {
  saveProjectsToLibraryBatch,
} from '../storage/projectStore';
import {
  ProjectWorkspaceType,
  QUIZ_CATEGORIES,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  SlideType,
  TemplateSettings,
  WORKSPACE_TYPES,
  applyChannelThemePreset,
  applyStudioThemePreset,
  createDefaultProject,
  createUniqueId,
  isNarrativeSlideType,
} from '../types/quiz';
import { fileToImportText } from '../utils/fileImport';
import { BulkSplitMode, FlexibleImportFormat } from '../utils/flexibleBulkParser';
import { isAndroidNativeApp, saveOrDownloadBlob } from '../utils/nativeDownload';
import { BatchShortsFactoryModal } from './BatchShortsFactoryModal';

interface QuestionBankVaultModalProps {
  isOpen: boolean;
  workspaceType?: ProjectWorkspaceType;
  onClose: () => void;
  voiceName: AiVoiceName;
  onVoiceChange: (voice: AiVoiceName) => void;
  activeTemplate?: TemplateSettings;
  ytConnected?: boolean;
  currentProjectSlides?: QuestionSlide[];
  onInsertSlides: (
    slides: QuestionSlide[],
    mode: 'append' | 'replace',
    enableAutoSync: boolean,
    warningMessage?: string,
    themePreset?: boolean | 'math' | 'islamic',
    aspectRatioOverride?: '9:16' | '16:9'
  ) => void;
}

type ActiveCreatorDrawer = 'none' | 'manual' | 'bulk' | 'ai';

const SLIDE_TYPE_LABELS: Record<SlideType, string> = {
  multiple: '4 خيارات',
  multiple3: '3 خيارات',
  trueFalse: 'صح أم خطأ',
  clues: '3 تلميحات',
  versus: 'مقارنة VS',
  oddOneOut: 'أوجد المختلف 👀',
  emojiPuzzle: 'خمن الإيموجي 🤔',
  elimination: 'الإقصاء التدريجي 🚪',
  higherLower: 'أعلى أم أقل ⬆️⬇️',
  tierList: 'تير ليست S-C 🏆',
  fakeText: 'محادثة شات 💬',
  stroopTest: 'اختبار ستروب 🎨',
  memoryFlash: 'ومضة الذاكرة 🧠',
  wouldYouRather: 'لو خيّروك % ⚖️',
  bracket: 'شجرة التصفيات 🏟️',
  wordCipher: 'شفرة الحروف 🔤',
  opticalIllusion: 'خداع بصري 🌀',
  barRace: 'سباق الأرقام 📊',
  blitzRush: 'السرعة 3ث ⚡',
  silhouetteGuess: 'خمّن من الظل 🕶️',
  connectionLink: 'ما الرابط؟ 🔗',
  teamBattle: 'مواجهة الفريقين ⚔️',
  storyScene: 'مشهد قصة',
  topList: 'توب 5 / قائمة',
  quoteCard: 'بطاقة اقتباس',
  dialogue: 'حوار ثنائي',
  reminderKaraoke: 'تذكير خام',
  stickmanScene: 'ستيكمان / أنيمي',
};

const FOLDER_EMOJIS = ['📁', '🕌', '📖', '🌙', '⭐', '🧮', '📐', '🔬', '🪐', '🌍', '⚽', '🏛️', '💻', '📚', '💬', '💡'];

interface FolderSelectOption {
  id: string;
  label: string;
  depth: number;
  category?: QuizCategory;
}

function buildIndentedFolderOptions(folders: BankFolder[]): FolderSelectOption[] {
  const byParent = new Map<string | null, BankFolder[]>();
  for (const f of folders) {
    const key = f.parentId || null;
    const arr = byParent.get(key) ?? [];
    arr.push(f);
    byParent.set(key, arr);
  }
  const result: FolderSelectOption[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const prefix = depth > 0 ? `${'— '.repeat(depth)}` : '';
      result.push({
        id: child.id,
        label: `${prefix}${child.emoji || '📁'} ${child.name}`,
        depth,
        category: child.category,
      });
      walk(child.id, depth + 1);
    }
  };

  walk(null, 0);
  // Catch any orphaned folders if parent missing
  for (const f of folders) {
    if (!visited.has(f.id)) {
      result.push({
        id: f.id,
        label: `${f.emoji || '📁'} ${f.name}`,
        depth: 0,
        category: f.category,
      });
    }
  }
  return result;
}

export const QuestionBankVaultModal: React.FC<QuestionBankVaultModalProps> = ({
  isOpen,
  workspaceType,
  onClose,
  voiceName,
  onVoiceChange,
  activeTemplate,
  ytConnected,
  currentProjectSlides,
  onInsertSlides,
}) => {
  const [folders, setFolders] = useState<BankFolder[]>([]);
  const [allQuestions, setAllQuestions] = useState<BankQuestionItem[]>([]);
  const [filteredItems, setFilteredItems] = useState<BankQuestionItem[]>([]);
  const [bankStats, setBankStats] = useState<BankStatsSummary | null>(null);

  // Collapsible Folder Sidebar & Drawer State
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set(['folder_islamic', 'folder_math', 'folder_science', 'folder_geography'])
  );
  const [selectedFolderId, setSelectedFolderId] = useState<string | 'all' | 'unfiled'>('all');
  const [includeSubfolders, setIncludeSubfolders] = useState(true);

  // Filters & Pagination
  type VaultWorkspaceFocus = 'all' | 'quiz' | 'spiritual' | 'story';
  const [workspaceFocus, setWorkspaceFocus] = useState<VaultWorkspaceFocus>(() => {
    if (workspaceType === 'reminder') return 'spiritual';
    if (workspaceType === 'stickman' || workspaceType === 'narrative') return 'story';
    if (workspaceType) return 'quiz';
    return 'all';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<QuizCategory | 'all'>('all');
  const [filterSlideType, setFilterSlideType] = useState<SlideType | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'unused' | 'used'>('all');
  const [displayLimit, setDisplayLimit] = useState(40);

  // Folder Create / Rename / Delete inline state
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderEmoji, setNewFolderEmoji] = useState('📁');
  const [newFolderCategory, setNewFolderCategory] = useState<QuizCategory>('general');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');
  const [renameFolderEmoji, setRenameFolderEmoji] = useState('📁');
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<BankFolder | null>(null);

  // Creator Drawers (Manual / Bulk / AI Batch)
  const [creatorDrawer, setCreatorDrawer] = useState<ActiveCreatorDrawer>('none');

  // Manual Question Form State
  const [manualSlideType, setManualSlideType] = useState<SlideType>('multiple');
  const [manualCategory, setManualCategory] = useState<QuizCategory>('islamic');
  const [manualFolderId, setManualFolderId] = useState<string>('');
  const [manualBadge, setManualBadge] = useState('');
  const [manualQuestion, setManualQuestion] = useState('');
  const [manualOpt0, setManualOpt0] = useState('');
  const [manualOpt1, setManualOpt1] = useState('');
  const [manualOpt2, setManualOpt2] = useState('');
  const [manualOpt3, setManualOpt3] = useState('');
  const [manualCorrectIndex, setManualCorrectIndex] = useState<0 | 1 | 2 | 3>(0);
  const [manualExplanation, setManualExplanation] = useState('');
  const [manualDuplicatePending, setManualDuplicatePending] = useState(false);

  // Bulk Paste State
  const [bulkText, setBulkText] = useState('');
  const [bulkCategory, setBulkCategory] = useState<QuizCategory>('general');
  const [bulkSlideType, setBulkSlideType] = useState<FlexibleImportFormat>('auto');
  const [bulkSplitMode, setBulkSplitMode] = useState<BulkSplitMode>('auto');
  const [bulkAllowDuplicates, setBulkAllowDuplicates] = useState(false);
  const [bulkFolderId, setBulkFolderId] = useState<string>('');
  const bulkFileRef = useRef<HTMLInputElement | null>(null);

  // Quick Inline Custom Folder Creator (inside drawers or header save-project popover)
  const [quickFolderDrawer, setQuickFolderDrawer] = useState<'manual' | 'bulk' | 'ai' | 'saveProject' | null>(null);
  const [quickFolderName, setQuickFolderName] = useState('');
  const [quickFolderEmoji, setQuickFolderEmoji] = useState('📁');
  const [saveProjectPopoverOpen, setSaveProjectPopoverOpen] = useState(false);
  const [saveProjectFolderId, setSaveProjectFolderId] = useState('');
  const [saveProjectCategory, setSaveProjectCategory] = useState<QuizCategory>('general');

  // AI Batch Generator State
  const [aiCategory, setAiCategory] = useState<QuizCategory>('general');
  const [aiSlideType, setAiSlideType] = useState<SlideType>('multiple');
  const [aiFolderId, setAiFolderId] = useState<string>('');
  const [aiTopicHint, setAiTopicHint] = useState('');
  const [aiDifficulty, setAiDifficulty] = useState('متوسط');
  const [aiTargetCount, setAiTargetCount] = useState(25);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState<{ saved: number; target: number; label: string } | null>(null);
  const aiAbortRef = useRef(false);

  // Multi-select & Inline Question Editing
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<Set<string>>(() => new Set());
  const [bulkMoveTargetFolderId, setBulkMoveTargetFolderId] = useState<string>('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    question: string;
    options: [string, string, string, string];
    correctIndex: 0 | 1 | 2 | 3;
    category: QuizCategory;
    slideType: SlideType;
    explanationText: string;
    folderId: string;
  } | null>(null);

  // Voiceover & Theme on "تحويل لفيديو"
  const [withVoiceOnInsert, setWithVoiceOnInsert] = useState(true);
  const [voiceModeOnInsert, setVoiceModeOnInsert] = useState<AiVoiceMode>('full');
  const [autoApplyMathTheme, setAutoApplyMathTheme] = useState(true);
  const [autoApplyIslamicTheme, setAutoApplyIslamicTheme] = useState(true);
  const [workingItemId, setWorkingItemId] = useState<string | null>(null);
  const [batchConvertState, setBatchConvertState] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const batchConvertAbortRef = useRef(false);

  // Cloud, Online Status & Notices
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState('');
  const [cloudSyncMeta, setCloudSyncMeta] = useState<CloudSyncMeta | null>(() => getCloudSyncMeta());
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [isSeedingStarter, setIsSeedingStarter] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const loadAllData = useCallback(async () => {
    const [folderRows, allRows, stats, matched] = await Promise.all([
      getAllBankFolders(),
      getAllBankQuestions(),
      getBankStats(),
      getBankQuestions({
        category: filterCategory,
        slideType: filterSlideType,
        status: filterStatus,
        folderId: selectedFolderId,
        includeSubfolders,
        search: searchQuery,
      }),
    ]);
    const STORY_TYPES = new Set<SlideType>([
      'stickmanScene',
      'storyScene',
      'topList',
      'quoteCard',
      'dialogue',
    ]);
    const focusMatched = matched.filter((item) => {
      if (workspaceFocus === 'spiritual') {
        return item.slideType === 'reminderKaraoke' || item.category === 'islamic';
      }
      if (workspaceFocus === 'story') {
        return STORY_TYPES.has(item.slideType);
      }
      if (workspaceFocus === 'quiz') {
        return item.slideType !== 'reminderKaraoke' && !STORY_TYPES.has(item.slideType);
      }
      return true;
    });
    setFolders(folderRows);
    setAllQuestions(allRows);
    setBankStats(stats);
    setFilteredItems(focusMatched);
  }, [
    filterCategory,
    filterSlideType,
    filterStatus,
    selectedFolderId,
    includeSubfolders,
    searchQuery,
    workspaceFocus,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    if (workspaceType === 'reminder') {
      setWorkspaceFocus('spiritual');
    } else if (workspaceType === 'stickman' || workspaceType === 'narrative') {
      setWorkspaceFocus('story');
    } else if (workspaceType) {
      setWorkspaceFocus('quiz');
    } else {
      setWorkspaceFocus('all');
    }
  }, [isOpen, workspaceType]);

  useEffect(() => {
    if (!isOpen) return;
    setCloudSyncMeta(getCloudSyncMeta());
    let cancelled = false;

    const initVault = async () => {
      setIsSeedingStarter(true);
      try {
        const res = await seedAllStarterBanksIfNeeded(false);
        if (!cancelled && res.addedCount > 0) {
          setNotice(
            `تم تحميل +${res.addedCount} سؤالاً في بنوك البداية والمجلدات (الإسلاميات، الرياضيات، العلوم، الجغرافيا، الرياضة، التاريخ، والألغاز)!`
          );
        }
      } catch (err) {
        if (!cancelled) {
          setErrorNotice(
            err instanceof Error ? err.message : 'تعذر تحميل بنوك الأسئلة المدمجة.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsSeedingStarter(false);
          await loadAllData();
        }
      }
    };

    void initVault();
    return () => {
      cancelled = true;
    };
  }, [isOpen, loadAllData]);

  useEffect(() => {
    return subscribeFirebaseUser((user) => {
      setCloudUser(user);
    });
  }, []);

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
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isAiRunning && !batchConvertState) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isAiRunning, batchConvertState, onClose]);

  const folderOptions = useMemo(() => buildIndentedFolderOptions(folders), [folders]);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const folderQuestionCounts = useMemo(() => {
    const directMap = new Map<string, number>();
    let unfiledCount = 0;
    for (const q of allQuestions) {
      if (!q.folderId) {
        unfiledCount += 1;
      } else {
        directMap.set(q.folderId, (directMap.get(q.folderId) ?? 0) + 1);
      }
    }
    const childrenByParent = new Map<string | null, BankFolder[]>();
    for (const f of folders) {
      const p = f.parentId || null;
      const arr = childrenByParent.get(p) ?? [];
      arr.push(f);
      childrenByParent.set(p, arr);
    }
    const recursiveMap = new Map<string, number>();
    const computeRec = (id: string, stack = new Set<string>()): number => {
      if (recursiveMap.has(id)) return recursiveMap.get(id)!;
      if (stack.has(id)) return 0;
      stack.add(id);
      let total = directMap.get(id) ?? 0;
      for (const child of childrenByParent.get(id) ?? []) {
        total += computeRec(child.id, stack);
      }
      recursiveMap.set(id, total);
      return total;
    };
    for (const f of folders) {
      computeRec(f.id);
    }
    return { directMap, recursiveMap, unfiledCount };
  }, [allQuestions, folders]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, BankFolder[]>();
    for (const f of folders) {
      const key = f.parentId || null;
      const list = map.get(key) ?? [];
      list.push(f);
      map.set(key, list);
    }
    return map;
  }, [folders]);

  const activeBreadcrumb = useMemo(() => {
    if (selectedFolderId === 'all') return 'كل الأسئلة في الذاكرة';
    if (selectedFolderId === 'unfiled') return 'أسئلة غير مصنفة بمجلد';
    return buildFolderBreadcrumb(selectedFolderId, folders) || 'مجلد';
  }, [selectedFolderId, folders]);

  // Keep creator target folders synchronized when user picks a folder
  const syncTargetFolderDefaults = (folderId: string | 'all' | 'unfiled') => {
    if (folderId !== 'all' && folderId !== 'unfiled') {
      setManualFolderId(folderId);
      setBulkFolderId(folderId);
      setAiFolderId(folderId);
      const f = folderMap.get(folderId);
      if (f?.category) {
        setManualCategory(f.category);
        setBulkCategory(f.category);
        setAiCategory(f.category);
      }
    }
  };

  const handleSelectFolder = (fid: string | 'all' | 'unfiled') => {
    setSelectedFolderId(fid);
    if (fid !== 'all' && fid !== 'unfiled') {
      setWorkspaceFocus('all');
    }
    setDisplayLimit(40);
    setSelectedQuestionIds(new Set());
    syncTargetFolderDefaults(fid);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
  };

  const toggleExpandFolder = (fid: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    });
  };

  const parentFolderIdsWithChildren = useMemo(
    () => folders.filter((f) => (childrenByParent.get(f.id)?.length ?? 0) > 0).map((f) => f.id),
    [folders, childrenByParent]
  );

  const allParentsExpanded =
    parentFolderIdsWithChildren.length > 0 &&
    parentFolderIdsWithChildren.every((id) => expandedFolderIds.has(id));

  const toggleExpandAllFolders = () => {
    if (allParentsExpanded) {
      setExpandedFolderIds(new Set());
    } else {
      setExpandedFolderIds(new Set(parentFolderIdsWithChildren));
    }
  };

  const handleStartCreateFolder = (parentId: string | null) => {
    setCreatingParentId(parentId);
    setNewFolderName('');
    setNewFolderEmoji('📁');
    const parent = parentId ? folderMap.get(parentId) : undefined;
    setNewFolderCategory(parent?.category ?? 'general');
    if (parentId) {
      setExpandedFolderIds((prev) => new Set([...prev, parentId]));
    }
  };

  const handleConfirmCreateFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newFolderName.trim()) {
      setErrorNotice('يرجى كتابة اسم المجلد الجديد.');
      return;
    }
    setErrorNotice('');
    try {
      const created = await createBankFolder({
        name: newFolderName.trim(),
        parentId: creatingParentId ?? null,
        category: newFolderCategory,
        emoji: newFolderEmoji,
      });
      if (cloudUser) {
        void pushBankFoldersToCloud([created]).catch(() => {});
      }
      setCreatingParentId(undefined);
      setNewFolderName('');
      if (created.parentId) {
        setExpandedFolderIds((prev) => new Set([...prev, created.parentId!]));
      }
      await loadAllData();
      handleSelectFolder(created.id);
      setNotice(`تم إنشاء مجلد «${created.name}» بنجاح.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'تعذر إنشاء المجلد.');
    }
  };

  const handleConfirmRenameFolder = async (folderId: string) => {
    if (!renameFolderText.trim()) return;
    const updated = await renameBankFolder(folderId, renameFolderText.trim(), renameFolderEmoji);
    if (updated && cloudUser) {
      void renameCloudBankFolder(updated).catch(() => {});
    }
    setRenamingFolderId(null);
    await loadAllData();
  };

  const handleDeleteFolderConfirmed = async (mode: 'moveToParent' | 'deleteQuestions') => {
    if (!confirmDeleteFolder) return;
    const target = confirmDeleteFolder;
    setConfirmDeleteFolder(null);
    const res = await deleteBankFolder(target.id, mode);
    if (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' && res.deletedFolderIds.includes(selectedFolderId)) {
      setSelectedFolderId(target.parentId || 'all');
    }
    await loadAllData();
    if (cloudUser) {
      for (const fid of res.deletedFolderIds) {
        void deleteCloudBankFolder(fid).catch(() => {});
      }
      for (const qid of res.deletedQuestionIds) {
        void deleteCloudBankQuestion(qid).catch(() => {});
      }
      if (mode === 'moveToParent') {
        void syncQuestionBankWithCloud({ includeStarterBank: false }).catch(() => {});
      }
    }
    setNotice(
      mode === 'deleteQuestions'
        ? `تم حذف مجلد «${target.name}» ومحتوياته.`
        : `تم حذف مجلد «${target.name}» ونقل أسئلته للأعلى.`
    );
  };

  const handleQuickCreateFolderForDrawer = async (
    target: 'manual' | 'bulk' | 'ai' | 'saveProject'
  ) => {
    const clean = quickFolderName.trim();
    if (!clean) {
      setErrorNotice('يرجى كتابة اسم المجلد الجديد.');
      return;
    }
    setErrorNotice('');
    try {
      const cat =
        target === 'manual'
          ? manualCategory
          : target === 'bulk'
            ? bulkCategory
            : target === 'ai'
              ? aiCategory
              : saveProjectCategory;
      const parent =
        selectedFolderId !== 'all' && selectedFolderId !== 'unfiled'
          ? selectedFolderId
          : null;
      const created = await createBankFolder({
        name: clean,
        parentId: parent,
        category: cat,
        emoji: quickFolderEmoji,
      });
      if (cloudUser) {
        void pushBankFoldersToCloud([created]).catch(() => {});
      }
      setQuickFolderName('');
      setQuickFolderDrawer(null);
      if (target === 'manual') setManualFolderId(created.id);
      else if (target === 'bulk') setBulkFolderId(created.id);
      else if (target === 'ai') setAiFolderId(created.id);
      else setSaveProjectFolderId(created.id);
      await loadAllData();
      setNotice(`تم إنشاء مجلد «${created.emoji || '📁'} ${created.name}» واختياره.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'تعذر إنشاء المجلد.');
    }
  };

  const handleSaveCurrentProjectSlidesToFolder = async (allowDuplicates = false) => {
    if (!currentProjectSlides || currentProjectSlides.length === 0) return;
    setErrorNotice('');
    const fId =
      saveProjectFolderId ||
      (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' ? selectedFolderId : undefined);
    const fPath = fId ? buildFolderBreadcrumb(fId, folders) : '';
    const res = await addQuestionsToBank(
      currentProjectSlides,
      saveProjectCategory,
      fPath || 'من الاستوديو',
      false,
      fId,
      fPath,
      { allowDuplicates }
    );
    if (cloudUser && res.addedItems.length > 0) {
      void pushBankQuestionsToCloud(res.addedItems).catch(() => {});
    }
    setSaveProjectPopoverOpen(false);
    if (fId) handleSelectFolder(fId);
    await loadAllData();
    setNotice(
      `تم حفظ ${res.addedItems.length} شريحة من المشروع الحالي في ${
        fPath ? `مجلد «${fPath}»` : 'الذاكرة'
      }${res.skippedDuplicates > 0 ? ` (تجاوز ${res.skippedDuplicates} مكرر)` : ''}.`
    );
  };

  const handleSaveManualQuestion = async (allowDuplicate = false) => {
    const cleanQ = manualQuestion.trim();
    if (!cleanQ) {
      setErrorNotice('يرجى كتابة النص الرئيسي أو السؤال أولاً.');
      return;
    }

    const isNarrativeManual = isNarrativeSlideType(manualSlideType) || manualSlideType === 'fakeText';
    const opts: [string, string, string, string] =
      manualSlideType === 'trueFalse'
        ? ['صح', 'خطأ', '', '']
        : manualSlideType === 'versus' || manualSlideType === 'wouldYouRather' || manualSlideType === 'teamBattle'
          ? [manualOpt0.trim() || 'الطرف الأول', manualOpt1.trim() || 'الطرف الثاني', manualSlideType === 'teamBattle' ? (manualOpt2.trim() || 'الفريق الأحمر') : '', manualSlideType === 'teamBattle' ? (manualOpt3.trim() || 'الفريق الأزرق') : '']
          : manualSlideType === 'multiple3'
            ? [manualOpt0.trim(), manualOpt1.trim(), manualOpt2.trim(), '']
            : manualSlideType === 'oddOneOut'
              ? [manualOpt0.trim() || '🍎', manualOpt1.trim() || '🍏', manualOpt2.trim(), '']
              : manualSlideType === 'emojiPuzzle'
                ? [manualOpt0.trim() || '👑 🦁', manualOpt1.trim() || 'فيلم شهير', manualOpt2.trim(), '']
                : manualSlideType === 'silhouetteGuess'
                  ? [manualOpt0.trim() || 'برج إيفل', manualOpt1.trim() || 'ركّز في الظل', '', '']
                  : [manualOpt0.trim(), manualOpt1.trim(), manualOpt2.trim(), manualOpt3.trim()];

    if ((manualSlideType === 'multiple' || manualSlideType === 'blitzRush' || manualSlideType === 'connectionLink' || manualSlideType === 'elimination' || manualSlideType === 'tierList' || manualSlideType === 'higherLower') && opts.some((o) => !o)) {
      setErrorNotice('يرجى تعبئة الحقول الأربعة لهذا النوع من الشرائح.');
      return;
    }
    if (manualSlideType === 'oddOneOut' && (!opts[0] || !opts[1])) {
      setErrorNotice('يرجى إدخال الرمز المتكرر والرمز المختلف.');
      return;
    }
    if (manualSlideType === 'emojiPuzzle' && (!opts[0] || !opts[2])) {
      setErrorNotice('يرجى إدخال رموز الإيموجي والإجابة النهائية.');
      return;
    }
    if (manualSlideType === 'multiple3' && (!opts[0] || !opts[1] || !opts[2])) {
      setErrorNotice('يرجى تعبئة الخيارات الثلاثة لهذا النوع من الأسئلة.');
      return;
    }
    if (manualSlideType === 'clues' && (!opts[0] || !opts[1] || !opts[2] || !opts[3])) {
      setErrorNotice('يرجى تعبئة التلميحات الثلاثة مع الجواب النهائي.');
      return;
    }

    setErrorNotice('');
    setNotice('');
    const targetFolder = manualFolderId || (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' ? selectedFolderId : undefined);
    const res = await addManualQuestionToBank({
      question: cleanQ,
      options: opts,
      correctIndex: isNarrativeManual
        ? 0
        : manualSlideType === 'clues'
          ? 3
          : manualSlideType === 'oddOneOut'
            ? 1
            : manualSlideType === 'emojiPuzzle'
              ? 2
              : manualSlideType === 'silhouetteGuess' || manualSlideType === 'connectionLink'
                ? 0
                : manualSlideType === 'higherLower' || manualSlideType === 'wouldYouRather' || manualSlideType === 'teamBattle'
                  ? (manualCorrectIndex > 1 ? 0 : manualCorrectIndex)
                  : manualCorrectIndex,
      slideType: manualSlideType,
      category: manualCategory,
      badgeText: manualBadge.trim() || undefined,
      explanationText: manualExplanation.trim() || undefined,
      folderId: targetFolder,
      allowDuplicate,
      slideSnapshot:
        manualSlideType === 'reminderKaraoke'
          ? { sceneDurationSec: 6.5, reminderMood: 'dawnMist' }
          : isNarrativeManual
            ? { sceneDurationSec: 6 }
            : undefined,
    });

    if (res.duplicate) {
      setManualDuplicatePending(true);
      setErrorNotice('يوجد عنصر مطابق أو قريب جداً منه في الذاكرة. يمكنك تعديله أو الضغط على «حفظ رغم التشابه».');
      return;
    }

    setManualDuplicatePending(false);
    if (res.added) {
      if (cloudUser) {
        void pushBankQuestionsToCloud([res.added]).catch(() => {});
      }
      setManualQuestion('');
      setManualOpt0('');
      setManualOpt1('');
      setManualOpt2('');
      setManualOpt3('');
      setManualExplanation('');
      await loadAllData();
      setNotice('تم الحفظ في المجلد بنجاح ✅');
    }
  };

  const parsedBulkPreview = useMemo(
    () =>
      parseManualBulkQuestionsText(bulkText, bulkCategory, bulkSlideType, bulkSplitMode),
    [bulkText, bulkCategory, bulkSlideType, bulkSplitMode]
  );

  const handleBulkFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorNotice('');
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json') || lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.srt')) {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        setBulkText(text);
        setNotice('تم استيراد محتوى الملف للمعاينة، اضغط «حفظ الكل في الذاكرة» لإضافتها للمجلد.');
      } else {
        const res = await fileToImportText(file);
        if (res.text.trim()) {
          setBulkText(res.text);
          setNotice(`تمت قراءة ${res.count} عنصر من الملف.`);
        } else {
          const fallback = (await file.text()).replace(/^\uFEFF/, '');
          setBulkText(fallback);
        }
      }
    } catch {
      setErrorNotice('تعذرت قراءة الملف.');
    }
    e.target.value = '';
  };

  const handleSaveBulkQuestions = async () => {
    if (parsedBulkPreview.length === 0) {
      setErrorNotice('لم يتم التعرف على عناصر صالحة. جرّب تغيير طريقة التقسيم أو لصق JSON / نص واضح.');
      return;
    }
    setErrorNotice('');
    const targetFolder = bulkFolderId || (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' ? selectedFolderId : undefined);
    const fPath = targetFolder ? buildFolderBreadcrumb(targetFolder, folders) : '';
    const res = await addQuestionsToBank(
      parsedBulkPreview,
      bulkCategory,
      fPath || 'إضافة يدوية مجمّعة',
      false,
      targetFolder,
      fPath,
      { allowDuplicates: bulkAllowDuplicates }
    );
    if (cloudUser && res.addedItems.length > 0) {
      void pushBankQuestionsToCloud(res.addedItems).catch(() => {});
    }
    setBulkText('');
    await loadAllData();
    setNotice(
      `تم حفظ ${res.addedItems.length} عنصر في الذاكرة${
        res.skippedDuplicates > 0 ? ` (تجاوز ${res.skippedDuplicates} مكرراً)` : ''
      }.`
    );
  };

  const handleStartAiBatchForVault = async () => {
    if (isAiRunning) return;
    aiAbortRef.current = false;
    setIsAiRunning(true);
    setErrorNotice('');
    setNotice('');

    const targetFolder = aiFolderId || (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled' ? selectedFolderId : undefined);
    const fPath = targetFolder ? buildFolderBreadcrumb(targetFolder, folders) : '';
    const catMeta = QUIZ_CATEGORIES.find((c) => c.id === aiCategory) ?? QUIZ_CATEGORIES[0];
    const modeMap: Record<SlideType, AiQuizContentType> = {
      multiple: aiCategory === 'math' ? 'math' : 'general',
      multiple3: 'multiple3',
      trueFalse: 'trueFalse',
      clues: 'clues',
      versus: 'versus',
      oddOneOut: 'oddOneOut',
      emojiPuzzle: 'emojiPuzzle',
      elimination: 'elimination',
      higherLower: 'higherLower',
      tierList: 'tierList',
      fakeText: 'fakeText',
      stroopTest: 'stroopTest',
      memoryFlash: 'memoryFlash',
      wouldYouRather: 'wouldYouRather',
      bracket: 'bracket',
      wordCipher: 'wordCipher',
      opticalIllusion: 'opticalIllusion',
      barRace: 'barRace',
      blitzRush: 'blitzRush',
      silhouetteGuess: 'silhouetteGuess',
      connectionLink: 'connectionLink',
      teamBattle: 'teamBattle',
      storyScene: 'storyScene',
      topList: 'general',
      quoteCard: 'general',
      dialogue: 'dialogue',
      reminderKaraoke: 'reminderKaraoke',
      stickmanScene: 'stickmanScene',
    };

    let savedTotal = 0;
    let skippedTotal = 0;
    let round = 0;
    const batchSize = 10;
    const maxRounds = Math.ceil(aiTargetCount / batchSize) + 5;
    let consecutiveFail = 0;

    setAiProgress({
      saved: 0,
      target: aiTargetCount,
      label: `جارٍ التحضير لتوليد أسئلة ${fPath || catMeta.label}...`,
    });

    try {
      const existingQs = allQuestions.slice(0, 80).map((q) => q.question);
      while (!aiAbortRef.current && savedTotal < aiTargetCount && round < maxRounds) {
        const needed = Math.min(batchSize, aiTargetCount - savedTotal);
        const promptTopic = `${aiTopicHint.trim() || fPath || catMeta.promptHint} (دفعة ${round + 1})`;
        setAiProgress({
          saved: savedTotal,
          target: aiTargetCount,
          label: `توليد دفعة ${round + 1} (${savedTotal}/${aiTargetCount})...`,
        });

        try {
          const generated = await generateAiQuizSlides(
            promptTopic,
            needed,
            aiDifficulty,
            modeMap[aiSlideType],
            existingQs,
            aiCategory
          );
          consecutiveFail = 0;
          for (const g of generated) existingQs.unshift(g.question);
          const saveRes = await addQuestionsToBank(
            generated,
            aiCategory,
            aiTopicHint.trim() || fPath || catMeta.label,
            false,
            targetFolder,
            fPath
          );
          if (cloudUser && saveRes.addedItems.length > 0) {
            void pushBankQuestionsToCloud(saveRes.addedItems).catch(() => {});
          }
          savedTotal += saveRes.addedItems.length;
          skippedTotal += saveRes.skippedDuplicates;
          await loadAllData();
        } catch (err) {
          consecutiveFail += 1;
          if (consecutiveFail >= 3) {
            setErrorNotice(
              err instanceof Error
                ? `توقف مؤقت بعد حفظ ${savedTotal} سؤالاً: ${err.message}`
                : `توقف مؤقت بعد حفظ ${savedTotal} سؤالاً`
            );
            break;
          }
          await new Promise((r) => setTimeout(r, 1800));
        }

        round += 1;
        if (!aiAbortRef.current && savedTotal < aiTargetCount) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }

      if (savedTotal > 0) {
        setNotice(
          `تم توليد وحفظ ${savedTotal} سؤالاً جديداً${fPath ? ` داخل «${fPath}»` : ''}${
            skippedTotal > 0 ? ` (تجاوز ${skippedTotal} مكرراً)` : ''
          }.`
        );
      }
    } finally {
      setIsAiRunning(false);
      setAiProgress(null);
      await loadAllData();
    }
  };

  const resolveThemePresetForItems = (
    items: BankQuestionItem[]
  ): boolean | 'math' | 'islamic' => {
    if (items.length === 0) return false;
    let mathCount = 0;
    let islamicCount = 0;
    for (const it of items) {
      if (it.category === 'math') mathCount += 1;
      else if (it.category === 'islamic') islamicCount += 1;
    }
    if (autoApplyMathTheme && mathCount > 0 && mathCount >= islamicCount) {
      return 'math';
    }
    if (autoApplyIslamicTheme && islamicCount > 0 && islamicCount > mathCount) {
      return 'islamic';
    }
    return false;
  };

  const handleUseQuestionInVideo = async (
    item: BankQuestionItem,
    mode: 'append' | 'replace'
  ) => {
    if (workingItemId || batchConvertState) return;
    setWorkingItemId(item.id);
    setErrorNotice('');
    try {
      try {
        soundEngine.getContext();
      } catch {
        // ignore
      }

      let slide = bankItemToQuestionSlide(item);
      let warningMsg: string | undefined;

      if (withVoiceOnInsert) {
        const res = await generateSlideVoiceoverSafe(slide, voiceName, voiceModeOnInsert);
        slide = res.slide;
        warningMsg = res.warning;
      }

      await markBankQuestionsUsed([item.id], true);
      if (cloudUser) {
        void updateCloudBankQuestionUsed(item.id, true, item).catch(() => {});
      }
      await loadAllData();

      const themePreset = resolveThemePresetForItems([item]);
      onInsertSlides([slide], mode, withVoiceOnInsert, warningMsg, themePreset);
      onClose();
    } finally {
      setWorkingItemId(null);
    }
  };

  const handleBatchUseQuestionsInVideo = async (
    itemsToConvert: BankQuestionItem[],
    mode: 'append' | 'replace',
    aspectRatioOverride?: '9:16' | '16:9'
  ) => {
    if (workingItemId || batchConvertState || itemsToConvert.length === 0) return;
    batchConvertAbortRef.current = false;
    setErrorNotice('');

    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }

    const total = itemsToConvert.length;
    setBatchConvertState({
      current: 0,
      total,
      label: `جارٍ تجهيز ${total} شريحة للفيديو...`,
    });

    const convertedSlides: QuestionSlide[] = [];
    const convertedItems: BankQuestionItem[] = [];
    let firstWarning: string | undefined;

    try {
      for (let i = 0; i < itemsToConvert.length; i += 1) {
        if (batchConvertAbortRef.current) break;
        const item = itemsToConvert[i];
        setBatchConvertState({
          current: i + 1,
          total,
          label: withVoiceOnInsert
            ? `توليد الصوت للشريحة ${i + 1} من ${total}...`
            : `تجهيز الشريحة ${i + 1} من ${total}...`,
        });

        let slide = bankItemToQuestionSlide(item);
        if (withVoiceOnInsert) {
          const res = await generateSlideVoiceoverSafe(slide, voiceName, voiceModeOnInsert);
          slide = res.slide;
          if (!firstWarning && res.warning) {
            firstWarning = res.warning;
          }
        }
        convertedSlides.push(slide);
        convertedItems.push(item);
      }

      if (convertedSlides.length > 0) {
        const convertedIds = convertedItems.map((it) => it.id);
        await markBankQuestionsUsed(convertedIds, true);
        if (cloudUser) {
          void updateCloudBankQuestionsUsedBatch(convertedIds, true, convertedItems).catch(
            () => {}
          );
        }
        setSelectedQuestionIds(new Set());
        await loadAllData();

        const themePreset = resolveThemePresetForItems(convertedItems);
        onInsertSlides(
          convertedSlides,
          mode,
          withVoiceOnInsert,
          firstWarning,
          themePreset,
          aspectRatioOverride
        );
        onClose();
      }
    } finally {
      setBatchConvertState(null);
      batchConvertAbortRef.current = false;
    }
  };

  const handleQuickBatchFiveUnused = async (mode: 'append' | 'replace' = 'replace') => {
    const unusedPool = filteredItems.filter((i) => !i.usedInVideo);
    if (unusedPool.length === 0) {
      setErrorNotice('لا توجد أسئلة جديدة (غير منفّذة) ضمن المجلد والفلتر الحالي.');
      return;
    }
    const batch = unusedPool.slice(0, Math.min(5, unusedPool.length));
    await handleBatchUseQuestionsInVideo(batch, mode);
  };

  const handleQuickLongVideo16x9 = async () => {
    const unusedPool = filteredItems.filter((i) => !i.usedInVideo);
    if (unusedPool.length === 0) {
      setErrorNotice('لا توجد أسئلة جديدة (غير منفّذة) ضمن المجلد والفلتر الحالي لإنشاء فيديو طويل.');
      return;
    }
    const batch = unusedPool.slice(0, Math.min(15, unusedPool.length));
    await handleBatchUseQuestionsInVideo(batch, 'replace', '16:9');
  };

  const [seriesPopoverOpen, setSeriesPopoverOpen] = useState(false);
  const [isFactoryOpen, setIsFactoryOpen] = useState(false);

  const handleBuildBatchSeries = async (episodeCount: 3 | 5 | 7, perEpisode = 5) => {
    if (workingItemId || batchConvertState) return;
    const unusedPool = filteredItems.filter((i) => !i.usedInVideo);
    if (unusedPool.length < episodeCount) {
      setErrorNotice(
        `يحتاج إنشاء ${episodeCount} حلقات على الأقل إلى ${episodeCount} سؤالاً غير منفّذ (المتوفر حالياً: ${unusedPool.length}).`
      );
      return;
    }
    setSeriesPopoverOpen(false);
    setErrorNotice('');
    setNotice('');

    const totalPicked = Math.min(unusedPool.length, episodeCount * perEpisode);
    const chunkSize = Math.max(1, Math.min(perEpisode, Math.floor(totalPicked / episodeCount)));
    const episodesToSave: QuizProject[] = [];
    const usedIds: string[] = [];
    const usedItems: BankQuestionItem[] = [];
    const baseTime = Date.now();
    const seriesLabel =
      selectedFolderId !== 'all' && selectedFolderId !== 'unfiled'
        ? buildFolderBreadcrumb(selectedFolderId, folders).split('/').pop()?.trim() || 'سلسلة تحديات'
        : 'سلسلة مسابقات';

    for (let ep = 0; ep < episodeCount; ep++) {
      const start = ep * chunkSize;
      const chunk = unusedPool.slice(start, start + chunkSize);
      if (chunk.length === 0) break;

      const epSlides = chunk.map((it) => bankItemToQuestionSlide(it));
      const themePreset = resolveThemePresetForItems(chunk);
      const baseProj = createDefaultProject();
      const epTemplate =
        themePreset === true || themePreset === 'math'
          ? applyChannelThemePreset(baseProj.template, 'channelMath')
          : themePreset === 'islamic'
            ? applyStudioThemePreset(baseProj.template, 'islamicAndalusian')
            : baseProj.template;

      episodesToSave.push({
        ...baseProj,
        id: createUniqueId('series'),
        name: `${seriesLabel} — حلقة ${ep + 1}`,
        preferredAiVoice: voiceName,
        slides: epSlides,
        template: epTemplate,
        updatedAt: baseTime + ep,
      });

      for (const it of chunk) {
        usedIds.push(it.id);
        usedItems.push(it);
      }
    }

    if (episodesToSave.length > 0) {
      await saveProjectsToLibraryBatch(episodesToSave);
      await markBankQuestionsUsed(usedIds, true);
      if (cloudUser) {
        void updateCloudBankQuestionsUsedBatch(usedIds, true, usedItems).catch(() => {});
      }
      await loadAllData();
      setNotice(
        `تم إنشاء وحفظ ${episodesToSave.length} حلقات جاهزة (${usedIds.length} سؤالاً)! افتح زر «المشاريع» في الأعلى للتنقل بينها وتصديرها.`
      );
    }
  };

  const handlePickRandomUnused = async () => {
    const pool = filteredItems.filter((i) => !i.usedInVideo);
    if (pool.length === 0) {
      setErrorNotice('لا توجد أسئلة جديدة (غير مستخدمة) ضمن المجلد والفلتر الحالي.');
      return;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    await handleUseQuestionInVideo(picked, 'append');
  };

  const handleStartEditItem = (item: BankQuestionItem) => {
    setEditingItemId(item.id);
    setEditDraft({
      question: item.question,
      options: [...item.options] as [string, string, string, string],
      correctIndex: item.correctIndex,
      category: item.category,
      slideType: item.slideType,
      explanationText: item.explanationText || '',
      folderId: item.folderId || '',
    });
  };

  const handleSaveEditItem = async () => {
    if (!editingItemId || !editDraft || !editDraft.question.trim()) return;
    const fId = editDraft.folderId || undefined;
    const fPath = fId ? buildFolderBreadcrumb(fId, folders) : undefined;
    const updated = await updateBankQuestionItem(editingItemId, {
      question: editDraft.question.trim(),
      options: editDraft.options,
      correctIndex: editDraft.correctIndex,
      category: editDraft.category,
      slideType: editDraft.slideType,
      explanationText: editDraft.explanationText.trim(),
      folderId: fId,
      folderPath: fPath,
    });
    if (updated && cloudUser) {
      void updateCloudBankQuestion(updated).catch(() => {});
    }
    setEditingItemId(null);
    setEditDraft(null);
    await loadAllData();
    setNotice('تم تحديث السؤال وحفظه في الذاكرة.');
  };

  const handleBulkMoveSelected = async () => {
    if (selectedQuestionIds.size === 0) return;
    const ids = Array.from(selectedQuestionIds);
    const movedItems = allQuestions.filter((q) => selectedQuestionIds.has(q.id));
    const targetFid = bulkMoveTargetFolderId || undefined;
    const fPath = targetFid ? buildFolderBreadcrumb(targetFid, folders) : undefined;
    await moveBankQuestionsToFolder(ids, targetFid, fPath);
    if (cloudUser) {
      void updateCloudBankQuestionsFolder(ids, targetFid, fPath, movedItems).catch(() => {});
    }
    setSelectedQuestionIds(new Set());
    await loadAllData();
    setNotice(`تم نقل ${ids.length} سؤالاً إلى ${fPath || 'غير مصنف بمجلد'}.`);
  };

  const handleBulkMarkUsedSelected = async (used: boolean) => {
    if (selectedQuestionIds.size === 0) return;
    const ids = Array.from(selectedQuestionIds);
    const selectedItems = allQuestions.filter((q) => selectedQuestionIds.has(q.id));
    await markBankQuestionsUsed(ids, used);
    if (cloudUser) {
      void updateCloudBankQuestionsUsedBatch(ids, used, selectedItems).catch(() => {});
    }
    setSelectedQuestionIds(new Set());
    await loadAllData();
  };

  const handleCloudSync = async (includeStarterBank = false) => {
    if (isCloudSyncing) return;
    if (!isOnline) {
      setErrorNotice('أنت الآن في وضع عدم الاتصال بالإنترنت. ستعمل الذاكرة محلياً وتُزامَن عند عودة الاتصال.');
      return;
    }
    setIsCloudSyncing(true);
    setSyncProgressText('');
    setErrorNotice('');
    setNotice('');
    try {
      const user = cloudUser ?? (await signInWithGoogleForSync());
      if (!user) return;
      const res = await syncQuestionBankWithCloud({
        includeStarterBank,
        onProgress: (txt) => setSyncProgressText(txt),
      });
      setCloudSyncMeta(getCloudSyncMeta());
      await loadAllData();
      const skippedHint =
        res.skippedStarterCount > 0
          ? ` (تم توفير الحصة السحابية بتخطي ${res.skippedStarterCount} سؤال بداية غير معدّل)`
          : '';
      setNotice(
        `تمت مزامنة السحابة (${user.email || 'حسابك'}): استرجاع ${res.pulled} سؤال و${res.foldersPulled} مجلد، ورفع ${res.pushed} سؤال و${res.foldersPushed} مجلد.${skippedHint}`
      );
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'تعذر إتمام المزامنة مع السحابة.');
    } finally {
      setIsCloudSyncing(false);
      setSyncProgressText('');
    }
  };

  const handleLoadAllStarterBanks = async () => {
    if (isSeedingStarter) return;
    setIsSeedingStarter(true);
    setErrorNotice('');
    setNotice('');
    try {
      const res = await seedAllStarterBanksIfNeeded(true);
      await loadAllData();
      if (res.addedCount > 0) {
        setNotice(
          `تم تحميل +${res.addedCount} سؤالاً جديداً وتحديث المجلدات في الذاكرة بنجاح!`
        );
      } else {
        setNotice('جميع بنوك البداية (+1,400 سؤال ومجلداتها الفرعية) محمّلة مسبقاً في ذاكرتك.');
      }
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'تعذر تحميل بنوك الأسئلة المدمجة.'
      );
    } finally {
      setIsSeedingStarter(false);
    }
  };

  const handleExportVaultBackup = async () => {
    const bundle = {
      version: 2,
      exportedAt: new Date().toISOString(),
      folders,
      questions: allQuestions,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    await saveOrDownloadBlob(
      blob,
      `question-vault-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    setNotice(`تم تصدير ${allQuestions.length} سؤالاً و ${folders.length} مجلداً.`);
  };

  const handleImportVaultJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      let importedFolders: BankFolder[] = [];
      let importedQuestions: BankQuestionItem[] = [];
      if (Array.isArray(parsed)) {
        importedQuestions = parsed as BankQuestionItem[];
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as { folders?: BankFolder[]; questions?: BankQuestionItem[] };
        if (Array.isArray(obj.folders)) importedFolders = obj.folders;
        if (Array.isArray(obj.questions)) importedQuestions = obj.questions;
      }

      if (importedFolders.length > 0) {
        await mergeCloudFoldersIntoVault(importedFolders);
      }
      let addedCount = 0;
      if (importedQuestions.length > 0) {
        const res = await mergeCloudQuestionsIntoBank(importedQuestions);
        addedCount = res.insertedFromCloud;
      }
      if (cloudUser && (importedFolders.length > 0 || addedCount > 0)) {
        void syncQuestionBankWithCloud({ includeStarterBank: false }).catch(() => {});
      }
      await loadAllData();
      setNotice(`تم استيراد ${addedCount} سؤالاً جديداً و ${importedFolders.length} مجلداً للذاكرة.`);
    } catch {
      setErrorNotice('تعذر قراءة ملف JSON. تأكد من صلاحية الملف.');
    } finally {
      e.target.value = '';
    }
  };

  const renderFolderTreeNodes = (parentId: string | null, depth = 0): React.ReactNode => {
    const nodes = childrenByParent.get(parentId) ?? [];
    if (nodes.length === 0) return null;

    return nodes.map((folder) => {
      const children = childrenByParent.get(folder.id) ?? [];
      const hasChildren = children.length > 0;
      const isExpanded = expandedFolderIds.has(folder.id);
      const isSelected = selectedFolderId === folder.id;
      const count = folderQuestionCounts.recursiveMap.get(folder.id) ?? 0;
      const isRenaming = renamingFolderId === folder.id;

      return (
        <div key={folder.id} className="flex flex-col">
          <div
            style={{ paddingRight: `${depth * 14 + 6}px` }}
            className={`group flex items-center gap-1 py-1.5 pl-1.5 rounded-lg border transition-colors ${
              isSelected
                ? 'bg-[#00B050]/16 border-[#00B050]/50 text-[#00B050] dark:text-[#6ee7b7]'
                : 'border-transparent hover:bg-[var(--panel)] text-[var(--ptxt)]'
            }`}
          >
            <button
              type="button"
              onClick={() => hasChildren && toggleExpandFolder(folder.id)}
              className={`w-4 h-4 flex items-center justify-center shrink-0 text-[var(--pmuted)] ${
                hasChildren ? 'cursor-pointer hover:text-[var(--ptxt)]' : 'opacity-25 cursor-default'
              }`}
              aria-label={isExpanded ? 'طي المجلد' : 'توسيع المجلد'}
            >
              {hasChildren ? (
                isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
              )}
            </button>

            {isRenaming ? (
              <div className="flex-1 flex items-center gap-1 min-w-0">
                <input
                  type="text"
                  value={renameFolderEmoji}
                  onChange={(e) => setRenameFolderEmoji(e.target.value)}
                  className="w-7 text-center px-1 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] text-xs"
                />
                <input
                  type="text"
                  value={renameFolderText}
                  onChange={(e) => setRenameFolderText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleConfirmRenameFolder(folder.id);
                    if (e.key === 'Escape') setRenamingFolderId(null);
                  }}
                  autoFocus
                  className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[#00B050] text-xs text-[var(--ptxt)]"
                />
                <button
                  type="button"
                  onClick={() => void handleConfirmRenameFolder(folder.id)}
                  className="p-1 text-[#00B050] cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleSelectFolder(folder.id)}
                  className="flex-1 flex items-center gap-1.5 min-w-0 text-right cursor-pointer"
                >
                  <span className="text-sm shrink-0">{folder.emoji || '📁'}</span>
                  <span className="text-xs font-bold truncate">{folder.name}</span>
                </button>

                <span className="text-[10px] font-mono-nums text-[var(--pmuted)] px-1 shrink-0">
                  {count}
                </span>

                <div className="flex items-center gap-0.5 opacity-90 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    title="إضافة مجلد فرعي داخله"
                    onClick={() => handleStartCreateFolder(folder.id)}
                    className="p-1 rounded hover:bg-[#00B050]/20 text-[#00B050] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="تعديل الاسم"
                    onClick={() => {
                      setRenamingFolderId(folder.id);
                      setRenameFolderText(folder.name);
                      setRenameFolderEmoji(folder.emoji || '📁');
                    }}
                    className="p-1 rounded hover:bg-[var(--surface)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="حذف المجلد"
                    onClick={() => setConfirmDeleteFolder(folder)}
                    className="p-1 rounded hover:bg-rose-500/15 text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </>
            )}
          </div>

          {creatingParentId === folder.id && (
            <form
              onSubmit={(e) => void handleConfirmCreateFolder(e)}
              style={{ paddingRight: `${(depth + 1) * 14 + 8}px` }}
              className="my-1 p-2 rounded-lg bg-[var(--panel)] border border-[#00B050]/50 flex flex-col gap-1.5"
            >
              <span className="text-[10px] font-bold text-[#00B050]">
                مجلد فرعي داخل «{folder.name}»
              </span>
              <div className="flex items-center gap-1">
                <select
                  value={newFolderEmoji}
                  onChange={(e) => setNewFolderEmoji(e.target.value)}
                  className="px-1 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                >
                  {FOLDER_EMOJIS.map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="اسم المجلد الفرعي..."
                  autoFocus
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setCreatingParentId(undefined)}
                  className="px-2 py-1 rounded text-[10px] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded bg-[#00B050] text-white text-[10px] font-bold cursor-pointer"
                >
                  إنشاء
                </button>
              </div>
            </form>
          )}

          {hasChildren && isExpanded && (
            <div className="flex flex-col">{renderFolderTreeNodes(folder.id, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  if (!isOpen) return null;

  const visibleItems = filteredItems.slice(0, displayLimit);
  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((it) => selectedQuestionIds.has(it.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-1.5 sm:p-4"
      dir="rtl"
    >
      <div className="w-full max-w-7xl h-[95dvh] sm:h-[92dvh] rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl flex flex-col overflow-hidden text-[var(--ptxt)]">
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 border-b border-[var(--pline)] bg-[var(--surface)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((s) => !s)}
              title={isSidebarOpen ? 'إغلاق شجرة المجلدات' : 'فتح شجرة المجلدات'}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold cursor-pointer shrink-0"
            >
              {isSidebarOpen ? (
                <PanelRightClose className="w-4 h-4 text-[#00B050]" />
              ) : (
                <PanelRightOpen className="w-4 h-4 text-[#00B050]" />
              )}
              <span className="hidden sm:inline">المجلدات</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <Brain className="w-5 h-5 text-[#00B050] shrink-0" />
              <div className="flex flex-col min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold truncate">
                  مكتبة الذاكرة الكبرى للأسئلة والمجلدات
                </h2>
                <span className="text-[11px] text-[var(--pmuted)] truncate">
                  {activeBreadcrumb} · {bankStats?.total ?? allQuestions.length} سؤال إجمالي (
                  <span className="text-[var(--gold)] font-bold">
                    {bankStats?.unused ?? 0} جديد
                  </span>{' '}
                  ·{' '}
                  <span className="text-[#00B050] font-bold">
                    {bankStats?.used ?? 0} منفّذ ✅
                  </span>
                  )
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {!isOnline && (
              <span className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 text-[10px] font-bold">
                <WifiOff className="w-3 h-3" />
                <span>بدون اتصال</span>
              </span>
            )}

            {/* Cloud Sync Status */}
            {cloudUser ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isCloudSyncing || !isOnline}
                  onClick={() => void handleCloudSync(false)}
                  title={
                    cloudSyncMeta
                      ? `آخر مزامنة: ${new Date(cloudSyncMeta.lastSyncedAt).toLocaleTimeString('ar-EG', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'مزامنة سريعة مع السحابة'
                  }
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050]/15 border border-[#00B050]/45 text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden md:inline">
                    {isCloudSyncing && syncProgressText ? syncProgressText : 'مزامنة سريعة'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isCloudSyncing || !isOnline}
                  onClick={() => void handleCloudSync(true)}
                  title="نسخ كل أسئلة الذاكرة (+1400 سؤال) للسحابة بالكامل"
                  className="hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--pmuted)] hover:text-[#00B050] text-[10px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <Cloud className="w-3 h-3" />
                  <span>رفع الكل</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOutFirebaseUser()}
                  title="فصل المزامنة السحابية"
                  className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : isAndroidNativeApp() ? (
              <button
                type="button"
                onClick={() => launchWebLinkLoginForApk(getWebLoginBaseUrl())}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 text-[#00B050] text-[11px] font-bold cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>دخول سحابي</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isCloudSyncing || !isOnline}
                onClick={() => void handleCloudSync(false)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 text-[#00B050] text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">مزامنة Firebase</span>
              </button>
            )}

            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportVaultJson(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importFileRef.current?.click()}
              title="استيراد ملف JSON للذاكرة"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
              <span className="hidden md:inline">استيراد</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportVaultBackup()}
              title="نسخة احتياطية JSON لكل المجلدات والأسئلة"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span className="hidden md:inline">نسخة احتياطية</span>
            </button>

            <button
              type="button"
              onClick={() => void handleQuickBatchFiveUnused('replace')}
              disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
              title="إنشاء فيديو قصير 9:16 من أول 5 أسئلة غير مستخدمة"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--gold)] hover:brightness-105 disabled:opacity-50 text-black text-[11px] font-extrabold cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span>شورتس (5)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleQuickLongVideo16x9()}
              disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
              title="تجميع حتى 15 سؤالاً غير مستخدم في فيديو يوتيوب أفقي طويل 16:9"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--gold)]/60 hover:border-[var(--gold)] disabled:opacity-50 text-[var(--gold)] text-[11px] font-extrabold cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">فيديو طويل 16:9</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setSeriesPopoverOpen((o) => !o)}
                disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
                title="تقسيم الأسئلة الجديدة تلقائياً إلى عدة حلقات محفوظة بالمشاريع"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[#00B050]/50 hover:border-[#00B050] disabled:opacity-50 text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">سلسلة حلقات</span>
              </button>
              {seriesPopoverOpen && (
                <div className="absolute left-0 top-9 z-40 w-52 p-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl flex flex-col gap-1">
                  <span className="text-[10px] font-bold text-[var(--pmuted)] px-1 pb-1 border-b border-[var(--pline)]">
                    تجهيز مشاريع سلسلة للأسبوع (5 أسئلة/حلقة):
                  </span>
                  {([3, 5, 7] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => void handleBuildBatchSeries(cnt, 5)}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--surface)] text-xs font-bold text-[var(--ptxt)] cursor-pointer"
                    >
                      <span>إنشاء {cnt} حلقات متتالية</span>
                      <span className="text-[10px] font-mono-nums text-[#00B050]">
                        ≤{cnt * 5} سؤال
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsFactoryOpen(true)}
              disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
              title="مصنع الشورتس التلقائي: إنتاج وتصدير عدة حلقات بضغطة واحدة"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050]/15 border border-[#00B050]/60 hover:border-[#00B050] disabled:opacity-50 text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-extrabold cursor-pointer"
            >
              <Factory className="w-3.5 h-3.5" />
              <span className="hidden md:inline">مصنع الشورتس</span>
            </button>

            {currentProjectSlides && currentProjectSlides.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setSaveProjectPopoverOpen((v) => !v);
                    if (selectedFolderId !== 'all' && selectedFolderId !== 'unfiled') {
                      setSaveProjectFolderId(selectedFolderId);
                    }
                  }}
                  title="حفظ شرائح المشروع الحالي داخل مجلد بالذاكرة"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050]/15 border border-[#00B050]/55 hover:border-[#00B050] text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">حفظ المشروع بمجلد ({currentProjectSlides.length})</span>
                </button>
                {saveProjectPopoverOpen && (
                  <div className="absolute left-0 top-9 z-40 w-72 p-3 rounded-xl bg-[var(--panel)] border border-[#00B050]/60 shadow-2xl flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                        حفظ شرائح المشروع الحالي ({currentProjectSlides.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSaveProjectPopoverOpen(false)}
                        className="text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <select
                        value={saveProjectFolderId}
                        onChange={(e) => setSaveProjectFolderId(e.target.value)}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                      >
                        <option value="">بدون مجلد محدد</option>
                        {folderOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setQuickFolderDrawer((d) => (d === 'saveProject' ? null : 'saveProject'))
                        }
                        title="إنشاء مجلد جديد"
                        className="p-1.5 rounded-lg bg-[var(--surface)] border border-[#00B050]/50 text-[#00B050] cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {quickFolderDrawer === 'saveProject' && (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={quickFolderName}
                          onChange={(e) => setQuickFolderName(e.target.value)}
                          placeholder="اسم المجلد الجديد..."
                          className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--surface)] border border-[#00B050] text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleQuickCreateFolderForDrawer('saveProject')}
                          className="px-2 py-1 rounded bg-[#00B050] text-white text-[10px] font-bold cursor-pointer"
                        >
                          إنشاء
                        </button>
                      </div>
                    )}
                    <select
                      value={saveProjectCategory}
                      onChange={(e) => setSaveProjectCategory(e.target.value as QuizCategory)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          التصنيف: {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSaveCurrentProjectSlidesToFolder(false)}
                        className="flex-1 py-1.5 px-2 rounded-lg bg-[#00B050] text-white text-[11px] font-bold cursor-pointer"
                      >
                        حفظ بالمجلد
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveCurrentProjectSlidesToFolder(true)}
                        className="py-1.5 px-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[10px] font-bold cursor-pointer"
                      >
                        حفظ الكل (مع المكرر)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handlePickRandomUnused()}
              disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">عشوائي</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق مكتبة الذاكرة"
              className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Collapsible Nested Folder Tree Sidebar */}
          {isSidebarOpen && (
            <aside className="w-full lg:w-72 xl:w-80 max-h-[34dvh] lg:max-h-none border-b lg:border-b-0 lg:border-l border-[var(--pline)] bg-[var(--surface)] flex flex-col min-h-0 shrink-0">
              <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 border-b border-[var(--pline)] shrink-0">
                <div className="flex items-center gap-1.5 text-xs font-extrabold min-w-0">
                  <FolderTree className="w-4 h-4 text-[#00B050] shrink-0" />
                  <span className="truncate">أقسام الذاكرة</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {parentFolderIdsWithChildren.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleExpandAllFolders}
                      title={allParentsExpanded ? 'طي كل المجلدات' : 'توسيع كل المجلدات'}
                      className="p-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      {allParentsExpanded ? (
                        <ChevronsDownUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronsUpDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStartCreateFolder(null)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold cursor-pointer"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>مجلد رئيسي</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
                {/* Root Create Folder Inline Box */}
                {creatingParentId === null && (
                  <form
                    onSubmit={(e) => void handleConfirmCreateFolder(e)}
                    className="mb-1.5 p-2 rounded-xl bg-[var(--panel)] border border-[#00B050] flex flex-col gap-1.5"
                  >
                    <span className="text-[10px] font-bold text-[#00B050]">إنشاء مجلد رئيسي جديد</span>
                    <div className="flex items-center gap-1">
                      <select
                        value={newFolderEmoji}
                        onChange={(e) => setNewFolderEmoji(e.target.value)}
                        className="px-1 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                      >
                        {FOLDER_EMOJIS.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="مثلاً: ديني، فيزياء..."
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                      />
                    </div>
                    <select
                      value={newFolderCategory}
                      onChange={(e) => setNewFolderCategory(e.target.value as QuizCategory)}
                      className="px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          التصنيف الافتراضي: {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setCreatingParentId(undefined)}
                        className="px-2 py-1 text-[10px] text-[var(--pmuted)] cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded bg-[#00B050] text-white text-[10px] font-bold cursor-pointer"
                      >
                        حفظ المجلد
                      </button>
                    </div>
                  </form>
                )}

                {/* Confirm Delete Folder Inline Prompt */}
                {confirmDeleteFolder && (
                  <div className="mb-1.5 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 flex flex-col gap-2">
                    <span className="text-[11px] font-bold text-rose-300 leading-relaxed">
                      حذف مجلد «{confirmDeleteFolder.name}» والمجلدات الفرعية داخله؟
                    </span>
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteFolderConfirmed('moveToParent')}
                        className="w-full py-1.5 px-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[10px] font-bold text-[var(--ptxt)] cursor-pointer"
                      >
                        حذف المجلد مع بقاء الأسئلة (نقل للأعلى)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFolderConfirmed('deleteQuestions')}
                        className="w-full py-1.5 px-2 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        حذف المجلد والأسئلة التي بداخله
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteFolder(null)}
                        className="w-full py-1 text-[10px] text-[var(--pmuted)] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {/* Built-in Root Views */}
                <button
                  type="button"
                  onClick={() => handleSelectFolder('all')}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                    selectedFolderId === 'all'
                      ? 'bg-[#00B050]/16 border-[#00B050]/50 text-[#00B050] dark:text-[#6ee7b7]'
                      : 'border-transparent hover:bg-[var(--panel)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-[#00B050]" />
                    <span>كل الذاكرة</span>
                  </span>
                  <span className="text-[10px] font-mono-nums text-[var(--pmuted)]">
                    {allQuestions.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectFolder('unfiled')}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    selectedFolderId === 'unfiled'
                      ? 'bg-[#00B050]/16 border-[#00B050]/50 text-[#00B050] dark:text-[#6ee7b7]'
                      : 'border-transparent hover:bg-[var(--panel)] text-[var(--pmuted)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Folder className="w-3.5 h-3.5" />
                    <span>أسئلة بدون مجلد</span>
                  </span>
                  <span className="text-[10px] font-mono-nums">{folderQuestionCounts.unfiledCount}</span>
                </button>

                <div className="my-1 border-t border-[var(--pline)]" />

                {/* Nested User Folders */}
                <div className="flex flex-col gap-0.5">{renderFolderTreeNodes(null, 0)}</div>
              </div>

              <div className="px-3 py-2 border-t border-[var(--pline)] flex flex-col gap-2 shrink-0">
                <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSubfolders}
                    onChange={(e) => setIncludeSubfolders(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#00B050] rounded"
                  />
                  <span>عرض أسئلة المجلدات الفرعية أيضاً</span>
                </label>
                <button
                  type="button"
                  disabled={isSeedingStarter}
                  onClick={() => void handleLoadAllStarterBanks()}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050]/12 hover:bg-[#00B050]/20 border border-[#00B050]/40 text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {isSeedingStarter ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>📚</span>
                  )}
                  <span>تعبئة كل بنوك البداية (+1400 سؤال)</span>
                </button>
              </div>
            </aside>
          )}

          {/* Main Questions & Creators Column */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            {/* Compact Active Folder Strip when Sidebar is Collapsed */}
            {!isSidebarOpen && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--pline)] bg-[var(--surface)] shrink-0">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  className="flex items-center gap-1.5 min-w-0 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 shrink-0" />
                  <span className="truncate">{activeBreadcrumb}</span>
                  <span className="text-[10px] font-mono-nums text-[var(--pmuted)] shrink-0">
                    ({filteredItems.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[#00B050]/40 text-[11px] font-bold text-[#00B050] shrink-0 cursor-pointer"
                >
                  تغيير المجلد
                </button>
              </div>
            )}

            {/* Toolbar: Search + Filters + Creator Toggle Buttons */}
            <div className="p-3 sm:p-4 border-b border-[var(--pline)] bg-[var(--panel)] flex flex-col gap-2.5 shrink-0">
              {/* Row 1: Creator Mode Toggles + Voiceover option */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCreatorDrawer((d) => (d === 'manual' ? 'none' : 'manual'))
                    }
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      creatorDrawer === 'manual'
                        ? 'bg-[#00B050] border-[#00B050] text-white'
                        : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة سؤال يدوياً</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreatorDrawer((d) => (d === 'bulk' ? 'none' : 'bulk'))}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      creatorDrawer === 'bulk'
                        ? 'bg-[#00B050] border-[#00B050] text-white'
                        : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)]'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>لصق دفعة أسئلة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreatorDrawer((d) => (d === 'ai' ? 'none' : 'ai'))}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      creatorDrawer === 'ai'
                        ? 'bg-[#00B050] border-[#00B050] text-white'
                        : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
                    <span>توليد دفعة ذكاء للمجلد</span>
                  </button>
                </div>

                {/* Voiceover on video convert setting */}
                <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={withVoiceOnInsert}
                      onChange={(e) => setWithVoiceOnInsert(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#00B050]"
                    />
                    <Volume2 className="w-3.5 h-3.5 text-[#00B050]" />
                    <span>صوت تلقائي عند التحويل</span>
                  </label>
                  {withVoiceOnInsert && (
                    <>
                      <select
                        value={voiceName}
                        onChange={(e) => onVoiceChange(e.target.value as AiVoiceName)}
                        className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] text-[10px]"
                      >
                        {AI_VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={voiceModeOnInsert}
                        onChange={(e) => setVoiceModeOnInsert(e.target.value as AiVoiceMode)}
                        className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] text-[10px]"
                      >
                        <option value="questionOnly">السؤال فقط</option>
                        <option value="questionAndAnswer">السؤال والحل</option>
                        <option value="full">كامل</option>
                      </select>
                    </>
                  )}
                </div>
              </div>

              {/* Workspace Focus Segmented Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                  {(
                    [
                      { id: 'all', label: 'كل الذاكرة' },
                      { id: 'quiz', label: 'مسابقات وأسئلة' },
                      { id: 'spiritual', label: 'ديني وأدعية 🌙' },
                      { id: 'story', label: 'قصص وستيكمان 🕺' },
                    ] as const
                  ).map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => {
                        setWorkspaceFocus(wf.id);
                        setDisplayLimit(40);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        workspaceFocus === wf.id
                          ? 'bg-[#00B050] text-white'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {wf.label}
                    </button>
                  ))}
                </div>
                {workspaceType && (
                  <span className="text-[10px] font-semibold text-[var(--pmuted)]">
                    القسم النشط الآن:{' '}
                    <strong className="text-[#00B050] dark:text-[#6ee7b7]">
                      {WORKSPACE_TYPES.find((w) => w.id === workspaceType)?.shortLabel || 'مسابقة'}
                    </strong>
                  </span>
                )}
              </div>

              {/* Row 2: Instant Search & Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="relative sm:col-span-2 lg:col-span-1">
                  <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setDisplayLimit(40);
                    }}
                    placeholder="ابحث بالسؤال أو الجواب أو المجلد..."
                    className="w-full pr-8 pl-7 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={filterCategory}
                  onChange={(e) => {
                    setFilterCategory(e.target.value as QuizCategory | 'all');
                    setDisplayLimit(40);
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                >
                  <option value="all">كل المجالات</option>
                  {QUIZ_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.label}
                    </option>
                  ))}
                </select>

                <select
                  value={filterSlideType}
                  onChange={(e) => {
                    setFilterSlideType(e.target.value as SlideType | 'all');
                    setDisplayLimit(40);
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                >
                  <option value="all">كل أنواع المحتوى والأسئلة</option>
                  <optgroup label="أسئلة ومسابقات">
                    <option value="multiple">4 خيارات</option>
                    <option value="multiple3">3 خيارات</option>
                    <option value="trueFalse">صح أم خطأ</option>
                    <option value="clues">3 تلميحات</option>
                    <option value="versus">مقارنة VS</option>
                  </optgroup>
                  <optgroup label="أدعية، قصص ومحتوى حر">
                    <option value="reminderKaraoke">تذكير ودعاء خام 🌙</option>
                    <option value="stickmanScene">ستيكمان / أنيمي 🕺</option>
                    <option value="storyScene">مشهد قصة 🎬</option>
                    <option value="quoteCard">بطاقة اقتباس / فكرة 💡</option>
                    <option value="topList">توب 5 / قائمة 🏆</option>
                    <option value="dialogue">حوار ثنائي 🎙️</option>
                  </optgroup>
                  <optgroup label="تحديات وألعاب فايرال">
                    <option value="blitzRush">السرعة 3ث ⚡</option>
                    <option value="silhouetteGuess">خمّن من الظل 🕶️</option>
                    <option value="connectionLink">ما الرابط؟ 🔗</option>
                    <option value="teamBattle">مواجهة الفريقين ⚔️</option>
                    <option value="oddOneOut">أوجد المختلف 👀</option>
                    <option value="emojiPuzzle">خمّن من الإيموجي 🧩</option>
                    <option value="elimination">الإقصاء التدريجي 🚪</option>
                    <option value="higherLower">أعلى أم أقل ⚖️</option>
                    <option value="tierList">تير ليست S-A-B-C 🏆</option>
                    <option value="fakeText">محادثة شات 💬</option>
                    <option value="wouldYouRather">لو خيّروك %</option>
                  </optgroup>
                </select>

                <select
                  value={filterStatus}
                  onChange={(e) => {
                    setFilterStatus(e.target.value as 'all' | 'unused' | 'used');
                    setDisplayLimit(40);
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                >
                  <option value="all">كل الحالات ({filteredItems.length})</option>
                  <option value="unused">جديد (غير منفّذ)</option>
                  <option value="used">تم تنفيذه ✅</option>
                </select>
              </div>
            </div>

            {/* Scrollable Workspace Content */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 flex flex-col gap-3">
              {/* Live Batch Video Conversion Banner */}
              {batchConvertState && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--gold)]/15 border border-[var(--gold)]/55 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[var(--gold)]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{batchConvertState.label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-nums font-extrabold">
                      {batchConvertState.current} / {batchConvertState.total}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        batchConvertAbortRef.current = true;
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      إيقاف وإدراج الجاهز
                    </button>
                  </div>
                </div>
              )}

              {/* Notices */}
              {notice && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40 text-xs text-[#00B050] dark:text-[#6ee7b7]">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice('')} className="font-bold cursor-pointer">
                    ×
                  </button>
                </div>
              )}
              {errorNotice && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-400">
                  <span>{errorNotice}</span>
                  <button type="button" onClick={() => setErrorNotice('')} className="font-bold cursor-pointer">
                    ×
                  </button>
                </div>
              )}

              {/* Collapsible Drawer 1: Manual Add Question */}
              {creatorDrawer === 'manual' && (
                <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[#00B050]/45 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                      إضافة سؤال وإجابة يدوياً للذاكرة (بدون انتظار الذكاء)
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreatorDrawer('none')}
                      className="text-xs text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      إغلاق
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="flex items-center gap-1">
                      <select
                        value={manualFolderId}
                        onChange={(e) => setManualFolderId(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                      >
                        <option value="">بدون مجلد محدد</option>
                        {folderOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setQuickFolderDrawer((d) => (d === 'manual' ? null : 'manual'))
                        }
                        title="إنشاء مجلد جديد هنا"
                        className="p-2 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 text-[#00B050] cursor-pointer shrink-0"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <select
                      value={manualCategory}
                      onChange={(e) => setManualCategory(e.target.value as QuizCategory)}
                      className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>

                    <select
                      value={manualSlideType}
                      onChange={(e) => {
                        const st = e.target.value as SlideType;
                        setManualSlideType(st);
                        setManualCorrectIndex(st === 'clues' ? 3 : 0);
                      }}
                      className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                    >
                      <optgroup label="أسئلة ومسابقات">
                        <option value="multiple">4 خيارات</option>
                        <option value="multiple3">3 خيارات</option>
                        <option value="trueFalse">صح أم خطأ</option>
                        <option value="clues">3 تلميحات + الحل</option>
                        <option value="versus">مقارنة VS</option>
                      </optgroup>
                      <optgroup label="أدعية، قصص ومحتوى حر">
                        <option value="reminderKaraoke">تذكير ودعاء خام 🌙</option>
                        <option value="stickmanScene">ستيكمان / مشهد أنيمي 🕺</option>
                        <option value="storyScene">مشهد قصة 🎬</option>
                        <option value="quoteCard">بطاقة اقتباس / فكرة 💡</option>
                        <option value="topList">توب 5 / قائمة نقاط 🏆</option>
                        <option value="dialogue">حوار ثنائي 🎙️</option>
                      </optgroup>
                      <optgroup label="ألعاب وتحديات فايرال">
                        <option value="blitzRush">السرعة 3ث ⚡</option>
                        <option value="silhouetteGuess">خمّن من الظل 🕶️</option>
                        <option value="connectionLink">ما الرابط؟ 🔗</option>
                        <option value="teamBattle">مواجهة الفريقين ⚔️</option>
                        <option value="oddOneOut">أوجد المختلف 👀</option>
                        <option value="emojiPuzzle">خمّن من الإيموجي 🧩</option>
                        <option value="elimination">الإقصاء التدريجي 🚪</option>
                        <option value="higherLower">أعلى أم أقل ⚖️</option>
                        <option value="tierList">تير ليست S-A-B-C 🏆</option>
                        <option value="fakeText">محادثة شات 💬</option>
                        <option value="wouldYouRather">لو خيّروك %</option>
                      </optgroup>
                    </select>
                  </div>

                  {quickFolderDrawer === 'manual' && (
                    <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-[var(--panel)] border border-[#00B050]/60">
                      <select
                        value={quickFolderEmoji}
                        onChange={(e) => setQuickFolderEmoji(e.target.value)}
                        className="px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                      >
                        {FOLDER_EMOJIS.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={quickFolderName}
                        onChange={(e) => setQuickFolderName(e.target.value)}
                        placeholder="اسم المجلد الجديد..."
                        className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleQuickCreateFolderForDrawer('manual')}
                        className="px-3 py-1 rounded bg-[#00B050] text-white text-xs font-bold cursor-pointer"
                      >
                        إنشاء واختيار
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickFolderDrawer(null)}
                        className="px-2 py-1 text-xs text-[var(--pmuted)] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-2">
                    <input
                      type="text"
                      value={manualQuestion}
                      onChange={(e) => {
                        setManualQuestion(e.target.value);
                        setManualDuplicatePending(false);
                      }}
                      placeholder={
                        manualSlideType === 'reminderKaraoke'
                          ? 'اكتب نص الدعاء أو الآية أو الذكر هنا...'
                          : manualSlideType === 'quoteCard'
                            ? 'اكتب نص الاقتباس أو الفكرة...'
                            : manualSlideType === 'stickmanScene' || manualSlideType === 'storyScene'
                              ? 'اكتب جملة المشهد الأساسية...'
                              : 'اكتب نص السؤال أو العنوان هنا...'
                      }
                      className="px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={manualBadge}
                      onChange={(e) => setManualBadge(e.target.value)}
                      placeholder="الشارة أعلى الشريحة (اختياري)"
                      className="px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
                    />
                  </div>

                  {manualSlideType === 'reminderKaraoke' || manualSlideType === 'quoteCard' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={manualOpt0}
                        onChange={(e) => setManualOpt0(e.target.value)}
                        placeholder={
                          manualSlideType === 'reminderKaraoke'
                            ? 'المصدر (مثال: سورة البقرة / حديث شريف — اختياري)...'
                            : 'القائل أو المصدر (اختياري)...'
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt1}
                        onChange={(e) => setManualOpt1(e.target.value)}
                        placeholder="سطر إضافي اختياري..."
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                    </div>
                  ) : isNarrativeSlideType(manualSlideType) || manualSlideType === 'fakeText' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          [manualOpt0, setManualOpt0],
                          [manualOpt1, setManualOpt1],
                          [manualOpt2, setManualOpt2],
                          [manualOpt3, setManualOpt3],
                        ] as const
                      ).map(([val, setter], idx) => (
                        <input
                          key={idx}
                          type="text"
                          value={val}
                          onChange={(e) => setter(e.target.value)}
                          placeholder={
                            manualSlideType === 'topList'
                              ? `النقطة ${idx + 1} (اختياري)...`
                              : manualSlideType === 'dialogue' || manualSlideType === 'fakeText'
                                ? `الرسالة / السطر ${idx + 1} (اختياري)...`
                                : `نقطة أو تفاصيل ${idx + 1} (اختياري)...`
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                        />
                      ))}
                    </div>
                  ) : manualSlideType === 'trueFalse' ? (
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-bold text-[var(--pmuted)]">الإجابة الصحيحة:</span>
                      <button
                        type="button"
                        onClick={() => setManualCorrectIndex(0)}
                        className={`px-4 py-1.5 rounded-lg border font-bold cursor-pointer ${
                          manualCorrectIndex === 0
                            ? 'bg-[#00B050] border-[#00B050] text-white'
                            : 'bg-[var(--panel)] border-[var(--pline)]'
                        }`}
                      >
                        ✓ صح
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualCorrectIndex(1)}
                        className={`px-4 py-1.5 rounded-lg border font-bold cursor-pointer ${
                          manualCorrectIndex === 1
                            ? 'bg-[#00B050] border-[#00B050] text-white'
                            : 'bg-[var(--panel)] border-[var(--pline)]'
                        }`}
                      >
                        ✗ خطأ
                      </button>
                    </div>
                  ) : manualSlideType === 'versus' || manualSlideType === 'wouldYouRather' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[0, 1].map((idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name="manual-vs-correct"
                            checked={manualCorrectIndex === idx}
                            onChange={() => setManualCorrectIndex(idx as 0 | 1)}
                            className="accent-[#00B050]"
                          />
                          <input
                            type="text"
                            value={idx === 0 ? manualOpt0 : manualOpt1}
                            onChange={(e) =>
                              idx === 0 ? setManualOpt0(e.target.value) : setManualOpt1(e.target.value)
                            }
                            placeholder={idx === 0 ? 'الطرف الأول' : 'الطرف الثاني'}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  ) : manualSlideType === 'oddOneOut' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={manualOpt0}
                        onChange={(e) => setManualOpt0(e.target.value)}
                        placeholder="الرمز المتكرر (مثال: 🍎)"
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt1}
                        onChange={(e) => setManualOpt1(e.target.value)}
                        placeholder="الرمز المختلف (مثال: 🍏)"
                        className="px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/45 text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={manualOpt2}
                        onChange={(e) => setManualOpt2(e.target.value)}
                        placeholder="عدد العناصر 9 أو 12 (اختياري)..."
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                    </div>
                  ) : manualSlideType === 'emojiPuzzle' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={manualOpt0}
                        onChange={(e) => setManualOpt0(e.target.value)}
                        placeholder="الإيموجيات (مثال: 👑 🦁)"
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt1}
                        onChange={(e) => setManualOpt1(e.target.value)}
                        placeholder="فئة اللغز (مثال: فيلم شهير)"
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt2}
                        onChange={(e) => setManualOpt2(e.target.value)}
                        placeholder="الإجابة النهائية (مثال: الأسد الملك)"
                        className="px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/45 text-xs font-bold"
                      />
                    </div>
                  ) : manualSlideType === 'higherLower' ? (
                    <div className="flex flex-col gap-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={manualOpt0}
                          onChange={(e) => setManualOpt0(e.target.value)}
                          placeholder="اسم العنصر الأول..."
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                        />
                        <input
                          type="text"
                          value={manualOpt1}
                          onChange={(e) => setManualOpt1(e.target.value)}
                          placeholder="قيمة الأول (مثال: 828 متر)..."
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                        />
                        <input
                          type="text"
                          value={manualOpt2}
                          onChange={(e) => setManualOpt2(e.target.value)}
                          placeholder="اسم العنصر الثاني..."
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                        />
                        <input
                          type="text"
                          value={manualOpt3}
                          onChange={(e) => setManualOpt3(e.target.value)}
                          placeholder="قيمة الثاني الحقيقية..."
                          className="px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/45 text-xs font-bold"
                        />
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-[var(--pmuted)]">الثاني مقارنة بالأول:</span>
                        <button
                          type="button"
                          onClick={() => setManualCorrectIndex(0)}
                          className={`px-3 py-1 rounded-lg border font-bold cursor-pointer ${
                            manualCorrectIndex !== 1
                              ? 'bg-[#00B050] border-[#00B050] text-white'
                              : 'bg-[var(--panel)] border-[var(--pline)]'
                          }`}
                        >
                          ⬆️ أعلى
                        </button>
                        <button
                          type="button"
                          onClick={() => setManualCorrectIndex(1)}
                          className={`px-3 py-1 rounded-lg border font-bold cursor-pointer ${
                            manualCorrectIndex === 1
                              ? 'bg-[#00B050] border-[#00B050] text-white'
                              : 'bg-[var(--panel)] border-[var(--pline)]'
                          }`}
                        >
                          ⬇️ أقل
                        </button>
                      </div>
                    </div>
                  ) : manualSlideType === 'clues' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={manualOpt0}
                        onChange={(e) => setManualOpt0(e.target.value)}
                        placeholder="التلميح الأول..."
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt1}
                        onChange={(e) => setManualOpt1(e.target.value)}
                        placeholder="التلميح الثاني..."
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt2}
                        onChange={(e) => setManualOpt2(e.target.value)}
                        placeholder="التلميح الثالث..."
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      />
                      <input
                        type="text"
                        value={manualOpt3}
                        onChange={(e) => setManualOpt3(e.target.value)}
                        placeholder="الجواب النهائي الصحيح..."
                        className="px-2.5 py-1.5 rounded-lg bg-[#00B050]/10 border border-[#00B050]/45 text-xs font-bold"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(manualSlideType === 'multiple3'
                        ? ([
                            [manualOpt0, setManualOpt0],
                            [manualOpt1, setManualOpt1],
                            [manualOpt2, setManualOpt2],
                          ] as const)
                        : ([
                            [manualOpt0, setManualOpt0],
                            [manualOpt1, setManualOpt1],
                            [manualOpt2, setManualOpt2],
                            [manualOpt3, setManualOpt3],
                          ] as const)
                      ).map(([val, setter], idx) => (
                        <div
                          key={idx}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${
                            manualCorrectIndex === idx
                              ? 'bg-[#00B050]/12 border-[#00B050]/55'
                              : 'bg-[var(--panel)] border-[var(--pline)]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="manual-correct"
                            checked={manualCorrectIndex === idx}
                            onChange={() => setManualCorrectIndex(idx as 0 | 1 | 2 | 3)}
                            title="تحديد كإجابة صحيحة"
                            className="accent-[#00B050] cursor-pointer"
                          />
                          <input
                            type="text"
                            value={val}
                            onChange={(e) => setter(e.target.value)}
                            placeholder={`الخيار ${idx + 1}${manualCorrectIndex === idx ? ' (الصحيح)' : ''}`}
                            className="flex-1 bg-transparent text-xs focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={manualExplanation}
                      onChange={(e) => setManualExplanation(e.target.value)}
                      placeholder="شرح أو معلومة مختصرة تظهر عند الكشف (اختياري)..."
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveManualQuestion(false)}
                      className="px-4 py-2 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                    >
                      حفظ السؤال في الذاكرة
                    </button>
                    {manualDuplicatePending && (
                      <button
                        type="button"
                        onClick={() => void handleSaveManualQuestion(true)}
                        className="px-3 py-2 rounded-xl bg-[var(--gold)] text-black text-xs font-bold cursor-pointer"
                      >
                        حفظ رغم التشابه
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Collapsible Drawer 2: Bulk Paste Import */}
              {creatorDrawer === 'bulk' && (
                <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[#00B050]/45 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                      استيراد ولصق مرن لأي محتوى داخل مجلد (نصوص، أسئلة، أدعية، مشاهد، ملفات أو JSON)
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreatorDrawer('none')}
                      className="text-xs text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      إغلاق
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                    يدعم: أسطر مفصولة بـ <code className="font-mono">|</code>، فقرات أو أسئلة مرقمة (<code className="font-mono">1-</code>)، سطرين سؤال وجواب، أسطر مفردة للأدعية/الاقتباسات، أو رفع ملف Word/Excel/TXT/JSON.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <div className="flex items-center gap-1">
                      <select
                        value={bulkFolderId}
                        onChange={(e) => setBulkFolderId(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                      >
                        <option value="">بدون مجلد محدد</option>
                        {folderOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setQuickFolderDrawer((d) => (d === 'bulk' ? null : 'bulk'))
                        }
                        title="إنشاء مجلد جديد"
                        className="p-1.5 rounded-lg bg-[var(--panel)] border border-[#00B050]/45 text-[#00B050] cursor-pointer shrink-0"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <select
                      value={bulkCategory}
                      onChange={(e) => setBulkCategory(e.target.value as QuizCategory)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={bulkSlideType}
                      onChange={(e) => setBulkSlideType(e.target.value as FlexibleImportFormat)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      <option value="auto">✨ تلقائي ذكي (يكتشف النوع)</option>
                      <optgroup label="أسئلة ومسابقات">
                        <option value="multiple">4 خيارات</option>
                        <option value="multiple3">3 خيارات</option>
                        <option value="trueFalse">صح أم خطأ</option>
                        <option value="clues">3 تلميحات</option>
                        <option value="versus">مقارنة VS</option>
                      </optgroup>
                      <optgroup label="أدعية، قصص ومحتوى حر">
                        <option value="reminderKaraoke">تذكير ودعاء خام 🌙</option>
                        <option value="stickmanScene">ستيكمان / أنيمي 🕺</option>
                        <option value="storyScene">مشهد قصة 🎬</option>
                        <option value="quoteCard">بطاقة اقتباس / فكرة 💡</option>
                        <option value="topList">توب 5 / قائمة 🏆</option>
                        <option value="dialogue">حوار ثنائي 🎙️</option>
                      </optgroup>
                      <optgroup label="تحديات وألعاب فايرال">
                        <option value="blitzRush">السرعة 3ث ⚡</option>
                        <option value="silhouetteGuess">خمّن من الظل 🕶️</option>
                        <option value="connectionLink">ما الرابط؟ 🔗</option>
                        <option value="teamBattle">مواجهة الفريقين ⚔️</option>
                        <option value="oddOneOut">أوجد المختلف 👀</option>
                        <option value="emojiPuzzle">خمّن من الإيموجي 🧩</option>
                        <option value="elimination">الإقصاء التدريجي 🚪</option>
                        <option value="higherLower">أعلى أم أقل ⚖️</option>
                        <option value="tierList">تير ليست S-A-B-C 🏆</option>
                        <option value="fakeText">محادثة شات 💬</option>
                        <option value="wouldYouRather">لو خيّروك %</option>
                      </optgroup>
                    </select>
                    <select
                      value={bulkSplitMode}
                      onChange={(e) => setBulkSplitMode(e.target.value as BulkSplitMode)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      <option value="auto">تقسيم ذكي تلقائي</option>
                      <option value="paragraphs">كل فقرة = عنصر</option>
                      <option value="lines">كل سطر = عنصر مستقل</option>
                    </select>
                  </div>

                  {quickFolderDrawer === 'bulk' && (
                    <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-[var(--panel)] border border-[#00B050]/60">
                      <select
                        value={quickFolderEmoji}
                        onChange={(e) => setQuickFolderEmoji(e.target.value)}
                        className="px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                      >
                        {FOLDER_EMOJIS.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={quickFolderName}
                        onChange={(e) => setQuickFolderName(e.target.value)}
                        placeholder="اسم المجلد الجديد..."
                        className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleQuickCreateFolderForDrawer('bulk')}
                        className="px-3 py-1 rounded bg-[#00B050] text-white text-xs font-bold cursor-pointer"
                      >
                        إنشاء واختيار
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickFolderDrawer(null)}
                        className="px-2 py-1 text-xs text-[var(--pmuted)] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      ref={bulkFileRef}
                      type="file"
                      accept=".docx,.xlsx,.csv,.txt,.md,.srt,.json"
                      onChange={(e) => void handleBulkFileImport(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => bulkFileRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-semibold cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
                      <span>تحميل من ملف (Word / Excel / CSV / TXT / JSON)</span>
                    </button>
                    <label className="flex items-center gap-1.5 text-[11px] text-[var(--pmuted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkAllowDuplicates}
                        onChange={(e) => setBulkAllowDuplicates(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#00B050]"
                      />
                      <span>حفظ حتى مع التشابه</span>
                    </label>
                  </div>

                  <textarea
                    rows={5}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={`ما عدد أركان الإسلام؟ | خمسة* | أربعة | ثلاثة | ستة | تبدأ بالشهادتين\nأو الصق فقرات أسئلة، أدعية، أو مشاهد...`}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-xs leading-relaxed focus:border-[#00B050] focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[var(--gold)]">
                      تم التعرف على {parsedBulkPreview.length} عنصر جاهز للحفظ
                    </span>
                    <button
                      type="button"
                      disabled={parsedBulkPreview.length === 0}
                      onClick={() => void handleSaveBulkQuestions()}
                      className="px-4 py-2 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                    >
                      حفظ الكل في الذاكرة ({parsedBulkPreview.length})
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Drawer 3: AI Batch Generator into Active Folder */}
              {creatorDrawer === 'ai' && (
                <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--gold)]/45 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[var(--gold)]">
                      توليد دفعة أسئلة بالذكاء وحفظها مباشرة داخل المجلد المحدد
                    </span>
                    <button
                      type="button"
                      disabled={isAiRunning}
                      onClick={() => setCreatorDrawer('none')}
                      className="text-xs text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                    >
                      إغلاق
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <select
                      value={aiFolderId}
                      disabled={isAiRunning}
                      onChange={(e) => setAiFolderId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      <option value="">بدون مجلد محدد</option>
                      {folderOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={aiCategory}
                      disabled={isAiRunning}
                      onChange={(e) => setAiCategory(e.target.value as QuizCategory)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={aiSlideType}
                      disabled={isAiRunning}
                      onChange={(e) => setAiSlideType(e.target.value as SlideType)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      <option value="multiple">4 خيارات</option>
                      <option value="multiple3">3 خيارات</option>
                      <option value="trueFalse">صح أم خطأ</option>
                      <option value="clues">3 تلميحات</option>
                      <option value="versus">مقارنة VS</option>
                      <option value="oddOneOut">أوجد المختلف 👀</option>
                      <option value="emojiPuzzle">خمّن من الإيموجي 🧩</option>
                      <option value="elimination">الإقصاء التدريجي 🚪</option>
                      <option value="higherLower">أعلى أم أقل ⚖️</option>
                      <option value="tierList">تير ليست S-A-B-C 🏆</option>
                      <option value="blitzRush">السرعة 3ث ⚡</option>
                      <option value="silhouetteGuess">خمّن من الظل 🕶️</option>
                      <option value="connectionLink">ما الرابط؟ 🔗</option>
                      <option value="teamBattle">مواجهة الفريقين ⚔️</option>
                    </select>
                    <select
                      value={aiDifficulty}
                      disabled={isAiRunning}
                      onChange={(e) => setAiDifficulty(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    >
                      <option value="سهل">سهل</option>
                      <option value="متوسط">متوسط</option>
                      <option value="صعب">صعب</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={aiTopicHint}
                      disabled={isAiRunning}
                      onChange={(e) => setAiTopicHint(e.target.value)}
                      placeholder="توجيه اختياري للموضوع (مثلاً: أسئلة عن الصحابة أو معادلات الدرجة الأولى)..."
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                    />
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                      {[10, 25, 50, 100, 200].map((n) => (
                        <button
                          key={n}
                          type="button"
                          disabled={isAiRunning}
                          onClick={() => setAiTargetCount(n)}
                          className={`px-2 py-1 rounded text-[11px] font-mono-nums font-bold cursor-pointer ${
                            aiTargetCount === n
                              ? 'bg-[#00B050] text-white'
                              : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!isAiRunning ? (
                    <button
                      type="button"
                      onClick={() => void handleStartAiBatchForVault()}
                      className="flex items-center justify-center gap-1.5 py-2 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>بدء توليد {aiTargetCount} سؤالاً وحفظها في الذاكرة</span>
                    </button>
                  ) : (
                    <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#00B050] dark:text-[#6ee7b7]">
                          {aiProgress?.label}
                        </span>
                        <span className="font-mono-nums font-extrabold">
                          {aiProgress?.saved ?? 0} / {aiProgress?.target ?? aiTargetCount}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          aiAbortRef.current = true;
                        }}
                        className="flex items-center justify-center gap-1 py-1.5 px-3 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>إيقاف وحفظ ما تم توليده</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Bulk Selection / Batch Video / Move Bar */}
              {selectedQuestionIds.size > 0 && (
                <div className="sticky top-0 z-10 p-2.5 rounded-xl bg-[var(--panel)] border border-[#00B050] shadow-lg flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                    محدد: {selectedQuestionIds.size} سؤال
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(batchConvertState) || Boolean(workingItemId)}
                      onClick={() => {
                        const selected = filteredItems.filter((q) =>
                          selectedQuestionIds.has(q.id)
                        );
                        void handleBatchUseQuestionsInVideo(selected, 'append');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>إضافة المحدد للفيديو</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(batchConvertState) || Boolean(workingItemId)}
                      onClick={() => {
                        const selected = filteredItems.filter((q) =>
                          selectedQuestionIds.has(q.id)
                        );
                        void handleBatchUseQuestionsInVideo(selected, 'replace');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--gold)] hover:brightness-105 disabled:opacity-50 text-black text-[11px] font-extrabold cursor-pointer"
                    >
                      <Film className="w-3 h-3" />
                      <span>فيديو جديد بالمحدد</span>
                    </button>

                    <select
                      value={bulkMoveTargetFolderId}
                      onChange={(e) => setBulkMoveTargetFolderId(e.target.value)}
                      className="px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                    >
                      <option value="">نقل إلى: بدون مجلد</option>
                      {folderOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          نقل إلى: {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleBulkMoveSelected()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[#00B050]/50 text-[#00B050] text-[11px] font-bold cursor-pointer"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      <span>نقل المحدد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkMarkUsedSelected(true)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] font-bold cursor-pointer"
                    >
                      تحديد ✅ منفّذ
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQuestionIds(new Set())}
                      className="px-2 py-1 text-[11px] text-[var(--pmuted)] cursor-pointer"
                    >
                      إلغاء التحديد
                    </button>
                  </div>
                </div>
              )}

              {/* Selection Helper + Auto Theme Options */}
              {visibleItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pmuted)]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (allVisibleSelected) {
                          setSelectedQuestionIds(new Set());
                        } else {
                          setSelectedQuestionIds(new Set(visibleItems.map((i) => i.id)));
                        }
                      }}
                      className="px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] font-bold text-[var(--ptxt)] cursor-pointer"
                    >
                      {allVisibleSelected ? 'إلغاء تحديد الظاهر' : 'تحديد الظاهر للفيديو أو النقل'}
                    </button>
                    <span>
                      عرض {visibleItems.length} من أصل {filteredItems.length} سؤال
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoApplyMathTheme}
                        onChange={(e) => setAutoApplyMathTheme(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#00B050]"
                      />
                      <span>قالب الرياضيات تلقائياً</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoApplyIslamicTheme}
                        onChange={(e) => setAutoApplyIslamicTheme(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#00B050]"
                      />
                      <span>قالب الإسلاميات تلقائياً</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Questions Grid */}
              {isSeedingStarter && filteredItems.length === 0 ? (
                <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center text-center gap-3 p-6 rounded-2xl bg-[var(--surface)] border border-dashed border-[#00B050]/50">
                  <Loader2 className="w-9 h-9 text-[#00B050] animate-spin" />
                  <span className="text-sm font-bold text-[var(--ptxt)]">
                    جارٍ تحميل وتجهيز +1,400 سؤال في المجلدات الفرعية...
                  </span>
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center text-center gap-3 p-6 rounded-2xl bg-[var(--surface)] border border-dashed border-[var(--pline)]">
                  <Brain className="w-10 h-10 text-[var(--pmuted)] opacity-60" />
                  <div className="flex flex-col gap-1 max-w-md">
                    <span className="text-sm font-bold text-[var(--ptxt)]">
                      لا توجد أسئلة مطابقة هنا بعد
                    </span>
                    <span className="text-xs text-[var(--pmuted)] leading-relaxed">
                      يمكنك إضافة سؤال يدوياً، أو لصق قائمة كاملة، أو تعبئة بنوك البداية المتنوعة (+1,400 سؤال)، أو توليد دفعة ذكاء لهذا المجلد في أي وقت.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={isSeedingStarter}
                      onClick={() => void handleLoadAllStarterBanks()}
                      className="px-3.5 py-2 rounded-xl bg-[#00B050]/15 border border-[#00B050]/45 text-[#00B050] dark:text-[#6ee7b7] text-xs font-bold cursor-pointer"
                    >
                      📚 تعبئة كل بنوك البداية (+1400 سؤال)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatorDrawer('manual')}
                      className="px-3.5 py-2 rounded-xl bg-[#00B050] text-white text-xs font-bold cursor-pointer"
                    >
                      + إضافة سؤال يدوياً
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatorDrawer('ai')}
                      className="px-3.5 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold cursor-pointer"
                    >
                      توليد بالذكاء الاصطناعي
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                  {visibleItems.map((item) => {
                    const catMeta =
                      QUIZ_CATEGORIES.find((c) => c.id === item.category) ?? QUIZ_CATEGORIES[0];
                    const fBreadcrumb = item.folderId
                      ? buildFolderBreadcrumb(item.folderId, folders) || item.folderPath
                      : item.folderPath;
                    const isChecked = selectedQuestionIds.has(item.id);
                    const isWorking = workingItemId === item.id;
                    const isEditing = editingItemId === item.id && editDraft;

                    return (
                      <div
                        key={item.id}
                        className={`p-3 rounded-2xl border flex flex-col gap-2 transition-colors ${
                          item.usedInVideo
                            ? 'bg-[#00B050]/10 border-[#00B050]/55'
                            : 'bg-[var(--surface)] border-[var(--pline)]'
                        }`}
                      >
                        {/* Top Metadata Row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setSelectedQuestionIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                });
                              }}
                              className="w-3.5 h-3.5 accent-[#00B050] cursor-pointer"
                            />
                            <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] font-bold">
                              {catMeta.emoji} {catMeta.label}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--pline)] text-[var(--pmuted)]">
                              {SLIDE_TYPE_LABELS[item.slideType]}
                            </span>
                            {fBreadcrumb && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[#00B050]/30 text-[#00B050] dark:text-[#6ee7b7] truncate max-w-[180px]">
                                📂 {fBreadcrumb}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const nextUsed = !item.usedInVideo;
                              void markBankQuestionsUsed([item.id], nextUsed).then(() => {
                                if (cloudUser) {
                                  void updateCloudBankQuestionUsed(item.id, nextUsed, item).catch(
                                    () => {}
                                  );
                                }
                                return loadAllData();
                              });
                            }}
                            className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 cursor-pointer ${
                              item.usedInVideo
                                ? 'bg-[#00B050] text-white'
                                : 'bg-[var(--panel)] text-[var(--pmuted)] border border-[var(--pline)]'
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

                        {isEditing ? (
                          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[var(--panel)] border border-[#00B050]/50">
                            <input
                              type="text"
                              value={editDraft.question}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, question: e.target.value })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs font-bold"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              {editDraft.options
                                .slice(
                                  0,
                                  editDraft.slideType === 'trueFalse' || editDraft.slideType === 'versus'
                                    ? 2
                                    : editDraft.slideType === 'multiple3'
                                      ? 3
                                      : 4
                                )
                                .map((opt, idx) => (
                                  <div key={idx} className="flex items-center gap-1">
                                    <input
                                      type="radio"
                                      checked={editDraft.correctIndex === idx}
                                      onChange={() =>
                                        setEditDraft({
                                          ...editDraft,
                                          correctIndex: idx as 0 | 1 | 2 | 3,
                                        })
                                      }
                                      className="accent-[#00B050]"
                                    />
                                    <input
                                      type="text"
                                      value={opt}
                                      onChange={(e) => {
                                        const nextOpts = [...editDraft.options] as [
                                          string,
                                          string,
                                          string,
                                          string,
                                        ];
                                        nextOpts[idx] = e.target.value;
                                        setEditDraft({ ...editDraft, options: nextOpts });
                                      }}
                                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                                    />
                                  </div>
                                ))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <select
                                value={editDraft.folderId}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, folderId: e.target.value })
                                }
                                className="px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                              >
                                <option value="">بدون مجلد</option>
                                {folderOptions.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editDraft.category}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    category: e.target.value as QuizCategory,
                                  })
                                }
                                className="px-2 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                              >
                                {QUIZ_CATEGORIES.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.emoji} {c.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              type="text"
                              value={editDraft.explanationText}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, explanationText: e.target.value })
                              }
                              placeholder="الشرح (اختياري)..."
                              className="px-2.5 py-1 rounded bg-[var(--surface)] border border-[var(--pline)] text-[11px]"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemId(null);
                                  setEditDraft(null);
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] text-[var(--pmuted)] cursor-pointer"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEditItem()}
                                className="px-3 py-1 rounded-lg bg-[#00B050] text-white text-[11px] font-bold cursor-pointer"
                              >
                                حفظ التعديل
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-xs sm:text-sm font-extrabold text-[var(--ptxt)] leading-relaxed">
                              {item.question}
                            </p>

                            {/* Options Preview */}
                            <div className="grid grid-cols-2 gap-1 text-[11px]">
                              {item.options
                                .filter((o, idx) =>
                                  item.slideType === 'trueFalse' ||
                                  item.slideType === 'versus' ||
                                  item.slideType === 'silhouetteGuess'
                                    ? idx < 2 && Boolean(o)
                                    : item.slideType === 'multiple3' || item.slideType === 'oddOneOut' || item.slideType === 'emojiPuzzle'
                                      ? idx < 3 && Boolean(o)
                                      : Boolean(o)
                                )
                                .map((opt, idx) => {
                                  const isNarrativeCard =
                                    isNarrativeSlideType(item.slideType) ||
                                    item.slideType === 'fakeText' ||
                                    item.slideType === 'connectionLink';
                                  const isCorrect = isNarrativeCard
                                    ? false
                                    : item.slideType === 'clues' || item.slideType === 'higherLower'
                                      ? idx === 3
                                      : item.slideType === 'oddOneOut'
                                        ? idx === 1
                                        : item.slideType === 'emojiPuzzle'
                                          ? idx === 2
                                          : item.slideType === 'tierList' || item.slideType === 'silhouetteGuess'
                                            ? idx === 0
                                            : item.slideType === 'teamBattle'
                                              ? idx < 2 && idx === item.correctIndex
                                              : idx === item.correctIndex;
                                  return (
                                    <div
                                      key={idx}
                                      className={`px-2 py-1 rounded-lg border truncate ${
                                        isCorrect
                                          ? 'bg-[#00B050]/14 border-[#00B050]/45 text-[#00B050] dark:text-[#6ee7b7] font-bold'
                                          : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                                      }`}
                                    >
                                      {isCorrect ? '✓ ' : ''}
                                      {opt}
                                    </div>
                                  );
                                })}
                            </div>

                            {item.explanationText && (
                              <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                                💡 {item.explanationText}
                              </p>
                            )}

                            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[var(--pline)]/60">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEditItem(item)}
                                  title="تعديل أو نقل لمجلد"
                                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>تعديل / نقل</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void deleteBankQuestion(item.id).then(() => {
                                      if (cloudUser) {
                                        void deleteCloudBankQuestion(item.id).catch(() => {});
                                      }
                                      return loadAllData();
                                    });
                                  }}
                                  title="حذف السؤال"
                                  className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
                                  onClick={() => void handleUseQuestionInVideo(item, 'replace')}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] disabled:opacity-50 text-[10px] font-bold cursor-pointer"
                                >
                                  بدء فيديو جديد
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(workingItemId) || Boolean(batchConvertState)}
                                  onClick={() => void handleUseQuestionInVideo(item, 'append')}
                                  className="flex items-center gap-1 px-3 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  {isWorking ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Play className="w-3 h-3 fill-current" />
                                  )}
                                  <span>إضافة للفيديو</span>
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredItems.length > displayLimit && (
                <button
                  type="button"
                  onClick={() => setDisplayLimit((n) => n + 40)}
                  className="py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold text-[#00B050] cursor-pointer"
                >
                  عرض المزيد ({filteredItems.length - displayLimit} سؤال متبقي)
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <BatchShortsFactoryModal
        isOpen={isFactoryOpen}
        onClose={() => setIsFactoryOpen(false)}
        poolItems={filteredItems}
        seriesLabel={
          selectedFolderId !== 'all' && selectedFolderId !== 'unfiled'
            ? buildFolderBreadcrumb(selectedFolderId, folders).split('/').pop()?.trim() || 'تحدي الشورتس'
            : 'تحدي الشورتس'
        }
        voiceName={voiceName}
        cloudUser={cloudUser}
        activeTemplate={activeTemplate}
        ytConnected={ytConnected}
        currentProjectSlides={currentProjectSlides}
        onCreated={(msg) => {
          void loadAllData();
          setNotice(msg);
        }}
      />
    </div>
  );
};
