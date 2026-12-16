import {
  StreamTarget as Mp4StreamTarget,
  Muxer as Mp4Muxer,
} from 'mp4-muxer';
import {
  StreamTarget as WebmStreamTarget,
  Muxer as WebmMuxer,
} from 'webm-muxer';
import { encodeAudioBufferToWavBlob, soundEngine } from '../audio/soundEngine';
import {
  AudioSettings,
  QuestionSlide,
  QuizProject,
  TemplateSettings,
  TimingSettings,
  computeProjectTimeline,
  computeStoryTimeline,
  getActiveExportSlides,
  getCanvasDimensions,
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
  TimelineSoundEvent,
  clearRendererCaches,
  ensureQuizFontsLoaded,
  preloadTemplateBackground,
  preloadTimerVideo,
  pruneRendererCaches,
  renderQuizFrame,
  seekTemplateBgVideoForExportFrame,
} from './quizRenderer';
import { preloadStoryAssets, renderStoryFrame } from './storyRenderer';
import {
  DimensionsPlan,
  ExportQualityTier,
  MimeCandidate,
  getPreferredMediaRecorderMimeTypes,
  probeExportCapabilities,
  resolveExportDimensionPlans,
} from './exportCapabilities';
import {
  isTimeCoveredByAiPresenterAudio,
  pauseAllCachedAiPresenterVideos,
  preloadAiPresenterMedia,
  prepareAiPresenterPlaybackAt,
  seekAiPresenterVideoForExportFrame,
  syncAiPresenterPreviewVideo,
} from './aiPresenterMedia';
import {
  prepareClawatarForExport,
  restoreClawatarPreviewSize,
  setClawatarExportMode,
  stepClawatarAtGlobalTime,
} from './presenterRenderer';
import {
  beginBackgroundTask,
  createWorkerTicker,
  endBackgroundTask,
  unthrottledSleepMs,
  updateBackgroundTaskProgress,
} from '../services/backgroundKeepAlive';
import { exportSessionManager } from './exportSession';

export type ExportFormatPreference = 'auto' | 'webm' | 'mp4';
export type ExportResolutionPreference = 'auto' | '720p' | '1080p';

export interface ExportVideoOptions {
  formatPreference?: ExportFormatPreference;
  resolutionPreference?: ExportResolutionPreference;
  qualityTier?: ExportQualityTier;
  includeAudio?: boolean;
  getPreviewCanvas?: () => HTMLCanvasElement | null;
}

export interface ExportProgress {
  progress: number;
  currentTime: number;
  totalDuration: number;
  statusText: string;
  stage?: 'preparing' | 'rendering' | 'finalizing';
  engineLabel?: string;
  fallbackNotice?: string;
}

export interface ExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  engine: 'webcodecs' | 'mediarecorder';
  engineLabel: string;
  codecLabel: string;
  width: number;
  height: number;
  fps: number;
  qualityTier: ExportQualityTier;
  hasAudio: boolean;
  usedFallback: boolean;
  fallbackReason?: string;
  durationSec: number;
}

interface ScheduledTimelineAudio {
  time: number;
  maxDuration?: number;
  event: TimelineSoundEvent;
}

interface ScheduledStoryAudio {
  time: number;
  maxDuration?: number;
  type: 'introHook' | 'sceneEnter' | 'dialogueLine';
  sceneIndex: number;
  lineIndex?: number;
}

const DEFAULT_EXPORT_FPS = 30;
const OPUS_VALID_RATES = [48000, 24000, 16000, 12000, 8000] as const;

function sleepMs(ms: number): Promise<void> {
  return unthrottledSleepMs(ms);
}

function yieldToMainFast(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise<void>((resolve) => {
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          ch.port1.close();
          ch.port2.close();
          resolve();
        };
        ch.port2.postMessage(null);
      } catch {
        void sleepMs(0).then(resolve);
      }
    });
  }
  return sleepMs(0);
}

function drawScaledPreview(
  sourceCanvas: HTMLCanvasElement,
  previewCanvas?: HTMLCanvasElement | null
): void {
  if (!previewCanvas || !previewCanvas.isConnected) return;
  const pCtx = previewCanvas.getContext('2d');
  if (!pCtx) return;
  try {
    pCtx.drawImage(sourceCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
  } catch {
    // ignore preview blit errors
  }
}

function releaseCanvas(canvas: HTMLCanvasElement | null | undefined, removeFromDom = false): void {
  if (!canvas) return;
  try {
    if (removeFromDom && canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
  } catch {
    // ignore DOM removal issues
  }
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // ignore canvas resize issues
  }
}

const MUXER_PAGE_BYTES = 4 * 1024 * 1024;

class PagedStreamBuffer {
  private pages: Array<Uint8Array<ArrayBuffer>> = [];
  private totalLength = 0;

  writeAt(data: Uint8Array, position: number): void {
    if (data.byteLength === 0) return;
    let srcOffset = 0;
    let destPos = position;
    while (srcOffset < data.byteLength) {
      const pageIdx = Math.floor(destPos / MUXER_PAGE_BYTES);
      const pageOffset = destPos % MUXER_PAGE_BYTES;
      while (this.pages.length <= pageIdx) {
        this.pages.push(new Uint8Array(MUXER_PAGE_BYTES));
      }
      const copyLen = Math.min(data.byteLength - srcOffset, MUXER_PAGE_BYTES - pageOffset);
      this.pages[pageIdx].set(data.subarray(srcOffset, srcOffset + copyLen), pageOffset);
      srcOffset += copyLen;
      destPos += copyLen;
    }
    if (destPos > this.totalLength) {
      this.totalLength = destPos;
    }
  }

  toBlob(mimeType: string): Blob {
    if (this.totalLength <= 0 || this.pages.length === 0) {
      return new Blob([], { type: mimeType });
    }
    const lastPageIdx = Math.floor((this.totalLength - 1) / MUXER_PAGE_BYTES);
    const lastPageUsed = this.totalLength - lastPageIdx * MUXER_PAGE_BYTES;
    const parts: BlobPart[] = [];
    for (let i = 0; i <= lastPageIdx; i++) {
      const page = this.pages[i];
      if (!page) {
        parts.push(new Uint8Array(i === lastPageIdx ? lastPageUsed : MUXER_PAGE_BYTES));
      } else if (i === lastPageIdx && lastPageUsed < MUXER_PAGE_BYTES) {
        parts.push(page.subarray(0, lastPageUsed) as Uint8Array<ArrayBuffer>);
      } else {
        parts.push(page);
      }
    }
    return new Blob(parts, { type: mimeType });
  }

  clear(): void {
    this.pages.length = 0;
    this.totalLength = 0;
  }
}

function scheduleMasterBufferPlayback(
  ctx: AudioContext,
  masterAudioBuffer: AudioBuffer,
  audioDest: MediaStreamAudioDestinationNode,
  audioStartTime: number
): AudioBufferSourceNode[] {
  const startedSources: AudioBufferSourceNode[] = [];
  const isNativeAudioBuffer =
    typeof AudioBuffer === 'undefined' || masterAudioBuffer instanceof AudioBuffer;

  if (isNativeAudioBuffer) {
    try {
      const src = ctx.createBufferSource();
      src.buffer = masterAudioBuffer;
      src.connect(audioDest);
      src.start(audioStartTime);
      startedSources.push(src);
      return startedSources;
    } catch {
      // Fall through to chunked native buffer upload below
    }
  }

  const sr = masterAudioBuffer.sampleRate;
  const chCount = Math.min(2, Math.max(1, masterAudioBuffer.numberOfChannels));
  const totalLen = masterAudioBuffer.length;
  const sliceFrames = Math.max(sr, 60 * sr);

  for (let offset = 0; offset < totalLen; offset += sliceFrames) {
    const count = Math.min(sliceFrames, totalLen - offset);
    try {
      const sliceBuf = ctx.createBuffer(chCount, count, sr);
      for (let ch = 0; ch < chCount; ch++) {
        const srcData = masterAudioBuffer.getChannelData(ch).subarray(offset, offset + count);
        sliceBuf.getChannelData(ch).set(srcData);
      }
      const src = ctx.createBufferSource();
      src.buffer = sliceBuf;
      src.connect(audioDest);
      src.start(audioStartTime + offset / sr);
      startedSources.push(src);
    } catch {
      break;
    }
  }
  return startedSources;
}

async function resampleAudioBuffer(
  source: AudioBuffer,
  targetSampleRate: number
): Promise<AudioBuffer> {
  if (source.sampleRate === targetSampleRate) {
    return source;
  }
  const channels = Math.min(2, Math.max(1, source.numberOfChannels));
  const targetLength = Math.max(1, Math.ceil((source.length / source.sampleRate) * targetSampleRate));

  const isNativeAudioBuffer =
    typeof AudioBuffer === 'undefined' || source instanceof AudioBuffer;
  if (typeof OfflineAudioContext !== 'undefined' && isNativeAudioBuffer && targetLength <= 48000 * 180) {
    try {
      const offline = new OfflineAudioContext(channels, targetLength, targetSampleRate);
      const bufferSrc = offline.createBufferSource();
      bufferSrc.buffer = source;
      bufferSrc.connect(offline.destination);
      bufferSrc.start(0);
      return await offline.startRendering();
    } catch {
      // fall back to linear resampling below
    }
  }

  const ratio = source.sampleRate / targetSampleRate;
  const outChannels: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = new Float32Array(targetLength);
    for (let i = 0; i < targetLength; i++) {
      const srcPos = i * ratio;
      const idx = Math.floor(srcPos);
      const frac = srcPos - idx;
      const s0 = srcData[Math.min(idx, srcData.length - 1)] ?? 0;
      const s1 = srcData[Math.min(idx + 1, srcData.length - 1)] ?? s0;
      dstData[i] = s0 + (s1 - s0) * frac;
    }
    outChannels.push(dstData);
  }

  return {
    sampleRate: targetSampleRate,
    length: targetLength,
    duration: targetLength / targetSampleRate,
    numberOfChannels: channels,
    getChannelData: (channel: number) => outChannels[Math.min(channel, outChannels.length - 1)],
    copyFromChannel: (destination: Float32Array, channelNumber: number, bufferOffset = 0) => {
      const ch = outChannels[Math.min(channelNumber, outChannels.length - 1)];
      destination.set(ch.subarray(bufferOffset, bufferOffset + destination.length));
    },
    copyToChannel: (srcArr: Float32Array, channelNumber: number, bufferOffset = 0) => {
      const ch = outChannels[Math.min(channelNumber, outChannels.length - 1)];
      ch.set(srcArr, bufferOffset);
    },
  } as unknown as AudioBuffer;
}

