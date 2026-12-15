import React, { useEffect, useRef, useState } from 'react';
import { Clock, Music, Play, RotateCcw, Sparkles, Square, Trash2, Upload, Volume2, VolumeX, Waves } from 'lucide-react';
import {
  BUILTIN_BG_MUSIC_OPTIONS,
  BUILTIN_SFX_OPTIONS,
  soundEngine,
} from '../audio/soundEngine';
import { readFileAsDataUrl } from '../storage/projectStore';
import {
  AMBIENT_SOUND_PRESETS,
  AmbientSoundCategory,
  AmbientSoundConfig,
  AmbientSoundId,
  AudioSettings,
  AudioSlotConfig,
  AudioSlotId,
  BuiltInBgMusicId,
  BuiltInSfxId,
  DEFAULT_AUDIO,
  DEFAULT_TIMING,
  ProjectWorkspaceType,
  TemplateSettings,
  TimerPlacement,
  TimerStyle,
  TimerUnitSuffix,
  TimerUrgentColorMode,
  TimingSettings,
} from '../types/quiz';
import { triggerHaptic } from '../utils/haptics';

interface AudioTimingPanelProps {
  workspaceType?: ProjectWorkspaceType;
  audio: AudioSettings;
  timing: TimingSettings;
  template?: TemplateSettings;
  onAudioChange: (next: AudioSettings) => void;
  onTimingChange: (next: TimingSettings) => void;
  onTemplateChange?: (next: TemplateSettings, immediate?: boolean) => void;
}

const AUDIO_CHANNELS: { id: AudioSlotId; title: string; subtitle: string; isBg?: boolean }[] = [
  {
    id: 'slideTransition',
    title: 'صوت الانتقال بين الشرائح',
    subtitle: 'يعمل تلقائياً عند الانتقال من شريحة لأخرى طوال الفيديو',
  },
  {
    id: 'questionEnter',
    title: 'صوت دخول السؤال / العنوان',
    subtitle: 'يبدأ مع ظهور السؤال أو عنوان القصة (ما لم تحدد تعليقاً صوتياً خاصاً)',
  },
  {
    id: 'narrativeBeat',
    title: 'صوت نقاط القصص والحوارات',
    subtitle: 'يعمل عند ظهور كل فقرة في القصص أو ترتيب القائمة أو فقاعات الحوار',
  },
  {
    id: 'optionEnter',
    title: 'صوت ظهور كل خيار',
    subtitle: 'يبدأ مع كل خيار (ما لم تحدد صوتاً خاصاً للخيار)',
  },
  {
    id: 'countdownTick',
    title: 'صوت العداد (كل ثانية)',
    subtitle: 'يتكرر كل ثانية أثناء عمل المؤقت',
  },
  {
    id: 'suspense',
    title: 'صوت التشويق قبل الجواب',
    subtitle: 'يعمل فور انتهاء العد التنازلي مع نبض الخيارات قبل التلوين بالأخضر',
  },
  {
    id: 'correctReveal',
    title: 'صوت الجواب الصحيح',
    subtitle: 'يبدأ عند اختفاء المؤقت وتلوين الإجابة الصحيحة بالأخضر',
  },
  {
    id: 'explanationReveal',
    title: 'صوت بطاقة الشرح والمعلومة',
    subtitle: 'يعمل عند ظهور المعلومة الإضافية أسفل الجواب (إذا لم يكن هناك تعليق صوتي للشرح)',
  },
  {
    id: 'endCardEnter',
    title: 'صوت شاشة الختام (CTA)',
    subtitle: 'يعمل تلقائياً عند ظهور شاشة الختام والدعوة للاشتراك في نهاية الفيديو',
  },
  {
    id: 'bgMusic',
    title: 'موسيقى أو خلفية صوتية مدمجة',
    subtitle: 'موسيقى متواصلة مدمجة بدون ملفات خارجية أو ارفع ملفك الخاص',
    isBg: true,
  },
];

interface SoundPackPreset {
  id: string;
  label: string;
  sub: string;
  apply: (current: AudioSettings) => AudioSettings;
}

const SOUND_PACK_PRESETS: SoundPackPreset[] = [
  {
    id: 'quizShow',
    label: 'مسابقات تلفزيونية 🏆',
    sub: 'طبول تشويق + فوز فخم + نبض المسابقات',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'whoosh', volume: 0.55 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'softPop', volume: 0.72 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'typewriter', volume: 0.5 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'click', volume: 0.65 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'channelTick', volume: 0.65 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'drumRoll', volume: 0.78 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'victoryChord', volume: 0.88 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'bellDing', volume: 0.55 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'successFanfare', volume: 0.7 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgQuizPulse', volume: 0.18 },
    }),
  },
  {
    id: 'viralShorts',
    label: 'شورتس فيرال ⚡',
    sub: 'نيون + طاقة عالية + إيقاع سريع',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'swooshUp', volume: 0.62 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'impactBoom', volume: 0.75 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'laserZap', volume: 0.5 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'softPop', volume: 0.72 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'tick', volume: 0.65 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'suspenseRiser', volume: 0.78 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'arcadeLevelUp', volume: 0.88 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'coinDrop', volume: 0.58 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'victoryChord', volume: 0.75 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgUpbeatArcade', volume: 0.2 },
    }),
  },
  {
    id: 'mysteryStory',
    label: 'قصص وغموض 🕵️',
    sub: 'كتابة حوار + توتر سينمائي',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'whoosh', volume: 0.55 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'mysterySparkle', volume: 0.68 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'typewriter', volume: 0.56 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'softPop', volume: 0.62 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'tick', volume: 0.55 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'suspenseRiser', volume: 0.75 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'bellDing', volume: 0.78 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'magicChime', volume: 0.55 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'calmPulse', volume: 0.62 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgMysteryTension', volume: 0.2 },
    }),
  },
  {
    id: 'islamicCalm',
    label: 'تراثي وهادئ 🕌',
    sub: 'نغمات ناعمة + خلفية روحانية',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'whoosh', volume: 0.42 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'chime', volume: 0.6 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'softPop', volume: 0.45 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'softPop', volume: 0.55 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'tick', volume: 0.45 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'calmPulse', volume: 0.62 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'chime', volume: 0.78 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'magicChime', volume: 0.52 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'bellDing', volume: 0.6 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgIslamicCalm', volume: 0.18 },
    }),
  },
  {
    id: 'epicTrailer',
    label: 'ملحمي وبرومو 🎬',
    sub: 'ضربات أوركسترالية + بوق احتفالي + تصاعد توتر',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'dramaticHit', volume: 0.68 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'gongStrike', volume: 0.72 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'swipeCard', volume: 0.55 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'popDouble', volume: 0.68 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'clockChime', volume: 0.58 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'risingTension', volume: 0.8 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'fanfareBrass', volume: 0.9 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'magicWand', volume: 0.62 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'crowdCheer', volume: 0.72 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgEpicTrailer', volume: 0.2 },
    }),
  },
  {
    id: 'sportsArena',
    label: 'ملاعب وتحدي ⚽',
    sub: 'هتاف الجمهور + بوق + إيقاع رياضي حماسي',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'swipeCard', volume: 0.64 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'impactBoom', volume: 0.72 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'woodBlock', volume: 0.55 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'popDouble', volume: 0.68 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'woodBlock', volume: 0.62 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'heartbeat', volume: 0.78 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'crowdCheer', volume: 0.88 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'bellDing', volume: 0.6 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'fanfareBrass', volume: 0.76 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgSportsStadium', volume: 0.2 },
    }),
  },
  {
    id: 'cyberNeon',
    label: 'سايبر نيون 🤖',
    sub: 'إشارات رقمية + غليتش + سينثويف تقني',
    apply: (cur) => ({
      ...cur,
      slideTransition: { ...cur.slideTransition, sourceType: 'builtin', builtinId: 'glitchDrop', volume: 0.62 },
      questionEnter: { ...cur.questionEnter, sourceType: 'builtin', builtinId: 'cyberBeep', volume: 0.7 },
      narrativeBeat: { ...cur.narrativeBeat, sourceType: 'builtin', builtinId: 'laserZap', volume: 0.52 },
      optionEnter: { ...cur.optionEnter, sourceType: 'builtin', builtinId: 'cyberBeep', volume: 0.6 },
      countdownTick: { ...cur.countdownTick, sourceType: 'builtin', builtinId: 'tick', volume: 0.64 },
      suspense: { ...cur.suspense, sourceType: 'builtin', builtinId: 'risingTension', volume: 0.78 },
      correctReveal: { ...cur.correctReveal, sourceType: 'builtin', builtinId: 'arcadeLevelUp', volume: 0.88 },
      explanationReveal: { ...cur.explanationReveal, sourceType: 'builtin', builtinId: 'magicWand', volume: 0.58 },
      endCardEnter: { ...cur.endCardEnter, sourceType: 'builtin', builtinId: 'victoryChord', volume: 0.75 },
      bgMusic: { ...cur.bgMusic, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'bgCyberSynth', volume: 0.2 },
    }),
  },
];

