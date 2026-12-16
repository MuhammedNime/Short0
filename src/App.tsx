import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Brain,
  Calendar,
  Clapperboard,
  Cloud,
  Crown,
  Film,
  FolderOpen,
  Gamepad2,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  Menu,
  Music,
  Palette,
  Plus,
  Redo2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Undo2,
  UploadCloud,
  Users,
  Video,
  Youtube,
  Zap,
} from 'lucide-react';
import {
  isHapticsEnabled,
  setHapticsEnabled,
  triggerHaptic,
} from './utils/haptics';
import { soundEngine } from './audio/soundEngine';
import {
  BUILTIN_3D_CHARACTERS,
  DEFAULT_STORY_CINEMA_SETTINGS,
  createDefaultStoryScenes,
} from './data/storyAssets';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { useAudioDurationSync } from './hooks/useAudioDurationSync';
import { useCloudSyncController } from './hooks/useCloudSyncController';
import { useProjectHistory } from './hooks/useProjectHistory';
import { useYouTubePublishing } from './hooks/useYouTubePublishing';
import { fetchAiPresenterStatus } from './services/aiPresenterClient';
import {
  deleteCloudProject,
  pushSingleProjectToCloud,
} from './services/firebaseClient';
import { completeApkWebLoginFromBrowser } from './services/youtubeClient';
import {
  applyBrandKitToTemplate,
  getBoundBrandKitForWorkspace,
} from './storage/brandKits';
import { getDefaultCustomPreset } from './storage/customPresets';
import {
  ProjectSummary,
  deepCloneProject,
  deepCloneSlide,
  deepCloneValue,
  deleteProjectFromStore,
  ensureStoryDataOnProject,
  getLastActiveProjectIdForWorkspace,
  listProjectsFromStore,
  loadProjectById,
  loadProjectFromStore,
  normalizeLoadedProject,
  saveProjectToStore,
  saveProjectsToLibraryBatch,
} from './storage/projectStore';
import {
  getBankStats,
  seedAllStarterBanksIfNeeded,
} from './storage/questionBankVault';
import { syncEpisodeFromQuizProject } from './series/projectMapper';
import {
  listSeriesFromStore,
  loadSeriesByIdFromStore,
  saveSeriesToStore,
} from './storage/seriesStore';
import {
  DEFAULT_TEMPLATE,
  ProjectWorkspaceType,
  QuestionSlide,
  QuizProject,
  STUDIO_THEME_ORDER,
  SlideType,
  StoryScene,
  StudioLayerId,
  StudioMode,
  TemplateSettings,
  TimingSettings,
  VIRAL_GAME_OPTIONS,
  WORKSPACE_TYPES,
  applyChannelThemePreset,
  applyStudioThemePreset,
  applyThemeBackgroundOnly,
  cloneAudioSettings,
  createDefaultProject,
  createStarterSlideForType,
  createStarterSlideForWorkspace,
  createUniqueId,
  createWorkspaceProject,
  getCanvasDimensions,
  getProjectTotalDuration,
  inferProjectWorkspaceType,
  isNarrativeSlideType,
} from './types/quiz';
import { isAppLockEnabled } from './utils/appLock';
import { setRootBackHandler } from './utils/androidBack';
import { buildChallengeShareUrlAsync } from './utils/challengeShare';
import { isAndroidNativeApp } from './utils/nativeDownload';
import {
  StudioUiPreferences,
  applyStudioUiSkinToDom,
  loadStudioUiPreferences,
  saveStudioUiPreferences,
} from './utils/studioUiTheme';

type StudioTab = 'slides' | 'layers' | 'ai' | 'avatar' | 'template' | 'audio' | 'import' | 'youtube';
type StoryTab = 'scenes' | 'storyCast' | 'storyLocations' | 'storyAi' | 'storyLook' | 'youtube';
type MobileStageMode = 'compact' | 'expanded' | 'collapsed';
type StudioUiTheme = 'darkGold' | 'midnightPro' | 'emeraldStudio' | 'lightSand';

const STUDIO_UI_THEMES: { id: StudioUiTheme; label: string; dot: string }[] = [
  { id: 'darkGold', label: 'داكن ذهبي', dot: '#d4a73a' },
  { id: 'midnightPro', label: 'نيلي احترافي', dot: '#38bdf8' },
  { id: 'emeraldStudio', label: 'زمردي غامق', dot: '#10b981' },
  { id: 'lightSand', label: 'رملي فاتح', dot: '#edd6a2' },
];

const UI_THEME_STORAGE_KEY = 'quizpro_reels_ui_theme_v1';
const UI_MODE_STORAGE_KEY = 'quizpro_studio_ui_mode_v1';
type StudioUiMode = 'simple' | 'pro';

// Module loaders for code-splitting (on-demand per active tab/modal)
const loadShortsPreviewStage = () => import('./components/ShortsPreviewStage');
const loadSlidesEditorPanel = () => import('./components/SlidesEditorPanel');
const loadLayerManagerPanel = () => import('./components/LayerManagerPanel');
const loadAiGeneratorPanel = () => import('./components/AiGeneratorPanel');
const loadAvatarMotionPanel = () => import('./components/AvatarMotionPanel');
const loadTemplateDesignPanel = () => import('./components/TemplateDesignPanel');
const loadAudioTimingPanel = () => import('./components/AudioTimingPanel');
const loadBulkImportPanel = () => import('./components/BulkImportPanel');
const loadYouTubePublishPanel = () => import('./components/YouTubePublishPanel');
const loadExportVideoModal = () => import('./components/ExportVideoModal');
const loadThumbnailStudioModal = () => import('./components/ThumbnailStudioModal');
const loadQuestionBankVaultModal = () => import('./components/QuestionBankVaultModal');
const loadProjectsModal = () => import('./components/ProjectsModal');
const loadBatchProjectsExportModal = () => import('./components/BatchProjectsExportModal');
const loadCompilationBuilderModal = () => import('./components/CompilationBuilderModal');
const loadAiPresenterStudioModal = () => import('./components/AiPresenterStudioModal');
const loadBrandKitSwitcherModal = () => import('./components/BrandKitSwitcherModal');
const loadContentCalendarModal = () => import('./components/ContentCalendarModal');
const loadTranslateVideoModal = () => import('./components/TranslateVideoModal');
const loadAppLockGate = () => import('./components/AppLockGate');
const loadStoryScenesPanel = () => import('./components/StoryScenesPanel');
const loadStoryCastLocationsPanel = () => import('./components/StoryCastLocationsPanel');
const loadStoryAiGeneratorPanel = () => import('./components/StoryAiGeneratorPanel');
const loadStoryTemplateAudioPanel = () => import('./components/StoryTemplateAudioPanel');
const loadStoryStoryboardBar = () => import('./components/StoryStoryboardBar');
const loadStudioStoryboardBar = () => import('./components/StudioStoryboardBar');
const loadQuickStartModal = () => import('./components/QuickStartModal');
const loadStudioAppearanceModal = () => import('./components/StudioAppearanceModal');
const loadMobileToolsModal = () => import('./components/MobileToolsModal');

const ShortsPreviewStage = lazy(() =>
  loadShortsPreviewStage().then((m) => ({ default: m.ShortsPreviewStage }))
);
const SlidesEditorPanel = lazy(() =>
  loadSlidesEditorPanel().then((m) => ({ default: m.SlidesEditorPanel }))
);
const LayerManagerPanel = lazy(() =>
  loadLayerManagerPanel().then((m) => ({ default: m.LayerManagerPanel }))
);
const AiGeneratorPanel = lazy(() =>
  loadAiGeneratorPanel().then((m) => ({ default: m.AiGeneratorPanel }))
);
const AvatarMotionPanel = lazy(() =>
  loadAvatarMotionPanel().then((m) => ({ default: m.AvatarMotionPanel }))
);
const TemplateDesignPanel = lazy(() =>
  loadTemplateDesignPanel().then((m) => ({ default: m.TemplateDesignPanel }))
);
const AudioTimingPanel = lazy(() =>
  loadAudioTimingPanel().then((m) => ({ default: m.AudioTimingPanel }))
);
const BulkImportPanel = lazy(() =>
  loadBulkImportPanel().then((m) => ({ default: m.BulkImportPanel }))
);
const YouTubePublishPanel = lazy(() =>
  loadYouTubePublishPanel().then((m) => ({ default: m.YouTubePublishPanel }))
);
const ExportVideoModal = lazy(() =>
  loadExportVideoModal().then((m) => ({ default: m.ExportVideoModal }))
);
const ThumbnailStudioModal = lazy(() =>
  loadThumbnailStudioModal().then((m) => ({ default: m.ThumbnailStudioModal }))
);
const QuestionBankVaultModal = lazy(() =>
  loadQuestionBankVaultModal().then((m) => ({ default: m.QuestionBankVaultModal }))
);
const ProjectsModal = lazy(() =>
  loadProjectsModal().then((m) => ({ default: m.ProjectsModal }))
);
const BatchProjectsExportModal = lazy(() =>
  loadBatchProjectsExportModal().then((m) => ({ default: m.BatchProjectsExportModal }))
);
const CompilationBuilderModal = lazy(() =>
  loadCompilationBuilderModal().then((m) => ({ default: m.CompilationBuilderModal }))
);
const AiPresenterStudioModal = lazy(() =>
  loadAiPresenterStudioModal().then((m) => ({ default: m.AiPresenterStudioModal }))
);
const BrandKitSwitcherModal = lazy(() =>
  loadBrandKitSwitcherModal().then((m) => ({ default: m.BrandKitSwitcherModal }))
);
const ContentCalendarModal = lazy(() =>
  loadContentCalendarModal().then((m) => ({ default: m.ContentCalendarModal }))
);
const TranslateVideoModal = lazy(() =>
  loadTranslateVideoModal().then((m) => ({ default: m.TranslateVideoModal }))
);
const AppLockScreen = lazy(() =>
  loadAppLockGate().then((m) => ({ default: m.AppLockScreen }))
);
const ManageLockModal = lazy(() =>
  loadAppLockGate().then((m) => ({ default: m.ManageLockModal }))
);
const StoryScenesPanel = lazy(() =>
  loadStoryScenesPanel().then((m) => ({ default: m.StoryScenesPanel }))
);
const StoryCastLocationsPanel = lazy(() =>
  loadStoryCastLocationsPanel().then((m) => ({ default: m.StoryCastLocationsPanel }))
);
const StoryAiGeneratorPanel = lazy(() =>
  loadStoryAiGeneratorPanel().then((m) => ({ default: m.StoryAiGeneratorPanel }))
);
const StoryTemplateAudioPanel = lazy(() =>
  loadStoryTemplateAudioPanel().then((m) => ({ default: m.StoryTemplateAudioPanel }))
);
const StoryStoryboardBar = lazy(() =>
  loadStoryStoryboardBar().then((m) => ({ default: m.StoryStoryboardBar }))
);
const StudioStoryboardBar = lazy(() =>
  loadStudioStoryboardBar().then((m) => ({ default: m.StudioStoryboardBar }))
);
const QuickStartModal = lazy(() =>
  loadQuickStartModal().then((m) => ({ default: m.QuickStartModal }))
);
const StudioAppearanceModal = lazy(() =>
  loadStudioAppearanceModal().then((m) => ({ default: m.StudioAppearanceModal }))
);
const MobileToolsModal = lazy(() =>
  loadMobileToolsModal().then((m) => ({ default: m.MobileToolsModal }))
);

function preloadStudioTab(tab: StudioTab): void {
  switch (tab) {
    case 'slides':
      void loadSlidesEditorPanel();
      break;
    case 'layers':
      void loadLayerManagerPanel();
      break;
    case 'ai':
      void loadAiGeneratorPanel();
      break;
    case 'avatar':
      void loadAvatarMotionPanel();
      break;
    case 'template':
      void loadTemplateDesignPanel();
      break;
    case 'audio':
      void loadAudioTimingPanel();
      break;
    case 'import':
      void loadBulkImportPanel();
      break;
    case 'youtube':
      void loadYouTubePublishPanel();
      break;
  }
}

function preloadStoryTab(tab: StoryTab): void {
  switch (tab) {
    case 'scenes':
      void loadStoryScenesPanel();
      break;
    case 'storyCast':
    case 'storyLocations':
      void loadStoryCastLocationsPanel();
      break;
    case 'storyAi':
      void loadStoryAiGeneratorPanel();
      break;
    case 'storyLook':
      void loadStoryTemplateAudioPanel();
      break;
    case 'youtube':
      void loadYouTubePublishPanel();
      break;
  }
}

const PanelLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'جارٍ تحميل القسم...',
}) => (
  <div className="flex flex-col gap-3 py-6 px-2 animate-pulse" aria-busy="true">
    <div className="flex items-center gap-2 text-xs font-bold text-[var(--pmuted)]">
      <Loader2 className="w-4 h-4 animate-spin text-[#00B050]" />
      <span>{label}</span>
    </div>
    <div className="h-24 rounded-xl bg-[var(--surface)] border border-[var(--pline)]" />
    <div className="h-14 rounded-xl bg-[var(--surface)] border border-[var(--pline)]" />
    <div className="h-14 rounded-xl bg-[var(--surface)] border border-[var(--pline)]" />
  </div>
);

const StageLoadingFallback: React.FC = () => (
  <div
    className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-4 text-center"
    aria-busy="true"
  >
    <div className="w-10 h-10 rounded-2xl bg-[#00B050]/12 border border-[#00B050]/35 flex items-center justify-center">
      <Loader2 className="w-5 h-5 animate-spin text-[#00B050]" />
    </div>
    <p className="text-xs font-bold text-[var(--pmuted)]">جارٍ تجهيز شاشة العرض المباشر...</p>
  </div>
);