function buildScheduledAudioPlan(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template: TemplateSettings,
  totalDuration: number
): {
  events: ScheduledTimelineAudio[];
  speechIntervals: Array<{ start: number; end: number }>;
} {
  const events: ScheduledTimelineAudio[] = [];
  const speechIntervals: Array<{ start: number; end: number }> = [];

  const schedules = computeProjectTimeline(slides, timing, audio, template);
  const voiceRate = getVoiceSpeedRate(timing);
  const introDur = getIntroHookDuration(template, timing);
  const hasInstantHookSfx = Boolean(
    !template?.hiddenLayers?.introHook &&
      template?.showIntroHook &&
      template?.introHookStyle === 'instantViral'
  );
  if ((introDur > 0 || hasInstantHookSfx) && slides.length > 0) {
    const firstSlideStart = schedules[0]?.startTime ?? introDur;
    const introBound = hasInstantHookSfx
      ? Math.min(totalDuration, 1.8)
      : Math.max(0.15, firstSlideStart - 0.02);
    events.push({
      time: 0,
      maxDuration: introBound,
      event: { type: 'introHook', slideIndex: 0 },
    });
    if (template.introHookAudio?.dataUrl && (template.introHookAudio.duration ?? 0) > 0.2) {
      speechIntervals.push({
        start: 0,
        end: Math.min(introBound, template.introHookAudio.duration),
      });
    }
  }

  const urgentThreshold = Math.max(1, Math.min(10, template?.timerUrgentThreshold ?? 3));

  for (let idx = 0; idx < schedules.length; idx++) {
    const sched = schedules[idx];
    const sIdx = sched.slideIndex;
    const slide = slides[sIdx];
    const base = sched.startTime;
    const nextSlideStart =
      idx < schedules.length - 1 ? schedules[idx + 1].startTime : totalDuration;

    const tQ = base + sched.tQuestionStart;
    const opt0Time = base + sched.tOptionStarts[0];
    const tThink = base + sched.tThinkingStart;
    const tSus = base + sched.tSuspenseStart;
    const tReveal = base + sched.tRevealStart;
    const isNarrative = isNarrativeSlideType(slide?.slideType);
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
      Boolean(slide?.voiceover?.options?.[oi]?.dataUrl)
    );

    if (idx > 0) {
      events.push({
        time: base,
        maxDuration: Math.max(0.15, Math.min(0.45, nextSlideStart - base - 0.02)),
        event: { type: 'slideTransition', slideIndex: sIdx },
      });
    }

    const hasDialogueOptVoice = slide?.slideType === 'dialogue' && hasAnyOptVoice;
    const qBound = isNarrative
      ? hasDialogueOptVoice
        ? Math.max(0.15, opt0Time - tQ - 0.02)
        : Math.max(0.25, nextSlideStart - tQ - 0.03)
      : hasAnyOptVoice
        ? Math.max(0.15, opt0Time - tQ - 0.02)
        : Math.max(0.15, tThink - tQ - 0.03);
    events.push({
      time: tQ,
      maxDuration: isNarrative
        ? qBound
        : slide?.voiceover?.question?.dataUrl
          ? Math.min(nextSlideStart - tQ - 0.02, qBound)
          : Math.max(0.15, opt0Time - tQ - 0.02),
      event: { type: 'questionEnter', slideIndex: sIdx },
    });
    const qVoiceScaled = (slide?.voiceover?.question?.duration ?? 0) / voiceRate;
    if (slide?.voiceover?.question?.dataUrl && qVoiceScaled > 0.2) {
      speechIntervals.push({
        start: tQ,
        end: tQ + Math.min(qVoiceScaled, qBound),
      });
    }

    if (isNarrative) {
      let dialCursor = opt0Time;
      if (slide?.slideType !== 'quoteCard') {
        const itemsCount = Math.max(
          0,
          Math.min(4, (slide.options || []).filter((o) => o && o.trim()).length)
        );
        for (let bIdx = 0; bIdx < itemsCount; bIdx++) {
          const tBeat =
            slide?.slideType === 'dialogue'
              ? Math.max(dialCursor, base + (sched.tOptionStarts[bIdx] ?? bIdx * 0.75))
              : base + (sched.tOptionStarts[bIdx] ?? bIdx * 0.75);
          const nextBoundary =
            bIdx < itemsCount - 1
              ? Math.max(tBeat + 0.2, base + (sched.tOptionStarts[bIdx + 1] ?? nextSlideStart))
              : nextSlideStart;
          const oClip = slide?.slideType === 'dialogue' ? slide?.voiceover?.options?.[bIdx] : undefined;
          if (oClip?.dataUrl) {
            const maxDur = Math.max(0.15, Math.min(nextBoundary - tBeat - 0.02, nextSlideStart - tBeat - 0.02));
            if (tBeat < nextSlideStart - 0.08) {
              events.push({
                time: tBeat,
                maxDuration: maxDur,
                event: { type: 'optionEnter', slideIndex: sIdx, optionIndex: bIdx },
              });
              const clipDur = (oClip.duration > 0.05 ? oClip.duration : 1.0) / voiceRate;
              speechIntervals.push({
                start: tBeat,
                end: tBeat + Math.min(clipDur, maxDur),
              });
              dialCursor = Math.min(nextSlideStart - 0.02, tBeat + Math.min(clipDur, maxDur) + 0.04);
            }
          } else if (tBeat < nextSlideStart - 0.1) {
            events.push({
              time: tBeat,
              maxDuration: Math.max(0.12, Math.min(0.35, nextSlideStart - tBeat - 0.02)),
              event: { type: 'narrativeBeat', slideIndex: sIdx, optionIndex: bIdx },
            });
          }
        }
      }
      if (slide?.slideType === 'dialogue' && slide?.voiceover?.explanation?.dataUrl) {
        const expStart = Math.max(dialCursor, tQ + 0.3);
        const expMaxDur = Math.max(0.15, nextSlideStart - expStart - 0.02);
        if (expStart < nextSlideStart - 0.15) {
          events.push({
            time: expStart,
            maxDuration: expMaxDur,
            event: { type: 'explanationReveal', slideIndex: sIdx },
          });
          const expDur = (slide.voiceover.explanation.duration > 0.05 ? slide.voiceover.explanation.duration : 1.0) / voiceRate;
          if (expDur > 0.2) {
            speechIntervals.push({
              start: expStart,
              end: expStart + Math.min(expDur, expMaxDur),
            });
          }
        }
      }
      if (sched.tEngagementStart !== undefined) {
        const engMeta = resolveSlideEngagementCta(slide, sIdx, slides.length, template);
        const tEng = base + sched.tEngagementStart;
        const engMaxDur = Math.max(0.25, nextSlideStart - tEng - 0.02);
        if (tEng < nextSlideStart - 0.08) {
          events.push({
            time: tEng,
            maxDuration: engMaxDur,
            event: { type: 'engagementCta', slideIndex: sIdx },
          });
          const engDurScaled = (engMeta.audioClip?.duration ?? 0) / voiceRate;
          if (engMeta.audioClip?.dataUrl && engDurScaled > 0.2) {
            speechIntervals.push({
              start: tEng,
              end: tEng + Math.min(engDurScaled, engMaxDur),
            });
          }
        }
      }
      continue;
    }

    let optVoiceCursor = opt0Time;
    for (let oIdx = 0; oIdx < optCount; oIdx++) {
      const tOpt = base + sched.tOptionStarts[oIdx];
      let groupEndBoundary = tThink;
      for (let k = oIdx + 1; k < optCount; k++) {
        const cand = base + sched.tOptionStarts[k];
        if (cand > tOpt + 0.01) {
          groupEndBoundary = cand;
          break;
        }
      }
      const sameAsPrev =
        oIdx > 0 && Math.abs(sched.tOptionStarts[oIdx] - sched.tOptionStarts[oIdx - 1]) < 0.01;
      const isGroupedSameStart =
        oIdx < optCount - 1 &&
        Math.abs(sched.tOptionStarts[oIdx + 1] - sched.tOptionStarts[oIdx]) < 0.01;
      const oClip = slide?.voiceover?.options?.[oIdx];

      if (oClip?.dataUrl) {
        const scheduledStart =
          isGroupedSameStart || sameAsPrev ? Math.max(tOpt, optVoiceCursor) : tOpt;
        const maxBound = Math.max(scheduledStart + 0.15, groupEndBoundary - 0.02);
        if (scheduledStart < maxBound - 0.04) {
          const maxDur = Math.max(0.15, maxBound - scheduledStart);
          events.push({
            time: scheduledStart,
            maxDuration: maxDur,
            event: { type: 'optionEnter', slideIndex: sIdx, optionIndex: oIdx },
          });
          const clipDur = (oClip.duration > 0.05 ? oClip.duration : 1.0) / voiceRate;
          if (clipDur > 0.2) {
            speechIntervals.push({
              start: scheduledStart,
              end: scheduledStart + Math.min(clipDur, maxDur),
            });
          }
          optVoiceCursor = Math.min(maxBound, scheduledStart + clipDur + 0.04);
        }
      } else if (!sameAsPrev) {
        events.push({
          time: tOpt,
          maxDuration: Math.max(0.15, groupEndBoundary - tOpt - 0.02),
          event: { type: 'optionEnter', slideIndex: sIdx, optionIndex: oIdx },
        });
      }

      if (template.optionAppearSfx && template.optionAppearSfx !== 'none' && !sameAsPrev) {
        events.push({
          time: tOpt,
          maxDuration: Math.max(0.1, Math.min(0.85, groupEndBoundary - tOpt - 0.02)),
          event: {
            type: 'optionAppearSfx',
            slideIndex: sIdx,
            optionIndex: oIdx,
            sfxId: template.optionAppearSfx,
            sfxVolume: template.optionAppearSfxVolume ?? 0.45,
          },
        });
      }
    }

    const totalTicks = Math.floor(sched.thinkingDuration);
    const doubleBeat = Boolean(template.timerUrgentDoubleBeat);
    for (let sec = 0; sec < totalTicks; sec++) {
      const tickSecond = totalTicks - sec;
      const tTick = tThink + sec;
      const isUrgentSec = tickSecond <= urgentThreshold;
      events.push({
        time: tTick,
        maxDuration: Math.max(
          0.08,
          Math.min(doubleBeat && isUrgentSec ? 0.42 : 0.88, tSus - tTick - 0.02)
        ),
        event: {
          type: 'countdownTick',
          slideIndex: sIdx,
          tickSecond,
          urgent: isUrgentSec,
        },
      });
      if (doubleBeat && isUrgentSec) {
        const tHalf = tTick + 0.5;
        if (tHalf < tSus - 0.08) {
          events.push({
            time: tHalf,
            maxDuration: Math.max(0.08, Math.min(0.42, tSus - tHalf - 0.02)),
            event: {
              type: 'countdownTick',
              slideIndex: sIdx,
              tickSecond,
              urgent: true,
            },
          });
        }
      }
    }

    if (template.urgentTensionMode && sched.thinkingDuration >= 1.5) {
      const hbOffsets = [2.95, 2.15, 1.45, 0.85, 0.36];
      hbOffsets.forEach((beforeEnd, hbIdx) => {
        const tHb = tSus - beforeEnd;
        if (tHb >= tThink + 0.05 && tHb < tSus - 0.12) {
          events.push({
            time: tHb,
            maxDuration: 0.28,
            event: {
              type: 'heartbeat',
              slideIndex: sIdx,
              sfxId: 'heartbeat',
              sfxVolume: 0.38 + hbIdx * 0.07,
            },
          });
        }
      });
    }

    const susDur = Math.max(0, timing.suspenseDuration ?? 0);
    if (susDur > 0) {
      events.push({
        time: tSus,
        maxDuration: Math.max(0.15, tReveal - tSus - 0.02),
        event: { type: 'suspense', slideIndex: sIdx },
      });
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
      events.push({
        time: tReveal,
        maxDuration: Math.max(0.18, fakeDelay - 0.04),
        event: {
          type: 'fakeoutDecoy',
          slideIndex: sIdx,
          sfxId: 'glitchSnap',
          sfxVolume: 0.44,
        },
      });
    }

    const revealUpperBound =
      sched.tEngagementStart !== undefined
        ? Math.min(nextSlideStart, base + sched.tEngagementStart)
        : nextSlideStart;

    if (!isCliffhangerSlide) {
      events.push({
        time: effectiveRevealTime,
        maxDuration: Math.max(0.25, revealUpperBound - effectiveRevealTime - 0.03),
        event: { type: 'correctReveal', slideIndex: sIdx },
      });
      const ansVoiceScaled = (slide?.voiceover?.answer?.duration ?? 0) / voiceRate;
      if (slide?.voiceover?.answer?.dataUrl && ansVoiceScaled > 0.2) {
        speechIntervals.push({
          start: effectiveRevealTime,
          end: Math.min(revealUpperBound - 0.02, effectiveRevealTime + ansVoiceScaled),
        });
      }
      const expVoiceScaled = (slide?.voiceover?.explanation?.duration ?? 0) / voiceRate;
      if (slide?.voiceover?.explanation?.dataUrl && expVoiceScaled > 0.05) {
        const expStart =
          effectiveRevealTime + (slide?.voiceover?.answer?.dataUrl ? ansVoiceScaled + 0.15 : 0.45);
        const expEnd = Math.min(revealUpperBound - 0.02, expStart + expVoiceScaled);
        if (expEnd > expStart + 0.08) {
          events.push({
            time: expStart,
            maxDuration: Math.max(0.15, revealUpperBound - expStart - 0.02),
            event: { type: 'explanationReveal', slideIndex: sIdx },
          });
          if (expEnd > expStart + 0.2) {
            speechIntervals.push({ start: expStart, end: expEnd });
          }
        }
      } else if (
        !slide?.voiceover?.explanation?.dataUrl &&
        slide?.explanationText?.trim() &&
        template.showExplanationOnReveal !== false
      ) {
        const expSfxTime = effectiveRevealTime + 0.45;
        if (expSfxTime < revealUpperBound - 0.25) {
          events.push({
            time: expSfxTime,
            maxDuration: Math.max(0.15, Math.min(0.85, revealUpperBound - expSfxTime - 0.04)),
            event: { type: 'explanationReveal', slideIndex: sIdx },
          });
        }
      }
    }

    if (sched.tEngagementStart !== undefined) {
      const engMeta = resolveSlideEngagementCta(slide, sIdx, slides.length, template);
      const tEng = base + sched.tEngagementStart;
      const engMaxDur = Math.max(0.25, nextSlideStart - tEng - 0.02);
      if (tEng < nextSlideStart - 0.08) {
        events.push({
          time: tEng,
          maxDuration: engMaxDur,
          event: { type: 'engagementCta', slideIndex: sIdx },
        });
        const engDurScaled = (engMeta.audioClip?.duration ?? 0) / voiceRate;
        if (engMeta.audioClip?.dataUrl && engDurScaled > 0.2) {
          speechIntervals.push({
            start: tEng,
            end: tEng + Math.min(engDurScaled, engMaxDur),
          });
        }
      }
    }
  }

  const endDur = getEndCardDuration(template, timing);
  if (endDur > 0) {
    const contentEnd = getSlidesContentDuration(slides, timing, audio, template);
    const maxDur = Math.max(0.2, totalDuration - contentEnd - 0.03);
    events.push({
      time: contentEnd,
      maxDuration: maxDur,
      event: { type: 'endCardEnter', slideIndex: Math.max(0, slides.length - 1) },
    });
    if (template.endCardAudio?.dataUrl && (template.endCardAudio.duration ?? 0) > 0.2) {
      speechIntervals.push({
        start: contentEnd,
        end: contentEnd + Math.min(maxDur, template.endCardAudio.duration),
      });
    }
  }

  events.sort((a, b) => a.time - b.time);
  return { events, speechIntervals };
}

