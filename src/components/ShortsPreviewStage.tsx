import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Maximize2,
  Minimize2,
  Monitor,
  Move,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Scan,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { triggerHaptic } from '../utils/haptics';
import { saveOrDownloadBlob } from '../utils/nativeDownload';
import {
  DragTargetId,
  StageElementHitbox,
  clearRendererCaches,
  collectSoundEventsInInterval,
  ensureQuizFontsLoaded,
  exportThumbnailJpg,
  getSlideTimeInfo,
  preloadTemplateBackground,
  preloadTimerVideo,
  renderQuizFrame,
} from '../canvas/quizRenderer';
import {
  collectStorySoundEventsInInterval,
  exportStoryThumbnailJpg,
  getStoryTimeInfo,
  preloadStoryAssets,
  renderStoryFrame,
} from '../canvas/storyRenderer';
import {
  decodeAiPresenterAudioBuffer,
  getAiPresenterPlaybackWindows,
  isTimeCoveredByAiPresenterAudio,
  pauseAllCachedAiPresenterVideos,
  preloadAiPresenterMedia,
  prepareAiPresenterPlaybackAt,
  subscribeAiPresenterFrameReady,
  syncAiPresenterPreviewVideo,
} from '../canvas/aiPresenterMedia';
import {
  getAiPresenterEffectivePct,
  getSlidePresenterEffectivePct,
  preloadPresenterAssets,
} from '../canvas/presenterRenderer';
import {
  disposeQuizClawatarEngine,
  resetQuizClawatarTimer,
  subscribeClawatarFrameReady,
} from '../clawatar/ClawatarEngine';
import {
  setClawatarDemoStateOverride,
  setClawatarLivePlaybackState,
} from '../clawatar/quizBridge';
import { exportSessionManager } from '../canvas/exportSession';
import {
  dragTargetToLayerId,
  isLayerLocked,
} from '../layers/studioLayers';
import {
  AudioSettings,
  AudioSlotConfig,
  AvatarManualStateId,
  DEFAULT_AUDIO,
  PresenterPoseId,
  QuestionSlide,
  QuizProject,
  StudioLayerId,
  TemplateSettings,
  TimingSettings,
  computeProjectTimeline,
  computeStoryTimeline,
  getCanvasDimensions,
  getEndCardDuration,
  getIntroHookDuration,
  getSlidesContentDuration,
  getStoryContentDuration,
  getStoryTotalDuration,
  getTotalDuration,
  getVoiceSpeedRate,
  resolveSlideEngagementCta,
} from '../types/quiz';

interface ShortsPreviewStageProps {
  slides: QuestionSlide[];
  activeSlideIndex: number;
  template: TemplateSettings;
  timing: TimingSettings;
  audio: AudioSettings;
  storyProject?: QuizProject;
  activeStorySceneIndex?: number;
  onActiveStorySceneChange?: (idx: number) => void;
  isExporting?: boolean;
  mobileStageMode?: 'compact' | 'expanded' | 'collapsed';
  onChangeMobileStageMode?: (mode: 'compact' | 'expanded' | 'collapsed') => void;
  onToggleSafeGuides: () => void;
  onToggleAspectRatio?: () => void;
  onCycleChannelTheme: () => void;
  onActiveSlideChange?: (idx: number) => void;
  onUpdateTemplate?: (next: TemplateSettings) => void;
  selectedLayerId?: StudioLayerId | null;
  onSelectLayer?: (id: StudioLayerId | null) => void;
}

type StagePhaseId = 'intro' | 'question' | 'opt1' | 'opt4' | 'timer' | 'suspense' | 'reveal' | 'end';

function computeActivePhaseId(
  t: number,
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings
): StagePhaseId | null {
  const introDur = getIntroHookDuration(template, timing);
  if (introDur > 0 && t < introDur) return 'intro';
  const contentEnd = getSlidesContentDuration(slides, timing, audio, template);
  if (template.showEndCard && t >= contentEnd) return 'end';
  const info = getSlideTimeInfo(t, slides, timing, audio, template);
  if (!info) return null;
  const { localTime, schedule } = info;
  if (localTime < schedule.tOptionStarts[0]) return 'question';
  if (localTime < (schedule.tOptionStarts[1] ?? schedule.tThinkingStart)) return 'opt1';
  if (localTime < schedule.tThinkingStart) return 'opt4';
  if (localTime < schedule.tTimerExitStart) return 'timer';
  if (localTime < schedule.tRevealStart) return 'suspense';
  return 'reveal';
}

