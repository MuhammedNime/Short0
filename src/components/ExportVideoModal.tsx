import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogOut,
  Presentation,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Volume2,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import {
  ExportQualityTier,
  formatExportErrorMessage,
} from '../canvas/exportCapabilities';
import { estimateRemainingMs, formatDurationCompact } from '../canvas/exportSession';
import { exportThumbnailJpg } from '../canvas/quizRenderer';
import { exportStoryThumbnailJpg } from '../canvas/storyRenderer';
import {
  ExportFormatPreference,
  ExportProgress,
  ExportResolutionPreference,
  ExportResult,
  exportQuizAudioOnly,
  exportQuizVideo,
  exportStoryVideo,
} from '../canvas/videoExporter';
import {
  PptxExportProgress,
  PptxExportResult,
  exportProjectToPptx,
} from '../canvas/pptxExporter';
import { YoutubePublishKit, generateYoutubePublishKit } from '../services/aiClient';
import {
  YouTubeChannelInfo,
  YouTubePlaylistItem,
  YouTubePrivacyStatus,
  YouTubeUploadResult,
  getWebLoginBaseUrl,
  getYouTubeNativeMode,
  launchWebLinkLoginForApk,
  uploadVideoToYouTube,
} from '../services/youtubeClient';
import {
  QuizProject,
  computeProjectTimeline,
  computeStoryTimeline,
  getActiveExportSlides,
  getCanvasDimensions,
} from '../types/quiz';
import {
  canShareNatively,
  isAndroidNativeApp,
  saveOrDownloadBlob,
  shareBlobNatively,
} from '../utils/nativeDownload';
import { triggerHaptic } from '../utils/haptics';
import {
  analyzeProjectBeforeExport,
  applyAnalyzerAutoFixes,
} from '../utils/projectAnalyzer';
import { generateProjectSrt } from '../utils/subtitleExport';
import { adaptTemplateForAspectRatio } from '../utils/marathonBlueprints';
import {
  buildEffectiveSelectionTemplate,
  resolveDefaultSelectedSlideIndices,
  resolveSelectedSlides,
} from '../utils/exportSelection';
import { recordYouTubePublishToCalendarAsync } from '../storage/calendarStore';
import { recordExportHistoryEntry } from '../storage/exportsHistory';
import {
  countMissingVoiceoverSlides,
  hydrateQuizProjectVoiceover,
} from '../series/episodeAudioHydrator';
import { BackgroundProtectionControl } from './BackgroundProtectionControl';
import { GoogleSignInButton } from './YouTubePublishPanel';

export interface SharedYouTubeProps {
  publishKit: YoutubePublishKit;
  tagsInput: string;
  onUpdatePublishKit: (updater: (prev: YoutubePublishKit) => YoutubePublishKit) => void;
  onUpdateTagsInput: (val: string) => void;
  ytConnected: boolean;
  ytChannel: YouTubeChannelInfo | null;
  ytEmail: string | null;
  ytPlaylists: YouTubePlaylistItem[];
  selectedPlaylistId: string;
  onSelectPlaylistId: (id: string) => void;
  ytPrivacy: YouTubePrivacyStatus;
  onChangePrivacy: (privacy: YouTubePrivacyStatus) => void;
  ytUseSchedule: boolean;
  onChangeUseSchedule: (useSchedule: boolean) => void;
  ytScheduleLocal: string;
  onChangeScheduleLocal: (val: string) => void;
  ytAutoPostComment: boolean;
  onChangeAutoPostComment: (autoPost: boolean) => void;
  isConnectingYt: boolean;
  ytAuthError: string;
  onConnectYouTube: () => Promise<void>;
  onDisconnectYouTube: () => Promise<void>;
}

interface ExportVideoModalProps extends SharedYouTubeProps {
  isOpen: boolean;
  project: QuizProject;
  onClose: () => void;
  customThumbnailBlob?: Blob | null;
  customThumbnailPreviewUrl?: string | null;
  onOpenThumbnailStudio?: () => void;
  onApplyQuickFixProject?: (updated: QuizProject) => void;
  onOpenBatchProjects?: () => void;
  defaultAutoVoiceover?: boolean;
  onProjectUpdated?: (updated: QuizProject) => void;
}

type ExportScopeMode = 'full' | 'selected' | 'splitBatch' | 'dualRatio';

const EXPORT_PREFS_STORAGE_KEY = 'quizpro_export_prefs_v1';

function loadSavedExportPrefs(): {
  formatPref: ExportFormatPreference;
  resPref: ExportResolutionPreference;
} {
  try {
    const raw = window.localStorage.getItem(EXPORT_PREFS_STORAGE_KEY);
    if (!raw) return { formatPref: 'auto', resPref: 'auto' };
    const parsed = JSON.parse(raw) as {
      formatPref?: ExportFormatPreference;
      resPref?: ExportResolutionPreference;
    };
    const fmt: ExportFormatPreference =
      parsed.formatPref === 'mp4' || parsed.formatPref === 'webm' || parsed.formatPref === 'auto'
        ? parsed.formatPref
        : 'auto';
    const res: ExportResolutionPreference =
      parsed.resPref === '720p' || parsed.resPref === '1080p' || parsed.resPref === 'auto'
        ? parsed.resPref
        : 'auto';
    return { formatPref: fmt, resPref: res };
  } catch {
    return { formatPref: 'auto', resPref: 'auto' };
  }
}