function buildStoryScheduledAudioPlan(
  project: QuizProject,
  totalDuration: number
): {
  events: ScheduledStoryAudio[];
  speechIntervals: Array<{ start: number; end: number }>;
} {
  const events: ScheduledStoryAudio[] = [];
  const speechIntervals: Array<{ start: number; end: number }> = [];
  const scenes = project.storyScenes ?? [];
  const schedules = computeStoryTimeline(
    scenes,
    project.timing,
    project.storySettings,
    project.template
  );

  const introDur = getIntroHookDuration(project.template, project.timing);
  if (introDur > 0 && scenes.length > 0) {
    const firstStart = schedules[0]?.startTime ?? introDur;
    const bound = Math.max(0.15, firstStart - 0.02);
    events.push({
      time: 0,
      maxDuration: bound,
      type: 'introHook',
      sceneIndex: 0,
    });
    if (project.template.introHookAudio?.dataUrl && (project.template.introHookAudio.duration ?? 0) > 0.2) {
      speechIntervals.push({
        start: 0,
        end: Math.min(bound, project.template.introHookAudio.duration),
      });
    }
  }

  for (let sIdx = 0; sIdx < schedules.length; sIdx++) {
    const sched = schedules[sIdx];
    const scene = scenes[sIdx];
    const nextSceneStart =
      sIdx < schedules.length - 1 ? schedules[sIdx + 1].startTime : totalDuration;

    if (sIdx > 0) {
      events.push({
        time: sched.startTime,
        maxDuration: 0.28,
        type: 'sceneEnter',
        sceneIndex: sIdx,
      });
    }

    for (let lIdx = 0; lIdx < sched.lines.length; lIdx++) {
      const ls = sched.lines[lIdx];
      const line = scene?.lines?.[lIdx];
      const nextLineStart =
        lIdx < sched.lines.length - 1 ? sched.lines[lIdx + 1].startTime : nextSceneStart;
      const maxDur = Math.max(0.2, nextLineStart - ls.startTime - 0.02);
      if (line?.voiceClip?.dataUrl) {
        events.push({
          time: ls.startTime,
          maxDuration: maxDur,
          type: 'dialogueLine',
          sceneIndex: sIdx,
          lineIndex: lIdx,
        });
        const dur = line.voiceClip.duration > 0.1 ? line.voiceClip.duration : ls.duration;
        if (dur > 0.2) {
          speechIntervals.push({
            start: ls.startTime,
            end: ls.startTime + Math.min(dur, maxDur),
          });
        }
      }
    }
  }

  events.sort((a, b) => a.time - b.time);
  return { events, speechIntervals };
}

interface WebCodecsPlan {
  container: 'mp4' | 'webm';
  videoConfig: VideoEncoderConfig;
  webmVideoCodec?: 'V_VP8' | 'V_VP9';
  audioConfig: AudioEncoderConfig | null;
  webmAudioCodec?: 'A_OPUS';
  audioBufferForPlan: AudioBuffer | null;
  mimeType: string;
  codecLabel: string;
}

async function probeWebCodecsPlans(
  containerOrder: Array<'mp4' | 'webm'>,
  dims: DimensionsPlan,
  audioBuffer: AudioBuffer | null,
  requireAudio: boolean
): Promise<WebCodecsPlan[]> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof VideoEncoder.isConfigSupported !== 'function'
  ) {
    return [];
  }
  if (
    requireAudio &&
    (typeof AudioEncoder === 'undefined' ||
      typeof AudioData === 'undefined' ||
      typeof AudioEncoder.isConfigSupported !== 'function')
  ) {
    return [];
  }

  const plans: WebCodecsPlan[] = [];
  const rawSampleRate = audioBuffer ? audioBuffer.sampleRate : 48000;
  const numChannels = audioBuffer ? Math.min(2, Math.max(1, audioBuffer.numberOfChannels)) : 2;

  let cachedAacConfig: AudioEncoderConfig | null | undefined;
  const resolveAacConfig = async (): Promise<AudioEncoderConfig | null> => {
    if (!requireAudio || !audioBuffer) return null;
    if (cachedAacConfig !== undefined) return cachedAacConfig;
    const candidates: AudioEncoderConfig[] = [
      {
        codec: 'mp4a.40.2',
        sampleRate: rawSampleRate,
        numberOfChannels: numChannels,
        bitrate: 128_000,
      },
      {
        codec: 'mp4a.40.2',
        sampleRate: rawSampleRate,
        numberOfChannels: numChannels,
      },
    ];
    for (const cfg of candidates) {
      try {
        const res = await AudioEncoder.isConfigSupported(cfg);
        if (res.supported) {
          cachedAacConfig = res.config ?? cfg;
          return cachedAacConfig;
        }
      } catch {
        // try next
      }
    }
    cachedAacConfig = null;
    return null;
  };

  let opusBuffer: AudioBuffer | null | undefined;
  let cachedOpusConfig: AudioEncoderConfig | null | undefined;
  const resolveOpusPlan = async (): Promise<{
    config: AudioEncoderConfig;
    buffer: AudioBuffer;
  } | null> => {
    if (!requireAudio || !audioBuffer) return null;
    if (cachedOpusConfig !== undefined) {
      return cachedOpusConfig && opusBuffer
        ? { config: cachedOpusConfig, buffer: opusBuffer }
        : null;
    }
    const isValidOpusRate = (OPUS_VALID_RATES as readonly number[]).includes(rawSampleRate);
    opusBuffer = isValidOpusRate ? audioBuffer : await resampleAudioBuffer(audioBuffer, 48000);
    const opusRate = opusBuffer.sampleRate;
    const opusChannels = Math.min(2, Math.max(1, opusBuffer.numberOfChannels));
    const candidates: AudioEncoderConfig[] = [
      {
        codec: 'opus',
        sampleRate: opusRate,
        numberOfChannels: opusChannels,
        bitrate: 128_000,
      },
      {
        codec: 'opus',
        sampleRate: opusRate,
        numberOfChannels: opusChannels,
      },
    ];
    for (const cfg of candidates) {
      try {
        const res = await AudioEncoder.isConfigSupported(cfg);
        if (res.supported) {
          cachedOpusConfig = res.config ?? cfg;
          return { config: cachedOpusConfig, buffer: opusBuffer };
        }
      } catch {
        // try next
      }
    }
    cachedOpusConfig = null;
    return null;
  };

  const seenKeys = new Set<string>();

  for (const container of containerOrder) {
    if (container === 'mp4') {
      const audioConfig = await resolveAacConfig();
      if (requireAudio && !audioConfig) {
        continue;
      }
      const avcCandidates: Array<{
        codec: string;
        hardwareAcceleration?: HardwareAcceleration;
        latencyMode?: LatencyMode;
        label: string;
      }> =
        dims.label === '720p'
          ? [
              {
                codec: 'avc1.42E01F',
                hardwareAcceleration: 'prefer-hardware',
                latencyMode: 'realtime',
                label: 'H.264 HW L3.1',
              },
              {
                codec: 'avc1.4d002a',
                hardwareAcceleration: 'prefer-hardware',
                latencyMode: 'realtime',
                label: 'H.264 HW Main',
              },
              { codec: 'avc1.42E01F', latencyMode: 'realtime', label: 'H.264 Constrained L3.1' },
              { codec: 'avc1.42E01F', label: 'H.264 Constrained L3.1' },
              { codec: 'avc1.4d002a', label: 'H.264 Main L4.2' },
              { codec: 'avc1.640028', label: 'H.264 High L4.0' },
              { codec: 'avc1.42001f', label: 'H.264 Baseline L3.1' },
              {
                codec: 'avc1.42E01F',
                hardwareAcceleration: 'prefer-software',
                latencyMode: 'realtime',
                label: 'H.264 Software',
              },
            ]
          : [
              {
                codec: 'avc1.640028',
                hardwareAcceleration: 'prefer-hardware',
                latencyMode: 'realtime',
                label: 'H.264 HW High',
              },
              {
                codec: 'avc1.4d002a',
                hardwareAcceleration: 'prefer-hardware',
                latencyMode: 'realtime',
                label: 'H.264 HW Main',
              },
              { codec: 'avc1.640028', latencyMode: 'realtime', label: 'H.264 High L4.0' },
              { codec: 'avc1.640028', label: 'H.264 High L4.0' },
              { codec: 'avc1.4d002a', label: 'H.264 Main L4.2' },
              { codec: 'avc1.4d0028', label: 'H.264 Main L4.0' },
              { codec: 'avc1.420028', label: 'H.264 Baseline L4.0' },
              {
                codec: 'avc1.420028',
                hardwareAcceleration: 'prefer-software',
                latencyMode: 'realtime',
                label: 'H.264 Software L4.0',
              },
            ];
      for (const cand of avcCandidates) {
        const cfg: VideoEncoderConfig = {
          codec: cand.codec,
          width: dims.width,
          height: dims.height,
          bitrate: dims.videoBitrate,
          framerate: dims.fps,
          avc: { format: 'avc' },
          ...(cand.latencyMode ? { latencyMode: cand.latencyMode } : {}),
          ...(cand.hardwareAcceleration
            ? { hardwareAcceleration: cand.hardwareAcceleration }
            : {}),
        };
        try {
          const sup = await VideoEncoder.isConfigSupported(cfg);
          if (sup.supported) {
            const finalCfg = sup.config
              ? { ...cfg, ...sup.config, avc: { format: 'avc' as const } }
              : cfg;
            const key = `mp4|${finalCfg.codec}|${finalCfg.hardwareAcceleration ?? 'auto'}|${finalCfg.latencyMode ?? 'default'}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              plans.push({
                container: 'mp4',
                videoConfig: finalCfg,
                audioConfig,
                audioBufferForPlan: audioConfig ? audioBuffer : null,
                mimeType: 'video/mp4',
                codecLabel: audioConfig ? `${cand.label} + AAC` : cand.label,
              });
            }
          }
        } catch {
          // try next codec
        }
      }
    } else {
      const opusResolved = await resolveOpusPlan();
      if (requireAudio && !opusResolved) {
        continue;
      }
      const webmCodecs: Array<{
        codec: string;
        muxerCodec: 'V_VP8' | 'V_VP9';
        hardwareAcceleration?: HardwareAcceleration;
        latencyMode?: LatencyMode;
        label: string;
      }> = [
        {
          codec: 'vp8',
          muxerCodec: 'V_VP8',
          hardwareAcceleration: 'prefer-hardware',
          latencyMode: 'realtime',
          label: 'VP8 HW',
        },
        { codec: 'vp8', muxerCodec: 'V_VP8', latencyMode: 'realtime', label: 'VP8' },
        { codec: 'vp8', muxerCodec: 'V_VP8', label: 'VP8' },
        { codec: 'vp09.00.10.08', muxerCodec: 'V_VP9', latencyMode: 'realtime', label: 'VP9' },
        { codec: 'vp09.00.10.08', muxerCodec: 'V_VP9', label: 'VP9' },
        {
          codec: 'vp8',
          muxerCodec: 'V_VP8',
          hardwareAcceleration: 'prefer-software',
          latencyMode: 'realtime',
          label: 'VP8 Software',
        },
        {
          codec: 'vp09.00.10.08',
          muxerCodec: 'V_VP9',
          hardwareAcceleration: 'prefer-software',
          label: 'VP9 Software',
        },
      ];
      for (const wc of webmCodecs) {
        const cfg: VideoEncoderConfig = {
          codec: wc.codec,
          width: dims.width,
          height: dims.height,
          bitrate: dims.videoBitrate,
          framerate: dims.fps,
          ...(wc.latencyMode ? { latencyMode: wc.latencyMode } : {}),
          ...(wc.hardwareAcceleration ? { hardwareAcceleration: wc.hardwareAcceleration } : {}),
        };
        try {
          const sup = await VideoEncoder.isConfigSupported(cfg);
          if (sup.supported) {
            const finalCfg = sup.config ? { ...cfg, ...sup.config } : cfg;
            const key = `webm|${finalCfg.codec}|${finalCfg.hardwareAcceleration ?? 'auto'}|${finalCfg.latencyMode ?? 'default'}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              plans.push({
                container: 'webm',
                videoConfig: finalCfg,
                webmVideoCodec: wc.muxerCodec,
                audioConfig: opusResolved ? opusResolved.config : null,
                webmAudioCodec: opusResolved ? 'A_OPUS' : undefined,
                audioBufferForPlan: opusResolved ? opusResolved.buffer : null,
                mimeType: 'video/webm',
                codecLabel: opusResolved ? `${wc.label} + Opus` : wc.label,
              });
            }
          }
        } catch {
          // try next
        }
      }
    }
  }

  return plans;
}

