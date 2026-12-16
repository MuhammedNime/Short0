import {
  AmbientSoundConfig,
  AmbientSoundId,
  AudioSettings,
  AudioSlotConfig,
  AudioSlotId,
  BuiltInBgMusicId,
  BuiltInSfxId,
  DEFAULT_AUDIO,
  QuestionSlide,
  QuizProject,
  SlideAudioClip,
  StoryScene,
  TemplateSettings,
  TimingSettings,
  computeProjectTimeline,
  computeStoryTimeline,
  getActiveExportSlides,
  getEndCardDuration,
  getIntroHookDuration,
  getSlidesContentDuration,
  getStoryTotalDuration,
  getTotalDuration,
  getVoiceSpeedRate,
  isNarrativeSlideType,
  resolveSlideEngagementCta,
} from '../types/quiz';
import {
  decodeAiPresenterAudioBuffer,
  getAiPresenterPlaybackWindows,
} from '../canvas/aiPresenterMedia';

/**
 * Computes a clean RMS loudness normalization gain factor for a speech/narration AudioBuffer.
 * Quiet microphone recordings are gently boosted (up to 2.2x) while hot TTS clips are attenuated (down to 0.4x),
 * returning 1.0 on near-silent buffers so background noise isn't amplified.
 */
export function computeVoiceNormalizationGain(
  buffer: Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'getChannelData'>,
  targetRms = 0.14
): number {
  const chCount = Math.max(0, buffer.numberOfChannels | 0);
  const len = Math.max(0, buffer.length | 0);
  if (chCount === 0 || len === 0) return 1;

  // Stride sampling keeps long-form offline prep ultra-fast (<1ms per clip)
  const stride = Math.max(1, Math.floor(len / 8000));
  let sumSq = 0;
  let samples = 0;
  for (let ch = 0; ch < chCount; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < len; i += stride) {
      const v = data[i];
      if (Number.isFinite(v)) {
        sumSq += v * v;
        samples++;
      }
    }
  }
  if (samples === 0) return 1;
  const rms = Math.sqrt(sumSq / samples);
  // Ignore pure silence / digital noise floor below ~-48 dBFS
  if (!Number.isFinite(rms) || rms < 0.004) return 1;
  const safeTarget = Number.isFinite(targetRms) && targetRms > 0.01 ? targetRms : 0.14;
  return Math.max(0.4, Math.min(2.2, safeTarget / rms));
}

export const BUILTIN_SFX_OPTIONS: { id: BuiltInSfxId; label: string }[] = [
  { id: 'none', label: 'بدون صوت' },
  { id: 'softPop', label: 'فقاعة القناة (Pop)' },
  { id: 'whoosh', label: 'سحب هوائي (Whoosh)' },
  { id: 'swooshUp', label: 'تصاعد هوائي سريع (Swoosh Up 💨)' },
  { id: 'click', label: 'نقرة احترافية (Click)' },
  { id: 'typewriter', label: 'نقرة حوار / كتابة (Bubble Pop 💬)' },
  { id: 'cameraShutter', label: 'لقطة كاميرا (Shutter 📸)' },
  { id: 'channelTick', label: 'تكتكة العداد الكلاسيكي (القناة)' },
  { id: 'tick', label: 'تكتكة ساعة خفيفة (Tick)' },
  { id: 'suspenseRiser', label: 'تشويق قبل الجواب (نبض + تصاعد)' },
  { id: 'drumRoll', label: 'قرع طبول تشويقي (Drum Roll 🥁)' },
  { id: 'chime', label: 'رنة تنبيه لطيفة (Chime)' },
  { id: 'bellDing', label: 'جرس ذهبي واضح (Bell Ding 🔔)' },
  { id: 'coinDrop', label: 'رنة نقطة / عملة (Coin 🪙)' },
  { id: 'magicChime', label: 'ومضة توضيح سحرية (Magic Chime ✨)' },
  { id: 'successFanfare', label: 'نغمة الإجابة الصحيحة (Success)' },
  { id: 'victoryChord', label: 'كورد فوز فخم (Victory Chord 🏆)' },
  { id: 'calmPulse', label: 'نبضة موسيقية هادئة' },
  { id: 'impactBoom', label: 'ضربة سينمائية عميقة (Impact Boom 💥)' },
  { id: 'countdownAlarm', label: 'صفارة تحدي سريعة (Challenge Alarm 🚨)' },
  { id: 'mysterySparkle', label: 'وميض غموض وتشويق (Mystery Sparkle ✨)' },
  { id: 'arcadeLevelUp', label: 'انطلاقة ألعاب حماسية (Arcade Level Up 🎮)' },
  { id: 'glitchSnap', label: 'صدمة رقمية سريعة (Glitch Snap ⚡)' },
  { id: 'laserZap', label: 'وميض نيون سريع (Laser Zap ⚡)' },
  { id: 'heartbeat', label: 'نبض قلب متسارع (Heartbeat 💓)' },
  { id: 'wrongBuzzer', label: 'نغمة تنبيه / خطأ لطيف (Soft Buzzer ❌)' },
  { id: 'fanfareBrass', label: 'بوق احتفالي فخم (Brass Fanfare 🎺)' },
  { id: 'clockChime', label: 'دقة ساعة درامية (Clock Chime 🕰️)' },
  { id: 'swipeCard', label: 'سحب بطاقة سريع (Card Swipe 🃏)' },
  { id: 'popDouble', label: 'فقاعة مزدوجة مرحة (Double Pop 🫧)' },
  { id: 'cyberBeep', label: 'نغمة سايبر رقمية (Cyber Beep 🤖)' },
  { id: 'dramaticHit', label: 'ضربة تشويق أوركسترالية (Dramatic Hit 🎬)' },
  { id: 'crowdCheer', label: 'تصفيق وهتاف جمهور (Crowd Cheer 👏)' },
  { id: 'gongStrike', label: 'ضربة جرس تحدي (Gong Strike 🥊)' },
  { id: 'magicWand', label: 'عصا سحرية لامعة (Magic Spark 🪄)' },
  { id: 'woodBlock', label: 'إيقاع خشبي سريع (Wood Block 🪵)' },
  { id: 'glitchDrop', label: 'هبوط رقمي مفاجئ (Glitch Drop 👾)' },
  { id: 'risingTension', label: 'تصاعد توتر مستمر (Rising Tension 📈)' },
];

export const BUILTIN_BG_MUSIC_OPTIONS: { id: BuiltInBgMusicId; label: string }[] = [
  { id: 'none', label: 'بدون موسيقى خلفية' },
  { id: 'bgQuizPulse', label: 'نبض المسابقات الحماسي (Quiz Show Beat 🎯)' },
  { id: 'bgUpbeatArcade', label: 'إيقاع شورتس سريع وطاقة (Upbeat Viral ⚡)' },
  { id: 'bgMysteryTension', label: 'توتر وغموض سينمائي (Mystery Tension 🕵️)' },
  { id: 'bgLoFiChill', label: 'لو-فاي هادئ للقصص والمعلومات (Lo-Fi Chill 🎧)' },
  { id: 'bgCinematicAmbient', label: 'أمبيانت سينمائي ملهم (Cinematic Pad 🎬)' },
  { id: 'bgIslamicCalm', label: 'أجواء هادئة وروحانية (Calm Oriental Pad 🕌)' },
  { id: 'bgEpicTrailer', label: 'موسيقى برومو سينمائي ملحمي (Epic Trailer 🎥)' },
  { id: 'bgSportsStadium', label: 'إيقاع ملاعب ورياضة حماسي (Stadium Energy ⚽)' },
  { id: 'bgDarkDetective', label: 'تحقيق وجريمة غامض (Dark Detective 🔎)' },
  { id: 'bgWarmAcoustic', label: 'أكوستيك دافئ للمعلومات والقصص (Warm Acoustic 🎸)' },
  { id: 'bgCyberSynth', label: 'سينثويف نيون تقني (Cyber Synthwave 🤖)' },
  { id: 'bgQuizGoldShow', label: 'استوديو المليون الكلاسيكي (Gold Show 👑)' },
  { id: 'bgFastTikTok', label: 'إيقاع ترند سريع للشورتس (Viral Fast Beat 🔥)' },
  { id: 'bgDocumentaryKeys', label: 'بيانو وثائقي ملهم (Documentary Piano 🎹)' },
];

export interface RenderedExportAudio {
  buffer: AudioBuffer;
  speechIntervals: Array<{ start: number; end: number }>;
}

interface ScheduledVoiceItem {
  start: number;
  buffer: AudioBuffer;
  volume: number;
  maxEnd: number;
  playbackRate?: number;
}

interface OfflineVoiceItem {
  start: number;
  end: number;
  buffer: AudioBuffer;
  volume: number;
  playbackRate: number;
  rmsGain: number;
}

type OfflineSfxEvent =
  | {
      kind: 'buffer';
      buffer: AudioBuffer;
      volume: number;
      when: number;
      maxEnd: number;
    }
  | {
      kind: 'builtin';
      id: BuiltInSfxId;
      volume: number;
      when: number;
      maxEnd: number;
      urgent: boolean;
      suspenseDurationSec: number;
    };

interface OfflineAiSlice {
  buffer: AudioBuffer;
  volume: number;
  trimStart: number;
  playDur: number;
  timelineStart: number;
}

interface OfflineMixPlan {
  totalDuration: number;
  voices: OfflineVoiceItem[];
  sfxEvents: OfflineSfxEvent[];
  aiSlices: OfflineAiSlice[];
  speechIntervals: Array<{ start: number; end: number }>;
  bgMusic: { buffer: AudioBuffer; volume: number } | null;
  ambient: { buffer: AudioBuffer; volume: number; autoDuck: boolean } | null;
  autoDuckMusic: boolean;
  duckRatio: number;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private ctxCaches = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
  private inFlightDecodes = new WeakMap<
    BaseAudioContext,
    Map<string, Promise<AudioBuffer | null>>
  >();
  private bgNodes = new WeakMap<BaseAudioContext, { gain: GainNode; baseVolume: number }>();
  private ambientNodes = new WeakMap<
    BaseAudioContext,
    { gain: GainNode; baseVolume: number; autoDuck: boolean }
  >();
  private decodedDurations = new Map<string, number>();
  private activeSfxSources = new Set<AudioBufferSourceNode>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceGain: GainNode | null = null;
  private activeAiVoiceSource: AudioBufferSourceNode | null = null;
  private activeAiVoiceGain: GainNode | null = null;
  private activeBgSource: AudioBufferSourceNode | null = null;
  private activeBgGain: GainNode | null = null;
  private activeAmbientSource: AudioBufferSourceNode | null = null;
  private activeAmbientGain: GainNode | null = null;
  private voiceAnalyser: AnalyserNode | null = null;
  private voiceAnalyserBuf: Uint8Array<ArrayBuffer> | null = null;
  private previewPlaybackEpoch = 0;
  private bgMusicSeq = 0;
  private ambientSeq = 0;

  private getCacheForContext(ctx: BaseAudioContext): Map<string, AudioBuffer> {
    let map = this.ctxCaches.get(ctx);
    if (!map) {
      map = new Map<string, AudioBuffer>();
      this.ctxCaches.set(ctx, map);
    }
    return map;
  }

  private getInFlightForContext(
    ctx: BaseAudioContext
  ): Map<string, Promise<AudioBuffer | null>> {
    let map = this.inFlightDecodes.get(ctx);
    if (!map) {
      map = new Map<string, Promise<AudioBuffer | null>>();
      this.inFlightDecodes.set(ctx, map);
    }
    return map;
  }

  private releaseContextResources(ctx: BaseAudioContext): void {
    this.ctxCaches.get(ctx)?.clear();
    this.ctxCaches.delete(ctx);
    this.inFlightDecodes.get(ctx)?.clear();
    this.inFlightDecodes.delete(ctx);
    this.bgNodes.delete(ctx);
    this.ambientNodes.delete(ctx);
  }