const ModalLoadingFallback: React.FC = () => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
    aria-busy="true"
  >
    <div className="flex items-center gap-2.5 px-5 py-3.5 rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl text-xs font-bold text-[var(--ptxt)]">
      <Loader2 className="w-4 h-4 animate-spin text-[#00B050]" />
      <span>جارٍ فتح النافذة...</span>
    </div>
  </div>
);

const LockScreenFallback: React.FC = () => (
  <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--page)] text-[var(--ptxt)] p-4">
    <div className="flex items-center gap-2.5 text-xs font-bold text-[var(--pmuted)]">
      <Loader2 className="w-4 h-4 animate-spin text-[#00B050]" />
      <span>جارٍ تجهيز شاشة القفل...</span>
    </div>
  </div>
);

const ApkWebLoginBridge: React.FC<{ onStayInWeb: () => void }> = ({ onStayInWeb }) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [returnDeepLink, setReturnDeepLink] = useState('');
  const [signedEmail, setSignedEmail] = useState<string | null>(null);
  const [signedChannel, setSignedChannel] = useState<string | null>(null);

  const handleBrowserLogin = async () => {
    if (loading) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await completeApkWebLoginFromBrowser();
      setReturnDeepLink(res.deepLinkUrl);
      setSignedEmail(res.email);
      setSignedChannel(res.channel?.title ?? null);
      window.location.href = res.deepLinkUrl;
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر إتمام تسجيل الدخول بحساب Google.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--page)] text-[var(--ptxt)] p-4">
      <div className="w-full max-w-md rounded-2xl bg-[var(--panel)] border border-[var(--pline)] p-6 shadow-2xl flex flex-col gap-4 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#00B050]/15 border border-[#00B050]/35 flex items-center justify-center">
          <Youtube className="w-6 h-6 text-rose-500" />
        </div>
        <h1 className="text-lg font-extrabold">ربط حساب Google والعودة للتطبيق</h1>
        <p className="text-xs text-[var(--pmuted)] leading-relaxed">
          سجّل دخولك عبر المتصفح بحساب Google / YouTube المطلوب، وسيتم إعادتك تلقائياً إلى تطبيق{' '}
          <strong>كويز فورج برو</strong> مسجلاً الدخول وجاهزاً للرفع.
        </p>

        {!returnDeepLink ? (
          <GoogleSignInButton
            loading={loading}
            label="تسجيل الدخول بحساب Google والعودة للتطبيق"
            onClick={() => void handleBrowserLogin()}
          />
        ) : (
          <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40">
            <p className="text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
              تم تسجيل الدخول بنجاح {signedChannel ? `(${signedChannel})` : signedEmail ? `(${signedEmail})` : ''}
            </p>
            <a
              href={returnDeepLink}
              className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-extrabold transition-colors"
            >
              <span>العودة إلى تطبيق كويز فورج برو الآن</span>
            </a>
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-400">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={onStayInWeb}
          className="text-xs font-semibold text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
        >
          متابعة العمل على نسخة الموقع بدلاً من ذلك
        </button>
      </div>
    </div>
  );
};

function syncBrowserUrlForProject(projectId: string): void {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') return;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (window.location.pathname.endsWith('/challenge') || searchParams.has('apk_login')) {
      return;
    }
    const baseRaw = (import.meta.env.BASE_URL || '/').trim();
    const base =
      baseRaw && baseRaw !== '/' && baseRaw !== './'
        ? baseRaw.endsWith('/')
          ? baseRaw.slice(0, -1)
          : baseRaw
        : '';
    const seriesId = searchParams.get('seriesId');
    const qs = seriesId ? `?seriesId=${encodeURIComponent(seriesId)}` : '';
    const targetUrl = `${base}/advanced/${encodeURIComponent(projectId)}${qs}`;
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, '', targetUrl);
    }
  } catch {
    // ignore URL sync errors in restricted frames
  }
}

export interface AppProps {
  initialProjectId?: string;
  initialWorkspaceType?: ProjectWorkspaceType;
  initialGameSlideType?: SlideType;
  returnSeriesId?: string;
  returnLabel?: string;
  onBackToStudio?: () => void;
  onOpenSeriesStudio?: () => void;
}