function applyExactClipDurations(
  slides: QuestionSlide[],
  audio: AudioSettings,
  template: TemplateSettings
): { slides: QuestionSlide[]; audio: AudioSettings; template: TemplateSettings } {
  const syncClip = <T extends { dataUrl?: string; duration: number } | undefined>(clip: T): T => {
    if (!clip?.dataUrl) return clip;
    const exact = soundEngine.getExactDuration(clip.dataUrl, clip.duration);
    return Math.abs(exact - clip.duration) > 0.01 ? ({ ...clip, duration: exact } as T) : clip;
  };

  let slidesChanged = false;
  const nextSlides = slides.map((s) => {
    if (!s.voiceover) return s;
    const q = syncClip(s.voiceover.question);
    const ans = syncClip(s.voiceover.answer);
    const exp = syncClip(s.voiceover.explanation);
    const eng = syncClip(s.voiceover.engagement);
    const opts = s.voiceover.options
      ? ([
          syncClip(s.voiceover.options[0]),
          syncClip(s.voiceover.options[1]),
          syncClip(s.voiceover.options[2]),
          syncClip(s.voiceover.options[3]),
        ] as [
          typeof s.voiceover.question,
          typeof s.voiceover.question,
          typeof s.voiceover.question,
          typeof s.voiceover.question
        ])
      : undefined;
    const optsChanged =
      opts &&
      s.voiceover.options &&
      (opts[0] !== s.voiceover.options[0] ||
        opts[1] !== s.voiceover.options[1] ||
        opts[2] !== s.voiceover.options[2] ||
        opts[3] !== s.voiceover.options[3]);
    if (
      q !== s.voiceover.question ||
      ans !== s.voiceover.answer ||
      exp !== s.voiceover.explanation ||
      eng !== s.voiceover.engagement ||
      optsChanged
    ) {
      slidesChanged = true;
      return {
        ...s,
        voiceover: {
          ...s.voiceover,
          question: q,
          answer: ans,
          explanation: exp,
          engagement: eng,
          options: opts,
        },
      };
    }
    return s;
  });

  let audioChanged = false;
  const syncSlot = (cfg: AudioSlotConfig): AudioSlotConfig => {
    if (cfg.sourceType !== 'custom' || !cfg.customDataUrl) return cfg;
    const exact = soundEngine.getExactDuration(cfg.customDataUrl, cfg.duration ?? 0);
    if (exact > 0 && Math.abs(exact - (cfg.duration ?? 0)) > 0.01) {
      audioChanged = true;
      return { ...cfg, duration: exact };
    }
    return cfg;
  };

  const syncedSlots = {
    questionEnter: syncSlot(audio.questionEnter ?? DEFAULT_AUDIO.questionEnter),
    optionEnter: syncSlot(audio.optionEnter ?? DEFAULT_AUDIO.optionEnter),
    countdownTick: syncSlot(audio.countdownTick ?? DEFAULT_AUDIO.countdownTick),
    suspense: syncSlot(audio.suspense ?? DEFAULT_AUDIO.suspense),
    correctReveal: syncSlot(audio.correctReveal ?? DEFAULT_AUDIO.correctReveal),
    slideTransition: syncSlot(audio.slideTransition ?? DEFAULT_AUDIO.slideTransition),
    narrativeBeat: syncSlot(audio.narrativeBeat ?? DEFAULT_AUDIO.narrativeBeat),
    explanationReveal: syncSlot(audio.explanationReveal ?? DEFAULT_AUDIO.explanationReveal),
    endCardEnter: syncSlot(audio.endCardEnter ?? DEFAULT_AUDIO.endCardEnter),
    bgMusic: syncSlot(audio.bgMusic ?? DEFAULT_AUDIO.bgMusic),
  };

  let nextAmbient = audio.ambient ?? DEFAULT_AUDIO.ambient;
  if (nextAmbient?.sourceType === 'custom' && nextAmbient.customDataUrl) {
    const exactAmb = soundEngine.getExactDuration(
      nextAmbient.customDataUrl,
      nextAmbient.duration ?? 0
    );
    if (exactAmb > 0 && Math.abs(exactAmb - (nextAmbient.duration ?? 0)) > 0.01) {
      audioChanged = true;
      nextAmbient = { ...nextAmbient, duration: exactAmb };
    }
  }

  const nextAudio: AudioSettings = audioChanged
    ? {
        ...syncedSlots,
        ambient: nextAmbient,
      }
    : audio;

  const nextIntroHookAudio = syncClip(template.introHookAudio);
  const nextEndCardAudio = syncClip(template.endCardAudio);
  const nextMidEngagementAudio = syncClip(template.midEngagementAudio);
  const nextTemplate =
    nextIntroHookAudio !== template.introHookAudio ||
    nextEndCardAudio !== template.endCardAudio ||
    nextMidEngagementAudio !== template.midEngagementAudio
      ? {
          ...template,
          introHookAudio: nextIntroHookAudio,
          endCardAudio: nextEndCardAudio,
          midEngagementAudio: nextMidEngagementAudio,
        }
      : template;

  return {
    slides: slidesChanged ? nextSlides : slides,
    audio: nextAudio,
    template: nextTemplate,
  };
}

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export const ShortsPreviewStage: React.FC<ShortsPreviewStageProps> = ({
  slides,
  activeSlideIndex,
  template,
  timing,
  audio,
  storyProject,
  activeStorySceneIndex = 0,
  onActiveStorySceneChange,
  isExporting = false,
  mobileStageMode = 'compact',
  onChangeMobileStageMode,
  onToggleSafeGuides,
  onToggleAspectRatio,
  onCycleChannelTheme,
  onActiveSlideChange,
  onUpdateTemplate,
  selectedLayerId = null,
  onSelectLayer,
}) => {
  const isStoryStudio = storyProject?.studioMode === 'storyStudio';
  const storyScenes = storyProject?.storyScenes ?? [];

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rangeInputRef = useRef<HTMLInputElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCapturingThumb, setIsCapturingThumb] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [dragMode, setDragMode] = useState(false);
  const [activeDragTarget, setActiveDragTarget] = useState<DragTargetId | null>(null);
  const [hookLoopActive, setHookLoopActive] = useState(false);

  const selectedDragTarget: DragTargetId | null =
    selectedLayerId === 'badge' ||
    selectedLayerId === 'question' ||
    selectedLayerId === 'options' ||
    selectedLayerId === 'explanation' ||
    selectedLayerId === 'timer' ||
    selectedLayerId === 'brand' ||
    selectedLayerId === 'presenter'
      ? selectedLayerId
      : null;

  const { width: canvasW, height: canvasH } = getCanvasDimensions(template);
  const isWide = template.aspectRatio === '16:9';
  const isSquare = template.aspectRatio === '1:1';
  const totalDuration = isStoryStudio
    ? getStoryTotalDuration(
        storyScenes,
        timing,
        storyProject?.storySettings,
        template
      )
    : getTotalDuration(slides, timing, audio, template);

  const timeRef = useRef(0);
  const totalDurationRef = useRef(totalDuration);
  const hasUserScrubbedRef = useRef(false);
  const hasInitializedTimeRef = useRef(false);
  const isExternallySelectedSlideRef = useRef(false);
  const isScrubSlideSyncRef = useRef(false);
  const forceFirstTickRef = useRef(false);
  const isPlayingRef = useRef(false);
  const isMutedRef = useRef(false);
  const hookLoopRef = useRef(false);
  hookLoopRef.current = hookLoopActive;
  const playSessionRef = useRef(0);
  const slidesRef = useRef(slides);
  const templateRef = useRef(template);
  const timingRef = useRef(timing);
  const audioRef = useRef(audio);
  const storyProjectRef = useRef(storyProject);
  const isStoryStudioRef = useRef(isStoryStudio);
  const dragModeRef = useRef(dragMode);
  const activeDragTargetRef = useRef<DragTargetId | null>(activeDragTarget);
  const hitboxesRef = useRef<StageElementHitbox[]>([]);
  const dragSessionRef = useRef<{
    target: DragTargetId;
    startCanvasX: number;
    startCanvasY: number;
    startTemplate: TemplateSettings;
    startCenterYPct?: number;
  } | null>(null);

  const activeSlideIndexRef = useRef(activeSlideIndex);
  activeSlideIndexRef.current = activeSlideIndex;
  slidesRef.current = slides;
  templateRef.current = template;
  timingRef.current = timing;
  audioRef.current = audio;
  storyProjectRef.current = storyProject;
  isStoryStudioRef.current = isStoryStudio;
  totalDurationRef.current = totalDuration;
  isMutedRef.current = isMuted;
  dragModeRef.current = isStoryStudio ? false : dragMode;
  activeDragTargetRef.current = activeDragTarget;

  const demoPoseRef = useRef<PresenterPoseId | null>(null);
  const demoAnimClockRef = useRef<number>(0);

  const drawPreviewFrame = (
    ctx: CanvasRenderingContext2D,
    t: number,
    s = slidesRef.current,
    tpl = templateRef.current,
    tm = timingRef.current,
    au = audioRef.current,
    stProj = storyProjectRef.current
  ) => {
    if (stProj?.studioMode === 'storyStudio') {
      renderStoryFrame(ctx, t, stProj, true);
      hitboxesRef.current = [];
      return;
    }
    if (!isPlayingRef.current && tpl.aiPresenter?.enabled && tpl.aiPresenter?.mediaKey) {
      syncAiPresenterPreviewVideo(t, false, s, tpl, tm, au, isMutedRef.current, true);
    }
    const nextHitboxes: StageElementHitbox[] = [];
    renderQuizFrame(
      ctx,
      t,
      s,
      tpl,
      tm,
      au,
      true,
      {
        dragMode: dragModeRef.current || Boolean(selectedDragTarget),
        activeTarget:
          activeDragTargetRef.current ??
          selectedDragTarget,
        demoPresenterPose: demoPoseRef.current,
        demoPresenterAnimClock: demoAnimClockRef.current,
        isLivePlayback: isPlayingRef.current,
      },
      nextHitboxes
    );
    hitboxesRef.current = nextHitboxes;
  };

  const syncTimeUi = (sec: number, dur = totalDurationRef.current, syncReact = true) => {
    timeRef.current = sec;
    if (rangeInputRef.current) {
      rangeInputRef.current.value = String(sec);
    }
    if (timeLabelRef.current) {
      timeLabelRef.current.textContent = `${formatTimecode(sec)} / ${formatTimecode(dur)}`;
    }
    if (syncReact) {
      setCurrentTime(sec);
    }
  };

  const [globalExportActive, setGlobalExportActive] = useState(() =>
    exportSessionManager.isAnySessionActive()
  );

  useEffect(() => {
    setGlobalExportActive(exportSessionManager.isAnySessionActive());
    return exportSessionManager.subscribeActiveState((active) => {
      setGlobalExportActive(active);
    });
  }, []);

  useEffect(() => {
    if (isExporting || globalExportActive) {
      setIsPlaying(false);
      setDragMode(false);
      soundEngine.stopBgMusic();
      soundEngine.stopAmbientSound();
      soundEngine.stopAllSfxAndVoice();
    }
  }, [isExporting, globalExportActive]);

  useEffect(() => {
    let alive = true;
    const redrawWithFreshFontCache = () => {
      if (!alive) return;
      clearRendererCaches();
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      if (ctx) {
        drawPreviewFrame(ctx, timeRef.current);
      }
    };

    void ensureQuizFontsLoaded(template.fontFamily).then(redrawWithFreshFontCache);
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.addEventListener('loadingdone', redrawWithFreshFontCache);
    }
    return () => {
      alive = false;
      if (typeof document !== 'undefined' && document.fonts) {
        document.fonts.removeEventListener('loadingdone', redrawWithFreshFontCache);
      }
    };
  }, [template.fontFamily]);

  useEffect(() => {
    if (isStoryStudio && storyProject) {
      void preloadStoryAssets(storyProject).then(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        if (ctx) {
          drawPreviewFrame(ctx, timeRef.current, slides, template, timing, audio, storyProject);
        }
      });
      return;
    }
    void Promise.all([
      preloadTemplateBackground(template, slides),
      preloadTimerVideo(),
      preloadAiPresenterMedia(template.aiPresenter),
      preloadPresenterAssets(template, slides),
    ]).then(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      if (ctx) {
        drawPreviewFrame(ctx, timeRef.current, slides, template, timing, audio, storyProject);
      }
    });
  }, [template, slides, timing, audio, storyProject, isStoryStudio, canvasW, canvasH, dragMode, activeDragTarget]);

  useEffect(() => {
    if (!hasInitializedTimeRef.current && !hasUserScrubbedRef.current && !isPlayingRef.current) {
      hasInitializedTimeRef.current = true;
      if (isStoryStudio && storyScenes.length > 0) {
        const schedules = computeStoryTimeline(
          storyScenes,
          timing,
          storyProject?.storySettings,
          template
        );
        const sched = schedules[activeStorySceneIndex] ?? schedules[0];
        if (sched) {
          const showcaseTime = Math.min(
            totalDuration,
            sched.startTime + Math.min(1.2, sched.duration * 0.35)
          );
          syncTimeUi(showcaseTime, totalDuration, true);
        }
        return;
      }
      const schedules = computeProjectTimeline(slides, timing, audio, template);
      const sched = schedules[activeSlideIndex] ?? schedules[0];
      if (sched) {
        const showcaseTime = Math.min(
          totalDuration,
          sched.startTime + sched.tThinkingStart + Math.min(1.1, sched.thinkingDuration * 0.25)
        );
        syncTimeUi(showcaseTime, totalDuration, true);
      }
    }
  }, [slides, timing, audio, template, activeSlideIndex, activeStorySceneIndex, isStoryStudio, storyScenes, storyProject, totalDuration]);

  useEffect(() => {
    const redrawOnce = () => {
      if (isPlayingRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      if (ctx) {
        drawPreviewFrame(ctx, timeRef.current);
      }
    };
    const unsubAi = subscribeAiPresenterFrameReady(redrawOnce);
    const unsubClawatar = subscribeClawatarFrameReady(redrawOnce);
    return () => {
      unsubAi();
      unsubClawatar();
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const handlePresenterDemo = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          pose?: PresenterPoseId;
          clawatarStateId?: AvatarManualStateId;
        }>
      ).detail;
      if (!detail?.pose) return;
      cancelAnimationFrame(rafId);
      demoPoseRef.current = detail.pose;
      setClawatarDemoStateOverride(detail.clawatarStateId ?? null);
      setClawatarLivePlaybackState(isPlayingRef.current, true);
      const startPerf = performance.now();
      const durationMs = 2600;

      const step = (now: number) => {
        const elapsedSec = (now - startPerf) / 1000;
        demoAnimClockRef.current = elapsedSec;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        if (ctx && !isPlayingRef.current) {
          drawPreviewFrame(ctx, timeRef.current);
        }
        if (now - startPerf < durationMs && demoPoseRef.current === detail.pose) {
          rafId = requestAnimationFrame(step);
        } else {
          demoPoseRef.current = null;
          setClawatarDemoStateOverride(null);
          setClawatarLivePlaybackState(isPlayingRef.current, false);
          if (ctx && !isPlayingRef.current) {
            drawPreviewFrame(ctx, timeRef.current);
          }
        }
      };

      rafId = requestAnimationFrame(step);
    };

    window.addEventListener('shortvedio:presenter-demo', handlePresenterDemo);

    const handlePreviewJumpPlay = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          phase?: 'options' | 'question' | 'timer' | 'reveal' | 'slide';
          slideIndex?: number;
        }>
      ).detail;
      const curSlides = slidesRef.current;
      if (!curSlides || curSlides.length === 0) return;
      const schedules = computeProjectTimeline(
        curSlides,
        timingRef.current,
        audioRef.current,
        templateRef.current
      );
      const targetIdx = Math.max(
        0,
        Math.min(schedules.length - 1, detail?.slideIndex ?? activeSlideIndexRef.current ?? 0)
      );
      const sched = schedules[targetIdx] ?? schedules[0];
      if (!sched) return;

      const phase = detail?.phase || 'options';
      let targetT = sched.startTime;
      if (phase === 'options') {
        const opt0 = sched.tOptionStarts[0] ?? sched.tQuestionStart;
        targetT = Math.max(0, sched.startTime + opt0 - 0.08);
      } else if (phase === 'timer') {
        targetT = Math.max(0, sched.startTime + sched.tThinkingStart - 0.08);
      } else if (phase === 'reveal') {
        targetT = Math.max(0, sched.startTime + sched.tRevealStart - 0.12);
      }

      soundEngine.unlock();
      soundEngine.stopAllSfxAndVoice();
      hasUserScrubbedRef.current = true;
      forceFirstTickRef.current = true;
      syncTimeUi(targetT);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      if (ctx) {
        drawPreviewFrame(ctx, targetT);
      }
      setIsPlaying(true);
    };

    window.addEventListener('shortvedio:preview-jump-play', handlePreviewJumpPlay);
    return () => {
      cancelAnimationFrame(rafId);
      demoPoseRef.current = null;
      setClawatarLivePlaybackState(isPlayingRef.current, false);
      window.removeEventListener('shortvedio:presenter-demo', handlePresenterDemo);
      window.removeEventListener('shortvedio:preview-jump-play', handlePreviewJumpPlay);
    };
  }, []);

  // Free WebGL resources when Clawatar 3D is hidden or another presenter is selected
  useEffect(() => {
    if (!template.presenterEnabled || template.presenterStyle !== 'clawatar3d') {
      disposeQuizClawatarEngine();
    }
  }, [template.presenterEnabled, template.presenterStyle]);

  const prevAiPresenterSigRef = useRef<string>('');
  useEffect(() => {
    const ai = template.aiPresenter;
    const sig = ai?.enabled ? `${ai.mediaKey}:${ai.scope}:${ai.targetSlideIndex ?? 0}` : '';
    const changed = prevAiPresenterSigRef.current !== sig;
    prevAiPresenterSigRef.current = sig;

    if (changed && ai?.enabled && !isPlayingRef.current) {
      const windows = getAiPresenterPlaybackWindows(slides, template, timing, audio);
      if (windows.length > 0) {
        const cur = timeRef.current;
        const alreadyVisible = windows.some(
          (w) => cur >= w.timelineStart && cur <= w.timelineEnd
        );
        if (!alreadyVisible) {
          const target = Math.min(
            totalDuration,
            windows[0].timelineStart + Math.min(0.2, Math.max(0.05, (windows[0].timelineEnd - windows[0].timelineStart) * 0.2))
          );
          syncTimeUi(target, totalDuration, true);
        }
      }
    }
  }, [template, slides, timing, audio, totalDuration]);

  useEffect(() => {
    if (totalDuration > 0 && timeRef.current > totalDuration) {
      syncTimeUi(totalDuration, totalDuration, true);
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (ctx && mobileStageMode !== 'collapsed') {
      drawPreviewFrame(ctx, timeRef.current, slides, template, timing, audio, storyProject);
    }
  }, [slides, template, timing, audio, storyProject, totalDuration, canvasW, canvasH, dragMode, activeDragTarget, selectedDragTarget, mobileStageMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (isPlayingRef.current) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        drawPreviewFrame(ctx, timeRef.current);
      }
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const prevSlideIdxRef = useRef(activeSlideIndex);
  const prevStorySceneIdxRef = useRef(activeStorySceneIndex);
  useEffect(() => {
    if (isStoryStudio) {
      if (prevStorySceneIdxRef.current !== activeStorySceneIndex && !isPlayingRef.current) {
        if (isScrubSlideSyncRef.current) {
          isScrubSlideSyncRef.current = false;
        } else {
          isExternallySelectedSlideRef.current = true;
          const schedules = computeStoryTimeline(
            storyScenes,
            timing,
            storyProject?.storySettings,
            template
          );
          const sched = schedules[activeStorySceneIndex];
          const target = sched
            ? sched.lines[0]?.startTime ?? sched.startTime + Math.min(0.8, sched.duration * 0.25)
            : 0;
          const clamped = Math.min(totalDuration, target);
          syncTimeUi(clamped, totalDuration, true);
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d', { alpha: false });
          if (ctx) {
            drawPreviewFrame(ctx, clamped, slides, template, timing, audio, storyProject);
          }
        }
      }
      prevStorySceneIdxRef.current = activeStorySceneIndex;
      return;
    }

    if (prevSlideIdxRef.current !== activeSlideIndex && !isPlayingRef.current) {
      if (isScrubSlideSyncRef.current) {
        isScrubSlideSyncRef.current = false;
      } else {
        isExternallySelectedSlideRef.current = true;
        const schedules = computeProjectTimeline(slides, timing, audio, template);
        const sched = schedules[activeSlideIndex];
        const target = sched
          ? sched.startTime + sched.tThinkingStart + Math.min(1.1, sched.thinkingDuration * 0.25)
          : 0;
        const clamped = Math.min(totalDuration, target);
        syncTimeUi(clamped, totalDuration, true);
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        if (ctx) {
          drawPreviewFrame(ctx, clamped, slides, template, timing, audio, storyProject);
        }
      }
    }
    prevSlideIdxRef.current = activeSlideIndex;
  }, [activeSlideIndex, activeStorySceneIndex, isStoryStudio, storyScenes, storyProject, timing, audio, totalDuration, slides, template]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    setClawatarLivePlaybackState(isPlaying, Boolean(demoPoseRef.current));
    const sessionId = ++playSessionRef.current;

    if (!isPlaying) {
      resetQuizClawatarTimer();
      soundEngine.stopBgMusic();
      soundEngine.stopAmbientSound();
      soundEngine.stopAllSfxAndVoice();
      return;
    }

    let canceled = false;
    const isStale = () => canceled || !isPlayingRef.current || playSessionRef.current !== sessionId;

    const startPlayback = async () => {
      const audioCtx = await soundEngine.unlock();
      if (isStale()) return;

      if (isStoryStudioRef.current && storyProjectRef.current) {
        const activeProj = await soundEngine.syncStoryAudioDurations(storyProjectRef.current);
        if (isStale()) return;

        if (!isMutedRef.current) {
          void soundEngine.startBgMusic(activeProj.audio.bgMusic).then((src) => {
            if (isStale() && src) {
              soundEngine.stopBgMusic();
            }
          });
          void soundEngine.startAmbientSound(activeProj.audio.ambient).then((src) => {
            if (isStale() && src) {
              soundEngine.stopAmbientSound();
            }
          });
        }
        if (isStale()) return;

        let rafId = 0;
        const startMediaTime = timeRef.current;
        const startPerfMs = performance.now();
        let lastUiSyncPerf = startPerfMs;
        let isFirstTick = true;

        const tickStory = (now: number) => {
          if (isStale()) return;
          const liveProj = storyProjectRef.current ?? activeProj;
          const syncedScenes =
            (liveProj.storyScenes?.length ?? 0) === (activeProj.storyScenes?.length ?? 0)
              ? activeProj
              : liveProj;

          const rawPrevT = timeRef.current;
          const useFirstMargin = isFirstTick || forceFirstTickRef.current;
          const prevT = useFirstMargin ? rawPrevT - 0.001 : rawPrevT;
          isFirstTick = false;
          forceFirstTickRef.current = false;

          let nextT = startMediaTime + Math.max(0, (now - startPerfMs) / 1000);
          const maxDur = getStoryTotalDuration(
            syncedScenes.storyScenes ?? [],
            syncedScenes.timing,
            syncedScenes.storySettings,
            syncedScenes.template
          );

          if (nextT >= maxDur) {
            nextT = maxDur;
            syncTimeUi(nextT, maxDur, true);
            const canvas = canvasRef.current;
            const ctx = canvas?.getContext('2d', { alpha: false });
            if (ctx) {
              drawPreviewFrame(
                ctx,
                nextT,
                slidesRef.current,
                syncedScenes.template,
                syncedScenes.timing,
                syncedScenes.audio,
                syncedScenes
              );
            }
            setIsPlaying(false);
            soundEngine.stopBgMusic();
            soundEngine.stopAmbientSound();
            soundEngine.stopAllSfxAndVoice();
            return;
          }

          if (!isMutedRef.current) {
            const events = collectStorySoundEventsInInterval(prevT, nextT, syncedScenes);
            const duckIfNeeded = (durSec: number) => {
              if (syncedScenes.timing.autoDuckMusic !== false && durSec > 0.25) {
                soundEngine.duckBgMusic(
                  undefined,
                  durSec,
                  syncedScenes.timing.bgMusicDuckRatio ?? 0.24
                );
              }
            };
            for (const ev of events) {
              const maxEvDur = ev.maxDuration;
              if (ev.type === 'introHook') {
                const hookSfx = syncedScenes.template.introHookSfx ?? 'whoosh';
                const hasHookVoice = Boolean(syncedScenes.template.introHookAudio?.dataUrl);
                if (hookSfx && hookSfx !== 'none') {
                  const ctx = soundEngine.getContext();
                  soundEngine.playBuiltInSfx(
                    hookSfx,
                    hasHookVoice ? 0.4 : 0.65,
                    ctx,
                    ctx.destination,
                    ctx.currentTime,
                    false,
                    1.6,
                    hasHookVoice ? Math.min(0.28, maxEvDur ?? 0.28) : maxEvDur
                  );
                }
                if (syncedScenes.template.introHookAudio?.dataUrl) {
                  const dur = Math.min(
                    maxEvDur ?? 99,
                    syncedScenes.template.introHookAudio.duration || 1.2
                  );
                  duckIfNeeded(dur);
                  void soundEngine.playClip(
                    syncedScenes.template.introHookAudio,
                    1,
                    undefined,
                    undefined,
                    undefined,
                    'voice',
                    maxEvDur
                  );
                }
              } else if (ev.type === 'sceneEnter' && ev.sceneIndex > 0) {
                const ctx = soundEngine.getContext();
                soundEngine.playBuiltInSfx(
                  'whoosh',
                  0.32,
                  ctx,
                  ctx.destination,
                  ctx.currentTime,
                  false,
                  1.0,
                  0.28
                );
              } else if (ev.type === 'dialogueLine') {
                const sc = syncedScenes.storyScenes?.[ev.sceneIndex];
                const ln = sc?.lines?.[ev.lineIndex ?? 0];
                if (ln?.voiceClip?.dataUrl) {
                  const dur = Math.min(maxEvDur ?? 99, ln.voiceClip.duration || 1.5);
                  duckIfNeeded(dur);
                  void soundEngine.playClip(
                    ln.voiceClip,
                    1,
                    undefined,
                    undefined,
                    undefined,
                    'voice',
                    maxEvDur
                  );
                }
              }
            }
          }

          const shouldSyncReact = now - lastUiSyncPerf >= 250;
          if (shouldSyncReact) {
            lastUiSyncPerf = now;
          }
          syncTimeUi(nextT, maxDur, shouldSyncReact);

          const stInfo = getStoryTimeInfo(nextT, syncedScenes);
          if (
            stInfo &&
            onActiveStorySceneChange &&
            stInfo.sceneIndex !== prevStorySceneIdxRef.current
          ) {
            prevStorySceneIdxRef.current = stInfo.sceneIndex;
            onActiveStorySceneChange(stInfo.sceneIndex);
          }

          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d', { alpha: false });
          if (ctx) {
            drawPreviewFrame(
              ctx,
              nextT,
              slidesRef.current,
              syncedScenes.template,
              syncedScenes.timing,
              syncedScenes.audio,
              syncedScenes
            );
          }

          rafId = requestAnimationFrame(tickStory);
        };

        rafId = requestAnimationFrame(tickStory);
        return () => cancelAnimationFrame(rafId);
      }

      await soundEngine.syncProjectAudioDurations(
        slidesRef.current,
        audioRef.current,
        templateRef.current,
        audioCtx
      );
      if (isStale()) return;

      const initialSynced = applyExactClipDurations(
        slidesRef.current,
        audioRef.current,
        templateRef.current
      );

      if (!isMutedRef.current) {
        void soundEngine.startBgMusic(initialSynced.audio.bgMusic).then((src) => {
          if (isStale() && src) {
            soundEngine.stopBgMusic();
          }
        });
        void soundEngine.startAmbientSound(initialSynced.audio.ambient).then((src) => {
          if (isStale() && src) {
            soundEngine.stopAmbientSound();
          }
        });
      }

      // Hydrate & pre-decode AI Presenter video audio for accurate synced live preview
      let aiPresenterAudioBuf: AudioBuffer | null = null;
      const aiPres = initialSynced.template.aiPresenter;
      const triggeredAiWinIndices = new Set<number>();
      if (aiPres?.enabled && aiPres.mediaKey) {
        await preloadAiPresenterMedia(aiPres);
        if (!isStale()) {
          aiPresenterAudioBuf = await decodeAiPresenterAudioBuffer(aiPres.mediaKey, audioCtx);
        }
        if (!isStale()) {
          await prepareAiPresenterPlaybackAt(
            timeRef.current,
            initialSynced.slides,
            initialSynced.template,
            timingRef.current,
            initialSynced.audio
          );
        }
      }

      if (isStale()) return;

      let rafId = 0;
      let loopStartMediaTime = timeRef.current;
      let loopStartPerfMs = performance.now();
      let audioBaseCtxSec: number | null =
        audioCtx.state === 'running' ? audioCtx.currentTime : null;
      let lastUiSyncPerf = loopStartPerfMs;
      let lastSyncedPhase: StagePhaseId | null = computeActivePhaseId(
        loopStartMediaTime,
        initialSynced.slides,
        initialSynced.template,
        timingRef.current,
        initialSynced.audio
      );
      let isFirstTick = true;

      if (initialSynced.template.aiPresenter?.enabled && initialSynced.template.aiPresenter.mediaKey) {
        syncAiPresenterPreviewVideo(
          loopStartMediaTime,
          true,
          initialSynced.slides,
          initialSynced.template,
          timingRef.current,
          initialSynced.audio,
          isMutedRef.current,
          Boolean(aiPresenterAudioBuf)
        );
      }

      const tick = (now: number) => {
        if (isStale()) return;

        // Read live editor props with exact decoded clip durations so screen stays responsive mid-playback
        const liveSynced = applyExactClipDurations(
          slidesRef.current,
          audioRef.current,
          templateRef.current
        );
        const curSlides = liveSynced.slides;
        const curAudio = liveSynced.audio;
        const curTemplate = liveSynced.template;

        const maxDur = getTotalDuration(curSlides, timingRef.current, curAudio, curTemplate);
        const rawPrevT = timeRef.current;

        if (audioBaseCtxSec === null && audioCtx.state === 'running') {
          audioBaseCtxSec = audioCtx.currentTime - Math.max(0, (now - loopStartPerfMs) / 1000);
        }
        const elapsedSec =
          audioBaseCtxSec !== null && audioCtx.state === 'running'
            ? Math.max(0, audioCtx.currentTime - audioBaseCtxSec)
            : Math.max(0, (now - loopStartPerfMs) / 1000);

        let nextT = loopStartMediaTime + elapsedSec;
        const hookLoopLimit = Math.min(2.5, Math.max(0.6, maxDur));
        let wrappedHookLoop = false;

        if (hookLoopRef.current && nextT >= hookLoopLimit) {
          wrappedHookLoop = true;
          nextT = 0;
          loopStartMediaTime = 0;
          loopStartPerfMs = now;
          audioBaseCtxSec = audioCtx.state === 'running' ? audioCtx.currentTime : null;
          triggeredAiWinIndices.clear();
          soundEngine.stopAllSfxAndVoice();
          timeRef.current = 0;
          lastSyncedPhase = null;
        }

        const useFirstMargin = isFirstTick || forceFirstTickRef.current || wrappedHookLoop;
        // Ensure events sitting right at play/step start time fire synchronously with first frame
        const prevT = wrappedHookLoop ? -0.001 : useFirstMargin ? rawPrevT - 0.001 : rawPrevT;
        isFirstTick = false;
        forceFirstTickRef.current = false;

        if (!hookLoopRef.current && nextT >= maxDur) {
          nextT = maxDur;
          syncTimeUi(nextT, maxDur, true);
          pauseAllCachedAiPresenterVideos();
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d', { alpha: false });
          if (ctx) {
            drawPreviewFrame(ctx, nextT, curSlides, curTemplate, timingRef.current, curAudio);
          }
          setIsPlaying(false);
          soundEngine.stopBgMusic();
          soundEngine.stopAmbientSound();
          soundEngine.stopAllSfxAndVoice();
          return;
        }

        if (curTemplate.aiPresenter?.enabled && curTemplate.aiPresenter.mediaKey) {
          syncAiPresenterPreviewVideo(
            nextT,
            true,
            curSlides,
            curTemplate,
            timingRef.current,
            curAudio,
            isMutedRef.current,
            Boolean(aiPresenterAudioBuf)
          );

          if (!isMutedRef.current && aiPresenterAudioBuf && (curTemplate.aiPresenter.volume ?? 1) > 0.01) {
            const aiWins = getAiPresenterPlaybackWindows(
              curSlides,
              curTemplate,
              timingRef.current,
              curAudio
            );
            aiWins.forEach((w, wIdx) => {
              if (triggeredAiWinIndices.has(wIdx)) return;
              const crossedStart = prevT < w.timelineStart && nextT >= w.timelineStart;
              const startedInside = useFirstMargin && nextT >= w.timelineStart && nextT < w.timelineEnd - 0.08;
              if (crossedStart || startedInside) {
                triggeredAiWinIndices.add(wIdx);
                const elapsedInWin = Math.max(0, nextT - w.timelineStart);
                const offsetInBuf = w.trimStart + elapsedInWin;
                const playDur = Math.max(0, w.timelineEnd - nextT);
                if (playDur > 0.06) {
                  if (timingRef.current.autoDuckMusic !== false && playDur > 0.25) {
                    soundEngine.duckBgMusic(undefined, playDur, timingRef.current.bgMusicDuckRatio ?? 0.22);
                  }
                  soundEngine.playBufferSlice(
                    aiPresenterAudioBuf!,
                    w.volume,
                    offsetInBuf,
                    playDur,
                    undefined,
                    undefined,
                    undefined,
                    'aiPresenter'
                  );
                }
              }
            });
          }
        }

        if (!isMutedRef.current) {
          const eventScanStart = useFirstMargin ? prevT : Math.max(prevT, nextT - 0.25);
          const events = collectSoundEventsInInterval(
            eventScanStart,
            nextT,
            curSlides,
            timingRef.current,
            curAudio,
            curTemplate
          );
          const aiVoiceOwnsAudioHere = isTimeCoveredByAiPresenterAudio(
            nextT,
            curSlides,
            curTemplate,
            timingRef.current,
            curAudio
          );
          const duckIfNeeded = (durSec: number) => {
            if (timingRef.current.autoDuckMusic !== false && durSec > 0.25) {
              soundEngine.duckBgMusic(undefined, durSec, timingRef.current.bgMusicDuckRatio ?? 0.22);
            }
          };

          const voiceRate = getVoiceSpeedRate(timingRef.current);

          for (const ev of events) {
            const s = curSlides[ev.slideIndex];
            const maxDurEv = ev.maxDuration;
            if (ev.type === 'introHook') {
              const hookSfx = curTemplate.introHookSfx ?? 'whoosh';
              const hasHookVoice = Boolean(curTemplate.introHookAudio?.dataUrl) && !aiVoiceOwnsAudioHere;
              if (hookSfx && hookSfx !== 'none') {
                const ctx = soundEngine.getContext();
                soundEngine.playBuiltInSfx(
                  hookSfx,
                  aiVoiceOwnsAudioHere ? 0.28 : hasHookVoice ? 0.42 : 0.72,
                  ctx,
                  ctx.destination,
                  ctx.currentTime,
                  false,
                  1.6,
                  aiVoiceOwnsAudioHere || hasHookVoice ? Math.min(0.24, maxDurEv ?? 0.24) : maxDurEv
                );
              }
              if (curTemplate.introHookAudio?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(maxDurEv ?? 99, curTemplate.introHookAudio.duration || 1.2);
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  curTemplate.introHookAudio,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv
                );
              }
            } else if (ev.type === 'slideTransition') {
              void soundEngine.playSlot(
                curAudio.slideTransition,
                undefined,
                undefined,
                undefined,
                false,
                maxDurEv
              );
            } else if (ev.type === 'narrativeBeat') {
              void soundEngine.playSlot(
                curAudio.narrativeBeat,
                undefined,
                undefined,
                undefined,
                false,
                maxDurEv
              );
            } else if (ev.type === 'questionEnter') {
              if (s?.voiceover?.question?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(
                  maxDurEv ?? 99,
                  (s.voiceover.question.duration || 1.2) / voiceRate
                );
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  s.voiceover.question,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv,
                  voiceRate
                );
              } else {
                soundEngine.stopActiveVoice();
                void soundEngine.playSlot(curAudio.questionEnter, undefined, undefined, undefined, false, maxDurEv);
              }
            } else if (ev.type === 'optionEnter') {
              const oIdx = ev.optionIndex ?? 0;
              const oClip = s?.voiceover?.options?.[oIdx];
              if (oClip?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(maxDurEv ?? 99, (oClip.duration || 1.0) / voiceRate);
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  oClip,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv,
                  voiceRate
                );
              } else {
                soundEngine.stopActiveVoice();
                void soundEngine.playSlot(curAudio.optionEnter, undefined, undefined, undefined, false, maxDurEv);
              }
            } else if (
              (ev.type === 'optionAppearSfx' || ev.type === 'sceneSfx') &&
              ev.sfxId &&
              ev.sfxId !== 'none'
            ) {
              const ctx = soundEngine.getContext();
              soundEngine.playBuiltInSfx(
                ev.sfxId,
                ev.sfxVolume ?? 0.48,
                ctx,
                ctx.destination,
                ctx.currentTime,
                false,
                timingRef.current.suspenseDuration ?? 1.6,
                maxDurEv ?? 1.6
              );
            } else if (ev.type === 'countdownTick') {
              void soundEngine.playSlot(
                curAudio.countdownTick,
                undefined,
                undefined,
                undefined,
                !!ev.urgent,
                maxDurEv ?? 0.88
              );
            } else if (ev.type === 'heartbeat') {
              const ctx = soundEngine.getContext();
              soundEngine.playBuiltInSfx(
                'heartbeat',
                ev.sfxVolume ?? 0.5,
                ctx,
                ctx.destination,
                ctx.currentTime,
                true,
                timingRef.current.suspenseDuration ?? 1.6,
                maxDurEv ?? 0.28
              );
            } else if (ev.type === 'fakeoutDecoy') {
              const ctx = soundEngine.getContext();
              soundEngine.playBuiltInSfx(
                'glitchSnap',
                0.44,
                ctx,
                ctx.destination,
                ctx.currentTime,
                false,
                timingRef.current.suspenseDuration ?? 1.6,
                maxDurEv ?? 0.35
              );
            } else if (ev.type === 'suspense') {
              void soundEngine.playSlot(
                curAudio.suspense,
                undefined,
                undefined,
                undefined,
                false,
                maxDurEv ?? Math.max(0.25, timingRef.current.suspenseDuration ?? 1.6),
                timingRef.current.suspenseDuration
              );
            } else if (ev.type === 'correctReveal') {
              if (s?.voiceover?.answer?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(
                  maxDurEv ?? 99,
                  (s.voiceover.answer.duration || 1.2) / voiceRate
                );
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  s.voiceover.answer,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv,
                  voiceRate
                );
              } else {
                soundEngine.stopActiveVoice();
                void soundEngine.playSlot(curAudio.correctReveal, undefined, undefined, undefined, false, maxDurEv);
              }
            } else if (ev.type === 'explanationReveal') {
              void soundEngine.playSlot(
                curAudio.explanationReveal,
                undefined,
                undefined,
                undefined,
                false,
                maxDurEv
              );
            } else if (ev.type === 'explanationVoice') {
              if (s?.voiceover?.explanation?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(
                  maxDurEv ?? 99,
                  (s.voiceover.explanation.duration || 1.5) / voiceRate
                );
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  s.voiceover.explanation,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv,
                  voiceRate
                );
              }
            } else if (ev.type === 'engagementCta') {
              const engMeta = resolveSlideEngagementCta(s, ev.slideIndex, curSlides.length, curTemplate);
              const hasEngVoice = Boolean(engMeta.audioClip?.dataUrl) && !aiVoiceOwnsAudioHere;
              const ctx = soundEngine.getContext();
              soundEngine.playBuiltInSfx(
                'bellDing',
                hasEngVoice ? 0.28 : 0.42,
                ctx,
                ctx.destination,
                ctx.currentTime,
                false,
                timingRef.current.suspenseDuration ?? 1.6,
                Math.min(0.45, maxDurEv ?? 0.45)
              );
              if (hasEngVoice && engMeta.audioClip) {
                const dur = Math.min(
                  maxDurEv ?? 99,
                  (engMeta.audioClip.duration || 2.0) / voiceRate
                );
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  engMeta.audioClip,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv,
                  voiceRate
                );
              }
            } else if (ev.type === 'endCardEnter') {
              const hasEndVoice = Boolean(curTemplate.endCardAudio?.dataUrl) && !aiVoiceOwnsAudioHere;
              if (curAudio.endCardEnter) {
                const endSfxCfg = hasEndVoice
                  ? { ...curAudio.endCardEnter, volume: Math.min(curAudio.endCardEnter.volume, 0.42) }
                  : curAudio.endCardEnter;
                void soundEngine.playSlot(
                  endSfxCfg,
                  undefined,
                  undefined,
                  undefined,
                  false,
                  Math.min(0.85, maxDurEv ?? 0.85)
                );
              }
              if (curTemplate.endCardAudio?.dataUrl && !aiVoiceOwnsAudioHere) {
                const dur = Math.min(maxDurEv ?? 99, curTemplate.endCardAudio.duration || 2.0);
                duckIfNeeded(dur);
                void soundEngine.playClip(
                  curTemplate.endCardAudio,
                  1,
                  undefined,
                  undefined,
                  undefined,
                  'voice',
                  maxDurEv
                );
              }
            }
          }
        }

        const nextPhase = computeActivePhaseId(
          nextT,
          curSlides,
          curTemplate,
          timingRef.current,
          curAudio
        );
        const phaseChanged = nextPhase !== lastSyncedPhase;
        const shouldSyncReact = phaseChanged || now - lastUiSyncPerf >= 85;
        if (shouldSyncReact) {
          lastUiSyncPerf = now;
          lastSyncedPhase = nextPhase;
        }
        syncTimeUi(nextT, maxDur, shouldSyncReact);

        const info = getSlideTimeInfo(
          nextT,
          curSlides,
          timingRef.current,
          curAudio,
          curTemplate
        );
        if (info && onActiveSlideChange && info.slideIndex !== prevSlideIdxRef.current) {
          prevSlideIdxRef.current = info.slideIndex;
          onActiveSlideChange(info.slideIndex);
        }

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        if (ctx) {
          drawPreviewFrame(ctx, nextT, curSlides, curTemplate, timingRef.current, curAudio);
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
      };
    };

    let stopRaf: (() => void) | undefined;
    void startPlayback().then((cleanup) => {
      if (isStale()) {
        cleanup?.();
        return;
      }
      stopRaf = cleanup;
    });

    return () => {
      canceled = true;
      playSessionRef.current += 1;
      stopRaf?.();
      setClawatarLivePlaybackState(false, Boolean(demoPoseRef.current));
      resetQuizClawatarTimer();
      setCurrentTime(timeRef.current);
      pauseAllCachedAiPresenterVideos();
      soundEngine.stopBgMusic();
      soundEngine.stopAmbientSound();
      soundEngine.stopAllSfxAndVoice();
    };
  }, [isPlaying, onActiveSlideChange, onActiveStorySceneChange]);

  const handleTogglePlay = () => {
    triggerHaptic('medium');
    void soundEngine.unlock();
    if (isPlaying && hookLoopActive) {
      setHookLoopActive(false);
    }
    if (
      !isPlaying &&
      (!hasUserScrubbedRef.current ||
        isExternallySelectedSlideRef.current ||
        timeRef.current >= totalDuration - 0.05)
    ) {
      hasUserScrubbedRef.current = true;
      isExternallySelectedSlideRef.current = false;
      let startAt = 0;
      if (timeRef.current >= totalDuration - 0.05) {
        startAt = 0;
      } else if (isStoryStudio) {
        const schedules = computeStoryTimeline(
          storyScenes,
          timing,
          storyProject?.storySettings,
          template
        );
        const sched = schedules[activeStorySceneIndex];
        startAt =
          activeStorySceneIndex === 0 && template.showIntroHook
            ? 0
            : sched
              ? sched.startTime
              : 0;
      } else {
        const schedules = computeProjectTimeline(slides, timing, audio, template);
        const sched = schedules[activeSlideIndex];
        startAt =
          activeSlideIndex === 0 && template.showIntroHook
            ? 0
            : sched
              ? sched.startTime
              : 0;
      }
      timeRef.current = startAt;
      setCurrentTime(startAt);
      forceFirstTickRef.current = true;
    }
    setIsPlaying((p) => !p);
  };

  const handleToggleHookLoop = () => {
    triggerHaptic('selection');
    if (hookLoopActive) {
      setHookLoopActive(false);
      setIsPlaying(false);
      return;
    }
    void soundEngine.unlock();
    soundEngine.stopAllSfxAndVoice();
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    forceFirstTickRef.current = true;
    timeRef.current = 0;
    setCurrentTime(0);
    if (onActiveSlideChange && activeSlideIndex !== 0) {
      isScrubSlideSyncRef.current = true;
      onActiveSlideChange(0);
    }
    setHookLoopActive(true);
    setIsPlaying(true);
  };

  const handleRestart = () => {
    triggerHaptic('light');
    setHookLoopActive(false);
    void soundEngine.unlock();
    soundEngine.stopAllSfxAndVoice();
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    forceFirstTickRef.current = true;
    timeRef.current = 0;
    setCurrentTime(0);
    if (isStoryStudio) {
      if (onActiveStorySceneChange && activeStorySceneIndex !== 0) {
        isScrubSlideSyncRef.current = true;
        onActiveStorySceneChange(0);
      }
    } else if (onActiveSlideChange && activeSlideIndex !== 0) {
      isScrubSlideSyncRef.current = true;
      onActiveSlideChange(0);
    }
    setIsPlaying(true);
  };

  const handlePlayCurrentSlide = () => {
    triggerHaptic('light');
    setHookLoopActive(false);
    void soundEngine.unlock();
    soundEngine.stopAllSfxAndVoice();
    let target = 0;
    if (isStoryStudio) {
      const schedules = computeStoryTimeline(
        storyScenes,
        timing,
        storyProject?.storySettings,
        template
      );
      const sched = schedules[activeStorySceneIndex] ?? schedules[0];
      target = sched ? sched.startTime : 0;
    } else {
      const schedules = computeProjectTimeline(slides, timing, audio, template);
      const sched = schedules[activeSlideIndex] ?? schedules[0];
      target = sched ? sched.startTime : 0;
    }
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    forceFirstTickRef.current = true;
    timeRef.current = target;
    setCurrentTime(target);
    setIsPlaying(true);
  };

  const handleStepSlide = (delta: number) => {
    triggerHaptic('selection');
    setHookLoopActive(false);
    if (isStoryStudio) {
      const nextIdx = Math.max(0, Math.min(storyScenes.length - 1, activeStorySceneIndex + delta));
      const schedules = computeStoryTimeline(
        storyScenes,
        timing,
        storyProject?.storySettings,
        template
      );
      const sched = schedules[nextIdx];
      if (sched && onActiveStorySceneChange) {
        void soundEngine.unlock();
        soundEngine.stopAllSfxAndVoice();
        hasUserScrubbedRef.current = true;
        isExternallySelectedSlideRef.current = false;
        isScrubSlideSyncRef.current = true;
        forceFirstTickRef.current = true;
        onActiveStorySceneChange(nextIdx);
        timeRef.current = sched.startTime;
        setCurrentTime(sched.startTime);
        setIsPlaying(true);
      }
      return;
    }

    const nextIdx = Math.max(0, Math.min(slides.length - 1, activeSlideIndex + delta));
    const schedules = computeProjectTimeline(slides, timing, audio, template);
    const sched = schedules[nextIdx];
    if (sched && onActiveSlideChange) {
      void soundEngine.unlock();
      soundEngine.stopAllSfxAndVoice();
      hasUserScrubbedRef.current = true;
      isExternallySelectedSlideRef.current = false;
      isScrubSlideSyncRef.current = true;
      forceFirstTickRef.current = true;
      onActiveSlideChange(nextIdx);
      timeRef.current = sched.startTime;
      setCurrentTime(sched.startTime);
      setIsPlaying(true);
    }
  };

  const handleScrub = (val: number) => {
    setHookLoopActive(false);
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    soundEngine.stopAllSfxAndVoice();
    setIsPlaying(false);
    syncTimeUi(val, totalDuration, true);
    if (isStoryStudio && storyProject) {
      const stInfo = getStoryTimeInfo(val, storyProject);
      if (stInfo && onActiveStorySceneChange && stInfo.sceneIndex !== activeStorySceneIndex) {
        isScrubSlideSyncRef.current = true;
        onActiveStorySceneChange(stInfo.sceneIndex);
      }
    } else {
      const info = getSlideTimeInfo(val, slides, timing, audio, template);
      if (info && onActiveSlideChange && info.slideIndex !== activeSlideIndex) {
        isScrubSlideSyncRef.current = true;
        onActiveSlideChange(info.slideIndex);
      }
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (ctx) {
      drawPreviewFrame(ctx, val, slides, template, timing, audio, storyProject);
    }
  };

  const clientToCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scale = Math.min(rect.width / canvasW, rect.height / canvasH);
    const drawnW = canvasW * scale;
    const drawnH = canvasH * scale;
    const offsetX = (rect.width - drawnW) / 2;
    const offsetY = (rect.height - drawnH) / 2;
    return {
      x: ((clientX - rect.left - offsetX) / Math.max(1, drawnW)) * canvasW,
      y: ((clientY - rect.top - offsetY) / Math.max(1, drawnH)) * canvasH,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragMode || !onUpdateTemplate) return;
    const pt = clientToCanvasPoint(e.clientX, e.clientY);
    if (!pt) return;

    const priority: DragTargetId[] = [
      'brand',
      'presenter',
      'timer',
      'explanation',
      'badge',
      'question',
      'options',
    ];
    let matched: DragTargetId | null = null;
    let matchedHb: StageElementHitbox | null = null;
    for (const id of priority) {
      if (isLayerLocked(templateRef.current, dragTargetToLayerId(id))) continue;
      const hb = hitboxesRef.current.find((h) => h.id === id);
      if (!hb) continue;
      const pad = 16;
      if (
        pt.x >= hb.x - pad &&
        pt.x <= hb.x + hb.w + pad &&
        pt.y >= hb.y - pad &&
        pt.y <= hb.y + hb.h + pad
      ) {
        matched = id;
        matchedHb = hb;
        break;
      }
    }

    if (!matched || !matchedHb) {
      setActiveDragTarget(null);
      onSelectLayer?.(null);
      return;
    }

    const gScale = Math.max(0.75, Math.min(1.25, templateRef.current.globalScale ?? 1));
    const hbCy = matchedHb.y + matchedHb.h / 2;
    const unscaledCy = canvasH * 0.52 + (hbCy - canvasH * 0.52) / gScale;
    const startCenterYPct = (unscaledCy / canvasH) * 100;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPlaying(false);
    hasUserScrubbedRef.current = true;
    setActiveDragTarget(matched);
    onSelectLayer?.(dragTargetToLayerId(matched));
    dragSessionRef.current = {
      target: matched,
      startCanvasX: pt.x,
      startCanvasY: pt.y,
      startTemplate: { ...templateRef.current },
      startCenterYPct,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const session = dragSessionRef.current;
    if (!dragMode || !session || !onUpdateTemplate) return;
    const pt = clientToCanvasPoint(e.clientX, e.clientY);
    if (!pt) return;

    const gScale = Math.max(0.75, Math.min(1.25, session.startTemplate.globalScale ?? 1));
    const scaleFactor = session.target === 'brand' ? 1 : gScale;
    const dxPct = (((pt.x - session.startCanvasX) / scaleFactor) / canvasW) * 100;
    const dyPct = (((pt.y - session.startCanvasY) / scaleFactor) / canvasH) * 100;
    const clampPct = (v: number, min = 3, max = 97) =>
      Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;

    const base = session.startTemplate;
    let next: TemplateSettings | null = null;

    if (session.target === 'badge') {
      next = {
        ...base,
        badgeX: clampPct((base.badgeX ?? 50) + dxPct, 5, 95),
        badgeY: clampPct((base.badgeY ?? 15) + dyPct, 2, 92),
      };
    } else if (session.target === 'question') {
      next = {
        ...base,
        questionX: clampPct((base.questionX ?? 50) + dxPct, 5, 95),
        questionY: clampPct((base.questionY ?? 28) + dyPct, 5, 95),
      };
    } else if (session.target === 'options') {
      next = {
        ...base,
        optionsX: clampPct((base.optionsX ?? 50) + dxPct, 5, 95),
        optionsStartY: clampPct((base.optionsStartY ?? 48) + dyPct, 8, 92),
      };
    } else if (session.target === 'explanation') {
      const startY =
        typeof base.explanationY === 'number' && Number.isFinite(base.explanationY)
          ? base.explanationY
          : session.startCenterYPct ?? 78;
      next = {
        ...base,
        explanationX: clampPct((base.explanationX ?? base.optionsX ?? 50) + dxPct, 5, 95),
        explanationY: clampPct(startY + dyPct, 5, 95),
        explanationOffsetY: 0,
      };
    } else if (session.target === 'timer') {
      next = {
        ...base,
        timerPlacement: 'free',
        timerX: clampPct((base.timerX ?? 50) + dxPct, 4, 96),
        timerY: clampPct((base.timerY ?? 41) + dyPct, 4, 96),
      };
    } else if (session.target === 'brand') {
      next = {
        ...base,
        brandLogoPosition: 'custom',
        brandLogoX: clampPct((base.brandLogoX ?? 8) + dxPct, 3, 97),
        brandLogoY: clampPct((base.brandLogoY ?? 6) + dyPct, 3, 97),
      };
    } else if (session.target === 'presenter') {
      if (base.aiPresenter?.enabled && base.aiPresenter?.mediaKey) {
        const eff = getAiPresenterEffectivePct(
          base.aiPresenter,
          base.aspectRatio,
          base.wideLayoutMode
        );
        next = {
          ...base,
          aiPresenter: {
            ...base.aiPresenter,
            placement: 'floating',
            x: clampPct(eff.x + dxPct, 4, 96),
            y: clampPct(eff.y + dyPct, 6, 96),
          },
        };
      } else {
        const eff = getSlidePresenterEffectivePct(base);
        next = {
          ...base,
          presenterPlacement: 'floating',
          presenterX: clampPct(eff.x + dxPct, 4, 96),
          presenterY: clampPct(eff.y + dyPct, 6, 96),
        };
      }
    }

    if (next) {
      onUpdateTemplate(next);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragSessionRef.current) {
      dragSessionRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
  };

  const handleToggleMute = () => {
    triggerHaptic('light');
    void soundEngine.unlock();
    setIsMuted((prev) => {
      const next = !prev;
      if (next) {
        soundEngine.stopBgMusic();
        soundEngine.stopAmbientSound();
        soundEngine.stopAllSfxAndVoice();
      } else if (isPlayingRef.current) {
        void soundEngine.startBgMusic(audioRef.current.bgMusic);
        void soundEngine.startAmbientSound(audioRef.current.ambient);
      }
      return next;
    });
  };

  const jumpToPhase = (
    phase: 'intro' | 'question' | 'opt1' | 'opt4' | 'timer' | 'suspense' | 'reveal' | 'end'
  ) => {
    triggerHaptic('selection');
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    soundEngine.stopAllSfxAndVoice();
    setIsPlaying(false);
    const schedules = computeProjectTimeline(slides, timing, audio, template);
    const sched = schedules[activeSlideIndex] ?? schedules[0];
    if (!sched) return;
    const activeType = slides[activeSlideIndex]?.slideType;
    const lastOptIdx =
      activeType === 'trueFalse' || activeType === 'versus'
        ? 1
        : activeType === 'clues' || activeType === 'multiple3'
          ? 2
          : 3;

    let target = sched.startTime + sched.tQuestionStart + 0.36;
    if (phase === 'intro') {
      target = Math.min(0.45, totalDuration);
    } else if (phase === 'opt1') {
      target = sched.startTime + sched.tOptionStarts[0] + 0.36;
    } else if (phase === 'opt4') {
      target = sched.startTime + sched.tOptionStarts[lastOptIdx] + 0.36;
    } else if (phase === 'timer') {
      target = sched.startTime + sched.tThinkingStart + Math.min(1.1, sched.thinkingDuration * 0.25);
    } else if (phase === 'suspense') {
      target = sched.startTime + sched.tSuspenseStart + Math.min(0.4, (timing.suspenseDuration ?? 1.6) * 0.3);
    } else if (phase === 'reveal') {
      target = sched.startTime + sched.tRevealStart + 0.5;
    } else if (phase === 'end') {
      const contentEnd = getSlidesContentDuration(slides, timing, audio, template);
      target = Math.min(totalDuration, contentEnd + 0.8);
    }

    const clamped = Math.min(totalDuration, target);
    syncTimeUi(clamped, totalDuration, true);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (ctx) {
      drawPreviewFrame(ctx, clamped, slides, template, timing, audio);
    }
  };

  const handleCaptureThumbnail = async () => {
    if (isCapturingThumb) return;
    setIsCapturingThumb(true);
    try {
      const blob =
        isStoryStudio && storyProject
          ? await exportStoryThumbnailJpg(storyProject, timeRef.current)
          : await exportThumbnailJpg(slides, template, timing, audio, timeRef.current);
      if (!blob) return;
      const fileName = `${isStoryStudio ? 'story-thumbnail' : 'quiz-thumbnail'}-${Date.now()}.jpg`;
      await saveOrDownloadBlob(blob, fileName, 'image/jpeg');
    } finally {
      setIsCapturingThumb(false);
    }
  };

  const jumpToStoryScene = (sceneIdx: number | 'intro' | 'end') => {
    if (!storyProject) return;
    triggerHaptic('selection');
    hasUserScrubbedRef.current = true;
    isExternallySelectedSlideRef.current = false;
    soundEngine.stopAllSfxAndVoice();
    setIsPlaying(false);

    const schedules = computeStoryTimeline(
      storyScenes,
      timing,
      storyProject.storySettings,
      template
    );
    let target = 0;
    if (sceneIdx === 'intro') {
      target = Math.min(0.45, totalDuration);
    } else if (sceneIdx === 'end') {
      const contentEnd = getStoryContentDuration(
        storyScenes,
        timing,
        storyProject.storySettings,
        template
      );
      target = Math.min(totalDuration, contentEnd + 0.45);
    } else {
      const sched = schedules[sceneIdx] ?? schedules[0];
      target = sched ? sched.lines[0]?.startTime ?? sched.startTime : 0;
      if (onActiveStorySceneChange) {
        isScrubSlideSyncRef.current = true;
        onActiveStorySceneChange(sceneIdx);
      }
    }
    const clamped = Math.min(totalDuration, target);
    syncTimeUi(clamped, totalDuration, true);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (ctx) {
      drawPreviewFrame(ctx, clamped, slides, template, timing, audio, storyProject);
    }
  };

  const activePhaseId: StagePhaseId | null = isStoryStudio
    ? null
    : computeActivePhaseId(currentTime, slides, template, timing, audio);

  const activeStoryJumpId: string | null = (() => {
    if (!isStoryStudio || !storyProject) return null;
    const introDur = getIntroHookDuration(template, timing);
    if (introDur > 0 && currentTime < introDur) return 'intro';
    const contentEnd = getStoryContentDuration(
      storyScenes,
      timing,
      storyProject.storySettings,
      template
    );
    if (currentTime >= contentEnd) return 'end';
    const info = getStoryTimeInfo(currentTime, storyProject);
    return info ? `scene-${info.sceneIndex}` : 'scene-0';
  })();

  const currentPhaseLabel = (() => {
    if (isStoryStudio && storyProject) {
      const introDur = getIntroHookDuration(template, timing);
      if (introDur > 0 && currentTime < introDur) return 'افتتاحية القصة';
      const contentEnd = getStoryContentDuration(
        storyScenes,
        timing,
        storyProject.storySettings,
        template
      );
      if (currentTime >= contentEnd) return 'العبرة الختامية';
      const info = getStoryTimeInfo(currentTime, storyProject);
      return info?.scene?.title || `المشهد ${(info?.sceneIndex ?? 0) + 1}`;
    }
    if (activePhaseId === 'intro') return 'المقدمة';
    if (activePhaseId === 'end') return 'النهاية';
    if (activePhaseId === 'question') return 'السؤال';
    if (activePhaseId === 'opt1' || activePhaseId === 'opt4') {
      const st = slides[activeSlideIndex]?.slideType;
      return st === 'clues' ? 'ظهور التلميحات' : st === 'versus' ? 'ظهور الطرفين' : 'ظهور الخيارات';
    }
    if (activePhaseId === 'timer') return 'العد التنازلي';
    if (activePhaseId === 'suspense') return 'التشويق';
    if (activePhaseId === 'reveal') return 'كشف الجواب ✓';
    return '';
  })();

  const activeSlideType = slides[activeSlideIndex]?.slideType;
  const phases: {
    id: 'intro' | 'question' | 'opt1' | 'opt4' | 'timer' | 'suspense' | 'reveal' | 'end';
    label: string;
  }[] = isStoryStudio
    ? []
    : [
        ...(template.showIntroHook ? [{ id: 'intro' as const, label: 'المقدمة' }] : []),
        { id: 'question', label: 'السؤال' },
        {
          id: 'opt1',
          label:
            activeSlideType === 'clues'
              ? 'تلميح 1'
              : activeSlideType === 'versus'
                ? 'طرف 1'
                : 'خيار 1',
        },
        {
          id: 'opt4',
          label:
            activeSlideType === 'trueFalse'
              ? 'الخياران'
              : activeSlideType === 'versus'
                ? 'الطرفان'
                : activeSlideType === 'clues'
                  ? 'تلميح 3'
                  : 'كل الخيارات',
        },
        { id: 'timer', label: 'المؤقت' },
        ...(timing.suspenseDuration > 0 ? [{ id: 'suspense' as const, label: 'التشويق' }] : []),
        { id: 'reveal', label: 'الناتج' },
        ...(template.showEndCard ? [{ id: 'end' as const, label: 'النهاية' }] : []),
      ];

  const isCollapsedMobile = mobileStageMode === 'collapsed';
  const isCompactMobile = mobileStageMode === 'compact';
  const itemTotalCount = isStoryStudio ? storyScenes.length : slides.length;
  const itemCurrentIndex = isStoryStudio ? activeStorySceneIndex : activeSlideIndex;

  return (
    <div
      className={`flex flex-col items-center justify-between w-full ${
        isCollapsedMobile ? 'lg:h-full' : 'h-full'
      } ${isCompactMobile ? 'gap-1.5 py-1.5 px-2.5 lg:gap-2.5 lg:py-3 lg:px-4' : 'gap-2 py-2 px-3 lg:gap-2.5 lg:py-3 lg:px-4'}`}
    >
      {/* Mobile Collapsed Mini Bar */}
      {isCollapsedMobile && onChangeMobileStageMode && (
        <div className="flex lg:hidden items-center justify-between gap-2 w-full px-2.5 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00B050] text-white text-[11px] font-bold shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? 'إيقاف' : 'تشغيل'}</span>
            </button>
            <span className="text-[11px] font-bold text-[var(--ptxt)] truncate">
              {currentPhaseLabel || 'معاينة الفيديو'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChangeMobileStageMode('compact')}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] shrink-0 cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            <span>إظهار الشاشة</span>
          </button>
        </div>
      )}

      {/* Stage Quick Jump Bar */}
      <div
        className={`${
          isCollapsedMobile ? 'hidden lg:flex' : 'flex'
        } items-center lg:flex-wrap lg:justify-center gap-1 w-full max-w-2xl overflow-x-auto no-scrollbar`}
      >
        <span className="text-[11px] text-[var(--pmuted)] ml-1 whitespace-nowrap shrink-0">
          {isStoryStudio ? 'المشاهد:' : 'الانتقال:'}
        </span>
        {isStoryStudio ? (
          <>
            {template.showIntroHook && (
              <button
                type="button"
                onClick={() => jumpToStoryScene('intro')}
                className={`px-2 py-0.5 lg:px-2.5 lg:py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeStoryJumpId === 'intro'
                    ? 'bg-[#00B050] text-white border-[#00B050]'
                    : 'bg-[var(--panel)] hover:border-[var(--gold)] text-[var(--ptxt)] border-[var(--pline)]'
                }`}
              >
                البداية
              </button>
            )}
            {storyScenes.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => jumpToStoryScene(idx)}
                className={`px-2 py-0.5 lg:px-2.5 lg:py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeStoryJumpId === `scene-${idx}`
                    ? 'bg-[#00B050] text-white border-[#00B050]'
                    : 'bg-[var(--panel)] hover:border-[var(--gold)] text-[var(--ptxt)] border-[var(--pline)]'
                }`}
              >
                مشهد {idx + 1}
              </button>
            ))}
            <button
              type="button"
              onClick={() => jumpToStoryScene('end')}
              className={`px-2 py-0.5 lg:px-2.5 lg:py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeStoryJumpId === 'end'
                  ? 'bg-[#00B050] text-white border-[#00B050]'
                  : 'bg-[var(--panel)] hover:border-[var(--gold)] text-[var(--ptxt)] border-[var(--pline)]'
              }`}
            >
              العبرة الختامية
            </button>
          </>
        ) : (
          phases.map((p) => {
            const isActivePhase = activePhaseId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => jumpToPhase(p.id)}
                className={`px-2 py-0.5 lg:px-2.5 lg:py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActivePhase
                    ? 'bg-[#00B050] text-white border-[#00B050]'
                    : 'bg-[var(--panel)] hover:border-[var(--gold)] text-[var(--ptxt)] border-[var(--pline)]'
                }`}
              >
                {p.label}
              </button>
            );
          })
        )}
      </div>

      {/* Pure Unobstructed Stage Frame: 9:16 Vertical Shorts OR 16:9 Landscape Video OR 1:1 Square */}
      <div
        className={`${
          isCollapsedMobile ? 'hidden lg:flex' : 'flex'
        } relative flex-1 items-center justify-center min-h-0 w-full`}
      >
        <div
          className={`relative rounded-2xl overflow-hidden bg-black border-2 transition-all duration-200 shadow-2xl shadow-black/70 ${
            !isStoryStudio && dragMode ? 'border-[#00B050]' : 'border-[var(--pline)]'
          } ${
            isWide
              ? 'w-full max-w-[780px] max-h-full aspect-video'
              : isSquare
                ? 'h-full max-h-[560px] max-w-full aspect-square'
                : 'h-full max-h-[650px] aspect-[9/16]'
          }`}
        >
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            onClick={() => {
              if (isStoryStudio || !dragMode) handleTogglePlay();
            }}
            onPointerDown={isStoryStudio ? undefined : handleCanvasPointerDown}
            onPointerMove={isStoryStudio ? undefined : handleCanvasPointerMove}
            onPointerUp={isStoryStudio ? undefined : handleCanvasPointerUp}
            onPointerCancel={isStoryStudio ? undefined : handleCanvasPointerUp}
            className={`w-full h-full object-contain block touch-none ${
              !isStoryStudio && dragMode ? 'cursor-move' : 'cursor-pointer'
            }`}
          />

          {!isStoryStudio && !isPlaying && slides[activeSlideIndex]?.disabled && (
            <div className="pointer-events-none absolute top-2.5 inset-x-2 flex justify-center">
              <span className="px-3 py-1 rounded-lg bg-amber-500/90 text-slate-950 text-[11px] font-extrabold shadow-lg">
                تم استبعاد هذه الشريحة من التصدير
              </span>
            </div>
          )}

          {!isStoryStudio && dragMode && (
            <div className="pointer-events-none absolute bottom-2.5 inset-x-2 flex justify-center">
              <span className="px-3 py-1 rounded-lg bg-[#00B050]/95 text-white text-[11px] font-bold shadow-lg">
                اسحب السؤال أو الخيارات أو المعلومة أو المذيع أو المؤقت أو الشارة أو الشعار مباشرة
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Clean Single-Truth Bottom Control Dock */}
      <div
        className={`${
          isCollapsedMobile ? 'hidden lg:flex' : 'flex'
        } w-full max-w-2xl bg-[var(--panel)] border border-[var(--pline)] rounded-xl ${
          isCompactMobile ? 'p-2 lg:px-3 lg:py-2.5 gap-1.5 lg:gap-2' : 'px-3 py-2.5 gap-2'
        } flex-col`}
      >
        {/* Row 1: Primary Play CTA + Scrubber + Timecode + Mute + Mobile Mode Controls */}
        <div className="flex items-center gap-2 lg:gap-2.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="flex items-center justify-center gap-1.5 h-8 lg:h-9 px-2.5 lg:px-3.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title={isPlaying ? 'إيقاف مؤقت' : 'تشغيل المعاينة'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isPlaying ? 'إيقاف' : 'تشغيل'}</span>
          </button>

          <input
            ref={rangeInputRef}
            type="range"
            min={0}
            max={Math.max(0.1, totalDuration)}
            step={0.05}
            defaultValue={currentTime}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            aria-label="الجدول الزمني للفيديو"
            className="w-full h-1.5 rounded-lg bg-[var(--surface)] cursor-pointer"
          />

          <span
            ref={timeLabelRef}
            className="font-mono-nums text-[11px] lg:text-xs text-[var(--ptxt)] whitespace-nowrap shrink-0"
            dir="ltr"
          >
            {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
          </span>

          <button
            type="button"
            onClick={handleToggleMute}
            title={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
              isMuted
                ? 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
            }`}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          {/* Mobile compact bar quick controls */}
          {onChangeMobileStageMode && (
            <div className="flex lg:hidden items-center gap-1 shrink-0">
              {!isStoryStudio && onUpdateTemplate && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setIsPlaying(false);
                    setDragMode((v) => !v);
                    setActiveDragTarget(null);
                  }}
                  title="تحريك حر"
                  className={`w-8 h-8 flex items-center justify-center rounded-lg border cursor-pointer ${
                    dragMode
                      ? 'bg-[#00B050] border-[#00B050] text-white'
                      : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)]'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onChangeMobileStageMode(
                    mobileStageMode === 'expanded' ? 'compact' : 'expanded'
                  );
                }}
                title={mobileStageMode === 'expanded' ? 'تصغير والعودة للمحرر' : 'تكبير المعاينة'}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[var(--ptxt)] cursor-pointer"
              >
                {mobileStageMode === 'expanded' ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#00B050]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
              {mobileStageMode !== 'expanded' && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onChangeMobileStageMode('collapsed');
                  }}
                  title="طي الشاشة لتوسيع المحرر"
                  className="w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[var(--pmuted)] cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Interactive Multi-Segment Timeline Scrubber */}
        {totalDuration > 0.2 && !isCompactMobile && (
          <div className="flex flex-col gap-1 pt-0.5" aria-label="شريط المشاهد الزمني">
            <div
              dir="rtl"
              className="relative h-5 w-full rounded-lg bg-[var(--surface)] border border-[var(--pline)] overflow-hidden flex items-stretch"
            >
              {(() => {
                const safeTotal = Math.max(0.1, totalDuration);
                const playheadPct = Math.max(0, Math.min(100, (currentTime / safeTotal) * 100));

                if (isStoryStudio && storyProject) {
                  const sSchedules = computeStoryTimeline(
                    storyScenes,
                    timing,
                    storyProject.storySettings,
                    template
                  );
                  const introDur = getIntroHookDuration(template, timing);
                  const contentEnd = getStoryContentDuration(
                    storyScenes,
                    timing,
                    storyProject.storySettings,
                    template
                  );
                  const endDur = Math.max(0, totalDuration - contentEnd);
                  return (
                    <>
                      {introDur > 0 && (
                        <button
                          type="button"
                          onClick={() => handleScrub(0)}
                          style={{ width: `${(introDur / safeTotal) * 100}%` }}
                          title={`افتتاحية القصة (${introDur.toFixed(1)}ث)`}
                          className="h-full bg-amber-500/35 hover:bg-amber-500/55 border-l border-[var(--panel)] text-[9px] font-extrabold text-amber-200 flex items-center justify-center truncate px-0.5 cursor-pointer transition-colors"
                        >
                          هوك
                        </button>
                      )}
                      {sSchedules.map((sched, i) => {
                        const isCur = i === activeStorySceneIndex;
                        const pct = (sched.duration / safeTotal) * 100;
                        return (
                          <button
                            key={storyScenes[sched.sceneIndex]?.id || i}
                            type="button"
                            onClick={() => handleScrub(sched.startTime + 0.02)}
                            style={{ width: `${pct}%` }}
                            title={`مشهد ${i + 1}: ${(storyScenes[sched.sceneIndex]?.title || '').slice(0, 35)} (${sched.duration.toFixed(1)}ث)`}
                            className={`h-full border-l border-[var(--panel)] text-[9px] font-mono-nums font-bold flex items-center justify-center truncate px-1 cursor-pointer transition-colors ${
                              isCur
                                ? 'bg-[#00B050]/45 text-white'
                                : i % 2 === 0
                                  ? 'bg-white/8 hover:bg-white/16 text-[var(--pmuted)]'
                                  : 'bg-white/4 hover:bg-white/14 text-[var(--pmuted)]'
                            }`}
                          >
                            {i + 1}
                          </button>
                        );
                      })}
                      {endDur > 0 && (
                        <button
                          type="button"
                          onClick={() => handleScrub(Math.max(0, safeTotal - endDur + 0.05))}
                          style={{ width: `${(endDur / safeTotal) * 100}%` }}
                          title={`العبرة الختامية (${endDur.toFixed(1)}ث)`}
                          className="h-full bg-sky-500/30 hover:bg-sky-500/50 text-[9px] font-extrabold text-sky-200 flex items-center justify-center truncate px-1 cursor-pointer transition-colors"
                        >
                          العبرة
                        </button>
                      )}
                      <div
                        aria-hidden="true"
                        style={{ right: `${playheadPct}%` }}
                        className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#FACC15] shadow-[0_0_6px_#FACC15]"
                      />
                    </>
                  );
                }

                const schedules = computeProjectTimeline(slides, timing, audio, template);
                const introDur = getIntroHookDuration(template, timing);
                const endDur = getEndCardDuration(template, timing);

                return (
                  <>
                    {introDur > 0 && (
                      <button
                        type="button"
                        onClick={() => handleScrub(0)}
                        style={{ width: `${(introDur / safeTotal) * 100}%` }}
                        title={`الهوك الافتتاحي (${introDur.toFixed(1)}ث)`}
                        className="h-full bg-amber-500/35 hover:bg-amber-500/55 border-l border-[var(--panel)] text-[9px] font-extrabold text-amber-200 flex items-center justify-center truncate px-0.5 cursor-pointer transition-colors"
                      >
                        هوك
                      </button>
                    )}

                    {schedules.map((sched, i) => {
                      const isCur = i === activeSlideIndex;
                      const isSkipped = Boolean(slides[sched.slideIndex]?.disabled);
                      const pct = (sched.duration / safeTotal) * 100;
                      return (
                        <button
                          key={slides[sched.slideIndex]?.id || i}
                          type="button"
                          onClick={() => handleScrub(sched.startTime + 0.02)}
                          style={{ width: `${pct}%` }}
                          title={`مشهد ${i + 1}${isSkipped ? ' (مستبعد من التصدير)' : ''}: ${(slides[sched.slideIndex]?.question || '').slice(0, 35)} (${sched.duration.toFixed(1)}ث)`}
                          className={`h-full border-l border-[var(--panel)] text-[9px] font-mono-nums font-bold flex items-center justify-center truncate px-1 cursor-pointer transition-colors ${
                            isSkipped
                              ? 'bg-rose-500/20 text-rose-300/80 line-through opacity-60'
                              : isCur
                                ? 'bg-[#00B050]/45 text-white'
                                : i % 2 === 0
                                  ? 'bg-white/8 hover:bg-white/16 text-[var(--pmuted)]'
                                  : 'bg-white/4 hover:bg-white/14 text-[var(--pmuted)]'
                          }`}
                        >
                          {i + 1}
                        </button>
                      );
                    })}

                    {endDur > 0 && (
                      <button
                        type="button"
                        onClick={() => handleScrub(Math.max(0, safeTotal - endDur + 0.05))}
                        style={{ width: `${(endDur / safeTotal) * 100}%` }}
                        title={`شاشة النهاية (${endDur.toFixed(1)}ث)`}
                        className="h-full bg-sky-500/30 hover:bg-sky-500/50 text-[9px] font-extrabold text-sky-200 flex items-center justify-center truncate px-1 cursor-pointer transition-colors"
                      >
                        نهاية
                      </button>
                    )}

                    <div
                      aria-hidden="true"
                      style={{ right: `${playheadPct}%` }}
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#FACC15] shadow-[0_0_6px_#FACC15]"
                    />
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* Row 2: Slide / Scene Stepper + Quick Stage Tools */}
        <div
          className={`${
            isCompactMobile ? 'hidden lg:flex' : 'flex'
          } flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--pline)]/60`}
        >
          <div className="flex items-center gap-1.5">
            {itemTotalCount > 1 && (
              <div className="flex items-center rounded-lg bg-[var(--surface)] border border-[var(--pline)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleStepSlide(-1)}
                  disabled={itemCurrentIndex <= 0}
                  title={isStoryStudio ? 'المشهد السابق' : 'السؤال السابق'}
                  className="h-8 px-2 text-[var(--ptxt)] hover:bg-[#00B050]/12 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-[11px] font-mono-nums font-bold text-[var(--pmuted)] whitespace-nowrap">
                  {itemCurrentIndex + 1}/{itemTotalCount}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepSlide(1)}
                  disabled={itemCurrentIndex >= itemTotalCount - 1}
                  title={isStoryStudio ? 'المشهد التالي' : 'السؤال التالي'}
                  className="h-8 px-2 text-[var(--ptxt)] hover:bg-[#00B050]/12 disabled:opacity-35 border-r border-[var(--pline)] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleRestart}
              title="تشغيل الفيديو من البداية"
              className="flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--surface)] hover:border-[var(--gold)] text-[var(--ptxt)] border border-[var(--pline)] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">من الأول</span>
            </button>

            <button
              type="button"
              onClick={handlePlayCurrentSlide}
              title={isStoryStudio ? 'تشغيل المشهد الحالي من بدايته' : 'تشغيل السؤال الحالي من بدايته'}
              className="h-8 px-2.5 rounded-lg bg-[var(--surface)] hover:border-[#00B050] text-[var(--ptxt)] border border-[var(--pline)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isStoryStudio ? 'المشهد الحالي' : 'السؤال الحالي'}
            </button>

            {!isStoryStudio && (
              <button
                type="button"
                onClick={handleToggleHookLoop}
                title="تكرار أول 2.5 ثانية تلقائياً لاختبار قوة خطاف البداية قبل التمرير"
                className={`h-8 px-2.5 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  hookLoopActive
                    ? 'bg-[#d4a73a]/22 border-[#d4a73a] text-[#EDD6A2]'
                    : 'bg-[var(--surface)] hover:border-[#d4a73a] text-[var(--ptxt)] border-[var(--pline)]'
                }`}
              >
                أول 2.5ث
              </button>
            )}

            {currentPhaseLabel && (
              <span className="hidden sm:inline-block text-[11px] font-semibold text-[var(--gold)] whitespace-nowrap pr-1">
                · {currentPhaseLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleAspectRatio && (
              <button
                type="button"
                onClick={onToggleAspectRatio}
                title="تبديل أبعاد الفيديو بين 9:16 و 16:9 و 1:1"
                className={`flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isWide || template.aspectRatio === '1:1'
                    ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                }`}
              >
                {isWide ? <Monitor className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
                <span>{template.aspectRatio || '9:16'}</span>
              </button>
            )}

            {!isStoryStudio && (
              <button
                type="button"
                onClick={onCycleChannelTheme}
                title="تبديل سريع لثيم القناة"
                className="flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--pline)] text-[var(--sand)] hover:border-[var(--gold)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>الثيم</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCaptureThumbnail()}
              disabled={isCapturingThumb}
              title="حفظ اللقطة الحالية كصورة غلاف JPG بدقة عالية"
              className="flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[#00B050]" />
              <span>{isCapturingThumb ? 'جارٍ الحفظ...' : 'غلاف JPG'}</span>
            </button>

            {!isStoryStudio && onUpdateTemplate && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  const currentlyOn = Boolean(
                    template.showDynamicCaptions && !template.hiddenLayers?.captions
                  );
                  const nextHidden = { ...(template.hiddenLayers ?? {}) };
                  if (currentlyOn) {
                    nextHidden.captions = true;
                  } else {
                    delete nextHidden.captions;
                  }
                  onUpdateTemplate({
                    ...template,
                    showDynamicCaptions: !currentlyOn,
                    hiddenLayers: Object.keys(nextHidden).length > 0 ? nextHidden : undefined,
                  });
                }}
                title="تفعيل أو إيقاف الكابشن السفلي التفاعلي بضغطة واحدة"
                className={`flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  Boolean(template.showDynamicCaptions && !template.hiddenLayers?.captions)
                    ? 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                <Captions className="w-3.5 h-3.5" />
                <span>الكابشن</span>
              </button>
            )}

            {!isStoryStudio && onUpdateTemplate && (
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setDragMode((v) => !v);
                  setActiveDragTarget(null);
                }}
                title="سحب وتحريك أي عنصر مباشرة على الشاشة"
                className={`flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dragMode
                    ? 'bg-[#00B050] border-[#00B050] text-white'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>تحريك حر</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSafeGuides}
              title="إظهار حدود أزرار المنصات (YouTube / TikTok / Reels)"
              className={`flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                template.showSafeGuides
                  ? 'bg-[#d4a73a]/20 border-[#d4a73a] text-[#EDD6A2]'
                  : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
              }`}
            >
              <Scan className="w-3.5 h-3.5" />
              <span>حدود الأمان</span>
            </button>

            {template.showSafeGuides && !isStoryStudio && onUpdateTemplate && (
              <div className="flex items-center gap-1 shrink-0">
                <div className="flex items-center gap-0.5 h-8 px-1 rounded-lg bg-[var(--surface)] border border-[#d4a73a]/40 shrink-0">
                  {(
                    [
                      { id: 'youtube', label: 'YT' },
                      { id: 'tiktok', label: 'TikTok' },
                      { id: 'reels', label: 'Reels' },
                    ] as const
                  ).map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => onUpdateTemplate({ ...template, safeZonePlatform: pf.id })}
                      className={`px-2 py-1 rounded text-[10px] font-extrabold cursor-pointer transition-colors ${
                        (template.safeZonePlatform || 'youtube') === pf.id
                          ? 'bg-[#d4a73a] text-[#111]'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {pf.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateTemplate({
                      ...template,
                      questionX: 50,
                      questionY: 29,
                      optionsX: 50,
                      optionsStartY: 51,
                      timerX: 50,
                      timerY: 43,
                      globalScale: Math.min(1, template.globalScale ?? 1),
                      brandLogoX: undefined,
                      brandLogoY: undefined,
                    });
                  }}
                  title="إرجاع العناصر تلقائياً داخل المنطقة الآمنة"
                  className="h-8 px-2 rounded-lg bg-[#00B050]/15 border border-[#00B050]/45 hover:border-[#00B050] text-[10.5px] font-bold text-[#00B050] dark:text-[#6ee7b7] whitespace-nowrap cursor-pointer"
                >
                  توسيط آمن
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