  private async runWithConcurrency<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>
  ): Promise<void> {
    if (items.length === 0) return;
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let nextIdx = 0;
    const runners = Array.from({ length: limit }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= items.length) return;
        await worker(items[idx]);
      }
    });
    await Promise.all(runners);
  }

  private trackSourceIfPreview(
    ctx: BaseAudioContext,
    src: AudioBufferSourceNode,
    channel: 'sfx' | 'voice' | 'aiPresenter' = 'sfx',
    gainNode?: GainNode
  ): void {
    if (ctx !== this.ctx) return;

    if (channel === 'aiPresenter') {
      this.stopAiPresenterAudio();
      this.activeAiVoiceSource = src;
      this.activeAiVoiceGain = gainNode ?? null;
      src.onended = () => {
        if (this.activeAiVoiceSource === src) {
          this.activeAiVoiceSource = null;
          this.activeAiVoiceGain = null;
        }
      };
      return;
    }

    if (channel === 'voice') {
      this.stopActiveVoice();
      this.activeVoiceSource = src;
      this.activeVoiceGain = gainNode ?? null;
      src.onended = () => {
        if (this.activeVoiceSource === src) {
          this.activeVoiceSource = null;
          this.activeVoiceGain = null;
        }
      };
      return;
    }

    this.activeSfxSources.add(src);
    src.onended = () => {
      this.activeSfxSources.delete(src);
    };
  }

  public stopAiPresenterAudio(): void {
    if (this.activeAiVoiceSource) {
      try {
        this.activeAiVoiceSource.stop();
        this.activeAiVoiceSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeAiVoiceSource = null;
    }
    if (this.activeAiVoiceGain) {
      try {
        this.activeAiVoiceGain.disconnect();
      } catch {
        // already disconnected
      }
      this.activeAiVoiceGain = null;
    }
  }

  public getLiveVoiceAmplitude(): number {
    if (!this.voiceAnalyser || (!this.activeVoiceSource && !this.activeAiVoiceSource)) {
      return 0;
    }
    if (!this.voiceAnalyserBuf || this.voiceAnalyserBuf.length !== this.voiceAnalyser.frequencyBinCount) {
      this.voiceAnalyserBuf = new Uint8Array(this.voiceAnalyser.frequencyBinCount);
    }
    this.voiceAnalyser.getByteTimeDomainData(this.voiceAnalyserBuf);
    let sumSq = 0;
    const buf = this.voiceAnalyserBuf;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, buf.length));
    return Math.max(0, Math.min(1, rms * 3.4));
  }

  public stopActiveVoice(): void {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeVoiceSource = null;
    }
    if (this.activeVoiceGain) {
      try {
        this.activeVoiceGain.disconnect();
      } catch {
        // already disconnected
      }
      this.activeVoiceGain = null;
    }
  }

  private activeSfxGains = new Set<GainNode>();

  public stopAllSfxAndVoice(): void {
    this.previewPlaybackEpoch += 1;
    this.stopActiveVoice();
    this.stopAiPresenterAudio();
    this.activeSfxSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    });
    this.activeSfxSources.clear();
    this.activeSfxGains.forEach((g) => {
      try {
        g.gain.cancelScheduledValues(0);
        g.gain.setValueAtTime(0.0001, this.ctx?.currentTime ?? 0);
        g.disconnect();
      } catch {
        // already disconnected
      }
    });
    this.activeSfxGains.clear();
  }

  private mergeDuckIntervals(
    intervals: Array<{ start: number; end: number }>
  ): Array<{ start: number; end: number }> {
    const sorted = [...intervals]
      .filter((iv) => Number.isFinite(iv.start) && Number.isFinite(iv.end) && iv.end > iv.start + 0.05)
      .sort((a, b) => a.start - b.start);
    if (sorted.length === 0) return [];

    const merged: Array<{ start: number; end: number }> = [{ ...sorted[0] }];
    for (let i = 1; i < sorted.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = sorted[i];
      if (curr.start <= prev.end + 0.18) {
        prev.end = Math.max(prev.end, curr.end);
      } else {
        merged.push({ ...curr });
      }
    }
    return merged;
  }

  public scheduleBgDuckIntervals(
    ctx: BaseAudioContext,
    intervals: Array<{ start: number; end: number }>,
    audioStartTime: number,
    duckRatio = 0.22,
    maxAbsoluteEnd?: number,
    minScheduleTime?: number
  ): void {
    const bgEntry = this.bgNodes.get(ctx);
    const ambEntry = this.ambientNodes.get(ctx);
    const hasBg = Boolean(bgEntry && bgEntry.baseVolume > 0.001);
    const hasAmb = Boolean(ambEntry && ambEntry.autoDuck && ambEntry.baseVolume > 0.001);
    if ((!hasBg && !hasAmb) || intervals.length === 0) return;

    const merged = this.mergeDuckIntervals(intervals);
    if (merged.length === 0) return;

    const hardLimit = maxAbsoluteEnd ?? Infinity;
    const anchorFloor = Math.max(audioStartTime, minScheduleTime ?? audioStartTime);

    const scheduleCurve = (gainParam: AudioParam, base: number, target: number) => {
      try {
        gainParam.cancelScheduledValues(anchorFloor);
        gainParam.setValueAtTime(base, anchorFloor);
        let lastScheduledTime = anchorFloor;
        for (const iv of merged) {
          const rawStart = audioStartTime + iv.start;
          const rawEnd = audioStartTime + iv.end;
          if (rawEnd <= anchorFloor + 0.05) continue;
          const tStart = Math.max(lastScheduledTime + 0.02, ctx.currentTime, rawStart);
          if (tStart >= hardLimit - 0.14) break;
          const fadeDownStart = Math.max(lastScheduledTime + 0.005, tStart - 0.04);
          const rampDownAt = Math.max(fadeDownStart + 0.02, tStart + 0.04);
          const clampedRawEnd = Math.max(rampDownAt + 0.04, rawEnd);
          const tEnd = Math.min(hardLimit - 0.05, clampedRawEnd);
          const holdUntil = Math.max(rampDownAt + 0.01, tEnd - 0.03);
          const recoverAt = Math.min(hardLimit, holdUntil + 0.18);
          if (recoverAt <= fadeDownStart + 0.04) break;

          gainParam.setValueAtTime(base, fadeDownStart);
          gainParam.linearRampToValueAtTime(target, rampDownAt);
          gainParam.setValueAtTime(target, holdUntil);
          gainParam.linearRampToValueAtTime(base, recoverAt);
          lastScheduledTime = recoverAt;
        }
      } catch {
        // ignore scheduling errors
      }
    };

    if (bgEntry && hasBg) {
      const base = bgEntry.baseVolume;
      const target = Math.max(0.01, base * Math.max(0.05, Math.min(0.8, duckRatio)));
      scheduleCurve(bgEntry.gain.gain, base, target);
    }

    if (ambEntry && hasAmb) {
      const base = ambEntry.baseVolume;
      const ambDuckRatio = Math.max(0.32, Math.min(0.85, duckRatio + 0.15));
      const target = Math.max(0.01, base * ambDuckRatio);
      scheduleCurve(ambEntry.gain.gain, base, target);
    }
  }

  public duckBgMusic(
    ctxOverride: BaseAudioContext | undefined,
    speechDurationSec: number,
    duckRatio = 0.22
  ): void {
    const ctx = ctxOverride ?? this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = Math.max(0.35, speechDurationSec);

    const bgEntry = this.bgNodes.get(ctx);
    if (bgEntry && bgEntry.baseVolume > 0.001) {
      const targetGain = Math.max(0.01, bgEntry.baseVolume * Math.max(0.05, Math.min(0.8, duckRatio)));
      const gainParam = bgEntry.gain.gain;
      try {
        gainParam.cancelScheduledValues(now);
        gainParam.setValueAtTime(gainParam.value, now);
        gainParam.linearRampToValueAtTime(targetGain, now + 0.08);
        gainParam.setValueAtTime(targetGain, now + Math.max(0.1, dur - 0.05));
        gainParam.linearRampToValueAtTime(bgEntry.baseVolume, now + dur + 0.22);
      } catch {
        // ignore scheduling errors
      }
    }

    const ambEntry = this.ambientNodes.get(ctx);
    if (ambEntry && ambEntry.autoDuck && ambEntry.baseVolume > 0.001) {
      const ambRatio = Math.max(0.32, Math.min(0.85, duckRatio + 0.15));
      const targetGain = Math.max(0.01, ambEntry.baseVolume * ambRatio);
      const gainParam = ambEntry.gain.gain;
      try {
        gainParam.cancelScheduledValues(now);
        gainParam.setValueAtTime(gainParam.value, now);
        gainParam.linearRampToValueAtTime(targetGain, now + 0.1);
        gainParam.setValueAtTime(targetGain, now + Math.max(0.1, dur - 0.05));
        gainParam.linearRampToValueAtTime(ambEntry.baseVolume, now + dur + 0.24);
      } catch {
        // ignore scheduling errors
      }
    }
  }

  public getDataUrlKey(dataUrl: string): string {
    const len = dataUrl.length;
    let hash = 0x811c9dc5;
    const step = len <= 2048 ? 1 : Math.max(1, Math.floor(len / 512));
    for (let i = 0; i < len; i += step) {
      hash ^= dataUrl.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    const mid = Math.floor(len / 2);
    return `${len}:${(hash >>> 0).toString(36)}:${dataUrl.slice(0, 48)}:${dataUrl.slice(mid, mid + 24)}:${dataUrl.slice(-24)}`;
  }

  private async dataUrlToArrayBuffer(dataUrl: string): Promise<ArrayBuffer> {
    if (dataUrl.startsWith('idb-asset://')) {
      const { resolveIdbAssetArrayBuffer } = await import('../storage/projectStore');
      const ab = await resolveIdbAssetArrayBuffer(dataUrl);
      if (ab) {
        return ab;
      }
      throw new Error(`Missing indexeddb audio asset: ${dataUrl}`);
    }
    if (dataUrl.startsWith('data:')) {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) {
        const meta = dataUrl.slice(5, commaIdx).toLowerCase();
        const body = dataUrl.slice(commaIdx + 1);
        if (meta.includes(';base64') && typeof atob === 'function') {
          const bin = atob(body.replace(/\s+/g, ''));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          return bytes.buffer;
        }
      }
    }
    const response = await fetch(dataUrl);
    const ab = await response.arrayBuffer();
    return ab.slice(0);
  }

  public getContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async unlock(): Promise<AudioContext> {
    const ctx = this.getContext();
    if (ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 250);
        }),
      ]);
    }
    return ctx;
  }

  public async getAudioDuration(dataUrl: string): Promise<number> {
    try {
      const buf = await this.decodeDataUrl(dataUrl);
      if (buf && Number.isFinite(buf.duration) && buf.duration > 0) {
        return buf.duration;
      }
    } catch {
      // fall through to metadata/header fallback
    }

    const metaDuration = await new Promise<number>((resolve) => {
      let settled = false;
      const done = (val: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => done(0), 2500);
      const el = document.createElement('audio');
      el.preload = 'metadata';
      el.onloadedmetadata = () => {
        const dur = Number.isFinite(el.duration) ? el.duration : 0;
        done(dur);
      };
      el.onerror = () => done(0);
      el.src = dataUrl;
    });

    if (metaDuration > 0) return metaDuration;

    if (dataUrl.startsWith('data:audio/wav;base64,')) {
      const base64Len = dataUrl.length - 'data:audio/wav;base64,'.length;
      const byteLen = Math.max(0, Math.floor((base64Len * 3) / 4) - 44);
      if (byteLen > 0) {
        return Math.max(0.5, byteLen / 48000);
      }
    }
    return 0;
  }

  public async decodeDataUrl(
    dataUrl: string,
    targetCtx?: BaseAudioContext
  ): Promise<AudioBuffer | null> {
    const ctx = targetCtx ?? this.getContext();
    const cache = this.getCacheForContext(ctx);
    const cacheKey = this.getDataUrlKey(dataUrl);
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey) ?? null;
    }

    const inFlight = this.getInFlightForContext(ctx);
    const existing = inFlight.get(cacheKey);
    if (existing) {
      return existing;
    }

    const task = (async (): Promise<AudioBuffer | null> => {
      try {
        const arrayBuffer = await this.dataUrlToArrayBuffer(dataUrl);
        const decoded = await ctx.decodeAudioData(arrayBuffer);
        cache.set(cacheKey, decoded);
        if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
          this.decodedDurations.set(cacheKey, decoded.duration);
        }
        return decoded;
      } catch {
        return null;
      } finally {
        inFlight.delete(cacheKey);
      }
    })();

    inFlight.set(cacheKey, task);
    return task;
  }

  public getExactDuration(dataUrl: string | undefined, fallback: number): number {
    if (!dataUrl) return fallback;
    const d = this.decodedDurations.get(this.getDataUrlKey(dataUrl));
    return d && Number.isFinite(d) && d > 0 ? d : fallback;
  }

  public async preloadAllAudio(
    audio: AudioSettings,
    slides: QuestionSlide[] = [],
    targetCtx?: BaseAudioContext,
    template?: TemplateSettings
  ): Promise<void> {
    const uniqueUrls = new Map<string, string>();
    const enqueueUrl = (url?: string) => {
      if (!url) return;
      const key = this.getDataUrlKey(url);
      if (!uniqueUrls.has(key)) {
        uniqueUrls.set(key, url);
      }
    };

    const slots: AudioSlotId[] = [
      'questionEnter',
      'optionEnter',
      'countdownTick',
      'suspense',
      'correctReveal',
      'slideTransition',
      'narrativeBeat',
      'explanationReveal',
      'endCardEnter',
      'bgMusic',
    ];
    for (const slot of slots) {
      const cfg = audio[slot];
      if (cfg && cfg.sourceType === 'custom' && cfg.customDataUrl) {
        enqueueUrl(cfg.customDataUrl);
      }
    }

    if (audio.ambient?.sourceType === 'custom' && audio.ambient.customDataUrl) {
      enqueueUrl(audio.ambient.customDataUrl);
    }

    enqueueUrl(template?.introHookAudio?.dataUrl);
    enqueueUrl(template?.endCardAudio?.dataUrl);
    enqueueUrl(template?.midEngagementAudio?.dataUrl);

    for (const slide of slides) {
      enqueueUrl(slide.voiceover?.question?.dataUrl);
      enqueueUrl(slide.voiceover?.answer?.dataUrl);
      enqueueUrl(slide.voiceover?.explanation?.dataUrl);
      enqueueUrl(slide.voiceover?.engagement?.dataUrl);
      slide.voiceover?.options?.forEach((clip) => {
        enqueueUrl(clip?.dataUrl);
      });
    }

    await this.runWithConcurrency(Array.from(uniqueUrls.values()), 6, async (url) => {
      await this.decodeDataUrl(url, targetCtx);
    });
  }

  public async syncProjectAudioDurations(
    slides: QuestionSlide[],
    audio: AudioSettings,
    template: TemplateSettings,
    targetCtx?: BaseAudioContext
  ): Promise<{ slides: QuestionSlide[]; audio: AudioSettings; template: TemplateSettings }> {
    await this.preloadAllAudio(audio, slides, targetCtx, template);

    const syncClip = (clip?: SlideAudioClip): SlideAudioClip | undefined => {
      if (!clip?.dataUrl) return clip;
      const exact = this.getExactDuration(clip.dataUrl, clip.duration);
      return Math.abs(exact - clip.duration) > 0.01 ? { ...clip, duration: exact } : clip;
    };

    const syncedSlides: QuestionSlide[] = slides.map((s) => {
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
            SlideAudioClip | undefined,
            SlideAudioClip | undefined,
            SlideAudioClip | undefined,
            SlideAudioClip | undefined
          ])
        : undefined;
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
    });

    const syncSlot = (cfg: AudioSlotConfig): AudioSlotConfig => {
      if (cfg.sourceType !== 'custom' || !cfg.customDataUrl) return cfg;
      const exact = this.getExactDuration(cfg.customDataUrl, cfg.duration ?? 0);
      return exact > 0 ? { ...cfg, duration: exact } : cfg;
    };

    const syncedAudio: AudioSettings = {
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
      ambient:
        audio.ambient?.sourceType === 'custom' && audio.ambient.customDataUrl
          ? {
              ...audio.ambient,
              duration:
                this.getExactDuration(audio.ambient.customDataUrl, audio.ambient.duration ?? 0) ||
                audio.ambient.duration,
            }
          : audio.ambient,
    };

    const syncedTemplate: TemplateSettings =
      template.introHookAudio?.dataUrl ||
      template.endCardAudio?.dataUrl ||
      template.midEngagementAudio?.dataUrl
        ? {
            ...template,
            ...(template.introHookAudio?.dataUrl
              ? { introHookAudio: syncClip(template.introHookAudio) }
              : {}),
            ...(template.endCardAudio?.dataUrl
              ? { endCardAudio: syncClip(template.endCardAudio) }
              : {}),
            ...(template.midEngagementAudio?.dataUrl
              ? { midEngagementAudio: syncClip(template.midEngagementAudio) }
              : {}),
          }
        : template;

    return {
      slides: syncedSlides,
      audio: syncedAudio,
      template: syncedTemplate,
    };
  }

  private scheduleBufferWithEnvelope(
    ctx: BaseAudioContext,
    buffer: AudioBuffer,
    volume: number,
    destination: AudioNode,
    startTime: number,
    maxEndTime?: number,
    trackChannel?: 'sfx' | 'voice' | 'aiPresenter',
    playbackRate = 1
  ): void {
    const start = Math.max(ctx.currentTime, startTime);
    const safeRate = Math.max(
      0.5,
      Math.min(2.0, Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1)
    );
    const naturalEnd = start + buffer.duration / safeRate;
    const clampedEnd =
      maxEndTime !== undefined ? Math.min(naturalEnd, Math.max(start + 0.03, maxEndTime)) : naturalEnd;
    if (clampedEnd <= start + 0.015) return;

    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (Math.abs(safeRate - 1) > 0.005) {
        src.playbackRate.setValueAtTime(safeRate, start);
      }
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, start);

      // Smooth micro fade-out when truncated before buffer's natural end so clicks/bleed never occur
      if (maxEndTime !== undefined && clampedEnd < naturalEnd - 0.01) {
        const fadeDur = Math.min(0.035, (clampedEnd - start) * 0.4);
        const fadeStart = Math.max(start, clampedEnd - fadeDur);
        gain.gain.setValueAtTime(volume, fadeStart);
        gain.gain.linearRampToValueAtTime(0.0001, clampedEnd);
      }

      src.connect(gain);
      if (ctx === this.ctx && (trackChannel === 'voice' || trackChannel === 'aiPresenter') && destination === ctx.destination) {
        if (!this.voiceAnalyser) {
          this.voiceAnalyser = ctx.createAnalyser();
          this.voiceAnalyser.fftSize = 128;
          this.voiceAnalyser.smoothingTimeConstant = 0.6;
          this.voiceAnalyser.connect(ctx.destination);
        }
        gain.connect(this.voiceAnalyser);
      } else {
        gain.connect(destination);
      }
      if (trackChannel) {
        this.trackSourceIfPreview(ctx, src, trackChannel, gain);
      }
      src.start(start);
      if (clampedEnd < naturalEnd + 0.02) {
        src.stop(clampedEnd + 0.005);
      }
    } catch {
      // ignore invalid scheduling window
    }
  }

  public async playClip(
    clip: SlideAudioClip,
    volume = 1,
    destination?: AudioNode,
    ctxOverride?: BaseAudioContext,
    when?: number,
    channel: 'voice' | 'sfx' | 'aiPresenter' = 'voice',
    maxDurationSec?: number,
    playbackRate = 1
  ): Promise<void> {
    if (volume <= 0.001 || !clip.dataUrl) return;
    const ctx = ctxOverride ?? this.getContext();
    const isPreview = !ctxOverride || ctx === this.ctx;
    const epoch = this.previewPlaybackEpoch;
    const dest = destination ?? ctx.destination;
    const cache = this.getCacheForContext(ctx);
    const cached = cache.get(this.getDataUrlKey(clip.dataUrl));
    const buffer = cached ?? (await this.decodeDataUrl(clip.dataUrl, ctx));
    if (!buffer) return;
    if (isPreview && epoch !== this.previewPlaybackEpoch) return;

    const now = ctx.currentTime;
    if (when !== undefined) {
      const lateness = now - when;
      if (lateness > 0.35) return;
      if (maxDurationSec !== undefined && lateness >= maxDurationSec - 0.06) return;
    }
    const startTime = Math.max(now, when ?? now);
    const anchor = when ?? startTime;
    const maxEnd = maxDurationSec !== undefined ? anchor + maxDurationSec : undefined;
    this.scheduleBufferWithEnvelope(ctx, buffer, volume, dest, startTime, maxEnd, channel, playbackRate);
  }

  public playBufferSlice(
    buffer: AudioBuffer,
    volume: number,
    offsetSec: number,
    durationSec: number,
    destination?: AudioNode,
    ctxOverride?: BaseAudioContext,
    when?: number,
    channel: 'voice' | 'sfx' | 'aiPresenter' = 'voice'
  ): AudioBufferSourceNode | null {
    if (volume <= 0.001 || durationSec <= 0.03) return null;
    const ctx = ctxOverride ?? this.getContext();
    const dest = destination ?? ctx.destination;
    const start = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const safeOffset = Math.max(0, Math.min(Math.max(0, buffer.duration - 0.04), offsetSec));
    const safeDur = Math.max(0.03, Math.min(durationSec, buffer.duration - safeOffset));
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, start);
      const fadeDur = Math.min(0.035, safeDur * 0.25);
      gain.gain.setValueAtTime(volume, Math.max(start, start + safeDur - fadeDur));
      gain.gain.linearRampToValueAtTime(0.0001, start + safeDur);
      src.connect(gain);
      if (ctx === this.ctx && (channel === 'voice' || channel === 'aiPresenter') && dest === ctx.destination) {
        if (!this.voiceAnalyser) {
          this.voiceAnalyser = ctx.createAnalyser();
          this.voiceAnalyser.fftSize = 128;
          this.voiceAnalyser.smoothingTimeConstant = 0.6;
          this.voiceAnalyser.connect(ctx.destination);
        }
        gain.connect(this.voiceAnalyser);
      } else {
        gain.connect(dest);
      }
      if (channel) {
        this.trackSourceIfPreview(ctx, src, channel, gain);
      }
      src.start(start, safeOffset, safeDur);
      src.stop(start + safeDur + 0.01);
      return src;
    } catch {
      return null;
    }
  }

  public isBgMusicPlaying(): boolean {
    return Boolean(this.activeBgSource);
  }

  private async getOrBuildBuiltInBgBuffer(
    presetId: BuiltInBgMusicId,
    targetCtx: BaseAudioContext
  ): Promise<AudioBuffer | null> {
    if (!presetId || presetId === 'none' || typeof OfflineAudioContext === 'undefined') {
      return null;
    }
    const cache = this.getCacheForContext(targetCtx);
    const cacheKey = `builtin-bg:${presetId}:${targetCtx.sampleRate}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey) ?? null;
    }

    const sr = Math.max(22050, Math.min(48000, targetCtx.sampleRate || 48000));
    const loopSec =
      presetId === 'bgUpbeatArcade' || presetId === 'bgFastTikTok'
        ? 7.5
        : presetId === 'bgMysteryTension' || presetId === 'bgDarkDetective'
          ? 9.6
          : presetId === 'bgLoFiChill' || presetId === 'bgWarmAcoustic'
            ? 10.0
            : presetId === 'bgCinematicAmbient' ||
                presetId === 'bgIslamicCalm' ||
                presetId === 'bgDocumentaryKeys'
              ? 12.0
              : 8.0;

    try {
      const off = new OfflineAudioContext(2, Math.round(loopSec * sr), sr);
      const master = off.createGain();
      master.gain.setValueAtTime(0.85, 0);
      master.connect(off.destination);

      const playTone = (
        freq: number,
        start: number,
        dur: number,
        vol: number,
        type: OscillatorType = 'sine',
        cutoff = 2400
      ) => {
        if (start >= loopSec - 0.02) return;
        const end = Math.min(loopSec, start + dur);
        const osc = off.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        const lpf = off.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(cutoff, start);
        const g = off.createGain();
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(vol, Math.min(end, start + Math.min(0.06, dur * 0.25)));
        g.gain.setValueAtTime(vol * 0.85, Math.max(start + 0.02, end - Math.min(0.14, dur * 0.35)));
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(end + 0.01);
      };

      const playSoftKick = (start: number, vol = 0.24) => {
        if (start >= loopSec - 0.05) return;
        const osc = off.createOscillator();
        const g = off.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, start);
        osc.frequency.exponentialRampToValueAtTime(42, start + 0.12);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(vol, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
        osc.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(start + 0.18);
      };

      const playSoftHat = (start: number, vol = 0.06) => {
        if (start >= loopSec - 0.04) return;
        const len = Math.floor(sr * 0.04);
        const nBuf = off.createBuffer(1, len, sr);
        const ch = nBuf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
        const src = off.createBufferSource();
        src.buffer = nBuf;
        const hpf = off.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.setValueAtTime(6500, start);
        const g = off.createGain();
        g.gain.setValueAtTime(vol, start);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.038);
        src.connect(hpf);
        hpf.connect(g);
        g.connect(master);
        src.start(start);
        src.stop(start + 0.045);
      };

      if (presetId === 'bgQuizPulse') {
        // 120 BPM, 8.0s (4 bars of 2.0s): Am - F - C - G
        const chords = [
          { bass: 110.0, notes: [220.0, 261.63, 329.63] },
          { bass: 87.31, notes: [174.61, 220.0, 261.63] },
          { bass: 130.81, notes: [196.0, 261.63, 329.63] },
          { bass: 98.0, notes: [196.0, 246.94, 293.66] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.0;
          ch.notes.forEach((f) => playTone(f, barStart, 1.92, 0.075, 'triangle', 1200));
          for (let b = 0; b < 4; b++) {
            const bt = barStart + b * 0.5;
            playTone(ch.bass, bt, 0.36, 0.18, 'triangle', 480);
            if (b % 2 === 0) playSoftKick(bt, 0.22);
            playSoftHat(bt + 0.25, 0.055);
          }
        });
      } else if (presetId === 'bgUpbeatArcade') {
        // 128 BPM, 7.5s (4 bars of 1.875s, beat=0.46875s): Em - C - G - D
        const beat = 0.46875;
        const bars = [
          { bass: 82.41, arp: [329.63, 392.0, 493.88, 659.25] },
          { bass: 130.81, arp: [261.63, 329.63, 392.0, 523.25] },
          { bass: 98.0, arp: [293.66, 392.0, 493.88, 587.33] },
          { bass: 146.83, arp: [293.66, 369.99, 440.0, 587.33] },
        ];
        bars.forEach((barData, bar) => {
          const barStart = bar * (beat * 4);
          for (let step = 0; step < 8; step++) {
            const t = barStart + step * (beat / 2);
            const f = barData.arp[step % barData.arp.length];
            playTone(f, t, beat * 0.42, 0.095, 'triangle', 2200);
            if (step % 2 === 0) {
              playSoftKick(t, 0.23);
              playTone(barData.bass, t, beat * 0.7, 0.17, 'sawtooth', 420);
            } else {
              playSoftHat(t, 0.065);
            }
          }
        });
      } else if (presetId === 'bgMysteryTension') {
        // 100 BPM, 9.6s (4 bars of 2.4s): Dm - Gm - Bb - A
        const chords = [
          { bass: 73.42, notes: [146.83, 174.61, 220.0], ping: 587.33 },
          { bass: 98.0, notes: [196.0, 233.08, 293.66], ping: 698.46 },
          { bass: 116.54, notes: [174.61, 233.08, 293.66], ping: 587.33 },
          { bass: 110.0, notes: [164.81, 220.0, 277.18], ping: 554.37 },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.4;
          ch.notes.forEach((f) => playTone(f, barStart, 2.34, 0.075, 'sawtooth', 620));
          playTone(ch.ping, barStart + 1.2, 0.85, 0.08, 'sine', 1800);
          for (let b = 0; b < 4; b++) {
            const t = barStart + b * 0.6;
            playTone(ch.bass, t, 0.45, 0.19, 'sine', 340);
            if (b === 0 || b === 2) playSoftKick(t, 0.19);
          }
        });
      } else if (presetId === 'bgLoFiChill') {
        // 96 BPM, 10.0s (4 bars of 2.5s, beat=0.625s): Cmaj7 - Am7 - Fmaj7 - G6
        const chords = [
          { bass: 130.81, notes: [261.63, 329.63, 392.0, 493.88] },
          { bass: 110.0, notes: [220.0, 261.63, 329.63, 392.0] },
          { bass: 87.31, notes: [174.61, 220.0, 261.63, 329.63] },
          { bass: 98.0, notes: [196.0, 246.94, 293.66, 329.63] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.5;
          ch.notes.forEach((f, ni) =>
            playTone(f, barStart + ni * 0.035, 2.35, 0.068, 'sine', 1100)
          );
          playTone(ch.bass, barStart, 1.15, 0.16, 'sine', 360);
          playTone(ch.bass, barStart + 1.25, 1.1, 0.14, 'sine', 360);
          for (let b = 0; b < 4; b++) {
            const t = barStart + b * 0.625;
            if (b === 0 || b === 2) playSoftKick(t, 0.16);
            playSoftHat(t + 0.3125, 0.035);
          }
        });
      } else if (presetId === 'bgCinematicAmbient') {
        // 12.0s (4 bars of 3.0s): Cm - Ab - Eb - Bb lush pad + deep pulse
        const chords = [
          { bass: 65.41, notes: [196.0, 261.63, 311.13, 392.0] },
          { bass: 103.83, notes: [207.65, 261.63, 311.13, 415.3] },
          { bass: 77.78, notes: [196.0, 233.08, 311.13, 392.0] },
          { bass: 116.54, notes: [174.61, 233.08, 293.66, 349.23] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 3.0;
          ch.notes.forEach((f) => playTone(f, barStart, 2.95, 0.065, 'triangle', 950));
          playTone(ch.bass, barStart, 2.9, 0.18, 'sine', 280);
          playSoftKick(barStart, 0.2);
          playSoftKick(barStart + 1.5, 0.13);
        });
      } else if (presetId === 'bgIslamicCalm') {
        // 12.0s (4 bars of 3.0s): Hijaz-inspired serene harp pluck + warm drone pad (D - Eb - F# - G - A)
        const drone = [146.83, 220.0, 293.66];
        drone.forEach((f) => playTone(f, 0, 11.9, 0.06, 'sine', 780));
        const motifs = [
          [293.66, 311.13, 369.99, 392.0],
          [440.0, 392.0, 369.99, 311.13],
          [293.66, 369.99, 440.0, 587.33],
          [440.0, 392.0, 369.99, 293.66],
        ];
        motifs.forEach((barNotes, bar) => {
          const barStart = bar * 3.0;
          barNotes.forEach((f, idx) => {
            playTone(f, barStart + idx * 0.72, 1.35, 0.095, 'triangle', 1500);
          });
        });
      } else if (presetId === 'bgEpicTrailer') {
        // 8.0s epic minor progression: Dm - Bb - F - C with deep brass & taiko pulses
        const chords = [
          { bass: 73.42, notes: [146.83, 220.0, 293.66, 349.23] },
          { bass: 58.27, notes: [116.54, 174.61, 233.08, 293.66] },
          { bass: 87.31, notes: [174.61, 220.0, 261.63, 349.23] },
          { bass: 65.41, notes: [130.81, 196.0, 261.63, 329.63] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.0;
          ch.notes.forEach((f) => playTone(f, barStart, 1.94, 0.068, 'sawtooth', 880));
          playTone(ch.bass, barStart, 1.9, 0.22, 'sawtooth', 320);
          for (let b = 0; b < 4; b++) {
            playSoftKick(barStart + b * 0.5, b === 0 ? 0.28 : 0.2);
            if (b % 2 === 1) playSoftHat(barStart + b * 0.5 + 0.25, 0.07);
          }
        });
      } else if (presetId === 'bgSportsStadium') {
        // 8.0s upbeat 120 BPM driving sports chant groove: Em - G - D - A
        const chords = [
          { bass: 82.41, lead: [329.63, 392.0, 493.88, 392.0] },
          { bass: 98.0, lead: [392.0, 493.88, 587.33, 493.88] },
          { bass: 73.42, lead: [293.66, 369.99, 440.0, 369.99] },
          { bass: 110.0, lead: [329.63, 440.0, 554.37, 440.0] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.0;
          for (let s = 0; s < 4; s++) {
            const t = barStart + s * 0.5;
            playSoftKick(t, 0.25);
            playSoftHat(t + 0.25, 0.07);
            playTone(ch.bass, t, 0.35, 0.2, 'sawtooth', 460);
            playTone(ch.lead[s], t, 0.4, 0.09, 'triangle', 2000);
          }
        });
      } else if (presetId === 'bgDarkDetective') {
        // 9.6s moody noir detective bass + marimba pluck
        const bars = [
          { bass: 69.3, notes: [277.18, 329.63, 415.3, 329.63] },
          { bass: 61.74, notes: [246.94, 293.66, 369.99, 293.66] },
          { bass: 73.42, notes: [293.66, 349.23, 440.0, 349.23] },
          { bass: 65.41, notes: [261.63, 311.13, 392.0, 311.13] },
        ];
        bars.forEach((bData, bar) => {
          const barStart = bar * 2.4;
          playTone(bData.bass, barStart, 2.3, 0.2, 'triangle', 320);
          bData.notes.forEach((f, idx) => {
            playTone(f, barStart + idx * 0.6, 0.42, 0.09, 'sine', 1600);
            if (idx % 2 === 0) playSoftHat(barStart + idx * 0.6 + 0.3, 0.045);
          });
        });
      } else if (presetId === 'bgWarmAcoustic') {
        // 10.0s bright warm acoustic arpeggio: G - D - Em - C
        const bars = [
          [196.0, 246.94, 293.66, 392.0, 293.66],
          [146.83, 220.0, 293.66, 369.99, 293.66],
          [164.81, 246.94, 329.63, 392.0, 329.63],
          [130.81, 196.0, 261.63, 329.63, 261.63],
        ];
        bars.forEach((notes, bar) => {
          const barStart = bar * 2.5;
          notes.forEach((f, idx) => {
            playTone(f, barStart + idx * 0.5, 0.72, 0.095, 'triangle', 1750);
          });
          playSoftKick(barStart, 0.14);
        });
      } else if (presetId === 'bgCyberSynth') {
        // 8.0s neon synthwave bass + arpeggio: F#m - D - A - E
        const bars = [
          { bass: 92.5, arp: [369.99, 440.0, 554.37, 739.99] },
          { bass: 73.42, arp: [293.66, 369.99, 440.0, 587.33] },
          { bass: 110.0, arp: [329.63, 440.0, 554.37, 659.25] },
          { bass: 82.41, arp: [329.63, 415.3, 493.88, 659.25] },
        ];
        bars.forEach((bData, bar) => {
          const barStart = bar * 2.0;
          for (let step = 0; step < 8; step++) {
            const t = barStart + step * 0.25;
            playTone(bData.bass, t, 0.22, 0.17, 'sawtooth', 520);
            playTone(bData.arp[step % 4], t, 0.2, 0.085, 'sawtooth', 2100);
            if (step % 2 === 0) playSoftKick(t, 0.21);
            if (step % 2 === 1) playSoftHat(t, 0.055);
          }
        });
      } else if (presetId === 'bgQuizGoldShow') {
        // 8.0s classic millionaire-style suspenseful studio bed
        const chords = [
          { bass: 65.41, notes: [196.0, 261.63, 311.13] },
          { bass: 61.74, notes: [196.0, 246.94, 293.66] },
          { bass: 58.27, notes: [174.61, 233.08, 293.66] },
          { bass: 55.0, notes: [164.81, 220.0, 277.18] },
        ];
        chords.forEach((ch, bar) => {
          const barStart = bar * 2.0;
          ch.notes.forEach((f) => playTone(f, barStart, 1.96, 0.072, 'sine', 950));
          for (let b = 0; b < 4; b++) {
            const t = barStart + b * 0.5;
            playTone(ch.bass, t, 0.42, 0.2, 'triangle', 320);
            playTone(784 + b * 60, t, 0.08, 0.04, 'sine', 2400);
          }
        });
      } else if (presetId === 'bgFastTikTok') {
        // 7.5s snappy 128 BPM viral bassline + plucks
        const beat = 0.46875;
        const roots = [110.0, 130.81, 146.83, 123.47];
        roots.forEach((root, bar) => {
          const barStart = bar * (beat * 4);
          for (let s = 0; s < 8; s++) {
            const t = barStart + s * (beat / 2);
            if (s % 2 === 0) playSoftKick(t, 0.25);
            if (s === 2 || s === 6) playSoftHat(t, 0.075);
            playTone(root * (s % 4 === 2 ? 1.5 : 1), t, beat * 0.38, 0.16, 'triangle', 700);
            playTone(root * 4, t, beat * 0.22, 0.075, 'sine', 2600);
          }
        });
      } else if (presetId === 'bgDocumentaryKeys') {
        // 12.0s emotional minimalist documentary piano motif: Am - Em - F - C
        const bars = [
          [220.0, 261.63, 329.63, 440.0, 329.63, 261.63],
          [164.81, 246.94, 329.63, 392.0, 329.63, 246.94],
          [174.61, 220.0, 261.63, 349.23, 261.63, 220.0],
          [130.81, 196.0, 261.63, 329.63, 261.63, 196.0],
        ];
        bars.forEach((notes, bar) => {
          const barStart = bar * 3.0;
          notes.forEach((f, idx) => {
            playTone(f, barStart + idx * 0.5, 0.9, 0.095, 'sine', 1650);
          });
          playTone(notes[0] / 2, barStart, 2.8, 0.14, 'sine', 340);
        });
      }

      const rendered = await off.startRendering();
      cache.set(cacheKey, rendered);
      return rendered;
    } catch {
      return null;
    }
  }

  public async playSlot(
    config: AudioSlotConfig,
    destination?: AudioNode,
    ctxOverride?: BaseAudioContext,
    when?: number,
    urgent = false,
    maxDurationSec?: number,
    suspenseDurationSec?: number
  ): Promise<void> {
    if (!config || config.volume <= 0.001) return;
    const ctx = ctxOverride ?? this.getContext();
    const isPreview = !ctxOverride || ctx === this.ctx;
    const epoch = this.previewPlaybackEpoch;
    const dest = destination ?? ctx.destination;

    const resolveScheduleBounds = () => {
      const now = ctx.currentTime;
      if (when !== undefined) {
        const lateness = now - when;
        if (lateness > 0.35) return null;
        if (maxDurationSec !== undefined && lateness >= maxDurationSec - 0.05) return null;
      }
      const startTime = Math.max(now, when ?? now);
      const anchor = when ?? startTime;
      const maxEnd = maxDurationSec !== undefined ? anchor + maxDurationSec : undefined;
      const remainingMaxDur =
        maxEnd !== undefined ? Math.max(0.05, maxEnd - startTime) : maxDurationSec;
      return { startTime, maxEnd, remainingMaxDur };
    };

    if (config.sourceType === 'custom' && config.customDataUrl) {
      const cache = this.getCacheForContext(ctx);
      const cached = cache.get(this.getDataUrlKey(config.customDataUrl));
      const buffer = cached ?? (await this.decodeDataUrl(config.customDataUrl, ctx));
      if (isPreview && epoch !== this.previewPlaybackEpoch) return;
      if (buffer) {
        const bounds = resolveScheduleBounds();
        if (!bounds) return;
        this.scheduleBufferWithEnvelope(
          ctx,
          buffer,
          config.volume,
          dest,
          bounds.startTime,
          bounds.maxEnd,
          'sfx'
        );
        return;
      }
    }

    if (config.bgPresetId && config.bgPresetId !== 'none') {
      const bgBuf = await this.getOrBuildBuiltInBgBuffer(config.bgPresetId, ctx);
      if (isPreview && epoch !== this.previewPlaybackEpoch) return;
      if (bgBuf) {
        const bounds = resolveScheduleBounds();
        if (!bounds) return;
        const maxEnd = bounds.startTime + Math.min(4.0, bounds.remainingMaxDur ?? 4.0);
        this.scheduleBufferWithEnvelope(ctx, bgBuf, config.volume, dest, bounds.startTime, maxEnd, 'sfx');
      }
      return;
    }

    if (isPreview && epoch !== this.previewPlaybackEpoch) return;
    const bounds = resolveScheduleBounds();
    if (!bounds) return;
    this.playBuiltInSfx(
      config.builtinId,
      config.volume,
      ctx,
      dest,
      bounds.startTime,
      urgent,
      suspenseDurationSec,
      bounds.remainingMaxDur
    );
  }

  public async startBgMusic(
    config: AudioSlotConfig,
    destination?: AudioNode,
    ctxOverride?: BaseAudioContext
  ): Promise<AudioBufferSourceNode | null> {
    let mySeq = 0;
    if (!ctxOverride) {
      this.stopBgMusic();
      mySeq = ++this.bgMusicSeq;
    }
    if (!config || config.volume <= 0.001) return null;

    const ctx = ctxOverride ?? this.getContext();
    const dest = destination ?? ctx.destination;
    let buffer: AudioBuffer | null = null;

    if (config.sourceType === 'custom' && config.customDataUrl) {
      buffer = await this.decodeDataUrl(config.customDataUrl, ctx);
    } else if (config.bgPresetId && config.bgPresetId !== 'none') {
      buffer = await this.getOrBuildBuiltInBgBuffer(config.bgPresetId, ctx);
    }

    if (!buffer) return null;
    if (!ctxOverride && mySeq !== this.bgMusicSeq) return null;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(config.volume, ctx.currentTime);
    src.connect(gain);
    gain.connect(dest);
    src.start(ctx.currentTime);

    this.bgNodes.set(ctx, { gain, baseVolume: config.volume });

    if (!ctxOverride) {
      this.activeBgSource = src;
      this.activeBgGain = gain;
    }
    return src;
  }

  public stopBgMusic(): void {
    this.bgMusicSeq += 1;
    if (this.ctx) {
      this.bgNodes.delete(this.ctx);
    }
    if (this.activeBgSource) {
      try {
        this.activeBgSource.stop();
        this.activeBgSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeBgSource = null;
    }
    if (this.activeBgGain) {
      this.activeBgGain.disconnect();
      this.activeBgGain = null;
    }
  }

  public getOrCreateAmbientBuffer(id: AmbientSoundId, ctx: BaseAudioContext): AudioBuffer | null {
    if (!id || id === 'none') return null;
    const cache = this.getCacheForContext(ctx);
    const cacheKey = `ambient_loop_v1_${id}_${ctx.sampleRate}`;
    const existing = cache.get(cacheKey);
    if (existing) return existing;

    const sr = ctx.sampleRate;
    const loopDurSec = 5.0;
    const xfadeSec = 0.5;
    const loopFrames = Math.floor(sr * loopDurSec);
    const xfadeFrames = Math.floor(sr * xfadeSec);
    const totalFrames = loopFrames + xfadeFrames;

    const rawL = new Float32Array(totalFrames);
    const rawR = new Float32Array(totalFrames);

    let seed = 2166136261;
    for (let i = 0; i < id.length; i++) {
      seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
    }
    const rand = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const randBipolar = () => rand() * 2 - 1;

    let b0L = 0, b1L = 0, b2L = 0, b3L = 0;
    let b0R = 0, b1R = 0, b2R = 0, b3R = 0;
    let lpL = 0, lpR = 0;
    let bpL1 = 0, bpL2 = 0, bpR1 = 0, bpR2 = 0;

    interface GrainEvent {
      start: number;
      len: number;
      freq: number;
      freqEnd: number;
      ampL: number;
      ampR: number;
      kind: 'ping' | 'pop' | 'step' | 'chirp';
    }
    const grains: GrainEvent[] = [];

    if (id === 'gentleRain') {
      for (let k = 0; k < 58; k++) {
        const pan = rand();
        const amp = 0.03 + rand() * 0.06;
        grains.push({
          start: Math.floor(rand() * (totalFrames - 2000)),
          len: Math.floor(sr * (0.015 + rand() * 0.025)),
          freq: 1400 + rand() * 2400,
          freqEnd: 900 + rand() * 800,
          ampL: amp * (1 - pan * 0.6),
          ampR: amp * (0.4 + pan * 0.6),
          kind: 'ping',
        });
      }
    } else if (id === 'cracklingFire') {
      for (let k = 0; k < 72; k++) {
        const pan = rand();
        const amp = 0.06 + rand() * 0.14;
        grains.push({
          start: Math.floor(rand() * (totalFrames - 1800)),
          len: Math.floor(sr * (0.008 + rand() * 0.024)),
          freq: 1600 + rand() * 3400,
          freqEnd: 700 + rand() * 900,
          ampL: amp * (1 - pan * 0.7),
          ampR: amp * (0.3 + pan * 0.7),
          kind: 'pop',
        });
      }
    } else if (id === 'oldSouk') {
      for (let k = 0; k < 14; k++) {
        const pan = rand();
        const amp = 0.035 + rand() * 0.045;
        grains.push({
          start: Math.floor(rand() * (totalFrames - 4000)),
          len: Math.floor(sr * (0.045 + rand() * 0.06)),
          freq: 520 + rand() * 680,
          freqEnd: 420 + rand() * 300,
          ampL: amp * (1 - pan * 0.65),
          ampR: amp * (0.35 + pan * 0.65),
          kind: 'ping',
        });
      }
    } else if (id === 'caravanJourney') {
      const stepCount = 8;
      for (let k = 0; k < stepCount; k++) {
        const stepPos = Math.floor((k / stepCount) * totalFrames + (rand() - 0.5) * sr * 0.06);
        if (stepPos >= 0 && stepPos < totalFrames - Math.floor(sr * 0.2)) {
          grains.push({
            start: stepPos,
            len: Math.floor(sr * 0.13),
            freq: 110 + rand() * 28,
            freqEnd: 58,
            ampL: k % 2 === 0 ? 0.16 : 0.11,
            ampR: k % 2 === 0 ? 0.11 : 0.16,
            kind: 'step',
          });
        }
      }
    } else if (id === 'forestBirds') {
      const birdFreqs = [2250, 2680, 3020, 2480];
      for (let k = 0; k < 6; k++) {
        const pan = rand();
        const f0 = birdFreqs[k % birdFreqs.length] + rand() * 260;
        grains.push({
          start: Math.floor((k * 0.78 + 0.18 + rand() * 0.25) * sr),
          len: Math.floor(sr * (0.14 + rand() * 0.08)),
          freq: f0,
          freqEnd: f0 * (rand() > 0.5 ? 1.18 : 0.84),
          ampL: 0.045 * (1 - pan * 0.65),
          ampR: 0.045 * (0.35 + pan * 0.65),
          kind: 'chirp',
        });
      }
    }

    const TWO_PI = Math.PI * 2;
    for (let i = 0; i < totalFrames; i++) {
      const t = i / sr;
      const wL = randBipolar();
      const wR = randBipolar();

      b0L = 0.99765 * b0L + wL * 0.099046;
      b1L = 0.963 * b1L + wL * 0.2965164;
      b2L = 0.57 * b2L + wL * 1.0526913;
      const pinkL = (b0L + b1L + b2L + wL * 0.1848) * 0.16;
      b3L = pinkL;

      b0R = 0.99765 * b0R + wR * 0.099046;
      b1R = 0.963 * b1R + wR * 0.2965164;
      b2R = 0.57 * b2R + wR * 1.0526913;
      const pinkR = (b0R + b1R + b2R + wR * 0.1848) * 0.16;
      b3R = pinkR;

      let outL = 0;
      let outR = 0;

      if (id === 'spiritualPad') {
        const breath = 0.82 + 0.18 * Math.sin(TWO_PI * (t / loopDurSec));
        const d3 = Math.sin(TWO_PI * 147 * t) * 0.24;
        const a3 = Math.sin(TWO_PI * 220.5 * t + 0.4) * 0.16;
        const d4 = Math.sin(TWO_PI * 294 * t + 1.1) * 0.09;
        const f4 = Math.sin(TWO_PI * 367.5 * t + 0.7) * 0.04;
        lpL = lpL * 0.94 + pinkL * 0.06;
        lpR = lpR * 0.94 + pinkR * 0.06;
        outL = (d3 + a3 * 0.9 + d4 + f4) * 0.48 * breath + lpL * 0.16;
        outR = (d3 + a3 * 1.05 + d4 * 0.9 + f4 * 1.1) * 0.48 * breath + lpR * 0.16;
      } else if (id === 'documentaryDepth') {
        const swell = 0.78 + 0.22 * Math.sin(TWO_PI * (t / loopDurSec) + 0.8);
        const sub = Math.sin(TWO_PI * 65.4 * t) * 0.28 + Math.sin(TWO_PI * 98 * t) * 0.16;
        const mid = Math.sin(TWO_PI * 130.8 * t + 0.5) * 0.1 + Math.sin(TWO_PI * 196 * t) * 0.05;
        lpL = lpL * 0.92 + pinkL * 0.08;
        lpR = lpR * 0.92 + pinkR * 0.08;
        outL = (sub + mid) * 0.55 * swell + lpL * 0.25;
        outR = (sub + mid * 0.94) * 0.55 * swell + lpR * 0.25;
      } else if (id === 'desertWind' || id === 'caravanJourney') {
        const gustL = 0.55 + 0.45 * Math.sin(TWO_PI * 0.4 * t + 0.2);
        const gustR = 0.55 + 0.45 * Math.sin(TWO_PI * 0.4 * t + 1.4);
        const cut = 0.05 + 0.07 * (0.5 + 0.5 * Math.sin(TWO_PI * 0.2 * t));
        lpL = lpL + cut * (pinkL - lpL);
        lpR = lpR + cut * (pinkR - lpR);
        bpL1 = bpL1 + 0.025 * (lpL - bpL1);
        bpR1 = bpR1 + 0.025 * (lpR - bpR1);
        outL = (lpL - bpL1 * 0.75) * 1.15 * gustL;
        outR = (lpR - bpR1 * 0.75) * 1.15 * gustR;
      } else if (id === 'gentleRain') {
        lpL = lpL * 0.68 + pinkL * 0.32;
        lpR = lpR * 0.68 + pinkR * 0.32;
        const steady = 0.92 + 0.08 * Math.sin(TWO_PI * 0.6 * t);
        outL = lpL * 1.05 * steady + (pinkL - lpL) * 0.28;
        outR = lpR * 1.05 * steady + (pinkR - lpR) * 0.28;
      } else if (id === 'oceanWaves') {
        const phase = (t % loopDurSec) / loopDurSec;
        const wave = Math.pow(0.5 - 0.5 * Math.cos(TWO_PI * phase), 1.4);
        const coeff = 0.04 + wave * 0.22;
        lpL = lpL + coeff * (pinkL - lpL);
        lpR = lpR + coeff * (pinkR - lpR);
        const foam = (pinkL - lpL) * wave * 0.32;
        const foamR = (pinkR - lpR) * wave * 0.32;
        outL = lpL * (0.45 + 1.25 * wave) + foam;
        outR = lpR * (0.45 + 1.25 * wave) + foamR;
      } else if (id === 'nightCrickets') {
        lpL = lpL * 0.91 + pinkL * 0.09;
        lpR = lpR * 0.91 + pinkR * 0.09;
        const cycle = (t * 1.2) % 1;
        const burstEnv =
          cycle < 0.36 ? Math.max(0, Math.sin(TWO_PI * 14 * cycle)) * Math.sin((Math.PI * cycle) / 0.36) : 0;
        const c1 = Math.sin(TWO_PI * 4120 * t) * 0.048 * burstEnv;
        const cycle2 = ((t + 0.42) * 1.0) % 1;
        const burstEnv2 =
          cycle2 < 0.3 ? Math.max(0, Math.sin(TWO_PI * 12 * cycle2)) * Math.sin((Math.PI * cycle2) / 0.3) : 0;
        const c2 = Math.sin(TWO_PI * 4380 * t) * 0.036 * burstEnv2;
        outL = lpL * 0.62 + c1 * 0.8 + c2 * 0.35;
        outR = lpR * 0.62 + c1 * 0.35 + c2 * 0.85;
      } else if (id === 'forestBirds') {
        const breeze = 0.7 + 0.3 * Math.sin(TWO_PI * 0.4 * t);
        lpL = lpL * 0.85 + pinkL * 0.15;
        lpR = lpR * 0.85 + pinkR * 0.15;
        outL = lpL * 0.72 * breeze;
        outR = lpR * 0.72 * breeze;
      } else if (id === 'cracklingFire') {
        lpL = lpL * 0.92 + pinkL * 0.08;
        lpR = lpR * 0.92 + pinkR * 0.08;
        const rumble = 0.85 + 0.15 * Math.sin(TWO_PI * 2.2 * t);
        outL = lpL * 1.15 * rumble;
        outR = lpR * 1.15 * rumble;
      } else if (id === 'oldSouk') {
        const swellL = 0.7 + 0.3 * Math.sin(TWO_PI * 0.8 * t + 0.3) * Math.sin(TWO_PI * 1.8 * t);
        const swellR = 0.7 + 0.3 * Math.sin(TWO_PI * 0.6 * t + 1.9) * Math.sin(TWO_PI * 2.2 * t);
        lpL = lpL + 0.14 * (pinkL - lpL);
        bpL1 = bpL1 + 0.03 * (lpL - bpL1);
        bpL2 = bpL2 + 0.08 * ((lpL - bpL1) - bpL2);
        lpR = lpR + 0.14 * (pinkR - lpR);
        bpR1 = bpR1 + 0.03 * (lpR - bpR1);
        bpR2 = bpR2 + 0.08 * ((lpR - bpR1) - bpR2);
        outL = lpL * 0.52 + bpL2 * 0.95 * swellL;
        outR = lpR * 0.52 + bpR2 * 0.95 * swellR;
      } else if (id === 'quizCrowd') {
        const modL = 0.78 + 0.22 * Math.sin(TWO_PI * 1.2 * t + 0.5);
        const modR = 0.78 + 0.22 * Math.sin(TWO_PI * 1.4 * t + 2.1);
        lpL = lpL + 0.16 * (pinkL - lpL);
        bpL1 = bpL1 + 0.035 * (lpL - bpL1);
        lpR = lpR + 0.16 * (pinkR - lpR);
        bpR1 = bpR1 + 0.035 * (lpR - bpR1);
        const studioHum = Math.sin(TWO_PI * 110 * t) * 0.04;
        outL = (lpL - bpL1 * 0.55) * 0.95 * modL + lpL * 0.35 + studioHum;
        outR = (lpR - bpR1 * 0.55) * 0.95 * modR + lpR * 0.35 + studioHum;
      } else if (id === 'stadiumAmbience') {
        const cheerWave = 0.74 + 0.26 * Math.sin(TWO_PI * 0.4 * t);
        lpL = lpL + 0.24 * (pinkL - lpL);
        bpL1 = bpL1 + 0.04 * (lpL - bpL1);
        lpR = lpR + 0.24 * (pinkR - lpR);
        bpR1 = bpR1 + 0.04 * (lpR - bpR1);
        outL = ((lpL - bpL1 * 0.4) * 1.1 + pinkL * 0.22) * cheerWave;
        outR = ((lpR - bpR1 * 0.4) * 1.1 + pinkR * 0.22) * cheerWave;
      }

      rawL[i] = outL;
      rawR[i] = outR;
      void b3L;
      void b3R;
    }

    for (const g of grains) {
      for (let j = 0; j < g.len; j++) {
        const idx = g.start + j;
        if (idx >= totalFrames) break;
        const p = j / Math.max(1, g.len);
        const env =
          g.kind === 'chirp'
            ? Math.sin(Math.PI * p) * Math.sin(Math.PI * Math.min(1, p * 3))
            : Math.exp(-p * (g.kind === 'pop' ? 7.5 : g.kind === 'step' ? 4.2 : 5.5)) *
              Math.min(1, p * 12);
        const freq = g.freq + (g.freqEnd - g.freq) * p;
        const sig =
          g.kind === 'pop'
            ? (Math.sin(TWO_PI * freq * (j / sr)) * 0.6 + randBipolar() * 0.4) * env
            : g.kind === 'step'
              ? (Math.sin(TWO_PI * freq * (j / sr)) * 0.75 + randBipolar() * 0.18) * env
              : Math.sin(TWO_PI * freq * (j / sr)) * env;
        rawL[idx] += sig * g.ampL;
        rawR[idx] += sig * g.ampR;
      }
    }

    const buf = ctx.createBuffer(2, loopFrames, sr);
    const outChL = buf.getChannelData(0);
    const outChR = buf.getChannelData(1);

    for (let i = 0; i < loopFrames; i++) {
      let sL = rawL[i];
      let sR = rawR[i];
      if (i < xfadeFrames) {
        const alpha = 0.5 * (1 - Math.cos(Math.PI * (i / xfadeFrames)));
        sL = sL * alpha + rawL[loopFrames + i] * (1 - alpha);
        sR = sR * alpha + rawR[loopFrames + i] * (1 - alpha);
      }
      outChL[i] = Math.max(-0.92, Math.min(0.92, sL));
      outChR[i] = Math.max(-0.92, Math.min(0.92, sR));
    }

    cache.set(cacheKey, buf);
    return buf;
  }

  public async startAmbientSound(
    config: AmbientSoundConfig | undefined,
    destination?: AudioNode,
    ctxOverride?: BaseAudioContext
  ): Promise<AudioBufferSourceNode | null> {
    let mySeq = 0;
    if (!ctxOverride) {
      this.stopAmbientSound();
      mySeq = ++this.ambientSeq;
    }
    if (!config || config.volume <= 0.001) return null;

    const ctx = ctxOverride ?? this.getContext();
    const dest = destination ?? ctx.destination;
    let buffer: AudioBuffer | null = null;

    if (config.sourceType === 'custom' && config.customDataUrl) {
      buffer = await this.decodeDataUrl(config.customDataUrl, ctx);
    } else if (config.id && config.id !== 'none') {
      buffer = this.getOrCreateAmbientBuffer(config.id, ctx);
    }

    if (!buffer) return null;
    if (!ctxOverride && mySeq !== this.ambientSeq) return null;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(config.volume, ctx.currentTime + 0.25);
    src.connect(gain);
    gain.connect(dest);
    src.start(ctx.currentTime);

    this.ambientNodes.set(ctx, {
      gain,
      baseVolume: config.volume,
      autoDuck: config.autoDuck !== false,
    });

    if (!ctxOverride) {
      this.activeAmbientSource = src;
      this.activeAmbientGain = gain;
    }
    return src;
  }

  public stopAmbientSound(): void {
    this.ambientSeq += 1;
    if (this.ctx) {
      this.ambientNodes.delete(this.ctx);
    }
    if (this.activeAmbientSource) {
      try {
        this.activeAmbientSource.stop();
        this.activeAmbientSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeAmbientSource = null;
    }
    if (this.activeAmbientGain) {
      try {
        this.activeAmbientGain.disconnect();
      } catch {
        // already disconnected
      }
      this.activeAmbientGain = null;
    }
  }

  public async previewAmbientSound(config: AmbientSoundConfig): Promise<void> {
    await this.unlock();
    if (config.sourceType !== 'custom' && config.id === 'none') {
      this.stopAmbientSound();
      return;
    }
    await this.startAmbientSound(config);
  }

  public previewBuiltInSfx(id: BuiltInSfxId, volume = 0.78): void {
    if (id === 'none') return;
    try {
      const ctx = this.getContext();
      this.stopAllSfxAndVoice();
      this.playBuiltInSfx(id, volume, ctx, ctx.destination, ctx.currentTime, false, 1.4, 1.4);
    } catch {
      // ignore audio unlock errors
    }
  }

  public playBuiltInSfx(
    id: BuiltInSfxId,
    volume: number,
    ctx: BaseAudioContext,
    dest: AudioNode,
    now: number,
    urgent = false,
    suspenseDurationSec = 1.6,
    maxDurationSec?: number
  ): void {
    if (id === 'none' || volume <= 0.001) return;

    // Route through a dedicated envelope gate when bounded OR in preview so nothing bleeds past phase boundary
    let targetDest: AudioNode = dest;
    if (maxDurationSec !== undefined || ctx === this.ctx) {
      const gate = ctx.createGain();
      gate.gain.setValueAtTime(1, now);
      if (maxDurationSec !== undefined && Number.isFinite(maxDurationSec)) {
        const safeMax = Math.max(0.05, maxDurationSec);
        const fadeStart = Math.max(now, now + safeMax - Math.min(0.035, safeMax * 0.3));
        gate.gain.setValueAtTime(1, fadeStart);
        gate.gain.linearRampToValueAtTime(0.0001, now + safeMax);
      }
      gate.connect(dest);
      targetDest = gate;
      if (ctx === this.ctx) {
        this.activeSfxGains.add(gate);
        window.setTimeout(() => {
          this.activeSfxGains.delete(gate);
          try {
            gate.disconnect();
          } catch {
            // ignore
          }
        }, Math.ceil((maxDurationSec ?? 1.8) * 1000) + 120);
      }
    }

    switch (id) {
      case 'softPop': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.12);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(volume * 0.36, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain);
        gain.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.16);
        break;
      }

      case 'click': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
        gain.gain.setValueAtTime(volume * 0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.connect(gain);
        gain.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.07);
        break;
      }

      case 'channelTick': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(urgent ? 1500 : 1000, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(volume * 0.18, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        osc.connect(gain);
        gain.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.085);
        break;
      }

      case 'tick': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(urgent ? 1350 : 1150, now);
        osc.frequency.exponentialRampToValueAtTime(750, now + 0.03);
        gain.gain.setValueAtTime(volume * 0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(gain);
        gain.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.055);
        break;
      }

      case 'suspenseRiser': {
        const susDur = Math.max(0.35, Math.min(4.0, suspenseDurationSec || 1.6));
        const endT = now + Math.max(0.28, susDur - 0.04);
        const riser = ctx.createOscillator();
        const riserGain = ctx.createGain();
        riser.type = 'sawtooth';
        riser.frequency.setValueAtTime(180, now);
        riser.frequency.exponentialRampToValueAtTime(900, endT);
        riserGain.gain.setValueAtTime(0.0001, now);
        riserGain.gain.exponentialRampToValueAtTime(volume * 0.16, now + 0.04);
        riserGain.gain.setValueAtTime(volume * 0.14, Math.max(now + 0.06, endT - 0.08));
        riserGain.gain.exponentialRampToValueAtTime(0.0001, endT);
        riser.connect(riserGain);
        riserGain.connect(targetDest);
        riser.start(now);
        riser.stop(endT + 0.02);

        const pulseCount = Math.max(2, Math.floor((susDur - 0.08) / 0.25));
        for (let k = 0; k < pulseCount; k++) {
          const t = now + k * 0.25;
          if (t + 0.17 > endT) break;
          const thump = ctx.createOscillator();
          const thumpGain = ctx.createGain();
          thump.type = 'sine';
          thump.frequency.setValueAtTime(90, t);
          thumpGain.gain.setValueAtTime(0.0001, t);
          thumpGain.gain.exponentialRampToValueAtTime(volume * 0.42, t + 0.015);
          thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
          thump.connect(thumpGain);
          thumpGain.connect(targetDest);
          thump.start(t);
          thump.stop(t + 0.17);
        }
        break;
      }

      case 'whoosh': {
        const bufferSize = Math.floor(ctx.sampleRate * 0.28);
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.setValueAtTime(2.2, now);
        filter.frequency.setValueAtTime(260, now);
        filter.frequency.exponentialRampToValueAtTime(2200, now + 0.18);
        filter.frequency.exponentialRampToValueAtTime(480, now + 0.28);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(volume * 0.45, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(targetDest);
        noise.start(now);
        noise.stop(now + 0.29);
        break;
      }

      case 'chime': {
        const freqs = [523.25, 659.25];
        freqs.forEach((f, idx) => {
          const t = now + idx * 0.09;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(volume * 0.35, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.4);
        });
        break;
      }

      case 'successFanfare': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.1;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(volume * 0.32, t + 0.018);
          gain.gain.exponentialRampToValueAtTime(0.001, t + (idx === 3 ? 0.55 : 0.38));
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.58);
        });
        break;
      }

      case 'calmPulse': {
        const freqs = [293.66, 440];
        freqs.forEach((f) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(volume * 0.2, now + 0.05);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(now);
          osc.stop(now + 0.48);
        });
        break;
      }

      case 'impactBoom': {
        const sub = ctx.createOscillator();
        const subGain = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(145, now);
        sub.frequency.exponentialRampToValueAtTime(38, now + 0.44);
        subGain.gain.setValueAtTime(0.001, now);
        subGain.gain.linearRampToValueAtTime(volume * 0.62, now + 0.015);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
        sub.connect(subGain);
        subGain.connect(targetDest);
        sub.start(now);
        sub.stop(now + 0.54);

        const bufLen = Math.floor(ctx.sampleRate * 0.14);
        const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.35));
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuf;
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(1100, now);
        lpf.frequency.exponentialRampToValueAtTime(180, now + 0.14);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(volume * 0.42, now);
        nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        noise.connect(lpf);
        lpf.connect(nGain);
        nGain.connect(targetDest);
        noise.start(now);
        noise.stop(now + 0.15);
        break;
      }

      case 'countdownAlarm': {
        [0, 0.14].forEach((offset, idx) => {
          const t = now + offset;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(idx === 0 ? 960 : 1320, t);
          osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 1120 : 1560, t + 0.09);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(volume * 0.34, t + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.13);
        });
        break;
      }

      case 'mysterySparkle': {
        const notes = [659.25, 880, 1174.66, 1567.98];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.065;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(volume * 0.24, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.36);
        });
        break;
      }

      case 'arcadeLevelUp': {
        const notes = [440, 554.37, 659.25, 880];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.065;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = idx === notes.length - 1 ? 'triangle' : 'square';
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(volume * (idx === notes.length - 1 ? 0.32 : 0.18), t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + (idx === notes.length - 1 ? 0.28 : 0.11));
          osc.connect(gain);
          gain.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.3);
        });
        break;
      }

      case 'glitchSnap': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1750, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.075);
        osc.frequency.setValueAtTime(980, now + 0.08);
        osc.frequency.exponentialRampToValueAtTime(320, now + 0.16);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(volume * 0.28, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        osc.connect(gain);
        gain.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.2);
        break;
      }

      case 'cameraShutter': {
        const len = Math.floor(ctx.sampleRate * 0.075);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
        }
        const n = ctx.createBufferSource();
        n.buffer = buf;
        const bpf = ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.frequency.setValueAtTime(3200, now);
        bpf.Q.setValueAtTime(1.4, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(volume * 0.58, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        n.connect(bpf);
        bpf.connect(g);
        g.connect(targetDest);
        n.start(now);
        n.stop(now + 0.085);

        const clickOsc = ctx.createOscillator();
        const clickG = ctx.createGain();
        clickOsc.type = 'triangle';
        clickOsc.frequency.setValueAtTime(1400, now + 0.032);
        clickOsc.frequency.exponentialRampToValueAtTime(480, now + 0.07);
        clickG.gain.setValueAtTime(volume * 0.34, now + 0.032);
        clickG.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        clickOsc.connect(clickG);
        clickG.connect(targetDest);
        clickOsc.start(now + 0.032);
        clickOsc.stop(now + 0.085);
        break;
      }

      case 'coinDrop': {
        [987.77, 1318.51].forEach((freq, idx) => {
          const t = now + idx * 0.065;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.36, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t + (idx === 1 ? 0.26 : 0.09));
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.28);
        });
        break;
      }

      case 'swooshUp': {
        const len = Math.floor(ctx.sampleRate * 0.32);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bpf = ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.Q.setValueAtTime(2.6, now);
        bpf.frequency.setValueAtTime(220, now);
        bpf.frequency.exponentialRampToValueAtTime(3400, now + 0.28);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.48, now + 0.16);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
        src.connect(bpf);
        bpf.connect(g);
        g.connect(targetDest);
        src.start(now);
        src.stop(now + 0.33);
        break;
      }

      case 'bellDing': {
        [587.33, 1174.66, 1760.0].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(volume * (idx === 0 ? 0.34 : idx === 1 ? 0.16 : 0.07), now + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, now + (idx === 0 ? 0.55 : 0.35));
          osc.connect(g);
          g.connect(targetDest);
          osc.start(now);
          osc.stop(now + 0.58);
        });
        break;
      }

      case 'wrongBuzzer': {
        [0, 0.13].forEach((off, idx) => {
          const t = now + off;
          const osc = ctx.createOscillator();
          const lpf = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(idx === 0 ? 190 : 155, t);
          osc.frequency.linearRampToValueAtTime(idx === 0 ? 165 : 130, t + 0.11);
          lpf.type = 'lowpass';
          lpf.frequency.setValueAtTime(620, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.3, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
          osc.connect(lpf);
          lpf.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.13);
        });
        break;
      }

      case 'drumRoll': {
        const dur = Math.max(0.45, Math.min(2.2, suspenseDurationSec || 0.9));
        const hits = Math.max(5, Math.floor(dur / 0.085));
        for (let k = 0; k < hits; k++) {
          const t = now + k * (dur / hits);
          const prog = k / Math.max(1, hits - 1);
          const len = Math.floor(ctx.sampleRate * 0.06);
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = buf.getChannelData(0);
          for (let i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.3));
          }
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const bpf = ctx.createBiquadFilter();
          bpf.type = 'bandpass';
          bpf.frequency.setValueAtTime(950 + prog * 450, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(volume * (0.14 + 0.28 * prog), t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.058);
          src.connect(bpf);
          bpf.connect(g);
          g.connect(targetDest);
          src.start(t);
          src.stop(t + 0.065);
        }
        break;
      }

      case 'typewriter': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(680, now);
        osc.frequency.exponentialRampToValueAtTime(280, now + 0.04);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.34, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
        osc.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.055);
        break;
      }

      case 'victoryChord': {
        const chord = [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((freq, idx) => {
          const t = now + idx * 0.045;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.22, t + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.68);
        });
        break;
      }

      case 'magicChime': {
        const notes = [783.99, 987.77, 1174.66, 1567.98];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.055;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.22, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.3);
        });
        break;
      }

      case 'laserZap': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1480, now);
        osc.frequency.exponentialRampToValueAtTime(210, now + 0.14);
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(2400, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.28, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.17);
        break;
      }

      case 'heartbeat': {
        [0, 0.13].forEach((offset, beatIdx) => {
          const t = now + offset;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          const startFreq = beatIdx === 0 ? 96 : 112;
          osc.frequency.setValueAtTime(startFreq, t);
          osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * (beatIdx === 0 ? 0.65 : 0.48), t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.15);
        });
        break;
      }

      case 'fanfareBrass': {
        const notes = [392.0, 523.25, 659.25, 783.99];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.075;
          const osc = ctx.createOscillator();
          const lpf = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, t);
          lpf.type = 'lowpass';
          lpf.frequency.setValueAtTime(2200, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.22, t + 0.025);
          g.gain.exponentialRampToValueAtTime(0.0001, t + (idx === 3 ? 0.55 : 0.2));
          osc.connect(lpf);
          lpf.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.58);
        });
        break;
      }

      case 'clockChime': {
        [659.25, 523.25].forEach((freq, idx) => {
          const t = now + idx * 0.14;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.34, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.44);
        });
        break;
      }

      case 'swipeCard': {
        const len = Math.floor(ctx.sampleRate * 0.14);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bpf = ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.frequency.setValueAtTime(900, now);
        bpf.frequency.exponentialRampToValueAtTime(3200, now + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.42, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        src.connect(bpf);
        bpf.connect(g);
        g.connect(targetDest);
        src.start(now);
        src.stop(now + 0.15);
        break;
      }

      case 'popDouble': {
        [0, 0.085].forEach((off, idx) => {
          const t = now + off;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(idx === 0 ? 440 : 620, t);
          osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 680 : 940, t + 0.06);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.34, t + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.08);
        });
        break;
      }

      case 'cyberBeep': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.setValueAtTime(1560, now + 0.055);
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(2800, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.18, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.15);
        break;
      }

      case 'dramaticHit': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.45);
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(720, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.5, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.5);
        break;
      }

      case 'crowdCheer': {
        const len = Math.floor(ctx.sampleRate * 0.85);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.sin((i / len) * Math.PI);
          d[i] = (Math.random() * 2 - 1) * env;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bpf = ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.frequency.setValueAtTime(1350, now);
        bpf.Q.setValueAtTime(0.8, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.34, now + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.84);
        src.connect(bpf);
        bpf.connect(g);
        g.connect(targetDest);
        src.start(now);
        src.stop(now + 0.86);
        break;
      }

      case 'gongStrike': {
        [196.0, 293.66, 392.0, 523.25].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(volume * (0.28 / (idx + 1)), now + 0.018);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(now);
          osc.stop(now + 0.98);
        });
        break;
      }

      case 'magicWand': {
        [880, 1174.66, 1396.91, 1760, 2093].forEach((freq, idx) => {
          const t = now + idx * 0.045;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(volume * 0.2, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
          osc.connect(g);
          g.connect(targetDest);
          osc.start(t);
          osc.stop(t + 0.24);
        });
        break;
      }

      case 'woodBlock': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(840, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.4, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
        osc.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.075);
        break;
      }

      case 'glitchDrop': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.setValueAtTime(460, now + 0.04);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(1900, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.26, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + 0.21);
        break;
      }

      case 'risingTension': {
        const dur = Math.max(0.4, Math.min(2.2, suspenseDurationSec || 0.9));
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + dur);
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(480, now);
        lpf.frequency.exponentialRampToValueAtTime(2400, now + dur);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(volume * 0.32, now + dur * 0.85);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(targetDest);
        osc.start(now);
        osc.stop(now + dur + 0.02);
        break;
      }
    }
  }

  private createAudioBufferLike(channels: Float32Array[], sampleRate: number): AudioBuffer {
    const safeChannels = channels.length > 0 ? channels : [new Float32Array(1)];
    const length = safeChannels[0].length;
    return {
      sampleRate,
      length,
      duration: length / sampleRate,
      numberOfChannels: safeChannels.length,
      getChannelData: (ch: number) => safeChannels[Math.min(ch, safeChannels.length - 1)],
      copyFromChannel: (dest: Float32Array, ch: number, bufferOffset = 0) => {
        const src = safeChannels[Math.min(ch, safeChannels.length - 1)];
        dest.set(src.subarray(bufferOffset, bufferOffset + dest.length));
      },
      copyToChannel: (srcArr: Float32Array, ch: number, bufferOffset = 0) => {
        const dst = safeChannels[Math.min(ch, safeChannels.length - 1)];
        dst.set(srcArr, bufferOffset);
      },
    } as unknown as AudioBuffer;
  }

  private scheduleSlotEvent(
    sfxEvents: OfflineSfxEvent[],
    config: AudioSlotConfig,
    customBuffer: AudioBuffer | null,
    when: number,
    maxEndTime: number,
    urgent: boolean,
    suspenseDurationSec: number
  ): void {
    if (!config || config.volume <= 0.001) return;
    if (config.sourceType === 'custom' && customBuffer) {
      sfxEvents.push({
        kind: 'buffer',
        buffer: customBuffer,
        volume: config.volume,
        when,
        maxEnd: maxEndTime,
      });
      return;
    }
    if (config.builtinId && config.builtinId !== 'none') {
      sfxEvents.push({
        kind: 'builtin',
        id: config.builtinId,
        volume: config.volume,
        when,
        maxEnd: maxEndTime,
        urgent,
        suspenseDurationSec,
      });
    }
  }

  private resolveMonophonicVoices(
    voiceQueue: ScheduledVoiceItem[],
    autoLevelAudio: boolean,
    suppressRanges: Array<{ start: number; end: number }> = [],
    suppressIfCovered = false
  ): { voices: OfflineVoiceItem[]; speechIntervals: Array<{ start: number; end: number }> } {
    const sorted = [...voiceQueue].sort((a, b) => a.start - b.start);
    const voices: OfflineVoiceItem[] = [];
    const speechIntervals: Array<{ start: number; end: number }> = [];

    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      if (
        suppressIfCovered &&
        suppressRanges.some((r) => curr.start >= r.start - 0.12 && curr.start <= r.end - 0.05)
      ) {
        continue;
      }
      const nextVoice = sorted[i + 1];
      const hardEnd = nextVoice
        ? Math.min(curr.maxEnd, Math.max(curr.start + 0.04, nextVoice.start - 0.02))
        : curr.maxEnd;
      const rate = curr.playbackRate ?? 1;
      const effectiveEnd = Math.min(curr.start + curr.buffer.duration / rate, hardEnd);
      if (effectiveEnd > curr.start + 0.04) {
        const rmsGain = autoLevelAudio ? computeVoiceNormalizationGain(curr.buffer, 0.14) : 1;
        voices.push({
          start: curr.start,
          end: effectiveEnd,
          buffer: curr.buffer,
          volume: curr.volume,
          playbackRate: rate,
          rmsGain,
        });
        if (effectiveEnd - curr.start > 0.2) {
          speechIntervals.push({ start: curr.start, end: effectiveEnd });
        }
      }
    }
    return { voices, speechIntervals };
  }

  private async buildQuizOfflineMixPlan(
    decodeCtx: BaseAudioContext,
    activeSlides: QuestionSlide[],
    template: TemplateSettings,
    timing: TimingSettings,
    audio: AudioSettings,
    totalDuration: number
  ): Promise<OfflineMixPlan> {
    const voiceRate = getVoiceSpeedRate(timing);
    await this.preloadAllAudio(audio, activeSlides, decodeCtx, template);
    const cache = this.getCacheForContext(decodeCtx);
    const lookupBuf = (dataUrl?: string): AudioBuffer | null => {
      if (!dataUrl) return null;
      return cache.get(this.getDataUrlKey(dataUrl)) ?? null;
    };

    const schedules = computeProjectTimeline(activeSlides, timing, audio, template);
    const voiceQueue: ScheduledVoiceItem[] = [];
    const sfxEvents: OfflineSfxEvent[] = [];
    const aiSlices: OfflineAiSlice[] = [];
    const speechIntervals: Array<{ start: number; end: number }> = [];

    const introDur = getIntroHookDuration(template, timing);
    const hasInstantHookSfx = Boolean(
      !template?.hiddenLayers?.introHook &&
        template?.showIntroHook &&
        template?.introHookStyle === 'instantViral'
    );
    if ((introDur > 0 || hasInstantHookSfx) && activeSlides.length > 0) {
      const endBound = hasInstantHookSfx
        ? Math.min(totalDuration, 1.8)
        : Math.min(totalDuration, schedules[0]?.startTime ?? introDur);
      const hookSfx = template.introHookSfx ?? 'whoosh';
      const hookBuf = lookupBuf(template.introHookAudio?.dataUrl);
      if (hookSfx && hookSfx !== 'none' && !hookBuf) {
        sfxEvents.push({
          kind: 'builtin',
          id: hookSfx,
          volume: 0.72,
          when: 0,
          maxEnd: Math.max(0.15, endBound - 0.02),
          urgent: false,
          suspenseDurationSec: 1.6,
        });
      }
      if (hookBuf) {
        if (hookSfx && hookSfx !== 'none') {
          sfxEvents.push({
            kind: 'builtin',
            id: hookSfx,
            volume: 0.42,
            when: 0,
            maxEnd: Math.min(0.28, Math.max(0.12, endBound - 0.02)),
            urgent: false,
            suspenseDurationSec: 1.6,
          });
        }
        voiceQueue.push({
          start: 0,
          buffer: hookBuf,
          volume: 1,
          maxEnd: endBound - 0.02,
        });
      }
    }

    const urgentThreshold = Math.max(1, Math.min(10, template?.timerUrgentThreshold ?? 3));

    for (let idx = 0; idx < schedules.length; idx++) {
      const sched = schedules[idx];
      const slide = activeSlides[sched.slideIndex];
      const base = sched.startTime;
      const nextSlideStart =
        idx < schedules.length - 1 ? schedules[idx + 1].startTime : totalDuration;

      const tQ = base + sched.tQuestionStart;
      const opt0Time = base + sched.tOptionStarts[0];
      const tThink = base + sched.tThinkingStart;
      const tSus = base + sched.tSuspenseStart;
      const tReveal = base + sched.tRevealStart;

      if (idx > 0 && audio.slideTransition) {
        this.scheduleSlotEvent(
          sfxEvents,
          audio.slideTransition,
          lookupBuf(audio.slideTransition.customDataUrl),
          base,
          Math.min(nextSlideStart - 0.02, base + 0.45),
          false,
          timing.suspenseDuration
        );
      }

      if (slide?.sceneSfxId && slide.sceneSfxId !== 'none') {
        sfxEvents.push({
          kind: 'builtin',
          id: slide.sceneSfxId,
          volume: slide.sceneSfxVolume ?? 0.55,
          when: base,
          maxEnd: Math.min(nextSlideStart - 0.02, base + 2.2),
          urgent: false,
          suspenseDurationSec: timing.suspenseDuration,
        });
      }

      const isNarrative = isNarrativeSlideType(slide?.slideType);
      const qBuf = lookupBuf(slide?.voiceover?.question?.dataUrl);
      const optCount =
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
      const hasAnyOptVoice = Array.from({ length: optCount }).some((_, oi) =>
        Boolean(lookupBuf(slide?.voiceover?.options?.[oi]?.dataUrl))
      );
      const hasDialogueOptVoice = slide?.slideType === 'dialogue' && hasAnyOptVoice;

      if (qBuf) {
        const qBound = isNarrative
          ? hasDialogueOptVoice
            ? Math.max(tQ + 0.15, opt0Time - 0.02)
            : Math.max(tQ + 0.25, nextSlideStart - 0.03)
          : hasAnyOptVoice
            ? Math.max(tQ + 0.15, opt0Time - 0.02)
            : Math.max(tQ + 0.15, tThink - 0.03);
        voiceQueue.push({
          start: tQ,
          buffer: qBuf,
          volume: 1,
          maxEnd: Math.min(nextSlideStart - 0.02, qBound),
          playbackRate: voiceRate,
        });
      } else {
        this.scheduleSlotEvent(
          sfxEvents,
          audio.questionEnter,
          lookupBuf(audio.questionEnter.customDataUrl),
          tQ,
          Math.max(
            tQ + 0.15,
            isNarrative && !hasDialogueOptVoice ? nextSlideStart - 0.03 : opt0Time - 0.02
          ),
          false,
          timing.suspenseDuration
        );
      }

      if (isNarrative) {
        const itemsCount = Math.max(
          0,
          Math.min(4, (slide.options || []).filter((o) => o && o.trim()).length)
        );
        if (slide?.slideType === 'dialogue') {
          let dialCursor = opt0Time;
          for (let bIdx = 0; bIdx < itemsCount; bIdx++) {
            const tBeat = Math.max(dialCursor, base + (sched.tOptionStarts[bIdx] ?? bIdx * 0.75));
            const nextBoundary =
              bIdx < itemsCount - 1
                ? Math.max(tBeat + 0.2, base + (sched.tOptionStarts[bIdx + 1] ?? nextSlideStart))
                : nextSlideStart;
            const oClip = slide?.voiceover?.options?.[bIdx];
            const oBuf = lookupBuf(oClip?.dataUrl);
            if (oBuf) {
              const maxEnd = Math.min(nextSlideStart - 0.02, nextBoundary - 0.02);
              if (tBeat < maxEnd - 0.04) {
                voiceQueue.push({
                  start: tBeat,
                  buffer: oBuf,
                  volume: 1,
                  maxEnd,
                  playbackRate: voiceRate,
                });
                dialCursor = Math.min(maxEnd, tBeat + oBuf.duration / voiceRate + 0.04);
              }
            } else if (audio.narrativeBeat && tBeat < nextSlideStart - 0.1) {
              this.scheduleSlotEvent(
                sfxEvents,
                audio.narrativeBeat,
                lookupBuf(audio.narrativeBeat.customDataUrl),
                tBeat,
                Math.min(nextSlideStart - 0.02, tBeat + 0.35),
                false,
                timing.suspenseDuration
              );
            }
          }
          const expBuf = lookupBuf(slide?.voiceover?.explanation?.dataUrl);
          if (expBuf) {
            const expStart = Math.max(dialCursor, tQ + 0.3);
            if (expStart < nextSlideStart - 0.15) {
              voiceQueue.push({
                start: expStart,
                buffer: expBuf,
                volume: 1,
                maxEnd: nextSlideStart - 0.02,
                playbackRate: voiceRate,
              });
            }
          }
        } else if (slide?.slideType !== 'quoteCard' && audio.narrativeBeat) {
          for (let bIdx = 0; bIdx < itemsCount; bIdx++) {
            const tBeat = base + (sched.tOptionStarts[bIdx] ?? bIdx * 0.75);
            if (tBeat < nextSlideStart - 0.1) {
              this.scheduleSlotEvent(
                sfxEvents,
                audio.narrativeBeat,
                lookupBuf(audio.narrativeBeat.customDataUrl),
                tBeat,
                Math.min(nextSlideStart - 0.02, tBeat + 0.35),
                false,
                timing.suspenseDuration
              );
            }
          }
        }
        if (sched.tEngagementStart !== undefined) {
          const engMeta = resolveSlideEngagementCta(
            slide,
            sched.slideIndex,
            activeSlides.length,
            template
          );
          const engBuf = lookupBuf(engMeta.audioClip?.dataUrl);
          const tEng = base + sched.tEngagementStart;
          const engMaxEnd = Math.min(totalDuration, nextSlideStart - 0.02);
          if (tEng < engMaxEnd - 0.08) {
            sfxEvents.push({
              kind: 'builtin',
              id: 'bellDing',
              volume: engBuf ? 0.28 : 0.42,
              when: tEng,
              maxEnd: tEng + Math.min(0.45, engMaxEnd - tEng),
              urgent: false,
              suspenseDurationSec: timing.suspenseDuration,
            });
            if (engBuf) {
              voiceQueue.push({
                start: tEng,
                buffer: engBuf,
                volume: 1,
                maxEnd: engMaxEnd,
                playbackRate: voiceRate,
              });
            }
          }
        }
        continue;
      }

      let optVoiceCursor = opt0Time;
      for (let oIdx = 0; oIdx < optCount; oIdx++) {
        const tOpt = base + sched.tOptionStarts[oIdx];
        const sameAsPrev =
          oIdx > 0 && Math.abs(sched.tOptionStarts[oIdx] - sched.tOptionStarts[oIdx - 1]) < 0.01;
        let groupEndBoundary = tThink;
        for (let k = oIdx + 1; k < optCount; k++) {
          const cand = base + sched.tOptionStarts[k];
          if (cand > tOpt + 0.01) {
            groupEndBoundary = cand;
            break;
          }
        }
        const oBuf = lookupBuf(slide?.voiceover?.options?.[oIdx]?.dataUrl);
        if (oBuf) {
          const actualStart = Math.max(tOpt, optVoiceCursor);
          const maxBound = Math.min(
            nextSlideStart - 0.03,
            Math.max(actualStart + 0.15, groupEndBoundary - 0.02)
          );
          if (actualStart < maxBound - 0.04) {
            voiceQueue.push({
              start: actualStart,
              buffer: oBuf,
              volume: 1,
              maxEnd: maxBound,
              playbackRate: voiceRate,
            });
            optVoiceCursor = Math.min(maxBound, actualStart + oBuf.duration / voiceRate + 0.04);
          }
        } else if (!sameAsPrev) {
          this.scheduleSlotEvent(
            sfxEvents,
            audio.optionEnter,
            lookupBuf(audio.optionEnter.customDataUrl),
            tOpt,
            Math.max(tOpt + 0.15, groupEndBoundary - 0.02),
            false,
            timing.suspenseDuration
          );
        }

        if (template.optionAppearSfx && template.optionAppearSfx !== 'none' && !sameAsPrev) {
          sfxEvents.push({
            kind: 'builtin',
            id: template.optionAppearSfx,
            volume: template.optionAppearSfxVolume ?? 0.45,
            when: tOpt,
            maxEnd: tOpt + Math.max(0.1, Math.min(0.85, groupEndBoundary - tOpt - 0.02)),
            urgent: false,
            suspenseDurationSec: timing.suspenseDuration,
          });
        }
      }

      const totalTicks = Math.floor(sched.thinkingDuration);
      const tickBuf = lookupBuf(audio.countdownTick.customDataUrl);
      const doubleBeat = Boolean(template.timerUrgentDoubleBeat);
      for (let sec = 0; sec < totalTicks; sec++) {
        const tTick = tThink + sec;
        const tickSecond = totalTicks - sec;
        const isUrgentSec = tickSecond <= urgentThreshold;
        const nextTickOrSus = Math.min(tTick + (doubleBeat && isUrgentSec ? 0.42 : 0.88), tSus - 0.02);
        this.scheduleSlotEvent(
          sfxEvents,
          audio.countdownTick,
          tickBuf,
          tTick,
          Math.max(tTick + 0.08, nextTickOrSus),
          isUrgentSec,
          timing.suspenseDuration
        );
        if (doubleBeat && isUrgentSec) {
          const tHalf = tTick + 0.5;
          if (tHalf < tSus - 0.08) {
            this.scheduleSlotEvent(
              sfxEvents,
              audio.countdownTick,
              tickBuf,
              tHalf,
              Math.max(tHalf + 0.08, Math.min(tHalf + 0.42, tSus - 0.02)),
              true,
              timing.suspenseDuration
            );
          }
        }
      }

      if (template.urgentTensionMode && sched.thinkingDuration >= 1.5) {
        const hbOffsets = [2.95, 2.15, 1.45, 0.85, 0.36];
        hbOffsets.forEach((beforeEnd, hbIdx) => {
          const tHb = tSus - beforeEnd;
          if (tHb >= tThink + 0.05 && tHb < tSus - 0.12) {
            sfxEvents.push({
              kind: 'builtin',
              id: 'heartbeat',
              volume: 0.38 + hbIdx * 0.07,
              when: tHb,
              maxEnd: tHb + 0.28,
              urgent: true,
              suspenseDurationSec: timing.suspenseDuration,
            });
          }
        });
      }

      const susDur = Math.max(0, timing.suspenseDuration ?? 0);
      if (susDur > 0) {
        this.scheduleSlotEvent(
          sfxEvents,
          audio.suspense,
          lookupBuf(audio.suspense.customDataUrl),
          tSus,
          Math.max(tSus + 0.15, tReveal - 0.02),
          false,
          susDur
        );
      }

      const isCliffhangerSlide = Boolean(slide?.commentBaitCliffhanger) && !isNarrative;
      const isFakeoutSlide =
        Boolean(slide?.fakeoutPlotTwist) &&
        !isCliffhangerSlide &&
        !isNarrative &&
        slide?.slideType !== 'clues' &&
        slide?.slideType !== 'elimination';
      const fakeDelay = isFakeoutSlide
        ? Math.min(0.82, Math.max(0.42, (timing.revealHoldDuration || 3) * 0.3))
        : 0;
      const effectiveRevealTime = tReveal + fakeDelay;
      if (isFakeoutSlide && tReveal < nextSlideStart - 0.6) {
        sfxEvents.push({
          kind: 'builtin',
          id: 'glitchSnap',
          volume: 0.44,
          when: tReveal,
          maxEnd: tReveal + Math.max(0.18, fakeDelay - 0.04),
          urgent: false,
          suspenseDurationSec: susDur,
        });
      }

      const revealUpperBound =
        sched.tEngagementStart !== undefined
          ? Math.min(nextSlideStart, base + sched.tEngagementStart)
          : nextSlideStart;

      const ansBuf = lookupBuf(slide?.voiceover?.answer?.dataUrl);
      const expBuf = lookupBuf(slide?.voiceover?.explanation?.dataUrl);
      if (!isCliffhangerSlide) {
        if (ansBuf) {
          voiceQueue.push({
            start: effectiveRevealTime,
            buffer: ansBuf,
            volume: 1,
            maxEnd: Math.min(totalDuration, revealUpperBound - 0.02),
            playbackRate: voiceRate,
          });
        } else {
          this.scheduleSlotEvent(
            sfxEvents,
            audio.correctReveal,
            lookupBuf(audio.correctReveal.customDataUrl),
            effectiveRevealTime,
            Math.min(totalDuration, revealUpperBound - 0.03),
            false,
            susDur
          );
        }

        if (expBuf) {
          const expStart = effectiveRevealTime + (ansBuf ? ansBuf.duration / voiceRate + 0.15 : 0.45);
          const expMaxEnd = Math.min(totalDuration, revealUpperBound - 0.02);
          if (expStart < expMaxEnd - 0.08) {
            voiceQueue.push({
              start: expStart,
              buffer: expBuf,
              volume: 1,
              maxEnd: expMaxEnd,
              playbackRate: voiceRate,
            });
          }
        } else if (
          audio.explanationReveal &&
          slide?.explanationText?.trim() &&
          template.showExplanationOnReveal !== false
        ) {
          const expSfxTime = effectiveRevealTime + 0.45;
          if (expSfxTime < revealUpperBound - 0.25) {
            this.scheduleSlotEvent(
              sfxEvents,
              audio.explanationReveal,
              lookupBuf(audio.explanationReveal.customDataUrl),
              expSfxTime,
              Math.min(totalDuration, revealUpperBound - 0.04),
              false,
              susDur
            );
          }
        }
      }

      if (sched.tEngagementStart !== undefined) {
        const engMeta = resolveSlideEngagementCta(
          slide,
          sched.slideIndex,
          activeSlides.length,
          template
        );
        const engBuf = lookupBuf(engMeta.audioClip?.dataUrl);
        const tEng = base + sched.tEngagementStart;
        const engMaxEnd = Math.min(totalDuration, nextSlideStart - 0.02);
        if (tEng < engMaxEnd - 0.08) {
          sfxEvents.push({
            kind: 'builtin',
            id: 'bellDing',
            volume: engBuf ? 0.28 : 0.42,
            when: tEng,
            maxEnd: tEng + Math.min(0.45, engMaxEnd - tEng),
            urgent: false,
            suspenseDurationSec: susDur,
          });
          if (engBuf) {
            voiceQueue.push({
              start: tEng,
              buffer: engBuf,
              volume: 1,
              maxEnd: engMaxEnd,
              playbackRate: voiceRate,
            });
          }
        }
      }
    }

    const endDur = getEndCardDuration(template, timing);
    if (endDur > 0) {
      const contentEnd = getSlidesContentDuration(activeSlides, timing, audio, template);
      const endBuf = lookupBuf(template.endCardAudio?.dataUrl);
      if (audio.endCardEnter) {
        const sfxCfg = endBuf
          ? { ...audio.endCardEnter, volume: Math.min(audio.endCardEnter.volume, 0.42) }
          : audio.endCardEnter;
        this.scheduleSlotEvent(
          sfxEvents,
          sfxCfg,
          lookupBuf(audio.endCardEnter.customDataUrl),
          contentEnd,
          Math.min(totalDuration - 0.03, contentEnd + Math.min(0.85, endDur)),
          false,
          timing.suspenseDuration
        );
      }
      if (endBuf && contentEnd < totalDuration - 0.08) {
        voiceQueue.push({
          start: contentEnd,
          buffer: endBuf,
          volume: 1,
          maxEnd: totalDuration - 0.03,
        });
      }
    }

    const activeAiSpeechRanges: Array<{ start: number; end: number }> = [];
    if (template.aiPresenter?.enabled && template.aiPresenter.mediaKey && (template.aiPresenter.volume ?? 1) > 0.01) {
      const aiBuf = await decodeAiPresenterAudioBuffer(template.aiPresenter.mediaKey, decodeCtx);
      if (aiBuf) {
        const aiWindows = getAiPresenterPlaybackWindows(activeSlides, template, timing, audio);
        for (const w of aiWindows) {
          const playDur = Math.min(w.timelineEnd - w.timelineStart, Math.max(0, aiBuf.duration - w.trimStart));
          if (playDur > 0.04) {
            aiSlices.push({
              buffer: aiBuf,
              volume: w.volume,
              trimStart: w.trimStart,
              playDur,
              timelineStart: w.timelineStart,
            });
            activeAiSpeechRanges.push({ start: w.timelineStart, end: w.timelineStart + playDur });
            if (playDur > 0.2) {
              speechIntervals.push({ start: w.timelineStart, end: w.timelineStart + playDur });
            }
          }
        }
      }
    }

    const suppressSlideVoicesForAi =
      activeAiSpeechRanges.length > 0 && template.aiPresenter?.muteOtherVoices !== false;
    const resolvedVoices = this.resolveMonophonicVoices(
      voiceQueue,
      template.autoLevelAudio !== false,
      activeAiSpeechRanges,
      suppressSlideVoicesForAi
    );
    speechIntervals.push(...resolvedVoices.speechIntervals);

    const bgCfg = audio.bgMusic;
    let bgMusic: { buffer: AudioBuffer; volume: number } | null = null;
    if (bgCfg && bgCfg.volume > 0.001) {
      let bgBuf: AudioBuffer | null = null;
      if (bgCfg.sourceType === 'custom' && bgCfg.customDataUrl) {
        bgBuf = lookupBuf(bgCfg.customDataUrl);
      } else if (bgCfg.bgPresetId && bgCfg.bgPresetId !== 'none') {
        bgBuf = await this.getOrBuildBuiltInBgBuffer(bgCfg.bgPresetId, decodeCtx);
      }
      if (bgBuf) {
        bgMusic = { buffer: bgBuf, volume: bgCfg.volume };
      }
    }

    const ambCfg = audio.ambient;
    let ambient: { buffer: AudioBuffer; volume: number; autoDuck: boolean } | null = null;
    if (ambCfg && ambCfg.volume > 0.001) {
      const ambBuf =
        ambCfg.sourceType === 'custom' && ambCfg.customDataUrl
          ? lookupBuf(ambCfg.customDataUrl)
          : ambCfg.id !== 'none'
            ? this.getOrCreateAmbientBuffer(ambCfg.id, decodeCtx)
            : null;
      if (ambBuf) {
        ambient = { buffer: ambBuf, volume: ambCfg.volume, autoDuck: ambCfg.autoDuck !== false };
      }
    }

    return {
      totalDuration,
      voices: resolvedVoices.voices,
      sfxEvents,
      aiSlices,
      speechIntervals,
      bgMusic,
      ambient,
      autoDuckMusic: timing.autoDuckMusic !== false,
      duckRatio: timing.bgMusicDuckRatio ?? 0.22,
    };
  }

  private async buildStoryOfflineMixPlan(
    decodeCtx: BaseAudioContext,
    project: QuizProject,
    totalDuration: number
  ): Promise<OfflineMixPlan> {
    const scenes = project.storyScenes ?? [];
    await this.preloadStoryAudio(project.audio, scenes, decodeCtx, project.template);
    const cache = this.getCacheForContext(decodeCtx);
    const lookupBuf = (dataUrl?: string): AudioBuffer | null => {
      if (!dataUrl) return null;
      return cache.get(this.getDataUrlKey(dataUrl)) ?? null;
    };

    const schedules = computeStoryTimeline(
      scenes,
      project.timing,
      project.storySettings,
      project.template
    );
    const voiceQueue: ScheduledVoiceItem[] = [];
    const sfxEvents: OfflineSfxEvent[] = [];

    const introDur = getIntroHookDuration(project.template, project.timing);
    if (introDur > 0 && scenes.length > 0) {
      const endBound = Math.min(totalDuration, schedules[0]?.startTime ?? introDur);
      const hookSfx = project.template.introHookSfx ?? 'whoosh';
      const hookBuf = lookupBuf(project.template.introHookAudio?.dataUrl);
      if (hookSfx && hookSfx !== 'none') {
        sfxEvents.push({
          kind: 'builtin',
          id: hookSfx,
          volume: hookBuf ? 0.4 : 0.65,
          when: 0,
          maxEnd: Math.min(0.32, Math.max(0.15, endBound - 0.02)),
          urgent: false,
          suspenseDurationSec: 1.6,
        });
      }
      if (hookBuf) {
        voiceQueue.push({
          start: 0,
          buffer: hookBuf,
          volume: 1,
          maxEnd: endBound - 0.02,
        });
      }
    }

    for (let sIdx = 0; sIdx < schedules.length; sIdx++) {
      const sched = schedules[sIdx];
      const scene = scenes[sIdx];
      const nextSceneStart =
        sIdx < schedules.length - 1 ? schedules[sIdx + 1].startTime : totalDuration;

      if (sIdx > 0) {
        sfxEvents.push({
          kind: 'builtin',
          id: 'whoosh',
          volume: 0.32,
          when: Math.max(0, sched.startTime),
          maxEnd: Math.max(0, sched.startTime) + 0.28,
          urgent: false,
          suspenseDurationSec: 1.0,
        });
      }

      for (let lIdx = 0; lIdx < sched.lines.length; lIdx++) {
        const ls = sched.lines[lIdx];
        const line = scene.lines[lIdx];
        const vBuf = lookupBuf(line?.voiceClip?.dataUrl);
        if (vBuf) {
          const nextLineStart =
            lIdx < sched.lines.length - 1 ? sched.lines[lIdx + 1].startTime : nextSceneStart;
          voiceQueue.push({
            start: ls.startTime,
            buffer: vBuf,
            volume: 1,
            maxEnd: Math.min(totalDuration, nextLineStart - 0.02),
          });
        }
      }
    }

    const resolvedVoices = this.resolveMonophonicVoices(
      voiceQueue,
      project.template.autoLevelAudio !== false
    );

    const bgCfg = project.audio.bgMusic;
    let bgMusic: { buffer: AudioBuffer; volume: number } | null = null;
    if (bgCfg && bgCfg.volume > 0.001) {
      let bgBuf: AudioBuffer | null = null;
      if (bgCfg.sourceType === 'custom' && bgCfg.customDataUrl) {
        bgBuf = lookupBuf(bgCfg.customDataUrl);
      } else if (bgCfg.bgPresetId && bgCfg.bgPresetId !== 'none') {
        bgBuf = await this.getOrBuildBuiltInBgBuffer(bgCfg.bgPresetId, decodeCtx);
      }
      if (bgBuf) {
        bgMusic = { buffer: bgBuf, volume: bgCfg.volume };
      }
    }

    const ambCfg = project.audio.ambient;
    let ambient: { buffer: AudioBuffer; volume: number; autoDuck: boolean } | null = null;
    if (ambCfg && ambCfg.volume > 0.001) {
      const ambBuf =
        ambCfg.sourceType === 'custom' && ambCfg.customDataUrl
          ? lookupBuf(ambCfg.customDataUrl)
          : ambCfg.id !== 'none'
            ? this.getOrCreateAmbientBuffer(ambCfg.id, decodeCtx)
            : null;
      if (ambBuf) {
        ambient = { buffer: ambBuf, volume: ambCfg.volume, autoDuck: ambCfg.autoDuck !== false };
      }
    }

    return {
      totalDuration,
      voices: resolvedVoices.voices,
      sfxEvents,
      aiSlices: [],
      speechIntervals: resolvedVoices.speechIntervals,
      bgMusic,
      ambient,
      autoDuckMusic: project.timing.autoDuckMusic !== false,
      duckRatio: project.timing.bgMusicDuckRatio ?? 0.24,
    };
  }

  private async renderOfflinePlanWindow(
    plan: OfflineMixPlan,
    sr: number,
    windowOrigin: number,
    windowEnd: number,
    totalSamples: number,
    timeoutMs: number
  ): Promise<AudioBuffer | null> {
    let offline: OfflineAudioContext;
    try {
      offline = new OfflineAudioContext(2, totalSamples, sr);
    } catch {
      return null;
    }

    try {
      const limiter = offline.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-3, 0);
      limiter.knee.setValueAtTime(6, 0);
      limiter.ratio.setValueAtTime(8, 0);
      limiter.attack.setValueAtTime(0.003, 0);
      limiter.release.setValueAtTime(0.12, 0);
      limiter.connect(offline.destination);

      const windowDur = windowEnd - windowOrigin;
      const totalDuration = plan.totalDuration;

      for (const s of plan.aiSlices) {
        const sEnd = s.timelineStart + s.playDur;
        if (sEnd <= windowOrigin + 0.02 || s.timelineStart >= windowEnd - 0.02) continue;
        if (s.timelineStart >= windowOrigin) {
          const localDur = Math.min(s.playDur, windowEnd - s.timelineStart);
          this.playBufferSlice(
            s.buffer,
            s.volume,
            s.trimStart,
            localDur,
            limiter,
            offline,
            s.timelineStart - windowOrigin,
            'aiPresenter'
          );
        } else {
          const elapsedBefore = windowOrigin - s.timelineStart;
          const localDur = Math.min(s.playDur - elapsedBefore, windowDur);
          this.playBufferSlice(
            s.buffer,
            s.volume,
            s.trimStart + elapsedBefore,
            localDur,
            limiter,
            offline,
            0,
            'aiPresenter'
          );
        }
      }

      for (const v of plan.voices) {
        if (v.end <= windowOrigin + 0.015 || v.start >= windowEnd - 0.015) continue;
        const rate = v.playbackRate || 1;
        const naturalEnd = v.start + v.buffer.duration / rate;
        const isTruncatedBeforeNaturalEnd = v.end < naturalEnd - 0.01 && v.end <= windowEnd;
        const localStart = v.start >= windowOrigin ? v.start - windowOrigin : 0;
        const offsetBuf = v.start >= windowOrigin ? 0 : Math.max(0, (windowOrigin - v.start) * rate);
        const localEnd = Math.min(windowDur, v.end - windowOrigin);
        if (localEnd <= localStart + 0.015 || offsetBuf >= v.buffer.duration - 0.015) continue;

        try {
          const src = offline.createBufferSource();
          src.buffer = v.buffer;
          if (Math.abs(rate - 1) > 0.005) {
            src.playbackRate.setValueAtTime(rate, localStart);
          }
          const vol = v.volume * v.rmsGain;
          const gain = offline.createGain();
          gain.gain.setValueAtTime(vol, localStart);
          if (isTruncatedBeforeNaturalEnd) {
            const fadeDur = Math.min(0.035, (localEnd - localStart) * 0.4);
            const fadeStart = Math.max(localStart, localEnd - fadeDur);
            gain.gain.setValueAtTime(vol, fadeStart);
            gain.gain.linearRampToValueAtTime(0.0001, localEnd);
          }
          src.connect(gain);
          gain.connect(limiter);
          if (offsetBuf > 0) {
            src.start(localStart, offsetBuf);
          } else {
            src.start(localStart);
          }
          src.stop(localEnd + 0.005);
        } catch {
          // ignore invalid segment window
        }
      }

      for (const ev of plan.sfxEvents) {
        if (ev.maxEnd <= windowOrigin + 0.015 || ev.when >= windowEnd - 0.015) continue;
        if (ev.kind === 'buffer') {
          if (ev.when >= windowOrigin) {
            this.scheduleBufferWithEnvelope(
              offline,
              ev.buffer,
              ev.volume,
              limiter,
              ev.when - windowOrigin,
              Math.min(windowDur, ev.maxEnd - windowOrigin)
            );
          } else {
            const offsetBuf = windowOrigin - ev.when;
            if (offsetBuf < ev.buffer.duration - 0.02) {
              this.playBufferSlice(
                ev.buffer,
                ev.volume,
                offsetBuf,
                Math.min(windowDur, ev.maxEnd - windowOrigin),
                limiter,
                offline,
                0
              );
            }
          }
        } else if (ev.when >= windowOrigin) {
          this.playBuiltInSfx(
            ev.id,
            ev.volume,
            offline,
            limiter,
            ev.when - windowOrigin,
            ev.urgent,
            ev.suspenseDurationSec,
            Math.max(0.06, Math.min(windowEnd, ev.maxEnd) - ev.when)
          );
        }
      }

      let hasBg = false;
      let bgGainNode: GainNode | null = null;
      const bgFadeInEnd = Math.min(0.22, totalDuration * 0.2);
      if (plan.bgMusic && plan.bgMusic.volume > 0.001) {
        hasBg = true;
        const bgSrc = offline.createBufferSource();
        bgSrc.buffer = plan.bgMusic.buffer;
        bgSrc.loop = true;

        const bgGain = offline.createGain();
        bgGainNode = bgGain;
        const baseVol = plan.bgMusic.volume;
        if (windowOrigin === 0) {
          bgGain.gain.setValueAtTime(0.0001, 0);
          bgGain.gain.linearRampToValueAtTime(baseVol, bgFadeInEnd);
        } else {
          bgGain.gain.setValueAtTime(baseVol, 0);
        }
        bgSrc.connect(bgGain);
        bgGain.connect(limiter);
        this.bgNodes.set(offline, { gain: bgGain, baseVolume: baseVol });

        const phaseOffset =
          windowOrigin > 0 && plan.bgMusic.buffer.duration > 0
            ? windowOrigin % plan.bgMusic.buffer.duration
            : 0;
        bgSrc.start(0, phaseOffset);
        bgSrc.stop(Math.max(0.05, windowDur + 0.08));
      }

      let hasAmbient = false;
      let ambGainNode: GainNode | null = null;
      const ambFadeInEnd = Math.min(0.25, totalDuration * 0.22);
      if (plan.ambient && plan.ambient.volume > 0.001) {
        hasAmbient = true;
        const ambSrc = offline.createBufferSource();
        ambSrc.buffer = plan.ambient.buffer;
        ambSrc.loop = true;

        const ambGain = offline.createGain();
        ambGainNode = ambGain;
        const baseVol = plan.ambient.volume;
        if (windowOrigin === 0) {
          ambGain.gain.setValueAtTime(0.0001, 0);
          ambGain.gain.linearRampToValueAtTime(baseVol, ambFadeInEnd);
        } else {
          ambGain.gain.setValueAtTime(baseVol, 0);
        }
        ambSrc.connect(ambGain);
        ambGain.connect(limiter);
        this.ambientNodes.set(offline, {
          gain: ambGain,
          baseVolume: baseVol,
          autoDuck: plan.ambient.autoDuck,
        });

        const phaseOffset =
          windowOrigin > 0 && plan.ambient.buffer.duration > 0
            ? windowOrigin % plan.ambient.buffer.duration
            : 0;
        ambSrc.start(0, phaseOffset);
        ambSrc.stop(Math.max(0.05, windowDur + 0.08));
      }

      const tailStartGlobal = Math.max(ambFadeInEnd + 0.08, totalDuration - 0.5);
      if (
        (hasBg || hasAmbient) &&
        plan.autoDuckMusic &&
        plan.speechIntervals.length > 0 &&
        totalDuration > 0.7
      ) {
        const localIntervals = plan.speechIntervals
          .filter((iv) => iv.end > windowOrigin - 0.15 && iv.start < windowEnd + 0.15)
          .map((iv) => ({
            start: Math.max(0, iv.start - windowOrigin),
            end: Math.min(windowDur, iv.end - windowOrigin),
          }));
        const minDuckLocal = windowOrigin === 0 ? ambFadeInEnd + 0.02 : 0;
        const maxDuckLocal =
          windowEnd >= tailStartGlobal ? Math.max(0, tailStartGlobal - windowOrigin - 0.03) : windowDur;
        if (localIntervals.length > 0 && maxDuckLocal > minDuckLocal + 0.1) {
          this.scheduleBgDuckIntervals(
            offline,
            localIntervals,
            0,
            plan.duckRatio,
            maxDuckLocal,
            minDuckLocal
          );
        }
      }

      if (windowEnd >= tailStartGlobal) {
        const localTailStart = Math.max(0, tailStartGlobal - windowOrigin);
        const localTailEnd = Math.max(localTailStart + 0.04, totalDuration - windowOrigin + 0.05);
        if (bgGainNode && plan.bgMusic && plan.bgMusic.volume > 0.001) {
          try {
            bgGainNode.gain.setValueAtTime(plan.bgMusic.volume, localTailStart);
            bgGainNode.gain.linearRampToValueAtTime(0.0001, localTailEnd);
          } catch {
            // ignore
          }
        }
        if (ambGainNode && plan.ambient && plan.ambient.volume > 0.001) {
          try {
            ambGainNode.gain.setValueAtTime(plan.ambient.volume, localTailStart);
            ambGainNode.gain.linearRampToValueAtTime(0.0001, localTailEnd);
          } catch {
            // ignore
          }
        }
      }

      let renderTimerId = 0;
      const renderTimeout = new Promise<AudioBuffer | null>((resolve) => {
        renderTimerId = window.setTimeout(() => resolve(null), timeoutMs);
      });
      try {
        return await Promise.race([
          offline.startRendering().catch(() => null),
          renderTimeout,
        ]);
      } finally {
        window.clearTimeout(renderTimerId);
      }
    } finally {
      this.releaseContextResources(offline);
    }
  }

  private async renderOfflineMixPlanAdaptive(
    sampleRate: number,
    totalDuration: number,
    buildPlan: (decodeCtx: BaseAudioContext) => Promise<OfflineMixPlan>
  ): Promise<RenderedExportAudio | null> {
    if (typeof OfflineAudioContext === 'undefined') {
      return null;
    }

    const candidateRates =
      totalDuration > 180
        ? Array.from(new Set([sampleRate, 24000, 44100, 16000]))
        : Array.from(new Set([sampleRate, 44100, 32000, 24000]));
    const SEGMENT_SECONDS = 60;
    const PREROLL_SECONDS = 2.5;
    const preferSegmentedDirectly = totalDuration > 150;

    for (const sr of candidateRates) {
      let decodeCtx: OfflineAudioContext | null = null;
      try {
        decodeCtx = new OfflineAudioContext(2, Math.min(256, sr), sr);
      } catch {
        decodeCtx = null;
      }
      if (!decodeCtx) continue;

      try {
        const plan = await buildPlan(decodeCtx);
        const totalSamples = Math.ceil((totalDuration + 0.15) * sr);

        // 1. Short/medium videos: attempt single-pass offline mixdown first
        if (!preferSegmentedDirectly) {
          const singleTimeoutMs = Math.max(20_000, Math.min(90_000, Math.round(totalDuration * 260)));
          const singleBuf = await this.renderOfflinePlanWindow(
            plan,
            sr,
            0,
            totalDuration + 0.15,
            totalSamples,
            singleTimeoutMs
          );
          if (singleBuf) {
            return { buffer: singleBuf, speechIntervals: plan.speechIntervals };
          }
        }

        // 2. Long videos (or single-pass OOM/timeout fallback): 60s segmented mixdown with 2.5s pre-roll
        let outL: Float32Array;
        let outR: Float32Array;
        try {
          outL = new Float32Array(totalSamples);
          outR = new Float32Array(totalSamples);
        } catch {
          // RAM exhausted even for output Float32Arrays at this sample rate -> try lower sample rate
          continue;
        }

        const segSamplesTarget = Math.max(sr, Math.round(SEGMENT_SECONDS * sr));
        const preRollSamplesTarget = Math.round(PREROLL_SECONDS * sr);
        let segFailed = false;

        for (let segStartSample = 0; segStartSample < totalSamples; segStartSample += segSamplesTarget) {
          const segEndSample = Math.min(totalSamples, segStartSample + segSamplesTarget);
          const segSamples = segEndSample - segStartSample;
          const preRollSamples = Math.min(segStartSample, preRollSamplesTarget);
          const windowOriginSample = segStartSample - preRollSamples;
          const windowOrigin = windowOriginSample / sr;
          const windowEnd = segEndSample / sr;
          const windowSamples = preRollSamples + segSamples;

          const segBuf = await this.renderOfflinePlanWindow(
            plan,
            sr,
            windowOrigin,
            windowEnd,
            windowSamples,
            30_000
          );
          if (!segBuf) {
            segFailed = true;
            break;
          }

          const ch0 = segBuf.getChannelData(0);
          const ch1 = segBuf.numberOfChannels > 1 ? segBuf.getChannelData(1) : ch0;
          const copyLen = Math.min(segSamples, Math.max(0, ch0.length - preRollSamples));
          if (copyLen > 0) {
            outL.set(ch0.subarray(preRollSamples, preRollSamples + copyLen), segStartSample);
            outR.set(ch1.subarray(preRollSamples, preRollSamples + copyLen), segStartSample);
          }
        }

        if (!segFailed) {
          return {
            buffer: this.createAudioBufferLike([outL, outR], sr),
            speechIntervals: plan.speechIntervals,
          };
        }
      } catch {
        // try next lower candidate sample rate
      } finally {
        this.releaseContextResources(decodeCtx);
      }
    }

    return null;
  }

  /**
   * Sample-accurate offline mixdown for video export.
   * Automatically uses memory-safe 60s segmented rendering on long videos (>2.5 min)
   * or when constrained browsers fail a monolithic OfflineAudioContext render.
   */
  public async renderOfflineExportMix(
    slides: QuestionSlide[],
    template: TemplateSettings,
    timing: TimingSettings,
    audio: AudioSettings,
    sampleRate = 48000
  ): Promise<RenderedExportAudio | null> {
    if (typeof OfflineAudioContext === 'undefined') {
      return null;
    }
    const activeSlides = getActiveExportSlides(slides);
    if (activeSlides.length === 0) {
      return null;
    }
    const totalDuration = Math.max(0.5, getTotalDuration(activeSlides, timing, audio, template));
    return await this.renderOfflineMixPlanAdaptive(sampleRate, totalDuration, (decodeCtx) =>
      this.buildQuizOfflineMixPlan(decodeCtx, activeSlides, template, timing, audio, totalDuration)
    );
  }

  public async preloadStoryAudio(
    audio: AudioSettings,
    scenes: StoryScene[] = [],
    targetCtx?: BaseAudioContext,
    template?: TemplateSettings
  ): Promise<void> {
    const uniqueUrls = new Map<string, string>();
    const enqueueUrl = (url?: string) => {
      if (!url) return;
      const key = this.getDataUrlKey(url);
      if (!uniqueUrls.has(key)) {
        uniqueUrls.set(key, url);
      }
    };
    if (audio.bgMusic?.sourceType === 'custom' && audio.bgMusic.customDataUrl) {
      enqueueUrl(audio.bgMusic.customDataUrl);
    }
    if (audio.ambient?.sourceType === 'custom' && audio.ambient.customDataUrl) {
      enqueueUrl(audio.ambient.customDataUrl);
    }
    enqueueUrl(template?.introHookAudio?.dataUrl);
    for (const sc of scenes) {
      for (const ln of sc.lines || []) {
        enqueueUrl(ln.voiceClip?.dataUrl);
      }
    }
    await this.runWithConcurrency(Array.from(uniqueUrls.values()), 6, async (url) => {
      await this.decodeDataUrl(url, targetCtx);
    });
  }

  public async syncStoryAudioDurations(
    project: QuizProject,
    targetCtx?: BaseAudioContext
  ): Promise<QuizProject> {
    const scenes = project.storyScenes ?? [];
    await this.preloadStoryAudio(project.audio, scenes, targetCtx, project.template);

    const syncClip = (clip?: SlideAudioClip): SlideAudioClip | undefined => {
      if (!clip?.dataUrl) return clip;
      const exact = this.getExactDuration(clip.dataUrl, clip.duration);
      return Math.abs(exact - clip.duration) > 0.01 ? { ...clip, duration: exact } : clip;
    };

    const nextScenes: StoryScene[] = scenes.map((sc) => ({
      ...sc,
      lines: (sc.lines || []).map((ln) =>
        ln.voiceClip?.dataUrl ? { ...ln, voiceClip: syncClip(ln.voiceClip) } : ln
      ),
    }));

    const nextTemplate = project.template.introHookAudio?.dataUrl
      ? { ...project.template, introHookAudio: syncClip(project.template.introHookAudio) }
      : project.template;

    const bgCfg = project.audio.bgMusic;
    const bgExact =
      bgCfg.sourceType === 'custom' && bgCfg.customDataUrl
        ? this.getExactDuration(bgCfg.customDataUrl, bgCfg.duration ?? 0)
        : 0;
    const nextAudio: AudioSettings =
      bgExact > 0
        ? { ...project.audio, bgMusic: { ...bgCfg, duration: bgExact } }
        : project.audio;

    return {
      ...project,
      storyScenes: nextScenes,
      template: nextTemplate,
      audio: nextAudio,
    };
  }

  public async renderOfflineStoryExportMix(
    project: QuizProject,
    sampleRate = 48000
  ): Promise<RenderedExportAudio | null> {
    if (typeof OfflineAudioContext === 'undefined') {
      return null;
    }
    const scenes = project.storyScenes ?? [];
    const totalDuration = Math.max(
      0.5,
      getStoryTotalDuration(scenes, project.timing, project.storySettings, project.template)
    );
    return await this.renderOfflineMixPlanAdaptive(sampleRate, totalDuration, (decodeCtx) =>
      this.buildStoryOfflineMixPlan(decodeCtx, project, totalDuration)
    );
  }
}

export function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(wavBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

export const soundEngine = new SoundEngine();