async function encodeWithWebCodecsPlan(
  plan: WebCodecsPlan,
  baseWidth: number,
  baseHeight: number,
  dims: DimensionsPlan,
  qualityTier: ExportQualityTier,
  usedFallback: boolean,
  fallbackReason: string | undefined,
  totalDuration: number,
  sSlides: QuestionSlide[],
  sTemplate: TemplateSettings,
  timing: TimingSettings,
  sAudio: AudioSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  getPreviewCanvas?: () => HTMLCanvasElement | null,
  renderFrameOverride?: (ctx: CanvasRenderingContext2D, frameTime: number) => void
): Promise<ExportResult> {
  if (signal.aborted) {
    throw new Error('تم إلغاء التصدير.');
  }

  const engineLabel = `WebCodecs · ${plan.container.toUpperCase()} (${dims.label})`;
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = dims.width;
  outputCanvas.height = dims.height;
  const outputCtx = outputCanvas.getContext('2d', { alpha: false });
  if (!outputCtx) {
    releaseCanvas(outputCanvas);
    throw new Error('تعذر تهيئة محرك الرسم.');
  }
  outputCtx.imageSmoothingEnabled = true;
  outputCtx.imageSmoothingQuality = 'high';
  const needsDownscale = dims.width !== baseWidth || dims.height !== baseHeight;
  const scaleX = dims.width / baseWidth;
  const scaleY = dims.height / baseHeight;

  const audioBuffer = plan.audioBufferForPlan;
  const hasAudio = Boolean(plan.audioConfig && audioBuffer);
  const audioChannels = audioBuffer
    ? Math.min(2, Math.max(1, plan.audioConfig?.numberOfChannels ?? audioBuffer.numberOfChannels))
    : 2;
  const muxerAudioSampleRate =
    plan.audioConfig?.sampleRate ?? audioBuffer?.sampleRate ?? 48000;
  const pagedStore = new PagedStreamBuffer();

  let mp4Target: Mp4StreamTarget | null =
    plan.container === 'mp4'
      ? new Mp4StreamTarget({
          onData: (data: Uint8Array, position: number) => {
            pagedStore.writeAt(data, position);
          },
          chunked: true,
          chunkSize: MUXER_PAGE_BYTES,
        })
      : null;
  let webmTarget: WebmStreamTarget | null =
    plan.container === 'webm'
      ? new WebmStreamTarget({
          onData: (data: Uint8Array, position: number) => {
            pagedStore.writeAt(data, position);
          },
          chunked: true,
          chunkSize: MUXER_PAGE_BYTES,
        })
      : null;

  let mp4Muxer: Mp4Muxer<Mp4StreamTarget> | null =
    plan.container === 'mp4' && mp4Target
      ? new Mp4Muxer({
          target: mp4Target,
          video: {
            codec: 'avc',
            width: dims.width,
            height: dims.height,
            frameRate: dims.fps,
          },
          ...(hasAudio && audioBuffer
            ? {
                audio: {
                  codec: 'aac',
                  numberOfChannels: audioChannels,
                  sampleRate: muxerAudioSampleRate,
                },
              }
            : {}),
          fastStart: false,
          firstTimestampBehavior: 'offset',
        })
      : null;

  let webmMuxer: WebmMuxer<WebmStreamTarget> | null =
    plan.container === 'webm' && webmTarget
      ? new WebmMuxer({
          target: webmTarget,
          video: {
            codec: plan.webmVideoCodec ?? 'V_VP8',
            width: dims.width,
            height: dims.height,
            frameRate: dims.fps,
          },
          ...(hasAudio && audioBuffer
            ? {
                audio: {
                  codec: plan.webmAudioCodec ?? 'A_OPUS',
                  numberOfChannels: audioChannels,
                  sampleRate: muxerAudioSampleRate,
                },
              }
            : {}),
          firstTimestampBehavior: 'offset',
        })
      : null;

  let fatalError: Error | null = null;
  let videoChunksEmitted = 0;
  let audioChunksEmitted = 0;
  let encodersClosed = false;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (encodersClosed || fatalError) return;
      videoChunksEmitted += 1;
      try {
        if (mp4Muxer) {
          mp4Muxer.addVideoChunk(chunk, meta);
        } else if (webmMuxer) {
          webmMuxer.addVideoChunk(chunk, meta);
        }
      } catch (err) {
        if (!fatalError) {
          fatalError = err instanceof Error ? err : new Error('فشل دمج إطارات الفيديو.');
        }
      }
    },
    error: (err) => {
      if (!fatalError) {
        fatalError = err instanceof Error ? err : new Error('حدث خطأ في مشفر الفيديو.');
      }
    },
  });

  let audioEncoder: AudioEncoder | null = null;
  if (hasAudio && plan.audioConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (encodersClosed || fatalError) return;
        audioChunksEmitted += 1;
        try {
          if (mp4Muxer) {
            mp4Muxer.addAudioChunk(chunk, meta);
          } else if (webmMuxer) {
            webmMuxer.addAudioChunk(chunk, meta);
          }
        } catch (err) {
          if (!fatalError) {
            fatalError = err instanceof Error ? err : new Error('فشل دمج مقاطع الصوت.');
          }
        }
      },
      error: (err) => {
        if (!fatalError) {
          fatalError = err instanceof Error ? err : new Error('حدث خطأ في مشفر الصوت.');
        }
      },
    });
  }

  try {
    videoEncoder.configure(plan.videoConfig);
    if (audioEncoder && plan.audioConfig) {
      audioEncoder.configure(plan.audioConfig);
    }

    // Interleaved deterministic audio feeder so WebM/MP4 muxers stay memory-flat on 10-30 min videos
    const audioSr = audioBuffer ? audioBuffer.sampleRate : 48000;
    const maxAudioFrames = audioBuffer
      ? Math.min(audioBuffer.length, Math.max(1, Math.round(totalDuration * audioSr)))
      : 0;
    const audioChunkFrames = 4096;
    let audioFrameOffset = 0;

    const pumpAudioUpToTime = async (targetSec: number): Promise<void> => {
      if (!audioEncoder || !audioBuffer || audioFrameOffset >= maxAudioFrames) return;
      const targetSample = Math.min(maxAudioFrames, Math.ceil(targetSec * audioSr));
      while (audioFrameOffset < targetSample) {
        if (signal.aborted) throw new Error('تم إلغاء التصدير.');
        if (fatalError) throw fatalError;

        let lastQueueSeen = audioEncoder.encodeQueueSize;
        let lastDrainPerf = performance.now();
        while (audioEncoder.encodeQueueSize > 12) {
          if (signal.aborted) throw new Error('تم إلغاء التصدير.');
          if (fatalError) throw fatalError;
          const qSize = audioEncoder.encodeQueueSize;
          if (qSize < lastQueueSeen) {
            lastQueueSeen = qSize;
            lastDrainPerf = performance.now();
          } else if (performance.now() - lastDrainPerf > 25_000) {
            throw new Error('توقف مشفر الصوت عن الاستجابة.');
          }
          await sleepMs(4);
        }

        const count = Math.min(audioChunkFrames, maxAudioFrames - audioFrameOffset);
        const planar = new Float32Array(count * audioChannels);
        for (let ch = 0; ch < audioChannels; ch++) {
          const chData = audioBuffer.getChannelData(ch);
          planar.set(chData.subarray(audioFrameOffset, audioFrameOffset + count), ch * count);
        }

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audioSr,
          numberOfChannels: audioChannels,
          numberOfFrames: count,
          timestamp: Math.round((audioFrameOffset / audioSr) * 1_000_000),
          data: planar,
        });
        try {
          if (audioEncoder.state === 'configured' && !signal.aborted && !fatalError) {
            audioEncoder.encode(audioData);
          }
        } finally {
          audioData.close();
        }
        audioFrameOffset += count;
      }
    };

    // 2. Encode deterministic video frames interleaved with audio chunks
    const totalFrames = Math.max(1, Math.ceil(totalDuration * dims.fps));
    const frameDurationUs = Math.round(1_000_000 / dims.fps);
    let lastProgressPerf = 0;
    let lastPreviewPerf = 0;
    let lastYieldPerf = performance.now();

    const useClawatar =
      !renderFrameOverride &&
      Boolean(sTemplate.presenterEnabled && sTemplate.presenterStyle === 'clawatar3d');
    setClawatarExportMode(useClawatar);
    try {
      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        if (signal.aborted) throw new Error('تم إلغاء التصدير.');
        if (fatalError) throw fatalError;

        let lastQueueSeen = videoEncoder.encodeQueueSize;
        let lastDrainPerf = performance.now();
        while (videoEncoder.encodeQueueSize > 5) {
          if (signal.aborted) throw new Error('تم إلغاء التصدير.');
          if (fatalError) throw fatalError;
          const qSize = videoEncoder.encodeQueueSize;
          if (qSize < lastQueueSeen) {
            lastQueueSeen = qSize;
            lastDrainPerf = performance.now();
          } else if (performance.now() - lastDrainPerf > 25_000) {
            throw new Error('توقف مشفر الفيديو عن الاستجابة.');
          }
          await sleepMs(4);
        }

        const frameTime = Math.min(totalDuration, frameIdx / dims.fps);
        if (audioEncoder && audioBuffer) {
          await pumpAudioUpToTime(frameTime + 0.4);
        }

        if (needsDownscale) {
          outputCtx.save();
          outputCtx.scale(scaleX, scaleY);
        }
        try {
          if (renderFrameOverride) {
            renderFrameOverride(outputCtx, frameTime);
          } else {
            if (
              (sTemplate.backgroundType === 'video' && sTemplate.customBgVideoDataUrl) ||
              sSlides.some((sl) => Boolean(sl.slideBgVideoDataUrl))
            ) {
              await seekTemplateBgVideoForExportFrame(frameTime, sTemplate, sSlides, timing, sAudio);
            }
            if (sTemplate.aiPresenter?.enabled && sTemplate.aiPresenter?.mediaKey) {
              await seekAiPresenterVideoForExportFrame(frameTime, sSlides, sTemplate, timing, sAudio);
            }
            if (useClawatar) {
              await stepClawatarAtGlobalTime(frameTime, 1 / dims.fps, sSlides, sTemplate, timing, sAudio);
            }
            renderQuizFrame(outputCtx, frameTime, sSlides, sTemplate, timing, sAudio, false);
          }
        } finally {
          if (needsDownscale) {
            outputCtx.restore();
          }
        }

        const nowBeforePreview = performance.now();
        if (frameIdx === 0 || frameIdx === totalFrames - 1 || nowBeforePreview - lastPreviewPerf >= 200) {
          lastPreviewPerf = nowBeforePreview;
          drawScaledPreview(outputCanvas, getPreviewCanvas?.());
        }

        const timestampUs = Math.round((frameIdx / dims.fps) * 1_000_000);
        const videoFrame = new VideoFrame(outputCanvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        try {
          if (videoEncoder.state === 'configured' && !signal.aborted && !fatalError) {
            videoEncoder.encode(videoFrame, { keyFrame: frameIdx % (dims.fps * 2) === 0 });
          }
        } finally {
          videoFrame.close();
        }

        if (frameIdx > 0 && frameIdx % 900 === 0) {
          pruneRendererCaches();
        }

        const nowPerf = performance.now();
        if (frameIdx === totalFrames - 1 || nowPerf - lastProgressPerf >= 120) {
          lastProgressPerf = nowPerf;
          const pctRatio = (frameIdx + 1) / totalFrames;
          onProgress({
            progress: 0.05 + 0.87 * pctRatio,
            currentTime: frameTime,
            totalDuration,
            statusText: `جارٍ تصدير الفيديو فائق السرعة (${Math.round(pctRatio * 100)}%)`,
            stage: 'rendering',
            engineLabel,
            fallbackNotice: fallbackReason,
          });
        }

        if (nowPerf - lastYieldPerf >= 36) {
          lastYieldPerf = performance.now();
          await yieldToMainFast();
        }
      }

      if (audioEncoder && audioBuffer) {
        await pumpAudioUpToTime(totalDuration + 1);
      }
    } finally {
      if (useClawatar) {
        setClawatarExportMode(false);
        restoreClawatarPreviewSize();
      }
    }

    onProgress({
      progress: 0.94,
      currentTime: totalDuration,
      totalDuration,
      statusText: 'جارٍ حفظ وتجميع ملف الفيديو النهائي...',
      stage: 'finalizing',
      engineLabel,
      fallbackNotice: fallbackReason,
    });

    const flushTasks: Promise<void>[] = [];
    if (videoEncoder.state === 'configured') {
      flushTasks.push(videoEncoder.flush());
    }
    if (audioEncoder && audioEncoder.state === 'configured') {
      flushTasks.push(audioEncoder.flush());
    }
    const flushTimeoutMs = Math.max(30_000, Math.min(300_000, Math.round(totalDuration * 350)));
    let flushTimerId = 0;
    try {
      await Promise.race([
        Promise.all(flushTasks),
        new Promise<never>((_, reject) => {
          flushTimerId = window.setTimeout(
            () => reject(new Error('انتهت مهلة إتمام ترميز الفيديو.')),
            flushTimeoutMs
          );
        }),
      ]);
    } finally {
      window.clearTimeout(flushTimerId);
    }

    if (fatalError) throw fatalError;
    if (videoChunksEmitted === 0) {
      throw new Error('لم يصدر مشفر الفيديو أي إطارات صالحة.');
    }
    if (hasAudio && audioChunksEmitted === 0) {
      throw new Error('لم يصدر مشفر الصوت أي بيانات صوتية.');
    }

    if (mp4Muxer && mp4Target) {
      mp4Muxer.finalize();
      const blob = pagedStore.toBlob('video/mp4');
      if (blob.size < 512) {
        throw new Error('نتج عن التصدير ملف فيديو فارغ.');
      }
      return {
        blob,
        mimeType: 'video/mp4',
        extension: 'mp4',
        engine: 'webcodecs',
        engineLabel,
        codecLabel: plan.codecLabel,
        width: dims.width,
        height: dims.height,
        fps: dims.fps,
        qualityTier,
        hasAudio,
        usedFallback,
        fallbackReason,
        durationSec: totalDuration,
      };
    }

    if (webmMuxer && webmTarget) {
      webmMuxer.finalize();
      const blob = pagedStore.toBlob('video/webm');
      if (blob.size < 512) {
        throw new Error('نتج عن التصدير ملف فيديو فارغ.');
      }
      return {
        blob,
        mimeType: 'video/webm',
        extension: 'webm',
        engine: 'webcodecs',
        engineLabel,
        codecLabel: plan.codecLabel,
        width: dims.width,
        height: dims.height,
        fps: dims.fps,
        qualityTier,
        hasAudio,
        usedFallback,
        fallbackReason,
        durationSec: totalDuration,
      };
    }

    throw new Error('تعذر تهيئة حاوية الفيديو.');
  } finally {
    encodersClosed = true;
    try {
      if (videoEncoder.state !== 'closed') {
        videoEncoder.close();
      }
    } catch {
      // ignore
    }
    if (audioEncoder) {
      try {
        if (audioEncoder.state !== 'closed') {
          audioEncoder.close();
        }
      } catch {
        // ignore
      }
    }
    pagedStore.clear();
    mp4Muxer = null;
    webmMuxer = null;
    mp4Target = null;
    webmTarget = null;
    releaseCanvas(outputCanvas);
  }
}

