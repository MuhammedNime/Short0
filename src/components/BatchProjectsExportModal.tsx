import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Layers,
  Loader2,
  Presentation,
  Square,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { exportProjectToPptx } from '../canvas/pptxExporter';
import {
  ExportFormatPreference,
  ExportResolutionPreference,
  exportQuizVideo,
  exportStoryVideo,
} from '../canvas/videoExporter';
import {
  YouTubeChannelInfo,
  YouTubePrivacyStatus,
  uploadVideoToYouTube,
} from '../services/youtubeClient';
import {
  ProjectSummary,
  listProjectsFromStore,
  loadProjectById,
  saveProjectToStore,
} from '../storage/projectStore';
import {
  ProjectWorkspaceType,
  QuizProject,
  WORKSPACE_TYPES,
  inferProjectWorkspaceType,
} from '../types/quiz';
import { recordYouTubePublishToCalendarAsync } from '../storage/calendarStore';
import { mergeQuizProjectsForCombinedExport } from '../utils/exportSelection';
import { saveOrDownloadBlob } from '../utils/nativeDownload';

interface BatchProjectsExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeWorkspaceType: ProjectWorkspaceType;
  currentProject: QuizProject;
  ytConnected: boolean;
  ytChannel: YouTubeChannelInfo | null;
  ytPrivacy: YouTubePrivacyStatus;
  onConnectYouTube: () => Promise<void>;
  onCompleted?: (message: string) => void;
}

interface BatchUploadItemResult {
  projectId: string;
  name: string;
  videoUrl?: string;
  scheduledIso?: string;
  downloadedFile?: string;
}

type BatchExportMode = 'separate' | 'merged';

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function getDefaultPeakScheduleLocal(): string {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  next.setHours(18, 0, 0, 0);
  return toLocalDateTimeInputValue(next);
}