export const ExportVideoModal: React.FC<ExportVideoModalProps> = ({
  isOpen,
  project,
  onClose,
  publishKit,
  tagsInput,
  onUpdatePublishKit,
  onUpdateTagsInput,
  ytConnected,
  ytChannel,
  ytEmail,
  ytPlaylists,
  selectedPlaylistId,
  onSelectPlaylistId,
  ytPrivacy,
  onChangePrivacy,
  ytUseSchedule,
  onChangeUseSchedule,
  ytScheduleLocal,
  onChangeScheduleLocal,
  ytAutoPostComment,
  onChangeAutoPostComment,
  isConnectingYt,
  ytAuthError,
  onConnectYouTube,
  onDisconnectYouTube,
  customThumbnailBlob,
  customThumbnailPreviewUrl,
  onOpenThumbnailStudio,
  onApplyQuickFixProject,
  onOpenBatchProjects,
  defaultAutoVoiceover,
  onProjectUpdated,
}) => {
  const initialExportPrefs = loadSavedExportPrefs();
  const [scopeMode, setScopeMode] = useState<ExportScopeMode>('full');
  const [formatPref, setFormatPref] = useState<ExportFormatPreference>(initialExportPrefs.formatPref);
  const [resPref, setResPref] = useState<ExportResolutionPreference>(initialExportPrefs.resPref);
  const [qualityTier, setQualityTier] = useState<ExportQualityTier>('balanced');
  const [selectedSlideIndices, setSelectedSlideIndices] = useState<number[]>(() =>
    resolveDefaultSelectedSlideIndices(project.slides)
  );
  const [includeIntroAndEndInSelection, setIncludeIntroAndEndInSelection] = useState<boolean>(true);
  const [status, setStatus] = useState<'idle' | 'rendering' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState<ExportProgress>({
    progress: 0,
    currentTime: 0,
    totalDuration: 0,
    statusText: '',
  });
  const [result, setResult] = useState<ExportResult | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [exportedFileName, setExportedFileName] = useState<string>('');
  const [secondResult, setSecondResult] = useState<ExportResult | null>(null);
  const [secondVideoUrl, setSecondVideoUrl] = useState<string | null>(null);
  const [secondFileName, setSecondFileName] = useState<string>('');
  const [thirdResult, setThirdResult] = useState<ExportResult | null>(null);
  const [thirdVideoUrl, setThirdVideoUrl] = useState<string | null>(null);
  const [thirdFileName, setThirdFileName] = useState<string>('');
  const [includeSquareTrio, setIncludeSquareTrio] = useState<boolean>(false);
  const [batchDoneCount, setBatchDoneCount] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [isExportingPptx, setIsExportingPptx] = useState(false);
  const [pptxProgress, setPptxProgress] = useState<PptxExportProgress | null>(null);
  const [pptxResult, setPptxResult] = useState<PptxExportResult | null>(null);
  const [pptxFileName, setPptxFileName] = useState<string>('');
  const [isCapturingThumb, setIsCapturingThumb] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // AI Publishing Kit UI local state
  const [isGeneratingKit, setIsGeneratingKit] = useState(false);
  const [kitError, setKitError] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // YouTube Direct Upload local UI state
  const [ytPanelOpen, setYtPanelOpen] = useState(true);
  const [confirmUploadOpen, setConfirmUploadOpen] = useState(false);
  const [isUploadingYt, setIsUploadingYt] = useState(false);
  const [ytUploadPct, setYtUploadPct] = useState(0);
  const [ytUploadStage, setYtUploadStage] = useState('');
  const [ytError, setYtError] = useState('');
  const [ytResult, setYtResult] = useState<YouTubeUploadResult | null>(null);
  const [analyzerOpen, setAnalyzerOpen] = useState(false);

  const activeSlides = useMemo(() => getActiveExportSlides(project.slides), [project.slides]);
  const skippedSlideCount = Math.max(0, project.slides.length - activeSlides.length);
  const missingVoiceoverCount = useMemo(
    () => (project.studioMode === 'storyStudio' ? 0 : countMissingVoiceoverSlides(activeSlides)),
    [activeSlides, project.studioMode]
  );
  const [autoHydrateVoiceOnExport, setAutoHydrateVoiceOnExport] = useState<boolean>(() =>
    Boolean(defaultAutoVoiceover || project.id.startsWith('series-ep-'))
  );
  const analysisReport = useMemo(() => analyzeProjectBeforeExport(project), [project]);

  useEffect(() => {
    if (isOpen && (defaultAutoVoiceover || project.id.startsWith('series-ep-'))) {
      setAutoHydrateVoiceOnExport(true);
    }
  }, [isOpen, defaultAutoVoiceover, project.id]);

  const abortRef = useRef<AbortController | null>(null);
  const pptxAbortRef = useRef<AbortController | null>(null);
  const livePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderPhaseStartedPerfRef = useRef<number>(0);
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    try {
      window.localStorage.setItem(
        EXPORT_PREFS_STORAGE_KEY,
        JSON.stringify({ formatPref, resPref })
      );
    } catch {
      // ignore storage errors
    }
  }, [formatPref, resPref]);

  const getActiveTargetSlides = (
    overrideMode?: ExportScopeMode,
    overrideSlideIndices?: number[]
  ) => {
    const activeProject = projectRef.current;
    const effMode = overrideMode ?? scopeMode;
    const effIndices = overrideSlideIndices ?? selectedSlideIndices;
    if (effMode === 'selected') {
      const picked = resolveSelectedSlides(activeProject.slides, effIndices);
      return picked.length > 0 ? picked : getActiveExportSlides(activeProject.slides);
    }
    return getActiveExportSlides(activeProject.slides);
  };

  const getActiveTargetTemplate = (overrideMode?: ExportScopeMode) => {
    const activeProject = projectRef.current;
    const effMode = overrideMode ?? scopeMode;
    if (effMode === 'selected') {
      return buildEffectiveSelectionTemplate(
        activeProject.template,
        includeIntroAndEndInSelection
      );
    }
    return activeProject.template;
  };

  const toggleSelectedSlideIndex = (idx: number) => {
    setSelectedSlideIndices((prev) =>
      prev.includes(idx)
        ? prev.filter((item) => item !== idx)
        : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const startSingleOrFullExport = (
    mode: 'full' | 'selected',
    slideIndices?: number[],
    overrideFormat?: ExportFormatPreference,
    overrideRes?: ExportResolutionPreference,
    overrideQuality?: ExportQualityTier
  ) => {
    triggerHaptic('medium');
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    const activeProject = projectRef.current;
    const isStoryMode = activeProject.studioMode === 'storyStudio';
    if (isStoryMode && (activeProject.storyScenes ?? []).length === 0) {
      setErrorMsg('لا توجد مشاهد قصة صالحة للتصدير.');
      setStatus('error');
      return;
    }

    if (pptxAbortRef.current) {
      pptxAbortRef.current.abort();
    }
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSecondVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setThirdVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setResult(null);
    setSecondResult(null);
    setSecondFileName('');
    setThirdResult(null);
    setThirdFileName('');
    setYtResult(null);
    setConfirmUploadOpen(false);
    setBatchDoneCount(0);
    setStatus('rendering');
    setSaveNotice('');
    setErrorMsg('');

    const targetSlides =
      mode === 'selected'
        ? resolveSelectedSlides(activeProject.slides, slideIndices ?? selectedSlideIndices)
        : getActiveExportSlides(activeProject.slides);
    if (!isStoryMode && targetSlides.length === 0) {
      setErrorMsg('اختر سؤالاً واحداً على الأقل لتصديره.');
      setStatus('error');
      return;
    }
    const targetTemplate =
      mode === 'selected'
        ? buildEffectiveSelectionTemplate(activeProject.template, includeIntroAndEndInSelection)
        : activeProject.template;

    const exportOptions = {
      formatPreference: overrideFormat ?? formatPref,
      resolutionPreference: overrideRes ?? resPref,
      qualityTier: overrideQuality ?? qualityTier,
      getPreviewCanvas: () => livePreviewCanvasRef.current,
    };

    renderPhaseStartedPerfRef.current = 0;

    const handleProgressUpdate = (p: ExportProgress) => {
      if (p.stage === 'rendering' && renderPhaseStartedPerfRef.current === 0) {
        renderPhaseStartedPerfRef.current = performance.now();
      } else if (p.stage === 'preparing') {
        renderPhaseStartedPerfRef.current = 0;
      }
      setProgress(p);
    };

    const exportTask = (async (): Promise<ExportResult> => {
      let effectiveSlides = targetSlides;
      let effectiveTiming = activeProject.timing;

      if (
        !isStoryMode &&
        autoHydrateVoiceOnExport &&
        countMissingVoiceoverSlides(targetSlides) > 0
      ) {
        const missingNow = countMissingVoiceoverSlides(targetSlides);
        setProgress({
          progress: 0.03,
          currentTime: 0,
          totalDuration: 0,
          statusText: `جارٍ توليد التعليق الصوتي تلقائياً (${missingNow} مشاهد)...`,
          stage: 'preparing',
        });

        const hydratedRes = await hydrateQuizProjectVoiceover(
          { ...activeProject, slides: targetSlides },
          {
            voiceName: activeProject.preferredAiVoice || 'Kore',
            persist: false,
            signal: controller.signal,
            onProgress: (done, total, label) => {
              setProgress({
                progress: Math.min(0.18, 0.03 + (done / Math.max(1, total)) * 0.15),
                currentTime: 0,
                totalDuration: 0,
                statusText: label,
                stage: 'preparing',
              });
            },
          }
        );

        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        if (hydratedRes.generatedCount > 0) {
          const hydratedMap = new Map(hydratedRes.project.slides.map((s) => [s.id, s]));
          const mergedSlides = activeProject.slides.map((s) => hydratedMap.get(s.id) || s);
          const updatedProject: QuizProject = {
            ...activeProject,
            slides: mergedSlides,
            timing: hydratedRes.project.timing,
            updatedAt: Date.now(),
          };
          effectiveSlides = hydratedRes.project.slides;
          effectiveTiming = hydratedRes.project.timing;
          onProjectUpdated?.(updatedProject);
          onApplyQuickFixProject?.(updatedProject);
        } else if (hydratedRes.warning) {
          setSaveNotice(
            `ملاحظة: تعذر توليد التعليق الصوتي تلقائياً (${hydratedRes.warning}) — سيُصدّر الفيديو بالموسيقى والمؤثرات.`
          );
        }
      }

      return isStoryMode
        ? exportStoryVideo(
            activeProject,
            handleProgressUpdate,
            controller.signal,
            exportOptions
          )
        : exportQuizVideo(
            effectiveSlides,
            targetTemplate,
            effectiveTiming,
            activeProject.audio,
            handleProgressUpdate,
            controller.signal,
            exportOptions
          );
    })();

    void exportTask
      .then(async (res) => {
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(res.blob);
        const prefix = isStoryMode
          ? 'story-cinema-3d'
          : mode === 'selected'
            ? `quiz-selected-${targetSlides.length}`
            : 'youtube-short-quiz';
        const generatedName = `${prefix}-${Date.now()}.${res.extension || 'webm'}`;
        setResult(res);
        setVideoUrl(url);
        setExportedFileName(generatedName);
        setStatus('done');
        triggerHaptic('success');

        if (isAndroidNativeApp()) {
          setIsSaving(true);
          const saveRes = await saveOrDownloadBlob(res.blob, generatedName, res.mimeType);
          if (!controller.signal.aborted) {
            setIsSaving(false);
            if (saveRes.ok) {
              const loc = saveRes.savedLocation || 'Movies/QuizForgePro';
              recordExportHistoryEntry({
                fileName: saveRes.fileName || generatedName,
                mimeType: res.mimeType,
                sizeBytes: res.blob.size,
                durationSec: res.durationSec,
                aspectRatio: activeProject.template.aspectRatio,
                projectName: activeProject.name,
                savedLocation: loc,
              });
              setSaveNotice(
                `تم حفظ الفيديو تلقائياً في الاستوديو/الجهاز (${loc}): ${saveRes.fileName || generatedName}`
              );
            } else if (saveRes.error) {
              setSaveNotice(`تعذر الحفظ التلقائي (${saveRes.error})، اضغط «مشاركة / رفع لتطبيق YouTube».`);
            }
          }
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        triggerHaptic('error');
        setErrorMsg(formatExportErrorMessage(err));
        setStatus('error');
      });
  };

  const startSplitBatchExport = async (
    overrideFormat?: ExportFormatPreference,
    overrideRes?: ExportResolutionPreference
  ) => {
    triggerHaptic('medium');
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    const activeProject = projectRef.current;
    if (activeProject.slides.length === 0) return;

    if (pptxAbortRef.current) {
      pptxAbortRef.current.abort();
    }
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSecondVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setResult(null);
    setSecondResult(null);
    setSecondFileName('');
    setYtResult(null);
    setConfirmUploadOpen(false);
    setBatchDoneCount(0);
    setStatus('rendering');
    setSaveNotice('');
    setErrorMsg('');

    const batchSlides = getActiveExportSlides(activeProject.slides);
    const totalCount = batchSlides.length;
    try {
      let lastRes: ExportResult | null = null;
      let lastFile = '';
      for (let i = 0; i < totalCount; i++) {
        if (controller.signal.aborted) return;
        const slide = batchSlides[i];
        const res = await exportQuizVideo(
          [slide],
          activeProject.template,
          activeProject.timing,
          activeProject.audio,
          (p) => {
            const overall = (i + p.progress) / totalCount;
            setProgress({
              progress: overall,
              currentTime: p.currentTime,
              totalDuration: p.totalDuration,
              statusText: `سؤال ${i + 1} من ${totalCount}: ${p.statusText || 'جارٍ التصدير...'}`,
            });
          },
          controller.signal,
          {
            formatPreference: overrideFormat ?? formatPref,
            resolutionPreference: overrideRes ?? resPref,
            getPreviewCanvas: () => livePreviewCanvasRef.current,
          }
        );
        if (controller.signal.aborted) return;
        const fileName = `quiz-slide-${i + 1}-${Date.now()}.${res.extension || 'webm'}`;
        const batchSave = await saveOrDownloadBlob(res.blob, fileName, res.mimeType);
        if (!batchSave.ok) {
          throw new Error(batchSave.error || `تعذر حفظ الفيديو رقم ${i + 1} على الجهاز`);
        }
        recordExportHistoryEntry({
          fileName: batchSave.fileName || fileName,
          mimeType: res.mimeType,
          sizeBytes: res.blob.size,
          durationSec: res.durationSec,
          aspectRatio: activeProject.template.aspectRatio,
          projectName: `${activeProject.name} (#${i + 1})`,
          savedLocation: batchSave.savedLocation || 'Movies/QuizForgePro',
        });
        lastRes = res;
        lastFile = fileName;
        setBatchDoneCount(i + 1);
      }

      if (lastRes && !controller.signal.aborted) {
        const url = URL.createObjectURL(lastRes.blob);
        setResult(lastRes);
        setVideoUrl(url);
        setExportedFileName(lastFile);
        setStatus('done');
        triggerHaptic('success');
        setSaveNotice(`تم تصدير وحفظ ${totalCount} فيديوهات مستقلة بنجاح.`);
      }
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'فشل تصدير الدفعة');
      setStatus('error');
    }
  };

  const startDualAspectExport = async (
    overrideFormat?: ExportFormatPreference,
    overrideRes?: ExportResolutionPreference
  ) => {
    triggerHaptic('medium');
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }
    const activeProject = projectRef.current;
    if (activeProject.slides.length === 0) return;

    if (pptxAbortRef.current) {
      pptxAbortRef.current.abort();
    }
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSecondVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setThirdVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setResult(null);
    setSecondResult(null);
    setSecondFileName('');
    setThirdResult(null);
    setThirdFileName('');
    setYtResult(null);
    setConfirmUploadOpen(false);
    setBatchDoneCount(0);
    setStatus('rendering');
    setSaveNotice('');
    setErrorMsg('');

    try {
      const exportSlides = getActiveExportSlides(activeProject.slides);
      const ts = Date.now();
      const totalVariants = includeSquareTrio ? 3 : 2;
      const weight = 1 / totalVariants;

      // 1) Render 9:16 Vertical Shorts version
      const tpl9x16 = adaptTemplateForAspectRatio(activeProject.template, '9:16');
      const res9x16 = await exportQuizVideo(
        exportSlides,
        tpl9x16,
        activeProject.timing,
        activeProject.audio,
        (p) => {
          setProgress({
            progress: p.progress * weight,
            currentTime: p.currentTime,
            totalDuration: p.totalDuration,
            statusText: `النسخة العمودية 9:16: ${p.statusText || 'جارٍ التصدير...'}`,
          });
        },
        controller.signal,
        {
          formatPreference: overrideFormat ?? formatPref,
          resolutionPreference: overrideRes ?? resPref,
          getPreviewCanvas: () => livePreviewCanvasRef.current,
        }
      );
      if (controller.signal.aborted) return;
      const name9x16 = `quiz-shorts-9x16-${ts}.${res9x16.extension || 'webm'}`;
      if (isAndroidNativeApp()) {
        await saveOrDownloadBlob(res9x16.blob, name9x16, res9x16.mimeType);
      }

      // 2) Render 16:9 Horizontal YouTube version
      const tpl16x9 = adaptTemplateForAspectRatio(activeProject.template, '16:9');
      const res16x9 = await exportQuizVideo(
        exportSlides,
        tpl16x9,
        activeProject.timing,
        activeProject.audio,
        (p) => {
          setProgress({
            progress: weight + p.progress * weight,
            currentTime: p.currentTime,
            totalDuration: p.totalDuration,
            statusText: `النسخة الأفقية 16:9: ${p.statusText || 'جارٍ التصدير...'}`,
          });
        },
        controller.signal,
        {
          formatPreference: overrideFormat ?? formatPref,
          resolutionPreference: overrideRes ?? resPref,
          getPreviewCanvas: () => livePreviewCanvasRef.current,
        }
      );
      if (controller.signal.aborted) return;
      const name16x9 = `quiz-wide-16x9-${ts}.${res16x9.extension || 'webm'}`;
      if (isAndroidNativeApp()) {
        await saveOrDownloadBlob(res16x9.blob, name16x9, res16x9.mimeType);
      }

      // 3) Optional 1:1 Square Social version
      let res1x1: ExportResult | null = null;
      let name1x1 = '';
      if (includeSquareTrio) {
        const tpl1x1 = adaptTemplateForAspectRatio(activeProject.template, '1:1');
        res1x1 = await exportQuizVideo(
          exportSlides,
          tpl1x1,
          activeProject.timing,
          activeProject.audio,
          (p) => {
            setProgress({
              progress: weight * 2 + p.progress * weight,
              currentTime: p.currentTime,
              totalDuration: p.totalDuration,
              statusText: `النسخة المربعة 1:1: ${p.statusText || 'جارٍ التصدير...'}`,
            });
          },
          controller.signal,
          {
            formatPreference: overrideFormat ?? formatPref,
            resolutionPreference: overrideRes ?? resPref,
            getPreviewCanvas: () => livePreviewCanvasRef.current,
          }
        );
        if (controller.signal.aborted) return;
        name1x1 = `quiz-square-1x1-${ts}.${res1x1.extension || 'webm'}`;
        if (isAndroidNativeApp()) {
          await saveOrDownloadBlob(res1x1.blob, name1x1, res1x1.mimeType);
        }
      }

      setResult(res9x16);
      setVideoUrl(URL.createObjectURL(res9x16.blob));
      setExportedFileName(name9x16);
      setSecondResult(res16x9);
      setSecondVideoUrl(URL.createObjectURL(res16x9.blob));
      setSecondFileName(name16x9);
      if (res1x1) {
        setThirdResult(res1x1);
        setThirdVideoUrl(URL.createObjectURL(res1x1.blob));
        setThirdFileName(name1x1);
      }
      setBatchDoneCount(res1x1 ? 3 : 2);
      setStatus('done');
      triggerHaptic('success');
      setSaveNotice(
        res1x1
          ? 'تم تجهيز النسخ الثلاث (9:16 + 16:9 + 1:1) بنجاح! يمكنك تنزيل كل نسخة بالأسفل.'
          : 'تم تجهيز النسختين (9:16 للشورتس + 16:9 لليوتيوب الأفقي) بنجاح! يمكنك تنزيل كل منهما بالأسفل.'
      );
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'فشل التصدير المتعدد');
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      if (pptxAbortRef.current) {
        pptxAbortRef.current.abort();
      }
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setSecondVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setThirdVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setScopeMode('full');
      setSelectedSlideIndices(resolveDefaultSelectedSlideIndices(projectRef.current.slides));
      setIncludeIntroAndEndInSelection(true);
      setStatus('idle');
      setResult(null);
      setSecondResult(null);
      setThirdResult(null);
      setExportedFileName('');
      setSecondFileName('');
      setThirdFileName('');
      setBatchDoneCount(0);
      setIsSaving(false);
      setIsExportingPptx(false);
      setPptxProgress(null);
      setPptxResult(null);
      setPptxFileName('');
      setSaveNotice('');
      setErrorMsg('');
      setKitError('');
      setYtPanelOpen(true);
      setConfirmUploadOpen(false);
      setYtError('');
      setYtResult(null);
      return;
    }

    setYtPanelOpen(true);
    setScopeMode('full');
    setSelectedSlideIndices(resolveDefaultSelectedSlideIndices(projectRef.current.slides));
    setIncludeIntroAndEndInSelection(true);
    startSingleOrFullExport('full');

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      if (pptxAbortRef.current) {
        pptxAbortRef.current.abort();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isStoryStudio = project.studioMode === 'storyStudio';
  const fileName =
    exportedFileName ||
    `${isStoryStudio ? 'story-cinema-3d' : 'youtube-short-quiz'}-${Date.now()}.${result?.extension || 'webm'}`;

  const handleDownload = async () => {
    if (!result || isSaving) return;
    triggerHaptic('medium');
    setIsSaving(true);
    setSaveNotice('');
    const res = await saveOrDownloadBlob(result.blob, fileName, result.mimeType);
    setIsSaving(false);
    if (res.ok) {
      triggerHaptic('success');
      const loc = res.savedLocation || 'Movies/QuizForgePro';
      recordExportHistoryEntry({
        fileName: res.fileName || fileName,
        mimeType: result.mimeType,
        sizeBytes: result.blob.size,
        durationSec: result.durationSec,
        aspectRatio: project.template.aspectRatio,
        projectName: project.name,
        savedLocation: res.savedNatively ? loc : 'تنزيل المتصفح',
      });
      setSaveNotice(
        res.savedNatively
          ? `تم حفظ الفيديو في (${loc}): ${res.fileName || fileName}`
          : 'بدأ تنزيل الفيديو على جهازك.'
      );
    } else if (res.error) {
      triggerHaptic('error');
      setSaveNotice(`تعذر حفظ الفيديو: ${res.error}`);
    }
  };

  const handleDownloadSecond = async () => {
    if (!secondResult || isSaving) return;
    triggerHaptic('medium');
    setIsSaving(true);
    setSaveNotice('');
    const sName = secondFileName || `quiz-wide-16x9-${Date.now()}.${secondResult.extension || 'webm'}`;
    const res = await saveOrDownloadBlob(secondResult.blob, sName, secondResult.mimeType);
    setIsSaving(false);
    if (res.ok) {
      triggerHaptic('success');
      recordExportHistoryEntry({
        fileName: res.fileName || sName,
        mimeType: secondResult.mimeType,
        sizeBytes: secondResult.blob.size,
        durationSec: secondResult.durationSec,
        aspectRatio: '16:9',
        projectName: project.name,
        savedLocation: res.savedLocation || 'Movies/QuizForgePro',
      });
      setSaveNotice('تم بدء تنزيل النسخة الأفقية (16:9) بنجاح.');
    } else if (res.error) {
      triggerHaptic('error');
      setSaveNotice(`تعذر حفظ النسخة الأفقية: ${res.error}`);
    }
  };

  const handleDownloadThird = async () => {
    if (!thirdResult || isSaving) return;
    triggerHaptic('medium');
    setIsSaving(true);
    setSaveNotice('');
    const tName = thirdFileName || `quiz-square-1x1-${Date.now()}.${thirdResult.extension || 'webm'}`;
    const res = await saveOrDownloadBlob(thirdResult.blob, tName, thirdResult.mimeType);
    setIsSaving(false);
    if (res.ok) {
      triggerHaptic('success');
      recordExportHistoryEntry({
        fileName: res.fileName || tName,
        mimeType: thirdResult.mimeType,
        sizeBytes: thirdResult.blob.size,
        durationSec: thirdResult.durationSec,
        aspectRatio: '1:1',
        projectName: project.name,
        savedLocation: res.savedLocation || 'Movies/QuizForgePro',
      });
      setSaveNotice('تم بدء تنزيل النسخة المربعة (1:1) بنجاح.');
    } else if (res.error) {
      triggerHaptic('error');
      setSaveNotice(`تعذر حفظ النسخة المربعة: ${res.error}`);
    }
  };

  const handleDownloadSrt = async () => {
    triggerHaptic('selection');
    const targetSlides = getActiveTargetSlides();
    const targetTemplate = getActiveTargetTemplate();
    const srtContent = generateProjectSrt(
      targetSlides,
      project.timing,
      project.audio,
      targetTemplate
    );
    if (!srtContent.trim()) {
      setSaveNotice('لا توجد نصوص كافية لتوليد ملف الترجمة.');
      return;
    }
    const srtBlob = new Blob(['\uFEFF' + srtContent], { type: 'text/plain;charset=utf-8' });
    const srtName = `quiz-subtitles-${Date.now()}.srt`;
    const res = await saveOrDownloadBlob(srtBlob, srtName, 'text/plain;charset=utf-8');
    if (res.ok) {
      triggerHaptic('success');
      setSaveNotice(`تم تنزيل ملف الترجمة الزمنية (${srtName}) المتوافق مع يوتيوب ✓`);
    } else if (res.error) {
      setSaveNotice(`تعذر تنزيل الترجمة: ${res.error}`);
    }
  };

  const handleDownloadWavAudioOnly = async () => {
    if (isExportingWav) return;
    triggerHaptic('medium');
    setIsExportingWav(true);
    setSaveNotice('');
    try {
      const targetSlides = getActiveTargetSlides();
      const targetTemplate = getActiveTargetTemplate();
      const wavController = new AbortController();
      const wavRes = await exportQuizAudioOnly(
        targetSlides,
        targetTemplate,
        project.timing,
        project.audio,
        (p) => {
          if (p.statusText) setSaveNotice(p.statusText);
        },
        wavController.signal
      );
      const wavName = `quiz-audio-48khz-${Date.now()}.wav`;
      const saveRes = await saveOrDownloadBlob(wavRes.blob, wavName, wavRes.mimeType);
      if (saveRes.ok) {
        triggerHaptic('success');
        setSaveNotice(
          `تم تصدير المسار الصوتي WAV الكامل (${wavRes.duration.toFixed(1)} ثانية) بنجاح ✓`
        );
      } else if (saveRes.error) {
        setSaveNotice(`تعذر حفظ الصوت: ${saveRes.error}`);
      }
    } catch (err) {
      triggerHaptic('error');
      setSaveNotice(
        err instanceof Error ? `تعذر تصدير الصوت: ${err.message}` : 'تعذر تصدير المسار الصوتي WAV.'
      );
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleExportPptx = async () => {
    if (isExportingPptx) return;
    triggerHaptic('medium');
    try {
      soundEngine.getContext();
    } catch {
      // ignore
    }

    // Cancel active video export if user switches to PowerPoint
    if (abortRef.current) {
      abortRef.current.abort();
    }
    if (status === 'rendering') {
      setStatus('idle');
    }
    if (pptxAbortRef.current) {
      pptxAbortRef.current.abort();
    }
    const controller = new AbortController();
    pptxAbortRef.current = controller;

    setIsExportingPptx(true);
    setPptxResult(null);
    setPptxFileName('');
    setSaveNotice('');
    setPptxProgress({
      progress: 0.02,
      statusText: 'جارٍ تجهيز عرض PowerPoint مع الأصوات...',
      currentSlide: 0,
      totalSlides: 1,
    });

    try {
      const activeProject = projectRef.current;
      const isStoryMode = activeProject.studioMode === 'storyStudio';
      const targetSlides =
        !isStoryMode && scopeMode === 'selected'
          ? resolveSelectedSlides(activeProject.slides, selectedSlideIndices)
          : undefined;
      if (!isStoryMode && scopeMode === 'selected' && (!targetSlides || targetSlides.length === 0)) {
        throw new Error('اختر سؤالاً واحداً على الأقل لتصدير العرض.');
      }
      const targetTemplate =
        !isStoryMode && scopeMode === 'selected'
          ? buildEffectiveSelectionTemplate(activeProject.template, includeIntroAndEndInSelection)
          : undefined;

      const res = await exportProjectToPptx(
        activeProject,
        (p) => {
          if (!controller.signal.aborted) {
            setPptxProgress(p);
          }
        },
        controller.signal,
        {
          includeAudio: true,
          resolutionPreference: resPref === '1080p' ? '1080p' : '720p',
          slidesOverride: targetSlides,
          templateOverride: targetTemplate,
        }
      );

      if (controller.signal.aborted) return;

      const prefix = isStoryMode
        ? 'story-cinema-presentation'
        : scopeMode === 'selected' && targetSlides
          ? `quiz-selected-${targetSlides.length}`
          : 'quiz-presentation';
      const generatedName = `${prefix}-${Date.now()}.pptx`;
      setPptxResult(res);
      setPptxFileName(generatedName);

      const saveRes = await saveOrDownloadBlob(res.blob, generatedName, res.mimeType);
      if (!controller.signal.aborted) {
        triggerHaptic('success');
        if (saveRes.ok) {
          const loc = saveRes.savedLocation || 'Documents / Downloads';
          recordExportHistoryEntry({
            fileName: saveRes.fileName || generatedName,
            mimeType: res.mimeType,
            sizeBytes: res.blob.size,
            aspectRatio: activeProject.template.aspectRatio,
            projectName: `${activeProject.name} (PowerPoint)`,
            savedLocation: loc,
          });
          setSaveNotice(
            saveRes.savedNatively
              ? `تم حفظ عرض PowerPoint مع الأصوات (${res.slideCount} شريحة · ${res.audioSlideCount} بصوت) في (${loc}): ${saveRes.fileName || generatedName}`
              : `تم تجهيز وتنزيل عرض PowerPoint مع الأصوات (.pptx) — ${res.slideCount} شريحة (${res.audioSlideCount} بصوت مدمج) ✓`
          );
        } else {
          setSaveNotice(
            `تم تجهيز عرض PowerPoint (${res.slideCount} شريحة)، اضغط «تنزيل PowerPoint (.pptx)» للحفظ.`
          );
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        triggerHaptic('error');
        setSaveNotice(
          err instanceof Error
            ? `تعذر تصدير PowerPoint: ${err.message}`
            : 'تعذر تصدير عرض PowerPoint.'
        );
      }
    } finally {
      if (pptxAbortRef.current === controller) {
        setIsExportingPptx(false);
      }
    }
  };

  const handleDownloadPptxAgain = async () => {
    if (!pptxResult || isSaving) return;
    triggerHaptic('medium');
    setIsSaving(true);
    const name = pptxFileName || `quiz-presentation-${Date.now()}.pptx`;
    const saveRes = await saveOrDownloadBlob(pptxResult.blob, name, pptxResult.mimeType);
    setIsSaving(false);
    if (saveRes.ok) {
      triggerHaptic('success');
      setSaveNotice(
        saveRes.savedNatively
          ? `تم حفظ PowerPoint في (${saveRes.savedLocation || 'Documents'}): ${saveRes.fileName || name}`
          : `بدأ تنزيل ملف PowerPoint (${name}) ✓`
      );
    } else if (saveRes.error) {
      setSaveNotice(`تعذر حفظ PowerPoint: ${saveRes.error}`);
    }
  };

  const handleCaptureCover = async () => {
    if (isCapturingThumb) return;
    triggerHaptic('medium');
    setIsCapturingThumb(true);
    try {
      if (isStoryStudio) {
        const scenes = project.storyScenes ?? [];
        const schedules = computeStoryTimeline(
          scenes,
          project.timing,
          project.storySettings,
          project.template
        );
        const sched = schedules[0];
        const firstLine = sched?.lines?.[0];
        const captureTime = firstLine
          ? firstLine.startTime + Math.min(0.9, firstLine.duration * 0.4)
          : sched
            ? sched.startTime + Math.min(1.2, sched.duration * 0.3)
            : 0.6;
        const blob = await exportStoryThumbnailJpg(project, captureTime);
        if (blob) {
          const thumbName = `story-cover-${Date.now()}.jpg`;
          const res = await saveOrDownloadBlob(blob, thumbName, 'image/jpeg');
          if (res.ok) {
            triggerHaptic('success');
            setSaveNotice('تم حفظ صورة الغلاف (JPG) بدقة الفيديو الكاملة.');
          } else if (res.error) {
            triggerHaptic('error');
            setSaveNotice(`تعذر حفظ الغلاف: ${res.error}`);
          }
        }
        return;
      }

      const targetSlides = getActiveTargetSlides();
      const targetTemplate = getActiveTargetTemplate();
      const schedules = computeProjectTimeline(
        targetSlides,
        project.timing,
        project.audio,
        targetTemplate
      );
      const sched = schedules[0];
      const captureTime = sched
        ? sched.startTime +
          sched.tThinkingStart +
          Math.min(1.1, project.timing.thinkingDuration * 0.25)
        : 0.5;
      const blob = await exportThumbnailJpg(
        targetSlides,
        targetTemplate,
        project.timing,
        project.audio,
        captureTime
      );
      if (blob) {
        const thumbName = `quiz-cover-${Date.now()}.jpg`;
        const res = await saveOrDownloadBlob(blob, thumbName, 'image/jpeg');
        if (res.ok) {
          triggerHaptic('success');
          setSaveNotice('تم حفظ صورة الغلاف (JPG) بدقة الفيديو الكاملة.');
        } else if (res.error) {
          triggerHaptic('error');
          setSaveNotice(`تعذر حفظ الغلاف: ${res.error}`);
        }
      }
    } finally {
      setIsCapturingThumb(false);
    }
  };

  const canNativeShare = !!result && canShareNatively(fileName, result.mimeType, result.blob);
  const runningInAndroidApk = isAndroidNativeApp();
  const ytNativeMode = getYouTubeNativeMode();

  const handleShareVideo = async (copyMetadataFirst = false) => {
    if (!result || isSaving) return;
    triggerHaptic('medium');
    if (copyMetadataFirst) {
      try {
        await navigator.clipboard.writeText(
          `${publishKit.title}\n\n${publishKit.description}`.trim()
        );
        setSaveNotice('تم نسخ العنوان والوصف، اختر تطبيق YouTube من قائمة المشاركة لإكمال النشر.');
      } catch {
        // ignore clipboard denial
      }
    }
    try {
      setIsSaving(true);
      await shareBlobNatively(
        result.blob,
        fileName,
        result.mimeType,
        publishKit.title || 'فيديو شورتس الأسئلة',
        publishKit.title || ''
      );
    } catch {
      // User cancelled share sheet
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelAndClose = () => {
    triggerHaptic('light');
    if (abortRef.current) {
      abortRef.current.abort();
    }
    if (pptxAbortRef.current) {
      pptxAbortRef.current.abort();
    }
    onClose();
  };

  const handleSwitchScope = (nextScope: ExportScopeMode) => {
    if (nextScope === scopeMode && status !== 'idle') return;
    triggerHaptic('light');
    if (abortRef.current) {
      abortRef.current.abort();
    }
    setScopeMode(nextScope);
    if (nextScope === 'full') {
      startSingleOrFullExport('full');
    } else {
      setStatus('idle');
      setSaveNotice('');
      setErrorMsg('');
    }
  };

  const handleGeneratePublishKit = async () => {
    if (isGeneratingKit) return;
    setIsGeneratingKit(true);
    setKitError('');
    try {
      const targetSlides = isStoryStudio
        ? (project.storyScenes ?? []).map((sc, idx) => ({
            id: sc.id,
            slideType: 'storyScene' as const,
            badgeText: `المشهد ${idx + 1}`,
            question: `${sc.title || `مشهد ${idx + 1}`}: ${(sc.lines[0]?.text || '').slice(0, 90)}`,
            options: [
              sc.lines[0]?.text || '',
              sc.lines[1]?.text || '',
              sc.lines[2]?.text || '',
              sc.lines[3]?.text || '',
            ] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: project.storySettings?.endMoralTitle || '',
          }))
        : getActiveTargetSlides();
      const generated = await generateYoutubePublishKit(
        targetSlides,
        project.template.aspectRatio,
        isStoryStudio
          ? project.storyTitle || project.name
          : project.template.showIntroHook
            ? project.template.introHookText
            : undefined,
        isStoryStudio ? 'story' : 'quiz'
      );
      const hashtagsLine = generated.hashtags.join(' ');
      const fullDescription =
        hashtagsLine && !generated.description.includes(generated.hashtags[0] || '')
          ? `${generated.description}\n\n${hashtagsLine}`.trim()
          : generated.description;

      onUpdatePublishKit(() => ({
        ...generated,
        description: fullDescription,
      }));
      onUpdateTagsInput(generated.tags.join('، '));
    } catch (err) {
      setKitError(err instanceof Error ? err.message : 'تعذر توليد حزمة النشر بالذكاء الاصطناعي.');
    } finally {
      setIsGeneratingKit(false);
    }
  };

  const copyText = async (field: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const parsedTags = tagsInput
    .split(/[,،\n]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);

  const handleConfirmYouTubeUpload = async () => {
    if (!result || isUploadingYt) return;
    let publishAtIso: string | undefined;
    if (ytUseSchedule) {
      if (!ytScheduleLocal) {
        setYtError('يرجى تحديد تاريخ ووقت النشر المجدول.');
        return;
      }
      const d = new Date(ytScheduleLocal);
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now() + 60_000) {
        setYtError('اختر وقتاً مستقبلياً للجدولة (بعد دقيقة على الأقل من الآن).');
        return;
      }
      publishAtIso = d.toISOString();
    }

    setConfirmUploadOpen(false);
    setIsUploadingYt(true);
    setYtError('');
    setYtResult(null);
    setYtUploadPct(2);
    setYtUploadStage('جارٍ تجهيز الرفع...');

    try {
      const uploadRes = await uploadVideoToYouTube({
        blob: result.blob,
        mimeType: result.mimeType,
        title: publishKit.title,
        description: publishKit.description,
        tags: parsedTags,
        privacyStatus: ytPrivacy,
        publishAtIso,
        playlistId: selectedPlaylistId || undefined,
        pinnedComment: ytAutoPostComment ? publishKit.pinnedComment : undefined,
        thumbnailBlob: customThumbnailBlob,
        onProgress: (pct, txt) => {
          setYtUploadPct(pct);
          setYtUploadStage(txt);
        },
      });
      setYtResult(uploadRes);
      void recordYouTubePublishToCalendarAsync({
        projectId: projectRef.current.id,
        projectName: projectRef.current.name,
        workspaceType: projectRef.current.workspaceType,
        scheduledIso: publishAtIso,
        videoUrl: uploadRes.videoUrl,
      });
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'فشل رفع الفيديو إلى YouTube.');
    } finally {
      setIsUploadingYt(false);
    }
  };

  const dims = getCanvasDimensions(project.template);
  const isWideRatio = project.template.aspectRatio === '16:9';
  const isSquareRatio = project.template.aspectRatio === '1:1';
  const ratioLabel = isWideRatio ? '16:9' : isSquareRatio ? '1:1' : '9:16';
  const effectiveYtError = ytError || ytAuthError;
  const miniPreviewW = isWideRatio ? 240 : isSquareRatio ? 180 : 135;
  const miniPreviewH = isWideRatio ? 135 : isSquareRatio ? 180 : 240;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl overflow-hidden text-[var(--ptxt)] max-h-[94dvh] flex flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--pline)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="w-5 h-5 text-[#00B050] shrink-0" />
            <h3 className="text-base font-bold truncate">
              تصدير ونشر الفيديو ({dims.width}×{dims.height})
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <BackgroundProtectionControl compact />
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto">
          {/* Export Format, Resolution & Quality Tier Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <span className="text-[11px] font-bold text-[var(--pmuted)] shrink-0">الصيغة:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {(
                  [
                    { id: 'auto', label: 'تلقائي' },
                    { id: 'mp4', label: 'MP4' },
                    { id: 'webm', label: 'WebM' },
                  ] as { id: ExportFormatPreference; label: string }[]
                ).map((fmt) => {
                  const active = formatPref === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={status === 'rendering'}
                      onClick={() => {
                        setFormatPref(fmt.id);
                        if (scopeMode === 'full' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('full', undefined, fmt.id, resPref, qualityTier);
                        } else if (scopeMode === 'selected' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('selected', selectedSlideIndices, fmt.id, resPref, qualityTier);
                        }
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#00B050] text-white'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              <span className="text-[11px] font-bold text-[var(--pmuted)] shrink-0">الدقة:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {(
                  [
                    { id: 'auto', label: 'تلقائي' },
                    { id: '720p', label: '720p' },
                    { id: '1080p', label: '1080p' },
                  ] as { id: ExportResolutionPreference; label: string }[]
                ).map((rq) => {
                  const active = resPref === rq.id;
                  return (
                    <button
                      key={rq.id}
                      type="button"
                      disabled={status === 'rendering'}
                      onClick={() => {
                        setResPref(rq.id);
                        if (scopeMode === 'full' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('full', undefined, formatPref, rq.id, qualityTier);
                        } else if (scopeMode === 'selected' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('selected', selectedSlideIndices, formatPref, rq.id, qualityTier);
                        }
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#00B050] text-white'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {rq.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              <span className="text-[11px] font-bold text-[var(--pmuted)] shrink-0">الجودة:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                {(
                  [
                    { id: 'economy', label: 'سريع (720p)' },
                    { id: 'balanced', label: 'متوازن' },
                    { id: 'max', label: 'فائقة' },
                  ] as { id: ExportQualityTier; label: string }[]
                ).map((qt) => {
                  const active = qualityTier === qt.id;
                  return (
                    <button
                      key={qt.id}
                      type="button"
                      disabled={status === 'rendering'}
                      onClick={() => {
                        setQualityTier(qt.id);
                        if (scopeMode === 'full' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('full', undefined, formatPref, resPref, qt.id);
                        } else if (scopeMode === 'selected' && (status === 'done' || status === 'error')) {
                          startSingleOrFullExport('selected', selectedSlideIndices, formatPref, resPref, qt.id);
                        }
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#00B050] text-white'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {qt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Standalone Lossless Audio-Only WAV & Excluded Slides / Story Scenes Notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="text-[11px] text-[var(--pmuted)] leading-relaxed">
              {isStoryStudio ? (
                <span>
                  إجمالي مشاهد القصة للتصدير:{' '}
                  <strong className="text-[var(--ptxt)]">
                    {(project.storyScenes ?? []).length}
                  </strong>{' '}
                  مشهد
                </span>
              ) : skippedSlideCount > 0 ? (
                <span className="text-amber-500 dark:text-amber-300 font-bold">
                  تم استبعاد {skippedSlideCount} شريحة مؤقتاً من التصدير — سيشمل التصدير {activeSlides.length} شريحة مفعّلة.
                </span>
              ) : (
                <span>
                  إجمالي الشرائح النشطة للتصدير: <strong className="text-[var(--ptxt)]">{activeSlides.length}</strong> شريحة
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onOpenBatchProjects && (
                <button
                  type="button"
                  onClick={() => {
                    if (abortRef.current) abortRef.current.abort();
                    if (pptxAbortRef.current) pptxAbortRef.current.abort();
                    onOpenBatchProjects();
                  }}
                  title="تصدير عدة مشاريع معاً في فيديو واحد أو كفيديوهات متتالية"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer shrink-0"
                >
                  <Layers className="w-3.5 h-3.5 text-[#00B050]" />
                  <span>تصدير عدة مشاريع</span>
                </button>
              )}
              <button
                type="button"
                disabled={isExportingPptx}
                onClick={() => void handleExportPptx()}
                title="تصدير عرض تقديمي PowerPoint (.pptx) شامل للصور والأصوات والتبديل التلقائي بدون انتظار ترميز الفيديو"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-amber-500/50 hover:border-amber-400 disabled:opacity-50 text-[11px] font-bold text-[var(--ptxt)] cursor-pointer shrink-0"
              >
                {isExportingPptx ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                ) : (
                  <Presentation className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {isExportingPptx
                    ? `جارٍ تجهيز PowerPoint (${Math.round((pptxProgress?.progress ?? 0) * 100)}%)...`
                    : 'تصدير PowerPoint مع الأصوات (.pptx)'}
                </span>
              </button>
              {!isStoryStudio && (
                <button
                  type="button"
                  disabled={isExportingWav}
                  onClick={() => void handleDownloadWavAudioOnly()}
                  title="تصدير المسار الصوتي الكامل بدون خسارة (48kHz WAV) لبرامج المونتاج أو البودكاست"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-50 text-[11px] font-bold text-[var(--ptxt)] cursor-pointer shrink-0"
                >
                  {isExportingWav ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B050]" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#00B050]" />
                  )}
                  <span>{isExportingWav ? 'جارٍ تصدير WAV...' : 'تصدير الصوت فقط (WAV)'}</span>
                </button>
              )}
            </div>
          </div>

          {(isExportingPptx || pptxResult || (status !== 'done' && saveNotice)) && (
            <div className="flex flex-col gap-2 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35">
              {isExportingPptx && pptxProgress && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="truncate text-[var(--ptxt)]">{pptxProgress.statusText}</span>
                    <span className="font-mono-nums text-amber-400 shrink-0">
                      {Math.round(pptxProgress.progress * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--panel)] overflow-hidden border border-[var(--pline)]">
                    <div
                      className="h-full bg-amber-400 transition-all duration-150"
                      style={{ width: `${Math.round(pptxProgress.progress * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {status !== 'done' && saveNotice && (
                <p
                  className={`text-xs leading-relaxed break-words ${
                    saveNotice.startsWith('تعذر')
                      ? 'text-rose-500 dark:text-rose-300'
                      : 'text-[#00B050] dark:text-[#6ee7b7]'
                  }`}
                >
                  {saveNotice}
                </p>
              )}

              {pptxResult && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--pmuted)]">
                    PowerPoint جاهز: <strong className="text-[var(--ptxt)]">{pptxResult.slideCount}</strong> شريحة
                    {pptxResult.hasAudio ? ` · ${pptxResult.audioSlideCount} بصوت مدمج` : ''} ·{' '}
                    {(pptxResult.blob.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleDownloadPptxAgain()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل PowerPoint (.pptx)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Auto-Voiceover Hydration Option when slides lack narration clips */}
          {!isStoryStudio && missingVoiceoverCount > 0 && (
            <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#00B050]/10 border border-[#00B050]/40 cursor-pointer">
              <div className="flex items-center gap-2 min-w-0">
                <Volume2 className="w-4 h-4 text-[#00B050] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--ptxt)]">
                    توليد التعليق الصوتي تلقائياً للمشاهد ({missingVoiceoverCount}) قبل التصدير
                  </p>
                  <p className="text-[10.5px] text-[var(--pmuted)]">
                    يضيف صوت المعلق ({project.preferredAiVoice || 'Kore'}) ويحفظه على المشروع
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                disabled={status === 'rendering'}
                checked={autoHydrateVoiceOnExport}
                onChange={(e) => setAutoHydrateVoiceOnExport(e.target.checked)}
                className="w-4 h-4 accent-[#00B050] shrink-0"
              />
            </label>
          )}

          {/* Pre-Export Pacing, Density & Safe-Zone Analyzer (Quiz Studio) */}
          {!isStoryStudio && (
            <div
              className={`rounded-xl border px-3 py-2.5 ${
                analysisReport.hasCritical
                  ? 'bg-rose-500/10 border-rose-500/40'
                  : analysisReport.warningCount > 0
                    ? 'bg-amber-500/10 border-amber-500/35'
                    : 'bg-[#00B050]/10 border-[#00B050]/35'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setAnalyzerOpen((v) => !v)}
                  className="flex items-center gap-2 text-xs font-extrabold cursor-pointer min-w-0"
                >
                  {analysisReport.hasCritical || analysisReport.warningCount > 0 ? (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        analysisReport.hasCritical ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#00B050] shrink-0" />
                  )}
                  <span className="truncate">
                    {analysisReport.hasCritical
                      ? `فحص الجاهزية: تنبيه مهم قبل التصدير`
                      : analysisReport.warningCount > 0
                        ? `فحص التوقيت والازدحام (${analysisReport.warningCount} ملاحظات)`
                        : `فحص الجاهزية: متوازن وجاهز (${analysisReport.totalDurationSec.toFixed(1)} ث)`}
                  </span>
                  {analyzerOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[var(--pmuted)] shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--pmuted)] shrink-0" />
                  )}
                </button>

                {analysisReport.fixableCount > 0 && onApplyQuickFixProject && (
                  <button
                    type="button"
                    onClick={() => {
                      const fixed = applyAnalyzerAutoFixes(project);
                      onApplyQuickFixProject(fixed);
                      setSaveNotice('تم تطبيق الإصلاح التلقائي للتوقيت والموضع بنجاح ✓');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Wrench className="w-3 h-3" />
                    <span>إصلاح تلقائي ({analysisReport.fixableCount})</span>
                  </button>
                )}
              </div>

              {analyzerOpen && (
                <div className="mt-2.5 pt-2 border-t border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                  {analysisReport.issues.map((issue) => (
                    <div
                      key={issue.id}
                      className="text-[11px] leading-relaxed flex items-start gap-2"
                    >
                      <span
                        className={`font-extrabold shrink-0 ${
                          issue.severity === 'critical'
                            ? 'text-rose-400'
                            : issue.severity === 'warn'
                              ? 'text-amber-300'
                              : 'text-[#6ee7b7]'
                        }`}
                      >
                        {issue.severity === 'critical'
                          ? 'تنبيه:'
                          : issue.severity === 'warn'
                            ? 'ملاحظة:'
                            : 'جاهز:'}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--ptxt)]">{issue.title}</p>
                        <p className="text-[10.5px] text-[var(--pmuted)]">{issue.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Export Scope Switcher (Quiz Studio) */}
          {!isStoryStudio && (
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <button
                type="button"
                onClick={() => handleSwitchScope('full')}
                className={`flex-1 min-w-[90px] py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  scopeMode === 'full'
                    ? 'bg-[#00B050] text-white'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                الفيديو الكامل
              </button>
              <button
                type="button"
                onClick={() => handleSwitchScope('dualRatio')}
                className={`flex-1 min-w-[115px] py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  scopeMode === 'dualRatio'
                    ? 'bg-[#00B050] text-white'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                تصدير ثلاثي الأبعاد 🎬
              </button>
              {project.slides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSwitchScope('selected')}
                    className={`flex-1 min-w-[115px] py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      scopeMode === 'selected'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    أسئلة مختارة ({selectedSlideIndices.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchScope('splitBatch')}
                    className={`flex-1 min-w-[90px] py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      scopeMode === 'splitBatch'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    كل سؤال مستقل
                  </button>
                </>
              )}
            </div>
          )}

          {!isStoryStudio && status === 'idle' && scopeMode === 'dualRatio' && (
            <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <div className="flex items-start gap-2 text-xs text-[var(--ptxt)] leading-relaxed">
                <Layers className="w-4 h-4 text-[#00B050] shrink-0 mt-0.5" />
                <span>
                  تصدير متعدد الأبعاد بضغطة واحدة مع إعادة ضبط التخطيط تلقائياً: يُنتج{' '}
                  <strong>9:16 للشورتس</strong> و<strong>16:9 ليوتيوب الأفقي</strong>
                  {includeSquareTrio ? <> و<strong>1:1 مربع لإنستغرام</strong></> : null} بنفس الأسئلة والأصوات.
                </span>
              </div>
              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer text-[11px] font-bold text-[var(--ptxt)]">
                <input
                  type="checkbox"
                  checked={includeSquareTrio}
                  onChange={(e) => setIncludeSquareTrio(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#00B050] rounded cursor-pointer shrink-0"
                />
                <span>تضمين نسخة مربعة 1:1 (لإنستغرام ومنصة X — إجمالي 3 فيديوهات)</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void startDualAspectExport()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                >
                  {includeSquareTrio
                    ? 'بدء التصدير الثلاثي (9:16 + 16:9 + 1:1)'
                    : 'بدء التصدير المزدوج (9:16 + 16:9)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadSrt()}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#00B050]" />
                  <span>ملف ترجمة SRT</span>
                </button>
              </div>
            </div>
          )}

          {/* Idle controls for custom selected subset of slides (2, 3, or any chosen slides combined) */}
          {!isStoryStudio && status === 'idle' && scopeMode === 'selected' && (
            <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--ptxt)]">
                  اختر سؤالين أو ثلاثة أو أي مجموعة أسئلة لتصديرها معاً في ملف واحد:
                </span>
                <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSlideIndices(project.slides.slice(0, Math.min(2, project.slides.length)).map((_, i) => i))
                    }
                    className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] font-bold cursor-pointer"
                  >
                    أول سؤالين
                  </button>
                  {project.slides.length >= 3 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSlideIndices([0, 1, 2])}
                      className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] font-bold cursor-pointer"
                    >
                      أول 3 أسئلة
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedSlideIndices(project.slides.map((_, i) => i))}
                    className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] font-bold cursor-pointer"
                  >
                    الكل ({project.slides.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSlideIndices([])}
                    className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] font-bold cursor-pointer"
                  >
                    مسح
                  </button>
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--pline)] bg-[var(--panel)] divide-y divide-[var(--pline)]">
                {project.slides.map((sl, i) => {
                  const checked = selectedSlideIndices.includes(i);
                  return (
                    <label
                      key={sl.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition-colors ${
                        checked ? 'bg-[#00B050]/10' : 'hover:bg-[var(--surface)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectedSlideIndex(i)}
                          className="w-4 h-4 accent-[#00B050] rounded shrink-0"
                        />
                        <span className="text-xs font-semibold truncate text-[var(--ptxt)]">
                          سؤال {i + 1}: {(sl.question || '').trim() || 'بدون نص'}
                        </span>
                      </div>
                      {sl.disabled && (
                        <span className="text-[10px] font-bold text-amber-400 shrink-0">
                          مستبعد افتراضياً
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] cursor-pointer text-[11px] font-semibold text-[var(--ptxt)]">
                <input
                  type="checkbox"
                  checked={includeIntroAndEndInSelection}
                  onChange={(e) => setIncludeIntroAndEndInSelection(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#00B050] rounded shrink-0"
                />
                <span>تضمين المقدمة التشويقية وشريحة الختام في التصدير المختار</span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={selectedSlideIndices.length === 0}
                  onClick={() => startSingleOrFullExport('selected', selectedSlideIndices)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                >
                  تصدير المختارة كفيديو واحد ({selectedSlideIndices.length})
                </button>
                <button
                  type="button"
                  disabled={selectedSlideIndices.length === 0 || isExportingPptx}
                  onClick={() => void handleExportPptx()}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--panel)] border border-amber-500/50 hover:border-amber-400 disabled:opacity-45 text-xs font-bold cursor-pointer"
                >
                  <Presentation className="w-4 h-4 text-amber-400" />
                  <span>PowerPoint ({selectedSlideIndices.length})</span>
                </button>
              </div>
            </div>
          )}

          {!isStoryStudio && status === 'idle' && scopeMode === 'splitBatch' && (
            <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <div className="flex items-start gap-2 text-xs text-[var(--ptxt)] leading-relaxed">
                <Layers className="w-4 h-4 text-[#00B050] shrink-0 mt-0.5" />
                <span>
                  سيتم تجهيز وحفظ <strong>{activeSlides.length} فيديوهات شورتس مستقلة</strong>{' '}
                  (سؤال واحد في كل فيديو) بنفس التصميم والأصوات تباعاً.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void startSplitBatchExport()}
                className="w-full py-2.5 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
              >
                تصدير وتنزيل كل الأسئلة ({activeSlides.length} فيديو)
              </button>
            </div>
          )}

          {status === 'rendering' && (
            <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <div className="shrink-0 rounded-lg overflow-hidden border border-[var(--pline)] bg-black/80 flex items-center justify-center">
                <canvas
                  ref={livePreviewCanvasRef}
                  width={miniPreviewW}
                  height={miniPreviewH}
                  className={isWideRatio ? 'w-24 h-[54px] object-contain' : 'w-[54px] h-24 object-contain'}
                />
              </div>
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="truncate font-semibold">{progress.statusText || 'جارٍ التحضير...'}</span>
                  <span className="font-mono-nums text-[#00B050] font-bold shrink-0">
                    {Math.round(progress.progress * 100)}%
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[var(--panel)] overflow-hidden border border-[var(--pline)]">
                  <div
                    className="h-full bg-[#00B050] transition-all duration-150"
                    style={{ width: `${Math.round(progress.progress * 100)}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between text-[11px] text-[var(--pmuted)] gap-2">
                  <span className="truncate">
                    {progress.engineLabel || `${ratioLabel} · دمج صوت وصورة`}
                    {(() => {
                      if (renderPhaseStartedPerfRef.current <= 0 || progress.stage !== 'rendering') {
                        return null;
                      }
                      const renderRatio = Math.max(0, Math.min(1, (progress.progress - 0.05) / 0.87));
                      const remMs = estimateRemainingMs(
                        performance.now() - renderPhaseStartedPerfRef.current,
                        renderRatio,
                        'rendering'
                      );
                      return remMs !== null ? ` · المتبقي ~${formatDurationCompact(remMs)}` : null;
                    })()}
                  </span>
                  <span className="font-mono-nums shrink-0">
                    {progress.currentTime.toFixed(1)} / {progress.totalDuration.toFixed(1)} ث
                  </span>
                </div>
                {progress.engineLabel?.includes('MediaRecorder') && (
                  <p className="text-[10.5px] text-amber-500 dark:text-amber-300 leading-relaxed">
                    يعمل المتصفح حالياً بالمسجل الاحتياطي (سرعة 1× مساوية لمدة الفيديو).
                  </p>
                )}
              </div>
            </div>
          )}

          {status === 'done' && videoUrl && result && (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#00B050]">
                <CheckCircle2 className="w-5 h-5" />
                <span>
                  {scopeMode === 'dualRatio'
                    ? thirdResult
                      ? 'تم تجهيز النسخ الثلاث (9:16 + 16:9 + 1:1) بنجاح'
                      : 'تم تجهيز النسختين (9:16 + 16:9) بنجاح'
                    : scopeMode === 'splitBatch'
                      ? `تم تجهيز وتنزيل ${batchDoneCount} فيديو بنجاح`
                      : 'تم تجهيز الفيديو بنجاح مع الأصوات'}
                </span>
              </div>

              <div className="w-full max-h-[250px] flex justify-center gap-2 bg-black rounded-xl overflow-hidden border border-[var(--pline)]">
                <video
                  src={videoUrl}
                  controls
                  playsInline
                  className="h-[240px] w-auto object-contain"
                />
                {secondVideoUrl && (
                  <video
                    src={secondVideoUrl}
                    controls
                    playsInline
                    className="h-[240px] w-auto object-contain border-r border-white/10"
                  />
                )}
                {thirdVideoUrl && (
                  <video
                    src={thirdVideoUrl}
                    controls
                    playsInline
                    className="h-[240px] w-auto object-contain border-r border-white/10"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pmuted)]">
                <span>
                  الصيغة: <strong className="text-[var(--ptxt)]">{result.extension.toUpperCase()}</strong>
                  {result.width && result.height ? ` · ${result.width}×${result.height}` : ''}
                  {result.fps ? ` (${result.fps}fps)` : ''}
                </span>
                {result.engineLabel && <span className="truncate">{result.engineLabel}</span>}
                <span className="font-mono-nums">
                  الحجم: {(result.blob.size / (1024 * 1024)).toFixed(2)} MB
                  {secondResult ? ` · 16:9: ${(secondResult.blob.size / (1024 * 1024)).toFixed(2)} MB` : ''}
                  {thirdResult ? ` · 1:1: ${(thirdResult.blob.size / (1024 * 1024)).toFixed(2)} MB` : ''}
                </span>
              </div>

              {result.usedFallback && result.fallbackReason && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                  {result.fallbackReason}
                </div>
              )}

              {saveNotice && (
                <div
                  className={`px-3 py-2 rounded-xl border text-xs leading-relaxed break-words ${
                    saveNotice.startsWith('تعذر')
                      ? 'bg-rose-500/12 border-rose-500/35 text-rose-600 dark:text-rose-300'
                      : 'bg-[#00B050]/12 border-[#00B050]/35 text-[#00B050] dark:text-[#6ee7b7]'
                  }`}
                >
                  {saveNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleDownload()}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? 'جارٍ الحفظ...'
                      : secondResult
                        ? 'تنزيل نسخة الشورتس (9:16)'
                        : runningInAndroidApk
                          ? 'حفظ في المعرض / التنزيلات'
                          : 'تنزيل الفيديو'}
                  </span>
                </button>
                {secondResult && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleDownloadSecond()}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[var(--panel)] border border-[#00B050] text-[#00B050] dark:text-[#6ee7b7] hover:bg-[#00B050]/10 disabled:opacity-60 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>تنزيل نسخة يوتيوب (16:9)</span>
                  </button>
                )}
                {thirdResult && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleDownloadThird()}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[var(--panel)] border border-[var(--gold)] text-[var(--gold)] hover:bg-[var(--gold)]/10 disabled:opacity-60 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>تنزيل النسخة المربعة (1:1)</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isCapturingThumb}
                  onClick={() => void handleCaptureCover()}
                  title="حفظ صورة غلاف JPG بدقة كاملة"
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-50 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#00B050]" />
                  <span>{isCapturingThumb ? '...' : 'غلاف JPG'}</span>
                </button>
                {!isStoryStudio && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleDownloadSrt()}
                      title="تنزيل ملف الترجمة الزمنية (.srt) المتوافق مع YouTube"
                      className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold transition-colors cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-[var(--gold)]" />
                      <span>ترجمة SRT</span>
                    </button>
                    <button
                      type="button"
                      disabled={isExportingWav}
                      onClick={() => void handleDownloadWavAudioOnly()}
                      title="تصدير المسار الصوتي الكامل بدون خسارة (48kHz WAV) لبرامج المونتاج أو البودكاست"
                      className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-50 text-xs font-bold transition-colors cursor-pointer"
                    >
                      {isExportingWav ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#00B050]" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-[#00B050]" />
                      )}
                      <span>{isExportingWav ? '...' : 'صوت WAV'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={isExportingPptx}
                  onClick={() => void handleExportPptx()}
                  title="تصدير المشروع كعرض PowerPoint (.pptx) مع جميع الأصوات والتبديل التلقائي"
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-amber-500/45 hover:border-amber-400 disabled:opacity-50 text-xs font-bold transition-colors cursor-pointer"
                >
                  {isExportingPptx ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  ) : (
                    <Presentation className="w-4 h-4 text-amber-400" />
                  )}
                  <span>{isExportingPptx ? '...' : 'PowerPoint'}</span>
                </button>
                {canNativeShare && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleShareVideo(runningInAndroidApk)}
                    className={`flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                      runningInAndroidApk
                        ? 'w-full justify-center bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-[var(--surface)] border border-[#00B050]/40 text-[#00B050] dark:text-[#6ee7b7]'
                    }`}
                  >
                    {runningInAndroidApk && <Youtube className="w-4 h-4" />}
                    <span>
                      {runningInAndroidApk
                        ? 'مشاركة / رفع عبر تطبيق YouTube الآن (مع نسخ العنوان والوصف)'
                        : 'مشاركة / حفظ'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35">
              <p className="text-xs sm:text-sm text-rose-400 leading-relaxed">{errorMsg}</p>
              <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                إذا تعذر ترميز الفيديو على هذا الجهاز أو المتصفح، يمكنك التصدير الفوري بصيغة PowerPoint مع كامل الأصوات والتبديل التلقائي بين الشرائح.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (scopeMode === 'dualRatio') {
                      void startDualAspectExport();
                    } else if (scopeMode === 'splitBatch') {
                      void startSplitBatchExport();
                    } else if (scopeMode === 'selected') {
                      startSingleOrFullExport('selected', selectedSlideIndices);
                    } else {
                      startSingleOrFullExport('full');
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة التصدير الآن</span>
                </button>
                <button
                  type="button"
                  disabled={isExportingPptx}
                  onClick={() => void handleExportPptx()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold cursor-pointer"
                >
                  {isExportingPptx ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Presentation className="w-3.5 h-3.5" />
                  )}
                  <span>تصدير بديل: PowerPoint مع الأصوات (.pptx)</span>
                </button>
                {formatPref !== 'webm' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormatPref('webm');
                      if (scopeMode === 'dualRatio') {
                        void startDualAspectExport('webm', resPref);
                      } else if (scopeMode === 'splitBatch') {
                        void startSplitBatchExport('webm', resPref);
                      } else if (scopeMode === 'selected') {
                        startSingleOrFullExport('selected', selectedSlideIndices, 'webm', resPref);
                      } else {
                        startSingleOrFullExport('full', undefined, 'webm', resPref);
                      }
                    }}
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold text-[var(--ptxt)] cursor-pointer"
                  >
                    تجربة صيغة WebM الآمنة
                  </button>
                )}
                {resPref !== '720p' && (
                  <button
                    type="button"
                    onClick={() => {
                      setResPref('720p');
                      if (scopeMode === 'dualRatio') {
                        void startDualAspectExport(formatPref, '720p');
                      } else if (scopeMode === 'splitBatch') {
                        void startSplitBatchExport(formatPref, '720p');
                      } else if (scopeMode === 'selected') {
                        startSingleOrFullExport('selected', selectedSlideIndices, formatPref, '720p');
                      } else {
                        startSingleOrFullExport('full', undefined, formatPref, '720p');
                      }
                    }}
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold text-[var(--ptxt)] cursor-pointer"
                  >
                    تجربة دقة 720p السريعة
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1. Direct YouTube Upload Section (Always Visible) */}
          <div className="rounded-xl bg-[var(--surface)] border border-rose-500/35 p-3.5 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setYtPanelOpen((v) => !v)}
              className="flex items-center justify-between w-full text-right cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Youtube className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                  الرفع المباشر إلى قناتك على YouTube
                </span>
                {ytConnected && (
                  <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] shrink-0">
                    · {ytChannel?.title || ytEmail || 'متصل'}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-bold text-rose-500 dark:text-rose-400 shrink-0">
                {ytPanelOpen ? 'إخفاء' : 'فتح'}
              </span>
            </button>

            {ytPanelOpen && (
              <div className="flex flex-col gap-3 pt-2 border-t border-[var(--pline)]">
                {!ytConnected ? (
                  ytNativeMode === 'standalone-apk' ? (
                    <div className="flex flex-col gap-2.5 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--pmuted)] leading-relaxed">
                      <p className="font-bold text-[var(--ptxt)]">
                        النشر أو تسجيل الدخول من تطبيق الأندرويد (APK):
                      </p>
                      <button
                        type="button"
                        onClick={() => launchWebLinkLoginForApk(getWebLoginBaseUrl())}
                        className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-white hover:bg-[#f8f9fa] text-[#1f1f1f] border border-[#747775]/45 text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-4 h-4 text-[#4285F4]" />
                        <span>تسجيل الدخول عبر رابط الموقع (Chrome) والعودة للتطبيق</span>
                      </button>
                      <p>
                        أو بعد اكتمال التصدير بالأعلى، يُحفظ الفيديو تلقائياً في المعرض ويمكنك ضغط زر{' '}
                        <strong className="text-rose-400">«مشاركة / رفع عبر تطبيق YouTube الآن»</strong>{' '}
                        لإرسال الفيديو مباشرة إلى تطبيق يوتيوب.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                        اختر أي حساب Google أو قناة يوتيوب تريد الرفع عليها:
                      </p>
                      <GoogleSignInButton
                        loading={isConnectingYt}
                        label="تسجيل الدخول بحساب Google / ربط قناة"
                        onClick={() => void onConnectYouTube()}
                      />
                    </div>
                  )
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                      <div className="flex items-center gap-2 min-w-0">
                        {ytChannel?.thumbnailUrl ? (
                          <img
                            src={ytChannel.thumbnailUrl}
                            alt={ytChannel.title}
                            className="w-7 h-7 rounded-full shrink-0"
                          />
                        ) : (
                          <Youtube className="w-4 h-4 text-rose-500 shrink-0" />
                        )}
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-bold truncate">
                            {ytChannel?.title || 'حساب Google متصل'}
                          </span>
                          {ytEmail && (
                            <span className="text-[10px] text-[var(--pmuted)] truncate" dir="ltr">
                              {ytEmail}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isConnectingYt}
                          onClick={() => void onConnectYouTube()}
                          className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10px] font-bold cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 text-[#00B050] ${isConnectingYt ? 'animate-spin' : ''}`} />
                          <span>تبديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDisconnectYouTube()}
                          className="flex items-center gap-1 text-[11px] text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>خروج</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'private', label: 'خاص (آمن)' },
                          { id: 'unlisted', label: 'غير مدرج' },
                          { id: 'public', label: 'علني مباشرة' },
                        ] as { id: YouTubePrivacyStatus; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={ytUseSchedule}
                          onClick={() => onChangePrivacy(opt.id)}
                          className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                            !ytUseSchedule && ytPrivacy === opt.id
                              ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                              : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ytUseSchedule}
                          onChange={(e) => onChangeUseSchedule(e.target.checked)}
                          className="accent-[#00B050]"
                        />
                        <CalendarClock className="w-3.5 h-3.5 text-[var(--gold)]" />
                        <span>جدولة موعد النشر</span>
                      </label>
                      {ytUseSchedule && (
                        <input
                          type="datetime-local"
                          value={ytScheduleLocal}
                          onChange={(e) => onChangeScheduleLocal(e.target.value)}
                          className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px]"
                        />
                      )}
                    </div>

                    {ytPlaylists.length > 0 && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-[var(--pmuted)]">
                          إضافة إلى قائمة تشغيل (اختياري):
                        </span>
                        <select
                          value={selectedPlaylistId}
                          onChange={(e) => onSelectPlaylistId(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
                        >
                          <option value="">بدون قائمة تشغيل</option>
                          {ytPlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ytAutoPostComment}
                        onChange={(e) => onChangeAutoPostComment(e.target.checked)}
                        className="accent-[#00B050]"
                      />
                      <span>نشر التعليق التفاعلي تلقائياً تحت الفيديو (عند النشر كغير مدرج أو علني)</span>
                    </label>

                    {onOpenThumbnailStudio && (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                        <div className="flex items-center gap-2 min-w-0">
                          {customThumbnailPreviewUrl ? (
                            <img
                              src={customThumbnailPreviewUrl}
                              alt="غلاف مخصص"
                              className="w-12 h-8 rounded object-cover border border-[#00B050]/50 shrink-0"
                            />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-[var(--gold)] shrink-0" />
                          )}
                          <span className="text-[11px] font-bold truncate">
                            {customThumbnailPreviewUrl
                              ? 'غلاف مصغّر مخصص جاهز للرفع ✅'
                              : 'إرفاق غلاف مصغّر مخصص (Thumbnail)'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenThumbnailStudio();
                          }}
                          className="px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--gold)]/60 text-[10px] font-extrabold text-[var(--gold)] shrink-0 cursor-pointer"
                        >
                          {customThumbnailPreviewUrl ? 'تعديل' : 'تصميم الغلاف'}
                        </button>
                      </div>
                    )}

                    {!confirmUploadOpen && !isUploadingYt && (
                      <button
                        type="button"
                        disabled={status !== 'done' || !result}
                        onClick={() => {
                          setYtError('');
                          setConfirmUploadOpen(true);
                        }}
                        className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
                      >
                        <UploadCloud className="w-4 h-4" />
                        <span>
                          {status === 'done' && result
                            ? 'رفع الفيديو إلى YouTube'
                            : 'بانتظار اكتمال تجهيز الفيديو للرفع...'}
                        </span>
                      </button>
                    )}

                    {confirmUploadOpen && !isUploadingYt && (
                      <div className="p-3 rounded-xl bg-[var(--panel)] border border-amber-500/45 flex flex-col gap-2.5">
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                          تأكيد النشر على قناة YouTube:
                        </p>
                        <ul className="text-[11px] text-[var(--pmuted)] space-y-1">
                          <li>
                            • القناة: {ytChannel?.title || 'القناة المتصلة'}
                            {ytEmail ? ` (${ytEmail})` : ''}
                          </li>
                          <li>• العنوان: {publishKit.title}</li>
                          <li>
                            • الحالة:{' '}
                            {ytUseSchedule
                              ? `مجدول (${ytScheduleLocal})`
                              : ytPrivacy === 'public'
                                ? 'علني (يظهر للجميع فوراً)'
                                : ytPrivacy === 'unlisted'
                                  ? 'غير مدرج'
                                  : 'خاص (يظهر لك فقط)'}
                          </li>
                          <li>
                            • التعليق التلقائي:{' '}
                            {ytAutoPostComment && publishKit.pinnedComment.trim()
                              ? 'مفعّل'
                              : 'غير مفعّل'}
                          </li>
                        </ul>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleConfirmYouTubeUpload()}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>تأكيد الرفع الآن</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmUploadOpen(false)}
                            className="px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs font-semibold cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    )}

                    {isUploadingYt && (
                      <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
                        <div className="flex items-center justify-between text-[11px]">
                          <span>{ytUploadStage}</span>
                          <span className="font-mono-nums font-bold text-[#00B050]">
                            {ytUploadPct}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div
                            className="h-full bg-rose-500 transition-all duration-150"
                            style={{ width: `${ytUploadPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {effectiveYtError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-[11px] text-rose-600 dark:text-rose-300 leading-relaxed">
                    {effectiveYtError}
                  </div>
                )}

                {ytResult && (
                  <div className="p-3 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                        تم رفع الفيديو إلى YouTube بنجاح!
                      </span>
                      <a
                        href={ytResult.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] text-white text-[11px] font-bold"
                      >
                        <span>فتح الفيديو</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {ytResult.thumbnailApplied && (
                      <p className="text-[11px] text-[#00B050] dark:text-[#6ee7b7] font-bold">
                        ✓ تم رفع وتعيين صورة الغلاف المصغّر المخصصة بنجاح!
                      </p>
                    )}
                    {ytResult.thumbnailNote && (
                      <p className="text-[11px] text-amber-300 leading-relaxed">
                        {ytResult.thumbnailNote}
                      </p>
                    )}
                    {ytResult.commentNote && (
                      <p className="text-[11px] text-[var(--ptxt)] leading-relaxed">
                        {ytResult.commentNote}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. AI YouTube Publishing Kit Section (Always Visible) */}
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--gold)]" />
                <span className="text-xs font-extrabold text-[var(--ptxt)]">
                  حزمة النشر على YouTube (عنوان · وصف · هاشتاغات · تعليق)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isGeneratingKit}
                  onClick={() => void handleGeneratePublishKit()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                >
                  {isGeneratingKit ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isGeneratingKit ? 'جارٍ التوليد...' : 'توليد بالذكاء الاصطناعي'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      'all',
                      `العنوان:\n${publishKit.title}\n\nالوصف:\n${publishKit.description}\n\nالكلمات المفتاحية:\n${tagsInput}\n\nالتعليق المثبت:\n${publishKit.pinnedComment}`
                    )
                  }
                  className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold cursor-pointer"
                >
                  {copiedField === 'all' ? (
                    <Check className="w-3.5 h-3.5 text-[#00B050]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--gold)]" />
                  )}
                  <span>{copiedField === 'all' ? 'تم النسخ' : 'نسخ الكل'}</span>
                </button>
              </div>
            </div>

            {kitError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-[11px] text-rose-600 dark:text-rose-300">
                {kitError}
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">عنوان الفيديو</span>
                  <button
                    type="button"
                    onClick={() => void copyText('title', publishKit.title)}
                    className="text-[10px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'title' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'title' ? 'نُسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={publishKit.title}
                  onChange={(e) =>
                    onUpdatePublishKit((p) => ({ ...p, title: e.target.value }))
                  }
                  maxLength={100}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">
                    الوصف والهاشتاغات
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('desc', publishKit.description)}
                    className="text-[10px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'desc' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'desc' ? 'نُسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={publishKit.description}
                  onChange={(e) =>
                    onUpdatePublishKit((p) => ({ ...p, description: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none resize-y"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">
                    الكلمات المفتاحية (Tags - مفصولة بفاصلة)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('tags', tagsInput)}
                    className="text-[10px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'tags' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'tags' ? 'نُسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => onUpdateTagsInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">
                    التعليق التفاعلي الجاهز للتثبيت
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('comment', publishKit.pinnedComment)}
                    className="text-[10px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'comment' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'comment' ? 'نُسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={publishKit.pinnedComment}
                  onChange={(e) =>
                    onUpdatePublishKit((p) => ({ ...p, pinnedComment: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelAndClose}
            className="w-full py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs font-semibold transition-colors cursor-pointer"
          >
            {status === 'rendering' ? 'إلغاء التصدير وإغلاق' : 'إغلاق'}
          </button>
        </div>
      </div>
    </div>
  );
};