export default function App({
  initialProjectId,
  initialWorkspaceType,
  initialGameSlideType,
  returnSeriesId,
  returnLabel,
  onBackToStudio,
  onOpenSeriesStudio,
}: AppProps = {}) {
  const [project, setProject] = useState<QuizProject>(() => createDefaultProject());
  const [projectsList, setProjectsList] = useState<ProjectSummary[]>([]);
  const [isWorkspaceDrawerOpen, setIsWorkspaceDrawerOpen] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('slides');
  const [storyTab, setStoryTab] = useState<StoryTab>('scenes');
  const [tabHistory, setTabHistory] = useState<StudioTab[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<StudioLayerId | null>(null);
  const [mobileStageMode, setMobileStageMode] = useState<MobileStageMode>('compact');
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [activeStorySceneIndex, setActiveStorySceneIndex] = useState(0);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isQuickStartOpen, setIsQuickStartOpen] = useState(false);
  const [isAppearanceOpen, setIsAppearanceOpen] = useState(false);
  const [uiPrefs, setUiPrefs] = useState<StudioUiPreferences>(() => loadStudioUiPreferences());
  const [useUiSkinOverride, setUseUiSkinOverride] = useState<boolean>(() => {
    try {
      return Boolean(window.localStorage.getItem('shorts_studio_ui_prefs_v1'));
    } catch {
      return false;
    }
  });
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [studioUiTheme, setStudioUiTheme] = useState<StudioUiTheme>(() => {
    try {
      const saved = localStorage.getItem(UI_THEME_STORAGE_KEY) as StudioUiTheme | null;
      if (saved && STUDIO_UI_THEMES.some((t) => t.id === saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'darkGold';
  });
  const [studioUiMode, setStudioUiMode] = useState<StudioUiMode>(() => {
    try {
      const saved = localStorage.getItem(UI_MODE_STORAGE_KEY) as StudioUiMode | null;
      if (saved === 'simple' || saved === 'pro') return saved;
    } catch {
      // ignore
    }
    return 'pro';
  });
  const [isThumbStudioOpen, setIsThumbStudioOpen] = useState(false);
  const [isAiPresenterOpen, setIsAiPresenterOpen] = useState(false);
  const [aiPresenterConfigured, setAiPresenterConfigured] = useState(false);
  const [customThumbnailBlob, setCustomThumbnailBlob] = useState<Blob | null>(null);
  const [customThumbnailPreviewUrl, setCustomThumbnailPreviewUrl] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(() => isAppLockEnabled());
  const [isLockModalOpen, setIsLockModalOpen] = useState(false);
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  const [isBatchExportOpen, setIsBatchExportOpen] = useState(false);
  const [isCompilationOpen, setIsCompilationOpen] = useState(false);
  const [isBrandKitModalOpen, setIsBrandKitModalOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isTranslateVideoOpen, setIsTranslateVideoOpen] = useState(false);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [vaultRefreshTrigger, setVaultRefreshTrigger] = useState(0);
  const [vaultTotalCount, setVaultTotalCount] = useState<number>(0);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [isMobileToolsOpen, setIsMobileToolsOpen] = useState(false);
  const [sharedIntentText, setSharedIntentText] = useState<{ id: number; text: string } | null>(null);
  const [hapticsEnabled, setHapticsEnabledState] = useState(() => isHapticsEnabled());
  const [showApkWebBridge, setShowApkWebBridge] = useState(() => {
    if (typeof window === 'undefined' || isAndroidNativeApp()) return false;
    return new URLSearchParams(window.location.search).get('apk_login') === '1';
  });

  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const hasLocalMutationRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const cloudUserRef = useRef<import('firebase/auth').User | null>(null);

  const {
    canUndo,
    canRedo,
    resetHistory,
    updateProject,
    handleUndo,
    handleRedo,
  } = useProjectHistory(projectRef, setProject, setActiveSlideIndex, hasLocalMutationRef);

  const {
    publishKit,
    tagsInput,
    ytConnected,
    ytChannel,
    ytEmail,
    ytPlaylists,
    selectedPlaylistId,
    setSelectedPlaylistId,
    ytPrivacy,
    setYtPrivacy,
    ytUseSchedule,
    setYtUseSchedule,
    ytScheduleLocal,
    setYtScheduleLocal,
    ytAutoPostComment,
    setYtAutoPostComment,
    isConnectingYt,
    ytAuthError,
    syncKitForLoadedProject,
    handleUpdatePublishKit,
    handleUpdateTagsInput,
    handleResetDefaultKit,
    handleConnectYouTube,
    handleDisconnectYouTube,
  } = useYouTubePublishing(project, projectRef, setProject, hasLocalMutationRef);

  useEffect(() => {
    let active = true;
    void seedAllStarterBanksIfNeeded(false)
      .then(() => getBankStats())
      .then((stats) => {
        if (!active) return;
        setVaultTotalCount(stats.total);
        setVaultRefreshTrigger((n) => n + 1);
      })
      .catch(() => {
        void getBankStats()
          .then((stats) => {
            if (active) setVaultTotalCount(stats.total);
          })
          .catch(() => {});
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAiPresenterStatus()
      .then((st) => {
        if (active) setAiPresenterConfigured(Boolean(st.configured));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (vaultRefreshTrigger === 0) return;
    let active = true;
    void getBankStats()
      .then((stats) => {
        if (active) setVaultTotalCount(stats.total);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [vaultRefreshTrigger]);

  // Secondary tabs & modals load on demand (hover/click) instead of eager background preload storm.

  useEffect(() => {
    const onBatchProjectsUpdated = (e: Event) => {
      const custom = e as CustomEvent<{
        updatedIds?: string[];
        updatedActiveTemplate?: QuizProject['template'];
      }>;
      const updatedIds = custom.detail?.updatedIds;
      const nextTpl = custom.detail?.updatedActiveTemplate;
      if (nextTpl && Array.isArray(updatedIds) && updatedIds.includes(projectRef.current.id)) {
        setProject((prev) => ({ ...prev, template: nextTpl, updatedAt: Date.now() }));
      }
    };
    window.addEventListener('quizpro-projects-batch-updated', onBatchProjectsUpdated);
    return () =>
      window.removeEventListener('quizpro-projects-batch-updated', onBatchProjectsUpdated);
  }, []);

  useEffect(() => {
    if (!isToolsMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [isToolsMenuOpen]);

  const navigateToTab = useCallback((nextTab: StudioTab) => {
    triggerHaptic('selection');
    setActiveTab((prev) => {
      if (prev !== nextTab) {
        setTabHistory((hist) => [...hist.slice(-10), prev]);
      }
      return nextTab;
    });
  }, []);

  useEffect(() => {
    return setRootBackHandler(() => {
      if (isMobileToolsOpen) {
        setIsMobileToolsOpen(false);
        return true;
      }
      if (isThumbStudioOpen) {
        setIsThumbStudioOpen(false);
        return true;
      }
      if (isExportOpen) {
        setIsExportOpen(false);
        return true;
      }
      if (isQuickStartOpen) {
        setIsQuickStartOpen(false);
        return true;
      }
      if (isAppearanceOpen) {
        setIsAppearanceOpen(false);
        return true;
      }
      if (isVaultOpen) {
        setIsVaultOpen(false);
        setVaultRefreshTrigger((n) => n + 1);
        return true;
      }
      if (isProjectsOpen) {
        setIsProjectsOpen(false);
        return true;
      }
      if (isBatchExportOpen) {
        setIsBatchExportOpen(false);
        return true;
      }
      if (isBrandKitModalOpen) {
        setIsBrandKitModalOpen(false);
        return true;
      }
      if (isCalendarOpen) {
        setIsCalendarOpen(false);
        return true;
      }
      if (isTranslateVideoOpen) {
        setIsTranslateVideoOpen(false);
        return true;
      }
      if (isLockModalOpen) {
        setIsLockModalOpen(false);
        return true;
      }
      if (mobileStageMode !== 'compact') {
        setMobileStageMode('compact');
        return true;
      }
      if (tabHistory.length > 0) {
        const prevTab = tabHistory[tabHistory.length - 1];
        setTabHistory((hist) => hist.slice(0, -1));
        setActiveTab(prevTab);
        return true;
      }
      if (activeTab !== 'slides') {
        setActiveTab('slides');
        return true;
      }
      return false;
    });
  }, [isMobileToolsOpen, isThumbStudioOpen, isExportOpen, isQuickStartOpen, isAppearanceOpen, isVaultOpen, isProjectsOpen, isBatchExportOpen, isBrandKitModalOpen, isCalendarOpen, isTranslateVideoOpen, isLockModalOpen, mobileStageMode, tabHistory, activeTab]);

  const handleOpenInteractiveChallengeUrl = useCallback((challengeUrl: string) => {
    try {
      window.history.pushState({}, '', challengeUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {
      // Fallback: keep user notified with copied link
      setAiNotice('تعذر فتح المعاينة المباشرة؛ تم تجهيز الرابط للمشاركة.');
    }
  }, []);

  const handleLaunchInteractiveChallengeFromTools = useCallback(async () => {
    try {
      const url = await buildChallengeShareUrlAsync(project);
      try {
        await navigator.clipboard?.writeText(url);
      } catch {
        // Ignore clipboard errors in restricted frames
      }
      handleOpenInteractiveChallengeUrl(url);
    } catch {
      setAiNotice('أضف سؤالاً واحداً على الأقل لإنشاء التحدي التفاعلي.');
    }
  }, [handleOpenInteractiveChallengeUrl, project]);

  useEffect(() => {
    saveStudioUiPreferences(uiPrefs);
    const root = document.documentElement;
    if (useUiSkinOverride) {
      root.classList.remove('theme-midnight', 'theme-emerald');
      applyStudioUiSkinToDom(uiPrefs.skin);
      return;
    }
    root.removeAttribute('data-studio-skin');
    root.classList.remove('dark', 'theme-midnight', 'theme-emerald');
    if (studioUiTheme === 'darkGold') {
      root.classList.add('dark');
    } else if (studioUiTheme === 'midnightPro') {
      root.classList.add('dark', 'theme-midnight');
    } else if (studioUiTheme === 'emeraldStudio') {
      root.classList.add('dark', 'theme-emerald');
    }
    try {
      localStorage.setItem(UI_THEME_STORAGE_KEY, studioUiTheme);
    } catch {
      // ignore
    }
  }, [studioUiTheme, uiPrefs, useUiSkinOverride]);

  useEffect(() => {
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, studioUiMode);
    } catch {
      // ignore
    }
  }, [studioUiMode]);

  const syncLinkedSeriesEpisode = useCallback(
    async (savedProj: QuizProject) => {
      if (!returnSeriesId && !savedProj.id.startsWith('series-ep-')) return;
      try {
        const targetSeries = returnSeriesId
          ? await loadSeriesByIdFromStore(returnSeriesId)
          : (await listSeriesFromStore()).find((s) =>
              s.episodes.some(
                (ep) => ep.projectRef === savedProj.id || `series-ep-${ep.id}` === savedProj.id
              )
            ) || null;
        if (!targetSeries) return;
        const epIdx = targetSeries.episodes.findIndex(
          (ep) => ep.projectRef === savedProj.id || `series-ep-${ep.id}` === savedProj.id
        );
        if (epIdx === -1) return;
        const syncedEp = syncEpisodeFromQuizProject(targetSeries.episodes[epIdx], savedProj);
        const nextSeries = {
          ...targetSeries,
          episodes: targetSeries.episodes.map((ep, idx) => (idx === epIdx ? syncedEp : ep)),
          updatedAt: Date.now(),
        };
        await saveSeriesToStore(nextSeries);
      } catch {
        // ignore background series sync errors
      }
    },
    [returnSeriesId]
  );

  const flushSaveCurrentProject = useCallback(async () => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (isLoaded) {
      const current = projectRef.current;
      await saveProjectToStore(current, {
        preserveUpdatedAt: (current.updatedAt || 0) === 0 && !hasLocalMutationRef.current,
      });
      await syncLinkedSeriesEpisode(current);
    }
  }, [isLoaded, syncLinkedSeriesEpisode]);

  const activeWorkspaceType = inferProjectWorkspaceType(project);
  const activeWorkspaceMeta =
    WORKSPACE_TYPES.find((w) => w.id === activeWorkspaceType) ?? WORKSPACE_TYPES[0];
  const activeGameMeta =
    activeWorkspaceType === 'viralTrends'
      ? VIRAL_GAME_OPTIONS.find(
          (g) => g.id === (project.primaryGameType ?? project.slides[0]?.slideType)
        )
      : undefined;

  const refreshProjectsList = useCallback(async () => {
    try {
      const list = await listProjectsFromStore();
      setProjectsList(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshProjectsList();
    const onSynced = () => void refreshProjectsList();
    window.addEventListener('quizpro-cloud-synced', onSynced);
    return () => window.removeEventListener('quizpro-cloud-synced', onSynced);
  }, [refreshProjectsList]);

  useEffect(() => {
    if (activeWorkspaceType === 'reminder' && activeTab === 'avatar') {
      setActiveTab('slides');
    }
  }, [activeWorkspaceType, activeTab]);

  useEffect(() => {
    let active = true;
    const loader = (async () => {
      if (initialProjectId) {
        const byId = await loadProjectById(initialProjectId);
        if (byId) return byId;
      }
      if (initialWorkspaceType && !initialProjectId) {
        const lastWsId = await getLastActiveProjectIdForWorkspace(
          initialWorkspaceType,
          initialGameSlideType
        );
        if (lastWsId) {
          const byWs = await loadProjectById(lastWsId);
          if (
            byWs &&
            inferProjectWorkspaceType(byWs) === initialWorkspaceType &&
            (!initialGameSlideType ||
              (byWs.primaryGameType ?? byWs.slides[0]?.slideType) === initialGameSlideType)
          ) {
            return byWs;
          }
        }
        const all = await listProjectsFromStore();
        const match = all.find((p) => {
          if ((p.workspaceType ?? 'quiz4') !== initialWorkspaceType) return false;
          if (initialWorkspaceType === 'viralTrends' && initialGameSlideType) {
            return p.primarySlideType === initialGameSlideType;
          }
          return true;
        });
        if (match) {
          const loadedMatch = await loadProjectById(match.id);
          if (loadedMatch) return loadedMatch;
        }
        const fresh = createWorkspaceProject(
          initialWorkspaceType,
          undefined,
          false,
          initialGameSlideType
        );
        const boundKit = await getBoundBrandKitForWorkspace(initialWorkspaceType);
        if (boundKit) {
          fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
          if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
            fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
          }
        }
        return fresh;
      }
      return loadProjectFromStore();
    })();

    void loader.then((loaded) => {
      if (!active) return;
      if (!hasLocalMutationRef.current || (initialProjectId && loaded.id === initialProjectId)) {
        setProject(loaded);
        syncKitForLoadedProject(loaded);
        syncBrowserUrlForProject(loaded.id);
      }
      setIsLoaded(true);
      void refreshProjectsList();
    });
    return () => {
      active = false;
    };
  }, [initialProjectId, initialWorkspaceType, initialGameSlideType, refreshProjectsList, syncKitForLoadedProject]);

  useEffect(() => {
    const flushSave = () => {
      if (isLoaded) {
        if (autosaveTimerRef.current !== null) {
          window.clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        const current = projectRef.current;
        void saveProjectToStore(current, {
          preserveUpdatedAt: (current.updatedAt || 0) === 0 && !hasLocalMutationRef.current,
        });
      }
    };
    window.addEventListener('pagehide', flushSave);
    window.addEventListener('beforeunload', flushSave);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      window.removeEventListener('beforeunload', flushSave);
    };
  }, [isLoaded]);

  const switchToProject = useCallback(
    async (
      nextProjectRaw: QuizProject,
      options?: {
        goToSlidesTab?: boolean;
        notice?: string | null;
        markMutated?: boolean;
        skipFlushCurrent?: boolean;
      }
    ) => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      const activeCloudUser = cloudUserRef.current;
      const outgoing = projectRef.current;
      if (!options?.skipFlushCurrent && outgoing.id !== nextProjectRaw.id) {
        await saveProjectToStore(outgoing, {
          preserveUpdatedAt: (outgoing.updatedAt || 0) === 0 && !hasLocalMutationRef.current,
        });
        if (activeCloudUser && (outgoing.updatedAt || 0) > 0) {
          void pushSingleProjectToCloud(outgoing).catch(() => {});
        }
      }

      const normalized = deepCloneProject(normalizeLoadedProject(nextProjectRaw));

      resetHistory(Boolean(options?.markMutated));
      setSelectedLayerId(null);
      setActiveSlideIndex(0);
      setActiveStorySceneIndex(0);
      setTabHistory([]);
      if (options?.goToSlidesTab) {
        setActiveTab('slides');
        if (normalized.studioMode === 'storyStudio') {
          setStoryTab('scenes');
        }
      }
      setCustomThumbnailBlob(null);
      setCustomThumbnailPreviewUrl(null);
      setAiNotice(options?.notice ?? null);

      syncKitForLoadedProject(normalized);
      setProject(normalized);
      syncBrowserUrlForProject(normalized.id);
      await saveProjectToStore(normalized, {
        preserveUpdatedAt: (normalized.updatedAt || 0) === 0,
      });
      await refreshProjectsList();
      if (activeCloudUser && !options?.skipFlushCurrent && (normalized.updatedAt || 0) > 0) {
        void pushSingleProjectToCloud(normalized).catch(() => {});
      }
    },
    [refreshProjectsList, resetHistory, syncKitForLoadedProject]
  );

  const {
    cloudUser,
    isCloudSyncing,
    cloudSyncMeta,
    cloudSyncError,
    runCloudWorkspaceSync,
    handleCloudSignIn,
    handleCloudSignOut,
  } = useCloudSyncController({
    isLoaded,
    projectRef,
    hasLocalMutationRef,
    switchToProject,
    setVaultRefreshTrigger,
    setAiNotice,
  });
  cloudUserRef.current = cloudUser;

  useEffect(() => {
    if (!isLoaded) return;
    const preserveZero = (project.updatedAt || 0) === 0 && !hasLocalMutationRef.current;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void saveProjectToStore(project, { preserveUpdatedAt: preserveZero }).then(() => {
        if (hasLocalMutationRef.current) {
          void syncLinkedSeriesEpisode(project);
        }
        void refreshProjectsList();
        const shouldPushCloud =
          cloudUser &&
          (hasLocalMutationRef.current ||
            project.id !== 'default-shorts-project' ||
            (project.updatedAt || 0) > 0);
        if (shouldPushCloud) {
          const toPush =
            (project.updatedAt || 0) > 0 ? project : { ...project, updatedAt: Date.now() };
          void pushSingleProjectToCloud(toPush).catch(() => {});
        }
      });
    }, 550);
    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [project, isLoaded, cloudUser, refreshProjectsList, syncLinkedSeriesEpisode]);

  useAudioDurationSync(isLoaded, project, setProject);

  const handleSplitSlideToProject = useCallback(
    async (slideIdx: number) => {
      const curr = projectRef.current;
      const sourceSlide = curr.slides[slideIdx];
      if (!sourceSlide) return;
      await flushSaveCurrentProject();
      const wsType = inferProjectWorkspaceType(curr);
      const snippet = (sourceSlide.question || '').trim().replace(/\s+/g, ' ').slice(0, 28);
      const kindLabel =
        sourceSlide.slideType === 'reminderKaraoke'
          ? `دعاء ${slideIdx + 1}`
          : isNarrativeSlideType(sourceSlide.slideType)
            ? `مشهد ${slideIdx + 1}`
            : `سؤال ${slideIdx + 1}`;
      const isolatedProject: QuizProject = {
        id: createUniqueId('proj'),
        name: snippet ? `${kindLabel}: ${snippet}` : `${curr.name} — ${kindLabel}`,
        workspaceType: wsType,
        primaryGameType: curr.primaryGameType,
        preferredAiVoice: curr.preferredAiVoice,
        slides: [deepCloneSlide(sourceSlide, true)],
        template: deepCloneValue(curr.template),
        timing: deepCloneValue(curr.timing),
        audio: deepCloneValue(curr.audio),
        updatedAt: Date.now(),
      };
      await saveProjectToStore(isolatedProject, { setAsActive: false });
      await refreshProjectsList();
      setAiNotice(
        `تم حفظ «${isolatedProject.name}» كمشروع مستقل تماماً — يمكنك فتحه والعمل عليه بمفرده من «المشاريع».`
      );
    },
    [flushSaveCurrentProject, refreshProjectsList]
  );

  const handleSplitAllSlidesToProjects = useCallback(async () => {
    const curr = projectRef.current;
    if (curr.slides.length <= 1) return 0;
    const now = Date.now();
    const wsType = inferProjectWorkspaceType(curr);
    const standaloneBatch: QuizProject[] = curr.slides.map((slide, idx) => {
      const snippet = (slide.question || '').trim().replace(/\s+/g, ' ').slice(0, 26);
      const kindLabel =
        slide.slideType === 'reminderKaraoke'
          ? `دعاء ${idx + 1}`
          : isNarrativeSlideType(slide.slideType)
            ? `مشهد ${idx + 1}`
            : `سؤال ${idx + 1}`;
      return {
        id: createUniqueId('proj'),
        name: snippet ? `${kindLabel}: ${snippet}` : `${curr.name} — ${kindLabel}`,
        workspaceType: wsType,
        primaryGameType: curr.primaryGameType,
        preferredAiVoice: curr.preferredAiVoice,
        slides: [deepCloneSlide(slide, true)],
        template: deepCloneValue(curr.template),
        timing: deepCloneValue(curr.timing),
        audio: deepCloneValue(curr.audio),
        updatedAt: now + idx,
      };
    });
    await saveProjectsToLibraryBatch(standaloneBatch);
    await refreshProjectsList();
    return standaloneBatch.length;
  }, [refreshProjectsList]);

  const handleCreateBlankProject = useCallback(
    async (customName?: string) => {
      triggerHaptic('medium');
      const current = projectRef.current;
      const wsType = inferProjectWorkspaceType(current);
      const gameSlideType =
        wsType === 'viralTrends'
          ? current.primaryGameType ?? current.slides[0]?.slideType
          : undefined;
      const meta = WORKSPACE_TYPES.find((w) => w.id === wsType) ?? WORKSPACE_TYPES[0];
      const existing = await listProjectsFromStore();
      const sameWsCount = existing.filter((p) => (p.workspaceType ?? 'quiz4') === wsType).length;
      const fresh = createWorkspaceProject(
        wsType,
        customName?.trim() ? customName.trim() : `${meta.shortLabel} ${sameWsCount + 1}`,
        true,
        gameSlideType
      );
      const boundKit = await getBoundBrandKitForWorkspace(wsType);
      if (boundKit) {
        fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
        if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
          fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
        }
      } else if (wsType !== 'reminder' && wsType !== 'math') {
        const customDef = await getDefaultCustomPreset();
        if (customDef) {
          fresh.template = {
            ...DEFAULT_TEMPLATE,
            ...customDef.template,
          };
          if (customDef.timing) {
            fresh.timing = { ...customDef.timing };
          }
          if (customDef.audio) {
            fresh.audio = cloneAudioSettings(customDef.audio);
          }
        }
      }
      await switchToProject(fresh, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم فتح مشروع جديد مستقل داخل قسم «${meta.shortLabel}» (${fresh.name}) ✓`,
      });
    },
    [switchToProject]
  );

  const handleStartFormatProject = useCallback(
    async (slideType: SlideType, projectTitle: string) => {
      triggerHaptic('medium');
      const fresh = ensureStoryDataOnProject(createDefaultProject());
      const firstSlide = createStarterSlideForType(slideType, 1);
      const nextProj: QuizProject = {
        ...fresh,
        studioMode: 'quiz',
        id: createUniqueId('proj'),
        name: `${projectTitle} · ${new Date().toLocaleDateString('ar')}`,
        slides: [firstSlide],
        template:
          slideType === 'storyScene'
            ? { ...fresh.template, showBadge: true }
            : fresh.template,
        updatedAt: Date.now(),
      };
      await switchToProject(nextProj, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم إنشاء مشروع «${projectTitle}» ✓`,
      });
    },
    [switchToProject]
  );

  const handleSelectWorkspace = useCallback(
    async (wsType: ProjectWorkspaceType) => {
      triggerHaptic('selection');
      setIsWorkspaceDrawerOpen(false);
      const currentWs = inferProjectWorkspaceType(projectRef.current);
      if (currentWs === wsType) return;

      const meta = WORKSPACE_TYPES.find((w) => w.id === wsType) ?? WORKSPACE_TYPES[0];
      const lastWsId = await getLastActiveProjectIdForWorkspace(wsType);
      if (lastWsId) {
        const lastLoaded = await loadProjectById(lastWsId);
        if (lastLoaded && inferProjectWorkspaceType(lastLoaded) === wsType) {
          await switchToProject(lastLoaded, {
            goToSlidesTab: true,
            notice: `تم الانتقال إلى مساحة عمل «${meta.label}» ✓`,
          });
          return;
        }
      }

      const existing = await listProjectsFromStore();
      const match = existing.find((p) => (p.workspaceType ?? 'quiz4') === wsType);
      if (match) {
        const loaded = await loadProjectById(match.id);
        if (loaded) {
          await switchToProject(loaded, {
            goToSlidesTab: true,
            notice: `تم الانتقال إلى مساحة عمل «${meta.label}» ✓`,
          });
          return;
        }
      }

      const fresh = createWorkspaceProject(wsType);
      const boundKit = await getBoundBrandKitForWorkspace(wsType);
      if (boundKit) {
        fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
        if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
          fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
        }
      }
      await switchToProject(fresh, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم فتح مساحة عمل جديدة: «${meta.label}» ✓`,
      });
    },
    [switchToProject]
  );

  const handleCreateProjectInWorkspace = useCallback(
    async (wsType: ProjectWorkspaceType) => {
      triggerHaptic('medium');
      setIsWorkspaceDrawerOpen(false);
      const meta = WORKSPACE_TYPES.find((w) => w.id === wsType) ?? WORKSPACE_TYPES[0];
      const existing = await listProjectsFromStore();
      const count = existing.filter((p) => (p.workspaceType ?? 'quiz4') === wsType).length;
      const fresh = createWorkspaceProject(wsType, `${meta.shortLabel} ${count + 1}`);
      const boundKit = await getBoundBrandKitForWorkspace(wsType);
      if (boundKit) {
        fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
        if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
          fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
        }
      }
      await switchToProject(fresh, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم إنشاء مشروع جديد في «${meta.shortLabel}»: ${fresh.name} ✓`,
      });
    },
    [switchToProject]
  );

  const handleSelectGameChallenge = useCallback(
    async (slideType: SlideType) => {
      triggerHaptic('selection');
      setIsWorkspaceDrawerOpen(false);
      const gameMeta = VIRAL_GAME_OPTIONS.find((g) => g.id === slideType);
      const label = gameMeta?.label || 'ألعاب وتحديات';

      const current = projectRef.current;
      const currentWs = inferProjectWorkspaceType(current);
      const currentPrimary = current.primaryGameType ?? current.slides[activeSlideIndex]?.slideType ?? current.slides[0]?.slideType;
      if (currentWs === 'viralTrends' && currentPrimary === slideType) {
        setActiveTab('slides');
        return;
      }

      const lastGameId = await getLastActiveProjectIdForWorkspace('viralTrends', slideType);
      if (lastGameId) {
        const lastLoaded = await loadProjectById(lastGameId);
        if (
          lastLoaded &&
          inferProjectWorkspaceType(lastLoaded) === 'viralTrends' &&
          (lastLoaded.primaryGameType ?? lastLoaded.slides[0]?.slideType) === slideType
        ) {
          await switchToProject(lastLoaded, {
            goToSlidesTab: true,
            notice: `تم فتح قسم «${label}» ✓`,
          });
          return;
        }
      }

      const existing = await listProjectsFromStore();
      const match = existing.find(
        (p) => (p.workspaceType ?? 'quiz4') === 'viralTrends' && p.primarySlideType === slideType
      );
      if (match) {
        const loaded = await loadProjectById(match.id);
        if (loaded) {
          await switchToProject(loaded, {
            goToSlidesTab: true,
            notice: `تم فتح قسم «${label}» ✓`,
          });
          return;
        }
      }

      const fresh = createWorkspaceProject('viralTrends', undefined, false, slideType);
      const boundKit = await getBoundBrandKitForWorkspace('viralTrends');
      if (boundKit) {
        fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
        if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
          fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
        }
      }
      await switchToProject(fresh, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم فتح تحدي جديد: «${label}» ✓`,
      });
    },
    [activeSlideIndex, switchToProject]
  );

  const handleCreateGameChallenge = useCallback(
    async (slideType: SlideType) => {
      triggerHaptic('medium');
      setIsWorkspaceDrawerOpen(false);
      const gameMeta = VIRAL_GAME_OPTIONS.find((g) => g.id === slideType);
      const baseTitle = gameMeta?.projectTitle || 'ألعاب وتحديات';
      const existing = await listProjectsFromStore();
      const count = existing.filter(
        (p) => (p.workspaceType ?? 'quiz4') === 'viralTrends' && p.primarySlideType === slideType
      ).length;
      const fresh = createWorkspaceProject(
        'viralTrends',
        count > 0 ? `${baseTitle} ${count + 1}` : baseTitle,
        false,
        slideType
      );
      const boundKit = await getBoundBrandKitForWorkspace('viralTrends');
      if (boundKit) {
        fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
        if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
          fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
        }
      }
      await switchToProject(fresh, {
        goToSlidesTab: true,
        markMutated: true,
        notice: `تم إنشاء مشروع جديد: «${fresh.name}» ✓`,
      });
    },
    [switchToProject]
  );

  const handleSelectProjectById = useCallback(
    async (projectId: string) => {
      setIsWorkspaceDrawerOpen(false);
      if (projectId === projectRef.current.id) return;
      const loaded = await loadProjectById(projectId);
      if (!loaded) return;
      triggerHaptic('selection');
      await switchToProject(loaded, {
        goToSlidesTab: true,
      });
    },
    [switchToProject]
  );

  const handleDeleteProjectById = useCallback(
    async (projectId: string) => {
      triggerHaptic('medium');
      const existing = await listProjectsFromStore();
      const current = projectRef.current;
      const currentWs = inferProjectWorkspaceType(current);

      if (projectId === current.id) {
        const nextSameWs = existing.find(
          (p) => p.id !== projectId && (p.workspaceType ?? 'quiz4') === currentWs
        );
        if (nextSameWs) {
          const loaded = await loadProjectById(nextSameWs.id);
          if (loaded) {
            await switchToProject(loaded, { skipFlushCurrent: true });
          }
        } else {
          const fresh = createWorkspaceProject(currentWs);
          await switchToProject(fresh, { skipFlushCurrent: true, markMutated: true });
        }
      }

      await deleteProjectFromStore(projectId);
      if (cloudUser) {
        void deleteCloudProject(projectId).catch(() => {});
      }
      await refreshProjectsList();
    },
    [cloudUser, refreshProjectsList, switchToProject]
  );

  const isStoryStudio = project.studioMode === 'storyStudio';
  const storyCharacters =
    project.storyCharacters && project.storyCharacters.length > 0
      ? project.storyCharacters
      : BUILTIN_3D_CHARACTERS;
  const storyScenes =
    project.storyScenes && project.storyScenes.length > 0
      ? project.storyScenes
      : createDefaultStoryScenes();
  const storySettings = project.storySettings ?? DEFAULT_STORY_CINEMA_SETTINGS;
  const safeStorySceneIndex = Math.max(0, Math.min(storyScenes.length - 1, activeStorySceneIndex));

  useEffect(() => {
    setActiveStorySceneIndex((idx) => Math.max(0, Math.min(storyScenes.length - 1, idx)));
  }, [storyScenes.length]);

  const totalDuration = getProjectTotalDuration(project);
  const canvasDims = getCanvasDimensions(project.template);

  const switchStudioMode = useCallback(
    (targetMode: StudioMode, targetStoryTab?: StoryTab) => {
      triggerHaptic('selection');
      updateProject((prev) => {
        const ensured = targetMode === 'storyStudio' ? ensureStoryDataOnProject(prev) : prev;
        return {
          ...ensured,
          studioMode: targetMode,
        };
      }, true);
      if (targetMode === 'storyStudio') {
        setStoryTab(targetStoryTab ?? 'scenes');
      }
      setAiNotice(null);
    },
    [updateProject]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      __pendingAndroidSharedText?: string;
      __onAndroidSharedText?: (text: string) => void;
    };
    const handleIncomingSharedText = (rawText: string) => {
      const clean = (rawText || '').trim();
      if (!clean) return;
      triggerHaptic('medium');
      if (projectRef.current.studioMode === 'storyStudio') {
        switchStudioMode('quiz');
      }
      setSharedIntentText({ id: Date.now(), text: clean });
      setActiveTab('ai');
      setAiNotice('تم استلام النص المشارك من الهاتف في المخرج الذكي — جاهز للتحويل إلى فيديو ✓');
    };
    win.__onAndroidSharedText = handleIncomingSharedText;
    if (typeof win.__pendingAndroidSharedText === 'string' && win.__pendingAndroidSharedText.trim()) {
      const pending = win.__pendingAndroidSharedText;
      win.__pendingAndroidSharedText = '';
      handleIncomingSharedText(pending);
    }
    return () => {
      if (win.__onAndroidSharedText === handleIncomingSharedText) {
        delete win.__onAndroidSharedText;
      }
    };
  }, [switchStudioMode]);

  const handleAddStoryScene = useCallback(() => {
    updateProject((prev) => {
      const base = ensureStoryDataOnProject(prev);
      const currentScenes = base.storyScenes ?? [];
      const nextNum = currentScenes.length + 1;
      const fallbackCharId = (base.storyCharacters?.[0] || BUILTIN_3D_CHARACTERS[0]).id;
      const prevScene = currentScenes[currentScenes.length - 1];
      const newScene: StoryScene = {
        id: `story-scene-${Date.now()}`,
        title: `المشهد ${nextNum}`,
        locationId: prevScene?.locationId || 'loc_ancient_souq',
        cameraMotion: prevScene?.cameraMotion || 'zoomIn',
        atmosphere: prevScene?.atmosphere || 'goldenDust',
        sceneBannerText: '',
        characterIds:
          prevScene?.characterIds?.length ? [...prevScene.characterIds] : [fallbackCharId],
        lines: [
          {
            id: `line-${Date.now()}-0`,
            speakerId: prevScene?.characterIds?.[0] || fallbackCharId,
            text: 'اكتب سطر الحوار الأول في هذا المشهد...',
            position: 'center',
            expression: 'calm',
            durationSec: 3.5,
          },
        ],
      };
      const nextScenes = [...currentScenes, newScene];
      setActiveStorySceneIndex(nextScenes.length - 1);
      return { ...base, storyScenes: nextScenes };
    }, true);
  }, [updateProject]);

  const handleDuplicateStoryScene = useCallback(
    (idx: number) => {
      updateProject((prev) => {
        const base = ensureStoryDataOnProject(prev);
        const currentScenes = base.storyScenes ?? [];
        const src = currentScenes[idx];
        if (!src) return prev;
        const copy: StoryScene = {
          ...src,
          id: `story-scene-${Date.now()}`,
          title: `${src.title} (نسخة)`,
          characterIds: [...src.characterIds],
          lines: src.lines.map((l, li) => ({ ...l, id: `line-${Date.now()}-${li}` })),
        };
        const nextScenes = [
          ...currentScenes.slice(0, idx + 1),
          copy,
          ...currentScenes.slice(idx + 1),
        ];
        setActiveStorySceneIndex(idx + 1);
        return { ...base, storyScenes: nextScenes };
      }, true);
    },
    [updateProject]
  );

  const handleDeleteStoryScene = useCallback(
    (idx: number) => {
      updateProject((prev) => {
        const base = ensureStoryDataOnProject(prev);
        const currentScenes = base.storyScenes ?? [];
        if (currentScenes.length <= 1) return prev;
        const nextScenes = currentScenes.filter((_, i) => i !== idx);
        setActiveStorySceneIndex((curr) => Math.min(curr, nextScenes.length - 1));
        return { ...base, storyScenes: nextScenes };
      }, true);
    },
    [updateProject]
  );

  const handleUpdateSlide = useCallback(
    (idx: number, updated: QuestionSlide) => {
      updateProject((prev) => {
        const nextSlides = [...prev.slides];
        nextSlides[idx] = updated;
        return { ...prev, slides: nextSlides };
      });
    },
    [updateProject]
  );

  const handleAddSlide = useCallback(
    (slideType?: SlideType) => {
      updateProject((prev) => {
        const wsType = inferProjectWorkspaceType(prev);
        const nextNum = prev.slides.length + 1;
        const preferredSlideType =
          slideType ??
          (wsType === 'viralTrends'
            ? prev.slides[activeSlideIndex]?.slideType ?? prev.slides[0]?.slideType
            : undefined);
        const newSlide = slideType
          ? createStarterSlideForType(slideType, nextNum)
          : createStarterSlideForWorkspace(wsType, nextNum, false, preferredSlideType);
        const nextSlides = [...prev.slides, newSlide];
        setActiveSlideIndex(nextSlides.length - 1);
        return { ...prev, slides: nextSlides };
      }, true);
    },
    [activeSlideIndex, updateProject]
  );

  const handleDuplicateSlide = useCallback(
    (idx: number) => {
      updateProject((prev) => {
        const source = prev.slides[idx];
        if (!source) return prev;
        const copy = deepCloneSlide(source, true);
        const nextSlides = [
          ...prev.slides.slice(0, idx + 1),
          copy,
          ...prev.slides.slice(idx + 1),
        ];
        setActiveSlideIndex(idx + 1);
        return { ...prev, slides: nextSlides };
      }, true);
    },
    [updateProject]
  );

  const handleDeleteSlide = useCallback(
    (idx: number) => {
      updateProject((prev) => {
        if (prev.slides.length <= 1) return prev;
        const nextSlides = prev.slides.filter((_, i) => i !== idx);
        setActiveSlideIndex((curr) => Math.min(curr, nextSlides.length - 1));
        return { ...prev, slides: nextSlides };
      }, true);
    },
    [updateProject]
  );

  const handleReorderSlide = useCallback(
    (fromIdx: number, toIdx: number) => {
      updateProject((prev) => {
        if (
          fromIdx === toIdx ||
          fromIdx < 0 ||
          toIdx < 0 ||
          fromIdx >= prev.slides.length ||
          toIdx >= prev.slides.length
        ) {
          return prev;
        }
        const nextSlides = [...prev.slides];
        const [moved] = nextSlides.splice(fromIdx, 1);
        nextSlides.splice(toIdx, 0, moved);
        setActiveSlideIndex(toIdx);
        return { ...prev, slides: nextSlides };
      }, true);
    },
    [updateProject]
  );

  const handleUpdateAllSlides = useCallback(
    (updater: (slides: QuestionSlide[]) => QuestionSlide[]) => {
      updateProject((prev) => ({ ...prev, slides: updater(prev.slides) }), true);
    },
    [updateProject]
  );

  const handleCycleChannelTheme = useCallback(() => {
    triggerHaptic('selection');
    updateProject((prev) => {
      const currentIdx = STUDIO_THEME_ORDER.indexOf(prev.template.presetId);
      const nextId =
        STUDIO_THEME_ORDER[(currentIdx + 1) % STUDIO_THEME_ORDER.length];
      const mode = prev.template.themeApplyMode || 'bgOnly';
      return {
        ...prev,
        template:
          mode === 'full'
            ? applyStudioThemePreset(prev.template, nextId)
            : applyThemeBackgroundOnly(prev.template, nextId),
      };
    }, true);
  }, [updateProject]);

  const handleToggleAspectRatio = useCallback(() => {
    triggerHaptic('light');
    updateProject(
      (prev) => {
        const cur = prev.template.aspectRatio;
        const next = cur === '9:16' ? '16:9' : cur === '16:9' ? '1:1' : '9:16';
        return {
          ...prev,
          template: {
            ...prev.template,
            aspectRatio: next,
          },
        };
      },
      true
    );
  }, [updateProject]);

  const allNavTabs: { id: StudioTab; label: string; simple?: boolean }[] = [
    { id: 'slides', label: 'المشاهد', simple: true },
    { id: 'layers', label: 'الطبقات', simple: true },
    { id: 'ai', label: 'توليد ذكي', simple: true },
    ...(activeWorkspaceType !== 'reminder'
      ? [{ id: 'avatar' as const, label: 'الأفاتار' }]
      : []),
    { id: 'template', label: 'القالب', simple: true },
    { id: 'audio', label: 'الأصوات' },
    { id: 'import', label: 'استيراد' },
    { id: 'youtube', label: 'يوتيوب', simple: true },
  ];
  const navTabs = studioUiMode === 'simple' ? allNavTabs.filter((t) => t.simple) : allNavTabs;

  const storyNavTabs: { id: StoryTab; label: string; shortLabel: string; icon: typeof Clapperboard }[] = [
    { id: 'scenes', label: 'المشاهد والحوارات', shortLabel: 'المشاهد', icon: Clapperboard },
    { id: 'storyCast', label: 'الشخصيات 3D', shortLabel: 'الشخصيات', icon: Users },
    { id: 'storyLocations', label: 'الأماكن 3D', shortLabel: 'الأماكن', icon: MapPin },
    { id: 'storyAi', label: 'مؤلف AI', shortLabel: 'مؤلف AI', icon: Sparkles },
    { id: 'storyLook', label: 'الإخراج والموسيقى', shortLabel: 'الإخراج', icon: Palette },
    { id: 'youtube', label: 'يوتيوب', shortLabel: 'يوتيوب', icon: Youtube },
  ];

  if (showApkWebBridge) {
    return (
      <ApkWebLoginBridge
        onStayInWeb={() => {
          setShowApkWebBridge(false);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('apk_login');
            window.history.replaceState({}, '', url.toString());
          }
        }}
      />
    );
  }

  if (isLocked) {
    return (
      <Suspense fallback={<LockScreenFallback />}>
        <AppLockScreen onUnlock={() => setIsLocked(false)} />
      </Suspense>
    );
  }

  return (
    <div className="h-[100dvh] lg:h-screen flex flex-col bg-[var(--page)] text-[var(--ptxt)] overflow-hidden">
      {/* Top Bar Contract: 3 zones separated by gap-6 */}
      <header className="flex items-center justify-between gap-2 lg:gap-6 px-3 lg:px-5 h-13 lg:h-15 border-b border-[var(--pline)] bg-[var(--panel)] shrink-0">
        {/* Zone 1: On-Demand Drawer Toggle + Hub Back Link + Title + Workspace Scope */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setIsWorkspaceDrawerOpen(true);
            }}
            aria-label="فتح قائمة الأقسام والمشاريع"
            title="التنقل السريع بين الأقسام والمشاريع"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[var(--pline)] bg-[var(--surface)] hover:border-[#00B050]/70 text-xs font-bold text-[var(--ptxt)] transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
            <span className="hidden xl:inline">الأقسام</span>
          </button>
          {onBackToStudio && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void flushSaveCurrentProject().finally(() => {
                  onBackToStudio();
                });
              }}
              aria-label={returnLabel || 'العودة إلى البوابة الرئيسية'}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[var(--pline)] bg-[var(--surface)] hover:border-[#00B050]/70 text-[11px] sm:text-xs font-bold text-[var(--ptxt)] transition-colors cursor-pointer shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5 text-[#00B050]" />
              <span>{returnLabel || 'البوابة'}</span>
            </button>
          )}
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[var(--ptxt)] whitespace-nowrap shrink-0"
          >
            كويز فورج برو
          </a>
          <span className={`hidden sm:inline text-xs font-bold truncate whitespace-nowrap max-w-[190px] ${
            isStoryStudio ? 'text-amber-400' : 'text-[#00B050] dark:text-[#6ee7b7]'
          }`}>
            · {isStoryStudio ? 'وضع القصة 3D' : activeGameMeta ? activeGameMeta.shortLabel : activeWorkspaceMeta.shortLabel}
          </span>
        </div>

        {/* Zone 2: Single-line navigation links (Desktop / Tablet) */}
        <nav className="hidden md:flex items-center gap-3 lg:gap-4 text-xs lg:text-sm font-semibold text-[var(--pmuted)] overflow-x-auto">
          {isStoryStudio
            ? storyNavTabs.map((tab) => {
                const active = storyTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onMouseEnter={() => preloadStoryTab(tab.id)}
                    onFocus={() => preloadStoryTab(tab.id)}
                    onClick={() => {
                      triggerHaptic('selection');
                      setStoryTab(tab.id);
                    }}
                    className={`relative py-4 lg:py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-amber-400 font-bold' : 'hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span className="absolute bottom-0 inset-x-0 h-0.5 bg-amber-400 rounded-full" />
                    )}
                  </button>
                );
              })
            : navTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onMouseEnter={() => preloadStudioTab(tab.id)}
                    onFocus={() => preloadStudioTab(tab.id)}
                    onClick={() => navigateToTab(tab.id)}
                    className={`relative py-4 lg:py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-[var(--ptxt)] font-bold' : 'hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span className="absolute bottom-0 inset-x-0 h-0.5 bg-[#00B050] rounded-full" />
                    )}
                  </button>
                );
              })}
        </nav>

        {/* Zone 3: 1 Primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onMouseEnter={() => void loadExportVideoModal()}
            onFocus={() => void loadExportVideoModal()}
            onClick={() => {
              triggerHaptic('medium');
              try {
                soundEngine.getContext();
              } catch {
                // ignore
              }
              setIsExportOpen(true);
            }}
            className="flex items-center gap-1.5 lg:gap-2 px-3 lg:px-4 py-1.5 lg:py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs lg:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Film className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>تصدير الفيديو</span>
          </button>
        </div>
      </header>

      {/* Main Studio Workspace: Clean Single-Project Editor + Live Stage (Drawer on-demand) */}
      <main
        className={`flex-1 flex flex-col ${
          uiPrefs.stageSide === 'right'
            ? 'lg:grid lg:grid-cols-[1fr_440px]'
            : 'lg:grid lg:grid-cols-[440px_1fr]'
        } min-h-0 overflow-hidden`}
      >
        <WorkspaceSidebar
          activeWorkspaceType={activeWorkspaceType}
          activeSlideType={project.primaryGameType ?? project.slides[activeSlideIndex]?.slideType}
          activeProjectId={project.id}
          projects={projectsList}
          mobileOpen={isWorkspaceDrawerOpen}
          onCloseMobile={() => setIsWorkspaceDrawerOpen(false)}
          onSelectWorkspace={(ws) => void handleSelectWorkspace(ws)}
          onCreateProjectInWorkspace={(ws) => void handleCreateProjectInWorkspace(ws)}
          onSelectGameChallenge={(st) => void handleSelectGameChallenge(st)}
          onCreateGameChallenge={(st) => void handleCreateGameChallenge(st)}
          onSelectProjectId={(id) => void handleSelectProjectById(id)}
          onDeleteProjectId={(id) => void handleDeleteProjectById(id)}
          onOpenAllProjectsModal={() => setIsProjectsOpen(true)}
          onOpenBatchExport={() => setIsBatchExportOpen(true)}
          onOpenCalendar={() => setIsCalendarOpen(true)}
          onOpenSeriesStudio={onOpenSeriesStudio}
        />

        {/* Active Editor Panel (Bottom scrollable half on Mobile, Center column on RTL Desktop) */}
        <aside
          className={`order-2 ${
            uiPrefs.stageSide === 'right' ? 'lg:order-2 lg:border-r' : 'lg:order-1 lg:border-l'
          } ${
            mobileStageMode === 'expanded' ? 'hidden lg:flex' : 'flex flex-1 min-h-0'
          } flex-col bg-[var(--panel)] border-t lg:border-t-0 border-[var(--pline)] min-h-0`}
        >
          {/* Unboxed workspace metadata strip + Mode Switcher + Undo/Redo + Projects + Consolidated Tools Menu */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 sm:px-3.5 sm:py-2 lg:px-4 lg:py-2 border-b border-[var(--pline)] text-[11px] lg:text-xs text-[var(--pmuted)] shrink-0">
            <div className="flex items-center gap-1 sm:gap-1.5 truncate min-w-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setIsProjectsOpen(true);
                }}
                title="فتح مكتبة المشاريع والفصل"
                className="font-bold text-[var(--ptxt)] hover:text-[#00B050] truncate max-w-[115px] sm:max-w-[155px] cursor-pointer transition-colors"
              >
                {isStoryStudio ? project.storyTitle || project.name : project.name}
              </button>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">
                {isStoryStudio
                  ? `${storyScenes.length} مشاهد`
                  : `${project.slides.length} ${
                      activeWorkspaceType === 'reminder'
                        ? 'دعاء'
                        : activeWorkspaceType === 'stickman' || activeWorkspaceType === 'narrative'
                          ? 'مشهد'
                          : 'أسئلة'
                    }`}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="font-mono-nums hidden sm:inline">
                {canvasDims.width}×{canvasDims.height}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums shrink-0">{totalDuration.toFixed(1)} ث</span>
            </div>

            <div className="flex items-center flex-wrap gap-1 shrink-0">
              {/* Studio Mode Switcher: Quiz vs Story Studio 3D */}
              <div
                className="flex items-center border border-[var(--pline)] rounded-lg bg-[var(--surface)] p-0.5 shrink-0"
                title="التبديل بين استوديو المسابقات واستوديو القصة 3D"
              >
                <button
                  type="button"
                  onClick={() => switchStudioMode('quiz')}
                  className={`h-6 px-2 rounded-md text-[10px] font-extrabold transition-colors cursor-pointer ${
                    !isStoryStudio
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  مسابقات
                </button>
                <button
                  type="button"
                  onClick={() => switchStudioMode('storyStudio')}
                  className={`flex items-center gap-1 h-6 px-2 rounded-md text-[10px] font-extrabold transition-colors cursor-pointer ${
                    isStoryStudio
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  <Clapperboard className="w-3 h-3 shrink-0" />
                  <span>قصة 3D</span>
                </button>
              </div>

              {!isStoryStudio && (
                /* Simple vs Pro Workspace Mode Pill */
                <div
                  className="flex items-center border border-[var(--pline)] rounded-lg bg-[var(--surface)] p-0.5 shrink-0"
                  title="تبديل بين الوضع البسيط السريع والوضع المتقدم الكامل"
                >
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setStudioUiMode('simple');
                      if (activeTab === 'avatar' || activeTab === 'audio' || activeTab === 'import') {
                        setActiveTab('slides');
                      }
                    }}
                    className={`h-6 px-2 rounded-md text-[10px] font-extrabold transition-colors cursor-pointer ${
                      studioUiMode === 'simple'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    بسيط
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setStudioUiMode('pro');
                    }}
                    className={`h-6 px-2 rounded-md text-[10px] font-extrabold transition-colors cursor-pointer ${
                      studioUiMode === 'pro'
                        ? 'bg-[var(--gold)] text-black'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    متقدم
                  </button>
                </div>
              )}

              <div className="flex items-center border border-[var(--pline)] rounded-lg bg-[var(--surface)] overflow-hidden">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="تراجع (Ctrl+Z)"
                  className="h-7 px-1.5 text-[var(--ptxt)] disabled:opacity-30 hover:text-[#00B050] cursor-pointer disabled:cursor-default"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="إعادة (Ctrl+Y)"
                  className="h-7 px-1.5 text-[var(--ptxt)] disabled:opacity-30 hover:text-[#00B050] border-r border-[var(--pline)] cursor-pointer disabled:cursor-default"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onMouseEnter={() => void loadQuestionBankVaultModal()}
                onFocus={() => void loadQuestionBankVaultModal()}
                onClick={() => {
                  triggerHaptic('medium');
                  setIsVaultOpen(true);
                }}
                title="مكتبة الذاكرة الكبرى للأسئلة والمجلدات"
                className="flex items-center gap-1 h-7 px-1.5 sm:px-2 rounded-lg bg-[#00B050]/12 border border-[#00B050]/45 hover:border-[#00B050] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer whitespace-nowrap"
              >
                <Brain className="w-3.5 h-3.5 shrink-0" />
                <span>الذاكرة</span>
                {vaultTotalCount > 0 && (
                  <span className="px-1 sm:px-1.5 py-0.2 rounded-full bg-[#00B050] text-white text-[10px] font-extrabold leading-tight font-mono-nums">
                    {vaultTotalCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleCreateBlankProject()}
                title="بدء مشروع جديد مستقل دون التأثير على المشروع الحالي"
                className="flex items-center gap-1 h-7 px-1.5 sm:px-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>جديد</span>
              </button>

              <button
                type="button"
                onMouseEnter={() => void loadProjectsModal()}
                onFocus={() => void loadProjectsModal()}
                onClick={() => {
                  triggerHaptic('light');
                  setIsProjectsOpen(true);
                }}
                title="مكتبة المشاريع المحفوظة والحفظ السحابي"
                className="flex items-center gap-1 h-7 px-1.5 sm:px-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">المشاريع</span>
              </button>

              <div className="relative" ref={toolsMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setIsToolsMenuOpen((v) => !v);
                  }}
                  title="الأدوات والربط السحابي والراوي AI والمظهر"
                  className={`flex items-center gap-1 h-7 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isToolsMenuOpen
                      ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>الأدوات</span>
                  {(cloudUser || project.template.aiPresenter?.enabled) && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00B050] shrink-0" />
                  )}
                </button>

                {isToolsMenuOpen && (
                  <div className="absolute left-0 top-9 z-40 w-64 p-1.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)] shadow-xl flex flex-col gap-0.5 max-h-[75dvh] overflow-y-auto">
                    <button
                      type="button"
                      onMouseEnter={() => void loadQuickStartModal()}
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsQuickStartOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>البدء السريع (اختيار نوع الفيديو)</span>
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => void loadStudioAppearanceModal()}
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsAppearanceOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>مظهر وتخطيط الواجهة والشريط</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        if (cloudUser) {
                          setIsProjectsOpen(true);
                        } else {
                          void handleCloudSignIn();
                        }
                      }}
                      className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Cloud className={`w-3.5 h-3.5 shrink-0 ${cloudUser ? 'text-[#00B050]' : 'text-[var(--gold)]'} ${isCloudSyncing ? 'animate-pulse' : ''}`} />
                        <span className="truncate">
                          {cloudUser ? `سحابي: ${cloudUser.email?.split('@')[0] || 'متصل'}` : 'ربط الإيميل والمزامنة'}
                        </span>
                      </span>
                      {cloudUser && <span className="w-2 h-2 rounded-full bg-[#00B050] shrink-0" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsAiPresenterOpen(true);
                      }}
                      className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Video className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                        <span>الراوي الذكي – AI Presenter</span>
                      </span>
                      {(project.template.aiPresenter?.enabled || aiPresenterConfigured) && (
                        <span className={`w-2 h-2 rounded-full ${project.template.aiPresenter?.enabled ? 'bg-[#00B050]' : 'bg-[var(--gold)]'}`} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsThumbStudioOpen(true);
                      }}
                      className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <ImageIcon className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
                        <span>استوديو الغلاف (Thumbnail)</span>
                      </span>
                      {customThumbnailPreviewUrl && (
                        <span className="w-2 h-2 rounded-full bg-[#00B050]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsBrandKitModalOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Crown className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
                      <span>هويات القنوات السريعة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsCalendarOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Calendar className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>تقويم النشر وجدولة الحلقات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsTranslateVideoOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>استنساخ الفيديو بلغة عالمية</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        void handleLaunchInteractiveChallengeFromTools();
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Gamepad2 className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>معاينة التحدي التفاعلي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsBatchExportOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <UploadCloud className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>تصدير وجدولة عدة مشاريع</span>
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => void loadMobileToolsModal()}
                      onClick={() => {
                        triggerHaptic('light');
                        setIsToolsMenuOpen(false);
                        setIsMobileToolsOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-bold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>أدوات APK والتحديثات والسجل</span>
                    </button>
                    <PWAInstallButton
                      variant="menuItem"
                      onAction={() => setIsToolsMenuOpen(false)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setIsToolsMenuOpen(false);
                        setIsLockModalOpen(true);
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-xs font-semibold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span>قفل الخصوصية</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !hapticsEnabled;
                        setHapticsEnabled(next);
                        setHapticsEnabledState(next);
                        if (next) triggerHaptic('selection');
                      }}
                      className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-lg text-xs font-semibold text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Smartphone className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                        <span>اهتزاز لمسي للأزرار</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          hapticsEnabled
                            ? 'bg-[#00B050]/20 text-[#00B050] dark:text-[#6ee7b7]'
                            : 'bg-[var(--surface)] text-[var(--pmuted)]'
                        }`}
                      >
                        {hapticsEnabled ? 'مفعّل' : 'مغلق'}
                      </span>
                    </button>

                    <div className="mt-1 pt-1.5 border-t border-[var(--pline)] px-2 pb-1">
                      <span className="block text-[10px] font-bold text-[var(--pmuted)] mb-1.5">
                        ثيم واجهة الاستوديو:
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {STUDIO_UI_THEMES.map((t) => {
                          const active = !useUiSkinOverride && studioUiTheme === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setUseUiSkinOverride(false);
                                setStudioUiTheme(t.id);
                                setIsToolsMenuOpen(false);
                              }}
                              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#00B050]/16 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                                  : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                              }`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                                style={{ backgroundColor: t.dot }}
                              />
                              <span className="truncate">{t.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div key={project.id} className="flex-1 overflow-y-auto p-3.5 lg:p-5 overscroll-contain">
            {aiNotice && (
              <div className="mb-4 flex items-start justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300 leading-relaxed">
                <span>{aiNotice}</span>
                <button
                  type="button"
                  onClick={() => setAiNotice(null)}
                  className="text-amber-300 hover:text-white font-bold px-1 cursor-pointer shrink-0"
                  aria-label="إغلاق التنبيه"
                >
                  ×
                </button>
              </div>
            )}

            <Suspense
              fallback={
                <PanelLoadingFallback
                  label={
                    isStoryStudio
                      ? storyTab === 'scenes'
                        ? 'جارٍ تحميل محرر مشاهد القصة...'
                        : storyTab === 'storyCast' || storyTab === 'storyLocations'
                          ? 'جارٍ تحميل الشخصيات والأماكن 3D...'
                          : storyTab === 'storyAi'
                            ? 'جارٍ تحميل مؤلف القصص بالذكاء...'
                            : storyTab === 'storyLook'
                              ? 'جارٍ تحميل الإخراج والموسيقى...'
                              : 'جارٍ تحميل لوحة نشر يوتيوب...'
                      : activeTab === 'slides'
                        ? 'جارٍ تحميل محرر المشاهد...'
                        : activeTab === 'layers'
                          ? 'جارٍ تحميل مدير الطبقات...'
                          : activeTab === 'ai'
                            ? 'جارٍ تحميل مولد الذكاء...'
                            : activeTab === 'avatar'
                              ? 'جارٍ تحميل تحركات الأفاتار...'
                              : activeTab === 'template'
                                ? 'جارٍ تحميل القالب والتصميم...'
                                : activeTab === 'audio'
                                  ? 'جارٍ تحميل الأصوات والتوقيت...'
                                  : activeTab === 'import'
                                    ? 'جارٍ تحميل الاستيراد السريع...'
                                    : 'جارٍ تحميل لوحة نشر يوتيوب...'
                  }
                />
              }
            >
              {isStoryStudio ? (
                <>
                  {storyTab === 'scenes' && (
                    <StoryScenesPanel
                      storyTitle={project.storyTitle || project.name}
                      scenes={storyScenes}
                      characters={storyCharacters}
                      activeSceneIndex={safeStorySceneIndex}
                      onStoryTitleChange={(storyTitle) =>
                        updateProject((prev) => ({ ...prev, storyTitle }))
                      }
                      onSelectScene={setActiveStorySceneIndex}
                      onScenesChange={(nextScenes) =>
                        updateProject((prev) => ({ ...prev, storyScenes: nextScenes }))
                      }
                      onJumpToLocations={() => setStoryTab('storyLocations')}
                    />
                  )}

                  {storyTab === 'storyCast' && (
                    <StoryCastLocationsPanel
                      initialFocus="cast"
                      characters={storyCharacters}
                      scenes={storyScenes}
                      activeSceneIndex={safeStorySceneIndex}
                      onCharactersChange={(nextChars) =>
                        updateProject((prev) => ({ ...prev, storyCharacters: nextChars }), true)
                      }
                      onScenesChange={(nextScenes) =>
                        updateProject((prev) => ({ ...prev, storyScenes: nextScenes }), true)
                      }
                    />
                  )}

                  {storyTab === 'storyLocations' && (
                    <StoryCastLocationsPanel
                      initialFocus="locations"
                      characters={storyCharacters}
                      scenes={storyScenes}
                      activeSceneIndex={safeStorySceneIndex}
                      onCharactersChange={(nextChars) =>
                        updateProject((prev) => ({ ...prev, storyCharacters: nextChars }), true)
                      }
                      onScenesChange={(nextScenes) =>
                        updateProject((prev) => ({ ...prev, storyScenes: nextScenes }), true)
                      }
                    />
                  )}

                  {storyTab === 'storyAi' && (
                    <StoryAiGeneratorPanel
                      characters={storyCharacters}
                      onApplyGeneratedStory={(payload) => {
                        updateProject((prev) => {
                          const ensured = ensureStoryDataOnProject(prev);
                          return {
                            ...ensured,
                            studioMode: 'storyStudio',
                            storyTitle: payload.storyTitle,
                            storyScenes: payload.scenes,
                            storySettings: {
                              ...(ensured.storySettings ?? DEFAULT_STORY_CINEMA_SETTINGS),
                              endMoralTitle: payload.endMoralTitle,
                              endMoralSubtitle: payload.endMoralSubtitle,
                            },
                          };
                        }, true);
                        setActiveStorySceneIndex(0);
                        setStoryTab('scenes');
                      }}
                    />
                  )}

                  {storyTab === 'storyLook' && (
                    <StoryTemplateAudioPanel
                      storySettings={storySettings}
                      template={project.template}
                      audio={project.audio}
                      timing={project.timing}
                      onStorySettingsChange={(nextStorySettings) =>
                        updateProject((prev) => ({ ...prev, storySettings: nextStorySettings }))
                      }
                      onTemplateChange={(nextTemplate) =>
                        updateProject((prev) => ({ ...prev, template: nextTemplate }))
                      }
                      onAudioChange={(nextAudio) =>
                        updateProject((prev) => ({ ...prev, audio: nextAudio }), true)
                      }
                      onTimingChange={(nextTiming) =>
                        updateProject((prev) => ({ ...prev, timing: nextTiming }))
                      }
                    />
                  )}

                  {storyTab === 'youtube' && (
                    <YouTubePublishPanel
                      project={project}
                      publishKit={publishKit}
                      tagsInput={tagsInput}
                      onUpdatePublishKit={handleUpdatePublishKit}
                      onUpdateTagsInput={handleUpdateTagsInput}
                      onResetDefaultKit={handleResetDefaultKit}
                      ytConnected={ytConnected}
                      ytChannel={ytChannel}
                      ytEmail={ytEmail}
                      ytPlaylists={ytPlaylists}
                      selectedPlaylistId={selectedPlaylistId}
                      onSelectPlaylistId={setSelectedPlaylistId}
                      ytPrivacy={ytPrivacy}
                      onChangePrivacy={setYtPrivacy}
                      ytUseSchedule={ytUseSchedule}
                      onChangeUseSchedule={setYtUseSchedule}
                      ytScheduleLocal={ytScheduleLocal}
                      onChangeScheduleLocal={setYtScheduleLocal}
                      ytAutoPostComment={ytAutoPostComment}
                      onChangeAutoPostComment={setYtAutoPostComment}
                      isConnectingYt={isConnectingYt}
                      ytAuthError={ytAuthError}
                      onConnectYouTube={() => void handleConnectYouTube()}
                      onDisconnectYouTube={() => void handleDisconnectYouTube()}
                      onOpenExport={() => {
                        try {
                          soundEngine.getContext();
                        } catch {
                          // ignore
                        }
                        setIsExportOpen(true);
                      }}
                      customThumbnailPreviewUrl={customThumbnailPreviewUrl}
                      onOpenThumbnailStudio={() => setIsThumbStudioOpen(true)}
                      onOpenCalendar={() => setIsCalendarOpen(true)}
                      onPreviewInteractiveChallenge={handleOpenInteractiveChallengeUrl}
                    />
                  )}
                </>
              ) : (
                <>
              {activeTab === 'slides' && (
                <SlidesEditorPanel
                  slides={project.slides}
                  activeIndex={activeSlideIndex}
                  workspaceType={activeWorkspaceType}
                  aiVoiceName={project.preferredAiVoice ?? 'Kore'}
                  onAiVoiceChange={(voice) =>
                    updateProject((prev) => ({ ...prev, preferredAiVoice: voice }), true)
                  }
                  template={project.template}
                  onUpdateTemplate={(nextTemplate) =>
                    updateProject((prev) => ({ ...prev, template: nextTemplate }), true)
                  }
                  timing={project.timing}
                  onUpdateTiming={(nextTiming) =>
                    updateProject((prev) => ({ ...prev, timing: nextTiming }), true)
                  }
                  onSelectSlide={setActiveSlideIndex}
                  onUpdateSlide={handleUpdateSlide}
                  onAddSlide={handleAddSlide}
                  onDuplicateSlide={handleDuplicateSlide}
                  onDeleteSlide={handleDeleteSlide}
                  onReorderSlide={handleReorderSlide}
                  onUpdateAllSlides={handleUpdateAllSlides}
                  onSplitSlideToProject={(idx) => void handleSplitSlideToProject(idx)}
                  hasAiPresenter={Boolean(project.template.aiPresenter?.enabled)}
                  onOpenAiPresenterStudio={() => setIsAiPresenterOpen(true)}
                  onSavedToVault={() => setVaultRefreshTrigger((n) => n + 1)}
                />
              )}

              {activeTab === 'layers' && (
                <LayerManagerPanel
                  projectName={project.name}
                  slideIndex={activeSlideIndex}
                  slide={project.slides[activeSlideIndex]}
                  template={project.template}
                  selectedLayerId={selectedLayerId}
                  onSelectLayer={setSelectedLayerId}
                  onUpdateTemplate={(nextTemplate, immediate = true) =>
                    updateProject((prev) => ({ ...prev, template: nextTemplate }), immediate)
                  }
                  onUpdateSlide={handleUpdateSlide}
                  onOpenTemplateTab={() => navigateToTab('template')}
                />
              )}

              {activeTab === 'ai' && (
                <AiGeneratorPanel
                  workspaceType={activeWorkspaceType}
                  activeSlideType={project.slides[activeSlideIndex]?.slideType}
                  voiceName={project.preferredAiVoice ?? 'Kore'}
                  existingQuestions={project.slides.map((s) => s.question)}
                  vaultRefreshTrigger={vaultRefreshTrigger}
                  aiPresenterConfigured={aiPresenterConfigured}
                  hasAiPresenter={Boolean(project.template.aiPresenter?.enabled)}
                  hasExistingSlides={project.slides.length > 0}
                  currentTemplate={project.template}
                  sharedIntentText={sharedIntentText}
                  onOpenAiPresenterStudio={() => setIsAiPresenterOpen(true)}
                  onOpenLargeVault={() => setIsVaultOpen(true)}
                  onVoiceChange={(voice) =>
                    updateProject((prev) => ({ ...prev, preferredAiVoice: voice }), true)
                  }
                  onApplyHookOnly={(hookPatch) => {
                    updateProject(
                      (prev) => ({
                        ...prev,
                        template: {
                          ...prev.template,
                          ...hookPatch,
                        },
                      }),
                      true
                    );
                    setActiveSlideIndex(0);
                    setActiveTab('slides');
                  }}
                  onInsertSlides={(
                    newSlides,
                    mode,
                    enableAutoSync,
                    warningMessage,
                    themePreset,
                    hookTemplatePatch,
                    timingPatch
                  ) => {
                    const targetIdx = mode === 'replace' ? 0 : project.slides.length;
                    updateProject((prev) => {
                      const updatedSlides =
                        mode === 'replace' ? newSlides : [...prev.slides, ...newSlides];
                      const themedTemplate =
                        themePreset === true || themePreset === 'math'
                          ? applyChannelThemePreset(prev.template, 'channelMath')
                          : themePreset === 'islamic'
                            ? applyStudioThemePreset(prev.template, 'islamicAndalusian')
                            : typeof themePreset === 'string'
                              ? applyStudioThemePreset(prev.template, themePreset)
                              : prev.template;
                      const nextTemplate = hookTemplatePatch
                        ? { ...themedTemplate, ...hookTemplatePatch }
                        : themedTemplate;
                      return {
                        ...prev,
                        slides: updatedSlides,
                        template: nextTemplate,
                        timing: {
                          ...prev.timing,
                          ...(timingPatch ?? {}),
                          ...(enableAutoSync ? { autoSyncWithAudio: true } : {}),
                        },
                      };
                    }, true);
                    setAiNotice(warningMessage ?? null);
                    setActiveSlideIndex(targetIdx);
                    setActiveTab('slides');
                  }}
                />
              )}

              {activeTab === 'avatar' && (
                <AvatarMotionPanel
                  template={project.template}
                  onChange={(nextTemplate, immediate = true) =>
                    updateProject((prev) => ({ ...prev, template: nextTemplate }), immediate)
                  }
                />
              )}

              {activeTab === 'template' && (
                <TemplateDesignPanel
                  template={project.template}
                  timing={project.timing}
                  audio={project.audio}
                  slides={project.slides}
                  activeProjectId={project.id}
                  workspaceType={activeWorkspaceType}
                  aiVoiceName={project.preferredAiVoice ?? 'Kore'}
                  uiMode={studioUiMode}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onChange={(nextTemplate, immediate = true) =>
                    updateProject((prev) => ({ ...prev, template: nextTemplate }), immediate)
                  }
                  onTimingChange={(nextTiming) =>
                    updateProject((prev) => ({ ...prev, timing: nextTiming }), true)
                  }
                  onAudioChange={(nextAudio) =>
                    updateProject((prev) => ({ ...prev, audio: nextAudio }), true)
                  }
                  onOpenAiPresenterStudio={() => setIsAiPresenterOpen(true)}
                  onStartRecurringEpisode={(preset) => {
                    const freshSlide: QuestionSlide = {
                      id: `slide-${Date.now()}`,
                      badgeText: 'السؤال 1',
                      question: 'اكتب سؤال الحلقة الجديدة هنا',
                      options: ['الإجابة الصحيحة', 'خيار 2', 'خيار 3', 'خيار 4'],
                      correctIndex: 0,
                      explanationText: '',
                    };
                    updateProject((prev) => {
                      const hasBg = Boolean(preset.template.customBgDataUrl);
                      const hasLogo = Boolean(preset.template.brandLogoDataUrl);
                      return {
                        ...prev,
                        slides: [freshSlide],
                        template: {
                          ...DEFAULT_TEMPLATE,
                          ...preset.template,
                          customBgDataUrl: hasBg ? preset.template.customBgDataUrl : prev.template.customBgDataUrl,
                          customBgName: hasBg ? preset.template.customBgName : prev.template.customBgName,
                          brandLogoDataUrl: hasLogo ? preset.template.brandLogoDataUrl : prev.template.brandLogoDataUrl,
                          brandLogoName: hasLogo ? preset.template.brandLogoName : prev.template.brandLogoName,
                        },
                        timing: preset.timing ? { ...preset.timing } : prev.timing,
                        audio: preset.audio ? { ...preset.audio } : prev.audio,
                      };
                    }, true);
                    setActiveSlideIndex(0);
                    setActiveTab('slides');
                    setAiNotice(`تم فتح حلقة جديدة من القالب «${preset.name}» مع الحفاظ على كامل الهوية والمقدمة والنهاية ✓`);
                  }}
                />
              )}

              {activeTab === 'audio' && (
                <AudioTimingPanel
                  audio={project.audio}
                  timing={project.timing}
                  template={project.template}
                  workspaceType={activeWorkspaceType}
                  onAudioChange={(nextAudio) =>
                    updateProject((prev) => ({ ...prev, audio: nextAudio }), true)
                  }
                  onTimingChange={(nextTiming) =>
                    updateProject((prev) => ({ ...prev, timing: nextTiming }))
                  }
                  onTemplateChange={(nextTemplate, immediate = true) =>
                    updateProject((prev) => ({ ...prev, template: nextTemplate }), immediate)
                  }
                />
              )}

              {activeTab === 'import' && (
                <BulkImportPanel
                  project={project}
                  workspaceType={activeWorkspaceType}
                  onReplaceSlides={(newSlides) => {
                    updateProject((prev) => ({ ...prev, slides: newSlides }), true);
                    setActiveSlideIndex(0);
                  }}
                  onAppendSlides={(moreSlides) => {
                    updateProject(
                      (prev) => ({
                        ...prev,
                        slides: [...prev.slides, ...moreSlides],
                      }),
                      true
                    );
                  }}
                  onImportFullProject={(loaded) => {
                    void switchToProject(loaded, {
                      goToSlidesTab: true,
                      markMutated: true,
                      notice: `تم استيراد وفتح المشروع «${loaded.name}» بنجاح ✓`,
                    });
                  }}
                  onSavedToVault={() => setVaultRefreshTrigger((n) => n + 1)}
                  onOpenVault={() => setIsVaultOpen(true)}
                />
              )}

              {activeTab === 'youtube' && (
                <YouTubePublishPanel
                  project={project}
                  publishKit={publishKit}
                  tagsInput={tagsInput}
                  onUpdatePublishKit={handleUpdatePublishKit}
                  onUpdateTagsInput={handleUpdateTagsInput}
                  onResetDefaultKit={handleResetDefaultKit}
                  ytConnected={ytConnected}
                  ytChannel={ytChannel}
                  ytEmail={ytEmail}
                  ytPlaylists={ytPlaylists}
                  selectedPlaylistId={selectedPlaylistId}
                  onSelectPlaylistId={setSelectedPlaylistId}
                  ytPrivacy={ytPrivacy}
                  onChangePrivacy={setYtPrivacy}
                  ytUseSchedule={ytUseSchedule}
                  onChangeUseSchedule={setYtUseSchedule}
                  ytScheduleLocal={ytScheduleLocal}
                  onChangeScheduleLocal={setYtScheduleLocal}
                  ytAutoPostComment={ytAutoPostComment}
                  onChangeAutoPostComment={setYtAutoPostComment}
                  isConnectingYt={isConnectingYt}
                  ytAuthError={ytAuthError}
                  onConnectYouTube={() => void handleConnectYouTube()}
                  onDisconnectYouTube={() => void handleDisconnectYouTube()}
                  onOpenExport={() => {
                    try {
                      soundEngine.getContext();
                    } catch {
                      // ignore
                    }
                    setIsExportOpen(true);
                  }}
                  customThumbnailPreviewUrl={customThumbnailPreviewUrl}
                  onOpenThumbnailStudio={() => setIsThumbStudioOpen(true)}
                  onOpenCalendar={() => setIsCalendarOpen(true)}
                  onPreviewInteractiveChallenge={handleOpenInteractiveChallengeUrl}
                />
              )}
                </>
              )}
            </Suspense>
          </div>
        </aside>

        {/* Live Stage (Docked Top on Mobile, Configurable Side on RTL Desktop + Bottom Storyboard) */}
        <section
          className={`order-1 ${
            uiPrefs.stageSide === 'right' ? 'lg:order-1' : 'lg:order-2'
          } flex flex-col items-center justify-between bg-[var(--page)] overflow-hidden ${
            mobileStageMode === 'expanded'
              ? 'flex-1 min-h-0'
              : mobileStageMode === 'collapsed'
              ? 'shrink-0 lg:flex-1 lg:min-h-0'
              : 'h-[215px] sm:h-[260px] shrink-0 lg:h-auto lg:flex-1 lg:min-h-0'
          }`}
        >
          <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-hidden">
            <Suspense fallback={<StageLoadingFallback />}>
              <ShortsPreviewStage
                key={project.id}
                slides={project.slides}
                activeSlideIndex={activeSlideIndex}
                template={project.template}
                timing={project.timing}
                audio={project.audio}
                storyProject={isStoryStudio ? project : undefined}
                activeStorySceneIndex={safeStorySceneIndex}
                onActiveStorySceneChange={setActiveStorySceneIndex}
                isExporting={isExportOpen || isBatchExportOpen || isCompilationOpen}
                mobileStageMode={mobileStageMode}
                onChangeMobileStageMode={setMobileStageMode}
                onToggleSafeGuides={() => {
                  triggerHaptic('light');
                  updateProject(
                    (prev) => ({
                      ...prev,
                      template: {
                        ...prev.template,
                        showSafeGuides: !prev.template.showSafeGuides,
                      },
                    }),
                    true
                  );
                }}
                onToggleAspectRatio={handleToggleAspectRatio}
                onCycleChannelTheme={handleCycleChannelTheme}
                onActiveSlideChange={setActiveSlideIndex}
                selectedLayerId={selectedLayerId}
                onSelectLayer={setSelectedLayerId}
                onUpdateTemplate={(nextTemplate) =>
                  updateProject((prev) => ({ ...prev, template: nextTemplate }))
                }
              />
            </Suspense>
          </div>

          {uiPrefs.showStoryboard && (
            <div className="hidden lg:flex w-full justify-center px-3 pb-2.5 shrink-0">
              <Suspense fallback={null}>
                {isStoryStudio ? (
                  <div className="w-full rounded-xl overflow-hidden border border-[var(--pline)]">
                    <StoryStoryboardBar
                      scenes={storyScenes}
                      characters={storyCharacters}
                      activeSceneIndex={safeStorySceneIndex}
                      timing={project.timing}
                      storySettings={storySettings}
                      template={project.template}
                      onSelectScene={setActiveStorySceneIndex}
                      onAddScene={handleAddStoryScene}
                      onDuplicateScene={handleDuplicateStoryScene}
                      onDeleteScene={handleDeleteStoryScene}
                    />
                  </div>
                ) : (
                  <StudioStoryboardBar
                    slides={project.slides}
                    activeSlideIndex={activeSlideIndex}
                    timing={project.timing}
                    audio={project.audio}
                    template={project.template}
                    onSelectSlide={setActiveSlideIndex}
                    onAddSlide={handleAddSlide}
                    onDuplicateSlide={handleDuplicateSlide}
                    onDeleteSlide={handleDeleteSlide}
                  />
                )}
              </Suspense>
            </div>
          )}
        </section>
      </main>

      {/* Native Phone Bottom Navigation Bar (< md / mobile) */}
      <nav
        aria-label="أقسام الاستوديو"
        className={`md:hidden ${
          isStoryStudio
            ? 'grid grid-cols-6'
            : studioUiMode === 'simple'
              ? 'grid grid-cols-5'
              : 'flex items-stretch overflow-x-auto [&>button]:flex-1 [&>button]:min-w-[46px]'
        } border-t border-[var(--pline)] bg-[var(--panel)] shrink-0 pb-[env(safe-area-inset-bottom)]`}
      >
        {isStoryStudio
          ? storyNavTabs.map((t) => {
              const Icon = t.icon;
              const active = storyTab === t.id && mobileStageMode !== 'expanded';
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setStoryTab(t.id);
                    if (mobileStageMode === 'expanded') {
                      setMobileStageMode('compact');
                    }
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold transition-colors cursor-pointer ${
                    active ? 'text-amber-400' : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 inset-x-2 h-0.5 rounded-b-full bg-amber-400" />
                  )}
                  <Icon className="w-4 h-4" />
                  <span className="whitespace-nowrap">{t.shortLabel}</span>
                </button>
              );
            })
          : [
              { id: 'slides', label: 'المشاهد', icon: LayoutGrid, simple: true },
              { id: 'layers', label: 'الطبقات', icon: Layers, simple: true },
              { id: 'ai', label: 'ذكاء', icon: Sparkles, simple: true },
              ...(activeWorkspaceType !== 'reminder'
                ? [{ id: 'avatar', label: 'الأفاتار', icon: Bot }]
                : []),
              { id: 'template', label: 'القالب', icon: Palette, simple: true },
              { id: 'audio', label: 'الأصوات', icon: Music },
              { id: 'import', label: 'استيراد', icon: Film },
              { id: 'youtube', label: 'يوتيوب', icon: Youtube, simple: true },
            ]
              .filter((t) => studioUiMode === 'pro' || t.simple)
              .map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id && mobileStageMode !== 'expanded';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      navigateToTab(t.id as StudioTab);
                      if (mobileStageMode === 'expanded') {
                        setMobileStageMode('compact');
                      }
                    }}
                    className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'text-[#00B050] dark:text-[#6ee7b7]'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {active && (
                      <span className="absolute top-0 inset-x-2 h-0.5 rounded-b-full bg-[#00B050]" />
                    )}
                    <Icon className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t.label}</span>
                  </button>
                );
              })}
      </nav>

      {/* Video Export Modal */}
      {isExportOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ExportVideoModal
            isOpen={isExportOpen}
            project={project}
            onClose={() => setIsExportOpen(false)}
            publishKit={publishKit}
            tagsInput={tagsInput}
            onUpdatePublishKit={handleUpdatePublishKit}
            onUpdateTagsInput={handleUpdateTagsInput}
            ytConnected={ytConnected}
            ytChannel={ytChannel}
            ytEmail={ytEmail}
            ytPlaylists={ytPlaylists}
            selectedPlaylistId={selectedPlaylistId}
            onSelectPlaylistId={setSelectedPlaylistId}
            ytPrivacy={ytPrivacy}
            onChangePrivacy={setYtPrivacy}
            ytUseSchedule={ytUseSchedule}
            onChangeUseSchedule={setYtUseSchedule}
            ytScheduleLocal={ytScheduleLocal}
            onChangeScheduleLocal={setYtScheduleLocal}
            ytAutoPostComment={ytAutoPostComment}
            onChangeAutoPostComment={setYtAutoPostComment}
            isConnectingYt={isConnectingYt}
            ytAuthError={ytAuthError}
            onConnectYouTube={handleConnectYouTube}
            onDisconnectYouTube={handleDisconnectYouTube}
            customThumbnailBlob={customThumbnailBlob}
            customThumbnailPreviewUrl={customThumbnailPreviewUrl}
            onOpenThumbnailStudio={() => setIsThumbStudioOpen(true)}
            onApplyQuickFixProject={(fixed) => updateProject(() => fixed, true)}
            onOpenBatchProjects={() => {
              setIsExportOpen(false);
              setIsBatchExportOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* YouTube Custom Thumbnail Studio Modal */}
      {isThumbStudioOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ThumbnailStudioModal
            isOpen={isThumbStudioOpen}
            project={project}
            activeSlideIndex={activeSlideIndex}
            hasAttachedThumbnail={Boolean(customThumbnailBlob)}
            onClose={() => setIsThumbStudioOpen(false)}
            onAttachForYouTube={(blob, previewUrl) => {
              setCustomThumbnailBlob(blob);
              setCustomThumbnailPreviewUrl(previewUrl);
            }}
            onClearAttachedThumbnail={() => {
              setCustomThumbnailBlob(null);
              setCustomThumbnailPreviewUrl(null);
            }}
          />
        </Suspense>
      )}

      {/* Large Collapsible Question Bank & Nested Folders Vault */}
      {isVaultOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <QuestionBankVaultModal
            isOpen={isVaultOpen}
            workspaceType={activeWorkspaceType}
            onClose={() => {
              setIsVaultOpen(false);
              setVaultRefreshTrigger((n) => n + 1);
            }}
            voiceName={project.preferredAiVoice ?? 'Kore'}
            onVoiceChange={(voice) =>
              updateProject((prev) => ({ ...prev, preferredAiVoice: voice }), true)
            }
            activeTemplate={project.template}
            ytConnected={ytConnected}
            currentProjectSlides={project.slides}
            onInsertSlides={(
              newSlides,
              mode,
              enableAutoSync,
              warningMessage,
              themePreset,
              aspectRatioOverride
            ) => {
              const targetIdx = mode === 'replace' ? 0 : project.slides.length;
              updateProject((prev) => {
                const updatedSlides =
                  mode === 'replace' ? newSlides : [...prev.slides, ...newSlides];
                let nextTemplate =
                  themePreset === true || themePreset === 'math'
                    ? applyChannelThemePreset(prev.template, 'channelMath')
                    : themePreset === 'islamic'
                      ? applyStudioThemePreset(prev.template, 'islamicAndalusian')
                      : prev.template;
                if (aspectRatioOverride && nextTemplate.aspectRatio !== aspectRatioOverride) {
                  nextTemplate = {
                    ...nextTemplate,
                    aspectRatio: aspectRatioOverride,
                  };
                }
                return {
                  ...prev,
                  slides: updatedSlides,
                  template: nextTemplate,
                  timing: enableAutoSync
                    ? { ...prev.timing, autoSyncWithAudio: true }
                    : prev.timing,
                };
              }, true);
              setAiNotice(warningMessage ?? null);
              setActiveSlideIndex(targetIdx);
              setActiveTab('slides');
            }}
          />
        </Suspense>
      )}

      {/* Multi-Project Library Modal */}
      {isProjectsOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ProjectsModal
            isOpen={isProjectsOpen}
            currentProject={project}
            activeWorkspaceType={activeWorkspaceType}
            onClose={() => {
              setIsProjectsOpen(false);
              void refreshProjectsList();
            }}
            onBeforeSwitchProject={flushSaveCurrentProject}
            onSelectProject={(loaded) => {
              void switchToProject(loaded, {
                goToSlidesTab: true,
                markMutated: true,
              });
            }}
            onRenameCurrent={(name) =>
              updateProject((prev) => ({ ...prev, name }), true)
            }
            onSplitAllSlidesToProjects={handleSplitAllSlidesToProjects}
            cloudUser={cloudUser}
            isCloudSyncing={isCloudSyncing}
            cloudSyncMeta={cloudSyncMeta}
            cloudError={cloudSyncError}
            onCloudSignIn={() => void handleCloudSignIn()}
            onCloudSignOut={() => void handleCloudSignOut()}
            onCloudSyncNow={() => void runCloudWorkspaceSync(true)}
            onOpenBatchExport={() => setIsBatchExportOpen(true)}
            onOpenCompilationBuilder={() => setIsCompilationOpen(true)}
          />
        </Suspense>
      )}

      {/* Multi-Project Batch Export & Staggered YouTube Scheduler */}
      {isBatchExportOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <BatchProjectsExportModal
            isOpen={isBatchExportOpen}
            onClose={() => setIsBatchExportOpen(false)}
            activeWorkspaceType={activeWorkspaceType}
            currentProject={project}
            ytConnected={ytConnected}
            ytChannel={ytChannel}
            ytPrivacy={ytPrivacy}
            onConnectYouTube={handleConnectYouTube}
            onCompleted={(msg) => setAiNotice(msg)}
          />
        </Suspense>
      )}

      {/* Compilation 16:9 & Series Splitter Factory Modal */}
      {isCompilationOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <CompilationBuilderModal
            isOpen={isCompilationOpen}
            currentProject={project}
            onClose={() => {
              setIsCompilationOpen(false);
              void refreshProjectsList();
            }}
            onBeforeSwitchProject={flushSaveCurrentProject}
            onSelectProject={(loaded) => {
              void switchToProject(loaded, {
                goToSlidesTab: true,
                markMutated: true,
              });
            }}
          />
        </Suspense>
      )}

      {/* Personal Passcode Lock Management Modal */}
      {isLockModalOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ManageLockModal
            isOpen={isLockModalOpen}
            onClose={() => setIsLockModalOpen(false)}
            onLockNow={() => setIsLocked(true)}
          />
        </Suspense>
      )}

      {/* Realistic Human AI Presenter Studio Modal */}
      {isAiPresenterOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <AiPresenterStudioModal
            isOpen={isAiPresenterOpen}
            onClose={() => setIsAiPresenterOpen(false)}
            template={project.template}
            slides={project.slides}
            activeSlideIndex={activeSlideIndex}
            onConnectionChecked={(configured) => setAiPresenterConfigured(configured)}
            onUpdateTemplate={(next, immediate = true) =>
              updateProject((prev) => ({ ...prev, template: next }), immediate)
            }
          />
        </Suspense>
      )}

      {/* Quick Channel Brand Kit Switcher Modal */}
      {isBrandKitModalOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <BrandKitSwitcherModal
            isOpen={isBrandKitModalOpen}
            onClose={() => setIsBrandKitModalOpen(false)}
            project={project}
            workspaceType={activeWorkspaceType}
            onApplyProject={(updated, notice) => {
              updateProject(() => updated, true);
              setAiNotice(notice);
            }}
          />
        </Suspense>
      )}

      {/* Monthly Publishing Content Calendar Modal */}
      {isCalendarOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ContentCalendarModal
            isOpen={isCalendarOpen}
            onClose={() => setIsCalendarOpen(false)}
            activeProjectId={project.id}
            onOpenProject={(id) => void handleSelectProjectById(id)}
          />
        </Suspense>
      )}

      {/* Multi-Language Global Video Cloner Modal */}
      {isTranslateVideoOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <TranslateVideoModal
            isOpen={isTranslateVideoOpen}
            onClose={() => setIsTranslateVideoOpen(false)}
            project={project}
            onClonedProject={(cloned, notice) => {
              void switchToProject(cloned, {
                goToSlidesTab: true,
                markMutated: true,
                notice,
              });
            }}
          />
        </Suspense>
      )}

      {/* Quick Start Hub Modal */}
      {isQuickStartOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <QuickStartModal
            isOpen={isQuickStartOpen}
            onClose={() => setIsQuickStartOpen(false)}
            currentProjectName={isStoryStudio ? project.storyTitle || project.name : project.name}
            onGoToAiTab={() => {
              if (isStoryStudio) {
                switchStudioMode('quiz');
              }
              navigateToTab('ai');
            }}
            onStartFormatProject={(slideType, projectTitle) => {
              void handleStartFormatProject(slideType, projectTitle);
            }}
            onStartStoryMode={(targetTab) => switchStudioMode('storyStudio', targetTab)}
            onOpenVault={() => setIsVaultOpen(true)}
            onOpenProjects={() => setIsProjectsOpen(true)}
            onCreateBlankProject={(customName) => {
              void handleCreateBlankProject(customName);
            }}
          />
        </Suspense>
      )}

      {/* Studio UI Appearance & Workspace Layout Modal */}
      {isAppearanceOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <StudioAppearanceModal
            isOpen={isAppearanceOpen}
            onClose={() => setIsAppearanceOpen(false)}
            prefs={uiPrefs}
            onUpdatePrefs={(next) => {
              setUseUiSkinOverride(true);
              setUiPrefs(next);
            }}
          />
        </Suspense>
      )}

      {/* APK Updater, Exports History, Cache Cleaner & Device Settings */}
      {isMobileToolsOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <MobileToolsModal
            isOpen={isMobileToolsOpen}
            onClose={() => setIsMobileToolsOpen(false)}
          />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}