export const AudioTimingPanel: React.FC<AudioTimingPanelProps> = ({
  workspaceType,
  audio,
  timing,
  template,
  onAudioChange,
  onTimingChange,
  onTemplateChange,
}) => {
  const isNonQuizWorkspace =
    workspaceType === 'reminder' ||
    workspaceType === 'stickman' ||
    workspaceType === 'narrative';

  const visibleChannels = React.useMemo(() => {
    if (workspaceType === 'reminder') {
      const allowed = new Set<AudioSlotId>([
        'slideTransition',
        'questionEnter',
        'explanationReveal',
        'endCardEnter',
        'bgMusic',
      ]);
      return AUDIO_CHANNELS.filter((c) => allowed.has(c.id));
    }
    if (workspaceType === 'stickman' || workspaceType === 'narrative') {
      const allowed = new Set<AudioSlotId>([
        'slideTransition',
        'questionEnter',
        'narrativeBeat',
        'explanationReveal',
        'endCardEnter',
        'bgMusic',
      ]);
      return AUDIO_CHANNELS.filter((c) => allowed.has(c.id));
    }
    return AUDIO_CHANNELS;
  }, [workspaceType]);

  const visibleSoundPacks = React.useMemo(() => {
    if (workspaceType === 'reminder') {
      return SOUND_PACK_PRESETS.filter(
        (p) => p.id === 'islamicCalm' || p.id === 'mysteryStory'
      );
    }
    return SOUND_PACK_PRESETS;
  }, [workspaceType]);
  const fileInputsRef = useRef<Partial<Record<AudioSlotId, HTMLInputElement | null>>>({});
  const ambientFileInputRef = useRef<HTMLInputElement | null>(null);
  const isPanelPreviewingAmbientRef = useRef(false);
  const [ambientCategory, setAmbientCategory] = useState<AmbientSoundCategory>('all');
  const [previewingAmbientKey, setPreviewingAmbientKey] = useState<string | null>(null);
  const currentAmbient: AmbientSoundConfig = audio.ambient ?? {
    ...(DEFAULT_AUDIO.ambient ?? { id: 'none', sourceType: 'builtin', volume: 0.32, autoDuck: true }),
  };
  const [bgPreviewPlaying, setBgPreviewPlaying] = useState(false);
  const bgPreviewOwnedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (bgPreviewOwnedRef.current) {
        soundEngine.stopBgMusic();
        bgPreviewOwnedRef.current = false;
      }
      if (isPanelPreviewingAmbientRef.current) {
        soundEngine.stopAmbientSound();
        isPanelPreviewingAmbientRef.current = false;
      }
    };
  }, []);

  const updateAmbient = (partial: Partial<AmbientSoundConfig>) => {
    const nextAmbient: AmbientSoundConfig = {
      ...currentAmbient,
      ...partial,
    };
    onAudioChange({
      ...audio,
      ambient: nextAmbient,
    });
    return nextAmbient;
  };

  const handleStopAmbientPreview = () => {
    soundEngine.stopAmbientSound();
    isPanelPreviewingAmbientRef.current = false;
    setPreviewingAmbientKey(null);
  };

  const handlePreviewAmbient = async (cfg: AmbientSoundConfig, key: string) => {
    triggerHaptic('light');
    if (previewingAmbientKey === key) {
      handleStopAmbientPreview();
      return;
    }
    if (cfg.sourceType !== 'custom' && cfg.id === 'none') {
      handleStopAmbientPreview();
      return;
    }
    const effectiveCfg: AmbientSoundConfig = {
      ...cfg,
      volume: Math.max(0.08, cfg.volume ?? 0.32),
    };
    isPanelPreviewingAmbientRef.current = true;
    setPreviewingAmbientKey(key);
    await soundEngine.previewAmbientSound(effectiveCfg);
  };

  const handleUploadAmbientAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const duration = await soundEngine.getAudioDuration(dataUrl);
    const nextCfg = updateAmbient({
      sourceType: 'custom',
      customFileName: file.name,
      customDataUrl: dataUrl,
      duration,
      volume: currentAmbient.volume > 0.01 ? currentAmbient.volume : 0.32,
    });
    e.target.value = '';
    if (previewingAmbientKey) {
      void handlePreviewAmbient(nextCfg, 'custom');
    }
  };

  const updateSlot = (slotId: AudioSlotId, partial: Partial<AudioSlotConfig>) => {
    onAudioChange({
      ...audio,
      [slotId]: { ...(audio[slotId] ?? DEFAULT_AUDIO[slotId]), ...partial },
    });
  };

  const handleUploadAudio = async (
    slotId: AudioSlotId,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const duration = await soundEngine.getAudioDuration(dataUrl);
    updateSlot(slotId, {
      sourceType: 'custom',
      customFileName: file.name,
      customDataUrl: dataUrl,
      duration,
    });
    e.target.value = '';
  };

  const handleTestPlay = async (slotId: AudioSlotId) => {
    triggerHaptic('light');
    soundEngine.getContext();
    const cfg = audio[slotId] ?? DEFAULT_AUDIO[slotId];
    if (slotId === 'bgMusic') {
      if (bgPreviewPlaying && soundEngine.isBgMusicPlaying()) {
        soundEngine.stopBgMusic();
        bgPreviewOwnedRef.current = false;
        setBgPreviewPlaying(false);
        return;
      }
      const hasTrack =
        (cfg.sourceType === 'custom' && !!cfg.customDataUrl) ||
        (cfg.bgPresetId && cfg.bgPresetId !== 'none');
      if (!hasTrack) {
        soundEngine.stopBgMusic();
        bgPreviewOwnedRef.current = false;
        setBgPreviewPlaying(false);
        return;
      }
      const src = await soundEngine.startBgMusic(cfg);
      bgPreviewOwnedRef.current = Boolean(src);
      setBgPreviewPlaying(Boolean(src));
      return;
    }
    await soundEngine.playSlot(cfg);
  };

  const handleMuteAllAudio = () => {
    triggerHaptic('light');
    if (bgPreviewOwnedRef.current) {
      soundEngine.stopBgMusic();
      bgPreviewOwnedRef.current = false;
      setBgPreviewPlaying(false);
    }
    const next: AudioSettings = { ...audio };
    for (const ch of AUDIO_CHANNELS) {
      const cur = next[ch.id] ?? DEFAULT_AUDIO[ch.id];
      next[ch.id] = ch.isBg
        ? { ...cur, sourceType: 'builtin', builtinId: 'none', bgPresetId: 'none' }
        : { ...cur, sourceType: 'builtin', builtinId: 'none' };
    }
    onAudioChange(next);
  };

  const handleResetDefaultAudio = () => {
    triggerHaptic('light');
    if (bgPreviewOwnedRef.current) {
      soundEngine.stopBgMusic();
      bgPreviewOwnedRef.current = false;
      setBgPreviewPlaying(false);
    }
    onAudioChange({
      questionEnter: { ...DEFAULT_AUDIO.questionEnter },
      optionEnter: { ...DEFAULT_AUDIO.optionEnter },
      countdownTick: { ...DEFAULT_AUDIO.countdownTick },
      suspense: { ...DEFAULT_AUDIO.suspense },
      correctReveal: { ...DEFAULT_AUDIO.correctReveal },
      slideTransition: { ...DEFAULT_AUDIO.slideTransition },
      narrativeBeat: { ...DEFAULT_AUDIO.narrativeBeat },
      explanationReveal: { ...DEFAULT_AUDIO.explanationReveal },
      endCardEnter: { ...DEFAULT_AUDIO.endCardEnter },
      bgMusic: { ...DEFAULT_AUDIO.bgMusic },
      ambient: DEFAULT_AUDIO.ambient
        ? { ...DEFAULT_AUDIO.ambient }
        : { id: 'none', sourceType: 'builtin', volume: 0.34, autoDuck: true },
    });
  };

  const patchTiming = (partial: Partial<TimingSettings>) => {
    onTimingChange({ ...timing, ...partial });
  };

  const patchTemplate = (partial: Partial<TemplateSettings>, immediate = true) => {
    if (!template || !onTemplateChange) return;
    onTemplateChange({ ...template, ...partial }, immediate);
  };

  const triggerTimerPreview = () => {
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('shortvedio:preview-jump-play', { detail: { phase: 'timer' } })
      );
    }, 45);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Auto-Sync Audio Timing Toggle */}
      <section className="flex flex-col gap-3 p-3.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/40">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={timing.autoSyncWithAudio}
            onChange={(e) => patchTiming({ autoSyncWithAudio: e.target.checked })}
            className="mt-1 w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
          />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
              انتقال تلقائي عند انتهاء الصوت (تزامن مع التعليق الصوتي)
            </span>
            <span className="text-[11px] text-[var(--pmuted)] leading-relaxed">
              يبدأ الصوت تلقائياً مع السؤال أو الخيار، وعند انتهاء الملف الصوتي ينتقل
              للمرحلة التي تليه دون تداخل.
            </span>
          </div>
        </label>

        {timing.autoSyncWithAudio && (
          <label className="flex flex-col gap-1 pt-1 border-t border-[#00B050]/25">
            <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
              <span>مهلة قصيرة بعد انتهاء كل صوت</span>
              <span className="font-mono-nums text-[#00B050] dark:text-[#6ee7b7]">
                {(timing.audioEndGap ?? 0.15).toFixed(2)} ث
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.0}
              step={0.05}
              value={timing.audioEndGap ?? 0.15}
              onChange={(e) => patchTiming({ audioEndGap: parseFloat(e.target.value) })}
              className="w-full"
            />
          </label>
        )}

        {template && onTemplateChange && (
          <label className="flex items-start justify-between gap-2.5 pt-2 border-t border-[#00B050]/25 cursor-pointer">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-[var(--ptxt)]">
                موازنة مستوى الصوت تلقائياً بين الراوي والمقاطع (RMS Auto-Leveling 🔊)
              </span>
              <span className="text-[10px] text-[var(--pmuted)] leading-relaxed">
                يوحّد علو صوتك المسجل مع أصوات الذكاء الاصطناعي ومقاطع التفاعل دون تفاوت عند التصدير
              </span>
            </div>
            <input
              type="checkbox"
              checked={template.autoLevelAudio !== false}
              onChange={(e) => {
                triggerHaptic('selection');
                onTemplateChange({ ...template, autoLevelAudio: e.target.checked }, true);
              }}
              className="mt-0.5 w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
          </label>
        )}

        <div className="pt-2 border-t border-[#00B050]/25 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
            <span className="font-bold">سرعة صوت المعلق والأسئلة</span>
            <span className="font-mono-nums font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
              {(timing.voiceSpeed ?? 1.0).toFixed(2)}×
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={1.35}
            step={0.05}
            value={timing.voiceSpeed ?? 1.0}
            onChange={(e) => patchTiming({ voiceSpeed: parseFloat(e.target.value) })}
            className="w-full"
          />
          <div className="grid grid-cols-4 gap-1">
            {[
              { rate: 0.9, label: '0.9× هادئ' },
              { rate: 1.0, label: '1.0× طبيعي' },
              { rate: 1.15, label: '1.15× سريع' },
              { rate: 1.25, label: '1.25× خاطف' },
            ].map((sp) => {
              const curRate = timing.voiceSpeed ?? 1.0;
              const active = Math.abs(curRate - sp.rate) < 0.025;
              return (
                <button
                  key={sp.rate}
                  type="button"
                  onClick={() => patchTiming({ voiceSpeed: sp.rate })}
                  className={`py-1 px-1 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00B050] border-[#00B050] text-white'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2 border-t border-[#00B050]/25 flex flex-col gap-2">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={timing.autoDuckMusic !== false}
              onChange={(e) => patchTiming({ autoDuckMusic: e.target.checked })}
              className="mt-0.5 w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-[var(--ptxt)]">
                خفض موسيقى الخلفية تلقائياً أثناء كلام المذيع (Auto-Ducking)
              </span>
              <span className="text-[11px] text-[var(--pmuted)]">
                تخف الموسيقى تلقائياً عند نطق السؤال والخيارات ثم تعود طبيعياً.
              </span>
            </div>
          </label>

          {timing.autoDuckMusic !== false && (
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
                <span>مستوى الموسيقى أثناء الكلام</span>
                <span className="font-mono-nums text-[#00B050] dark:text-[#6ee7b7]">
                  {Math.round((timing.bgMusicDuckRatio ?? 0.22) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.65}
                step={0.05}
                value={timing.bgMusicDuckRatio ?? 0.22}
                onChange={(e) =>
                  patchTiming({ bgMusicDuckRatio: parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </label>
          )}
        </div>
      </section>

      {/* 1. Audio Channels + Built-in Packs + BG Music */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-[var(--ptxt)]">
            1. الأصوات والموسيقى لكل مراحل الفيديو
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleMuteAllAudio}
              title="كتم جميع المؤثرات والموسيقى"
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-rose-400 text-[10.5px] font-bold text-[var(--pmuted)] hover:text-rose-400 cursor-pointer"
            >
              <VolumeX className="w-3 h-3" />
              <span>كتم الكل</span>
            </button>
            <button
              type="button"
              onClick={handleResetDefaultAudio}
              title="تفعيل الأصوات الافتراضية الكاملة"
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10.5px] font-bold text-[var(--ptxt)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-[#00B050]" />
              <span>تفعيل الكل</span>
            </button>
          </div>
        </div>

        {/* 1-Click Sound Packs */}
        <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <span className="text-[11px] font-bold text-[var(--ptxt)]">
            باقات الأصوات الشاملة (ضغطة واحدة لكل القنوات + الموسيقى):
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {visibleSoundPacks.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  if (bgPreviewOwnedRef.current) {
                    soundEngine.stopBgMusic();
                    bgPreviewOwnedRef.current = false;
                    setBgPreviewPlaying(false);
                  }
                  onAudioChange(pack.apply(audio));
                }}
                className="flex flex-col items-start text-right gap-0.5 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-bold text-[var(--ptxt)]">{pack.label}</span>
                <span className="text-[9.5px] text-[var(--pmuted)] leading-tight">{pack.sub}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {visibleChannels.map((ch) => {
            const cfg = audio[ch.id] ?? DEFAULT_AUDIO[ch.id];
            const isCustom = cfg?.sourceType === 'custom' && !!cfg.customDataUrl;
            const isBgActivePreview = ch.isBg && bgPreviewPlaying;
            const bgHasAudio =
              !ch.isBg || isCustom || (!!cfg.bgPresetId && cfg.bgPresetId !== 'none');

            return (
              <div
                key={ch.id}
                className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[var(--ptxt)]">{ch.title}</div>
                    <div className="text-[11px] text-[var(--pmuted)] mt-0.5">{ch.subtitle}</div>
                  </div>

                  <button
                    type="button"
                    disabled={ch.isBg && !bgHasAudio && !isBgActivePreview}
                    onClick={() => void handleTestPlay(ch.id)}
                    title={isBgActivePreview ? 'إيقاف الموسيقى' : 'تجربة الصوت'}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isBgActivePreview
                        ? 'bg-rose-500/15 border-rose-500/45 text-rose-400'
                        : 'bg-[var(--panel)] hover:border-[var(--gold)] border-[var(--pline)] text-[#00B050] dark:text-[#6ee7b7]'
                    }`}
                  >
                    {isBgActivePreview ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{isBgActivePreview ? 'إيقاف' : 'اختبار'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {ch.isBg && !isCustom ? (
                    <select
                      value={cfg.bgPresetId ?? 'none'}
                      onChange={(e) => {
                        const nextPreset = e.target.value as BuiltInBgMusicId;
                        if (bgPreviewOwnedRef.current) {
                          soundEngine.stopBgMusic();
                          bgPreviewOwnedRef.current = false;
                          setBgPreviewPlaying(false);
                        }
                        updateSlot(ch.id, {
                          sourceType: 'builtin',
                          builtinId: 'none',
                          bgPresetId: nextPreset,
                        });
                      }}
                      className="flex-1 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                    >
                      {BUILTIN_BG_MUSIC_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : !ch.isBg && !isCustom ? (
                    <select
                      value={cfg.builtinId}
                      onChange={(e) =>
                        updateSlot(ch.id, {
                          sourceType: 'builtin',
                          builtinId: e.target.value as BuiltInSfxId,
                        })
                      }
                      className="flex-1 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                    >
                      {BUILTIN_SFX_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex-1 flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] truncate">
                      <Music className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
                      <span className="truncate">
                        {`✓ مرفوع: ${cfg.customFileName || 'ملف صوتي'}${
                          cfg.duration ? ` (${cfg.duration.toFixed(1)} ث)` : ''
                        }`}
                      </span>
                    </div>
                  )}

                  <input
                    ref={(el) => {
                      fileInputsRef.current[ch.id] = el;
                    }}
                    type="file"
                    accept="audio/*"
                    onChange={(e) => void handleUploadAudio(ch.id, e)}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputsRef.current[ch.id]?.click()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/25 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/35 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isCustom ? 'تغيير' : 'رفع صوت'}</span>
                  </button>

                  {isCustom && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSlot(ch.id, {
                          sourceType: 'builtin',
                          customDataUrl: undefined,
                          customFileName: undefined,
                          duration: undefined,
                        })
                      }
                      title="إزالة الملف المخصص"
                      className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <label className="flex items-center gap-3">
                  <span className="text-[11px] text-[var(--pmuted)] whitespace-nowrap">مستوى الصوت</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={cfg.volume}
                    onChange={(e) =>
                      updateSlot(ch.id, { volume: parseFloat(e.target.value) })
                    }
                    className="flex-1 h-1"
                  />
                  <span className="font-mono-nums text-[11px] text-[var(--ptxt)] w-9 text-left">
                    {Math.round(cfg.volume * 100)}%
                  </span>
                </label>
              </div>
            );
          })}
        </div>
      </section>

      {/* 1.5 Ambient Sound Effects Library */}
      <section className="flex flex-col gap-3 border-t border-[var(--pline)] pt-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--ptxt)] flex items-center gap-1.5">
              <Waves className="w-4 h-4 text-[#00B050]" />
              <span>مكتبة المؤثرات الصوتية المحيطية للأجواء والقصص</span>
            </h2>
            <p className="text-[11px] text-[var(--pmuted)] mt-0.5 leading-relaxed">
              طبقة أجواء سينمائية مستمرة في الخلفية (تعمل في المعاينة والتصدير دون إنترنت) للفيديوهات الدينية والقصصية والمسابقات.
            </p>
          </div>
          {previewingAmbientKey && (
            <button
              type="button"
              onClick={handleStopAmbientPreview}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-400 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>إيقاف المعاينة</span>
            </button>
          )}
        </div>

        {/* Category filter tabs */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all' as AmbientSoundCategory, label: 'الكل' },
            { id: 'heritage' as AmbientSoundCategory, label: 'ديني وتراثي 🕌' },
            { id: 'nature' as AmbientSoundCategory, label: 'طبيعة 🌿' },
            { id: 'crowd' as AmbientSoundCategory, label: 'جمهور ومسابقات 🏟️' },
          ].map((cat) => {
            const active = ambientCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setAmbientCategory(cat.id);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* None option + Presets Grid */}
        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              handleStopAmbientPreview();
              updateAmbient({ id: 'none', sourceType: 'builtin' });
            }}
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-right transition-colors cursor-pointer ${
              currentAmbient.sourceType !== 'custom' && currentAmbient.id === 'none'
                ? 'bg-[#00B050]/15 border-[#00B050] text-[var(--ptxt)]'
                : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:border-[var(--gold)]'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-base leading-none">🔇</span>
              <div>
                <div className="text-xs font-bold text-[var(--ptxt)]">بدون مؤثرات محيطية</div>
                <div className="text-[10px] text-[var(--pmuted)]">تشغيل الصوتيات والموسيقى المعتادة فقط</div>
              </div>
            </div>
            {currentAmbient.sourceType !== 'custom' && currentAmbient.id === 'none' && (
              <span className="text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7]">مُفعّل</span>
            )}
          </button>

          {AMBIENT_SOUND_PRESETS.filter(
            (preset) => ambientCategory === 'all' || preset.category === ambientCategory
          ).map((preset) => {
            const isSelected =
              currentAmbient.sourceType !== 'custom' && currentAmbient.id === preset.id;
            const isPreviewing = previewingAmbientKey === preset.id;
            return (
              <div
                key={preset.id}
                onClick={() => {
                  triggerHaptic('light');
                  const nextVol =
                    currentAmbient.id === 'none' || currentAmbient.volume <= 0.01
                      ? preset.defaultVolume
                      : currentAmbient.volume;
                  const nextCfg = updateAmbient({
                    id: preset.id as AmbientSoundId,
                    sourceType: 'builtin',
                    volume: nextVol,
                  });
                  if (previewingAmbientKey) {
                    void handlePreviewAmbient(nextCfg, preset.id);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    const nextVol =
                      currentAmbient.id === 'none' || currentAmbient.volume <= 0.01
                        ? preset.defaultVolume
                        : currentAmbient.volume;
                    updateAmbient({
                      id: preset.id as AmbientSoundId,
                      sourceType: 'builtin',
                      volume: nextVol,
                    });
                  }
                }}
                className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#00B050]/15 border-[#00B050]'
                    : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="text-lg leading-none mt-0.5 shrink-0">{preset.emoji}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ptxt)] flex items-center gap-1.5">
                      <span className="truncate">{preset.label}</span>
                      {isSelected && (
                        <span className="text-[10px] font-bold text-[#00B050] dark:text-[#6ee7b7] shrink-0">
                          ✓ مختار
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[var(--pmuted)] mt-0.5 leading-snug">
                      {preset.subtitle}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const previewCfg: AmbientSoundConfig = {
                      id: preset.id as AmbientSoundId,
                      sourceType: 'builtin',
                      volume:
                        isSelected && currentAmbient.volume > 0.01
                          ? currentAmbient.volume
                          : preset.defaultVolume,
                      autoDuck: currentAmbient.autoDuck,
                    };
                    void handlePreviewAmbient(previewCfg, preset.id);
                  }}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isPreviewing
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                      : 'bg-[var(--panel)] border-[var(--pline)] hover:border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                  }`}
                >
                  {isPreviewing ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>إيقاف</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>معاينة</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Custom ambient upload */}
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <input
            ref={ambientFileInputRef}
            type="file"
            accept="audio/*"
            onChange={(e) => void handleUploadAmbientAudio(e)}
            className="hidden"
          />
          <div className="flex-1 flex items-center gap-2 min-w-0 text-xs text-[var(--ptxt)]">
            <Volume2 className="w-3.5 h-3.5 text-[#00B050] shrink-0" />
            <span className="truncate">
              {currentAmbient.sourceType === 'custom' && currentAmbient.customDataUrl
                ? `✓ صوت محيطي مخصص: ${currentAmbient.customFileName || 'ملف صوتي'}${
                    currentAmbient.duration ? ` (${currentAmbient.duration.toFixed(1)} ث)` : ''
                  }`
                : 'أو ارفع ملف أجواء خاص بك (MP3 · WAV · OGG)'}
            </span>
          </div>

          {currentAmbient.sourceType === 'custom' && currentAmbient.customDataUrl && (
            <>
              <button
                type="button"
                onClick={() => void handlePreviewAmbient(currentAmbient, 'custom')}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[#00B050] dark:text-[#6ee7b7] text-[11px] font-bold shrink-0 cursor-pointer"
              >
                {previewingAmbientKey === 'custom' ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (previewingAmbientKey === 'custom') handleStopAmbientPreview();
                  updateAmbient({
                    sourceType: 'builtin',
                    customDataUrl: undefined,
                    customFileName: undefined,
                    duration: undefined,
                  });
                }}
                title="إزالة الملف المحيطي المخصص"
                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => ambientFileInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/25 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/35 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            <span>{currentAmbient.sourceType === 'custom' ? 'تغيير' : 'رفع ملف'}</span>
          </button>
        </div>

        {/* Ambient volume + autoDuck */}
        <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <label className="flex items-center gap-3">
            <span className="text-[11px] font-bold text-[var(--ptxt)] whitespace-nowrap">
              مستوى الصوت المحيطي
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={currentAmbient.volume}
              onChange={(e) => {
                const nextVol = parseFloat(e.target.value);
                const nextCfg = updateAmbient({ volume: nextVol });
                if (previewingAmbientKey) {
                  void soundEngine.previewAmbientSound(nextCfg);
                }
              }}
              className="flex-1 h-1"
            />
            <span className="font-mono-nums text-[11px] text-[var(--ptxt)] w-9 text-left">
              {Math.round(currentAmbient.volume * 100)}%
            </span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={currentAmbient.autoDuck !== false}
              onChange={(e) => updateAmbient({ autoDuck: e.target.checked })}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
            <span className="text-[11px] font-semibold text-[var(--ptxt)]">
              خفض الصوت المحيطي تلقائياً أثناء كلام المذيع
            </span>
          </label>
        </div>
      </section>

      {/* 2. Animation Timing Controls */}
      <section className="flex flex-col gap-3 border-t border-[var(--pline)] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--ptxt)]">
            {isNonQuizWorkspace ? '2. توقيت المشاهد والانتقالات (ثانية)' : '2. التوقيت والعداد (ثانية)'}
          </h2>
          <button
            type="button"
            onClick={() => onTimingChange({ ...DEFAULT_TIMING })}
            title="استعادة أوقات التوقيت الافتراضية"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#00B050]" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>

        {isNonQuizWorkspace ? (
          <div className="flex flex-col gap-3">
            <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--pmuted)] leading-relaxed">
              في هذا القسم يتم تحديد مدة كل مشهد أو تلاوة مباشرة داخل بطاقة الشريحة أو تلقائياً من طول الملف الصوتي المرفق.
            </div>
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
                <span>فاصل الانتقال بين المشاهد</span>
                <span className="font-mono-nums text-[#00B050] dark:text-[#6ee7b7] font-bold">
                  {(timing.transitionGap ?? 0.3).toFixed(2)} ث
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3.0}
                step={0.1}
                value={timing.transitionGap ?? 0.3}
                onChange={(e) =>
                  patchTiming({ transitionGap: parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </label>
          </div>
        ) : (
        <>
        {/* 1-Click Retention & Speed Presets */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] text-[var(--pmuted)]">
            أوضاع التوقيت الجاهزة (ضغطة واحدة):
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {[
              {
                id: 'challenge3s',
                label: 'تحدي ٣ ثوانٍ 🔥',
                sub: '3ث + نبض التسرع + شريط',
                applyExtras: true,
                values: {
                  introHold: 0,
                  questionReadDelay: 0.75,
                  optionStaggerDelay: 0.25,
                  thinkingDuration: 3.0,
                  suspenseDuration: 0.7,
                  revealHoldDuration: 1.85,
                  transitionGap: 0.2,
                },
              },
              {
                id: 'fastShorts',
                label: 'شورتس سريع ⚡',
                sub: '3.5ث عداد · مشاهدات عالية',
                applyExtras: false,
                values: {
                  introHold: 0,
                  questionReadDelay: 0.7,
                  optionStaggerDelay: 0.25,
                  thinkingDuration: 3.5,
                  suspenseDuration: 0.8,
                  revealHoldDuration: 2.0,
                  transitionGap: 0.2,
                },
              },
              {
                id: 'balanced',
                label: 'متوازن ⚖️',
                sub: '5ث عداد · قياسي',
                applyExtras: false,
                values: {
                  introHold: DEFAULT_TIMING.introHold,
                  questionReadDelay: DEFAULT_TIMING.questionReadDelay,
                  optionStaggerDelay: DEFAULT_TIMING.optionStaggerDelay,
                  thinkingDuration: DEFAULT_TIMING.thinkingDuration,
                  suspenseDuration: DEFAULT_TIMING.suspenseDuration,
                  revealHoldDuration: DEFAULT_TIMING.revealHoldDuration,
                  transitionGap: DEFAULT_TIMING.transitionGap,
                },
              },
              {
                id: 'deepChallenge',
                label: 'تحدي عميق 🧮',
                sub: '8ث عداد · رياضيات/ألغاز',
                applyExtras: false,
                values: {
                  introHold: 0.2,
                  questionReadDelay: 1.4,
                  optionStaggerDelay: 0.45,
                  thinkingDuration: 8.0,
                  suspenseDuration: 1.2,
                  revealHoldDuration: 3.25,
                  transitionGap: 0.4,
                },
              },
            ].map((preset) => {
              const isSelected =
                Math.abs((timing.thinkingDuration ?? 0) - preset.values.thinkingDuration) < 0.05 &&
                Math.abs((timing.suspenseDuration ?? 0) - preset.values.suspenseDuration) < 0.05 &&
                Math.abs((timing.revealHoldDuration ?? 0) - preset.values.revealHoldDuration) < 0.05;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    patchTiming(preset.values);
                    if (preset.applyExtras && template && onTemplateChange) {
                      onTemplateChange(
                        {
                          ...template,
                          timerUrgentPulse: true,
                          timerUrgentThreshold: 2,
                          timerUrgentRushBanner: true,
                          timerUrgentRushText: 'أسرع! باقي ثانيتين ⚡',
                          timerUrgentDoubleBeat: true,
                          showVideoProgressBar: true,
                          videoProgressBarColor: template.videoProgressBarColor || '#00B050',
                        },
                        true
                      );
                    }
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)]'
                  }`}
                >
                  <span className="text-[11px] font-bold whitespace-nowrap">{preset.label}</span>
                  <span className="text-[9.5px] text-[var(--pmuted)] leading-tight">
                    {preset.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {[
            {
              key: 'introHold' as const,
              label: 'مهلة قبل ظهور السؤال (0 = فوري مع الصوت)',
              min: 0,
              max: 4.0,
              step: 0.05,
            },
            {
              key: 'questionReadDelay' as const,
              label: 'مهلة السؤال قبل الخيار الأول',
              min: 0.1,
              max: 8.0,
              step: 0.1,
            },
            {
              key: 'optionStaggerDelay' as const,
              label: 'الفاصل بين كل خيار وآخر',
              min: 0.1,
              max: 4.0,
              step: 0.05,
            },
            {
              key: 'thinkingDuration' as const,
              label: 'مدة العد التنازلي قبل الجواب (بالثواني)',
              min: 1.0,
              max: 30.0,
              step: 0.5,
            },
            {
              key: 'suspenseDuration' as const,
              label: 'مدة التشويق والنبض قبل كشف الجواب',
              min: 0,
              max: 5.0,
              step: 0.2,
            },
            {
              key: 'revealHoldDuration' as const,
              label: 'مدة بقاء الناتج الصحيح بالأخضر',
              min: 0.5,
              max: 12.0,
              step: 0.25,
            },
            {
              key: 'transitionGap' as const,
              label: 'فاصل بين الشرائح',
              min: 0,
              max: 4.0,
              step: 0.1,
            },
          ].map((item) => (
            <div key={item.key} className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs text-[var(--ptxt)]">
                  <span>{item.label}</span>
                  <span className="font-mono-nums text-[#00B050] dark:text-[#6ee7b7] font-bold">
                    {(timing[item.key] ?? 0).toFixed(item.key === 'thinkingDuration' ? 1 : 2)} ث
                  </span>
                </div>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  step={item.step}
                  value={Math.min(item.max, timing[item.key] ?? 0)}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    patchTiming(
                      item.key === 'thinkingDuration'
                        ? { thinkingDuration: val, escalatingSpeed: false }
                        : { [item.key]: val }
                    );
                  }}
                  className="w-full"
                />
              </label>
              {item.key === 'thinkingDuration' && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {[3, 5, 7, 10, 12, 15].map((sec) => {
                    const active = Math.abs((timing.thinkingDuration ?? 5) - sec) < 0.05;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          patchTiming({ thinkingDuration: sec, escalatingSpeed: false })
                        }
                        className={`px-2 py-1 rounded-lg border text-[10.5px] font-extrabold font-mono-nums cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#00B050] border-[#00B050] text-white'
                            : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
                        }`}
                      >
                        {sec} ث
                      </button>
                    );
                  })}
                  <label className="mr-auto flex items-center gap-1 text-[10.5px] text-[var(--pmuted)]">
                    <span>أو رقم:</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      value={Math.round(timing.thinkingDuration ?? 5)}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        if (!Number.isFinite(raw)) return;
                        patchTiming({
                          thinkingDuration: Math.max(1, Math.min(60, raw)),
                          escalatingSpeed: false,
                        });
                      }}
                      className="w-14 px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-center text-[11px] font-bold font-mono-nums text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                    />
                    <span>ث</span>
                  </label>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Escalating Speed / Progressive Difficulty */}
        <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-[var(--ptxt)]">
                تسريع العداد تصاعدياً في الأسئلة الأخيرة ⚡
              </div>
              <div className="text-[11px] text-[var(--pmuted)] mt-0.5">
                يقصر وقت التفكير تدريجياً مع كل سؤال لرفع الحماس ومنع الملل
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(timing.escalatingSpeed)}
              onChange={(e) => patchTiming({ escalatingSpeed: e.target.checked })}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
          </label>

          {timing.escalatingSpeed && (
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--pline)]">
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px] text-[var(--ptxt)]">
                  <span>نقص لكل سؤال</span>
                  <span className="font-mono-nums font-bold text-[#00B050]">
                    -{(timing.escalatingStepSeconds ?? 0.5).toFixed(2)} ث
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.0}
                  step={0.25}
                  value={timing.escalatingStepSeconds ?? 0.5}
                  onChange={(e) =>
                    patchTiming({ escalatingStepSeconds: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px] text-[var(--ptxt)]">
                  <span>أقل وقت مسموح</span>
                  <span className="font-mono-nums font-bold text-[var(--gold)]">
                    {(timing.escalatingMinSeconds ?? 2.0).toFixed(1)} ث
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={5.0}
                  step={0.5}
                  value={timing.escalatingMinSeconds ?? 2.0}
                  onChange={(e) =>
                    patchTiming({ escalatingMinSeconds: parseFloat(e.target.value) })
                  }
                />
              </label>
            </div>
          )}
        </div>
        </>
        )}
      </section>

      {/* Spoken Option Reading Color Highlight Quick Toggle */}
      {!isNonQuizWorkspace && template && onTemplateChange && (
        <section className="flex flex-col gap-2.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-[var(--ptxt)]">
                تلوين كل خيار تلقائياً أثناء قراءته صوتياً 🎨
              </div>
              <div className="text-[10.5px] text-[var(--pmuted)] mt-0.5">
                يتلوّن صندوق الخيار المقروء حالياً بلون واضح متزامن مع القراءة الصوتية
              </div>
            </div>
            <input
              type="checkbox"
              checked={template.highlightSpokenOption !== false}
              onChange={(e) => patchTemplate({ highlightSpokenOption: e.target.checked })}
              className="w-4 h-4 accent-[#00B050] rounded cursor-pointer shrink-0"
            />
          </label>
          {template.highlightSpokenOption !== false && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--pline)]">
              <span className="text-[11px] text-[var(--pmuted)]">لون الخيار أثناء القراءة</span>
              <div className="flex items-center gap-1.5">
                {['#D97706', '#0284C7', '#7C3AED', '#DB2777', '#059669'].map((hex) => {
                  const selected =
                    ((template.spokenOptionColor || '').trim() || '#D97706').toUpperCase() === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => patchTemplate({ spokenOptionColor: hex })}
                      title={hex}
                      className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                        selected
                          ? 'border-white scale-110 ring-2 ring-[#00B050]'
                          : 'border-[var(--pline)] hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
                <input
                  type="color"
                  value={template.spokenOptionColor?.trim() || '#D97706'}
                  onChange={(e) => patchTemplate({ spokenOptionColor: e.target.value })}
                  title="لون مخصص للخيار المقروء"
                  className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. Countdown Timer Design & Live Visual Sync */}
      {!isNonQuizWorkspace && template && onTemplateChange && (
        <section className="flex flex-col gap-3 border-t border-[var(--pline)] pt-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#00B050]" />
              <h2 className="text-sm font-bold text-[var(--ptxt)]">
                3. أنماط عرض المؤقت وتأثير اقتراب الانتهاء
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  triggerTimerPreview();
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#00B050]/15 hover:bg-[#00B050]/25 text-[#00B050] dark:text-[#6ee7b7] border border-[#00B050]/35 text-[10.5px] font-bold transition-colors cursor-pointer"
                title="تشغيل المعاينة بدءاً من لحظة المؤقت"
              >
                <Play className="w-2.5 h-2.5" />
                <span>معاينة المؤقت</span>
              </button>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[var(--surface)] text-[var(--ptxt)] border border-[var(--pline)] font-mono-nums">
                {Math.ceil(timing.thinkingDuration || 5)}
                {template.timerUnitSuffix ?? ''}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                {
                  id: 'circle',
                  label: 'عداد دائري',
                  hint: 'حلقة دائرية',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
                      <path d="M16 5 A11 11 0 1 1 6 20" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                      <text x="16" y="19.5" textAnchor="middle" fontSize="10" fontWeight="900" fill="currentColor">5</text>
                    </svg>
                  ),
                },
                {
                  id: 'bar',
                  label: 'شريط تناقص',
                  hint: 'تقدم أفقي متناقص',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <text x="16" y="12" textAnchor="middle" fontSize="9" fontWeight="900" fill="currentColor">5</text>
                      <rect x="3" y="17" width="26" height="6" rx="3" fill="currentColor" fillOpacity="0.2" />
                      <rect x="11" y="17" width="18" height="6" rx="3" fill="currentColor" />
                    </svg>
                  ),
                },
                {
                  id: 'digits',
                  label: 'مؤقت رقمي كبير',
                  hint: 'أرقام بارزة واضحة',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <text x="16" y="22.5" textAnchor="middle" fontSize="19" fontWeight="900" fill="currentColor">05</text>
                    </svg>
                  ),
                },
                {
                  id: 'neonRing',
                  label: 'حلقة نيون',
                  hint: 'إطار دائري مضيء',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <circle cx="16" cy="16" r="11" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="2.8" strokeDasharray="48 16" />
                      <text x="16" y="19.5" textAnchor="middle" fontSize="10" fontWeight="900" fill="currentColor">5</text>
                    </svg>
                  ),
                },
                {
                  id: 'pillCountdown',
                  label: 'كبسولة رقمية',
                  hint: 'حبة + شريط تناقص',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <rect x="3" y="7" width="26" height="18" rx="9" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="2" />
                      <text x="16" y="17" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="currentColor">5s</text>
                      <rect x="8" y="20" width="16" height="2.5" rx="1.2" fill="currentColor" />
                    </svg>
                  ),
                },
                {
                  id: 'channelBox',
                  label: 'مربع القناة',
                  hint: 'صندوق تلفزيوني',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <rect x="5" y="6" width="22" height="20" rx="5" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="2.2" />
                      <text x="16" y="19.5" textAnchor="middle" fontSize="11" fontWeight="900" fill="currentColor">5</text>
                    </svg>
                  ),
                },
                {
                  id: 'hexBadge',
                  label: 'شارة سداسية',
                  hint: 'أسلوب المسابقات',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <polygon points="8,7 24,7 29,16 24,25 8,25 3,16" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="2" />
                      <text x="16" y="19.5" textAnchor="middle" fontSize="10.5" fontWeight="900" fill="currentColor">5</text>
                    </svg>
                  ),
                },
                {
                  id: 'none',
                  label: 'إخفاء العداد',
                  hint: 'بدون مؤقت مرئي',
                  icon: (
                    <svg viewBox="0 0 32 32" className="w-6 h-6">
                      <circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
                      <line x1="8" y1="8" x2="24" y2="24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                    </svg>
                  ),
                },
              ] as Array<{ id: TimerStyle; label: string; hint: string; icon: React.ReactNode }>
            ).map((st) => {
              const active = template.timerStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    patchTemplate({ timerStyle: st.id });
                    if (st.id !== 'none') triggerTimerPreview();
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2 text-center transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)] text-[var(--ptxt)]'
                  }`}
                >
                  <div className={active ? 'text-[#00B050] dark:text-[#6ee7b7]' : 'text-[var(--pmuted)]'}>
                    {st.icon}
                  </div>
                  <span className="text-[11px] font-bold leading-tight">{st.label}</span>
                  <span className="text-[9.5px] text-[var(--pmuted)] leading-tight">{st.hint}</span>
                </button>
              );
            })}
          </div>

          {template.timerStyle !== 'none' && (
            <div className="flex flex-col gap-3 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold text-[var(--ptxt)]">مكان ظهور العداد</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'aboveOptions', label: 'فوق الخيارات' },
                      { id: 'aroundQuestion', label: 'يحيط بالسؤال' },
                      { id: 'centerOfOptions', label: 'وسط الخيارات' },
                      { id: 'belowOptions', label: 'أسفل الخيارات' },
                      { id: 'free', label: 'حُر (X / Y)' },
                    ] as Array<{ id: TimerPlacement; label: string }>
                  ).map((pl) => {
                    const active = (template.timerPlacement || 'aboveOptions') === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          patchTemplate({ timerPlacement: pl.id });
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                            : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                        }`}
                      >
                        {pl.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-[var(--ptxt)]">
                    <span>حجم العداد</span>
                    <span className="font-mono-nums font-bold text-[#00B050]">
                      {Math.round((template.timerScale ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={template.timerScale ?? 1}
                    onChange={(e) =>
                      patchTemplate({ timerScale: parseFloat(e.target.value) }, false)
                    }
                    className="w-full"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-[var(--ptxt)]">
                    <span>مدة العد التنازلي</span>
                    <span className="font-mono-nums font-bold text-[#00B050]">
                      {(timing.thinkingDuration ?? 5).toFixed(1)} ث
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={20.0}
                    step={0.5}
                    value={timing.thinkingDuration ?? 5}
                    onChange={(e) =>
                      patchTiming({ thinkingDuration: parseFloat(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-[var(--pmuted)]">لون الرقم / الشريط الأساسي</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={template.timerColor || '#00B050'}
                      onChange={(e) =>
                        patchTemplate({
                          timerColor: e.target.value,
                          timerMatchBackground: false,
                        })
                      }
                      className="w-8 h-7 rounded cursor-pointer border border-[var(--pline)]"
                    />
                    <span className="text-[10px] font-mono-nums text-[var(--pmuted)]">
                      {template.timerColor}
                    </span>
                  </div>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-[var(--pmuted)]">لون خلفية العداد</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={template.timerBgColor || '#F2E3BA'}
                      onChange={(e) =>
                        patchTemplate({
                          timerBgColor: e.target.value,
                          timerMatchBackground: false,
                        })
                      }
                      className="w-8 h-7 rounded cursor-pointer border border-[var(--pline)]"
                    />
                    <span className="text-[10px] font-mono-nums text-[var(--pmuted)]">
                      {template.timerBgColor}
                    </span>
                  </div>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--pline)]">
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-[var(--ptxt)]">
                  <input
                    type="checkbox"
                    checked={template.timerMatchBackground !== false}
                    onChange={(e) => {
                      triggerHaptic('selection');
                      patchTemplate({ timerMatchBackground: e.target.checked });
                    }}
                    className="w-3.5 h-3.5 accent-[#00B050]"
                  />
                  <span>مطابقة خلفية العداد مع بطاقة السؤال تلقائياً</span>
                </label>

                <select
                  value={template.timerUnitSuffix ?? ''}
                  onChange={(e) =>
                    patchTemplate({ timerUnitSuffix: e.target.value as TimerUnitSuffix })
                  }
                  className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                >
                  <option value="">رقم صافي (5)</option>
                  <option value=" ث">مع وحدة عربي (5 ث)</option>
                  <option value="s">مع وحدة إنجليزي (5s)</option>
                </select>
              </div>

              {/* Dedicated Urgent End-of-Time Color Shift & Alert Controls */}
              <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-rose-500/8 border border-rose-500/25">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <div>
                      <div className="text-[11.5px] font-bold text-[var(--ptxt)]">
                        تأثير تغيير اللون عند اقتراب الوقت من الانتهاء
                      </div>
                      <div className="text-[10px] text-[var(--pmuted)]">
                        يبدّل لون العداد ونبضه تلقائياً في الثواني الأخيرة لجذب انتباه المشاهد
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={template.timerUrgentPulse !== false}
                    onChange={(e) => {
                      triggerHaptic('selection');
                      patchTemplate({ timerUrgentPulse: e.target.checked });
                      if (e.target.checked) triggerTimerPreview();
                    }}
                    className="w-4 h-4 accent-rose-500 rounded cursor-pointer shrink-0"
                  />
                </label>

                {template.timerUrgentPulse !== false && (
                  <div className="flex flex-col gap-2.5 pt-2 border-t border-rose-500/20">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10.5px] font-bold text-[var(--ptxt)]">
                        طريقة تغيير اللون
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'instant', label: 'تحوّل فوري', hint: 'لون ثابت + نبض' },
                            { id: 'gradual', label: 'تدرج لوني', hint: 'يتصاعد للنهاية' },
                            { id: 'flash', label: 'وميض تحذيري', hint: 'تناوب لوني سريع' },
                          ] as Array<{ id: TimerUrgentColorMode; label: string; hint: string }>
                        ).map((m) => {
                          const active = (template.timerUrgentColorMode || 'instant') === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                patchTemplate({ timerUrgentColorMode: m.id });
                                triggerTimerPreview();
                              }}
                              className={`flex flex-col items-center justify-center px-1.5 py-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                                active
                                  ? 'bg-rose-500/20 border-rose-500 text-rose-600 dark:text-rose-300'
                                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-rose-400'
                              }`}
                            >
                              <span className="text-[10.5px] font-bold">{m.label}</span>
                              <span className="text-[9px] text-[var(--pmuted)]">{m.hint}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                      <label className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[10.5px] text-[var(--ptxt)]">
                          <span>يبدأ تغيير اللون قبل النهاية بـ</span>
                          <span className="font-mono-nums font-bold text-rose-500">
                            {Math.min(8, Math.max(1, template.timerUrgentThreshold ?? 3))} ث
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={8}
                          step={1}
                          value={Math.min(8, Math.max(1, template.timerUrgentThreshold ?? 3))}
                          onChange={(e) =>
                            patchTemplate({ timerUrgentThreshold: parseInt(e.target.value, 10) })
                          }
                          className="w-full accent-rose-500"
                        />
                      </label>

                      <div className="flex flex-col gap-1">
                        <span className="text-[10.5px] text-[var(--ptxt)]">لون التحذير النهائي</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {['#EF4444', '#F97316', '#EC4899', '#FACC15', '#22D3EE'].map((hex) => {
                            const selected =
                              (template.timerUrgentColor || '#EF4444').toUpperCase() === hex;
                            return (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => {
                                  triggerHaptic('selection');
                                  patchTemplate({ timerUrgentColor: hex });
                                }}
                                title={hex}
                                className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                                  selected
                                    ? 'border-white scale-110 ring-2 ring-rose-500'
                                    : 'border-[var(--pline)] hover:scale-105'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            );
                          })}
                          <input
                            type="color"
                            value={template.timerUrgentColor || '#EF4444'}
                            onChange={(e) => patchTemplate({ timerUrgentColor: e.target.value })}
                            title="لون تحذير مخصص"
                            className="w-7 h-6 rounded cursor-pointer border border-[var(--pline)]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5 pt-1.5 border-t border-rose-500/20">
                      <label className="flex items-center gap-2 cursor-pointer text-[11px] text-[var(--ptxt)]">
                        <input
                          type="checkbox"
                          checked={Boolean(template.timerUrgentRushBanner)}
                          onChange={(e) => {
                            triggerHaptic('selection');
                            patchTemplate({ timerUrgentRushBanner: e.target.checked });
                          }}
                          className="w-3.5 h-3.5 accent-rose-500"
                        />
                        <span>إظهار شارة «الوقت ينفد! 🔥» النابضة في الثواني الأخيرة</span>
                      </label>

                      {template.timerUrgentRushBanner && (
                        <input
                          type="text"
                          value={template.timerUrgentRushText ?? 'الوقت ينفد! 🔥'}
                          onChange={(e) => patchTemplate({ timerUrgentRushText: e.target.value })}
                          placeholder="الوقت ينفد! 🔥"
                          className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
                        />
                      )}

                      <label className="flex items-center gap-2 cursor-pointer text-[11px] text-[var(--ptxt)]">
                        <input
                          type="checkbox"
                          checked={Boolean(template.timerUrgentDoubleBeat)}
                          onChange={(e) => {
                            triggerHaptic('selection');
                            patchTemplate({ timerUrgentDoubleBeat: e.target.checked });
                          }}
                          className="w-3.5 h-3.5 accent-rose-500"
                        />
                        <span>مضاعفة نبضات التكتكة (كل نصف ثانية) في الثواني الأخيرة ⚡</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