export async function exportQuizVideo(
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  options?: ExportVideoOptions
): Promise<ExportResult> {
  const activeSlides = getActiveExportSlides(slides);
  if (activeSlides.length === 0) {
    throw new Error('لا توجد شرائح مفعّلة للتصدير.');
  }

  const lock = exportSessionManager.acquireGlobalLock(signal);
  soundEngine.stopBgMusic();
  soundEngine.stopAmbientSound();
  soundEngine.stopAllSfxAndVoice();

  const bgTaskId = `video-export-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let lastBgPct = 1;
  beginBackgroundTask(bgTaskId, 'جارٍ تصدير الفيديو...', 1);
  const emitProgress = (p: ExportProgress) => {
    const pct = Math.max(0, Math.min(100, Math.round((p.progress || 0) * 100)));
    if (pct !== lastBgPct) {
      lastBgPct = pct;
      updateBackgroundTaskProgress(bgTaskId, p.statusText || 'جارٍ تصدير الفيديو...', pct);
    }
    onProgress(p);
  };

  let succeeded = false;
  try {
    const result = await exportQuizVideoCore(
      activeSlides,
      template,
      timing,
      audio,
      emitProgress,
      lock.signal,
      options
    );
    succeeded = true;
    return result;
  } finally {
    lock.release();
    endBackgroundTask(
      bgTaskId,
      succeeded
        ? {
            title: 'اكتمل تصدير الفيديو',
            body: 'أصبح ملف الفيديو جاهزاً للحفظ أو النشر في كويز فورج برو.',
          }
        : undefined
    );
  }
}

export async function exportQuizAudioOnly(
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; mimeType: 'audio/wav'; extension: 'wav'; duration: number }> {
  const activeSlides = getActiveExportSlides(slides);
  if (activeSlides.length === 0) {
    throw new Error('لا توجد شرائح مفعّلة لتصدير الصوت.');
  }
  if (signal.aborted) {
    throw new Error('تم إلغاء التصدير.');
  }

  const lock = exportSessionManager.acquireGlobalLock(signal);
  const activeSignal = lock.signal;
  soundEngine.stopBgMusic();
  soundEngine.stopAmbientSound();
  soundEngine.stopAllSfxAndVoice();

  try {
    let sharedAudioCtx: AudioContext | null = null;
    try {
      sharedAudioCtx = soundEngine.getContext();
      if (sharedAudioCtx.state === 'suspended') {
        await Promise.race([sharedAudioCtx.resume().catch(() => undefined), sleepMs(350)]);
      }
    } catch {
      sharedAudioCtx = null;
    }

    onProgress({
      progress: 0.12,
      currentTime: 0,
      totalDuration: getTotalDuration(activeSlides, timing, audio, template) || 1,
      statusText: 'جارٍ فحص أطوال المقاطع الصوتية...',
    });

    const syncTimeoutMs = Math.max(15_000, Math.min(120_000, activeSlides.length * 3000));
    let syncTimerId = 0;
    const synced = await Promise.race([
      soundEngine.syncProjectAudioDurations(activeSlides, audio, template, sharedAudioCtx ?? undefined),
      new Promise<{ slides: QuestionSlide[]; audio: AudioSettings; template: TemplateSettings }>((resolve) => {
        syncTimerId = window.setTimeout(() => resolve({ slides: activeSlides, audio, template }), syncTimeoutMs);
      }),
    ]).finally(() => {
      window.clearTimeout(syncTimerId);
    });
    if (activeSignal.aborted) {
      throw new Error('تم إلغاء التصدير.');
    }

    const totalDuration = getTotalDuration(synced.slides, timing, synced.audio, synced.template);
    onProgress({
      progress: 0.45,
      currentTime: 0,
      totalDuration,
      statusText: 'جارٍ دمج الموسيقى والتعليق الصوتي والمؤثرات بجودة WAV...',
    });

    const rendered = await soundEngine.renderOfflineExportMix(
      synced.slides,
      synced.template,
      timing,
      synced.audio,
      48000
    );
    if (activeSignal.aborted) {
      throw new Error('تم إلغاء التصدير.');
    }
    if (!rendered?.buffer) {
      throw new Error('تعذر توليد المسار الصوتي على هذا المتصفح.');
    }

    onProgress({
      progress: 0.9,
      currentTime: totalDuration,
      totalDuration,
      statusText: 'جارٍ تحزيم ملف الصوت WAV...',
    });

    const blob = encodeAudioBufferToWavBlob(rendered.buffer);
    onProgress({
      progress: 1,
      currentTime: totalDuration,
      totalDuration,
      statusText: 'تم تجهيز ملف الصوت بنجاح!',
    });

    return {
      blob,
      mimeType: 'audio/wav',
      extension: 'wav',
      duration: totalDuration,
    };
  } finally {
    lock.release();
  }
}

async function exportQuizVideoCore(
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  options?: ExportVideoOptions
): Promise<ExportResult> {
  const checkAborted = () => {
    if (signal.aborted) {
      throw new Error('تم إلغاء التصدير.');
    }
  };

  checkAborted();
  const { width: baseWidth, height: baseHeight } = getCanvasDimensions(template);
  const formatPref: ExportFormatPreference = options?.formatPreference ?? 'auto';
  const resPref: ExportResolutionPreference = options?.resolutionPreference ?? 'auto';
  const qualityTier: ExportQualityTier = options?.qualityTier ?? 'balanced';
  const includeAudio = options?.includeAudio !== false;
  const getPreviewCanvas = options?.getPreviewCanvas;

  onProgress({
    progress: 0.01,
    currentTime: 0,
    totalDuration: getTotalDuration(slides, timing, audio, template) || 1,
    statusText: 'جارٍ تجهيز الخطوط والقالب وفحص أطوال الأصوات...',
    stage: 'preparing',
    engineLabel: 'جاري الفحص...',
  });

  const [capabilities] = await Promise.all([
    probeExportCapabilities(),
    ensureQuizFontsLoaded(template.fontFamily),
    preloadTemplateBackground(template, slides),
    preloadTimerVideo(),
    preloadAiPresenterMedia(template.aiPresenter),
    prepareClawatarForExport(template),
  ]);
  clearRendererCaches();
  checkAborted();

  // Reuse the app's single shared AudioContext (never close it on cleanup!)
  let sharedAudioCtx: AudioContext | null = null;
  try {
    sharedAudioCtx = soundEngine.getContext();
  } catch {
    sharedAudioCtx = null;
  }

  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    await Promise.race([
      sharedAudioCtx.resume().catch(() => undefined),
      sleepMs(400),
    ]);
  }
  checkAborted();

  const syncTask = soundEngine.syncProjectAudioDurations(
    slides,
    audio,
    template,
    sharedAudioCtx ?? undefined
  );
  const syncTimeoutMs = Math.max(15_000, Math.min(120_000, slides.length * 3000));
  let syncTimerId = 0;
  const synced = await Promise.race([
    syncTask,
    new Promise<{ slides: QuestionSlide[]; audio: AudioSettings; template: TemplateSettings }>(
      (resolve) => {
        syncTimerId = window.setTimeout(() => resolve({ slides, audio, template }), syncTimeoutMs);
      }
    ),
  ]).finally(() => {
    window.clearTimeout(syncTimerId);
  });
  checkAborted();

  const sSlides = synced.slides;
  const sAudio = synced.audio;
  const sTemplate = synced.template;

  const totalDuration = getTotalDuration(sSlides, timing, sAudio, sTemplate);
  if (totalDuration <= 0) {
    throw new Error('لا توجد أسئلة صالحة للتصدير.');
  }

  let masterAudioBuffer: AudioBuffer | null = null;
  if (includeAudio) {
    onProgress({
      progress: 0.03,
      currentTime: 0,
      totalDuration,
      statusText: 'جارٍ معالجة ودمج المسار الصوتي بدقة...',
      stage: 'preparing',
      engineLabel: 'تحضير الصوت',
    });

    try {
      const rendered = await soundEngine.renderOfflineExportMix(
        sSlides,
        sTemplate,
        timing,
        sAudio,
        48000
      );
      masterAudioBuffer = rendered?.buffer ?? null;
    } catch {
      masterAudioBuffer = null;
    }
    checkAborted();
  }

  const dimensionPlans = resolveExportDimensionPlans(
    baseWidth,
    baseHeight,
    resPref,
    qualityTier,
    capabilities,
    totalDuration
  );
  let lastErr: unknown = null;
  let webCodecsFailureNote: string | undefined;

  // ============================================================================
  // TIER 1: Offline WebCodecs Engine (MP4 / WebM) — immune to suspended AudioContext,
  // compositor throttling, and captureStream drops, and exports 3x-10x faster.
  // ============================================================================
  const canTryWebCodecs =
    capabilities.hasWebCodecsVideo &&
    (!includeAudio || (masterAudioBuffer !== null && capabilities.hasWebCodecsAudio));

  if (canTryWebCodecs) {
    const containerOrder: Array<'mp4' | 'webm'> =
      formatPref === 'webm'
        ? ['webm', 'mp4']
        : formatPref === 'mp4'
          ? ['mp4', 'webm']
          : capabilities.isApple || capabilities.supportsMp4WebCodecs
            ? ['mp4', 'webm']
            : ['webm', 'mp4'];

    const primaryResLabel = dimensionPlans[0]?.label;
    const primaryFormat = containerOrder[0];

    for (let dIdx = 0; dIdx < dimensionPlans.length; dIdx++) {
      const dims = dimensionPlans[dIdx];
      checkAborted();
      const plans = await probeWebCodecsPlans(
        containerOrder,
        dims,
        masterAudioBuffer,
        includeAudio
      );

      for (let i = 0; i < plans.length; i++) {
        checkAborted();
        const plan = plans[i];
        const switchedFormat = formatPref !== 'auto' && plan.container !== formatPref;
        const switchedRes = resPref !== 'auto' && dims.label !== resPref;
        const isRetryPlan = i > 0 || dIdx > 0;
        let fallbackReason: string | undefined;
        if (switchedFormat && switchedRes) {
          fallbackReason = `تم التحويل إلى ${plan.container.toUpperCase()} بدقة ${dims.label} لتوافق الجهاز.`;
        } else if (switchedFormat) {
          fallbackReason = `تم التحويل إلى صيغة ${plan.container.toUpperCase()} لعدم توفر ترميز ${formatPref.toUpperCase()} على الجهاز.`;
        } else if (switchedRes) {
          fallbackReason = `تم خفض الدقة إلى ${dims.label} لضمان استقرار الترميز على الجهاز.`;
        } else if (isRetryPlan && plan.container !== primaryFormat) {
          fallbackReason = `تم استخدام حاوية ${plan.container.toUpperCase()} البديلة لضمان التوافق.`;
        } else if (isRetryPlan && dims.label !== primaryResLabel) {
          fallbackReason = `تم استخدام دقة ${dims.label} البديلة بعد تعذر الدقة الأعلى.`;
        }

        try {
          if (isRetryPlan) {
            onProgress({
              progress: 0.04,
              currentTime: 0,
              totalDuration,
              statusText: `جارٍ المحاولة بدقة ${dims.label} (${plan.container.toUpperCase()})...`,
              stage: 'preparing',
              engineLabel: `WebCodecs · ${plan.container.toUpperCase()} (${dims.label})`,
              fallbackNotice: fallbackReason,
            });
          }
          return await encodeWithWebCodecsPlan(
            plan,
            baseWidth,
            baseHeight,
            dims,
            qualityTier,
            Boolean(fallbackReason),
            fallbackReason,
            totalDuration,
            sSlides,
            sTemplate,
            timing,
            sAudio,
            onProgress,
            signal,
            getPreviewCanvas
          );
        } catch (err) {
          if (signal.aborted) throw err;
          lastErr = err;
          webCodecsFailureNote = 'تعذر إكمال التصدير السريع، تم التحويل إلى المسجل الاحتياطي.';
        }
      }
    }
  } else if (!capabilities.hasWebCodecsVideo) {
    webCodecsFailureNote = 'المتصفح لا يدعم WebCodecs، تم استخدام مسجل MediaRecorder الاحتياطي.';
  } else if (includeAudio && masterAudioBuffer === null) {
    webCodecsFailureNote = 'تم استخدام مسجل MediaRecorder الاحتياطي لمعالجة الصوت.';
  }

  return await runMediaRecorderFallbackPipeline({
    baseWidth,
    baseHeight,
    dimensionPlans,
    formatPref,
    qualityTier,
    includeAudio,
    totalDuration,
    sharedAudioCtx,
    masterAudioBuffer,
    sAudio,
    timing,
    sTemplate,
    sSlides,
    webCodecsFailureNote,
    initialErr: lastErr,
    onProgress,
    signal,
    getPreviewCanvas,
  });
}

interface FallbackRecorderInput {
  baseWidth: number;
  baseHeight: number;
  dimensionPlans: DimensionsPlan[];
  formatPref: ExportFormatPreference;
  qualityTier: ExportQualityTier;
  includeAudio: boolean;
  totalDuration: number;
  sharedAudioCtx: AudioContext | null;
  masterAudioBuffer: AudioBuffer | null;
  sAudio: AudioSettings;
  timing: TimingSettings;
  sTemplate: TemplateSettings;
  sSlides: QuestionSlide[];
  storyProject?: QuizProject;
  renderFrame?: (ctx: CanvasRenderingContext2D, frameTime: number) => void;
  webCodecsFailureNote?: string;
  initialErr?: unknown;
  onProgress: (p: ExportProgress) => void;
  signal: AbortSignal;
  getPreviewCanvas?: () => HTMLCanvasElement | null;
}

async function runMediaRecorderFallbackPipeline(
  input: FallbackRecorderInput
): Promise<ExportResult> {
  const {
    baseWidth,
    baseHeight,
    dimensionPlans,
    formatPref,
    qualityTier,
    includeAudio,
    totalDuration,
    sharedAudioCtx,
    masterAudioBuffer,
    sAudio,
    timing,
    sTemplate,
    sSlides,
    storyProject,
    renderFrame,
    webCodecsFailureNote,
    initialErr,
    onProgress,
    signal,
    getPreviewCanvas,
  } = input;

  const checkAborted = () => {
    if (signal.aborted) {
      throw new Error('تم إلغاء التصدير.');
    }
  };

  // ============================================================================
  // TIER 2: Hardened MediaRecorder Fallback (for browsers without WebCodecs)
  // ============================================================================
  if (typeof MediaRecorder === 'undefined') {
    throw initialErr instanceof Error
      ? initialErr
      : new Error('متصفحك الحالي لا يدعم تصدير الفيديو (WebCodecs أو MediaRecorder).');
  }

  let lastErr: unknown = initialErr ?? null;

  const quizPlan =
    !storyProject && includeAudio && !masterAudioBuffer
      ? buildScheduledAudioPlan(sSlides, timing, sAudio, sTemplate, totalDuration)
      : {
          events: [] as ScheduledTimelineAudio[],
          speechIntervals: [] as Array<{ start: number; end: number }>,
        };
  const storyPlan =
    storyProject && includeAudio && !masterAudioBuffer
      ? buildStoryScheduledAudioPlan(storyProject, totalDuration)
      : {
          events: [] as ScheduledStoryAudio[],
          speechIntervals: [] as Array<{ start: number; end: number }>,
        };
  const speechIntervals = storyProject ? storyPlan.speechIntervals : quizPlan.speechIntervals;

  const mimeCandidates = getPreferredMediaRecorderMimeTypes(formatPref);

  const checkAudioClockRunning = async (ctx: AudioContext | null): Promise<boolean> => {
    if (!ctx || ctx.state === 'closed') return false;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (ctx.state === 'suspended') {
        await Promise.race([ctx.resume().catch(() => undefined), sleepMs(280)]);
      }
      if (ctx.state === 'running') {
        const t0 = ctx.currentTime;
        await sleepMs(100);
        if (ctx.state === 'running' && ctx.currentTime > t0 + 0.004) {
          return true;
        }
      }
      await sleepMs(120);
    }
    return false;
  };

  const runRecorderAttempt = async (
    candidate: MimeCandidate,
    dims: DimensionsPlan,
    withAudioTrack: boolean,
    fallbackReason?: string
  ): Promise<ExportResult> => {
    checkAborted();

    const engineLabel = `MediaRecorder · ${candidate.extension.toUpperCase()} (${dims.label})`;
    let activeAudioCtx: AudioContext | null = sharedAudioCtx;
    let audioIsLive = withAudioTrack ? await checkAudioClockRunning(activeAudioCtx) : false;

    if (withAudioTrack && !audioIsLive) {
      // Try unlocking soundEngine's context once before rejecting loudly
      try {
        activeAudioCtx = await soundEngine.unlock();
        audioIsLive = await checkAudioClockRunning(activeAudioCtx);
      } catch {
        audioIsLive = false;
      }
    }

    if (withAudioTrack && (!activeAudioCtx || !audioIsLive)) {
      throw new Error(
        'تعذر تفعيل مسار الصوت في المتصفح لدمج الكلام والموسيقى. اضغط داخل الصفحة وأعد المحاولة.'
      );
    }

    const attachAudio = Boolean(withAudioTrack && activeAudioCtx && audioIsLive);
    if (attachAudio && !masterAudioBuffer && activeAudioCtx) {
      if (storyProject) {
        await soundEngine
          .preloadStoryAudio(sAudio, storyProject.storyScenes ?? [], activeAudioCtx, sTemplate)
          .catch(() => undefined);
      } else {
        await soundEngine
          .preloadAllAudio(sAudio, sSlides, activeAudioCtx, sTemplate)
          .catch(() => undefined);
      }
    }

    const needsDownscale = dims.width !== baseWidth || dims.height !== baseHeight;
    const scaleX = dims.width / baseWidth;
    const scaleY = dims.height / baseHeight;
    const captureCanvas = document.createElement('canvas');
    captureCanvas.width = dims.width;
    captureCanvas.height = dims.height;
    captureCanvas.style.position = 'fixed';
    captureCanvas.style.right = '4px';
    captureCanvas.style.bottom = '4px';
    captureCanvas.style.width = `${Math.max(120, Math.round(dims.width / 8))}px`;
    captureCanvas.style.height = `${Math.max(120, Math.round(dims.height / 8))}px`;
    captureCanvas.style.opacity = '0.03';
    captureCanvas.style.zIndex = '60';
    captureCanvas.style.pointerEvents = 'none';
    captureCanvas.style.visibility = 'visible';
    document.body.appendChild(captureCanvas);

    const captureCtx = captureCanvas.getContext('2d', { alpha: false });
    if (!captureCtx) {
      releaseCanvas(captureCanvas, true);
      throw new Error('تعذر تهيئة محرك الالتقاط.');
    }
    captureCtx.imageSmoothingEnabled = true;
    captureCtx.imageSmoothingQuality = 'high';

    let audioDest: MediaStreamAudioDestinationNode | null = null;
    let keepAliveOsc: OscillatorNode | null = null;
    let keepAliveGain: GainNode | null = null;

    if (attachAudio && activeAudioCtx) {
      try {
        audioDest = activeAudioCtx.createMediaStreamDestination();
        keepAliveOsc = activeAudioCtx.createOscillator();
        keepAliveGain = activeAudioCtx.createGain();
        keepAliveGain.gain.setValueAtTime(0.00001, activeAudioCtx.currentTime);
        keepAliveOsc.connect(keepAliveGain);
        keepAliveGain.connect(audioDest);
        keepAliveOsc.start();
      } catch {
        audioDest = null;
      }
    }

    const canvasStream = captureCanvas.captureStream(dims.fps);
    const audioTracks = audioDest ? audioDest.stream.getAudioTracks() : [];
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (attachAudio && audioTracks.length > 0) {
      tracks.push(...audioTracks);
    }
    const combinedStream = new MediaStream(tracks);

    let activeRecorder: MediaRecorder;
    try {
      const opts: MediaRecorderOptions = {
        videoBitsPerSecond: dims.videoBitrate,
        ...(attachAudio && audioTracks.length > 0 ? { audioBitsPerSecond: 160_000 } : {}),
      };
      if (candidate.mimeType) {
        opts.mimeType = candidate.mimeType;
      }
      try {
        activeRecorder = new MediaRecorder(combinedStream, opts);
      } catch {
        try {
          activeRecorder = new MediaRecorder(
            combinedStream,
            candidate.mimeType ? { mimeType: candidate.mimeType } : undefined
          );
        } catch {
          activeRecorder = new MediaRecorder(combinedStream);
        }
      }
    } catch (err) {
      combinedStream.getTracks().forEach((t) => t.stop());
      canvasStream.getTracks().forEach((t) => t.stop());
      try {
        keepAliveOsc?.stop();
        keepAliveOsc?.disconnect();
        keepAliveGain?.disconnect();
      } catch {
        // ignore
      }
      releaseCanvas(captureCanvas, true);
      throw err instanceof Error ? err : new Error('تعذر بدء مسجل الفيديو.');
    }

    const chunks: BlobPart[] = [];
    let lastChunkPerf = performance.now();
    activeRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
        lastChunkPerf = performance.now();
      }
    };

    let bgSource: AudioBufferSourceNode | null = null;
    let ambientSource: AudioBufferSourceNode | null = null;
    let masterSources: AudioBufferSourceNode[] = [];

    const useClawatar =
      !renderFrame &&
      Boolean(sTemplate.presenterEnabled && sTemplate.presenterStyle === 'clawatar3d');
    if (useClawatar) {
      setClawatarExportMode(true);
      await stepClawatarAtGlobalTime(0, 1 / dims.fps, sSlides, sTemplate, timing, sAudio).catch(
        () => undefined
      );
    }

    if (!renderFrame && sTemplate.aiPresenter?.enabled && sTemplate.aiPresenter?.mediaKey) {
      await prepareAiPresenterPlaybackAt(0, sSlides, sTemplate, timing, sAudio);
    }

    let wakeLock: { release: () => Promise<void> } | null = null;
    try {
      const wl = (navigator as unknown as {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
      }).wakeLock;
      if (wl) wakeLock = await wl.request('screen');
    } catch {
      // ignore
    }

    return await new Promise<ExportResult>((resolve, reject) => {
      let timerId = 0;
      let stopWatchdogId = 0;
      let stallCheckIntervalId = 0;
      let stopWorkerTicker: (() => void) | null = null;
      let rafId = 0;
      let cleanedUp = false;
      let settled = false;

      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        window.clearTimeout(timerId);
        window.clearTimeout(stopWatchdogId);
        window.clearInterval(stallCheckIntervalId);
        stopWorkerTicker?.();
        stopWorkerTicker = null;
        cancelAnimationFrame(rafId);
        try {
          keepAliveOsc?.stop();
          keepAliveOsc?.disconnect();
          keepAliveGain?.disconnect();
        } catch {
          // ignore
        }
        if (masterSources.length > 0) {
          for (const ms of masterSources) {
            try {
              ms.stop();
              ms.disconnect();
            } catch {
              // ignore
            }
          }
          masterSources = [];
        }
        if (bgSource) {
          try {
            bgSource.stop();
            bgSource.disconnect();
          } catch {
            // ignore
          }
          bgSource = null;
        }
        if (ambientSource) {
          try {
            ambientSource.stop();
            ambientSource.disconnect();
          } catch {
            // ignore
          }
          ambientSource = null;
        }
        combinedStream.getTracks().forEach((t) => t.stop());
        canvasStream.getTracks().forEach((t) => t.stop());
        if (wakeLock) {
          void wakeLock.release().catch(() => undefined);
          wakeLock = null;
        }
        if (useClawatar) {
          setClawatarExportMode(false);
          restoreClawatarPreviewSize();
        }
        if (!renderFrame) {
          pauseAllCachedAiPresenterVideos();
        }
        releaseCanvas(captureCanvas, true);
      };

      const finishSuccess = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        cleanup();
        if (signal.aborted) {
          chunks.length = 0;
          reject(new Error('تم إلغاء التصدير.'));
          return;
        }
        const finalType =
          activeRecorder.mimeType || candidate.mimeType || `video/${candidate.extension}`;
        const blob = new Blob(chunks, { type: finalType });
        chunks.length = 0;
        if (blob.size < 512) {
          reject(new Error('نتج عن التسجيل ملف فيديو فارغ.'));
          return;
        }
        const ext: 'mp4' | 'webm' = finalType.includes('mp4') ? 'mp4' : 'webm';
        resolve({
          blob,
          mimeType: finalType,
          extension: ext,
          engine: 'mediarecorder',
          engineLabel,
          codecLabel: finalType,
          width: dims.width,
          height: dims.height,
          fps: dims.fps,
          qualityTier,
          hasAudio: attachAudio,
          usedFallback: true,
          fallbackReason: fallbackReason ?? webCodecsFailureNote,
          durationSec: totalDuration,
        });
      };

      const finishError = (msg: string) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        try {
          if (activeRecorder.state !== 'inactive') {
            activeRecorder.stop();
          }
        } catch {
          // ignore
        }
        chunks.length = 0;
        cleanup();
        reject(new Error(msg));
      };

      const onAbort = () => {
        finishError('تم إلغاء التصدير.');
      };

      signal.addEventListener('abort', onAbort, { once: true });

      activeRecorder.onerror = () => {
        finishError('حدث خطأ أثناء تسجيل الفيديو بهذه الصيغة.');
      };

      activeRecorder.onstop = () => {
        finishSuccess();
      };

      let lastMrPreviewPerf = 0;
      const renderToCapture = (t: number) => {
        if (needsDownscale) {
          captureCtx.save();
          captureCtx.scale(scaleX, scaleY);
        }
        try {
          if (renderFrame) {
            renderFrame(captureCtx, t);
          } else {
            if (sTemplate.aiPresenter?.enabled && sTemplate.aiPresenter?.mediaKey) {
              syncAiPresenterPreviewVideo(t, t > 0, sSlides, sTemplate, timing, sAudio, true, true);
            }
            renderQuizFrame(captureCtx, t, sSlides, sTemplate, timing, sAudio, false);
          }
        } finally {
          if (needsDownscale) {
            captureCtx.restore();
          }
        }
        const nowMrPerf = performance.now();
        if (t === 0 || nowMrPerf - lastMrPreviewPerf >= 200) {
          lastMrPreviewPerf = nowMrPerf;
          drawScaledPreview(captureCanvas, getPreviewCanvas?.());
        }
      };

      try {
        renderToCapture(0);
      } catch (err) {
        finishError(err instanceof Error ? err.message : 'فشل رسم الإطار الأول.');
        return;
      }

      let nextAudioIdx = 0;
      let audioStartTime = activeAudioCtx ? activeAudioCtx.currentTime : 0;

      const scheduleFallbackAudioLookahead = (horizonTime: number) => {
        if (!attachAudio || !activeAudioCtx || !audioDest || masterAudioBuffer) return;

        if (storyProject) {
          while (
            nextAudioIdx < storyPlan.events.length &&
            storyPlan.events[nextAudioIdx].time <= horizonTime
          ) {
            const item = storyPlan.events[nextAudioIdx];
            nextAudioIdx += 1;
            const when = Math.max(activeAudioCtx.currentTime, audioStartTime + item.time);
            if (item.type === 'introHook') {
              const hookSfx = storyProject.template.introHookSfx ?? 'whoosh';
              const hasHookVoice = Boolean(storyProject.template.introHookAudio?.dataUrl);
              if (hookSfx && hookSfx !== 'none') {
                soundEngine.playBuiltInSfx(
                  hookSfx,
                  hasHookVoice ? 0.4 : 0.65,
                  activeAudioCtx,
                  audioDest,
                  when,
                  false,
                  1.6,
                  hasHookVoice ? Math.min(0.28, item.maxDuration ?? 0.28) : item.maxDuration
                );
              }
              if (storyProject.template.introHookAudio?.dataUrl) {
                void soundEngine.playClip(
                  storyProject.template.introHookAudio,
                  1,
                  audioDest,
                  activeAudioCtx,
                  when,
                  'voice',
                  item.maxDuration
                );
              }
            } else if (item.type === 'sceneEnter') {
              soundEngine.playBuiltInSfx(
                'whoosh',
                0.32,
                activeAudioCtx,
                audioDest,
                when,
                false,
                1.0,
                0.28
              );
            } else if (item.type === 'dialogueLine') {
              const scene = storyProject.storyScenes?.[item.sceneIndex];
              const line = scene?.lines?.[item.lineIndex ?? 0];
              if (line?.voiceClip?.dataUrl) {
                void soundEngine.playClip(
                  line.voiceClip,
                  1,
                  audioDest,
                  activeAudioCtx,
                  when,
                  'voice',
                  item.maxDuration
                );
              }
            }
          }
          return;
        }

        while (
          nextAudioIdx < quizPlan.events.length &&
          quizPlan.events[nextAudioIdx].time <= horizonTime
        ) {
          const item = quizPlan.events[nextAudioIdx];
          nextAudioIdx += 1;
          const when = Math.max(activeAudioCtx.currentTime, audioStartTime + item.time);
          const ev = item.event;
          const slide = sSlides[ev.slideIndex];
          const maxDur = item.maxDuration;
          const aiOwnsVoice = isTimeCoveredByAiPresenterAudio(
            item.time,
            sSlides,
            sTemplate,
            timing,
            sAudio
          );

          const voiceRate = getVoiceSpeedRate(timing);
          if (ev.type === 'introHook') {
            const hookSfx = sTemplate.introHookSfx ?? 'whoosh';
            const hasHookVoice = Boolean(sTemplate.introHookAudio?.dataUrl) && !aiOwnsVoice;
            if (hookSfx && hookSfx !== 'none') {
              soundEngine.playBuiltInSfx(
                hookSfx,
                aiOwnsVoice ? 0.28 : hasHookVoice ? 0.42 : 0.72,
                activeAudioCtx,
                audioDest,
                when,
                false,
                1.6,
                aiOwnsVoice || hasHookVoice ? Math.min(0.24, maxDur ?? 0.24) : maxDur
              );
            }
            if (sTemplate.introHookAudio?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                sTemplate.introHookAudio,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur
              );
            }
          } else if (ev.type === 'slideTransition') {
            void soundEngine.playSlot(
              sAudio.slideTransition,
              audioDest,
              activeAudioCtx,
              when,
              false,
              maxDur
            );
          } else if (ev.type === 'narrativeBeat') {
            void soundEngine.playSlot(
              sAudio.narrativeBeat,
              audioDest,
              activeAudioCtx,
              when,
              false,
              maxDur
            );
          } else if (ev.type === 'questionEnter') {
            if (slide?.voiceover?.question?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                slide.voiceover.question,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur,
                voiceRate
              );
            } else {
              void soundEngine.playSlot(
                sAudio.questionEnter,
                audioDest,
                activeAudioCtx,
                when,
                false,
                maxDur
              );
            }
          } else if (ev.type === 'optionEnter') {
            const optIdx = ev.optionIndex ?? 0;
            const optClip = slide?.voiceover?.options?.[optIdx];
            if (optClip?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                optClip,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur,
                voiceRate
              );
            } else {
              void soundEngine.playSlot(
                sAudio.optionEnter,
                audioDest,
                activeAudioCtx,
                when,
                false,
                maxDur
              );
            }
          } else if (ev.type === 'optionAppearSfx' && ev.sfxId && ev.sfxId !== 'none') {
            soundEngine.playBuiltInSfx(
              ev.sfxId,
              ev.sfxVolume ?? 0.45,
              activeAudioCtx,
              audioDest,
              when,
              false,
              timing.suspenseDuration,
              maxDur
            );
          } else if (ev.type === 'countdownTick') {
            void soundEngine.playSlot(
              sAudio.countdownTick,
              audioDest,
              activeAudioCtx,
              when,
              !!ev.urgent,
              maxDur
            );
          } else if (ev.type === 'heartbeat') {
            soundEngine.playBuiltInSfx(
              'heartbeat',
              ev.sfxVolume ?? 0.5,
              activeAudioCtx,
              audioDest,
              when,
              true,
              timing.suspenseDuration,
              maxDur ?? 0.28
            );
          } else if (ev.type === 'fakeoutDecoy') {
            soundEngine.playBuiltInSfx(
              'glitchSnap',
              ev.sfxVolume ?? 0.44,
              activeAudioCtx,
              audioDest,
              when,
              false,
              timing.suspenseDuration,
              maxDur ?? 0.35
            );
          } else if (ev.type === 'suspense') {
            void soundEngine.playSlot(
              sAudio.suspense,
              audioDest,
              activeAudioCtx,
              when,
              false,
              maxDur,
              timing.suspenseDuration
            );
          } else if (ev.type === 'correctReveal') {
            if (slide?.voiceover?.answer?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                slide.voiceover.answer,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur,
                voiceRate
              );
            } else {
              void soundEngine.playSlot(
                sAudio.correctReveal,
                audioDest,
                activeAudioCtx,
                when,
                false,
                maxDur
              );
            }
          } else if (ev.type === 'explanationReveal') {
            if (slide?.voiceover?.explanation?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                slide.voiceover.explanation,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur,
                voiceRate
              );
            } else {
              void soundEngine.playSlot(
                sAudio.explanationReveal,
                audioDest,
                activeAudioCtx,
                when,
                false,
                maxDur
              );
            }
          } else if (ev.type === 'engagementCta') {
            const engMeta = resolveSlideEngagementCta(slide, ev.slideIndex, sSlides.length, sTemplate);
            const hasEngVoice = Boolean(engMeta.audioClip?.dataUrl) && !aiOwnsVoice;
            soundEngine.playBuiltInSfx(
              'bellDing',
              hasEngVoice ? 0.28 : 0.42,
              activeAudioCtx,
              audioDest,
              when,
              false,
              timing.suspenseDuration,
              Math.min(0.45, maxDur ?? 0.45)
            );
            if (hasEngVoice && engMeta.audioClip) {
              void soundEngine.playClip(
                engMeta.audioClip,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur,
                voiceRate
              );
            }
          } else if (ev.type === 'endCardEnter') {
            const hasEndVoice = Boolean(sTemplate.endCardAudio?.dataUrl) && !aiOwnsVoice;
            if (sAudio.endCardEnter) {
              const endSfxCfg = hasEndVoice
                ? { ...sAudio.endCardEnter, volume: Math.min(sAudio.endCardEnter.volume, 0.42) }
                : sAudio.endCardEnter;
              void soundEngine.playSlot(
                endSfxCfg,
                audioDest,
                activeAudioCtx,
                when,
                false,
                Math.min(0.85, maxDur ?? 0.85)
              );
            }
            if (sTemplate.endCardAudio?.dataUrl && !aiOwnsVoice) {
              void soundEngine.playClip(
                sTemplate.endCardAudio,
                1,
                audioDest,
                activeAudioCtx,
                when,
                'voice',
                maxDur
              );
            }
          }
        }
      };

      let loopStarted = false;
      let lastProgressEmitPerf = 0;

      const beginSyncLoop = () => {
        if (loopStarted || signal.aborted || cleanedUp || settled) return;
        loopStarted = true;

        const wallStartPerf = performance.now();
        lastChunkPerf = wallStartPerf;
        let lastRenderTickPerf = wallStartPerf;
        audioStartTime = activeAudioCtx ? activeAudioCtx.currentTime + 0.025 : 0;

        if (attachAudio && activeAudioCtx && audioDest) {
          if (masterAudioBuffer) {
            masterSources = scheduleMasterBufferPlayback(
              activeAudioCtx,
              masterAudioBuffer,
              audioDest,
              audioStartTime
            );
          } else {
            void Promise.all([
              soundEngine.startBgMusic(sAudio.bgMusic, audioDest, activeAudioCtx),
              soundEngine.startAmbientSound(sAudio.ambient, audioDest, activeAudioCtx),
            ]).then(([bgSrc, ambSrc]) => {
              if (cleanedUp || settled) {
                for (const s of [bgSrc, ambSrc]) {
                  if (s) {
                    try {
                      s.stop();
                    } catch {
                      // ignore
                    }
                  }
                }
                return;
              }
              bgSource = bgSrc;
              ambientSource = ambSrc;
              if (timing.autoDuckMusic !== false && speechIntervals.length > 0 && activeAudioCtx) {
                soundEngine.scheduleBgDuckIntervals(
                  activeAudioCtx,
                  speechIntervals,
                  audioStartTime,
                  timing.bgMusicDuckRatio ?? 0.22
                );
              }
            });
            scheduleFallbackAudioLookahead(1.2);
          }
        }

        try {
          renderToCapture(0);
        } catch (err) {
          finishError(err instanceof Error ? err.message : 'فشل رسم الفيديو.');
          return;
        }

        let nextSlotTime = 1 / dims.fps;
        let finishing = false;
        let forceWallClock = !attachAudio || !activeAudioCtx || activeAudioCtx.state !== 'running';
        let lastAudioSeen = activeAudioCtx ? activeAudioCtx.currentTime : 0;
        let lastAudioProgressPerf = wallStartPerf;
        let maxElapsedReached = 0;
        let renderedFrameCount = 0;

        stallCheckIntervalId = window.setInterval(() => {
          if (settled || finishing || cleanedUp) return;
          const nowP = performance.now();
          const isHidden = typeof document !== 'undefined' && document.hidden;
          const renderStallLimitMs = isHidden ? 60_000 : 22_000;
          const chunkStallLimitMs = isHidden ? 60_000 : 25_000;
          if (nowP - lastRenderTickPerf > renderStallLimitMs) {
            finishError('توقف تحديث الإطارات أثناء التسجيل.');
            return;
          }
          if (totalDuration > 4 && nowP - lastChunkPerf > chunkStallLimitMs && chunks.length === 0) {
            finishError('لم يخرج مسجل المتصفح أي بيانات فيديو (MediaRecorder).');
          }
        }, 700);

        let clawatarBusy = false;
        let lastClawatarTime = 0;

        const stepFrame = () => {
          if (signal.aborted || cleanedUp || settled || finishing) return;
          if (useClawatar && clawatarBusy) return;
          window.clearTimeout(timerId);
          cancelAnimationFrame(rafId);

          const nowPerf = performance.now();
          lastRenderTickPerf = nowPerf;
          const wallElapsed = Math.max(0, (nowPerf - wallStartPerf) / 1000);

          if (!forceWallClock && activeAudioCtx) {
            if (activeAudioCtx.state === 'suspended') {
              void activeAudioCtx.resume().catch(() => undefined);
            }
            const curAudio = activeAudioCtx.currentTime;
            if (curAudio > lastAudioSeen + 0.001) {
              lastAudioSeen = curAudio;
              lastAudioProgressPerf = nowPerf;
            } else if (
              activeAudioCtx.state !== 'running' ||
              nowPerf - lastAudioProgressPerf > 260
            ) {
              forceWallClock = true;
            }
          }

          const rawAudioElapsed =
            !forceWallClock && activeAudioCtx
              ? Math.max(0, activeAudioCtx.currentTime - audioStartTime)
              : wallElapsed;

          const elapsed = Math.min(
            totalDuration,
            Math.max(maxElapsedReached, forceWallClock ? wallElapsed : rawAudioElapsed)
          );
          maxElapsedReached = elapsed;

          if (attachAudio && !masterAudioBuffer) {
            scheduleFallbackAudioLookahead(elapsed + 1.2);
          }

          const finalizeOrScheduleNext = () => {
            if (elapsed >= totalDuration) {
              finishing = true;
              const stopWatchdogMs = Math.max(8_000, Math.min(45_000, Math.round(totalDuration * 60)));
              timerId = window.setTimeout(() => {
                if (settled) return;
                try {
                  if (activeRecorder.state === 'recording') {
                    try {
                      activeRecorder.requestData?.();
                    } catch {
                      // ignore
                    }
                    activeRecorder.stop();
                  } else if (activeRecorder.state === 'inactive') {
                    finishSuccess();
                  }
                } catch {
                  finishSuccess();
                }

                stopWatchdogId = window.setTimeout(() => {
                  finishSuccess();
                }, stopWatchdogMs);
              }, 180);
              return;
            }

            const msToNext = Math.max(8, Math.min(36, (nextSlotTime - elapsed) * 1000));
            rafId = requestAnimationFrame(stepFrame);
            timerId = window.setTimeout(stepFrame, msToNext);
          };

          if (elapsed >= nextSlotTime - 0.004 || elapsed >= totalDuration) {
            const commitRenderedFrame = () => {
              if (signal.aborted || cleanedUp || settled || finishing) return;
              try {
                renderToCapture(elapsed);
              } catch (err) {
                finishError(
                  err instanceof Error ? err.message : 'حدث خطأ أثناء رسم مشهد الفيديو.'
                );
                return;
              }

              renderedFrameCount += 1;
              if (renderedFrameCount % 900 === 0) {
                pruneRendererCaches();
              }

              if (elapsed >= totalDuration || nowPerf - lastProgressEmitPerf >= 140) {
                lastProgressEmitPerf = nowPerf;
                onProgress({
                  progress: 0.04 + 0.96 * (elapsed / totalDuration),
                  currentTime: elapsed,
                  totalDuration,
                  statusText: `جارٍ تسجيل الفيديو (${Math.round((elapsed / totalDuration) * 100)}%)`,
                  stage: 'rendering',
                  engineLabel,
                  fallbackNotice: fallbackReason ?? webCodecsFailureNote,
                });
              }

              while (nextSlotTime <= elapsed + 0.004) {
                nextSlotTime += 1 / dims.fps;
              }
              finalizeOrScheduleNext();
            };

            if (useClawatar) {
              clawatarBusy = true;
              const dt = Math.max(1 / 120, Math.min(0.25, elapsed - lastClawatarTime || 1 / dims.fps));
              lastClawatarTime = elapsed;
              void stepClawatarAtGlobalTime(elapsed, dt, sSlides, sTemplate, timing, sAudio)
                .catch(() => undefined)
                .finally(() => {
                  clawatarBusy = false;
                  commitRenderedFrame();
                });
              return;
            }

            commitRenderedFrame();
            return;
          }

          finalizeOrScheduleNext();
        };

        stopWorkerTicker = createWorkerTicker(Math.round(1000 / dims.fps), stepFrame);
        rafId = requestAnimationFrame(stepFrame);
        timerId = window.setTimeout(stepFrame, 33);
      };

      activeRecorder.onstart = () => {
        window.clearTimeout(timerId);
        cancelAnimationFrame(rafId);
        beginSyncLoop();
      };

      try {
        activeRecorder.start(1000);
      } catch {
        finishError('تعذر تشغيل مسجل الفيديو على هذا الجهاز.');
        return;
      }

      timerId = window.setTimeout(() => {
        beginSyncLoop();
      }, 90);
    });
  };

  for (let dIdx = 0; dIdx < dimensionPlans.length; dIdx++) {
    const dims = dimensionPlans[dIdx];
    for (let i = 0; i < mimeCandidates.length; i++) {
      checkAborted();
      const cand = mimeCandidates[i];
      const reason =
        dIdx > 0
          ? `تم التصدير عبر المسجل الاحتياطي بدقة ${dims.label} (${cand.extension.toUpperCase()}) لضمان التوافق.`
          : webCodecsFailureNote;
      try {
        if (i > 0 || dIdx > 0 || webCodecsFailureNote) {
          onProgress({
            progress: 0.04,
            currentTime: 0,
            totalDuration,
            statusText: `جارٍ التسجيل بالمسجل الاحتياطي (${cand.extension.toUpperCase()} · ${dims.label})...`,
            stage: 'rendering',
            engineLabel: `MediaRecorder · ${cand.extension.toUpperCase()} (${dims.label})`,
            fallbackNotice: reason,
          });
        }
        return await runRecorderAttempt(cand, dims, includeAudio, reason);
      } catch (err) {
        if (signal.aborted) throw err;
        lastErr = err;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('تعذر تصدير الفيديو مع الصوت على هذا المتصفح. جرّب دقة 720p أو صيغة WebM.');
}

async function exportStoryVideoCore(
  project: QuizProject,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  options?: ExportVideoOptions
): Promise<ExportResult> {
  const scenes = project.storyScenes ?? [];
  if (scenes.length === 0) {
    throw new Error('لا توجد مشاهد قصة صالحة للتصدير.');
  }

  const checkAborted = () => {
    if (signal.aborted) {
      throw new Error('تم إلغاء التصدير.');
    }
  };
  checkAborted();

  const baseTemplate = project.template;
  const { width: baseWidth, height: baseHeight } = getCanvasDimensions(baseTemplate);
  const formatPref: ExportFormatPreference = options?.formatPreference ?? 'auto';
  const resPref: ExportResolutionPreference = options?.resolutionPreference ?? 'auto';
  const qualityTier: ExportQualityTier = options?.qualityTier ?? 'balanced';
  const includeAudio = options?.includeAudio !== false;
  const getPreviewCanvas = options?.getPreviewCanvas;

  const estDuration =
    getStoryTotalDuration(scenes, project.timing, project.storySettings, baseTemplate) || 1;
  onProgress({
    progress: 0.01,
    currentTime: 0,
    totalDuration: estDuration,
    statusText: 'جارٍ تحميل شخصيات 3D وخلفيات المشاهد والخطوط...',
    stage: 'preparing',
    engineLabel: 'جاري الفحص...',
  });

  const [capabilities] = await Promise.all([
    probeExportCapabilities(),
    ensureQuizFontsLoaded(baseTemplate.fontFamily),
    preloadStoryAssets(project),
  ]);
  checkAborted();

  let sharedAudioCtx: AudioContext | null = null;
  try {
    sharedAudioCtx = soundEngine.getContext();
  } catch {
    sharedAudioCtx = null;
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    await Promise.race([
      sharedAudioCtx.resume().catch(() => undefined),
      sleepMs(400),
    ]);
  }
  checkAborted();

  const storySyncTimeoutMs = Math.max(15_000, Math.min(120_000, scenes.length * 3000));
  let storySyncTimerId = 0;
  const syncedProject = await Promise.race([
    soundEngine.syncStoryAudioDurations(project, sharedAudioCtx ?? undefined),
    new Promise<QuizProject>((resolve) => {
      storySyncTimerId = window.setTimeout(() => resolve(project), storySyncTimeoutMs);
    }),
  ]).finally(() => {
    window.clearTimeout(storySyncTimerId);
  });
  checkAborted();

  const sScenes = syncedProject.storyScenes ?? [];
  const totalDuration = getStoryTotalDuration(
    sScenes,
    syncedProject.timing,
    syncedProject.storySettings,
    syncedProject.template
  );
  if (totalDuration <= 0) {
    throw new Error('لا توجد مشاهد قصة صالحة للتصدير.');
  }

  let masterAudioBuffer: AudioBuffer | null = null;
  if (includeAudio) {
    onProgress({
      progress: 0.03,
      currentTime: 0,
      totalDuration,
      statusText: 'جارٍ دمج أصوات الشخصيات والموسيقى التصويرية...',
      stage: 'preparing',
      engineLabel: 'تحضير الصوت',
    });
    try {
      const rendered = await soundEngine.renderOfflineStoryExportMix(syncedProject, 48000);
      masterAudioBuffer = rendered?.buffer ?? null;
    } catch {
      masterAudioBuffer = null;
    }
    checkAborted();
  }

  const dimensionPlans = resolveExportDimensionPlans(
    baseWidth,
    baseHeight,
    resPref,
    qualityTier,
    capabilities,
    totalDuration
  );
  let lastErr: unknown = null;
  let webCodecsFailureNote: string | undefined;

  const canTryWebCodecs =
    capabilities.hasWebCodecsVideo &&
    (!includeAudio || (masterAudioBuffer !== null && capabilities.hasWebCodecsAudio));

  const renderStoryAtTime = (ctx: CanvasRenderingContext2D, t: number) => {
    renderStoryFrame(ctx, t, syncedProject, false);
  };

  if (canTryWebCodecs) {
    const containerOrder: Array<'mp4' | 'webm'> =
      formatPref === 'webm'
        ? ['webm', 'mp4']
        : formatPref === 'mp4'
          ? ['mp4', 'webm']
          : capabilities.isApple || capabilities.supportsMp4WebCodecs
            ? ['mp4', 'webm']
            : ['webm', 'mp4'];

    const primaryResLabel = dimensionPlans[0]?.label;
    const primaryFormat = containerOrder[0];

    for (let dIdx = 0; dIdx < dimensionPlans.length; dIdx++) {
      const dims = dimensionPlans[dIdx];
      checkAborted();
      const plans = await probeWebCodecsPlans(
        containerOrder,
        dims,
        masterAudioBuffer,
        includeAudio
      );

      for (let i = 0; i < plans.length; i++) {
        checkAborted();
        const plan = plans[i];
        const switchedFormat = formatPref !== 'auto' && plan.container !== formatPref;
        const switchedRes = resPref !== 'auto' && dims.label !== resPref;
        const isRetryPlan = i > 0 || dIdx > 0;
        let fallbackReason: string | undefined;
        if (switchedFormat && switchedRes) {
          fallbackReason = `تم التحويل إلى ${plan.container.toUpperCase()} بدقة ${dims.label} لتوافق الجهاز.`;
        } else if (switchedFormat) {
          fallbackReason = `تم التحويل إلى صيغة ${plan.container.toUpperCase()} لعدم توفر ترميز ${formatPref.toUpperCase()} على الجهاز.`;
        } else if (switchedRes) {
          fallbackReason = `تم خفض الدقة إلى ${dims.label} لضمان استقرار الترميز على الجهاز.`;
        } else if (isRetryPlan && plan.container !== primaryFormat) {
          fallbackReason = `تم استخدام حاوية ${plan.container.toUpperCase()} البديلة لضمان التوافق.`;
        } else if (isRetryPlan && dims.label !== primaryResLabel) {
          fallbackReason = `تم استخدام دقة ${dims.label} البديلة بعد تعذر الدقة الأعلى.`;
        }

        try {
          if (isRetryPlan) {
            onProgress({
              progress: 0.04,
              currentTime: 0,
              totalDuration,
              statusText: `جارٍ المحاولة بدقة ${dims.label} (${plan.container.toUpperCase()})...`,
              stage: 'preparing',
              engineLabel: `WebCodecs · ${plan.container.toUpperCase()} (${dims.label})`,
              fallbackNotice: fallbackReason,
            });
          }
          return await encodeWithWebCodecsPlan(
            plan,
            baseWidth,
            baseHeight,
            dims,
            qualityTier,
            Boolean(fallbackReason),
            fallbackReason,
            totalDuration,
            syncedProject.slides,
            syncedProject.template,
            syncedProject.timing,
            syncedProject.audio,
            onProgress,
            signal,
            getPreviewCanvas,
            renderStoryAtTime
          );
        } catch (err) {
          if (signal.aborted) throw err;
          lastErr = err;
          webCodecsFailureNote = 'تعذر إكمال التصدير السريع، تم التحويل إلى المسجل الاحتياطي.';
        }
      }
    }
  } else if (!capabilities.hasWebCodecsVideo) {
    webCodecsFailureNote = 'المتصفح لا يدعم WebCodecs، تم استخدام مسجل MediaRecorder الاحتياطي.';
  } else if (includeAudio && masterAudioBuffer === null) {
    webCodecsFailureNote = 'تم استخدام مسجل MediaRecorder الاحتياطي لمعالجة الصوت.';
  }

  return await runMediaRecorderFallbackPipeline({
    baseWidth,
    baseHeight,
    dimensionPlans,
    formatPref,
    qualityTier,
    includeAudio,
    totalDuration,
    sharedAudioCtx,
    masterAudioBuffer,
    sAudio: syncedProject.audio,
    timing: syncedProject.timing,
    sTemplate: syncedProject.template,
    sSlides: syncedProject.slides,
    storyProject: syncedProject,
    renderFrame: renderStoryAtTime,
    webCodecsFailureNote,
    initialErr: lastErr,
    onProgress,
    signal,
    getPreviewCanvas,
  });
}

export async function exportStoryVideo(
  project: QuizProject,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  options?: ExportVideoOptions
): Promise<ExportResult> {
  const scenes = project.storyScenes ?? [];
  if (scenes.length === 0) {
    throw new Error('لا توجد مشاهد قصة صالحة للتصدير.');
  }

  const lock = exportSessionManager.acquireGlobalLock(signal);
  soundEngine.stopBgMusic();
  soundEngine.stopAmbientSound();
  soundEngine.stopAllSfxAndVoice();

  const bgTaskId = `story-export-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let lastBgPct = 1;
  beginBackgroundTask(bgTaskId, 'جارٍ تصدير فيديو القصة...', 1);
  const emitProgress = (p: ExportProgress) => {
    const pct = Math.max(0, Math.min(100, Math.round((p.progress || 0) * 100)));
    if (pct !== lastBgPct) {
      lastBgPct = pct;
      updateBackgroundTaskProgress(bgTaskId, p.statusText || 'جارٍ تصدير فيديو القصة...', pct);
    }
    onProgress(p);
  };

  let succeeded = false;
  try {
    const result = await exportStoryVideoCore(project, emitProgress, lock.signal, options);
    succeeded = true;
    return result;
  } finally {
    lock.release();
    endBackgroundTask(
      bgTaskId,
      succeeded
        ? {
            title: 'اكتمل تصدير فيديو القصة',
            body: 'أصبح فيديو القصة جاهزاً للحفظ أو النشر في كويز فورج برو.',
          }
        : undefined
    );
  }
}

export const __exporterInternals = {
  buildScheduledAudioPlan,
  buildStoryScheduledAudioPlan,
  probeWebCodecsPlans,
  resampleAudioBuffer,
  DEFAULT_EXPORT_FPS,
};