function sanitizeExportFileName(rawName: string, fallback = 'video'): string {
  return rawName.replace(/[^\w\u0600-\u06FF-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

function buildFallbackMetadata(proj: QuizProject): {
  title: string;
  description: string;
  tags: string[];
  pinnedComment: string;
} {
  if (proj.publishKit?.title) {
    return {
      title: proj.publishKit.title,
      description: proj.publishKit.description,
      tags: proj.publishKit.tags,
      pinnedComment: proj.publishKit.pinnedComment,
    };
  }
  const wsType = inferProjectWorkspaceType(proj);
  const firstText = (
    proj.slides[0]?.question ||
    proj.storyScenes?.[0]?.title ||
    proj.name ||
    'تحدي سريع'
  ).trim();
  const shortTitle =
    firstText.length > 72 ? `${firstText.slice(0, 69)}...` : firstText;
  const suffix = wsType === 'reminder' ? '#أدعية #قرآن #تذكير' : '#Shorts #تحدي #معلومات';
  const snippetLines =
    proj.studioMode === 'storyStudio'
      ? (proj.storyScenes ?? []).slice(0, 4).map((sc, i) => `${i + 1}. ${sc.title}`)
      : proj.slides.slice(0, 4).map((s, i) => `${i + 1}. ${s.question}`);
  return {
    title: `${shortTitle} ${wsType === 'reminder' ? '🌙' : '⚡'}`.slice(0, 96),
    description: `${proj.name}\n\n${snippetLines.join('\n')}\n\n${suffix}`,
    tags:
      wsType === 'reminder'
        ? ['أدعية', 'قرآن', 'أذكار', 'Shorts', 'إسلاميات']
        : ['مسابقات', 'أسئلة_ثقافية', 'تحدي', 'Shorts', 'اختبر_معلوماتك'],
    pinnedComment:
      wsType === 'reminder'
        ? 'آمين يا رب العالمين 🤲 اكتب دعاءً في التعليقات ليؤمّن عليه الجميع.'
        : 'كم سؤالاً عرفت إجابته قبل انتهاء الوقت؟ اكتب نتيجتك في التعليقات! 👇',
  };
}

async function exportSingleProjectVideo(
  proj: QuizProject,
  onProgress: (progressRatio: number) => void,
  signal: AbortSignal,
  options: {
    formatPreference: ExportFormatPreference;
    resolutionPreference: ExportResolutionPreference;
    includeAudio: boolean;
  }
) {
  if (proj.studioMode === 'storyStudio') {
    return await exportStoryVideo(
      proj,
      (p) => onProgress(p.progress),
      signal,
      options
    );
  }
  return await exportQuizVideo(
    proj.slides,
    proj.template,
    proj.timing,
    proj.audio,
    (p) => onProgress(p.progress),
    signal,
    options
  );
}

export const BatchProjectsExportModal: React.FC<BatchProjectsExportModalProps> = ({
  isOpen,
  onClose,
  activeWorkspaceType,
  currentProject,
  ytConnected,
  ytChannel,
  ytPrivacy,
  onConnectYouTube,
  onCompleted,
}) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [scopeFilter, setScopeFilter] = useState<'workspace' | 'all'>('workspace');
  const [batchMode, setBatchMode] = useState<BatchExportMode>('separate');
  const [mergedTitle, setMergedTitle] = useState('');
  const [includeRoundDividers, setIncludeRoundDividers] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [resolutionPref, setResolutionPref] = useState<ExportResolutionPreference>('720p');
  const [formatPref, setFormatPref] = useState<ExportFormatPreference>('auto');
  const [useStaggerSchedule, setUseStaggerSchedule] = useState(true);
  const [scheduleStartLocal, setScheduleStartLocal] = useState(getDefaultPeakScheduleLocal);
  const [intervalHours, setIntervalHours] = useState<number>(12);
  const [privacyMode, setPrivacyMode] = useState<YouTubePrivacyStatus>(ytPrivacy);

  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [results, setResults] = useState<BatchUploadItemResult[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const activeWorkspaceMeta =
    WORKSPACE_TYPES.find((w) => w.id === activeWorkspaceType) ?? WORKSPACE_TYPES[0];

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setResults([]);
    setStatusText('');
    setProgressPct(0);
    setPrivacyMode(ytPrivacy);

    void saveProjectToStore(currentProject, {
      preserveUpdatedAt: (currentProject.updatedAt || 0) === 0,
    })
      .then(() => listProjectsFromStore())
      .then((list) => {
        setProjects(list);
        const matching = list.filter(
          (p) => (p.workspaceType ?? 'quiz4') === activeWorkspaceType
        );
        const initialSelection =
          matching.length > 0
            ? matching.slice(0, 5).map((p) => p.id)
            : [currentProject.id];
        setSelectedIds(new Set(initialSelection));
      });
  }, [isOpen, currentProject, activeWorkspaceType, ytPrivacy]);

  const visibleProjects = useMemo(() => {
    if (scopeFilter === 'all') return projects;
    return projects.filter((p) => (p.workspaceType ?? 'quiz4') === activeWorkspaceType);
  }, [projects, scopeFilter, activeWorkspaceType]);

  const orderedSelectedProjects = useMemo(
    () => visibleProjects.filter((p) => selectedIds.has(p.id)),
    [visibleProjects, selectedIds]
  );

  const selectedStoryCount = useMemo(
    () =>
      orderedSelectedProjects.filter((p) => p.studioMode === 'storyStudio').length,
    [orderedSelectedProjects]
  );
  const selectedQuizCount = orderedSelectedProjects.length - selectedStoryCount;
  const mergeActionDisabled =
    orderedSelectedProjects.length === 0 ||
    (batchMode === 'merged' && selectedQuizCount === 0);

  if (!isOpen) return null;

  const toggleProjectId = (id: string) => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (isRunning) return;
    setSelectedIds(new Set(visibleProjects.map((p) => p.id)));
  };

  const handleClearSelection = () => {
    if (isRunning) return;
    setSelectedIds(new Set());
  };

  const handleAbort = () => {
    abortRef.current?.abort();
    setStatusText('تم إيقاف الدفعة بناءً على طلبك.');
    setIsRunning(false);
  };

  const loadOrderedProjects = async (signal: AbortSignal): Promise<QuizProject[]> => {
    const loadedList: QuizProject[] = [];
    for (const summary of orderedSelectedProjects) {
      if (signal.aborted) break;
      const loaded =
        summary.id === currentProject.id
          ? currentProject
          : await loadProjectById(summary.id);
      if (loaded) loadedList.push(loaded);
    }
    return loadedList;
  };

  const runBatchDownload = async () => {
    if (isRunning || mergeActionDisabled) return;
    setErrorMsg('');
    setResults([]);
    setIsRunning(true);
    setProgressPct(0);
    const controller = new AbortController();
    abortRef.current = controller;

    const doneItems: BatchUploadItemResult[] = [];
    try {
      await soundEngine.unlock().catch(() => undefined);

      if (batchMode === 'merged') {
        setStatusText('جارٍ تجميع ودمج المشاريع المختارة...');
        const loadedList = await loadOrderedProjects(controller.signal);
        if (controller.signal.aborted) return;

        const { mergedProject, includedProjectCount, skippedStoryCount } =
          mergeQuizProjectsForCombinedExport(loadedList, {
            title: mergedTitle,
            includeRoundDividers,
          });

        setStatusText(
          `تصدير فيديو واحد مدمج (${includedProjectCount} مشاريع · ${mergedProject.slides.length} مشهد)...`
        );
        const exported = await exportSingleProjectVideo(
          mergedProject,
          (ratio) => setProgressPct(Math.round(ratio * 100)),
          controller.signal,
          {
            formatPreference: formatPref,
            resolutionPreference: resolutionPref,
            includeAudio: true,
          }
        );
        const safeName = `${sanitizeExportFileName(mergedProject.name, 'merged-quiz')}.${
          exported.extension
        }`;
        await saveOrDownloadBlob(exported.blob, safeName, exported.mimeType);
        doneItems.push({
          projectId: mergedProject.id,
          name: mergedProject.name,
          downloadedFile: safeName,
        });
        setResults([...doneItems]);
        if (!controller.signal.aborted) {
          setProgressPct(100);
          const skipSuffix =
            skippedStoryCount > 0 ? ` (تم تخطي ${skippedStoryCount} قصة 3D)` : '';
          setStatusText(
            `اكتمل تصدير الفيديو المدمج من ${includedProjectCount} مشاريع بنجاح ✓${skipSuffix}`
          );
          onCompleted?.(
            `تم دمج وتصدير ${includedProjectCount} مشاريع في فيديو واحد بنجاح ✓${skipSuffix}`
          );
        }
        return;
      }

      for (let i = 0; i < orderedSelectedProjects.length; i++) {
        if (controller.signal.aborted) break;
        const summary = orderedSelectedProjects[i];
        setStatusText(
          `تصدير (${i + 1} / ${orderedSelectedProjects.length}): ${summary.name}`
        );
        const loaded =
          summary.id === currentProject.id
            ? currentProject
            : await loadProjectById(summary.id);
        if (!loaded) continue;

        const exported = await exportSingleProjectVideo(
          loaded,
          (ratio) => {
            const overall = ((i + ratio) / orderedSelectedProjects.length) * 100;
            setProgressPct(Math.round(overall));
          },
          controller.signal,
          {
            formatPreference: formatPref,
            resolutionPreference: resolutionPref,
            includeAudio: true,
          }
        );

        const safeName = `${sanitizeExportFileName(loaded.name, 'video')}.${
          exported.extension
        }`;
        await saveOrDownloadBlob(exported.blob, safeName, exported.mimeType);
        doneItems.push({
          projectId: loaded.id,
          name: loaded.name,
          downloadedFile: safeName,
        });
        setResults([...doneItems]);
      }
      if (!controller.signal.aborted) {
        setProgressPct(100);
        setStatusText(`اكتمل تصدير وتنزيل ${doneItems.length} فيديو بنجاح ✓`);
        onCompleted?.(`تم تصدير وتنزيل ${doneItems.length} مشاريع دفعة واحدة ✓`);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'توقف التصدير المتعدد.');
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const runBatchPptxExport = async () => {
    if (isRunning || mergeActionDisabled) return;
    setErrorMsg('');
    setResults([]);
    setIsRunning(true);
    setProgressPct(0);
    const controller = new AbortController();
    abortRef.current = controller;

    const doneItems: BatchUploadItemResult[] = [];
    try {
      if (batchMode === 'merged') {
        setStatusText('جارٍ تجميع المشاريع في عرض PowerPoint واحد مع الأصوات...');
        const loadedList = await loadOrderedProjects(controller.signal);
        if (controller.signal.aborted) return;

        const { mergedProject, includedProjectCount, skippedStoryCount } =
          mergeQuizProjectsForCombinedExport(loadedList, {
            title: mergedTitle,
            includeRoundDividers,
          });

        const pptxRes = await exportProjectToPptx(
          mergedProject,
          (p) => setProgressPct(Math.round((p.progress || 0) * 100)),
          controller.signal,
          {
            includeAudio: true,
            resolutionPreference: resolutionPref === '1080p' ? '1080p' : '720p',
          }
        );
        const safeName = `${sanitizeExportFileName(mergedProject.name, 'merged-quiz')}.pptx`;
        await saveOrDownloadBlob(pptxRes.blob, safeName, pptxRes.mimeType);
        doneItems.push({
          projectId: mergedProject.id,
          name: mergedProject.name,
          downloadedFile: safeName,
        });
        setResults([...doneItems]);
        if (!controller.signal.aborted) {
          setProgressPct(100);
          const skipSuffix =
            skippedStoryCount > 0 ? ` (تم تخطي ${skippedStoryCount} قصة 3D)` : '';
          setStatusText(
            `اكتمل تصدير PowerPoint المدمج (${pptxRes.slideCount} شريحة مع الأصوات) ✓${skipSuffix}`
          );
          onCompleted?.(
            `تم دمج وتصدير ${includedProjectCount} مشاريع في ملف PowerPoint واحد مع الأصوات ✓${skipSuffix}`
          );
        }
        return;
      }

      for (let i = 0; i < orderedSelectedProjects.length; i++) {
        if (controller.signal.aborted) break;
        const summary = orderedSelectedProjects[i];
        setStatusText(
          `تصدير PowerPoint (${i + 1} / ${orderedSelectedProjects.length}): ${summary.name}`
        );
        const loaded =
          summary.id === currentProject.id
            ? currentProject
            : await loadProjectById(summary.id);
        if (!loaded) continue;

        const pptxRes = await exportProjectToPptx(
          loaded,
          (p) => {
            const overall = ((i + (p.progress || 0)) / orderedSelectedProjects.length) * 100;
            setProgressPct(Math.round(overall));
          },
          controller.signal,
          {
            includeAudio: true,
            resolutionPreference: resolutionPref === '1080p' ? '1080p' : '720p',
          }
        );

        const safeName = `${sanitizeExportFileName(loaded.name, 'presentation')}.pptx`;
        await saveOrDownloadBlob(pptxRes.blob, safeName, pptxRes.mimeType);
        doneItems.push({
          projectId: loaded.id,
          name: loaded.name,
          downloadedFile: safeName,
        });
        setResults([...doneItems]);
      }

      if (!controller.signal.aborted) {
        setProgressPct(100);
        setStatusText(`اكتمل تصدير ${doneItems.length} ملف PowerPoint مع الأصوات ✓`);
        onCompleted?.(`تم تصدير ${doneItems.length} عروض PowerPoint مع الأصوات ✓`);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(
          err instanceof Error ? err.message : 'تعذر إكمال تصدير ملفات PowerPoint.'
        );
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const runBatchYouTubeUpload = async () => {
    if (isRunning || mergeActionDisabled) return;
    if (!ytConnected) {
      setErrorMsg('اربط حساب YouTube أولاً لتفعيل الرفع والجدولة المتباعدة.');
      return;
    }

    let baseMs = 0;
    if (useStaggerSchedule) {
      const parsed = new Date(scheduleStartLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() < Date.now() + 60_000) {
        setErrorMsg('يرجى اختيار تاريخ ووقت بداية مستقبلي للجدولة.');
        return;
      }
      baseMs = parsed.getTime();
    }

    setErrorMsg('');
    setResults([]);
    setIsRunning(true);
    setProgressPct(0);
    const controller = new AbortController();
    abortRef.current = controller;

    const doneItems: BatchUploadItemResult[] = [];
    try {
      await soundEngine.unlock().catch(() => undefined);

      if (batchMode === 'merged') {
        setStatusText('جارٍ دمج المشاريع المختارة للرفع على YouTube...');
        const loadedList = await loadOrderedProjects(controller.signal);
        if (controller.signal.aborted) return;

        const { mergedProject, includedProjectCount, skippedStoryCount } =
          mergeQuizProjectsForCombinedExport(loadedList, {
            title: mergedTitle,
            includeRoundDividers,
          });

        setStatusText(
          `تصدير الفيديو المدمج (${includedProjectCount} مشاريع) قبل الرفع لـ YouTube...`
        );
        const exported = await exportSingleProjectVideo(
          mergedProject,
          (ratio) => setProgressPct(Math.round(ratio * 65)),
          controller.signal,
          {
            formatPreference: formatPref,
            resolutionPreference: resolutionPref,
            includeAudio: true,
          }
        );
        if (controller.signal.aborted) return;

        const meta = buildFallbackMetadata(mergedProject);
        const publishAtIso = useStaggerSchedule
          ? new Date(baseMs).toISOString()
          : undefined;

        const uploadRes = await uploadVideoToYouTube({
          blob: exported.blob,
          mimeType: exported.mimeType,
          title: meta.title,
          description: meta.description,
          tags: meta.tags,
          privacyStatus: useStaggerSchedule ? 'private' : privacyMode,
          publishAtIso,
          pinnedComment: meta.pinnedComment,
          onProgress: (pct, stage) => {
            setProgressPct(Math.round(65 + (pct / 100) * 35));
            setStatusText(`رفع الفيديو المدمج: ${stage}`);
          },
        });

        doneItems.push({
          projectId: mergedProject.id,
          name: mergedProject.name,
          videoUrl: uploadRes.videoUrl,
          scheduledIso: publishAtIso,
        });
        void recordYouTubePublishToCalendarAsync({
          projectId: mergedProject.id,
          projectName: mergedProject.name,
          workspaceType: mergedProject.workspaceType,
          scheduledIso: publishAtIso,
          videoUrl: uploadRes.videoUrl,
        });
        setResults([...doneItems]);

        if (!controller.signal.aborted) {
          setProgressPct(100);
          const skipSuffix =
            skippedStoryCount > 0 ? ` (تم تخطي ${skippedStoryCount} قصة 3D)` : '';
          setStatusText(
            `تم رفع الفيديو المدمج (${includedProjectCount} مشاريع) على YouTube بنجاح ✓${skipSuffix}`
          );
          onCompleted?.(
            `تم دمج ${includedProjectCount} مشاريع ورفعها في فيديو واحد على YouTube ✓${skipSuffix}`
          );
        }
        return;
      }

      for (let i = 0; i < orderedSelectedProjects.length; i++) {
        if (controller.signal.aborted) break;
        const summary = orderedSelectedProjects[i];
        setStatusText(
          `تصدير ورفع (${i + 1} / ${orderedSelectedProjects.length}): ${summary.name}`
        );
        const loaded =
          summary.id === currentProject.id
            ? currentProject
            : await loadProjectById(summary.id);
        if (!loaded) continue;

        const exported = await exportSingleProjectVideo(
          loaded,
          (ratio) => {
            const overall = ((i + ratio * 0.65) / orderedSelectedProjects.length) * 100;
            setProgressPct(Math.round(overall));
          },
          controller.signal,
          {
            formatPreference: formatPref,
            resolutionPreference: resolutionPref,
            includeAudio: true,
          }
        );

        if (controller.signal.aborted) break;

        const meta = buildFallbackMetadata(loaded);
        const publishAtIso = useStaggerSchedule
          ? new Date(baseMs + i * intervalHours * 3600_000).toISOString()
          : undefined;

        const uploadRes = await uploadVideoToYouTube({
          blob: exported.blob,
          mimeType: exported.mimeType,
          title: meta.title,
          description: meta.description,
          tags: meta.tags,
          privacyStatus: useStaggerSchedule ? 'private' : privacyMode,
          publishAtIso,
          pinnedComment: meta.pinnedComment,
          onProgress: (pct, stage) => {
            const overall =
              ((i + 0.65 + (pct / 100) * 0.35) / orderedSelectedProjects.length) * 100;
            setProgressPct(Math.round(overall));
            setStatusText(`رفع ${i + 1}/${orderedSelectedProjects.length}: ${stage}`);
          },
        });

        doneItems.push({
          projectId: loaded.id,
          name: loaded.name,
          videoUrl: uploadRes.videoUrl,
          scheduledIso: publishAtIso,
        });
        void recordYouTubePublishToCalendarAsync({
          projectId: loaded.id,
          projectName: loaded.name,
          workspaceType: loaded.workspaceType,
          scheduledIso: publishAtIso,
          videoUrl: uploadRes.videoUrl,
        });
        setResults([...doneItems]);
      }

      if (!controller.signal.aborted) {
        setProgressPct(100);
        setStatusText(`تم رفع ${doneItems.length} فيديو على YouTube بنجاح ✓`);
        onCompleted?.(
          useStaggerSchedule
            ? `تم تصدير وجدولة ${doneItems.length} فيديوهات على YouTube متباعدة كل ${intervalHours} ساعة ✓`
            : `تم تصدير ورفع ${doneItems.length} فيديوهات إلى YouTube ✓`
        );
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر إكمال الرفع المتتالي.');
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      dir="rtl"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl flex flex-col overflow-hidden text-[var(--ptxt)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--pline)] bg-[var(--surface)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-5 h-5 text-[#00B050] shrink-0" />
            <div className="flex flex-col min-w-0">
              <h2 className="text-sm font-extrabold truncate">
                تصدير ودمج وجدولة عدة مشاريع
              </h2>
              <span className="text-[11px] text-[var(--pmuted)] truncate">
                صدّر المشاريع المختارة كفيديوهات أو عروض PowerPoint مستقلة، أو ادمجها معاً في فيديو واحد
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg border border-[var(--pline)] text-[var(--pmuted)] hover:text-rose-400 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          {/* 0. Batch Mode Switcher */}
          <div className="flex flex-col gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Layers className="w-4 h-4 text-[#00B050]" />
              <span>طريقة إخراج المشاريع المختارة</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setBatchMode('separate')}
                className={`px-3 py-2 rounded-xl border text-right transition-colors cursor-pointer ${
                  batchMode === 'separate'
                    ? 'bg-[#00B050]/15 border-[#00B050] text-[var(--ptxt)]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                <div className="text-xs font-extrabold">كل مشروع في ملف مستقل</div>
                <div className="text-[10px] opacity-80">
                  تصدير متتابع لكل المشاريع (يشمل المسابقات وقصص 3D)
                </div>
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setBatchMode('merged')}
                className={`px-3 py-2 rounded-xl border text-right transition-colors cursor-pointer ${
                  batchMode === 'merged'
                    ? 'bg-[#00B050]/15 border-[#00B050] text-[var(--ptxt)]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                <div className="text-xs font-extrabold">دمج المشاريع في فيديو / عرض واحد</div>
                <div className="text-[10px] opacity-80">
                  يجمع أسئلة عدة مشاريع بالترتيب داخل فيديو واحد أو PowerPoint واحد
                </div>
              </button>
            </div>

            {batchMode === 'merged' && (
              <div className="flex flex-col gap-2 pt-2 border-t border-[var(--pline)]/60">
                <input
                  type="text"
                  disabled={isRunning}
                  value={mergedTitle}
                  onChange={(e) => setMergedTitle(e.target.value)}
                  placeholder="عنوان الفيديو المدمج (اختياري — يُنشأ تلقائياً من أسماء المشاريع)"
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-semibold"
                />
                <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold">
                  <input
                    type="checkbox"
                    disabled={isRunning}
                    checked={includeRoundDividers}
                    onChange={(e) => setIncludeRoundDividers(e.target.checked)}
                    className="w-4 h-4 accent-[#00B050]"
                  />
                  <span>إضافة شريحة عنوان فاصلة باسم كل مشروع قبل أسئلته</span>
                </label>
                {selectedStoryCount > 0 && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-200">
                    ملاحظة: وضع الدمج يجمع مشاريع المسابقات والريلز النصية فقط؛ سيتم تخطي{' '}
                    {selectedStoryCount} مشروع قصة 3D عند الدمج (لتصديرها اختر &quot;كل مشروع في ملف مستقل&quot;).
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 1. Scope & Selection */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setScopeFilter('workspace')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    scopeFilter === 'workspace'
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  مشاريع {activeWorkspaceMeta.shortLabel}
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setScopeFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    scopeFilter === 'all'
                      ? 'bg-[#00B050] text-white'
                      : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  كل الأقسام ({projects.length})
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={handleSelectAllVisible}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] font-bold cursor-pointer"
                >
                  تحديد الكل ({visibleProjects.length})
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={handleClearSelection}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] font-bold cursor-pointer"
                >
                  مسح التحديد
                </button>
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--pline)] bg-[var(--surface)] divide-y divide-[var(--pline)]">
              {visibleProjects.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--pmuted)]">
                  لا توجد مشاريع في هذا النطاق.
                </div>
              ) : (
                visibleProjects.map((p) => {
                  const checked = selectedIds.has(p.id);
                  const isStory = p.studioMode === 'storyStudio';
                  const ws =
                    isStory
                      ? 'قصة 3D'
                      : WORKSPACE_TYPES.find((w) => w.id === (p.workspaceType ?? 'quiz4'))
                          ?.shortLabel || 'مسابقة';
                  return (
                    <label
                      key={p.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition-colors ${
                        checked ? 'bg-[#00B050]/10' : 'hover:bg-[var(--panel)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isRunning}
                          checked={checked}
                          onChange={() => toggleProjectId(p.id)}
                          className="w-4 h-4 accent-[#00B050] rounded shrink-0"
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-bold truncate">{p.name}</span>
                          <span className="text-[10px] text-[var(--pmuted)] font-mono-nums">
                            {ws} · {p.slideCount} مشاهد · {p.aspectRatio}
                          </span>
                        </div>
                      </div>
                      {p.id === currentProject.id && (
                        <span className="text-[10px] font-bold text-[#00B050] shrink-0">
                          المفتوح حالياً
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* 2. Export Video Quality */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-[var(--pmuted)]">دقة التصدير</span>
              <select
                value={resolutionPref}
                disabled={isRunning}
                onChange={(e) =>
                  setResolutionPref(e.target.value as ExportResolutionPreference)
                }
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold"
              >
                <option value="720p">720p HD (أسرع للدفعات)</option>
                <option value="1080p">1080p Full HD (جودة قصوى)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-[var(--pmuted)]">صيغة الملف</span>
              <select
                value={formatPref}
                disabled={isRunning}
                onChange={(e) => setFormatPref(e.target.value as ExportFormatPreference)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold"
              >
                <option value="auto">تلقائي (MP4 / WebM)</option>
                <option value="mp4">MP4</option>
                <option value="webm">WebM</option>
              </select>
            </label>
          </div>

          {/* 3. YouTube Staggered Scheduling Settings */}
          <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Youtube className="w-4 h-4 text-rose-500" />
                <span className="text-xs font-extrabold">النشر والجدولة التلقائية على YouTube</span>
              </div>
              {ytConnected ? (
                <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7]">
                  متصل: {ytChannel?.title || 'قناتي'} ✓
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => void onConnectYouTube()}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  ربط قناة YouTube
                </button>
              )}
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
              <input
                type="checkbox"
                disabled={isRunning}
                checked={useStaggerSchedule}
                onChange={(e) => setUseStaggerSchedule(e.target.checked)}
                className="w-4 h-4 accent-[#00B050]"
              />
              <CalendarClock className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>
                {batchMode === 'merged'
                  ? 'جدولة موعد نشر الفيديو المدمج'
                  : 'جدولة الفيديوهات متباعدة تلقائياً في أوقات الذروة'}
              </span>
            </label>

            {useStaggerSchedule ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--pmuted)]">موعد نشر الفيديو الأول</span>
                  <input
                    type="datetime-local"
                    disabled={isRunning}
                    value={scheduleStartLocal}
                    onChange={(e) => setScheduleStartLocal(e.target.value)}
                    dir="ltr"
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-mono-nums"
                  />
                </label>
                {batchMode === 'separate' && (
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--pmuted)]">الفاصل الزمني بين كل فيديو</span>
                    <select
                      disabled={isRunning}
                      value={intervalHours}
                      onChange={(e) => setIntervalHours(Number(e.target.value))}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold"
                    >
                      <option value={4}>كل 4 ساعات</option>
                      <option value={6}>كل 6 ساعات</option>
                      <option value={12}>كل 12 ساعة (مرتين يومياً)</option>
                      <option value={24}>كل 24 ساعة (فيديو يومياً)</option>
                    </select>
                  </label>
                )}
              </div>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--pmuted)]">خصوصية النشر الفوري</span>
                <select
                  disabled={isRunning}
                  value={privacyMode}
                  onChange={(e) => setPrivacyMode(e.target.value as YouTubePrivacyStatus)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-bold"
                >
                  <option value="private">خاص (Private)</option>
                  <option value="unlisted">غير مدرج (Unlisted)</option>
                  <option value="public">علني فوراً (Public)</option>
                </select>
              </label>
            )}
          </div>

          {/* Live Progress Bar */}
          {(isRunning || statusText) && (
            <div className="p-3 rounded-xl bg-[var(--surface)] border border-[#00B050]/40 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-bold">
                  {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B050]" />}
                  <span>{statusText}</span>
                </span>
                <span className="font-mono-nums font-extrabold text-[#00B050]">
                  {progressPct}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--panel)] overflow-hidden border border-[var(--pline)]">
                <div
                  className="h-full bg-[#00B050] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/12 border border-rose-500/40 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {results.length > 0 && (
            <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-[#00B050]/10 border border-[#00B050]/35">
              <span className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                سجل الإنجاز ({results.length}):
              </span>
              {results.map((r) => (
                <div
                  key={r.projectId}
                  className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[var(--pline)]/50 last:border-b-0"
                >
                  <span className="flex items-center gap-1.5 font-bold truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                    <span className="truncate">{r.name}</span>
                  </span>
                  {r.videoUrl ? (
                    <a
                      href={r.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-[#00B050] hover:underline font-bold shrink-0"
                    >
                      <span>فتح على YouTube</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-[10px] font-mono-nums text-[var(--pmuted)] shrink-0">
                      {r.downloadedFile}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[var(--pline)] bg-[var(--surface)] shrink-0">
          <span className="text-xs font-mono-nums text-[var(--pmuted)]">
            المحدد: <strong className="text-[var(--ptxt)]">{orderedSelectedProjects.length}</strong> مشروع
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={handleAbort}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>إيقاف الدفعة</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={mergeActionDisabled}
                  onClick={() => void runBatchPptxExport()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] hover:border-amber-400 disabled:opacity-45 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Presentation className="w-4 h-4 text-amber-400" />
                  <span>
                    {batchMode === 'merged' ? 'PowerPoint واحد مدمج' : 'تصدير PowerPoint للكل'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={mergeActionDisabled}
                  onClick={() => void runBatchDownload()}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-45 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4 text-[#00B050]" />
                  <span>
                    {batchMode === 'merged' ? 'دمج وتنزيل فيديو واحد' : 'تصدير وتنزيل الكل'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={mergeActionDisabled}
                  onClick={() => void runBatchYouTubeUpload()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>
                    {batchMode === 'merged'
                      ? useStaggerSchedule
                        ? 'دمج وجدولة على YouTube'
                        : 'دمج ورفع لـ YouTube'
                      : useStaggerSchedule
                        ? 'تصدير وجدولة على YouTube'
                        : 'تصدير ورفع لـ YouTube'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
