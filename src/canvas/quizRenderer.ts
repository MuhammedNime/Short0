import {
  AnimationStyle,
  AudioSettings,
  BackgroundFilterId,
  BackgroundMotion,
  BoxBorderStyle,
  BoxShapeStyle,
  BuiltInSfxId,
  ExplanationCardStyle,
  ImageChallengeMode,
  ImageFitMode,
  OptionAppearEffect,
  OptionImagePlacement,
  PRESET_BACKDROPS,
  PresenterPoseId,
  QuestionImageInsideLayout,
  QuestionImagePlacement,
  QuestionSlide,
  ReminderMoodId,
  SceneActorStyle,
  SceneCharacterAction,
  SlideSchedule,
  SlideTransitionStyle,
  SplitScreenPreset,
  TemplateSettings,
  TimerPlacement,
  TimerVisibilityMode,
  TimingSettings,
  computeProjectTimeline,
  getCanvasDimensions,
  getEndCardDuration,
  getIntroHookDuration,
  getSlidePrizeTiers,
  getSlidesContentDuration,
  getTotalDuration,
  getVoiceSpeedRate,
  isNarrativeSlideType,
  resolveSlideEngagementCta,
} from '../types/quiz';
import { drawSmartQuizText, hasMathSyntax, measureSmartQuizTextHeight } from './mathCanvasRenderer';
import { computeAiPresenterFrameTiming } from './aiPresenterMedia';
import {
  PresenterPhase,
  computePresenterChoreography,
  drawAiPresenterVideoFrame,
  drawAnimeHeroActor,
  drawPresenterHostFrame,
  drawStickmanActor,
  preloadPresenterAssets,
  resolveAiPresenterRect,
  resolveSlidePresenterRect,
} from './presenterRenderer';
import { computeActiveCaptionState, drawDynamicCaptionsOverlay } from './captionsRenderer';
import {
  drawMemoryMemorizeProgressBar,
  drawOpticalCamouflageWordStage,
  drawSpotDiffPinpointOverlay,
} from './opticalMemoryRenderer';
import { soundEngine } from '../audio/soundEngine';
import { resolveCanvasDirection } from '../utils/videoRetention';
import { computeLiveIqHudStats } from '../utils/compilationBuilder';
import { drawQrCodeOnCanvas } from '../utils/qrMatrix';

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;

export interface TimelineSoundEvent {
  type:
    | 'introHook'
    | 'slideTransition'
    | 'sceneSfx'
    | 'questionEnter'
    | 'narrativeBeat'
    | 'optionEnter'
    | 'optionAppearSfx'
    | 'countdownTick'
    | 'heartbeat'
    | 'suspense'
    | 'fakeoutDecoy'
    | 'correctReveal'
    | 'explanationReveal'
    | 'explanationVoice'
    | 'engagementCta'
    | 'endCardEnter';
  slideIndex: number;
  optionIndex?: number;
  tickSecond?: number;
  urgent?: boolean;
  maxDuration?: number;
  sfxId?: BuiltInSfxId;
  sfxVolume?: number;
}

export type DragTargetId =
  | 'badge'
  | 'question'
  | 'options'
  | 'explanation'
  | 'timer'
  | 'brand'
  | 'presenter';

export interface StageElementHitbox {
  id: DragTargetId;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface InteractiveStageState {
  dragMode?: boolean;
  activeTarget?: DragTargetId | null;
  demoPresenterPose?: PresenterPoseId | null;
  demoPresenterAnimClock?: number;
  isLivePlayback?: boolean;
}

export interface SlideTimeInfo {
  slideIndex: number;
  slide: QuestionSlide;
  localTime: number;
  schedule: SlideSchedule;
}

export function getSlideTimeInfo(
  globalTime: number,
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template?: TemplateSettings
): SlideTimeInfo | null {
  if (slides.length === 0) return null;
  const schedules = computeProjectTimeline(slides, timing, audio, template);

  let chosen = schedules[schedules.length - 1];
  for (let i = 0; i < schedules.length; i++) {
    const s = schedules[i];
    const nextStart = i < schedules.length - 1 ? schedules[i + 1].startTime : Infinity;
    if (globalTime < nextStart) {
      chosen = s;
      break;
    }
  }

  const localTime = Math.max(0, Math.min(chosen.duration, globalTime - chosen.startTime));
  return {
    slideIndex: chosen.slideIndex,
    slide: slides[chosen.slideIndex],
    localTime,
    schedule: chosen,
  };
}

export function collectSoundEventsInInterval(
  prevTime: number,
  currTime: number,
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template?: TemplateSettings
): TimelineSoundEvent[] {
  const events: TimelineSoundEvent[] = [];
  if (currTime <= prevTime || slides.length === 0) return events;

  const schedules = computeProjectTimeline(slides, timing, audio, template);
  const introDur = getIntroHookDuration(template, timing);
  const voiceRate = getVoiceSpeedRate(timing);

  const hasInstantHookSfx = Boolean(
    !template?.hiddenLayers?.introHook &&
      template?.showIntroHook &&
      template?.introHookStyle === 'instantViral'
  );
  if ((introDur > 0 || hasInstantHookSfx) && prevTime < 0 && currTime >= 0) {
    const firstSlideStart = schedules[0]?.startTime ?? introDur;
    events.push({
      type: 'introHook',
      slideIndex: 0,
      maxDuration: hasInstantHookSfx ? 1.8 : Math.max(0.15, firstSlideStart - 0.02),
    });
  }

  for (let idx = 0; idx < schedules.length; idx++) {
    const sched = schedules[idx];
    const sIdx = sched.slideIndex;
    const slide = slides[sIdx];
    const base = sched.startTime;
    const nextSlideStart =
      idx < schedules.length - 1 ? schedules[idx + 1].startTime : base + sched.duration;
    const tQ = base + sched.tQuestionStart;
    const tOpts = sched.tOptionStarts.map((t) => base + t);
    const tThink = base + sched.tThinkingStart;
    const tSus = base + sched.tSuspenseStart;
    const tReveal = base + sched.tRevealStart;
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

    const isNarrative = isNarrativeSlideType(slide?.slideType);

    if (idx > 0 && prevTime < base && currTime >= base) {
      events.push({
        type: 'slideTransition',
        slideIndex: sIdx,
        maxDuration: Math.max(0.15, Math.min(0.45, nextSlideStart - base - 0.02)),
      });
    }

    if (slide?.sceneSfxId && slide.sceneSfxId !== 'none' && prevTime < base && currTime >= base) {
      events.push({
        type: 'sceneSfx',
        slideIndex: sIdx,
        sfxId: slide.sceneSfxId,
        sfxVolume: slide.sceneSfxVolume ?? 0.55,
        maxDuration: Math.max(0.2, Math.min(2.2, nextSlideStart - base - 0.02)),
      });
    }

    const hasDialogueOptVoice = slide?.slideType === 'dialogue' && hasAnyOptVoice;
    if (prevTime < tQ && currTime >= tQ) {
      const qMaxDur = isNarrative
        ? hasDialogueOptVoice
          ? Math.max(0.15, tOpts[0] - tQ - 0.02)
          : Math.max(0.25, nextSlideStart - tQ - 0.03)
        : slide?.voiceover?.question?.dataUrl
          ? Math.max(0.15, (hasAnyOptVoice ? tOpts[0] : tThink) - tQ - 0.02)
          : Math.max(0.15, tOpts[0] - tQ - 0.02);
      events.push({
        type: 'questionEnter',
        slideIndex: sIdx,
        maxDuration: qMaxDur,
      });
    }

    if (isNarrative) {
      if (slide?.slideType !== 'quoteCard') {
        const itemsCount = Math.max(
          0,
          Math.min(4, (slide.options || []).filter((o) => o && o.trim()).length)
        );
        for (let bIdx = 0; bIdx < itemsCount; bIdx++) {
          const tBeat = base + (sched.tOptionStarts[bIdx] ?? bIdx * 0.75);
          const nextBoundary =
            bIdx < itemsCount - 1
              ? Math.max(tBeat + 0.2, base + (sched.tOptionStarts[bIdx + 1] ?? nextSlideStart))
              : nextSlideStart;
          const oClip = slide?.slideType === 'dialogue' ? slide?.voiceover?.options?.[bIdx] : undefined;
          if (oClip?.dataUrl) {
            if (tBeat < nextSlideStart - 0.08 && prevTime < tBeat && currTime >= tBeat) {
              events.push({
                type: 'optionEnter',
                slideIndex: sIdx,
                optionIndex: bIdx,
                maxDuration: Math.max(0.15, Math.min(nextBoundary - tBeat - 0.02, nextSlideStart - tBeat - 0.02)),
              });
            }
          } else if (tBeat < nextSlideStart - 0.1 && prevTime < tBeat && currTime >= tBeat) {
            events.push({
              type: 'narrativeBeat',
              slideIndex: sIdx,
              optionIndex: bIdx,
              maxDuration: Math.max(0.12, Math.min(0.35, nextSlideStart - tBeat - 0.02)),
            });
          }
        }
      }
      if (sched.tEngagementStart !== undefined) {
        const tEng = base + sched.tEngagementStart;
        const engBound = Math.max(0.25, nextSlideStart - tEng - 0.02);
        if (tEng < nextSlideStart - 0.08 && prevTime < tEng && currTime >= tEng) {
          events.push({
            type: 'engagementCta',
            slideIndex: sIdx,
            maxDuration: engBound,
          });
        }
      }
      continue;
    }

    let optVoiceCursor = tOpts[0] ?? tQ;
    for (let oIdx = 0; oIdx < optCount; oIdx++) {
      const tOpt = tOpts[oIdx];
      const oClip = slide?.voiceover?.options?.[oIdx];
      const sameTimeAsPrev = oIdx > 0 && Math.abs(tOpt - tOpts[oIdx - 1]) < 0.01;
      let groupEndBoundary = tThink;
      for (let k = oIdx + 1; k < optCount; k++) {
        if (tOpts[k] > tOpt + 0.01) {
          groupEndBoundary = tOpts[k];
          break;
        }
      }
      const isGroupedSameStart =
        oIdx < optCount - 1 && Math.abs(tOpts[oIdx + 1] - tOpt) < 0.01;

      if (oClip?.dataUrl) {
        const scheduledStart = isGroupedSameStart || sameTimeAsPrev
          ? Math.max(tOpt, optVoiceCursor)
          : tOpt;
        const maxBound = Math.max(scheduledStart + 0.15, groupEndBoundary - 0.02);
        if (scheduledStart < maxBound - 0.04) {
          if (prevTime < scheduledStart && currTime >= scheduledStart) {
            events.push({
              type: 'optionEnter',
              slideIndex: sIdx,
              optionIndex: oIdx,
              maxDuration: Math.max(0.15, maxBound - scheduledStart),
            });
          }
          const clipDur = (oClip.duration > 0.05 ? oClip.duration : 1.0) / voiceRate;
          optVoiceCursor = Math.min(maxBound, scheduledStart + clipDur + 0.04);
        }
      } else if (!sameTimeAsPrev && prevTime < tOpt && currTime >= tOpt) {
        events.push({
          type: 'optionEnter',
          slideIndex: sIdx,
          optionIndex: oIdx,
          maxDuration: Math.max(0.15, groupEndBoundary - tOpt - 0.02),
        });
      }

      if (
        template?.optionAppearSfx &&
        template.optionAppearSfx !== 'none' &&
        !sameTimeAsPrev &&
        prevTime < tOpt &&
        currTime >= tOpt
      ) {
        events.push({
          type: 'optionAppearSfx',
          slideIndex: sIdx,
          optionIndex: oIdx,
          sfxId: template.optionAppearSfx,
          sfxVolume: template.optionAppearSfxVolume ?? 0.45,
          maxDuration: Math.max(0.1, Math.min(0.85, groupEndBoundary - tOpt - 0.02)),
        });
      }
    }

    const totalTicks = Math.floor(sched.thinkingDuration);
    const urgentThreshold = Math.max(1, Math.min(10, template?.timerUrgentThreshold ?? 3));
    const doubleBeat = Boolean(template?.timerUrgentDoubleBeat);
    for (let sec = 0; sec < totalTicks; sec++) {
      const tTick = tThink + sec;
      const tickSecond = totalTicks - sec;
      const isUrgentSec = tickSecond <= urgentThreshold;
      if (prevTime < tTick && currTime >= tTick) {
        events.push({
          type: 'countdownTick',
          slideIndex: sIdx,
          tickSecond,
          urgent: isUrgentSec,
          maxDuration: Math.max(0.08, Math.min(doubleBeat && isUrgentSec ? 0.42 : 0.88, tSus - tTick - 0.02)),
        });
      }
      if (doubleBeat && isUrgentSec) {
        const tHalf = tTick + 0.5;
        if (tHalf < tSus - 0.08 && prevTime < tHalf && currTime >= tHalf) {
          events.push({
            type: 'countdownTick',
            slideIndex: sIdx,
            tickSecond,
            urgent: true,
            maxDuration: Math.max(0.08, Math.min(0.42, tSus - tHalf - 0.02)),
          });
        }
      }
    }

    if (template?.urgentTensionMode && sched.thinkingDuration >= 1.5) {
      const hbOffsets = [2.95, 2.15, 1.45, 0.85, 0.36];
      hbOffsets.forEach((beforeEnd, hbIdx) => {
        const tHb = tSus - beforeEnd;
        if (tHb >= tThink + 0.05 && tHb < tSus - 0.12 && prevTime < tHb && currTime >= tHb) {
          events.push({
            type: 'heartbeat',
            slideIndex: sIdx,
            sfxId: 'heartbeat',
            sfxVolume: 0.38 + hbIdx * 0.07,
            maxDuration: 0.28,
          });
        }
      });
    }

    if ((timing.suspenseDuration ?? 0) > 0 && prevTime < tSus && currTime >= tSus) {
      events.push({
        type: 'suspense',
        slideIndex: sIdx,
        maxDuration: Math.max(0.15, tReveal - tSus - 0.02),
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

    if (isFakeoutSlide && tReveal < nextSlideStart - 0.6 && prevTime < tReveal && currTime >= tReveal) {
      events.push({
        type: 'fakeoutDecoy',
        slideIndex: sIdx,
        sfxId: 'glitchSnap',
        sfxVolume: 0.44,
        maxDuration: Math.max(0.18, fakeDelay - 0.04),
      });
    }

    const revealUpperBound =
      sched.tEngagementStart !== undefined
        ? Math.min(nextSlideStart, base + sched.tEngagementStart)
        : nextSlideStart;

    if (!isCliffhangerSlide && prevTime < effectiveRevealTime && currTime >= effectiveRevealTime) {
      events.push({
        type: 'correctReveal',
        slideIndex: sIdx,
        maxDuration: Math.max(0.25, revealUpperBound - effectiveRevealTime - 0.03),
      });
    }

    if (!isCliffhangerSlide && slide?.voiceover?.explanation?.dataUrl) {
      const expStart =
        effectiveRevealTime +
        (slide?.voiceover?.answer?.dataUrl
          ? (slide.voiceover.answer.duration || 1.2) / voiceRate + 0.15
          : 0.45);
      if (expStart < revealUpperBound - 0.08 && prevTime < expStart && currTime >= expStart) {
        events.push({
          type: 'explanationVoice',
          slideIndex: sIdx,
          maxDuration: Math.max(0.25, revealUpperBound - expStart - 0.03),
        });
      }
    } else if (
      !isCliffhangerSlide &&
      slide?.explanationText?.trim() &&
      template?.showExplanationOnReveal !== false
    ) {
      const expSfxTime = effectiveRevealTime + 0.45;
      if (expSfxTime < revealUpperBound - 0.25 && prevTime < expSfxTime && currTime >= expSfxTime) {
        events.push({
          type: 'explanationReveal',
          slideIndex: sIdx,
          maxDuration: Math.max(0.15, Math.min(0.85, revealUpperBound - expSfxTime - 0.04)),
        });
      }
    }

    if (sched.tEngagementStart !== undefined) {
      const tEng = base + sched.tEngagementStart;
      const engBound = Math.max(0.25, nextSlideStart - tEng - 0.02);
      if (tEng < nextSlideStart - 0.08 && prevTime < tEng && currTime >= tEng) {
        events.push({
          type: 'engagementCta',
          slideIndex: sIdx,
          maxDuration: engBound,
        });
      }
    }
  }

  const contentEnd = schedules.length > 0 ? schedules[schedules.length - 1].endTime : introDur;
  const endCardDur = getEndCardDuration(template, timing);
  if (endCardDur > 0 && prevTime < contentEnd && currTime >= contentEnd) {
    events.push({
      type: 'endCardEnter',
      slideIndex: slides.length - 1,
      maxDuration: Math.max(0.3, endCardDur - 0.05),
    });
  }

  return events;
}

// Easing helpers
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

interface AnimTransform {
  opacity: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

function computeAnimTransform(progress: number, style: AnimationStyle): AnimTransform {
  if (progress <= 0) {
    return { opacity: 0, scale: 0.8, offsetX: 0, offsetY: 0 };
  }
  if (progress >= 1) {
    return { opacity: 1, scale: 1, offsetX: 0, offsetY: 0 };
  }

  const eased = easeOutCubic(progress);
  const back = easeOutBack(progress);

  switch (style) {
    case 'scale':
      return {
        opacity: eased,
        scale: 0.78 + 0.22 * eased,
        offsetX: 0,
        offsetY: 0,
      };
    case 'pop':
      return {
        opacity: clamp01(progress * 2.2),
        scale: 0.65 + 0.35 * back,
        offsetX: 0,
        offsetY: 0,
      };
    case 'slideUp':
      return {
        opacity: eased,
        scale: 1,
        offsetX: 0,
        offsetY: (1 - eased) * 85,
      };
    case 'slideRight':
      return {
        opacity: eased,
        scale: 1,
        offsetX: -(1 - eased) * 180,
        offsetY: 0,
      };
    case 'slideLeft':
      return {
        opacity: eased,
        scale: 1,
        offsetX: (1 - eased) * 180,
        offsetY: 0,
      };
    case 'fade':
    default:
      return {
        opacity: eased,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      };
  }
}

interface OptionAppearEffectTransform {
  offsetX: number;
  offsetY: number;
  scaleMult: number;
  rotationRad: number;
  flashAlpha: number;
  flashSweep: number;
}

function computeOptionAppearEffect(
  elapsed: number,
  effect: OptionAppearEffect | undefined,
  intensity = 1
): OptionAppearEffectTransform {
  const safeEffect = effect || 'none';
  if (safeEffect === 'none' || elapsed <= 0) {
    return { offsetX: 0, offsetY: 0, scaleMult: 1, rotationRad: 0, flashAlpha: 0, flashSweep: -1 };
  }
  const dur = 0.56;
  if (elapsed >= dur) {
    return { offsetX: 0, offsetY: 0, scaleMult: 1, rotationRad: 0, flashAlpha: 0, flashSweep: -1 };
  }
  const p = clamp01(elapsed / dur);
  const decay = Math.pow(1 - p, 1.55);
  const k = Math.max(0.4, Math.min(1.5, Number.isFinite(intensity) ? intensity : 1));

  switch (safeEffect) {
    case 'shake': {
      const wave = Math.sin(p * Math.PI * 7);
      return {
        offsetX: wave * 15 * decay * k,
        offsetY: Math.cos(p * Math.PI * 5) * 4 * decay * k,
        scaleMult: 1 + 0.03 * Math.sin(p * Math.PI) * k,
        rotationRad: wave * 0.042 * decay * k,
        flashAlpha: 0,
        flashSweep: -1,
      };
    }
    case 'zoomPunch': {
      const punch = Math.sin(Math.pow(p, 0.65) * Math.PI) * decay;
      return {
        offsetX: 0,
        offsetY: 0,
        scaleMult: 1 + 0.16 * punch * k,
        rotationRad: 0,
        flashAlpha: 0.18 * punch * k,
        flashSweep: -1,
      };
    }
    case 'bouncePulse': {
      const hop = Math.abs(Math.sin(p * Math.PI * 2.5)) * decay;
      const springScale = Math.sin(p * Math.PI * 3) * decay;
      return {
        offsetX: 0,
        offsetY: -hop * 18 * k,
        scaleMult: 1 + 0.09 * springScale * k,
        rotationRad: 0,
        flashAlpha: 0,
        flashSweep: -1,
      };
    }
    case 'glowFlash': {
      const aura = Math.sin(p * Math.PI) * decay;
      return {
        offsetX: 0,
        offsetY: 0,
        scaleMult: 1 + 0.055 * aura * k,
        rotationRad: 0,
        flashAlpha: 0.55 * aura * k,
        flashSweep: p,
      };
    }
    case 'shakeAndZoom': {
      const wave = Math.sin(p * Math.PI * 6.5);
      const punch = Math.sin(Math.pow(p, 0.7) * Math.PI) * decay;
      return {
        offsetX: wave * 13 * decay * k,
        offsetY: -Math.abs(Math.sin(p * Math.PI * 2)) * 8 * decay * k,
        scaleMult: 1 + 0.15 * punch * k,
        rotationRad: wave * 0.038 * decay * k,
        flashAlpha: 0.36 * punch * k,
        flashSweep: p,
      };
    }
    default:
      return { offsetX: 0, offsetY: 0, scaleMult: 1, rotationRad: 0, flashAlpha: 0, flashSweep: -1 };
  }
}

function hexToRgba(hex: string | undefined, alpha: number): string {
  const safeAlpha = Number.isFinite(alpha) ? clamp01(alpha) : 1;
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
    }
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
    }
  }
  return `rgba(15, 23, 42, ${safeAlpha})`;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [0, 0, 0];
}

function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const k = clamp01(t);
  if (k <= 0.001) return hexA;
  if (k >= 0.999) return hexB;
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

function isColorDark(hex: string, dimOpacity = 0): boolean {
  const [r, g, b] = hexToRgbTuple(hex);
  const factor = 1 - clamp01(dimOpacity);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) * factor;
  return luma < 145;
}

function isBackgroundDark(template: TemplateSettings): boolean {
  if (template.backgroundType === 'video') {
    return true;
  }
  if (template.backgroundType === 'color') {
    return isColorDark(template.solidBgColor || '#0c0c0c', template.bgDimOpacity);
  }
  if (template.backgroundType === 'preset') {
    if (
      template.presetId === 'channelSand' ||
      template.presetId === 'parchmentGold' ||
      template.presetId === 'mintEditorial' ||
      template.presetId === 'luxuryMarble' ||
      template.presetId === 'pastelDream'
    ) {
      return template.bgDimOpacity >= 0.35;
    }
    return true;
  }
  return template.bgDimOpacity >= 0.35;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function traceBoxPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  boxStyle: BoxShapeStyle = 'flat'
): void {
  if (boxStyle === 'millionaireHex') {
    const tip = Math.min(w * 0.14, Math.max(22, h * 0.44), 48);
    ctx.beginPath();
    ctx.moveTo(x + tip, y);
    ctx.lineTo(x + w - tip, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - tip, y + h);
    ctx.lineTo(x + tip, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
    return;
  }
  if (boxStyle === 'chamfer') {
    const cut = Math.min(w * 0.12, h * 0.34, Math.max(18, r * 0.72));
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w - cut, y);
    ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x + cut, y + h);
    ctx.lineTo(x, y + h - cut);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
    return;
  }
  if (boxStyle === 'pill3d') {
    drawRoundedRect(ctx, x, y, w, h, Math.min(w, h) / 2);
    return;
  }
  if (boxStyle === 'ticket') {
    const notch = Math.min(20, Math.max(11, h * 0.14));
    const rr = Math.max(8, Math.min(r, w * 0.18, h * 0.32));
    const midY = y + h / 2;
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, midY - notch);
    ctx.arc(x + w, midY, notch, -Math.PI / 2, Math.PI / 2, true);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, midY + notch);
    ctx.arc(x, midY, notch, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
    return;
  }
  drawRoundedRect(ctx, x, y, w, h, r);
}

function applyBoxGloss(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  enhanced = false,
  boxStyle: BoxShapeStyle = 'flat'
): void {
  traceBoxPath(ctx, x, y, w, h, r, boxStyle);
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, enhanced ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.22)');
  grad.addColorStop(0.48, enhanced ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.04)');
  grad.addColorStop(1, enhanced ? 'rgba(0, 0, 0, 0.08)' : 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fill();

  if (enhanced && w > 24 && h > 24) {
    traceBoxPath(ctx, x + 3, y + 3, w - 6, h - 6, Math.max(0, r - 3), boxStyle);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function darkenHex(hex: string, amount = 0.38): string {
  const [r, g, b] = hexToRgbTuple(hex);
  const f = clamp01(1 - amount);
  return `rgb(${Math.round(r * f)}, ${Math.round(g * f)}, ${Math.round(b * f)})`;
}

function resolveBoxStrokeStyle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  borderStyle: BoxBorderStyle
): string | CanvasGradient {
  if (borderStyle === 'gradientGold' || borderStyle === 'dashedGold') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#fff3b0');
    grad.addColorStop(0.28, '#e5b84b');
    grad.addColorStop(0.5, '#9e6f18');
    grad.addColorStop(0.75, '#f6dc88');
    grad.addColorStop(1, '#c8952c');
    return grad;
  }
  if (borderStyle === 'gradientNeon') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#22d3ee');
    grad.addColorStop(0.5, '#a855f7');
    grad.addColorStop(1, '#ec4899');
    return grad;
  }
  if (borderStyle === 'metallicSilver') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, '#cbd5e1');
    grad.addColorStop(0.55, '#64748b');
    grad.addColorStop(0.8, '#f1f5f9');
    grad.addColorStop(1, '#94a3b8');
    return grad;
  }
  if (borderStyle === 'gradientSunset') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#fde047');
    grad.addColorStop(0.35, '#fb923c');
    grad.addColorStop(0.7, '#f43f5e');
    grad.addColorStop(1, '#a855f7');
    return grad;
  }
  return baseColor;
}

function drawStyledBoxContainer(
  ctx: CanvasRenderingContext2D,
  params: {
    x: number;
    y: number;
    w: number;
    h: number;
    radius: number;
    fillColorHex: string;
    fillRgba: string;
    opacity: number;
    borderColor: string;
    borderWidth: number;
    boxStyle: BoxShapeStyle;
    borderStyle: BoxBorderStyle;
    boxGloss: boolean;
    enhanced: boolean;
    shadowIntensity: number;
    glowIntensity: number;
    isHighlighted?: boolean;
    shadowOffsetY?: number;
    drawFill?: boolean;
    drawBorder?: boolean;
    wingExtensions?: boolean;
  }
): void {
  const {
    x,
    y,
    w,
    h,
    radius,
    fillColorHex,
    fillRgba,
    opacity,
    borderColor,
    borderWidth,
    boxStyle,
    borderStyle,
    boxGloss,
    enhanced,
    shadowIntensity,
    glowIntensity,
    isHighlighted = false,
    shadowOffsetY = 9,
    drawFill = true,
    drawBorder = true,
    wingExtensions = false,
  } = params;

  const isMillionaire = boxStyle === 'millionaireHex';

  // Optional side wing lines for Millionaire hexagonal frames (clamped so wings stay strictly within stage margins)
  if (isMillionaire && wingExtensions && drawBorder) {
    ctx.save();
    const wingLen = 44;
    const wingGradL = ctx.createLinearGradient(x - wingLen, 0, x, 0);
    wingGradL.addColorStop(0, 'rgba(229, 184, 75, 0)');
    wingGradL.addColorStop(1, borderColor || '#e5b84b');
    ctx.strokeStyle = wingGradL;
    ctx.lineWidth = Math.max(2.5, borderWidth * 0.65);
    ctx.beginPath();
    ctx.moveTo(x - wingLen, y + h / 2);
    ctx.lineTo(x + 2, y + h / 2);
    ctx.stroke();

    const wingGradR = ctx.createLinearGradient(x + w, 0, x + w + wingLen, 0);
    wingGradR.addColorStop(0, borderColor || '#e5b84b');
    wingGradR.addColorStop(1, 'rgba(229, 184, 75, 0)');
    ctx.strokeStyle = wingGradR;
    ctx.beginPath();
    ctx.moveTo(x + w - 2, y + h / 2);
    ctx.lineTo(x + w + wingLen, y + h / 2);
    ctx.stroke();
    ctx.restore();
  }

  if (drawFill) {
    // 1. Optional Outer Glow / Enhanced Halo
    if (glowIntensity > 0.02 || isHighlighted) {
      const gAlpha = isHighlighted ? Math.max(0.32, glowIntensity * 0.45) : glowIntensity * 0.34;
      traceBoxPath(ctx, x - 6, y - 6, w + 12, h + 12, radius + 4, boxStyle);
      ctx.fillStyle = hexToRgba(borderColor || '#EDD6A2', clamp01(gAlpha));
      ctx.fill();
    } else if (enhanced && boxStyle === 'flat') {
      traceBoxPath(ctx, x - 5, y - 5, w + 10, h + 10, radius + 4, boxStyle);
      ctx.fillStyle = hexToRgba(borderColor || '#FFFFFF', 0.14);
      ctx.fill();
    }

    // 2. Drop Shadow
    if (shadowIntensity > 0.02) {
      const sOff = Math.round(shadowOffsetY * Math.min(1.5, Math.max(0.2, shadowIntensity)));
      traceBoxPath(ctx, x, y + sOff, w, h, radius, boxStyle);
      const baseAlpha = enhanced ? 0.34 : 0.22;
      ctx.fillStyle = `rgba(0, 0, 0, ${clamp01(baseAlpha * shadowIntensity).toFixed(3)})`;
      ctx.fill();
    }

    // 2B. Stacked Backing Card for layeredCard
    if (boxStyle === 'layeredCard') {
      ctx.save();
      traceBoxPath(ctx, x + 9, y + 10, w, h, radius, 'flat');
      ctx.fillStyle = hexToRgba(borderColor || '#d4a73a', 0.32);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(borderColor || '#d4a73a', 0.72);
      ctx.lineWidth = Math.max(2, borderWidth * 0.55);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 3D Extruded Bottom Lip for bevel3d / pill3d
    if (boxStyle === 'bevel3d' || boxStyle === 'pill3d') {
      const lipDepth = boxStyle === 'pill3d' ? 9 : 11;
      traceBoxPath(ctx, x, y + lipDepth, w, h, radius, boxStyle);
      ctx.fillStyle = darkenHex(fillColorHex, 0.44);
      ctx.fill();
    }

    // 4. Main Box Body Fill
    traceBoxPath(ctx, x, y, w, h, radius, boxStyle);
    if (boxStyle === 'glass') {
      const glassGrad = ctx.createLinearGradient(x, y, x + w, y + h);
      const baseAlpha = Math.max(0.22, Math.min(0.75, opacity * 0.65));
      glassGrad.addColorStop(0, hexToRgba(fillColorHex, Math.min(0.85, baseAlpha + 0.14)));
      glassGrad.addColorStop(0.5, hexToRgba(fillColorHex, baseAlpha));
      glassGrad.addColorStop(1, hexToRgba(fillColorHex, Math.min(0.85, baseAlpha + 0.08)));
      ctx.fillStyle = glassGrad;
      ctx.fill();

      // Frosted specular streak
      ctx.save();
      traceBoxPath(ctx, x, y, w, h, radius, boxStyle);
      ctx.clip();
      const streak = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
      streak.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
      streak.addColorStop(0.45, 'rgba(255, 255, 255, 0.05)');
      streak.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = streak;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (boxStyle === 'neon') {
      ctx.save();
      ctx.shadowColor = borderColor || '#22d3ee';
      ctx.shadowBlur = Math.round(14 + glowIntensity * 26);
      ctx.fillStyle = fillRgba;
      ctx.fill();
      ctx.restore();
    } else if (boxStyle === 'minimalOutline') {
      ctx.fillStyle = hexToRgba(fillColorHex, Math.min(opacity, 0.26));
      ctx.fill();
    } else if (boxStyle === 'broadcastBar') {
      const bGrad = ctx.createLinearGradient(0, y, 0, y + h);
      bGrad.addColorStop(0, hexToRgba(fillColorHex, Math.min(1, opacity)));
      bGrad.addColorStop(0.52, fillRgba);
      bGrad.addColorStop(1, darkenHex(fillColorHex, 0.34));
      ctx.fillStyle = bGrad;
      ctx.fill();

      // Side broadcast accent stripes
      ctx.save();
      traceBoxPath(ctx, x, y, w, h, radius, boxStyle);
      ctx.clip();
      ctx.fillStyle = borderColor || '#fbbf24';
      ctx.fillRect(x, y, 10, h);
      ctx.fillRect(x + w - 10, y, 10, h);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(x, y, w, 4);
      ctx.restore();
    } else if (boxStyle === 'pill3d') {
      const pGrad = ctx.createLinearGradient(0, y, 0, y + h);
      pGrad.addColorStop(0, hexToRgba(fillColorHex, Math.min(1, opacity)));
      pGrad.addColorStop(0.55, fillRgba);
      pGrad.addColorStop(1, darkenHex(fillColorHex, 0.22));
      ctx.fillStyle = pGrad;
      ctx.fill();
    } else if (boxStyle === 'millionaireHex' || boxStyle === 'chamfer') {
      const hexGrad = ctx.createLinearGradient(0, y, 0, y + h);
      hexGrad.addColorStop(0, hexToRgba(fillColorHex, Math.min(1, opacity)));
      hexGrad.addColorStop(0.5, fillRgba);
      hexGrad.addColorStop(1, darkenHex(fillColorHex, 0.28));
      ctx.fillStyle = hexGrad;
      ctx.fill();
    } else {
      ctx.fillStyle = fillRgba;
      ctx.fill();
    }

    // 5. Recessed Inner Hollow or Special Inner Detail
    if (boxStyle === 'inset') {
      ctx.save();
      traceBoxPath(ctx, x, y, w, h, radius, boxStyle);
      ctx.clip();

      const topShadow = ctx.createLinearGradient(0, y, 0, y + Math.min(40, h * 0.42));
      topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      topShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topShadow;
      ctx.fillRect(x, y, w, Math.min(40, h * 0.42));

      const botLight = ctx.createLinearGradient(0, y + h - Math.min(28, h * 0.3), 0, y + h);
      botLight.addColorStop(0, 'rgba(255, 255, 255, 0)');
      botLight.addColorStop(1, 'rgba(255, 255, 255, 0.22)');
      ctx.fillStyle = botLight;
      ctx.fillRect(x, y + h - Math.min(28, h * 0.3), w, Math.min(28, h * 0.3));

      if (w > 24 && h > 24) {
        traceBoxPath(ctx, x + 5, y + 5, w - 10, h - 10, Math.max(0, radius - 5), boxStyle);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    } else if (boxStyle === 'ticket' && w > 80 && h > 40) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(borderColor || '#FFFFFF', 0.38);
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x + 26, y + 10);
      ctx.lineTo(x + 26, y + h - 10);
      ctx.moveTo(x + w - 26, y + 10);
      ctx.lineTo(x + w - 26, y + h - 10);
      ctx.stroke();
      ctx.restore();
    } else if ((boxGloss || enhanced) && boxStyle !== 'neon' && boxStyle !== 'minimalOutline') {
      applyBoxGloss(ctx, x, y, w, h, radius, enhanced, boxStyle);
    }
  }

  // 6. Box Border Styling
  if (drawBorder && (borderWidth > 0 || boxStyle === 'minimalOutline' || borderStyle === 'cornerBrackets')) {
    const effLineW = Math.max(boxStyle === 'minimalOutline' ? 3 : 1.5, borderWidth);
    ctx.save();
    if (boxStyle === 'neon' || glowIntensity > 0.25) {
      ctx.shadowColor = borderColor || '#22d3ee';
      ctx.shadowBlur = Math.round((boxStyle === 'neon' ? 16 : 8) + glowIntensity * 20);
    }

    if (borderStyle === 'dashedGold') {
      ctx.setLineDash([14, 8]);
    }

    traceBoxPath(ctx, x, y, w, h, radius, boxStyle);
    ctx.strokeStyle = resolveBoxStrokeStyle(ctx, x, y, w, h, borderColor, borderStyle);
    ctx.lineWidth = borderStyle === 'cornerBrackets' ? Math.max(1.5, effLineW * 0.45) : effLineW;
    ctx.stroke();
    ctx.setLineDash([]);

    if (borderStyle === 'cornerBrackets' && w > 40 && h > 40) {
      const bLen = Math.min(28, Math.min(w, h) * 0.24);
      const bOff = 4;
      ctx.strokeStyle = borderColor || '#fb7185';
      ctx.lineWidth = Math.max(4, effLineW + 1.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x - bOff, y + bLen);
      ctx.lineTo(x - bOff, y - bOff);
      ctx.lineTo(x + bLen, y - bOff);
      // Top-right
      ctx.moveTo(x + w - bLen, y - bOff);
      ctx.lineTo(x + w + bOff, y - bOff);
      ctx.lineTo(x + w + bOff, y + bLen);
      // Bottom-left
      ctx.moveTo(x - bOff, y + h - bLen);
      ctx.lineTo(x - bOff, y + h + bOff);
      ctx.lineTo(x + bLen, y + h + bOff);
      // Bottom-right
      ctx.moveTo(x + w - bLen, y + h + bOff);
      ctx.lineTo(x + w + bOff, y + h + bOff);
      ctx.lineTo(x + w + bOff, y + h - bLen);
      ctx.stroke();
    } else if (borderStyle === 'double' && w > 28 && h > 28) {
      ctx.shadowBlur = 0;
      traceBoxPath(ctx, x + 7, y + 7, w - 14, h - 14, Math.max(0, radius - 6), boxStyle);
      ctx.strokeStyle = hexToRgba(borderColor || '#FFFFFF', 0.65);
      ctx.lineWidth = Math.max(1.5, effLineW * 0.42);
      ctx.stroke();
    } else if (boxStyle === 'neon' && w > 18 && h > 18) {
      ctx.shadowBlur = 0;
      traceBoxPath(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(0, radius - 2), boxStyle);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if ((boxStyle === 'millionaireHex' || boxStyle === 'chamfer') && w > 28 && h > 28) {
      ctx.shadowBlur = 0;
      traceBoxPath(ctx, x + 5, y + 5, w - 10, h - 10, Math.max(0, radius - 5), boxStyle);
      ctx.strokeStyle = 'rgba(255, 244, 196, 0.32)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }
}

const wrapCache = new Map<string, string[]>();

export function clearRendererCaches(): void {
  wrapCache.clear();
  bgCacheKey = '';
}

/** Lightweight periodic trim for multi-minute 16:9 exports without dropping cached backdrop */
export function pruneRendererCaches(): void {
  if (wrapCache.size > 300) {
    wrapCache.clear();
  }
}

export async function ensureQuizFontsLoaded(primaryFont = 'Cairo'): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const families = Array.from(new Set([primaryFont, 'Cairo', 'Tajawal', 'Amiri', 'JetBrains Mono']));
  const loads: Promise<unknown>[] = [];
  for (const fam of families) {
    const weights = fam === 'JetBrains Mono' ? ['700', '800'] : ['400', '700', '800'];
    const sizes = fam === 'JetBrains Mono' ? ['42px', '64px'] : ['34px', '52px'];
    for (const w of weights) {
      for (const sz of sizes) {
        try {
          loads.push(document.fonts.load(`${w} ${sz} '${fam}'`).catch(() => []));
        } catch {
          // ignore
        }
      }
    }
  }
  const waitFonts = Promise.all([document.fonts.ready.catch(() => undefined), ...loads]).catch(
    () => undefined
  );
  const timeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 3500);
  });
  await Promise.race([waitFonts, timeout]);
  wrapCache.clear();
}

export function wrapArabicText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const safeMaxW = Math.max(40, maxWidth);
  const key = `${ctx.font}|${Math.round(safeMaxW)}|${text}`;
  const cached = wrapCache.get(key);
  if (cached) return cached;

  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let currentLine = words[0];
    for (let i = 1; i < words.length; i++) {
      const testLine = `${currentLine} ${words[i]}`;
      if (ctx.measureText(testLine).width <= safeMaxW) {
        currentLine = testLine;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }

  if (wrapCache.size >= 500) {
    wrapCache.clear();
  }
  wrapCache.set(key, lines);
  return lines;
}

function getOptionBadgeLabel(index: number, style: TemplateSettings['optionLabelStyle']): string {
  if (style === 'arabic') return ['أ', 'ب', 'ج', 'د'][index] ?? '';
  if (style === 'numbers') return String(index + 1);
  if (style === 'english') return ['A', 'B', 'C', 'D'][index] ?? '';
  return '';
}

const imageCache = new Map<string, HTMLImageElement>();
let blurPassCanvasA: HTMLCanvasElement | null = null;
let blurPassCanvasB: HTMLCanvasElement | null = null;

const splitVideoElementCache = new Map<string, HTMLVideoElement>();
function getSplitScreenVideoElement(src?: string): HTMLVideoElement | null {
  const clean = (src || '').trim();
  if (!clean || typeof document === 'undefined') return null;
  let vid = splitVideoElementCache.get(clean);
  if (!vid) {
    vid = document.createElement('video');
    vid.src = clean;
    vid.muted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    splitVideoElementCache.set(clean, vid);
  }
  return vid;
}

const templateBgVideoElementCache = new Map<string, HTMLVideoElement>();
function getTemplateBgVideoElement(src?: string): HTMLVideoElement | null {
  const clean = (src || '').trim();
  if (!clean || typeof document === 'undefined') return null;
  let vid = templateBgVideoElementCache.get(clean);
  if (!vid) {
    vid = document.createElement('video');
    vid.src = clean;
    vid.muted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.crossOrigin = 'anonymous';
    templateBgVideoElementCache.set(clean, vid);
  }
  return vid;
}

async function seekVideoElementToTime(vid: HTMLVideoElement, targetTimeSec: number): Promise<void> {
  if (vid.readyState < 2) {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        vid.removeEventListener('loadeddata', finish);
        vid.removeEventListener('canplay', finish);
        vid.removeEventListener('error', finish);
        window.clearTimeout(tId);
        resolve();
      };
      const tId = window.setTimeout(finish, 1800);
      vid.addEventListener('loadeddata', finish);
      vid.addEventListener('canplay', finish);
      vid.addEventListener('error', finish);
      try {
        vid.load();
      } catch {
        finish();
      }
    });
  }

  const dur = Number.isFinite(vid.duration) && vid.duration > 0.15 ? vid.duration : 0;
  if (dur <= 0) return;
  const targetT = ((targetTimeSec % dur) + dur) % dur;
  if (Math.abs(vid.currentTime - targetT) <= 0.025) return;

  try {
    if (!vid.paused) vid.pause();
  } catch {
    // ignore
  }

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      vid.removeEventListener('seeked', finish);
      vid.removeEventListener('error', finish);
      window.clearTimeout(tId);
      resolve();
    };
    const tId = window.setTimeout(finish, 260);
    vid.addEventListener('seeked', finish);
    vid.addEventListener('error', finish);
    try {
      vid.currentTime = targetT;
    } catch {
      finish();
    }
  });
}

export async function seekTemplateBgVideoForExportFrame(
  globalTime: number,
  template: TemplateSettings,
  slides?: QuestionSlide[],
  timing?: TimingSettings,
  audio?: AudioSettings
): Promise<void> {
  if (template.backgroundType === 'video' && template.customBgVideoDataUrl) {
    const vid = getTemplateBgVideoElement(template.customBgVideoDataUrl);
    if (vid) {
      await seekVideoElementToTime(vid, globalTime);
    }
  }
  if (slides && slides.length > 0 && timing && audio) {
    const info = getSlideTimeInfo(globalTime, slides, timing, audio, template);
    if (info?.slide?.slideBgVideoDataUrl) {
      const slideVid = getTemplateBgVideoElement(info.slide.slideBgVideoDataUrl);
      if (slideVid) {
        await seekVideoElementToTime(slideVid, info.localTime);
      }
    }
  }
}

function drawImageWithFit(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  fit: ImageFitMode = 'cover'
): void {
  if (srcW <= 0 || srcH <= 0 || w <= 0 || h <= 0) return;
  if (fit === 'contain') {
    const scale = Math.min(w / srcW, h / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;
    ctx.drawImage(img, 0, 0, srcW, srcH, dx, dy, dw, dh);
  } else {
    const scale = Math.max(w / srcW, h / srcH);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (srcW - sw) / 2;
    const sy = (srcH - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
}

function drawBlurredChallengeImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  blurStrength: number,
  mysteryAlpha: number,
  fontStack: string,
  fit: ImageFitMode = 'cover',
  imgMode: ImageChallengeMode = 'normal',
  revealProgress01 = 1
): void {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;

  if (imgMode === 'zoomOutReveal') {
    const t = easeOutCubic(clamp01(revealProgress01));
    const zoom = 3.2 - 2.2 * t;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(zoom, zoom);
    drawImageWithFit(ctx, img, natW, natH, -w / 2, -h / 2, w, h, fit);
    ctx.restore();
    if (revealProgress01 < 0.96) {
      ctx.save();
      ctx.globalAlpha *= 0.85 * (1 - revealProgress01);
      ctx.font = `800 ${Math.max(18, Math.round(Math.min(w, h) * 0.11))}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#EDD6A2';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 8;
      ctx.fillText('خمّن ما في الصورة 🔍', x + w / 2, y + h - 10);
      ctx.restore();
    }
    return;
  }

  if (imgMode === 'tileGridReveal') {
    drawImageWithFit(ctx, img, natW, natH, x, y, w, h, fit);
    if (revealProgress01 < 0.99) {
      const cols = 3;
      const rows = 2;
      const order = [0, 4, 2, 5, 1, 3]; // Engaging criss-cross reveal order
      const openCount = Math.floor(clamp01(revealProgress01) * (cols * rows));
      const tileW = w / cols;
      const tileH = h / rows;

      ctx.save();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const rank = order.indexOf(idx);
          const localOpen = clamp01(revealProgress01 * (cols * rows) - rank);
          if (rank < openCount && localOpen >= 1) continue;
          const tileAlpha = 1 - easeOutCubic(localOpen);
          if (tileAlpha <= 0.02) continue;

          const tx = x + c * tileW;
          const ty = y + r * tileH;
          ctx.save();
          ctx.globalAlpha *= tileAlpha;
          ctx.fillStyle = (r + c) % 2 === 0 ? '#0f172a' : '#1e293b';
          ctx.fillRect(tx + 1, ty + 1, tileW - 2, tileH - 2);
          ctx.strokeStyle = 'rgba(237, 214, 162, 0.55)';
          ctx.lineWidth = 2;
          ctx.strokeRect(tx + 1.5, ty + 1.5, tileW - 3, tileH - 3);

          ctx.font = `900 ${Math.max(18, Math.round(Math.min(tileW, tileH) * 0.42))}px ${fontStack}`;
          ctx.fillStyle = '#EDD6A2';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('؟', tx + tileW / 2, ty + tileH / 2 + 2);
          ctx.restore();
        }
      }
      ctx.restore();
    }
    return;
  }

  if (imgMode === 'pixelMosaicReveal') {
    const t = easeOutCubic(clamp01(revealProgress01));
    if (t >= 0.96 || typeof document === 'undefined') {
      drawImageWithFit(ctx, img, natW, natH, x, y, w, h, fit);
      return;
    }
    if (!blurPassCanvasA) blurPassCanvasA = document.createElement('canvas');
    const maxBlockDiv = Math.max(8, Math.round(Math.max(14, blurStrength) * 0.9));
    const blockDiv = Math.max(1, Math.round(maxBlockDiv * (1 - t) + 1));
    const pixW = Math.max(6, Math.round(w / blockDiv));
    const pixH = Math.max(6, Math.round(h / blockDiv));
    blurPassCanvasA.width = pixW;
    blurPassCanvasA.height = pixH;
    const pctx = blurPassCanvasA.getContext('2d');
    if (pctx) {
      pctx.imageSmoothingEnabled = true;
      pctx.imageSmoothingQuality = 'medium';
      pctx.clearRect(0, 0, pixW, pixH);
      drawImageWithFit(pctx, img, natW, natH, 0, 0, pixW, pixH, fit);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(blurPassCanvasA, x, y, w, h);
      ctx.restore();
    } else {
      drawImageWithFit(ctx, img, natW, natH, x, y, w, h, fit);
    }
    if (t < 0.9) {
      ctx.save();
      ctx.globalAlpha *= 0.88 * (1 - t);
      ctx.font = `800 ${Math.max(17, Math.round(Math.min(w, h) * 0.1))}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#FACC15';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 8;
      ctx.fillText('خمّن قبل اكتمال البكسل 👾', x + w / 2, y + h - 10);
      ctx.restore();
    }
    return;
  }

  if (blurStrength <= 0.8 || typeof document === 'undefined') {
    drawImageWithFit(ctx, img, natW, natH, x, y, w, h, fit);
    return;
  }

  // Deterministic 2-stage bilinear downscale/upscale blur (artifact-free across all mobile WebViews & exports)
  if (!blurPassCanvasA) blurPassCanvasA = document.createElement('canvas');
  if (!blurPassCanvasB) blurPassCanvasB = document.createElement('canvas');

  const div = Math.max(2, blurStrength * 0.72);
  const smallW = Math.max(5, Math.round(w / div));
  const smallH = Math.max(5, Math.round(h / div));
  const midW = Math.max(smallW * 2, Math.round(w / Math.max(2, div * 0.45)));
  const midH = Math.max(smallH * 2, Math.round(h / Math.max(2, div * 0.45)));

  blurPassCanvasA.width = midW;
  blurPassCanvasA.height = midH;
  const ctxA = blurPassCanvasA.getContext('2d');
  if (ctxA) {
    ctxA.imageSmoothingEnabled = true;
    ctxA.imageSmoothingQuality = 'high';
    ctxA.clearRect(0, 0, midW, midH);
    drawImageWithFit(ctxA, img, natW, natH, 0, 0, midW, midH, fit);
  }

  blurPassCanvasB.width = smallW;
  blurPassCanvasB.height = smallH;
  const ctxB = blurPassCanvasB.getContext('2d');
  if (ctxB && ctxA) {
    ctxB.imageSmoothingEnabled = true;
    ctxB.imageSmoothingQuality = 'high';
    ctxB.clearRect(0, 0, smallW, smallH);
    ctxB.drawImage(blurPassCanvasA, 0, 0, smallW, smallH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(blurPassCanvasB, x, y, w, h);
    ctx.restore();
  } else {
    drawImageWithFit(ctx, img, natW, natH, x, y, w, h, fit);
  }

  if (mysteryAlpha > 0.04) {
    ctx.save();
    ctx.globalAlpha *= clamp01(mysteryAlpha);
    ctx.fillStyle = 'rgba(8, 12, 24, 0.24)';
    ctx.fillRect(x, y, w, h);

    const badgeR = Math.max(26, Math.min(44, Math.min(w, h) * 0.18));
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 214, 162, 0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = `900 ${Math.round(badgeR * 1.15)}px ${fontStack}`;
    ctx.fillStyle = '#EDD6A2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('؟', cx, cy + 2);
    ctx.restore();
  }
}

function drawEnhancedStageImageFrame(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  slideImg: HTMLImageElement | null,
  revealSlideImg: HTMLImageElement | null,
  isRevealed: boolean,
  revealImgFade: number,
  revealElapsed: number,
  localTime: number,
  slideDuration: number,
  x: number,
  y: number,
  w: number,
  h: number,
  activeBlur: number,
  mysteryAlpha: number,
  fontStack: string,
  imgFit: ImageFitMode,
  imgMode: ImageChallengeMode,
  challengeRevealProg: number
): void {
  const activeBackdropImg =
    isRevealed && revealSlideImg && revealImgFade > 0.5 ? revealSlideImg : slideImg ?? revealSlideImg;

  if (template.imageSmartBackdrop && activeBackdropImg) {
    const natBW = activeBackdropImg.naturalWidth || activeBackdropImg.width || 1;
    const natBH = activeBackdropImg.naturalHeight || activeBackdropImg.height || 1;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(1.18, 1.18);
    if (typeof document !== 'undefined') {
      if (!blurPassCanvasA) blurPassCanvasA = document.createElement('canvas');
      const sw = Math.max(12, Math.round(w / 10));
      const sh = Math.max(12, Math.round(h / 10));
      blurPassCanvasA.width = sw;
      blurPassCanvasA.height = sh;
      const bctx = blurPassCanvasA.getContext('2d');
      if (bctx) {
        bctx.imageSmoothingEnabled = true;
        bctx.imageSmoothingQuality = 'high';
        bctx.clearRect(0, 0, sw, sh);
        drawImageWithFit(bctx, activeBackdropImg, natBW, natBH, 0, 0, sw, sh, 'cover');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(blurPassCanvasA, -w / 2, -h / 2, w, h);
      } else {
        drawImageWithFit(ctx, activeBackdropImg, natBW, natBH, -w / 2, -h / 2, w, h, 'cover');
      }
    } else {
      drawImageWithFit(ctx, activeBackdropImg, natBW, natBH, -w / 2, -h / 2, w, h, 'cover');
    }
    ctx.fillStyle = 'rgba(6, 10, 22, 0.36)';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }

  const useKbZoom = Boolean(template.imageCinematicZoom) && imgMode === 'normal';
  const kbScale = useKbZoom
    ? 1 + 0.08 * clamp01(localTime / Math.max(2, slideDuration))
    : 1;

  ctx.save();
  if (useKbZoom && kbScale > 1.0005) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(kbScale, kbScale);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }

  if (slideImg) {
    drawBlurredChallengeImage(
      ctx,
      slideImg,
      x,
      y,
      w,
      h,
      activeBlur,
      mysteryAlpha,
      fontStack,
      imgFit,
      imgMode,
      challengeRevealProg
    );
  }
  if (isRevealed && revealSlideImg && revealImgFade > 0.01) {
    ctx.save();
    ctx.globalAlpha *= revealImgFade;
    drawBlurredChallengeImage(
      ctx,
      revealSlideImg,
      x,
      y,
      w,
      h,
      0,
      0,
      fontStack,
      imgFit,
      'normal',
      1
    );
    ctx.restore();
  }
  ctx.restore();

  if (template.imageCinematicZoom && isRevealed && revealSlideImg && revealElapsed < 0.85) {
    const shT = clamp01(revealElapsed / 0.72);
    const sweepX = x - w * 0.3 + (w * 1.6) * easeOutCubic(shT);
    const shGrad = ctx.createLinearGradient(sweepX - 75, y, sweepX + 75, y + h);
    shGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    shGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.38 * Math.sin(shT * Math.PI)).toFixed(3)})`);
    shGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.save();
    ctx.fillStyle = shGrad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
}

function loadImageCached(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (res: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(res);
    };
    const timer = window.setTimeout(() => done(null), 8000);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(src, img);
      done(img);
    };
    img.onerror = () => done(null);
    img.src = src;
  });
}

function getCachedImage(src?: string): HTMLImageElement | null {
  if (!src) return null;
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }
  void loadImageCached(src);
  return null;
}

function getTemplateBgSrc(template: TemplateSettings): string {
  if (template.backgroundType === 'custom' && template.customBgDataUrl) {
    return template.customBgDataUrl;
  }
  if (template.backgroundType === 'preset') {
    const preset = PRESET_BACKDROPS.find((p) => p.id === template.presetId) ?? PRESET_BACKDROPS[0];
    if (template.aspectRatio === '16:9' && preset.wideSrc) {
      return preset.wideSrc;
    }
    return preset.src ?? '';
  }
  return '';
}

export async function preloadTemplateBackground(
  template: TemplateSettings,
  slides?: QuestionSlide[]
): Promise<HTMLImageElement | null> {
  const tasks: Promise<unknown>[] = [];
  const bgSrc = getTemplateBgSrc(template);
  const bgPromise = bgSrc ? loadImageCached(bgSrc) : Promise.resolve(null);
  tasks.push(bgPromise);

  if (template.brandLogoDataUrl) {
    tasks.push(loadImageCached(template.brandLogoDataUrl));
  }

  if (slides && slides.length > 0) {
    for (const s of slides) {
      if (s.imageDataUrl) {
        tasks.push(loadImageCached(s.imageDataUrl));
      }
      if (s.revealImageDataUrl) {
        tasks.push(loadImageCached(s.revealImageDataUrl));
      }
      if (s.slideBgDataUrl) {
        tasks.push(loadImageCached(s.slideBgDataUrl));
      }
      if (s.slideBgVideoDataUrl) {
        const sVid = getTemplateBgVideoElement(s.slideBgVideoDataUrl);
        if (sVid && sVid.readyState < 2) {
          tasks.push(
            new Promise<void>((resolve) => {
              let done = false;
              const finish = () => {
                if (done) return;
                done = true;
                sVid.removeEventListener('loadeddata', finish);
                sVid.removeEventListener('canplay', finish);
                sVid.removeEventListener('error', finish);
                window.clearTimeout(tId);
                resolve();
              };
              const tId = window.setTimeout(finish, 2400);
              sVid.addEventListener('loadeddata', finish);
              sVid.addEventListener('canplay', finish);
              sVid.addEventListener('error', finish);
              try {
                sVid.load();
              } catch {
                finish();
              }
            })
          );
        }
      }
      if (Array.isArray(s.optionImages)) {
        for (const oi of s.optionImages) {
          if (oi?.dataUrl) {
            tasks.push(loadImageCached(oi.dataUrl));
          }
        }
      }
    }
  }

  if (template.backgroundType === 'video' && template.customBgVideoDataUrl) {
    const vid = getTemplateBgVideoElement(template.customBgVideoDataUrl);
    if (vid && vid.readyState < 2) {
      tasks.push(
        new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            vid.removeEventListener('loadeddata', finish);
            vid.removeEventListener('canplay', finish);
            vid.removeEventListener('error', finish);
            window.clearTimeout(tId);
            resolve();
          };
          const tId = window.setTimeout(finish, 2400);
          vid.addEventListener('loadeddata', finish);
          vid.addEventListener('canplay', finish);
          vid.addEventListener('error', finish);
          try {
            vid.load();
          } catch {
            finish();
          }
        })
      );
    }
  }

  tasks.push(preloadPresenterAssets(template, slides));

  await Promise.all(tasks);
  return bgPromise;
}

function getLoadedBackgroundImage(template: TemplateSettings): HTMLImageElement | null {
  return getCachedImage(getTemplateBgSrc(template));
}

// Fast resolved loader (countdown renders deterministically via vector typography for 1:1 preview/export)
export function preloadTimerVideo(): Promise<HTMLVideoElement | null> {
  return Promise.resolve(null);
}

let bgCacheCanvas: HTMLCanvasElement | null = null;
let bgCacheKey = '';

function drawProceduralPresetDecor(
  bctx: CanvasRenderingContext2D,
  presetId: string,
  W: number,
  H: number
): void {
  if (presetId === 'millionaire' || presetId === 'tvShowGold' || presetId === 'royalPurple') {
    const isMill = presetId === 'millionaire';
    const isRoyal = presetId === 'royalPurple';
    const beamColor = isMill
      ? 'rgba(110, 170, 255, 0.14)'
      : isRoyal
        ? 'rgba(192, 132, 252, 0.16)'
        : 'rgba(250, 204, 21, 0.13)';
    for (const srcX of [W * 0.12, W * 0.88]) {
      const grad = bctx.createLinearGradient(srcX, 0, W * 0.5, H * 0.72);
      grad.addColorStop(0, beamColor);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = grad;
      bctx.beginPath();
      bctx.moveTo(srcX - 70, 0);
      bctx.lineTo(srcX + 70, 0);
      bctx.lineTo(W * 0.5 + W * 0.38, H * 0.85);
      bctx.lineTo(W * 0.5 - W * 0.38, H * 0.85);
      bctx.closePath();
      bctx.fill();
    }

    bctx.save();
    bctx.strokeStyle = isMill
      ? 'rgba(229, 184, 75, 0.11)'
      : isRoyal
        ? 'rgba(251, 191, 36, 0.12)'
        : 'rgba(250, 204, 21, 0.09)';
    bctx.lineWidth = 2;
    const cx = W * 0.5;
    const cy = H * 0.42;
    for (const r of [W * 0.22, W * 0.34, W * 0.48]) {
      bctx.beginPath();
      bctx.arc(cx, cy, r, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'neonCyber' || presetId === 'crimsonArena') {
    const isCrimson = presetId === 'crimsonArena';
    bctx.save();
    bctx.strokeStyle = isCrimson ? 'rgba(244, 63, 94, 0.08)' : 'rgba(34, 211, 238, 0.07)';
    bctx.lineWidth = 1.5;
    const step = 90;
    for (let x = 0; x <= W; x += step) {
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, H);
      bctx.stroke();
    }
    for (let y = 0; y <= H; y += step) {
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    }
    const glow1 = bctx.createRadialGradient(W * 0.2, H * 0.2, 20, W * 0.2, H * 0.2, W * 0.45);
    glow1.addColorStop(0, isCrimson ? 'rgba(244, 63, 94, 0.22)' : 'rgba(34, 211, 238, 0.18)');
    glow1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = glow1;
    bctx.fillRect(0, 0, W, H);

    const glow2 = bctx.createRadialGradient(W * 0.82, H * 0.78, 20, W * 0.82, H * 0.78, W * 0.45);
    glow2.addColorStop(0, isCrimson ? 'rgba(251, 146, 60, 0.16)' : 'rgba(236, 72, 153, 0.16)');
    glow2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = glow2;
    bctx.fillRect(0, 0, W, H);
    bctx.restore();
  } else if (presetId === 'arcticCyan') {
    bctx.save();
    const aurora = bctx.createLinearGradient(0, 0, W, H * 0.65);
    aurora.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    aurora.addColorStop(0.5, 'rgba(186, 230, 253, 0.08)');
    aurora.addColorStop(1, 'rgba(14, 165, 233, 0)');
    bctx.fillStyle = aurora;
    bctx.fillRect(0, 0, W, H);
    bctx.strokeStyle = 'rgba(186, 230, 253, 0.12)';
    bctx.lineWidth = 2;
    for (const r of [W * 0.28, W * 0.46]) {
      bctx.beginPath();
      bctx.arc(W * 0.5, H * 0.28, r, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'sunsetCinema') {
    bctx.save();
    const sunGlow = bctx.createRadialGradient(W * 0.5, H * 0.26, 20, W * 0.5, H * 0.26, W * 0.56);
    sunGlow.addColorStop(0, 'rgba(251, 146, 60, 0.26)');
    sunGlow.addColorStop(0.55, 'rgba(244, 63, 94, 0.12)');
    sunGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = sunGlow;
    bctx.fillRect(0, 0, W, H);
    bctx.restore();
  } else if (presetId === 'ramadanLantern') {
    bctx.save();
    bctx.strokeStyle = 'rgba(234, 179, 8, 0.28)';
    bctx.lineWidth = 3;
    bctx.strokeRect(26, 26, W - 52, H - 52);
    bctx.strokeStyle = 'rgba(234, 179, 8, 0.14)';
    bctx.lineWidth = 1.5;
    bctx.strokeRect(42, 42, W - 84, H - 84);
    // Subtle eight-point stars in corners
    const stars = [
      [88, 88],
      [W - 88, 88],
      [88, H - 88],
      [W - 88, H - 88],
    ];
    bctx.fillStyle = 'rgba(253, 230, 138, 0.16)';
    for (const [sx, sy] of stars) {
      bctx.save();
      bctx.translate(sx, sy);
      bctx.fillRect(-16, -16, 32, 32);
      bctx.rotate(Math.PI / 4);
      bctx.fillRect(-16, -16, 32, 32);
      bctx.restore();
    }
    bctx.restore();
  } else if (presetId === 'mintEditorial') {
    bctx.save();
    bctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    bctx.beginPath();
    bctx.arc(W * 0.14, H * 0.16, W * 0.22, 0, Math.PI * 2);
    bctx.fill();
    bctx.beginPath();
    bctx.arc(W * 0.88, H * 0.84, W * 0.26, 0, Math.PI * 2);
    bctx.fill();
    bctx.restore();
  } else if (presetId === 'parchmentGold') {
    bctx.save();
    bctx.strokeStyle = 'rgba(181, 132, 40, 0.35)';
    bctx.lineWidth = 4;
    bctx.strokeRect(28, 28, W - 56, H - 56);
    bctx.strokeStyle = 'rgba(181, 132, 40, 0.22)';
    bctx.lineWidth = 2;
    bctx.strokeRect(42, 42, W - 84, H - 84);
    bctx.restore();
  } else if (presetId === 'playfulKids') {
    bctx.save();
    const bubbles = [
      { x: 0.16, y: 0.18, r: 120, c: 'rgba(255,255,255,0.08)' },
      { x: 0.85, y: 0.24, r: 90, c: 'rgba(250,204,21,0.1)' },
      { x: 0.18, y: 0.82, r: 140, c: 'rgba(56,189,248,0.1)' },
      { x: 0.82, y: 0.74, r: 105, c: 'rgba(255,255,255,0.08)' },
    ];
    for (const b of bubbles) {
      bctx.beginPath();
      bctx.arc(W * b.x, H * b.y, b.r, 0, Math.PI * 2);
      bctx.fillStyle = b.c;
      bctx.fill();
    }
    bctx.restore();
  } else if (presetId === 'quizProSignature') {
    bctx.save();
    for (const sx of [W * 0.14, W * 0.86]) {
      const ray = bctx.createLinearGradient(sx, 0, W * 0.5, H * 0.7);
      ray.addColorStop(0, 'rgba(0, 176, 80, 0.20)');
      ray.addColorStop(0.55, 'rgba(212, 167, 58, 0.08)');
      ray.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = ray;
      bctx.beginPath();
      bctx.moveTo(sx - 55, 0);
      bctx.lineTo(sx + 55, 0);
      bctx.lineTo(W * 0.5 + W * 0.34, H * 0.82);
      bctx.lineTo(W * 0.5 - W * 0.34, H * 0.82);
      bctx.closePath();
      bctx.fill();
    }
    bctx.strokeStyle = 'rgba(212, 167, 58, 0.14)';
    bctx.lineWidth = 2;
    const dcx = W * 0.5;
    const dcy = H * 0.38;
    for (const r of [W * 0.2, W * 0.34, W * 0.48]) {
      bctx.beginPath();
      bctx.moveTo(dcx, dcy - r);
      bctx.lineTo(dcx + r, dcy);
      bctx.lineTo(dcx, dcy + r);
      bctx.lineTo(dcx - r, dcy);
      bctx.closePath();
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'desertMirage') {
    bctx.save();
    const sunGrad = bctx.createRadialGradient(W * 0.5, H * 0.25, 16, W * 0.5, H * 0.25, W * 0.44);
    sunGrad.addColorStop(0, 'rgba(251, 191, 36, 0.30)');
    sunGrad.addColorStop(0.5, 'rgba(234, 88, 12, 0.14)');
    sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = sunGrad;
    bctx.fillRect(0, 0, W, H);
    // Layered desert dunes silhouette at lower third
    bctx.fillStyle = 'rgba(124, 45, 18, 0.28)';
    bctx.beginPath();
    bctx.moveTo(0, H * 0.78);
    bctx.quadraticCurveTo(W * 0.28, H * 0.68, W * 0.56, H * 0.77);
    bctx.quadraticCurveTo(W * 0.82, H * 0.84, W, H * 0.74);
    bctx.lineTo(W, H);
    bctx.lineTo(0, H);
    bctx.closePath();
    bctx.fill();
    bctx.fillStyle = 'rgba(28, 13, 6, 0.42)';
    bctx.beginPath();
    bctx.moveTo(0, H * 0.86);
    bctx.quadraticCurveTo(W * 0.35, H * 0.78, W * 0.7, H * 0.87);
    bctx.quadraticCurveTo(W * 0.88, H * 0.91, W, H * 0.84);
    bctx.lineTo(W, H);
    bctx.lineTo(0, H);
    bctx.closePath();
    bctx.fill();
    bctx.restore();
  } else if (presetId === 'matrixTerminal') {
    bctx.save();
    bctx.strokeStyle = 'rgba(34, 197, 94, 0.10)';
    bctx.lineWidth = 2;
    const cols = 16;
    const colStep = W / cols;
    for (let i = 1; i < cols; i++) {
      const x = i * colStep;
      const dashOffset = (i * 79) % 140;
      bctx.setLineDash([14, 10, 4, 16]);
      bctx.lineDashOffset = dashOffset;
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, H);
      bctx.stroke();
    }
    bctx.setLineDash([]);
    bctx.strokeStyle = 'rgba(74, 222, 128, 0.22)';
    bctx.lineWidth = 3;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.restore();
  } else if (presetId === 'tokyoDrift') {
    bctx.save();
    const sunCx = W * 0.5;
    const sunCy = H * 0.34;
    const sunR = W * 0.24;
    const sGrad = bctx.createLinearGradient(0, sunCy - sunR, 0, sunCy + sunR);
    sGrad.addColorStop(0, 'rgba(244, 114, 182, 0.34)');
    sGrad.addColorStop(1, 'rgba(251, 146, 60, 0.16)');
    bctx.fillStyle = sGrad;
    bctx.beginPath();
    bctx.arc(sunCx, sunCy, sunR, 0, Math.PI * 2);
    bctx.fill();
    // Perspective synthwave grid in bottom 32%
    const horizonY = H * 0.68;
    bctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
    bctx.lineWidth = 1.6;
    for (let i = -8; i <= 8; i++) {
      bctx.beginPath();
      bctx.moveTo(W * 0.5 + i * (W * 0.045), horizonY);
      bctx.lineTo(W * 0.5 + i * (W * 0.16), H);
      bctx.stroke();
    }
    for (let r = 0; r < 6; r++) {
      const y = horizonY + Math.pow(r / 5, 1.45) * (H - horizonY);
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'luxuryMarble') {
    bctx.save();
    bctx.strokeStyle = 'rgba(197, 155, 39, 0.16)';
    bctx.lineWidth = 3;
    for (let v = 0; v < 5; v++) {
      bctx.beginPath();
      const startY = H * (0.12 + v * 0.18);
      bctx.moveTo(0, startY);
      bctx.bezierCurveTo(
        W * 0.32,
        startY - 60 + v * 25,
        W * 0.68,
        startY + 80 - v * 20,
        W,
        startY + 35
      );
      bctx.stroke();
    }
    bctx.strokeStyle = 'rgba(197, 155, 39, 0.28)';
    bctx.lineWidth = 3;
    bctx.strokeRect(26, 26, W - 52, H - 52);
    bctx.restore();
  } else if (presetId === 'oceanAbyss') {
    bctx.save();
    const caustic = bctx.createRadialGradient(W * 0.5, H * 0.15, 20, W * 0.5, H * 0.15, W * 0.6);
    caustic.addColorStop(0, 'rgba(34, 211, 238, 0.22)');
    caustic.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = caustic;
    bctx.fillRect(0, 0, W, H);
    bctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    bctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const wy = H * (0.64 + i * 0.08);
      bctx.beginPath();
      bctx.moveTo(0, wy);
      bctx.bezierCurveTo(W * 0.33, wy - 44, W * 0.66, wy + 44, W, wy);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'galacticRose') {
    bctx.save();
    const neb1 = bctx.createRadialGradient(W * 0.25, H * 0.25, 20, W * 0.25, H * 0.25, W * 0.52);
    neb1.addColorStop(0, 'rgba(244, 114, 182, 0.22)');
    neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = neb1;
    bctx.fillRect(0, 0, W, H);
    const neb2 = bctx.createRadialGradient(W * 0.78, H * 0.72, 20, W * 0.78, H * 0.72, W * 0.5);
    neb2.addColorStop(0, 'rgba(192, 132, 252, 0.20)');
    neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = neb2;
    bctx.fillRect(0, 0, W, H);
    bctx.strokeStyle = 'rgba(251, 207, 232, 0.10)';
    bctx.lineWidth = 2;
    bctx.beginPath();
    bctx.ellipse(W * 0.5, H * 0.45, W * 0.44, H * 0.18, -0.22, 0, Math.PI * 2);
    bctx.stroke();
    bctx.restore();
  } else if (presetId === 'espressoLounge') {
    bctx.save();
    bctx.strokeStyle = 'rgba(217, 119, 6, 0.15)';
    bctx.lineWidth = 2.5;
    for (const r of [W * 0.2, W * 0.34, W * 0.48]) {
      bctx.beginPath();
      bctx.arc(W * 0.5, H * 0.48, r, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
    bctx.lineWidth = 3;
    bctx.strokeRect(30, 30, W - 60, H - 60);
    bctx.restore();
  } else if (presetId === 'comicPop') {
    bctx.save();
    const cx = W * 0.5;
    const cy = H * 0.45;
    const rayCount = 16;
    const outerR = Math.max(W, H) * 0.9;
    bctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
    for (let i = 0; i < rayCount; i++) {
      const a0 = (i * Math.PI * 2) / rayCount;
      const a1 = a0 + Math.PI / rayCount / 1.5;
      bctx.beginPath();
      bctx.moveTo(cx, cy);
      bctx.lineTo(cx + Math.cos(a0) * outerR, cy + Math.sin(a0) * outerR);
      bctx.lineTo(cx + Math.cos(a1) * outerR, cy + Math.sin(a1) * outerR);
      bctx.closePath();
      bctx.fill();
    }
    bctx.restore();
  } else if (presetId === 'stealthCarbon') {
    bctx.save();
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    bctx.lineWidth = 2;
    const step = 36;
    for (let i = -H; i < W + H; i += step) {
      bctx.beginPath();
      bctx.moveTo(i, 0);
      bctx.lineTo(i + H, H);
      bctx.stroke();
    }
    // Twin crimson racing edge bars
    bctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
    bctx.fillRect(0, 0, 10, H);
    bctx.fillRect(W - 10, 0, 10, H);
    bctx.restore();
  } else if (presetId === 'auroraBorealis') {
    bctx.save();
    const a1 = bctx.createLinearGradient(0, 0, W, H * 0.55);
    a1.addColorStop(0, 'rgba(45, 212, 191, 0.24)');
    a1.addColorStop(0.5, 'rgba(129, 140, 248, 0.16)');
    a1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = a1;
    bctx.beginPath();
    bctx.moveTo(0, H * 0.12);
    bctx.bezierCurveTo(W * 0.35, H * 0.32, W * 0.68, H * 0.04, W, H * 0.26);
    bctx.lineTo(W, H * 0.62);
    bctx.bezierCurveTo(W * 0.65, H * 0.4, W * 0.32, H * 0.68, 0, H * 0.45);
    bctx.closePath();
    bctx.fill();
    bctx.restore();
  } else if (presetId === 'goldenQuizShow') {
    bctx.save();
    for (const sx of [W * 0.2, W * 0.8]) {
      const beam = bctx.createLinearGradient(sx, 0, W * 0.5, H * 0.78);
      beam.addColorStop(0, 'rgba(251, 191, 36, 0.22)');
      beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
      bctx.fillStyle = beam;
      bctx.beginPath();
      bctx.moveTo(sx - 60, 0);
      bctx.lineTo(sx + 60, 0);
      bctx.lineTo(W * 0.5 + W * 0.36, H * 0.84);
      bctx.lineTo(W * 0.5 - W * 0.36, H * 0.84);
      bctx.closePath();
      bctx.fill();
    }
    bctx.restore();
  } else if (presetId === 'pastelDream') {
    bctx.save();
    const clouds = [
      { x: 0.2, y: 0.16, r: W * 0.25, c: 'rgba(244, 114, 182, 0.14)' },
      { x: 0.82, y: 0.28, r: W * 0.22, c: 'rgba(192, 132, 252, 0.14)' },
      { x: 0.22, y: 0.82, r: W * 0.26, c: 'rgba(125, 211, 252, 0.14)' },
      { x: 0.8, y: 0.78, r: W * 0.2, c: 'rgba(251, 191, 36, 0.10)' },
    ];
    for (const cl of clouds) {
      bctx.beginPath();
      bctx.arc(W * cl.x, H * cl.y, cl.r, 0, Math.PI * 2);
      bctx.fillStyle = cl.c;
      bctx.fill();
    }
    bctx.restore();
  } else if (presetId === 'samuraiInk') {
    bctx.save();
    const sunGrad = bctx.createRadialGradient(W * 0.5, H * 0.29, 10, W * 0.5, H * 0.29, W * 0.26);
    sunGrad.addColorStop(0, 'rgba(220, 38, 38, 0.34)');
    sunGrad.addColorStop(0.85, 'rgba(220, 38, 38, 0.18)');
    sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = sunGrad;
    bctx.beginPath();
    bctx.arc(W * 0.5, H * 0.29, W * 0.26, 0, Math.PI * 2);
    bctx.fill();
    bctx.strokeStyle = 'rgba(212, 167, 58, 0.24)';
    bctx.lineWidth = 3;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.restore();
  } else if (presetId === 'darkCinematic') {
    bctx.save();
    // Subtle anamorphic silver flare & cinema letterbox hairline border
    const flare = bctx.createLinearGradient(0, H * 0.34, W, H * 0.34);
    flare.addColorStop(0, 'rgba(148, 163, 184, 0)');
    flare.addColorStop(0.5, 'rgba(148, 163, 184, 0.14)');
    flare.addColorStop(1, 'rgba(148, 163, 184, 0)');
    bctx.fillStyle = flare;
    bctx.fillRect(0, H * 0.33, W, 14);
    bctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    bctx.lineWidth = 2;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.restore();
  } else if (presetId === 'luxuryGold') {
    bctx.save();
    const glow = bctx.createRadialGradient(W * 0.5, H * 0.32, 20, W * 0.5, H * 0.32, W * 0.52);
    glow.addColorStop(0, 'rgba(212, 175, 55, 0.24)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = glow;
    bctx.fillRect(0, 0, W, H);
    bctx.strokeStyle = 'rgba(212, 175, 55, 0.32)';
    bctx.lineWidth = 3;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.strokeStyle = 'rgba(212, 175, 55, 0.16)';
    bctx.lineWidth = 1.5;
    bctx.strokeRect(40, 40, W - 80, H - 80);
    // Art-Deco corner diamonds
    bctx.fillStyle = 'rgba(252, 211, 77, 0.28)';
    for (const [cx, cy] of [
      [40, 40],
      [W - 40, 40],
      [40, H - 40],
      [W - 40, H - 40],
    ]) {
      bctx.save();
      bctx.translate(cx, cy);
      bctx.rotate(Math.PI / 4);
      bctx.fillRect(-10, -10, 20, 20);
      bctx.restore();
    }
    bctx.restore();
  } else if (presetId === 'scienceLab') {
    bctx.save();
    // Atomic orbital ellipses + subtle hex reticle grid
    const cx = W * 0.5;
    const cy = H * 0.36;
    bctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    bctx.lineWidth = 2;
    for (const ang of [0, Math.PI / 3, -Math.PI / 3]) {
      bctx.beginPath();
      bctx.ellipse(cx, cy, W * 0.38, H * 0.12, ang, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    for (const [nx, ny] of [
      [0.14, 0.14],
      [0.86, 0.18],
      [0.16, 0.84],
      [0.84, 0.82],
    ]) {
      bctx.beginPath();
      bctx.arc(W * nx, H * ny, 7, 0, Math.PI * 2);
      bctx.fill();
    }
    bctx.restore();
  } else if (presetId === 'natureEmerald') {
    bctx.save();
    bctx.strokeStyle = 'rgba(74, 222, 128, 0.14)';
    bctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) {
      bctx.beginPath();
      bctx.arc(W * 0.1, H * 0.12, W * (0.22 + i * 0.1), 0, Math.PI * 0.65);
      bctx.stroke();
      bctx.beginPath();
      bctx.arc(W * 0.9, H * 0.88, W * (0.22 + i * 0.1), Math.PI, Math.PI * 1.65);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'minimalClean') {
    bctx.save();
    bctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
    bctx.lineWidth = 2;
    bctx.strokeRect(28, 28, W - 56, H - 56);
    bctx.strokeStyle = 'rgba(15, 23, 42, 0.05)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    bctx.moveTo(60, H * 0.08);
    bctx.lineTo(W - 60, H * 0.08);
    bctx.moveTo(60, H * 0.92);
    bctx.lineTo(W - 60, H * 0.92);
    bctx.stroke();
    bctx.restore();
  } else if (presetId === 'modernStudio') {
    bctx.save();
    const band = bctx.createLinearGradient(0, 0, W, H);
    band.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
    band.addColorStop(0.5, 'rgba(129, 140, 248, 0.04)');
    band.addColorStop(1, 'rgba(56, 189, 248, 0.12)');
    bctx.fillStyle = band;
    bctx.beginPath();
    bctx.moveTo(0, H * 0.18);
    bctx.lineTo(W, 0);
    bctx.lineTo(W, H * 0.42);
    bctx.lineTo(0, H * 0.6);
    bctx.closePath();
    bctx.fill();
    bctx.restore();
  } else if (presetId === 'gamingArena') {
    bctx.save();
    // Esports HUD corner brackets & chevron rails
    bctx.strokeStyle = 'rgba(168, 85, 247, 0.42)';
    bctx.lineWidth = 5;
    const m = 30;
    const len = 64;
    const corners: [number, number, number, number][] = [
      [m, m, 1, 1],
      [W - m, m, -1, 1],
      [m, H - m, 1, -1],
      [W - m, H - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      bctx.beginPath();
      bctx.moveTo(cx + dx * len, cy);
      bctx.lineTo(cx, cy);
      bctx.lineTo(cx, cy + dy * len);
      bctx.stroke();
    }
    bctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
    bctx.lineWidth = 2;
    bctx.strokeRect(46, 46, W - 92, H - 92);
    bctx.restore();
  } else if (presetId === 'techBlue') {
    bctx.save();
    bctx.strokeStyle = 'rgba(96, 165, 250, 0.12)';
    bctx.lineWidth = 2;
    const step = 120;
    for (let y = step; y < H; y += step) {
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(W * 0.22, y);
      bctx.lineTo(W * 0.28, y - 28);
      bctx.lineTo(W * 0.72, y - 28);
      bctx.lineTo(W * 0.78, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'bookArchive') {
    bctx.save();
    // Classic notebook / book margin rules at low opacity
    bctx.strokeStyle = 'rgba(146, 64, 14, 0.10)';
    bctx.lineWidth = 1.5;
    for (let y = 110; y < H - 80; y += 64) {
      bctx.beginPath();
      bctx.moveTo(42, y);
      bctx.lineTo(W - 42, y);
      bctx.stroke();
    }
    bctx.strokeStyle = 'rgba(180, 83, 9, 0.24)';
    bctx.lineWidth = 3;
    bctx.strokeRect(28, 28, W - 56, H - 56);
    bctx.restore();
  } else if (presetId === 'mysteryVault') {
    bctx.save();
    const cx = W * 0.5;
    const cy = H * 0.35;
    bctx.strokeStyle = 'rgba(167, 139, 250, 0.14)';
    bctx.lineWidth = 2;
    for (const r of [W * 0.16, W * 0.27, W * 0.39, W * 0.52]) {
      bctx.beginPath();
      bctx.arc(cx, cy, r, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'vintageClassic') {
    bctx.save();
    bctx.strokeStyle = 'rgba(217, 119, 6, 0.28)';
    bctx.lineWidth = 4;
    bctx.strokeRect(26, 26, W - 52, H - 52);
    bctx.setLineDash([12, 10]);
    bctx.lineWidth = 2;
    bctx.strokeRect(42, 42, W - 84, H - 84);
    bctx.setLineDash([]);
    bctx.restore();
  } else if (presetId === 'obsidianRoyal' || presetId === 'midnightCobalt' || presetId === 'championsNight') {
    bctx.save();
    const beam = bctx.createRadialGradient(W * 0.5, 0, 10, W * 0.5, 0, H * 0.65);
    beam.addColorStop(0, presetId === 'midnightCobalt' ? 'rgba(250, 204, 21, 0.16)' : 'rgba(56, 189, 248, 0.18)');
    beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = beam;
    bctx.fillRect(0, 0, W, H * 0.7);
    bctx.strokeStyle = presetId === 'midnightCobalt' ? 'rgba(250, 204, 21, 0.28)' : 'rgba(56, 189, 248, 0.24)';
    bctx.lineWidth = 3;
    bctx.strokeRect(26, 26, W - 52, H - 52);
    bctx.restore();
  } else if (presetId === 'rubyVelvet' || presetId === 'noirCinema16x9') {
    bctx.save();
    const spot = bctx.createRadialGradient(W * 0.5, H * 0.28, 20, W * 0.5, H * 0.28, W * 0.55);
    spot.addColorStop(0, 'rgba(245, 158, 11, 0.16)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = spot;
    bctx.fillRect(0, 0, W, H);
    bctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
    bctx.lineWidth = 3;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.restore();
  } else if (presetId === 'cyberGoldHud' || presetId === 'neonSynthWave') {
    bctx.save();
    bctx.strokeStyle = presetId === 'cyberGoldHud' ? 'rgba(250, 204, 21, 0.20)' : 'rgba(236, 72, 153, 0.22)';
    bctx.lineWidth = 2;
    for (let y = Math.round(H * 0.56); y < H; y += 44) {
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    }
    bctx.strokeStyle = 'rgba(34, 211, 238, 0.24)';
    bctx.lineWidth = 3;
    bctx.strokeRect(24, 24, W - 48, H - 48);
    bctx.restore();
  } else if (presetId === 'desertCrescent' || presetId === 'emeraldMosque') {
    bctx.save();
    const cx = W * 0.5;
    const cy = H * 0.24;
    bctx.strokeStyle = 'rgba(212, 175, 55, 0.22)';
    bctx.lineWidth = 2.5;
    for (let k = 0; k < 2; k++) {
      bctx.save();
      bctx.translate(cx, cy);
      bctx.rotate((k * Math.PI) / 4);
      const sz = W * 0.22;
      bctx.strokeRect(-sz / 2, -sz / 2, sz, sz);
      bctx.restore();
    }
    bctx.strokeRect(28, 28, W - 56, H - 56);
    bctx.restore();
  } else if (presetId === 'papyrusScroll' || presetId === 'ivoryEditorial' || presetId === 'forestSage') {
    bctx.save();
    bctx.strokeStyle = presetId === 'forestSage' ? 'rgba(22, 163, 74, 0.14)' : 'rgba(120, 53, 15, 0.16)';
    bctx.lineWidth = 3;
    bctx.strokeRect(28, 28, W - 56, H - 56);
    bctx.lineWidth = 1.5;
    bctx.strokeRect(42, 42, W - 84, H - 84);
    bctx.restore();
  } else if (presetId === 'quantumPhysics' || presetId === 'lavenderStudio') {
    bctx.save();
    bctx.strokeStyle = presetId === 'quantumPhysics' ? 'rgba(6, 182, 212, 0.18)' : 'rgba(167, 139, 250, 0.18)';
    bctx.lineWidth = 2;
    for (const ang of [0, Math.PI / 4, -Math.PI / 4]) {
      bctx.beginPath();
      bctx.ellipse(W * 0.5, H * 0.34, W * 0.4, H * 0.14, ang, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.restore();
  } else if (presetId === 'volcanicMagma' || presetId === 'candyPop3D') {
    bctx.save();
    const glow = bctx.createRadialGradient(W * 0.5, H * 0.85, 20, W * 0.5, H * 0.85, W * 0.6);
    glow.addColorStop(0, presetId === 'volcanicMagma' ? 'rgba(249, 115, 22, 0.24)' : 'rgba(250, 204, 21, 0.20)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = glow;
    bctx.fillRect(0, 0, W, H);
    bctx.restore();
  }
}

function applyBackdropFilterPixels(
  bctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  filterId: BackgroundFilterId,
  intensity: number
): void {
  const amt = Math.max(0, Math.min(1, intensity));
  if (filterId === 'none' || amt <= 0.01) return;

  try {
    const imgData = bctx.getImageData(0, 0, W, H);
    const d = imgData.data;
    const len = d.length;
    const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

    for (let i = 0; i < len; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      let nr = r;
      let ng = g;
      let nb = b;

      if (filterId === 'grayscale') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        nr = r + (lum - r) * amt;
        ng = g + (lum - g) * amt;
        nb = b + (lum - b) * amt;
      } else if (filterId === 'sepia') {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        nr = r + (sr - r) * amt;
        ng = g + (sg - g) * amt;
        nb = b + (sb - b) * amt;
      } else if (filterId === 'warm') {
        nr = r + 28 * amt;
        ng = g + 10 * amt;
        nb = b - 22 * amt;
      } else if (filterId === 'cool') {
        nr = r - 20 * amt;
        ng = g + 6 * amt;
        nb = b + 30 * amt;
      } else if (filterId === 'highContrast') {
        const factor = 1 + 0.68 * amt;
        nr = (r - 128) * factor + 128;
        ng = (g - 128) * factor + 128;
        nb = (b - 128) * factor + 128;
      } else if (filterId === 'vintage') {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        const fadedR = sr * 0.9 + 18;
        const fadedG = sg * 0.88 + 14;
        const fadedB = sb * 0.8 + 10;
        nr = r + (fadedR - r) * amt * 0.85;
        ng = g + (fadedG - g) * amt * 0.85;
        nb = b + (fadedB - b) * amt * 0.85;
      }

      d[i] = clamp255(nr);
      d[i + 1] = clamp255(ng);
      d[i + 2] = clamp255(nb);
    }
    bctx.putImageData(imgData, 0, 0);
  } catch {
    // Tainted cross-origin fallback ignored safely
  }

  if (filterId === 'vintage' || filterId === 'warm') {
    const vig = bctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.25,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(
      1,
      filterId === 'vintage'
        ? `rgba(28, 18, 10, ${(0.52 * amt).toFixed(3)})`
        : `rgba(45, 20, 6, ${(0.28 * amt).toFixed(3)})`
    );
    bctx.fillStyle = vig;
    bctx.fillRect(0, 0, W, H);
  }
}

interface BackgroundTensionInfo {
  difficulty?: string;
  progress01?: number;
}

function isProceduralMotionLoop(
  motion: BackgroundMotion
): motion is
  | 'bouncingBallLoop'
  | 'neonTunnel'
  | 'auroraWaves'
  | 'ringEscape'
  | 'synthwaveGrid'
  | 'matrixQuiz'
  | 'dynamicTension' {
  return (
    motion === 'bouncingBallLoop' ||
    motion === 'neonTunnel' ||
    motion === 'auroraWaves' ||
    motion === 'ringEscape' ||
    motion === 'synthwaveGrid' ||
    motion === 'matrixQuiz' ||
    motion === 'dynamicTension'
  );
}

function drawCachedBackdrop(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  W: number,
  H: number,
  tensionInfo?: BackgroundTensionInfo,
  isPreview = true
): void {
  const motion: BackgroundMotion = template.bgMotion || 'none';
  const bgFilter: BackgroundFilterId = template.bgFilter || 'none';
  const bgFilterIntensity = clamp01(template.bgFilterIntensity ?? 0.65);

  if (template.backgroundType === 'video' && template.customBgVideoDataUrl) {
    ctx.fillStyle = template.solidBgColor || '#0c0c0c';
    ctx.fillRect(0, 0, W, H);
    const vid = getTemplateBgVideoElement(template.customBgVideoDataUrl);
    if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      const vDur = Number.isFinite(vid.duration) && vid.duration > 0.2 ? vid.duration : 10;
      const targetT = ((globalTime % vDur) + vDur) % vDur;
      if (Math.abs(vid.currentTime - targetT) > (isPreview ? 0.22 : 0.08)) {
        try {
          vid.currentTime = targetT;
        } catch {
          // ignore buffering seek error
        }
      }
      ctx.save();
      if (motion === 'slowZoom' || motion === 'zoomAndParticles') {
        const zoom = 1 + 0.06 * (0.5 + 0.5 * Math.sin(globalTime * 0.42 - Math.PI / 2));
        const panX = Math.sin(globalTime * 0.25) * 14;
        const panY = Math.cos(globalTime * 0.22) * 10;
        ctx.translate(W / 2 + panX, H / 2 + panY);
        ctx.scale(zoom, zoom);
        drawImageWithFit(ctx, vid, vid.videoWidth, vid.videoHeight, -W / 2, -H / 2, W, H, 'cover');
      } else {
        drawImageWithFit(ctx, vid, vid.videoWidth, vid.videoHeight, 0, 0, W, H, 'cover');
      }
      ctx.restore();
    }

    if (template.bgDimOpacity > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${clamp01(template.bgDimOpacity)})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (bgFilter !== 'none') {
      ctx.save();
      if (bgFilter === 'warm') {
        ctx.fillStyle = `rgba(245, 158, 11, ${(0.18 * bgFilterIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      } else if (bgFilter === 'cool') {
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.18 * bgFilterIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      } else if (bgFilter === 'sepia' || bgFilter === 'vintage') {
        ctx.fillStyle = `rgba(180, 130, 70, ${(0.22 * bgFilterIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      } else if (bgFilter === 'grayscale') {
        ctx.fillStyle = `rgba(15, 23, 42, ${(0.24 * bgFilterIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      } else if (bgFilter === 'highContrast') {
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.2 * bgFilterIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }

    if (motion === 'particles' || motion === 'zoomAndParticles') {
      drawAmbientParticles(ctx, template, globalTime, W, H);
    } else if (isProceduralMotionLoop(motion)) {
      drawBackgroundMotionLoop(ctx, motion, template, globalTime, W, H, tensionInfo);
    }
    return;
  }

  const bgImg = template.backgroundType !== 'color' ? getLoadedBackgroundImage(template) : null;
  const imgSrc = bgImg ? getTemplateBgSrc(template) : '';
  const nextKey = [
    W,
    H,
    template.backgroundType,
    template.presetId,
    template.solidBgColor,
    template.bgDimOpacity.toFixed(3),
    bgFilter,
    bgFilterIntensity.toFixed(2),
    imgSrc,
    bgImg ? '1' : '0',
  ].join('|');

  if (typeof document !== 'undefined') {
    if (!bgCacheCanvas) {
      bgCacheCanvas = document.createElement('canvas');
    }
    if (bgCacheCanvas.width !== W || bgCacheCanvas.height !== H) {
      bgCacheCanvas.width = W;
      bgCacheCanvas.height = H;
      bgCacheKey = '';
    }

    if (bgCacheKey !== nextKey) {
      const bctx = bgCacheCanvas.getContext('2d', { alpha: false });
      if (bctx) {
        bctx.imageSmoothingEnabled = true;
        bctx.imageSmoothingQuality = 'high';
        bctx.fillStyle = template.solidBgColor || '#0c0c0c';
        bctx.fillRect(0, 0, W, H);

        if (template.backgroundType === 'preset') {
          const preset = PRESET_BACKDROPS.find((p) => p.id === template.presetId);
          if (preset?.gradientInner && preset?.gradientOuter) {
            const cx = W * 0.5;
            const cy = H * 0.35;
            const radius = Math.max(W, H) * (preset.gradientStop ?? 0.7);
            const grad = bctx.createRadialGradient(cx, cy, 40, cx, cy, radius);
            grad.addColorStop(0, preset.gradientInner);
            grad.addColorStop(1, preset.gradientOuter);
            bctx.fillStyle = grad;
            bctx.fillRect(0, 0, W, H);
          }
          drawProceduralPresetDecor(bctx, template.presetId, W, H);
        }

        if (bgImg) {
          const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
          const canvasAspect = W / H;
          let drawW = W;
          let drawH = H;
          let offsetX = 0;
          let offsetY = 0;

          if (imgAspect > canvasAspect) {
            drawH = H;
            drawW = drawH * imgAspect;
            offsetX = (W - drawW) / 2;
          } else {
            drawW = W;
            drawH = drawW / imgAspect;
            offsetY = (H - drawH) / 2;
          }
          bctx.drawImage(bgImg, offsetX, offsetY, drawW, drawH);
        }

        if (template.bgDimOpacity > 0) {
          bctx.fillStyle = `rgba(0, 0, 0, ${clamp01(template.bgDimOpacity)})`;
          bctx.fillRect(0, 0, W, H);
        }

        applyBackdropFilterPixels(bctx, W, H, bgFilter, bgFilterIntensity);

        bgCacheKey = nextKey;
      }
    }

    const motion: BackgroundMotion = template.bgMotion || 'none';
    if (motion === 'slowZoom' || motion === 'zoomAndParticles') {
      const zoom = 1 + 0.06 * (0.5 + 0.5 * Math.sin(globalTime * 0.42 - Math.PI / 2));
      const panX = Math.sin(globalTime * 0.25) * 14;
      const panY = Math.cos(globalTime * 0.22) * 10;
      ctx.save();
      ctx.translate(W / 2 + panX, H / 2 + panY);
      ctx.scale(zoom, zoom);
      ctx.drawImage(bgCacheCanvas, -W / 2, -H / 2);
      ctx.restore();
    } else {
      ctx.drawImage(bgCacheCanvas, 0, 0);
    }

    if (motion === 'particles' || motion === 'zoomAndParticles') {
      drawAmbientParticles(ctx, template, globalTime, W, H);
    } else if (isProceduralMotionLoop(motion)) {
      drawBackgroundMotionLoop(ctx, motion, template, globalTime, W, H, tensionInfo);
    }
    return;
  }

  ctx.fillStyle = template.solidBgColor || '#0c0c0c';
  ctx.fillRect(0, 0, W, H);
  const fallbackMotion: BackgroundMotion = template.bgMotion || 'none';
  if (fallbackMotion === 'particles' || fallbackMotion === 'zoomAndParticles') {
    drawAmbientParticles(ctx, template, globalTime, W, H);
  } else if (isProceduralMotionLoop(fallbackMotion)) {
    drawBackgroundMotionLoop(ctx, fallbackMotion, template, globalTime, W, H, tensionInfo);
  }
}

function drawBackgroundMotionLoop(
  ctx: CanvasRenderingContext2D,
  motion:
    | 'bouncingBallLoop'
    | 'neonTunnel'
    | 'auroraWaves'
    | 'ringEscape'
    | 'synthwaveGrid'
    | 'matrixQuiz'
    | 'dynamicTension',
  template: TemplateSettings,
  globalTime: number,
  W: number,
  H: number,
  tensionInfo?: BackgroundTensionInfo
): void {
  const accentA = template.brandAccentColor?.trim() || template.questionBorderColor || '#38bdf8';
  const accentB = template.correctColor || '#00B050';
  const cx = W / 2;
  const cy = H * 0.52;

  ctx.save();

  if (motion === 'auroraWaves') {
    const waveColors = [
      hexToRgba(accentA, 0.24),
      hexToRgba(accentB, 0.22),
      'rgba(168, 85, 247, 0.18)',
    ];
    for (let layer = 0; layer < 3; layer++) {
      const yBase = H * (0.24 + layer * 0.24);
      const amp = 46 + layer * 18;
      const freq = (Math.PI * 2) / (W * (0.95 - layer * 0.14));
      const speed = (1.15 - layer * 0.25) * (layer % 2 === 0 ? 1 : -1);
      ctx.beginPath();
      ctx.moveTo(0, yBase);
      for (let x = 0; x <= W; x += 24) {
        const y =
          yBase +
          Math.sin(x * freq + globalTime * speed + layer * 1.6) * amp +
          Math.cos(x * freq * 0.55 - globalTime * 0.7) * (amp * 0.45);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, yBase - amp, 0, Math.min(H, yBase + H * 0.34));
      grad.addColorStop(0, waveColors[layer]);
      grad.addColorStop(0.55, hexToRgba(layer === 1 ? accentA : accentB, 0.08));
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (motion === 'neonTunnel') {
    const rings = 9;
    const maxDim = Math.max(W, H) * 0.78;
    for (let i = 0; i < rings; i++) {
      const progress = ((i / rings) + globalTime * 0.36) % 1;
      const eased = progress * progress;
      const radW = Math.max(24, maxDim * 0.92 * eased);
      const radH = Math.max(24, radW * (H > W ? 1.25 : 0.78));
      const alpha = Math.sin(progress * Math.PI) * 0.34;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.sin(globalTime * 0.45) * 0.08 + progress * 0.35);
      drawRoundedRect(ctx, -radW / 2, -radH / 2, radW, radH, Math.min(radW, radH) * 0.22);
      ctx.strokeStyle = i % 2 === 0 ? hexToRgba(accentA, alpha) : hexToRgba('#a855f7', alpha * 0.9);
      ctx.lineWidth = 2 + progress * 4.5;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  if (motion === 'ringEscape') {
    const baseR = Math.min(W, H) * 0.14;
    const colors = [accentA, '#facc15', accentB, '#a855f7', '#ec4899'];
    for (let r = 0; r < 5; r++) {
      const radius = baseR + r * (Math.min(W, H) * 0.072);
      const speed = (r % 2 === 0 ? 1 : -1) * (0.75 + r * 0.22);
      const gapStart = globalTime * speed + r * 1.1;
      const gapSize = 0.65;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, gapStart + gapSize, gapStart + Math.PI * 2);
      ctx.strokeStyle = hexToRgba(colors[r % colors.length], 0.36);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();

      const orbAngle = -globalTime * (1.2 + r * 0.18) + r * 2.1;
      const ox = cx + Math.cos(orbAngle) * (radius - 10);
      const oy = cy + Math.sin(orbAngle) * (radius - 10);
      ctx.beginPath();
      ctx.arc(ox, oy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (motion === 'synthwaveGrid') {
    const horizonY = H * 0.46;
    const sunR = Math.min(W, H) * 0.16;
    const sunGrad = ctx.createLinearGradient(0, horizonY - sunR, 0, horizonY + sunR * 0.3);
    sunGrad.addColorStop(0, 'rgba(250, 204, 21, 0.36)');
    sunGrad.addColorStop(0.6, 'rgba(249, 115, 22, 0.24)');
    sunGrad.addColorStop(1, 'rgba(236, 72, 153, 0.05)');
    ctx.beginPath();
    ctx.arc(cx, horizonY - sunR * 0.12, sunR, Math.PI, 0);
    ctx.fillStyle = sunGrad;
    ctx.fill();

    // Horizontal horizon glow line
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(W, horizonY);
    ctx.stroke();

    // Perspective vertical fan lines
    const floorH = H - horizonY;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 2;
    for (let i = -9; i <= 9; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * (W * 0.045), horizonY);
      ctx.lineTo(cx + i * (W * 0.22), H);
      ctx.stroke();
    }
    // Scrolling perspective depth lines
    for (let row = 0; row < 10; row++) {
      const p = ((row / 10) + globalTime * 0.42) % 1;
      const y = horizonY + p * p * floorH;
      ctx.strokeStyle = `rgba(236, 72, 153, ${(0.08 + p * 0.28).toFixed(3)})`;
      ctx.lineWidth = 1.5 + p * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (motion === 'matrixQuiz') {
    const glyphs = ['؟', '✓', '∑', 'π', '1', '0', '⚡', '★'];
    const cols = Math.max(10, Math.round(W / 68));
    const colW = W / cols;
    ctx.font = `700 22px 'JetBrains Mono', monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < cols; c++) {
      const speed = 130 + ((c * 37) % 110);
      const offset = (c * 173) % H;
      const headY = ((globalTime * speed + offset) % (H + 260)) - 40;
      for (let t = 0; t < 7; t++) {
        const gy = headY - t * 34;
        if (gy < -20 || gy > H + 20) continue;
        const alpha = (1 - t / 7) * (t === 0 ? 0.52 : 0.24);
        const ch = glyphs[(c + t + Math.floor(globalTime * 2)) % glyphs.length];
        ctx.fillStyle = t === 0 ? `rgba(187, 247, 208, ${alpha.toFixed(3)})` : hexToRgba(accentB, alpha);
        ctx.fillText(ch, c * colW + colW / 2, gy);
      }
    }
    ctx.restore();
    return;
  }

  if (motion === 'dynamicTension') {
    const diff = tensionInfo?.difficulty || 'none';
    const prog = tensionInfo?.progress01 ?? 0.3;
    const level: 'calm' | 'medium' | 'hard' =
      diff === 'hard' || prog >= 0.72
        ? 'hard'
        : diff === 'medium' || prog >= 0.36
          ? 'medium'
          : 'calm';
    const primary = level === 'hard' ? '#ef4444' : level === 'medium' ? '#f59e0b' : '#38bdf8';
    const secondary = level === 'hard' ? '#f97316' : level === 'medium' ? '#facc15' : '#00B050';
    const pulseRate = level === 'hard' ? 4.2 : level === 'medium' ? 2.4 : 1.3;
    const pulse = 0.5 + 0.5 * Math.sin(globalTime * pulseRate);

    const aura = ctx.createRadialGradient(
      cx,
      cy,
      Math.min(W, H) * 0.08,
      cx,
      cy,
      Math.max(W, H) * 0.68
    );
    aura.addColorStop(0, hexToRgba(primary, 0.14 + pulse * 0.12));
    aura.addColorStop(0.6, hexToRgba(secondary, 0.07));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, W, H);

    // Sweeping energy arcs scaled by tension level
    const arcCount = level === 'hard' ? 5 : level === 'medium' ? 3 : 2;
    for (let a = 0; a < arcCount; a++) {
      const ang = globalTime * (level === 'hard' ? 1.8 : 0.9) * (a % 2 === 0 ? 1 : -1) + a * 1.4;
      const rad = Math.min(W, H) * (0.28 + a * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, ang, ang + 0.85);
      ctx.strokeStyle = hexToRgba(a % 2 === 0 ? primary : secondary, 0.25 + pulse * 0.16);
      ctx.lineWidth = level === 'hard' ? 4.5 : 3;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // 'bouncingBallLoop' — hypnotic neon arena circle + bouncing energy ball + trail
  const arenaR = Math.min(W, H) * 0.41;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, arenaR, 0, Math.PI * 2);
  ctx.strokeStyle = hexToRgba(accentA, 0.22);
  ctx.lineWidth = 5;
  ctx.stroke();

  for (let s = 0; s < 3; s++) {
    const startAng = globalTime * 0.8 + (s * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(cx, cy, arenaR + 14, startAng, startAng + 0.75);
    ctx.strokeStyle = hexToRgba(s % 2 === 0 ? accentB : '#facc15', 0.28);
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const sampleBall = (t: number) => {
    const rx = Math.sin(t * 2.25) * (arenaR * 0.74);
    const ry = Math.cos(t * 3.15 + 0.4) * (arenaR * 0.74);
    const dist = Math.hypot(rx, ry);
    const limit = arenaR - 22;
    if (dist > limit && dist > 0) {
      const k = limit / dist;
      return { x: cx + rx * k, y: cy + ry * k, nearRim: (dist - limit * 0.85) / (limit * 0.15) };
    }
    return { x: cx + rx, y: cy + ry, nearRim: 0 };
  };

  const trailSteps = 10;
  for (let tr = trailSteps; tr >= 1; tr--) {
    const pt = sampleBall(globalTime - tr * 0.028);
    const fade = (1 - tr / (trailSteps + 1)) * 0.28;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(4, 15 - tr * 0.9), 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(accentA, fade);
    ctx.fill();
  }

  const head = sampleBall(globalTime);
  if (head.nearRim > 0.2) {
    ctx.beginPath();
    ctx.arc(cx, cy, arenaR, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba('#facc15', Math.min(0.45, head.nearRim * 0.35));
    ctx.lineWidth = 8;
    ctx.stroke();
  }

  const ballGlow = ctx.createRadialGradient(head.x, head.y, 2, head.x, head.y, 44);
  ballGlow.addColorStop(0, '#FFFFFF');
  ballGlow.addColorStop(0.32, hexToRgba(accentA, 0.85));
  ballGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ballGlow;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 44, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(head.x, head.y, 14, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawSplitScreenBottomStage(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  W: number,
  H: number,
  isPreview: boolean
): void {
  if (!template.splitScreenEnabled || template.aspectRatio === '16:9') return;
  const splitY = Math.round(H * 0.61);
  const splitH = H - splitY;
  if (splitH <= 40) return;
  const preset: SplitScreenPreset = template.splitScreenPreset || 'parkourRunner';

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, splitY, W, splitH);
  ctx.clip();

  // Base backdrop inside lower split viewport
  const baseGrad = ctx.createLinearGradient(0, splitY, 0, H);
  baseGrad.addColorStop(0, '#090d16');
  baseGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, splitY, W, splitH);

  let drewCustomVideo = false;
  if (preset === 'customVideo' && template.splitScreenVideoDataUrl) {
    const vid = getSplitScreenVideoElement(template.splitScreenVideoDataUrl);
    if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      const vDur = Number.isFinite(vid.duration) && vid.duration > 0.2 ? vid.duration : 10;
      const targetT = globalTime % vDur;
      if (Math.abs(vid.currentTime - targetT) > (isPreview ? 0.22 : 0.08)) {
        try {
          vid.currentTime = targetT;
        } catch {
          // ignore seek error while buffering
        }
      }
      drawImageWithFit(ctx, vid, vid.videoWidth, vid.videoHeight, 0, splitY, W, splitH, 'cover');
      drewCustomVideo = true;
    }
  }

  if (!drewCustomVideo) {
    const activePreset = preset === 'customVideo' ? 'satisfactionWaves' : preset;
    if (activePreset === 'parkourRunner') {
      // Neon Cyberpunk Rooftop Runner
      const skyGrad = ctx.createLinearGradient(0, splitY, 0, H);
      skyGrad.addColorStop(0, '#0f172a');
      skyGrad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, splitY, W, splitH);

      const scrollX = globalTime * 310;
      // Parallax city silhouettes
      for (let b = 0; b < 9; b++) {
        const bw = 130;
        const bx = ((b * 185 - scrollX * 0.35) % (W + 300) + (W + 300)) % (W + 300) - 150;
        const bh = 110 + ((b * 47) % 150);
        ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
        ctx.fillRect(bx, H - bh, bw, bh);
      }

      // Neon platform track + gaps + jump blocks
      const groundY = splitY + splitH * 0.72;
      const trackSpan = 260;
      const runnerX = W * 0.28;
      let runnerJumpOffset = 0;

      for (let k = -1; k < 6; k++) {
        const segIdx = Math.floor(scrollX / trackSpan) + k;
        const segX = k * trackSpan - (scrollX % trackSpan);
        const segW = trackSpan - 26;
        const stepH = (segIdx % 3 === 0 ? -36 : 0);
        const topY = groundY + stepH;

        ctx.fillStyle = '#0b1120';
        ctx.fillRect(segX, topY, segW, H - topY);
        ctx.fillStyle = segIdx % 2 === 0 ? '#38bdf8' : '#00B050';
        ctx.fillRect(segX, topY, segW, 6);

        const distToRunner = runnerX - (segX + segW * 0.5);
        if (Math.abs(distToRunner) < 95 && segIdx % 3 === 0) {
          runnerJumpOffset = Math.max(runnerJumpOffset, 72 * Math.cos((distToRunner / 95) * (Math.PI / 2)));
        }
        // Collectible orb above blocks
        if (segIdx % 2 === 1) {
          const orbX = segX + segW * 0.5;
          const orbY = topY - 48 + Math.sin(globalTime * 5 + segIdx) * 8;
          ctx.beginPath();
          ctx.arc(orbX, orbY, 12, 0, Math.PI * 2);
          ctx.fillStyle = '#facc15';
          ctx.fill();
        }
      }

      // Runner character + trail
      const ry = groundY - 26 - runnerJumpOffset - Math.abs(Math.sin(globalTime * 11)) * 8;
      for (let tr = 1; tr <= 5; tr++) {
        ctx.beginPath();
        ctx.arc(runnerX - tr * 18, ry + tr * 2, Math.max(4, 16 - tr * 2.5), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.35 - tr * 0.06).toFixed(3)})`;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(runnerX, ry, 20, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (activePreset === 'cosmicWarp') {
      // 3D Starfield Warp Tunnel
      const wCx = W / 2;
      const wCy = splitY + splitH * 0.52;
      const starCount = 46;
      for (let s = 0; s < starCount; s++) {
        const ang = s * 2.39996;
        const speed = 0.45 + (s % 4) * 0.14;
        const depth = ((s / starCount) + globalTime * speed) % 1;
        const r = depth * depth * Math.max(W, splitH) * 0.75;
        const sx = wCx + Math.cos(ang) * r;
        const sy = wCy + Math.sin(ang) * r * 0.72;
        const prevR = Math.max(0, (depth - 0.06) * (depth - 0.06) * Math.max(W, splitH) * 0.75);
        const px = wCx + Math.cos(ang) * prevR;
        const py = wCy + Math.sin(ang) * prevR * 0.72;
        ctx.strokeStyle =
          s % 3 === 0
            ? `rgba(56, 189, 248, ${(0.25 + depth * 0.7).toFixed(3)})`
            : s % 3 === 1
              ? `rgba(192, 132, 252, ${(0.25 + depth * 0.7).toFixed(3)})`
              : `rgba(255, 255, 255, ${(0.25 + depth * 0.7).toFixed(3)})`;
        ctx.lineWidth = 1.5 + depth * 3.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    } else {
      // 'satisfactionWaves' — hypnotic rolling chrome/neon spheres on silky wave tracks
      const tracks = 4;
      const trackColors = ['#38bdf8', '#00B050', '#facc15', '#ec4899'];
      for (let tIdx = 0; tIdx < tracks; tIdx++) {
        const tyBase = splitY + ((tIdx + 0.85) / (tracks + 0.7)) * splitH;
        const amp = 26 + tIdx * 6;
        const freq = 0.0075 + tIdx * 0.0014;
        const phase = globalTime * (1.8 + tIdx * 0.32) * (tIdx % 2 === 0 ? 1 : -1);

        ctx.beginPath();
        for (let x = 0; x <= W; x += 20) {
          const y = tyBase + Math.sin(x * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexToRgba(trackColors[tIdx], 0.45);
        ctx.lineWidth = 5;
        ctx.stroke();

        const marbleX = ((globalTime * (190 + tIdx * 45) + tIdx * 230) % (W + 80)) - 40;
        const marbleY = tyBase + Math.sin(marbleX * freq + phase) * amp;
        const mGlow = ctx.createRadialGradient(marbleX, marbleY, 2, marbleX, marbleY, 34);
        mGlow.addColorStop(0, '#ffffff');
        mGlow.addColorStop(0.35, trackColors[tIdx]);
        mGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(marbleX, marbleY, 34, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(marbleX, marbleY, 13, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
  }

  // Soft top vignette + glowing split divider bar
  const topFade = ctx.createLinearGradient(0, splitY, 0, splitY + 38);
  topFade.addColorStop(0, 'rgba(0,0,0,0.65)');
  topFade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, splitY, W, 38);

  const divGrad = ctx.createLinearGradient(0, splitY, W, splitY);
  divGrad.addColorStop(0, 'rgba(56, 189, 248, 0.9)');
  divGrad.addColorStop(0.5, 'rgba(250, 204, 21, 0.95)');
  divGrad.addColorStop(1, 'rgba(0, 176, 80, 0.9)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(0, splitY - 3, W, 6);

  ctx.restore();
}

function drawLiveChatReactionsOverlay(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  slideIndex: number,
  localTime: number,
  isRevealed: boolean,
  W: number,
  H: number,
  fontStack: string
): void {
  if (!template.showLiveChatReactions) return;
  const isWide = template.aspectRatio === '16:9';
  const isSplit = Boolean(template.splitScreenEnabled) && !isWide;
  const anchorY = isSplit ? Math.round(H * 0.61) - 18 : isWide ? H - 36 : H - 155;
  const anchorX = isWide ? 42 : 28;

  const thinkMsgs = [
    { user: 'سارة', text: 'أتوقع الخيار ب 👀' },
    { user: 'خالد', text: 'سهلة جداً 🔥🔥' },
    { user: 'ريم', text: 'لحظة فكروا زين 😅' },
    { user: 'عمر', text: 'العداد يوتر 😭⚡' },
  ];
  const revealMsgs = [
    { user: 'أحمد', text: 'جبتها صح! 💯' },
    { user: 'نورة', text: 'خدعتني والله 😂' },
    { user: 'فيصل', text: 'أسطوري 🏆🔥' },
    { user: 'مها', text: 'اللي بعده بسرعة 👇' },
  ];
  const pool = isRevealed ? revealMsgs : thinkMsgs;

  ctx.save();
  for (let i = 0; i < 2; i++) {
    const cycle = (localTime * 0.55 + i * 0.5 + slideIndex * 0.37) % 1;
    const msg = pool[(slideIndex + i + (isRevealed ? 2 : 0)) % pool.length];
    const alpha =
      cycle < 0.16
        ? cycle / 0.16
        : cycle > 0.78
          ? (1 - cycle) / 0.22
          : 1;
    if (alpha <= 0.02) continue;

    const y = anchorY - i * 48 - cycle * 34;
    const label = `${msg.user}: ${msg.text}`;
    ctx.font = `700 ${isWide ? 18 : 20}px ${fontStack}`;
    ctx.direction = 'rtl';
    const bw = Math.min(340, ctx.measureText(label).width + 32);
    const bh = 38;

    ctx.save();
    ctx.globalAlpha = clamp01(alpha) * 0.88;
    drawRoundedRect(ctx, anchorX, y - bh, bw, bh, 12);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.74)';
    ctx.fill();
    ctx.strokeStyle = isRevealed ? 'rgba(0, 176, 80, 0.5)' : 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, anchorX + bw - 14, y - bh / 2 + 1);
    ctx.restore();
  }
  ctx.restore();
}

function drawAmbientParticles(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  W: number,
  H: number
): void {
  const isNeon =
    template.presetId === 'neonCyber' ||
    template.presetId === 'cosmicSpace' ||
    template.presetId === 'tokyoDrift' ||
    template.presetId === 'auroraBorealis' ||
    template.presetId === 'gamingArena' ||
    template.presetId === 'mysteryVault' ||
    template.presetId === 'neonSynthWave' ||
    template.presetId === 'lavenderStudio' ||
    template.borderStyle === 'gradientNeon';
  const isMatrix =
    template.presetId === 'matrixTerminal' ||
    template.presetId === 'natureEmerald' ||
    template.presetId === 'forestSage';
  const isEmeraldPro =
    template.presetId === 'quizProSignature' || template.presetId === 'emeraldMosque';
  const isSpace = template.presetId === 'cosmicSpace';
  const isStadium =
    template.presetId === 'stadiumArena' || template.presetId === 'championsNight';
  const isCyan =
    template.presetId === 'arcticCyan' ||
    template.presetId === 'oceanAbyss' ||
    template.presetId === 'scienceLab' ||
    template.presetId === 'techBlue' ||
    template.presetId === 'obsidianRoyal' ||
    template.presetId === 'quantumPhysics';
  const isRose =
    template.presetId === 'galacticRose' ||
    template.presetId === 'pastelDream' ||
    template.presetId === 'candyPop3D';
  const isSunset =
    template.presetId === 'sunsetCinema' ||
    template.presetId === 'crimsonArena' ||
    template.presetId === 'desertMirage' ||
    template.presetId === 'stealthCarbon' ||
    template.presetId === 'samuraiInk' ||
    template.presetId === 'rubyVelvet' ||
    template.presetId === 'volcanicMagma';
  const isGold =
    template.presetId === 'millionaire' ||
    template.presetId === 'tvShowGold' ||
    template.presetId === 'channelSand' ||
    template.presetId === 'parchmentGold' ||
    template.presetId === 'royalPurple' ||
    template.presetId === 'ramadanLantern' ||
    template.presetId === 'islamicAndalusian' ||
    template.presetId === 'ancientHistory' ||
    template.presetId === 'goldenQuizShow' ||
    template.presetId === 'espressoLounge' ||
    template.presetId === 'luxuryMarble' ||
    template.presetId === 'luxuryGold' ||
    template.presetId === 'vintageClassic' ||
    template.presetId === 'cyberGoldHud' ||
    template.presetId === 'desertCrescent' ||
    template.presetId === 'papyrusScroll' ||
    template.presetId === 'midnightCobalt' ||
    template.presetId === 'noirCinema16x9' ||
    template.borderStyle === 'gradientGold';

  ctx.save();
  const count = isSpace || isStadium ? 32 : 24;
  for (let i = 0; i < count; i++) {
    const seedX = ((i * 197 + 43) % 100) / 100;
    const seedY = ((i * 313 + 71) % 100) / 100;
    const speedY = isStadium ? 0.045 + (i % 5) * 0.01 : 0.025 + (i % 5) * 0.008;
    const sway = Math.sin(globalTime * (0.6 + (i % 4) * 0.2) + i) * 26;
    const x = seedX * W + sway;
    const y = (((seedY - globalTime * speedY) % 1) + 1) % 1 * H;
    const radius = 3 + (i % 4) * 2.5;
    const alpha = 0.18 + 0.26 * (0.5 + 0.5 * Math.sin(globalTime * 2.1 + i * 1.3));

    const color = isMatrix
      ? `rgba(74, 222, 128, ${alpha.toFixed(3)})`
      : isEmeraldPro
        ? i % 2 === 0
          ? `rgba(0, 176, 80, ${alpha.toFixed(3)})`
          : `rgba(251, 211, 141, ${alpha.toFixed(3)})`
        : isStadium
          ? i % 2 === 0
            ? `rgba(74, 222, 128, ${alpha.toFixed(3)})`
            : `rgba(255, 255, 255, ${(alpha * 0.9).toFixed(3)})`
          : isRose
            ? i % 2 === 0
              ? `rgba(244, 114, 182, ${alpha.toFixed(3)})`
              : `rgba(192, 132, 252, ${alpha.toFixed(3)})`
            : isNeon
              ? i % 2 === 0
                ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
                : `rgba(192, 132, 252, ${alpha.toFixed(3)})`
              : isCyan
                ? `rgba(186, 230, 253, ${alpha.toFixed(3)})`
                : isSunset
                  ? i % 2 === 0
                    ? `rgba(251, 146, 60, ${alpha.toFixed(3)})`
                    : `rgba(244, 63, 94, ${alpha.toFixed(3)})`
                  : isGold
                    ? `rgba(251, 211, 141, ${alpha.toFixed(3)})`
                    : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // Subtle crisp 4-point star glint on space/islamic/stadium hero motes
    if ((isSpace || isStadium || template.presetId === 'islamicAndalusian') && i % 5 === 0) {
      const glintLen = radius * 2.8;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - glintLen, y);
      ctx.lineTo(x + glintLen, y);
      ctx.moveTo(x, y - glintLen);
      ctx.lineTo(x, y + glintLen);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPerSlideBackdrop(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  slide: QuestionSlide,
  localTime: number,
  globalTime: number,
  W: number,
  H: number,
  fontStack: string,
  isPreview = true
): { hasCustomSlideBg: boolean; darkBgOverride: boolean | null } {
  if (slide.slideBgVideoDataUrl) {
    const vid = getTemplateBgVideoElement(slide.slideBgVideoDataUrl);
    if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      const vDur = Number.isFinite(vid.duration) && vid.duration > 0.2 ? vid.duration : 10;
      const targetT = ((localTime % vDur) + vDur) % vDur;
      if (Math.abs(vid.currentTime - targetT) > (isPreview ? 0.22 : 0.08)) {
        try {
          vid.currentTime = targetT;
        } catch {
          // ignore buffering seek error
        }
      }
      const fit: ImageFitMode = slide.slideBgFit || 'cover';
      const dimOpacity = clamp01(slide.slideBgDimOpacity ?? 0.34);
      ctx.save();
      if (fit === 'contain') {
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, W, H);
      }
      const motion = template.bgMotion || 'none';
      const motionZoom =
        motion === 'slowZoom' || motion === 'zoomAndParticles'
          ? 1 + 0.055 * (0.5 + 0.5 * Math.sin(localTime * 0.48 - Math.PI / 2))
          : 1;
      if (Math.abs(motionZoom - 1) > 0.002) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(motionZoom, motionZoom);
        ctx.translate(-W / 2, -H / 2);
      }
      drawImageWithFit(ctx, vid, vid.videoWidth, vid.videoHeight, 0, 0, W, H, fit);
      ctx.restore();
      if (dimOpacity > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(0, 0, 0, ${dimOpacity})`;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      return { hasCustomSlideBg: true, darkBgOverride: true };
    }
  }

  const explicitBgImg = getCachedImage(slide.slideBgDataUrl);
  const placementBgImg =
    !explicitBgImg && slide.imagePlacement === 'slideBackground'
      ? getCachedImage(slide.imageDataUrl)
      : null;
  const bgImg = explicitBgImg || placementBgImg;
  if (!bgImg) {
    return { hasCustomSlideBg: false, darkBgOverride: null };
  }

  const isExplicit = Boolean(explicitBgImg);
  const fit: ImageFitMode = isExplicit ? slide.slideBgFit || 'cover' : slide.imageFit || 'cover';
  const blurStrength = Math.max(0, Math.min(24, slide.slideBgBlur ?? 0));
  const dimOpacity = clamp01(slide.slideBgDimOpacity ?? 0.36);
  const natW = bgImg.naturalWidth || bgImg.width || 1;
  const natH = bgImg.naturalHeight || bgImg.height || 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  if (fit === 'contain') {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, W, H);
  }

  const motion = template.bgMotion || 'none';
  const motionZoom =
    motion === 'slowZoom' || motion === 'zoomAndParticles'
      ? 1 + 0.055 * (0.5 + 0.5 * Math.sin(localTime * 0.48 - Math.PI / 2))
      : 1;
  const userScale =
    !isExplicit && slide.imageScale
      ? Math.max(0.4, Math.min(1.8, slide.imageScale / 100))
      : 1;
  const offX = !isExplicit ? Math.max(-220, Math.min(220, slide.imageOffsetX ?? 0)) : 0;
  const offY = !isExplicit ? Math.max(-220, Math.min(220, slide.imageOffsetY ?? 0)) : 0;
  const totalScale = motionZoom * userScale;

  if (Math.abs(totalScale - 1) > 0.002 || offX !== 0 || offY !== 0) {
    ctx.translate(W / 2 + offX, H / 2 + offY);
    ctx.scale(totalScale, totalScale);
    ctx.translate(-W / 2, -H / 2);
  }

  if (blurStrength > 0.5) {
    drawBlurredChallengeImage(
      ctx,
      bgImg,
      0,
      0,
      W,
      H,
      Math.max(2, blurStrength * 1.45),
      0,
      fontStack,
      fit
    );
  } else {
    drawImageWithFit(ctx, bgImg, natW, natH, 0, 0, W, H, fit);
  }

  ctx.restore();

  if (dimOpacity > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${dimOpacity.toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  if (motion === 'particles' || motion === 'zoomAndParticles') {
    drawAmbientParticles(ctx, template, globalTime, W, H);
  } else if (isProceduralMotionLoop(motion)) {
    drawBackgroundMotionLoop(ctx, motion, template, globalTime, W, H, {
      difficulty: slide.difficulty,
      progress01: clamp01(localTime / 12),
    });
  }

  return {
    hasCustomSlideBg: true,
    darkBgOverride: dimOpacity >= 0.24 ? true : null,
  };
}

function resolveBrandAnchor(
  template: TemplateSettings,
  W: number,
  H: number
): { anchorX: number; anchorY: number; size: number; handleHeight: number; handleEstW: number } {
  const handle = (template.brandHandleText || '').trim();
  const channelName =
    template.showChannelName !== false ? (template.brandChannelName || '').trim() : '';
  const isWide = template.aspectRatio === '16:9';
  const baseSize = Math.max(48, Math.min(240, template.brandLogoSize || 108));
  const size = isWide ? Math.round(baseSize * 0.92) : baseSize;
  const pos = template.brandLogoPosition || 'topRight';

  const padX = isWide ? 48 : 36;
  const padY = isWide ? 38 : 66;
  const handleHeight = (channelName ? 32 : 0) + (handle ? 32 : 0);
  const maxLabelLen = Math.max(handle.length, channelName.length);
  const handleEstW =
    maxLabelLen > 0 ? Math.min(290, Math.round(maxLabelLen * (isWide ? 14 : 15)) + 32) : 0;
  const halfSpan = Math.max(size, handleEstW) / 2;

  let anchorX = W - padX - halfSpan;
  let anchorY = padY + size / 2;

  if (pos === 'custom') {
    anchorX = ((template.brandLogoX ?? 88) / 100) * W;
    anchorY = ((template.brandLogoY ?? 10) / 100) * H;
  } else if (pos === 'topLeft') {
    anchorX = padX + halfSpan;
    anchorY = padY + size / 2;
  } else if (pos === 'bottomRight') {
    anchorX = W - padX - halfSpan;
    anchorY = H - padY - handleHeight - size / 2 - (isWide ? 0 : 120);
  } else if (pos === 'bottomLeft') {
    anchorX = padX + halfSpan;
    anchorY = H - padY - handleHeight - size / 2 - (isWide ? 0 : 120);
  }

  const safeEdgeX = Math.min(padX, 24);
  anchorX = Math.max(safeEdgeX + halfSpan, Math.min(W - safeEdgeX - halfSpan, anchorX));
  anchorY = Math.max(16 + size / 2, Math.min(H - 16 - size / 2 - handleHeight, anchorY));

  return { anchorX, anchorY, size, handleHeight, handleEstW };
}

function drawBrandWatermark(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  W: number,
  H: number,
  fontStack: string
): void {
  const logoSrc = template.brandLogoDataUrl;
  const handle = (template.brandHandleText || '').trim();
  const channelName =
    template.showChannelName !== false ? (template.brandChannelName || '').trim() : '';
  if (!logoSrc && !handle && !channelName) return;

  const logoImg = logoSrc ? getCachedImage(logoSrc) : null;
  if (logoSrc && !logoImg && !handle && !channelName) return;

  const isWide = template.aspectRatio === '16:9';
  const opacity = clamp01(template.brandOpacity ?? 0.92);
  const anim = template.brandLogoAnim || 'pulse';
  const accentColor = template.brandAccentColor?.trim() || '#EDD6A2';
  const { anchorX, anchorY, size } = resolveBrandAnchor(template, W, H);

  let scale = 1;
  let offsetY = 0;
  let rotation = 0;
  let glowAlpha = 0;

  if (anim === 'pulse') {
    scale = 1 + 0.065 * Math.sin(globalTime * 3.5);
  } else if (anim === 'float') {
    offsetY = Math.sin(globalTime * 2.5) * 9;
  } else if (anim === 'glow') {
    glowAlpha = 0.25 + 0.28 * (0.5 + 0.5 * Math.sin(globalTime * 3.2));
    scale = 1 + 0.03 * Math.sin(globalTime * 3.2);
  } else if (anim === 'spin') {
    rotation = (globalTime * 0.9) % (Math.PI * 2);
  }

  ctx.save();
  ctx.globalAlpha = opacity;

  if (logoImg) {
    ctx.save();
    ctx.translate(anchorX, anchorY + offsetY);

    if (glowAlpha > 0) {
      const rg = ctx.createRadialGradient(0, 0, size * 0.2, 0, 0, size * 0.78);
      rg.addColorStop(0, hexToRgba(accentColor, glowAlpha));
      rg.addColorStop(1, hexToRgba(accentColor, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.scale(scale, scale);
    if (rotation !== 0) {
      ctx.rotate(rotation);
    }

    const imgRatio = logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight);
    let drawW = size;
    let drawH = size;
    if (imgRatio > 1) {
      drawH = size / imgRatio;
    } else if (imgRatio < 1) {
      drawW = size * imgRatio;
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(logoImg, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  let nextTextY = logoImg ? anchorY + size / 2 + 20 + offsetY : anchorY + offsetY;

  if (channelName) {
    ctx.font = `800 ${isWide ? 24 : 26}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chW = ctx.measureText(channelName).width;
    const pillW = Math.min(290, chW + 28);
    const pillH = 34;
    const pillCX = Math.max(16 + pillW / 2, Math.min(W - 16 - pillW / 2, anchorX));

    drawRoundedRect(ctx, pillCX - pillW / 2, nextTextY - pillH / 2, pillW, pillH, 11);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accentColor, 0.55);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(channelName, pillCX, nextTextY + 1);
    nextTextY += 36;
  }

  if (handle) {
    ctx.font = `700 ${isWide ? 22 : 24}px ${fontStack}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(handle).width;
    const pillW = Math.min(270, textW + 24);
    const pillH = 32;
    const pillCX = Math.max(16 + pillW / 2, Math.min(W - 16 - pillW / 2, anchorX));

    drawRoundedRect(ctx, pillCX - pillW / 2, nextTextY - pillH / 2, pillW, pillH, 10);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.68)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accentColor, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.fillText(handle, pillCX, nextTextY + 1);
  }

  ctx.restore();
}

function drawRevealConfetti(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  revealElapsed: number
): void {
  if (revealElapsed < 0 || revealElapsed > 2.4) return;
  const palette = ['#00B050', '#EDD6A2', '#38BDF8', '#F43F5E', '#FACC15', '#FFFFFF'];
  const fade = revealElapsed > 1.5 ? clamp01(1 - (revealElapsed - 1.5) / 0.9) : 1;

  ctx.save();
  ctx.globalAlpha *= fade;
  const count = 34;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.17;
    const speed = 260 + (i % 7) * 95;
    const dist = speed * revealElapsed * (1 - 0.18 * Math.min(1, revealElapsed));
    const px = originX + Math.cos(angle) * dist;
    const py = originY + Math.sin(angle) * dist * 0.72 + 240 * revealElapsed * revealElapsed;
    const rot = i * 0.7 + revealElapsed * (4 + (i % 4));
    const w = 12 + (i % 4) * 4;
    const h = 7 + (i % 3) * 2;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = palette[i % palette.length];
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
  ctx.restore();
}

function getPrizeLadderMetrics(
  template: TemplateSettings,
  slideCount: number,
  W: number,
  H: number,
  hasDiffPill: boolean
): {
  mode: 'sideColumn' | 'topStrip';
  x: number;
  y: number;
  w: number;
  h: number;
} | null {
  if (!template.showPrizeLadder || slideCount <= 0) return null;
  const isWide = template.aspectRatio === '16:9';
  const style = template.prizeLadderStyle || 'topStrip';

  if (style === 'sideColumn' && isWide) {
    const panelTop = hasDiffPill ? 84 : 68;
    const panelBottom = H - 64;
    return {
      mode: 'sideColumn',
      x: 34,
      y: panelTop,
      w: 248,
      h: panelBottom - panelTop,
    };
  }

  const hasCornerBrandTop =
    Boolean(template.brandLogoDataUrl || (template.brandHandleText || '').trim()) &&
    (template.brandLogoPosition === 'topRight' ||
      template.brandLogoPosition === 'topLeft' ||
      !template.brandLogoPosition);

  let topOffset =
    template.showProgressCounter && slideCount > 1
      ? isWide
        ? 92
        : 126
      : isWide
        ? 36
        : hasDiffPill
          ? 112
          : 76;

  // Compute safe horizontal corridor between corner brand & diffPill if strip shares top row
  const stripH = style === 'sideColumn' ? 92 : 74;
  let maxAvailableStripW = isWide ? 780 : 820;
  if (hasCornerBrandTop) {
    const bAnchor = resolveBrandAnchor(template, W, H);
    const brandHandleW = (template.brandHandleText || '').trim() ? 260 : 0;
    const brandSpanW = Math.max(bAnchor.size, brandHandleW);
    const brandEdgeDist = (isWide ? 48 : 36) + brandSpanW + 18;
    const clearBetweenCorners = W - Math.max(brandEdgeDist * 2, (hasDiffPill ? 196 : 0) + brandEdgeDist);
    if (clearBetweenCorners < 460) {
      // Drop topStrip cleanly below the corner brand so it NEVER overlaps logo or handle
      const brandBottom = bAnchor.anchorY + bAnchor.size / 2 + (bAnchor.handleHeight > 0 ? 40 : 8);
      topOffset = Math.max(topOffset, brandBottom + 14);
      maxAvailableStripW = isWide ? 780 : W - 72;
    } else {
      maxAvailableStripW = Math.min(maxAvailableStripW, clearBetweenCorners);
    }
  } else if (hasDiffPill && topOffset < 104) {
    maxAvailableStripW = Math.min(maxAvailableStripW, W - 400);
  }

  const stripW = Math.max(440, Math.min(isWide ? 780 : 860, maxAvailableStripW));
  return {
    mode: 'topStrip',
    x: (W - stripW) / 2,
    y: topOffset,
    w: stripW,
    h: stripH,
  };
}

function drawPrizeLadder(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  slideCount: number,
  activeSlideIndex: number,
  isRevealed: boolean,
  revealElapsed: number,
  W: number,
  H: number,
  fontStack: string,
  hasDiffPill: boolean
): void {
  const metrics = getPrizeLadderMetrics(template, slideCount, W, H, hasDiffPill);
  if (!metrics) return;

  const tiers = getSlidePrizeTiers(slideCount, template.prizeLadderAmounts);
  const currentAmount = tiers[Math.min(activeSlideIndex, tiers.length - 1)] || '';
  const isWide = template.aspectRatio === '16:9';
  const title = (template.prizeLadderTitle || 'الجائزة').trim();

  if (metrics.mode === 'sideColumn') {
    const { x: panelX, y: panelTop, w: panelW, h: panelH } = metrics;
    const maxVisible = Math.min(15, tiers.length);

    let startIdx = 0;
    if (tiers.length > maxVisible) {
      startIdx = Math.max(0, Math.min(tiers.length - maxVisible, activeSlideIndex - Math.floor(maxVisible / 2)));
    }
    const visibleTiers = tiers.slice(startIdx, startIdx + maxVisible);
    const rowH = Math.min(54, (panelH - 54) / Math.max(1, visibleTiers.length));
    const actualH = 54 + visibleTiers.length * rowH + 14;
    const startY = panelTop + (panelH - actualH) / 2;

    ctx.save();
    drawRoundedRect(ctx, panelX, startY, panelW, actualH, 22);
    ctx.fillStyle = 'rgba(6, 14, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(229, 184, 75, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = `800 22px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#EDD6A2';
    ctx.fillText(title || 'سلم الجوائز', panelX + panelW / 2, startY + 28);

    // Draw top-to-bottom descending (highest prize at top, lowest at bottom)
    for (let v = 0; v < visibleTiers.length; v++) {
      const tierIdx = startIdx + (visibleTiers.length - 1 - v);
      const amount = tiers[tierIdx];
      const ry = startY + 52 + v * rowH;
      const isCurrent = tierIdx === activeSlideIndex;
      const isWon = tierIdx < activeSlideIndex || (isCurrent && isRevealed);
      const isMilestone = tierIdx === tiers.length - 1 || tierIdx === 4 || tierIdx === 9;

      if (isCurrent) {
        traceBoxPath(ctx, panelX + 10, ry + 2, panelW - 20, rowH - 6, 12, 'millionaireHex');
        ctx.fillStyle = isRevealed
          ? '#00B050'
          : 'rgba(245, 158, 11, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#FFF3B0';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.font = `${isCurrent ? 900 : 700} ${isCurrent ? 22 : 19}px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = isCurrent ? '#FFFFFF' : isWon ? '#6ee7b7' : isMilestone ? '#FFF3B0' : '#d4a73a';
      ctx.fillText(`${tierIdx + 1}`, panelX + panelW - 22, ry + rowH / 2 - 1);

      ctx.textAlign = 'left';
      ctx.direction = 'ltr';
      ctx.fillText(amount, panelX + 22, ry + rowH / 2 - 1);
      ctx.direction = 'rtl';
    }
    ctx.restore();
    return;
  }

  // Compact Top Strip (9:16 & 16:9 friendly)
  ctx.save();
  const { x: stripX, y: stripY, w: stripW, h: stripH } = metrics;

  traceBoxPath(ctx, stripX, stripY, stripW, stripH, 24, template.boxStyle || 'millionaireHex');
  ctx.fillStyle = 'rgba(7, 17, 52, 0.88)';
  ctx.fill();
  ctx.strokeStyle = resolveBoxStrokeStyle(
    ctx,
    stripX,
    stripY,
    stripW,
    stripH,
    '#d4a73a',
    'gradientGold'
  );
  ctx.lineWidth = 3;
  ctx.stroke();

  // Current tier badge on right (scales proportionally when narrow corner corridors exist)
  const badgeW = Math.min(240, Math.max(145, Math.round(stripW * 0.34)));
  const badgeX = stripX + stripW - badgeW - 18;
  const badgeY = stripY + 10;
  const badgeH = stripH - 20;
  const pulse = isRevealed && revealElapsed < 0.6 ? 1 + 0.06 * Math.sin((revealElapsed / 0.6) * Math.PI) : 1;

  ctx.save();
  ctx.translate(badgeX + badgeW / 2, badgeY + badgeH / 2);
  ctx.scale(pulse, pulse);
  traceBoxPath(ctx, -badgeW / 2, -badgeH / 2, badgeW, badgeH, 16, 'millionaireHex');
  ctx.fillStyle = isRevealed ? '#00B050' : '#d97706';
  ctx.fill();
  ctx.strokeStyle = '#FFF3B0';
  ctx.lineWidth = 2;
  ctx.stroke();

  let tierFont = badgeW < 190 ? 22 : isWide ? 28 : 30;
  ctx.font = `900 ${tierFont}px ${fontStack}`;
  while (tierFont > 16 && ctx.measureText(currentAmount).width > badgeW - 32) {
    tierFont -= 2;
    ctx.font = `900 ${tierFont}px ${fontStack}`;
  }
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(currentAmount, 0, 1);
  ctx.restore();

  // Mini step ladder on left side of the strip
  const maxSteps = Math.min(6, tiers.length);
  let start = Math.max(0, activeSlideIndex - 2);
  if (start + maxSteps > tiers.length) {
    start = Math.max(0, tiers.length - maxSteps);
  }
  const visibleCount = Math.min(maxSteps, tiers.length - start);
  const stepsAreaW = stripW - badgeW - 56;
  const cellW = Math.min(92, (stepsAreaW - (visibleCount - 1) * 8) / Math.max(1, visibleCount));
  const totalRowW = visibleCount * cellW + Math.max(0, visibleCount - 1) * 8;
  const rowStartX = stripX + 24 + (stepsAreaW - totalRowW) / 2;

  for (let k = 0; k < visibleCount; k++) {
    // RTL progression: step 0 at right, higher steps toward left
    const idx = start + k;
    const visualCol = visibleCount - 1 - k;
    const cx = rowStartX + visualCol * (cellW + 8);
    const cy = stripY + (stripH - 42) / 2;
    const isCur = idx === activeSlideIndex;
    const isDone = idx < activeSlideIndex || (isCur && isRevealed);

    drawRoundedRect(ctx, cx, cy, cellW, 42, 10);
    ctx.fillStyle = isCur
      ? isRevealed
        ? 'rgba(0, 176, 80, 0.35)'
        : 'rgba(245, 158, 11, 0.32)'
      : isDone
        ? 'rgba(0, 176, 80, 0.18)'
        : 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = isCur ? '#FACC15' : isDone ? '#34D399' : 'rgba(237, 214, 162, 0.25)';
    ctx.lineWidth = isCur ? 2 : 1;
    ctx.stroke();

    ctx.font = `${isCur ? 800 : 700} ${tiers[idx].length > 7 ? 15 : 17}px ${fontStack}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isCur ? '#FFF3B0' : isDone ? '#6EE7B7' : 'rgba(255,255,255,0.65)';
    ctx.fillText(tiers[idx], cx + cellW / 2, cy + 22);
  }

  ctx.restore();
}

function drawTvStudioSidebar(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  slide: QuestionSlide,
  slides: QuestionSlide[],
  activeSlideIndex: number,
  isRevealed: boolean,
  globalTime: number,
  W: number,
  H: number,
  fontStack: string,
  hasDiffPill: boolean,
  sidebarRect: StageLayerRect
): void {
  if (template.aspectRatio !== '16:9' || template.wideLayoutMode !== 'tvSidebar') return;
  const { x: px, y: py, w: pw, h: ph } = sidebarRect;
  const darkBg = isBackgroundDark(template);
  const accent = template.brandAccentColor?.trim() || template.questionBorderColor || '#EDD6A2';
  const primaryCorrect = template.correctColor || '#00B050';
  const iqStats = computeLiveIqHudStats(activeSlideIndex, Math.max(1, slides.length), template.iqStartValue ?? 90);

  ctx.save();
  drawRoundedRect(ctx, px, py, pw, ph, 24);
  ctx.fillStyle = darkBg ? 'rgba(6, 12, 32, 0.88)' : 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.62);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  let cursorY = py + 24;

  // 1. Studio Show Badge Header
  const showTitle =
    (template.scoreBoardLabel || '').trim() ||
    (slide.slideType === 'dialogue'
      ? 'بودكاست الاستوديو 🎙️'
      : slide.slideType === 'storyScene'
        ? 'الفيلم الوثائقي 🎬'
        : 'استوديو المسابقة 📺');
  drawRoundedRect(ctx, px + 16, cursorY, pw - 32, 52, 14);
  ctx.fillStyle = hexToRgba(accent, 0.16);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.5);
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.font = `900 22px ${fontStack}`;
  ctx.direction = 'rtl';
  ctx.fillStyle = darkBg ? '#FFFFFF' : '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleLines = wrapArabicText(ctx, showTitle, pw - 52);
  ctx.fillText(titleLines[0] || showTitle, px + pw / 2, cursorY + 27);
  cursorY += 66;

  // 2. Progress & Level Card
  const noun = isNarrativeSlideType(slide.slideType) ? 'المشهد' : 'السؤال';
  drawRoundedRect(ctx, px + 16, cursorY, pw - 32, 86, 16);
  ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)';
  ctx.fill();
  ctx.font = `800 21px ${fontStack}`;
  ctx.fillStyle = darkBg ? '#FDE68A' : '#0f172a';
  ctx.fillText(`${noun} ${activeSlideIndex + 1} من ${Math.max(1, slides.length)}`, px + pw / 2, cursorY + 28);
  ctx.font = `700 18px ${fontStack}`;
  ctx.fillStyle = iqStats.rankColor;
  ctx.fillText(`${iqStats.rankLabel} · IQ ${iqStats.iq}`, px + pw / 2, cursorY + 58);
  cursorY += 102;

  // 3. Embedded Prize Ladder (if enabled & sideColumn) OR Episode Question Map Grid
  const showEmbeddedLadder =
    Boolean(template.showPrizeLadder) && (template.prizeLadderStyle || 'topStrip') === 'sideColumn';
  const showFooterPill =
    slide.slideType === 'dialogue' || (hasDiffPill && slide.difficulty === 'hard');
  const footerReserve = showFooterPill ? 74 : 24;
  const availMidH = Math.max(140, py + ph - cursorY - footerReserve);

  if (showEmbeddedLadder && slides.length > 0) {
    const tiers = getSlidePrizeTiers(slides.length, template.prizeLadderAmounts);
    const maxVisible = Math.min(9, tiers.length);
    let startIdx = 0;
    if (tiers.length > maxVisible) {
      startIdx = Math.max(0, Math.min(tiers.length - maxVisible, activeSlideIndex - Math.floor(maxVisible / 2)));
    }
    const visibleTiers = tiers.slice(startIdx, startIdx + maxVisible);
    const rowH = Math.min(44, Math.max(28, availMidH / Math.max(1, visibleTiers.length)));
    for (let v = 0; v < visibleTiers.length; v++) {
      const tierIdx = startIdx + (visibleTiers.length - 1 - v);
      const amount = tiers[tierIdx];
      const ry = cursorY + v * rowH;
      const isCur = tierIdx === activeSlideIndex;
      const isWon = tierIdx < activeSlideIndex || (isCur && isRevealed);
      if (isCur) {
        drawRoundedRect(ctx, px + 16, ry + 2, pw - 32, rowH - 4, 10);
        ctx.fillStyle = isRevealed ? primaryCorrect : 'rgba(245, 158, 11, 0.92)';
        ctx.fill();
      }
      ctx.font = `${isCur ? 900 : 700} ${isCur ? 19 : 17}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = isCur ? '#FFFFFF' : isWon ? '#6ee7b7' : '#d4a73a';
      ctx.fillText(`${tierIdx + 1}`, px + pw - 28, ry + rowH / 2);
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillText(amount, px + 28, ry + rowH / 2);
    }
  } else {
    ctx.font = `700 17px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.72)';
    ctx.textAlign = 'center';
    ctx.fillText('خريطة الحلقة والمحطات', px + pw / 2, cursorY + 14);
    cursorY += 32;

    const total = Math.min(30, Math.max(1, slides.length));
    const cols = total <= 12 ? 4 : 5;
    const rows = Math.ceil(total / cols);
    const gap = 8;
    const cellW = Math.floor((pw - 36 - gap * (cols - 1)) / cols);
    const cellH = Math.min(44, Math.max(26, Math.floor((availMidH - 36 - gap * Math.max(0, rows - 1)) / Math.max(1, rows))));
    const gridStartX = px + pw - 18 - cellW;

    for (let idx = 0; idx < total; idx++) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = gridStartX - col * (cellW + gap);
      const cy = cursorY + row * (cellH + gap);
      const isDone = idx < activeSlideIndex || (idx === activeSlideIndex && isRevealed);
      const isCur = idx === activeSlideIndex;

      drawRoundedRect(ctx, cx, cy, cellW, cellH, 9);
      ctx.fillStyle = isCur
        ? '#F59E0B'
        : isDone
          ? hexToRgba(primaryCorrect, 0.35)
          : darkBg
            ? 'rgba(255,255,255,0.08)'
            : 'rgba(15,23,42,0.08)';
      ctx.fill();
      ctx.strokeStyle = isCur
        ? '#FEF08A'
        : isDone
          ? primaryCorrect
          : darkBg
            ? 'rgba(255,255,255,0.16)'
            : 'rgba(15,23,42,0.14)';
      ctx.lineWidth = isCur ? 2.2 : 1.2;
      ctx.stroke();

      ctx.font = `800 ${cellH < 32 ? 15 : 18}px 'JetBrains Mono', ${fontStack}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isCur ? '#0b0f17' : isDone ? '#6ee7b7' : darkBg ? '#e2e8f0' : '#334155';
      ctx.fillText(String(idx + 1), cx + cellW / 2, cy + cellH / 2 + 1);
    }
  }

  // 4. Optional Bottom Footer Pill (Dialogue speakers / Hard challenge only)
  if (showFooterPill) {
    const footY = py + ph - 56;
    const pulse = 0.65 + 0.35 * Math.sin(globalTime * 4);
    drawRoundedRect(ctx, px + 16, footY, pw - 32, 40, 12);
    ctx.fillStyle = darkBg ? 'rgba(0, 176, 80, 0.14)' : 'rgba(0, 176, 80, 0.1)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(primaryCorrect, 0.55);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px + pw - 32, footY + 20, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba('#22C55E', pulse);
    ctx.fill();
    ctx.font = `700 17px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = darkBg ? '#A7F3D0' : '#047857';
    const footText =
      slide.slideType === 'dialogue'
        ? `${slide.speakerNames?.[0] || 'مذيع 1'} × ${slide.speakerNames?.[1] || 'مذيع 2'}`
        : 'مرحلة التحدي الصعب 🔥';
    ctx.fillText(footText, px + pw / 2 - 8, footY + 21);
  }

  ctx.restore();
}

export interface StageLayerRect {
  x: number;
  y: number;
  w: number;
  h: number;
  outerX: number;
  outerY: number;
  outerW: number;
  outerH: number;
}

export interface StageLayerLayout {
  W: number;
  H: number;
  isWide: boolean;
  isFreeLayout: boolean;
  wideLeftBound: number;
  wideRightBound: number;
  wideAvailW: number;
  wideCenterX: number;
  shiftForWideLadder: number;
  topSafeFloor: number;
  bottomMargin: number;
  bottomSafeLimit: number;
  protrusions: {
    qTop: number;
    qBottom: number;
    qSide: number;
    optTop: number;
    optBottom: number;
    optSide: number;
  };
  header: {
    progress?: StageLayerRect;
    diffPill?: StageLayerRect;
    prizeLadder?: StageLayerRect;
    tvSidebar?: StageLayerRect;
    brand?: StageLayerRect;
  };
  badge?: StageLayerRect & {
    centerX: number;
    centerY: number;
    boxW: number;
    boxH: number;
    font: number;
    scale: number;
    text: string;
  };
  image?: StageLayerRect & {
    centerX: number;
    centerY: number;
    frameW: number;
    frameH: number;
    placement: QuestionImagePlacement;
  };
  question: StageLayerRect & {
    centerX: number;
    centerY: number;
    w: number;
    h: number;
    fontSize: number;
    lines: string[];
    lineHeight: number;
    hasMath: boolean;
    padX: number;
    padY: number;
    rawText: string;
    insideImage?: {
      x: number;
      y: number;
      w: number;
      h: number;
      layout: QuestionImageInsideLayout;
      textCenterX: number;
      textCenterY: number;
      textMaxW: number;
    };
  };
  options: {
    areaCenterX: number;
    startPx: number;
    bottomPx: number;
    totalH: number;
    totalW: number;
    optH: number;
    rowGap: number;
    colGap: number;
    customColGap: number;
    vertCenterGap: number;
    isCenteredVerticalSplit: boolean;
    verticalSplitIdx: number;
    extImgTopPad: number;
    extImgBottomPad: number;
    extImgHeight: number;
    items: (StageLayerRect & { centerX: number; centerY: number; boxW: number; boxH: number })[];
  };
  timer: StageLayerRect & {
    enabled: boolean;
    placement: TimerPlacement;
    centerX: number;
    centerY: number;
    boxW: number;
    boxH: number;
    effectiveScale: number;
    gapTop: number;
    gapBottom: number;
  };
  explanation?: StageLayerRect & {
    centerX: number;
    centerY: number;
    boxW: number;
    boxH: number;
    lines: string[];
    hasMath: boolean;
    fontSize: number;
    text: string;
    sourceText?: string;
    fontStack: string;
    cardStyle: ExplanationCardStyle;
  };
}

function makeLayerRect(
  x: number,
  y: number,
  w: number,
  h: number,
  padTop = 0,
  padBottom = 0,
  padLeft = 0,
  padRight = 0
): StageLayerRect {
  return {
    x,
    y,
    w,
    h,
    outerX: x - padLeft,
    outerY: y - padTop,
    outerW: w + padLeft + padRight,
    outerH: h + padTop + padBottom,
  };
}

export function rectsIntersect(a: StageLayerRect, b: StageLayerRect, minGap = 2): boolean {
  return (
    a.outerX < b.outerX + b.outerW + minGap &&
    a.outerX + a.outerW + minGap > b.outerX &&
    a.outerY < b.outerY + b.outerH + minGap &&
    a.outerY + a.outerH + minGap > b.outerY
  );
}

export function computeStageLayerLayout(
  ctx: CanvasRenderingContext2D,
  slide: QuestionSlide,
  slideCount: number,
  template: TemplateSettings,
  timing: TimingSettings,
  slideImgDimensions?: { width: number; height: number } | null
): StageLayerLayout {
  const { width: W, height: H } = getCanvasDimensions(template);
  const isWide = template.aspectRatio === '16:9';
  const isSquare = template.aspectRatio === '1:1';
  const isFreeLayout = Boolean(template.freeLayoutMode);
  const fontStack = `'${template.fontFamily}', 'Cairo', 'Tajawal', sans-serif`;
  const isChannelLayout = template.optionsLayout === 'channel2x2';
  const isTrueFalse = slide.slideType === 'trueFalse';
  const isVersus = slide.slideType === 'versus';
  const isClues = slide.slideType === 'clues';
  const isMultiple3 = slide.slideType === 'multiple3';
  const isOddOneOut = slide.slideType === 'oddOneOut';
  const isEmojiPuzzle = slide.slideType === 'emojiPuzzle';
  const isHigherLower = slide.slideType === 'higherLower';
  const isStroopTest = slide.slideType === 'stroopTest';
  const isMemoryFlash = slide.slideType === 'memoryFlash';
  const isWordCipher = slide.slideType === 'wordCipher';
  const isOpticalIllusion = slide.slideType === 'opticalIllusion';
  const isWouldYouRather = slide.slideType === 'wouldYouRather';
  const isBracket = slide.slideType === 'bracket';
  const isBarRace = slide.slideType === 'barRace';
  const isBlitzRush = slide.slideType === 'blitzRush';
  const isSilhouetteGuess = slide.slideType === 'silhouetteGuess';
  const isConnectionLink = slide.slideType === 'connectionLink';
  const isTeamBattle = slide.slideType === 'teamBattle';
  const isSingleStageMode =
    isOddOneOut ||
    isEmojiPuzzle ||
    isStroopTest ||
    isMemoryFlash ||
    isWordCipher ||
    isOpticalIllusion ||
    isSilhouetteGuess;
  const isTwoOptionSideBySide =
    isTrueFalse || isVersus || isHigherLower || isWouldYouRather || isTeamBattle;
  const boxStyle: BoxShapeStyle = template.boxStyle || 'flat';
  const borderStyle: BoxBorderStyle = template.borderStyle || 'solid';
  const timerScale = Math.max(0.5, Math.min(1.8, template.timerScale ?? 1));
  const badgeScale = Math.max(0.6, Math.min(1.8, template.badgeScale ?? 1));

  // Real visual protrusion envelopes (lips, stacked cards, brackets, reveal scale/glow, wings)
  const bevelLip = boxStyle === 'bevel3d' ? 12 : boxStyle === 'pill3d' ? 10 : boxStyle === 'layeredCard' ? 11 : 0;
  const layeredSide = boxStyle === 'layeredCard' ? 10 : 0;
  const bracketPad = borderStyle === 'cornerBrackets' ? 5 : 0;
  const haloPad = (template.glowIntensity ?? 0) > 0.05 ? 6 : 3;

  const qTop = Math.max(haloPad, bracketPad);
  const qBottom = Math.max(bevelLip, haloPad, bracketPad) + 3;
  const qSide = Math.max(layeredSide, haloPad, bracketPad);
  const optTop = Math.max(haloPad, bracketPad) + 4;
  const optBottom = Math.max(bevelLip, haloPad, bracketPad) + 5;
  const optSide = Math.max(layeredSide, haloPad, bracketPad) + 4;

  // === Layer 1: Header Chrome ===
  const diffMode = slide.difficulty || 'none';
  const hasDiffPill = diffMode !== 'none';
  const hasProgress = Boolean(template.showProgressCounter && slideCount > 1);
  const hasBrand = Boolean(
    template.brandLogoDataUrl ||
      (template.brandHandleText || '').trim() ||
      (template.showChannelName !== false && (template.brandChannelName || '').trim())
  );
  const brandPos = template.brandLogoPosition || 'topRight';
  const hasTopCornerBrand = hasBrand && (brandPos === 'topRight' || brandPos === 'topLeft');
  const hasBottomCornerBrand = hasBrand && (brandPos === 'bottomRight' || brandPos === 'bottomLeft');

  let brandRect: StageLayerRect | undefined;
  if (hasBrand) {
    const bAnchor = resolveBrandAnchor(template, W, H);
    const visW = Math.max(bAnchor.size, bAnchor.handleEstW);
    const topEdge = bAnchor.anchorY - bAnchor.size / 2;
    const totalH = bAnchor.size + (bAnchor.handleHeight > 0 ? 38 : 0);
    brandRect = makeLayerRect(bAnchor.anchorX - visW / 2, topEdge, visW, totalH, 4, 4, 4, 4);
  }

  let diffPillRect: StageLayerRect | undefined;
  if (hasDiffPill) {
    const placeRightSide = hasTopCornerBrand && brandPos === 'topLeft';
    const pillW = isWide ? 216 : 208;
    const pillH = 42;
    const marginX = isWide ? 48 : 36;
    const pillX = placeRightSide ? W - marginX - pillW : marginX;
    const pillY = (isWide ? 42 : 76) - pillH / 2;
    diffPillRect = makeLayerRect(pillX, pillY, pillW, pillH, 2, 2, 2, 2);
  }

  let progressRect: StageLayerRect | undefined;
  if (hasProgress) {
    let progW = isWide ? 320 : 280;
    const progY = isWide ? 42 : 76;
    if (brandRect && hasTopCornerBrand) {
      const corridorHalf = Math.min(
        Math.abs(W / 2 - brandRect.outerX),
        Math.abs(brandRect.outerX + brandRect.outerW - W / 2)
      );
      if (brandRect.outerX < W / 2 + progW / 2 && brandRect.outerX + brandRect.outerW > W / 2 - progW / 2) {
        progW = Math.max(170, Math.min(progW, corridorHalf * 2 - 20));
      }
    }
    progressRect = makeLayerRect(W / 2 - progW / 2, progY - 18, progW, 38, 2, 2, 2, 2);
  }

  const isTvSidebar = isWide && template.wideLayoutMode === 'tvSidebar';
  const tvSidebarRect = isTvSidebar
    ? makeLayerRect(34, hasDiffPill ? 84 : 64, 326, H - (hasDiffPill ? 84 : 64) - 42, 3, 3, 3, 3)
    : undefined;
  const ladderMetrics =
    isTvSidebar && template.prizeLadderStyle === 'sideColumn'
      ? null
      : getPrizeLadderMetrics(template, slideCount, W, H, hasDiffPill);
  const prizeLadderRect = ladderMetrics
    ? makeLayerRect(ladderMetrics.x, ladderMetrics.y, ladderMetrics.w, ladderMetrics.h, 3, 3, 3, 3)
    : undefined;

  const wideLeftBound = isTvSidebar
    ? tvSidebarRect!.x + tvSidebarRect!.w + 26
    : ladderMetrics?.mode === 'sideColumn'
      ? ladderMetrics.x + ladderMetrics.w + 26
      : 48;
  const wideRightBound = W - 48;
  const hasLeftSidebar = isWide && (isTvSidebar || ladderMetrics?.mode === 'sideColumn');
  const shiftForWideLadder = isTvSidebar
    ? Math.round((wideLeftBound - 48) / 2)
    : ladderMetrics?.mode === 'sideColumn'
      ? 126
      : 0;
  const wideAvailW = wideRightBound - wideLeftBound;
  const wideCenterX = (wideLeftBound + wideRightBound) / 2;
  const mapStagePctToX = (pct: number) =>
    hasLeftSidebar ? wideLeftBound + (pct / 100) * wideAvailW : (pct / 100) * W;
  const clampStageX = (cx: number, halfSpan: number) =>
    hasLeftSidebar
      ? Math.max(wideLeftBound + halfSpan, Math.min(wideRightBound - halfSpan, cx))
      : cx;

  let topSafeFloor = isWide ? 24 : 44;
  if (progressRect) {
    topSafeFloor = Math.max(topSafeFloor, progressRect.outerY + progressRect.outerH + 14);
  }
  if (diffPillRect) {
    topSafeFloor = Math.max(topSafeFloor, diffPillRect.outerY + diffPillRect.outerH + 14);
  }
  if (prizeLadderRect && ladderMetrics?.mode === 'topStrip') {
    topSafeFloor = Math.max(topSafeFloor, prizeLadderRect.outerY + prizeLadderRect.outerH + 16);
  }
  if (brandRect && hasTopCornerBrand && !isFreeLayout) {
    topSafeFloor = Math.max(topSafeFloor, brandRect.outerY + brandRect.outerH + 14);
  }

  // === Layer 2: Top Badge ===
  const safeBadge = (slide.badgeText ?? '').trim();
  const hasTopBadge = Boolean(template.showBadge && safeBadge);
  let badgeData: StageLayerLayout['badge'];
  let contentTopFloor = topSafeFloor;
  if (hasTopBadge) {
    let badgeFont = isWide ? 34 : 32;
    ctx.font = `700 ${badgeFont}px ${fontStack}`;
    ctx.direction = 'rtl';
    let textW = ctx.measureText(safeBadge).width;
    const padX = 46;
    const maxBadgeBoxW = isWide ? Math.min(wideAvailW - 40, 760) : W - 140;
    while (badgeFont > 20 && textW + padX * 2 > maxBadgeBoxW) {
      badgeFont -= 2;
      ctx.font = `700 ${badgeFont}px ${fontStack}`;
      textW = ctx.measureText(safeBadge).width;
    }
    const boxW = Math.min(maxBadgeBoxW, textW + padX * 2);
    const boxH = 66;
    const visW = boxW * badgeScale;
    const visH = boxH * badgeScale;
    const rawBadgeCenterX =
      isWide && (template.badgeX ?? 50) === 50
        ? wideCenterX
        : mapStagePctToX(template.badgeX ?? 50);
    const centerX =
      hasLeftSidebar || !isFreeLayout
        ? Math.max(
            (isWide ? wideLeftBound : 24) + visW / 2,
            Math.min((isWide ? wideRightBound : W - 24) - visW / 2, rawBadgeCenterX)
          )
        : rawBadgeCenterX;
    const desiredBadgeY =
      isWide && !isFreeLayout
        ? Math.min(H * 0.16, (template.badgeY / 100) * H)
        : (template.badgeY / 100) * H;
    const centerY = isFreeLayout
      ? desiredBadgeY
      : Math.max(topSafeFloor + visH / 2 + 6, desiredBadgeY);

    badgeData = {
      ...makeLayerRect(centerX - visW / 2, centerY - visH / 2, visW, visH, 2, 2, 2, 2),
      centerX,
      centerY,
      boxW,
      boxH,
      font: badgeFont,
      scale: badgeScale,
      text: safeBadge,
    };
    if (!isFreeLayout) {
      contentTopFloor = centerY + visH / 2 + 16;
    }
  }

  // === Layer 3 & 4: Slide Image & Question Box Measurements ===
  const imgPlacement: QuestionImagePlacement = slide.imagePlacement || 'aboveBox';
  const hasSlideImg =
    !isSilhouetteGuess &&
    imgPlacement !== 'slideBackground' &&
    Boolean(slideImgDimensions && slideImgDimensions.width > 0 && slideImgDimensions.height > 0);
  const imgInsideLayout: QuestionImageInsideLayout = slide.imageInsideLayout || 'belowText';
  const imgUserScale = Math.max(0.4, Math.min(1.8, (slide.imageScale ?? 100) / 100));
  const imgOffsetX = Math.max(-220, Math.min(220, slide.imageOffsetX ?? 0));
  const imgOffsetY = Math.max(-220, Math.min(220, slide.imageOffsetY ?? 0));
  const isExternalAboveImg = hasSlideImg && imgPlacement === 'aboveBox';
  const isExternalBelowImg = hasSlideImg && imgPlacement === 'belowBox';
  const isInsideBoxImg = hasSlideImg && imgPlacement === 'insideBox';
  const isInsideSideImg =
    isInsideBoxImg && (imgInsideLayout === 'sideRight' || imgInsideLayout === 'sideLeft');
  const isInsideVertImg =
    isInsideBoxImg && (imgInsideLayout === 'belowText' || imgInsideLayout === 'aboveText');

  const imgAspect = hasSlideImg
    ? slideImgDimensions!.width / Math.max(1, slideImgDimensions!.height)
    : 1;
  let estWideImgW = 0;
  if (isExternalAboveImg && isWide) {
    estWideImgW = Math.min(440, (imgAspect >= 1 ? 350 : 270 * imgAspect) * Math.min(1.35, imgUserScale));
  }

  const userQW = (Math.max(30, Math.min(98, template.questionWidth || 78)) / 100) * W;
  const wingReserve = boxStyle === 'millionaireHex' && !isWide ? 88 : 0;
  const wideMaxQW = isExternalAboveImg ? Math.max(400, wideAvailW - estWideImgW - 56) : wideAvailW;
  const qW =
    isWide
      ? Math.min(wideMaxQW, userQW)
      : isFreeLayout
        ? userQW
        : Math.min(W - 24 - qSide * 2 - wingReserve, userQW);

  const qPadX = isWide ? 48 : 28;
  let qPadY = isWide ? 26 : 22;
  const qRawText = slide.question || 'اكتب نص السؤال هنا';
  const qHasMath = hasMathSyntax(qRawText);

  const insideSideImgW = isInsideSideImg
    ? Math.min(qW * 0.44, Math.max(88, (isWide ? 185 : 175) * imgUserScale))
    : 0;
  const insideSideGap = isInsideSideImg ? 20 : 0;
  const qTextMaxW = Math.max(150, qW - qPadX * 2 - insideSideImgW - insideSideGap);

  let qFontSize = isWide
    ? Math.min(68, Math.max(42, Math.round(template.questionFontSize * 0.88)))
    : template.questionFontSize;

  if (isChannelLayout && !isWide && !isFreeLayout) {
    if (qRawText.length > 65) qFontSize = Math.round(qFontSize * 0.62);
    else if (qRawText.length > 38) qFontSize = Math.round(qFontSize * 0.78);
  } else if (isWide && qRawText.length > 75) {
    qFontSize = Math.round(qFontSize * 0.8);
  }

  ctx.font = `800 ${qFontSize}px ${fontStack}`;
  ctx.direction = 'rtl';
  let qLines = qHasMath ? [qRawText] : wrapArabicText(ctx, qRawText, qTextMaxW);
  if ((!isFreeLayout || isWide) && !qHasMath && qLines.length > 3 && qFontSize > 34) {
    qFontSize = Math.max(34, Math.round(qFontSize * 0.82));
    ctx.font = `800 ${qFontSize}px ${fontStack}`;
    qLines = wrapArabicText(ctx, qRawText, qTextMaxW);
  }

  let minChannelQH =
    (template.questionHeightPct ?? 0) > 0
      ? isWide && template.questionHeightPct === 16
        ? Math.round(H * 0.2)
        : (template.questionHeightPct / 100) * H
      : 0;

  let insideImgW = 0;
  let insideImgH = 0;
  const insideVertGap = isInsideVertImg ? 18 : 0;
  const sizeInsideImg = (scaleOverride?: number) => {
    if (!isInsideBoxImg || imgInsideLayout === 'backdrop') {
      insideImgW = 0;
      insideImgH = 0;
      return;
    }
    const sc = scaleOverride ?? imgUserScale;
    if (isInsideSideImg) {
      insideImgW = Math.min(qW * 0.44, Math.max(84, (isWide ? 185 : 175) * sc));
      insideImgH = Math.min(
        isWide ? 240 : 300,
        Math.max(82, insideImgW / Math.max(0.55, Math.min(1.85, imgAspect)))
      );
    } else {
      const maxInnerW = Math.max(120, qW - qPadX * 2);
      const baseH = isWide ? 148 : 190;
      insideImgH = Math.min(isWide ? 260 : 420, Math.max(68, baseH * sc));
      insideImgW =
        slide.imageFit === 'contain'
          ? Math.min(maxInnerW, insideImgH * imgAspect)
          : Math.min(maxInnerW, Math.max(insideImgH * Math.max(0.85, imgAspect), maxInnerW * Math.min(1, 0.72 * sc)));
    }
  };
  sizeInsideImg();

  if (template.autoFitText && !qHasMath) {
    const targetMaxH =
      minChannelQH > 0 ? minChannelQH - qPadY * 2 - (isInsideVertImg ? insideImgH + insideVertGap : 0) : Infinity;
    while (
      qFontSize > 28 &&
      (qLines.length > 3 || qLines.length * (qFontSize * 1.28) > targetMaxH)
    ) {
      qFontSize -= 2;
      ctx.font = `800 ${qFontSize}px ${fontStack}`;
      qLines = wrapArabicText(ctx, qRawText, qTextMaxW);
    }
  }

  const measureQuestionBlock = (fSize: number, padY: number, minH: number) => {
    const lH = fSize * (qHasMath ? 1.45 : 1.28);
    let lines = qLines;
    if (!qHasMath) {
      ctx.font = `800 ${fSize}px ${fontStack}`;
      ctx.direction = 'rtl';
      lines = wrapArabicText(ctx, qRawText, qTextMaxW);
    }
    const textH = qHasMath
      ? Math.max(lH, measureSmartQuizTextHeight(ctx, qRawText, qTextMaxW, fSize, fontStack, 800, 3))
      : Math.max(lH, lines.length * lH);
    const contentH = isInsideVertImg
      ? textH + insideVertGap + insideImgH
      : isInsideSideImg
        ? Math.max(textH, insideImgH)
        : textH;
    const totalH = Math.max(minH, contentH + padY * 2);
    return { lH, lines, textH, totalH };
  };

  let qMetrics = measureQuestionBlock(qFontSize, qPadY, minChannelQH);
  let qLineHeight = qMetrics.lH;
  qLines = qMetrics.lines;
  let qH = qMetrics.totalH;

  let imgFrameW = 0;
  let imgFrameH = 0;
  const sizeImgFrame = (maxBoxH: number) => {
    if (!hasSlideImg || isInsideBoxImg) {
      imgFrameW = 0;
      imgFrameH = 0;
      return;
    }
    if (isWide && isExternalAboveImg) {
      const maxW = Math.min(460, 360 * Math.max(0.5, Math.min(1.4, imgUserScale)));
      const clampedH = Math.min(maxBoxH, Math.max(120, Math.min(340, (qH + 12) * Math.max(0.75, Math.min(1.3, imgUserScale)))));
      const effectiveClampH = maxBoxH < 140 ? Math.max(95, maxBoxH) : clampedH;
      imgFrameW = imgAspect >= 1 ? maxW : Math.min(maxW, effectiveClampH * imgAspect);
      imgFrameH = imgFrameW / imgAspect;
      if (imgFrameH > effectiveClampH) {
        imgFrameH = effectiveClampH;
        imgFrameW = imgFrameH * imgAspect;
      }
    } else {
      const maxW = Math.min(W - 64, (isWide ? 480 : 540) * Math.max(0.5, Math.min(1.65, imgUserScale)));
      imgFrameH = Math.max(70, maxBoxH);
      imgFrameW = Math.min(maxW, imgFrameH * imgAspect);
      if (imgFrameW / imgAspect > imgFrameH) {
        imgFrameH = imgFrameW / imgAspect;
      }
    }
  };
  sizeImgFrame((isWide ? (isExternalBelowImg ? 240 : 300) : 235) * imgUserScale);

  const imgOuterPad = 12;
  const minImgToQGap = imgOuterPad + (isExternalBelowImg ? qBottom : qTop) + 8;
  let imgToQGap =
    (isExternalAboveImg && !isWide) || isExternalBelowImg ? Math.max(24, minImgToQGap) : 0;
  const computeMinQCenterY = () =>
    contentTopFloor +
    (isExternalAboveImg && !isWide ? imgFrameH + imgOuterPad * 2 + imgToQGap : 4) +
    (isWide && isExternalAboveImg
      ? Math.max(qH + qTop + qBottom, imgFrameH + imgOuterPad * 2) / 2
      : qH / 2 + qTop);

  let minQCenterY = computeMinQCenterY();
  const desiredQCenterY =
    isWide && !isFreeLayout
      ? Math.max(142, Math.min(H * 0.34, (template.questionY / 100) * H * 0.78))
      : isSquare && !isFreeLayout
        ? Math.max(140, Math.min(H * 0.32, (template.questionY / 100) * H))
        : (template.questionY / 100) * H;
  let resolvedQCenterY = isFreeLayout ? desiredQCenterY : Math.max(minQCenterY, desiredQCenterY);

  // === Layer 5 & 6: Options + Timer + Explanation Sizing ===
  const optionCount = isSingleStageMode ? 1 : isTwoOptionSideBySide ? 2 : isClues || isMultiple3 ? 3 : 4;
  const is2x2Layout =
    isSingleStageMode || isBarRace
      ? false
      : isHigherLower || isWouldYouRather || isBracket || isTeamBattle || isConnectionLink
        ? true
        : !isClues && (template.optionsLayout === 'channel2x2' || template.optionsLayout === 'grid2x2');
  const rowsCount = isSingleStageMode
    ? 1
    : isClues
      ? 3
      : !is2x2Layout
        ? isTwoOptionSideBySide
          ? 2
          : isMultiple3
            ? 3
            : 4
        : isTwoOptionSideBySide
          ? 1
          : 2;
  const userOptAreaW = (Math.max(35, Math.min(100, template.optionsWidth ?? 94)) / 100) * W;
  const maxStageOptW = isWide ? wideAvailW : W - 24 - optSide * 2;
  let totalOptionsW = isWide
    ? Math.min(wideAvailW, userOptAreaW)
    : isFreeLayout
      ? userOptAreaW
      : Math.min(maxStageOptW, userOptAreaW);

  const hasAnyOptionImg = Array.from({ length: optionCount }, (_, idx) =>
    Boolean(slide.optionImages?.[idx]?.dataUrl)
  ).some(Boolean);
  const optImgPlacement: OptionImagePlacement = slide.optionImagePlacement || 'insideRight';
  const optImgScale = Math.max(0.4, Math.min(1.8, (slide.optionImageScale ?? 100) / 100));
  const extOptImgH =
    hasAnyOptionImg && (optImgPlacement === 'aboveBox' || optImgPlacement === 'belowBox')
      ? Math.round((isWide ? 74 : 102) * optImgScale)
      : 0;
  const extOptTopPad = optImgPlacement === 'aboveBox' && extOptImgH > 0 ? extOptImgH + 10 : 0;
  const extOptBottomPad = optImgPlacement === 'belowBox' && extOptImgH > 0 ? extOptImgH + 10 : 0;

  let baseOptH = isSingleStageMode
    ? isWide
      ? 320
      : isSquare
        ? 410
        : 540
    : isHigherLower || isWouldYouRather || isTeamBattle
      ? isWide
        ? 255
        : isSquare
          ? 320
          : 410
      : isConnectionLink
        ? isWide
          ? 130
          : isSquare
            ? 155
            : 185
        : isBracket
          ? isWide
            ? 168
            : isSquare
              ? 200
              : 250
          : isWide
            ? !is2x2Layout
              ? Math.min(112, Math.max(72, Math.round(template.optionHeight * 0.72)))
              : Math.min(156, Math.max(92, template.optionHeight))
            : isClues && !isWide
              ? Math.min(136, Math.max(108, template.optionHeight))
              : template.optionHeight;
  if (!isSingleStageMode && hasAnyOptionImg && optImgPlacement === 'insideTop') {
    baseOptH = Math.max(
      baseOptH,
      Math.round((isWide ? 160 : 206) * Math.max(0.82, Math.min(1.3, optImgScale)))
    );
  }
  let effectiveOptH =
    !isSingleStageMode &&
    !isHigherLower &&
    !isWouldYouRather &&
    !isTeamBattle &&
    isTwoOptionSideBySide &&
    is2x2Layout &&
    (!isFreeLayout || isWide)
      ? Math.max(baseOptH, isWide ? 168 : isVersus ? 210 : 178)
      : baseOptH;

  const userGap = Math.max(0, template.optionsGap ?? 26);
  const customColGap = template.optionsColGap ?? 0;
  const minVisualRowGap =
    (isConnectionLink ? (isWide ? 62 : 76) : 4) + optTop + optBottom + extOptTopPad + extOptBottomPad;
  const minVisualColGap =
    optSide * 2 + (isConnectionLink ? (isWide ? 64 : 74) : isVersus && is2x2Layout ? 82 : 6);
  let effectiveRowGap = isFreeLayout
    ? Math.max(userGap, extOptTopPad + extOptBottomPad)
    : Math.max(minVisualRowGap, isWide ? Math.min(40, Math.max(14, userGap)) : userGap);
  let effectiveColGap = isFreeLayout
    ? customColGap > 0
      ? customColGap
      : userGap
    : Math.max(minVisualColGap, customColGap > 0 ? customColGap : Math.max(14, userGap));

  const hasTimerEnabled =
    template.timerStyle !== 'none' &&
    (timing.thinkingDuration > 0 || (slide.thinkingDuration ?? 0) > 0);
  const timerPlacement: TimerPlacement = template.timerPlacement || 'aboveOptions';
  let extraQGap = Math.max(0, Math.min(240, template.questionToOptionsGap ?? 0));
  const extraCenterSpread = Math.max(0, Math.min(200, template.optionsCenterGap ?? 24));

  const rawTimerBoxW =
    template.timerStyle === 'bar'
      ? timerPlacement === 'centerOfOptions'
        ? Math.min(260, totalOptionsW * 0.44)
        : totalOptionsW * 0.72
      : template.timerStyle === 'pillCountdown'
        ? (isWide ? 210 : 236) * timerScale
        : template.timerStyle === 'channelBox' || template.timerStyle === 'hexBadge'
          ? (isWide ? 128 : 144) * timerScale
          : (isWide ? 106 : 120) * timerScale;
  const rawTimerBoxH = !hasTimerEnabled
    ? 0
    : template.timerStyle === 'channelBox' || template.timerStyle === 'hexBadge'
      ? (isWide ? 100 : 116) * timerScale
      : template.timerStyle === 'circle' || template.timerStyle === 'neonRing'
        ? (isWide ? 102 : 116) * timerScale
        : template.timerStyle === 'pillCountdown'
          ? (isWide ? 74 : 84) * timerScale
          : template.timerStyle === 'bar'
            ? 74 * timerScale
            : (isWide ? 80 : 92) * timerScale;

  let timerFitScale = 1;
  let timerBoxW = rawTimerBoxW;
  let timerBoxH = rawTimerBoxH;

  let verticalCenterGap = effectiveRowGap;
  const isCenteredVerticalSplit =
    hasTimerEnabled &&
    timerPlacement === 'centerOfOptions' &&
    !is2x2Layout &&
    optionCount >= 2;
  const verticalSplitIdx = isTwoOptionSideBySide || isClues ? 0 : 1;

  if (hasTimerEnabled && timerPlacement === 'centerOfOptions') {
    if (!is2x2Layout) {
      verticalCenterGap = Math.max(effectiveRowGap, timerBoxH + optTop + optBottom + 18 + extraCenterSpread * 0.4);
    } else {
      // Ensure centered timer fits strictly inside horizontal column corridor without clipping option cards
      const minNeededColGap = timerBoxW + optSide * 2 + 22 + extraCenterSpread * 0.4;
      if (!isFreeLayout && totalOptionsW - minNeededColGap < 2 * 145) {
        totalOptionsW = Math.min(maxStageOptW, Math.max(totalOptionsW, 2 * 145 + minNeededColGap));
        const maxPossibleGap = Math.max(40, totalOptionsW - 2 * 145);
        if (minNeededColGap > maxPossibleGap) {
          timerFitScale = Math.max(
            0.58,
            (maxPossibleGap - optSide * 2 - 20) / Math.max(1, rawTimerBoxW)
          );
          timerBoxW = rawTimerBoxW * timerFitScale;
          timerBoxH = rawTimerBoxH * timerFitScale;
        }
      }
      const reqGap = timerBoxW + optSide * 2 + 20 + extraCenterSpread * 0.4;
      effectiveColGap = isFreeLayout
        ? Math.min(Math.max(40, totalOptionsW - 2 * 140), Math.max(customColGap > 0 ? customColGap : userGap, reqGap))
        : Math.min(Math.max(40, totalOptionsW - 2 * 145), Math.max(effectiveColGap, reqGap));

      if (!isTwoOptionSideBySide) {
        effectiveRowGap = Math.max(
          effectiveRowGap,
          timerBoxH + optTop + optBottom + 18 + extraCenterSpread * 0.4
        );
      }
    }
  }

  // Measure Explanation Note
  const expTextTrimmed = (slide.explanationText || '').trim();
  const expSourceTrimmed = (slide.explanationSource || '').trim();
  const expFontFamily =
    template.explanationFontFamily && template.explanationFontFamily !== 'inherit'
      ? template.explanationFontFamily
      : template.fontFamily;
  const expFontStack = `'${expFontFamily}', 'Cairo', 'Tajawal', sans-serif`;
  const expCardStyle: ExplanationCardStyle = template.explanationStyle || 'card';
  const hasExplanation = Boolean(
    template.showExplanationOnReveal && !template.hiddenLayers?.explanation && expTextTrimmed
  );
  const hasCustomExpWidth =
    typeof template.explanationWidth === 'number' && Number.isFinite(template.explanationWidth);
  const expWidthPct = hasCustomExpWidth
    ? Math.max(30, Math.min(98, template.explanationWidth!))
    : Math.max(35, Math.min(100, template.optionsWidth));
  let expBoxW = hasCustomExpWidth
    ? (expWidthPct / 100) * W
    : Math.min(W - 120, Math.max(720, (expWidthPct / 100) * W));
  let expFontSize = Math.max(20, Math.min(44, template.explanationFontSize ?? 30));
  let expBoxH = 0;
  let expLines: string[] = [];
  const expHasMath = hasExplanation && hasMathSyntax(expTextTrimmed);
  const expSourceH = expSourceTrimmed ? 34 : 0;
  const measureExplanation = (fSz: number) => {
    if (!hasExplanation) return;
    if (isWide) {
      expBoxW = Math.min(hasLeftSidebar || !isFreeLayout ? wideAvailW : W - 40, expBoxW);
    } else if (!isFreeLayout) {
      expBoxW = Math.min(W - 72, expBoxW);
    } else {
      expBoxW = Math.min(W - 24, expBoxW);
    }
    const maxW = expBoxW - 48;
    if (expHasMath) {
      const mH = measureSmartQuizTextHeight(ctx, expTextTrimmed, maxW, fSz, expFontStack, 700, 2);
      expBoxH = Math.max(72, mH + 30 + expSourceH);
    } else {
      ctx.font = `700 ${fSz}px ${expFontStack}`;
      ctx.direction = 'rtl';
      expLines = wrapArabicText(ctx, expTextTrimmed, maxW).slice(0, 2);
      expBoxH = expLines.length * (fSz + 10) + 28 + expSourceH;
    }
  };
  measureExplanation(expFontSize);

  let timerGapTop = hasTimerEnabled && timerPlacement === 'aboveOptions' ? 16 : 0;
  let timerGapBottom = hasTimerEnabled && timerPlacement === 'aboveOptions' ? 16 : 0;
  let reserveFreeTimerSlot = false;
  const getQAndImgBottomOuter = () => {
    const qBaseBottom = resolvedQCenterY + qH / 2 + qBottom;
    if (isExternalBelowImg) {
      return Math.max(qBaseBottom, resolvedQCenterY + qH / 2 + imgToQGap + imgFrameH + imgOuterPad);
    }
    if (isExternalAboveImg && isWide) {
      return Math.max(qBaseBottom, resolvedQCenterY + imgFrameH / 2 + imgOuterPad);
    }
    return qBaseBottom;
  };
  const computeMinGapQToOptions = () =>
    ((hasTimerEnabled && (timerPlacement === 'aboveOptions' || reserveFreeTimerSlot))
      ? timerGapTop + timerBoxH + timerGapBottom + optTop + extOptTopPad
      : Math.max(20, optTop + 14) + extOptTopPad) + extraQGap;

  const isSplitActive = Boolean(template.splitScreenEnabled) && !isWide;
  const splitReservedBottom = isSplitActive ? Math.round(H * 0.39) : 0;
  let bottomMargin = (isWide ? 24 : isSquare ? 36 : 88) + splitReservedBottom;
  if (brandRect && hasBottomCornerBrand && !isFreeLayout && !isSplitActive) {
    const widestBottomSpan = Math.max(totalOptionsW, hasExplanation ? expBoxW : 0);
    const leftEdge = W / 2 - widestBottomSpan / 2;
    const rightEdge = W / 2 + widestBottomSpan / 2;
    if (leftEdge < brandRect.outerX + brandRect.outerW + 10 && rightEdge > brandRect.outerX - 10) {
      bottomMargin = Math.max(bottomMargin, H - brandRect.outerY + 16);
    }
  }

  let expReserveGap = 16;
  let belowTimerGap = 16;
  const computeBottomSafeLimit = () => {
    const expReserve =
      hasExplanation && typeof template.explanationY !== 'number'
        ? expBoxH + expReserveGap + 8
        : 0;
    const belowReserve =
      hasTimerEnabled && timerPlacement === 'belowOptions'
        ? optBottom + extOptBottomPad + belowTimerGap + timerBoxH + 14
        : optBottom + extOptBottomPad + 8;
    return H - bottomMargin - expReserve - belowReserve;
  };

  let bottomSafeLimit = computeBottomSafeLimit();
  const calcOptionsTotalH = (optH: number, rGap: number, vCenterGap: number) =>
    isCenteredVerticalSplit
      ? rowsCount * optH + Math.max(0, rowsCount - 2) * rGap + vCenterGap
      : rowsCount * optH + Math.max(0, rowsCount - 1) * rGap;

  let optionsTotalH = calcOptionsTotalH(effectiveOptH, effectiveRowGap, verticalCenterGap);
  const desiredOptionsStartPx =
    isWide && !isFreeLayout
      ? Math.max(H * 0.42, Math.min(H * 0.65, (template.optionsStartY / 100) * H * 0.98))
      : isSquare && !isFreeLayout
        ? Math.max(H * 0.44, Math.min(H * 0.62, (template.optionsStartY / 100) * H))
        : (template.optionsStartY / 100) * H;

  let qBottomPx = getQAndImgBottomOuter();
  let minOptionsStartPx = qBottomPx + computeMinGapQToOptions();

  // === Strict Progressive Fit Cascade (guarantees ZERO layer overlap across extreme settings) ===
  const runFitCascade = () => {
    if (isFreeLayout) return;
    const syncTopAndOptions = () => {
      qBottomPx = getQAndImgBottomOuter();
      minOptionsStartPx = qBottomPx + computeMinGapQToOptions();
      bottomSafeLimit = computeBottomSafeLimit();
      optionsTotalH = calcOptionsTotalH(effectiveOptH, effectiveRowGap, verticalCenterGap);
    };
    syncTopAndOptions();

    // Pass 1: Pull Question up toward contentTopFloor + Image
    if (minOptionsStartPx + optionsTotalH > bottomSafeLimit) {
      const excess = minOptionsStartPx + optionsTotalH - bottomSafeLimit;
      const pullQUp = Math.min(excess, Math.max(0, resolvedQCenterY - minQCenterY));
      resolvedQCenterY -= pullQUp;
      syncTopAndOptions();
    }

    // Pass 2: Trim extra user padding & inter-layer gaps cleanly
    if (minOptionsStartPx + optionsTotalH > bottomSafeLimit) {
      extraQGap = 0;
      timerGapTop = hasTimerEnabled && (timerPlacement === 'aboveOptions' || reserveFreeTimerSlot) ? 10 : 0;
      timerGapBottom = hasTimerEnabled && (timerPlacement === 'aboveOptions' || reserveFreeTimerSlot) ? 10 : 0;
      imgToQGap = (isExternalAboveImg && !isWide) || isExternalBelowImg ? minImgToQGap : 0;
      if (badgeData) {
        contentTopFloor = badgeData.centerY + (badgeData.boxH * badgeData.scale) / 2 + 10;
      }
      minQCenterY = computeMinQCenterY();
      resolvedQCenterY = Math.max(minQCenterY, Math.min(resolvedQCenterY, minQCenterY));
      syncTopAndOptions();
    }

    // Pass 3: Shrink Slide Image frame (or insideBox image) cleanly if present
    if (minOptionsStartPx + optionsTotalH > bottomSafeLimit && hasSlideImg) {
      const excess = minOptionsStartPx + optionsTotalH - bottomSafeLimit;
      if (isInsideBoxImg && imgInsideLayout !== 'backdrop' && insideImgH > 86) {
        const shrinkScale = Math.max(0.45, imgUserScale * ((insideImgH - Math.min(insideImgH - 72, excess * 0.65)) / Math.max(1, insideImgH)));
        sizeInsideImg(shrinkScale);
        qMetrics = measureQuestionBlock(qFontSize, qPadY, minChannelQH);
        qLineHeight = qMetrics.lH;
        qLines = qMetrics.lines;
        qH = qMetrics.totalH;
        minQCenterY = computeMinQCenterY();
        resolvedQCenterY = Math.max(minQCenterY, resolvedQCenterY);
        syncTopAndOptions();
      } else if (!isInsideBoxImg && imgFrameH > 110) {
        const targetImgH = Math.max(96, imgFrameH - (isWide && isExternalAboveImg ? excess * 1.4 : excess));
        sizeImgFrame(targetImgH);
        minQCenterY = computeMinQCenterY();
        resolvedQCenterY = Math.max(minQCenterY, resolvedQCenterY - (isWide && isExternalAboveImg ? excess * 0.5 : 0));
        syncTopAndOptions();
      }
    }

    // Pass 4: Compact Question box height & font size cleanly if Question still hogs height
    if (minOptionsStartPx + optionsTotalH > bottomSafeLimit) {
      minChannelQH = 0;
      qPadY = isWide ? 16 : 14;
      qMetrics = measureQuestionBlock(qFontSize, qPadY, 0);
      while (
        qFontSize > 26 &&
        qMetrics.totalH + qBottom + computeMinGapQToOptions() + optionsTotalH >
          bottomSafeLimit - (minQCenterY - qMetrics.totalH / 2)
      ) {
        qFontSize -= 3;
        qMetrics = measureQuestionBlock(qFontSize, qPadY, 0);
      }
      qLineHeight = qMetrics.lH;
      qLines = qMetrics.lines;
      qH = qMetrics.totalH;
      minQCenterY = computeMinQCenterY();
      resolvedQCenterY = minQCenterY;
      syncTopAndOptions();
    }

    // Pass 5: Compact non-center row gaps, explanation padding & option heights so optionsBottomPx <= bottomSafeLimit ALWAYS
    if (minOptionsStartPx + optionsTotalH > bottomSafeLimit) {
      if (hasExplanation && expFontSize > 24) {
        expFontSize = 24;
        expReserveGap = 10;
        measureExplanation(24);
      }
      const minNeededCenterRowGap =
        hasTimerEnabled && timerPlacement === 'centerOfOptions' && !isCenteredVerticalSplit && !isTrueFalse
          ? timerBoxH + optTop + optBottom + 20 + extOptTopPad + extOptBottomPad
          : minVisualRowGap;
      effectiveRowGap = Math.max(minNeededCenterRowGap, Math.min(effectiveRowGap, (isWide ? 14 : 20) + extOptTopPad + extOptBottomPad));
      verticalCenterGap = isCenteredVerticalSplit
        ? Math.max(timerBoxH + optTop + optBottom + 20, Math.min(verticalCenterGap, timerBoxH + optTop + optBottom + 26))
        : effectiveRowGap;

      const computeGapTotal = () =>
        isCenteredVerticalSplit
          ? Math.max(0, rowsCount - 2) * effectiveRowGap + verticalCenterGap
          : Math.max(0, rowsCount - 1) * effectiveRowGap;

      syncTopAndOptions();
      let availH = bottomSafeLimit - minOptionsStartPx;
      let gapTotalH = computeGapTotal();
      if (availH - gapTotalH < rowsCount * 46 && hasTimerEnabled && timerFitScale > 0.56) {
        timerFitScale = Math.max(0.55, timerFitScale * 0.72);
        timerBoxW = rawTimerBoxW * timerFitScale;
        timerBoxH = rawTimerBoxH * timerFitScale;
        if (hasTimerEnabled && timerPlacement === 'centerOfOptions') {
          if (isCenteredVerticalSplit) {
            verticalCenterGap = Math.max(minVisualRowGap, timerBoxH + optTop + optBottom + 20);
          } else if (!isTrueFalse) {
            effectiveRowGap = Math.max(minVisualRowGap, timerBoxH + optTop + optBottom + 20);
          }
        }
        syncTopAndOptions();
        availH = bottomSafeLimit - minOptionsStartPx;
        gapTotalH = computeGapTotal();
      }

      const maxOptH = Math.floor((availH - gapTotalH) / Math.max(1, rowsCount));
      effectiveOptH = Math.max(36, Math.min(effectiveOptH, maxOptH));
      optionsTotalH = calcOptionsTotalH(effectiveOptH, effectiveRowGap, verticalCenterGap);
    }
  };

  runFitCascade();

  let maxAllowedOptionsStart = Math.max(minOptionsStartPx, bottomSafeLimit - optionsTotalH);
  let optionsStartPx = isFreeLayout
    ? desiredOptionsStartPx
    : Math.max(minOptionsStartPx, Math.min(desiredOptionsStartPx, maxAllowedOptionsStart));
  let optionsBottomPx = optionsStartPx + optionsTotalH;

  // === Horizontal Centers ===
  let qCenterX: number;
  if (isWide && (hasLeftSidebar || !isFreeLayout)) {
    if (isExternalAboveImg) {
      const wideImgCenterX = wideLeftBound + imgFrameW / 2 + 12;
      const wideQLeftBound = wideImgCenterX + imgFrameW / 2 + 32;
      const wideQCenter = (wideQLeftBound + wideRightBound) / 2;
      const mappedQX = wideQLeftBound + ((template.questionX ?? 50) / 100) * Math.max(0, wideRightBound - wideQLeftBound);
      qCenterX =
        (template.questionX ?? 50) === 50
          ? wideQCenter
          : Math.max(
              wideQLeftBound + qW / 2,
              Math.min(wideRightBound - qW / 2, mappedQX)
            );
    } else {
      const rawWideQX = mapStagePctToX(template.questionX ?? 50);
      qCenterX =
        (template.questionX ?? 50) === 50
          ? wideCenterX
          : Math.max(
              wideLeftBound + qW / 2 + qSide + wingReserve / 2,
              Math.min(wideRightBound - qW / 2 - qSide - wingReserve / 2, rawWideQX)
            );
    }
  } else {
    const rawQX = ((template.questionX ?? 50) / 100) * W;
    const minMargin = qSide + wingReserve / 2 + 10;
    qCenterX = isFreeLayout
      ? rawQX
      : Math.max(qW / 2 + minMargin, Math.min(W - qW / 2 - minMargin, rawQX));
  }

  const optionsAreaCenterX =
    isWide && (hasLeftSidebar || !isFreeLayout)
      ? (template.optionsX ?? 50) === 50
        ? wideCenterX
        : Math.max(
            wideLeftBound + totalOptionsW / 2 + optSide,
            Math.min(wideRightBound - totalOptionsW / 2 - optSide, mapStagePctToX(template.optionsX ?? 50))
          )
      : isFreeLayout
        ? ((template.optionsX ?? 50) / 100) * W
        : Math.max(
            totalOptionsW / 2 + optSide + 10,
            Math.min(W - totalOptionsW / 2 - optSide - 10, ((template.optionsX ?? 50) / 100) * W)
          );

  // Build Option Item Boxes + Image + Question + Explanation helpers so free-timer scan can also re-pack if stage is 100% full
  const rtlCols = template.optionsRtlColumns !== false;
  let optionItems: StageLayerLayout['options']['items'] = [];
  let questionRect!: StageLayerLayout['question'];
  let imageData: StageLayerLayout['image'];
  let explanationData: StageLayerLayout['explanation'];

  const rebuildStageBoxes = () => {
    optionItems = [];
    for (let i = 0; i < optionCount; i++) {
      let boxW = totalOptionsW;
      const boxH = effectiveOptH;
      let centerX = optionsAreaCenterX;
      let centerY = optionsStartPx + i * (boxH + effectiveRowGap) + boxH / 2;
      if (isCenteredVerticalSplit && i > verticalSplitIdx) {
        centerY += verticalCenterGap - effectiveRowGap;
      }

      if (is2x2Layout) {
        if (isTwoOptionSideBySide) {
          const tfW = Math.min(totalOptionsW, Math.round(W * 0.94));
          const tfGap = Math.max(
            customColGap > 0 || isFreeLayout ? 0 : minVisualColGap,
            effectiveColGap
          );
          boxW = (tfW - tfGap) / 2;
          const areaLeft = optionsAreaCenterX - tfW / 2;
          const isRightCol = rtlCols ? i === 0 : i === 1;
          centerX = isRightCol ? areaLeft + boxW + tfGap + boxW / 2 : areaLeft + boxW / 2;
          centerY = optionsStartPx + boxH / 2;
        } else {
          const colGap = Math.max(customColGap > 0 || isFreeLayout ? 0 : minVisualColGap, effectiveColGap);
          boxW = (totalOptionsW - colGap) / 2;
          const row = Math.floor(i / 2);
          const col = i % 2;
          if (isMultiple3 && i === 2) {
            centerX = optionsAreaCenterX;
          } else {
            const isRightCol = rtlCols ? col === 0 : col === 1;
            const areaLeft = optionsAreaCenterX - totalOptionsW / 2;
            centerX = isRightCol ? areaLeft + boxW + colGap + boxW / 2 : areaLeft + boxW / 2;
          }
          centerY = optionsStartPx + row * (boxH + effectiveRowGap) + boxH / 2;
        }
      }

      optionItems.push({
        ...makeLayerRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH, optTop + extOptTopPad, optBottom + extOptBottomPad, optSide, optSide),
        centerX,
        centerY,
        boxW,
        boxH,
      });
    }

    let insideImageInfo: StageLayerLayout['question']['insideImage'];
    if (isInsideBoxImg) {
      if (imgInsideLayout === 'backdrop') {
        insideImageInfo = {
          x: -qW / 2 + imgOffsetX,
          y: -qH / 2 + imgOffsetY,
          w: qW,
          h: qH,
          layout: 'backdrop',
          textCenterX: 0,
          textCenterY: 0,
          textMaxW: qTextMaxW,
        };
      } else if (isInsideSideImg) {
        const isRightSide = imgInsideLayout === 'sideRight';
        const imgX = isRightSide
          ? qW / 2 - qPadX - insideImgW + imgOffsetX
          : -qW / 2 + qPadX + imgOffsetX;
        const imgY = -insideImgH / 2 + imgOffsetY;
        const textCenterX = isRightSide
          ? (-qW / 2 + qPadX + (qW / 2 - qPadX - insideImgW - insideSideGap)) / 2
          : (-qW / 2 + qPadX + insideImgW + insideSideGap + (qW / 2 - qPadX)) / 2;
        insideImageInfo = {
          x: imgX,
          y: imgY,
          w: insideImgW,
          h: insideImgH,
          layout: imgInsideLayout,
          textCenterX,
          textCenterY: 0,
          textMaxW: qTextMaxW,
        };
      } else {
        const totalInnerH = qMetrics.textH + insideVertGap + insideImgH;
        const topStart = -totalInnerH / 2;
        if (imgInsideLayout === 'aboveText') {
          insideImageInfo = {
            x: -insideImgW / 2 + imgOffsetX,
            y: topStart + imgOffsetY,
            w: insideImgW,
            h: insideImgH,
            layout: 'aboveText',
            textCenterX: 0,
            textCenterY: topStart + insideImgH + insideVertGap + qMetrics.textH / 2,
            textMaxW: qTextMaxW,
          };
        } else {
          insideImageInfo = {
            x: -insideImgW / 2 + imgOffsetX,
            y: topStart + qMetrics.textH + insideVertGap + imgOffsetY,
            w: insideImgW,
            h: insideImgH,
            layout: 'belowText',
            textCenterX: 0,
            textCenterY: topStart + qMetrics.textH / 2,
            textMaxW: qTextMaxW,
          };
        }
      }
    }

    questionRect = {
      ...makeLayerRect(
        qCenterX - qW / 2,
        resolvedQCenterY - qH / 2,
        qW,
        qH,
        qTop,
        qBottom,
        qSide + wingReserve / 2,
        qSide + wingReserve / 2
      ),
      centerX: qCenterX,
      centerY: resolvedQCenterY,
      w: qW,
      h: qH,
      fontSize: qFontSize,
      lines: qLines,
      lineHeight: qLineHeight,
      hasMath: qHasMath,
      padX: qPadX,
      padY: qPadY,
      rawText: qRawText,
      insideImage: insideImageInfo,
    };

    imageData = undefined;
    if (hasSlideImg && !isInsideBoxImg && imgFrameW > 0 && imgFrameH > 0) {
      const imgCX =
        (isWide && isExternalAboveImg ? wideLeftBound + imgFrameW / 2 + 12 : qCenterX) + imgOffsetX;
      const imgCY =
        (isExternalBelowImg
          ? resolvedQCenterY + qH / 2 + Math.max(minImgToQGap, imgToQGap) + imgFrameH / 2
          : isWide
            ? resolvedQCenterY
            : resolvedQCenterY - qH / 2 - Math.max(minImgToQGap, imgToQGap) - imgFrameH / 2) +
        imgOffsetY;
      imageData = {
        ...makeLayerRect(
          imgCX - imgFrameW / 2,
          imgCY - imgFrameH / 2,
          imgFrameW,
          imgFrameH,
          imgOuterPad,
          imgOuterPad,
          imgOuterPad,
          imgOuterPad
        ),
        centerX: imgCX,
        centerY: imgCY,
        frameW: imgFrameW,
        frameH: imgFrameH,
        placement: imgPlacement,
      };
    }
  };
  rebuildStageBoxes();

  // === Timer Layer Position ===
  let resolvedTimerCenterX = optionsAreaCenterX;
  let resolvedTimerCenterY = (qBottomPx + optionsStartPx) / 2;

  const computeFixedTimerPos = () => {
    if (timerPlacement === 'aboveOptions') {
      const timerZoneTop = questionRect.outerY + questionRect.outerH + timerGapTop + timerBoxH / 2;
      const timerZoneBottom = optionsStartPx - optTop - timerGapBottom - timerBoxH / 2;
      const timerMidpoint = (questionRect.outerY + questionRect.outerH + optionsStartPx - optTop) / 2;
      const desiredTimerY = (template.timerY / 100) * H;
      const rawTimerX =
        isWide && (template.timerX ?? 50) === 50
          ? wideCenterX
          : mapStagePctToX(template.timerX ?? 50);
      resolvedTimerCenterX = clampStageX(rawTimerX, timerBoxW / 2);
      resolvedTimerCenterY = isFreeLayout
        ? desiredTimerY
        : timerZoneBottom >= timerZoneTop
          ? Math.max(timerZoneTop, Math.min(timerZoneBottom, desiredTimerY))
          : timerMidpoint;
    } else if (timerPlacement === 'centerOfOptions') {
      resolvedTimerCenterX = optionsAreaCenterX;
      if (isCenteredVerticalSplit) {
        const topGroupRows = verticalSplitIdx + 1;
        const topGroupEnd =
          optionsStartPx + topGroupRows * effectiveOptH + (topGroupRows - 1) * effectiveRowGap;
        resolvedTimerCenterY = topGroupEnd + verticalCenterGap / 2;
      } else if (isTwoOptionSideBySide) {
        resolvedTimerCenterY = optionsStartPx + effectiveOptH / 2;
      } else {
        resolvedTimerCenterY = optionsStartPx + effectiveOptH + effectiveRowGap / 2;
      }
    } else if (timerPlacement === 'belowOptions') {
      resolvedTimerCenterX = optionsAreaCenterX;
      resolvedTimerCenterY = optionsBottomPx + optBottom + belowTimerGap + timerBoxH / 2;
    } else if (timerPlacement === 'aroundQuestion') {
      resolvedTimerCenterX = questionRect.centerX;
      resolvedTimerCenterY = questionRect.centerY;
    } else if (timerPlacement === 'free') {
      const rawX = mapStagePctToX(template.timerX ?? 50);
      const rawY = (template.timerY / 100) * H;
      resolvedTimerCenterX =
        hasLeftSidebar || !isFreeLayout
          ? Math.max(
              (isWide ? wideLeftBound : 24) + timerBoxW / 2,
              Math.min((isWide ? wideRightBound : W - 24) - timerBoxW / 2, rawX)
            )
          : rawX;
      resolvedTimerCenterY = isFreeLayout
        ? rawY
        : Math.max(
            topSafeFloor + timerBoxH / 2 + 6,
            Math.min(H - bottomMargin - timerBoxH / 2 - 6, rawY)
          );
    }
  };
  computeFixedTimerPos();

  const rebuildExplanation = () => {
    explanationData = undefined;
    if (!hasExplanation) return;
    const expOffsetY = template.explanationOffsetY ?? 0;
    const expMinTop =
      hasTimerEnabled && timerPlacement === 'belowOptions'
        ? resolvedTimerCenterY + timerBoxH / 2 + expReserveGap
        : optionsBottomPx + optBottom + expReserveGap;
    const maxExpBottom = H - bottomMargin;
    let expTop: number;
    if (typeof template.explanationY === 'number' && Number.isFinite(template.explanationY)) {
      const desiredExpCenterY = (Math.max(4, Math.min(96, template.explanationY)) / 100) * H;
      const desiredTopFromPct = desiredExpCenterY - expBoxH / 2 + expOffsetY;
      if (isFreeLayout) {
        expTop = Math.max(8, Math.min(H - expBoxH - 8, desiredTopFromPct));
      } else if (desiredTopFromPct + expBoxH <= questionRect.outerY - 8) {
        const topBandMin = Math.max(8, topSafeFloor + 4);
        const topBandMax = Math.max(topBandMin, questionRect.outerY - expBoxH - 8);
        expTop = Math.max(topBandMin, Math.min(topBandMax, desiredTopFromPct));
      } else {
        expTop = Math.max(
          expMinTop,
          Math.min(Math.max(expMinTop, maxExpBottom - expBoxH), desiredTopFromPct)
        );
      }
    } else {
      const rawExpTop = expMinTop + expOffsetY;
      expTop = isFreeLayout
        ? Math.max(8, Math.min(H - expBoxH - 8, rawExpTop))
        : Math.max(expMinTop, Math.min(Math.max(expMinTop, maxExpBottom - expBoxH), rawExpTop));
    }

    let expCX: number;
    if (typeof template.explanationX === 'number' && Number.isFinite(template.explanationX)) {
      const rawExpX =
        isWide && (hasLeftSidebar || !isFreeLayout)
          ? mapStagePctToX(template.explanationX)
          : (template.explanationX / 100) * W;
      expCX =
        isFreeLayout && !hasLeftSidebar
          ? Math.max(expBoxW / 2 + 8, Math.min(W - expBoxW / 2 - 8, rawExpX))
          : Math.max(
              (isWide ? wideLeftBound : 20) + expBoxW / 2,
              Math.min((isWide ? wideRightBound : W - 20) - expBoxW / 2, rawExpX)
            );
    } else {
      expCX = optionsAreaCenterX;
    }
    const expCY = expTop + expBoxH / 2;

    explanationData = {
      ...makeLayerRect(expCX - expBoxW / 2, expTop, expBoxW, expBoxH, 4, 4, 4, 4),
      centerX: expCX,
      centerY: expCY,
      boxW: expBoxW,
      boxH: expBoxH,
      lines: expLines,
      hasMath: expHasMath,
      fontSize: expFontSize,
      text: expTextTrimmed,
      sourceText: expSourceTrimmed || undefined,
      fontStack: expFontStack,
      cardStyle: expCardStyle,
    };
  };
  rebuildExplanation();

  // If timerPlacement === 'free' and Layer Protection is ON (!isFreeLayout), scan for a 100% collision-free pocket
  if (hasTimerEnabled && timerPlacement === 'free' && !isFreeLayout) {
    const collectBlockers = (): StageLayerRect[] => [
      ...(progressRect ? [progressRect] : []),
      ...(diffPillRect ? [diffPillRect] : []),
      ...(prizeLadderRect ? [prizeLadderRect] : []),
      ...(tvSidebarRect ? [tvSidebarRect] : []),
      ...(brandRect ? [brandRect] : []),
      ...(badgeData ? [badgeData] : []),
      ...(imageData ? [imageData] : []),
      questionRect,
      ...optionItems,
      ...(explanationData ? [explanationData] : []),
    ];
    const mkTimerRect = (cx: number, cy: number, bw: number, bh: number) =>
      makeLayerRect(cx - bw / 2, cy - bh / 2, bw, bh, 4, 4, 4, 4);

    const findBestPocket = (scaleTry: number): { x: number; y: number } | null => {
      const bw = rawTimerBoxW * scaleTry;
      const bh = rawTimerBoxH * scaleTry;
      const blockers = collectBlockers();
      const minX = (isWide ? wideLeftBound : 20) + bw / 2;
      const maxX = (isWide ? wideRightBound : W - 20) - bw / 2;
      const minY = topSafeFloor + bh / 2 + 4;
      const maxY = H - bottomMargin - bh / 2 - 4;
      if (maxX < minX || maxY < minY) return null;

      const xGrid = [
        Math.max(minX, Math.min(maxX, resolvedTimerCenterX)),
        optionsAreaCenterX,
        minX + 12,
        maxX - 12,
        (minX + optionsAreaCenterX) / 2,
        (maxX + optionsAreaCenterX) / 2,
      ];
      const yAnchorList = [
        resolvedTimerCenterY,
        (questionRect.outerY + questionRect.outerH + optionsStartPx - optTop) / 2,
        questionRect.outerY - bh / 2 - 12,
        optionsBottomPx + optBottom + bh / 2 + 12,
        ...(imageData ? [imageData.centerY] : []),
      ];
      for (let y = minY; y <= maxY; y += 28) {
        yAnchorList.push(y);
      }

      let best: { x: number; y: number } | null = null;
      let bestDist = Infinity;
      for (const cy of yAnchorList) {
        if (cy < minY || cy > maxY) continue;
        for (const cx of xGrid) {
          if (cx < minX || cx > maxX) continue;
          const r = mkTimerRect(cx, cy, bw, bh);
          if (!blockers.some((b) => rectsIntersect(r, b, 2))) {
            const d = Math.hypot(cx - resolvedTimerCenterX, cy - resolvedTimerCenterY);
            if (d < bestDist) {
              bestDist = d;
              best = { x: cx, y: cy };
            }
          }
        }
      }
      return best;
    };

    const currRect = mkTimerRect(resolvedTimerCenterX, resolvedTimerCenterY, timerBoxW, timerBoxH);
    const initialBlockers = collectBlockers();
    if (
      currRect.outerX < 0 ||
      currRect.outerY < 0 ||
      currRect.outerX + currRect.outerW > W ||
      currRect.outerY + currRect.outerH > H ||
      initialBlockers.some((b) => rectsIntersect(currRect, b, 2))
    ) {
      let chosen: { x: number; y: number } | null = null;
      for (const sTry of [timerFitScale, timerFitScale * 0.85, timerFitScale * 0.7]) {
        const cand = findBestPocket(sTry);
        if (cand) {
          timerFitScale = sTry;
          timerBoxW = rawTimerBoxW * timerFitScale;
          timerBoxH = rawTimerBoxH * timerFitScale;
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        // Canvas is completely packed: reserve an aboveOptions slot via the Progressive Fit Cascade so Timer has its own isolated band
        timerFitScale = Math.min(timerFitScale, 0.75);
        timerBoxW = rawTimerBoxW * timerFitScale;
        timerBoxH = rawTimerBoxH * timerFitScale;
        reserveFreeTimerSlot = true;
        timerGapTop = 10;
        timerGapBottom = 10;
        runFitCascade();
        maxAllowedOptionsStart = Math.max(minOptionsStartPx, bottomSafeLimit - optionsTotalH);
        optionsStartPx = Math.max(minOptionsStartPx, Math.min(desiredOptionsStartPx, maxAllowedOptionsStart));
        optionsBottomPx = optionsStartPx + optionsTotalH;
        rebuildStageBoxes();
        rebuildExplanation();
        chosen = findBestPocket(timerFitScale) || {
          x: optionsAreaCenterX,
          y: (questionRect.outerY + questionRect.outerH + optionsStartPx - optTop) / 2,
        };
      }
      resolvedTimerCenterX = chosen.x;
      resolvedTimerCenterY = chosen.y;
    }
  }

  const timerRect: StageLayerLayout['timer'] = {
    ...makeLayerRect(
      resolvedTimerCenterX - timerBoxW / 2,
      resolvedTimerCenterY - timerBoxH / 2,
      timerBoxW,
      timerBoxH,
      4,
      4,
      4,
      4
    ),
    enabled: hasTimerEnabled,
    placement: timerPlacement,
    centerX: resolvedTimerCenterX,
    centerY: resolvedTimerCenterY,
    boxW: timerBoxW,
    boxH: timerBoxH,
    effectiveScale: timerScale * timerFitScale,
    gapTop: timerGapTop,
    gapBottom: timerGapBottom,
  };

  return {
    W,
    H,
    isWide,
    isFreeLayout,
    wideLeftBound,
    wideRightBound,
    wideAvailW,
    wideCenterX,
    shiftForWideLadder,
    topSafeFloor,
    bottomMargin,
    bottomSafeLimit,
    protrusions: {
      qTop,
      qBottom,
      qSide,
      optTop,
      optBottom,
      optSide,
    },
    header: {
      progress: progressRect,
      diffPill: diffPillRect,
      prizeLadder: prizeLadderRect,
      tvSidebar: tvSidebarRect,
      brand: brandRect,
    },
    badge: badgeData,
    image: imageData,
    question: questionRect,
    options: {
      areaCenterX: optionsAreaCenterX,
      startPx: optionsStartPx,
      bottomPx: optionsBottomPx,
      totalH: optionsTotalH,
      totalW: totalOptionsW,
      optH: effectiveOptH,
      rowGap: effectiveRowGap,
      colGap: effectiveColGap,
      customColGap,
      vertCenterGap: verticalCenterGap,
      isCenteredVerticalSplit,
      verticalSplitIdx,
      extImgTopPad: extOptTopPad,
      extImgBottomPad: extOptBottomPad,
      extImgHeight: extOptImgH,
      items: optionItems,
    },
    timer: timerRect,
    explanation: explanationData,
  };
}

function drawCinematicVideoProgressBar(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  W: number
): void {
  if (!template.showVideoProgressBar || slides.length === 0) return;
  const totalDur = Math.max(0.1, getTotalDuration(slides, timing, audio, template));
  const progress = clamp01(globalTime / totalDur);
  const barH = template.aspectRatio === '16:9' ? 8 : 10;
  const fillW = W * progress;
  const accent =
    (template.videoProgressBarColor || '').trim() ||
    template.correctColor ||
    '#00B050';

  ctx.save();
  ctx.fillStyle = isBackgroundDark(template)
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(0, 0, 0, 0.12)';
  ctx.fillRect(0, 0, W, barH);

  if (fillW > 0) {
    const grad = ctx.createLinearGradient(W, 0, Math.max(0, W - fillW), 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, template.questionBorderColor || '#d4a73a');
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.fillStyle = grad;
    ctx.fillRect(W - fillW, 0, fillW, barH);
  }
  ctx.restore();
}

function getSpeechActivityAtTime(
  globalTime: number,
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template: TemplateSettings
): number {
  const introDur = getIntroHookDuration(template, timing);
  if (introDur > 0 && globalTime < introDur) {
    if (template.introHookAudio?.dataUrl) {
      const d = Math.min(introDur, template.introHookAudio.duration || introDur);
      return globalTime <= d ? 0.88 : 0.12;
    }
    return globalTime < 0.7 ? 0.45 : 0.15;
  }

  const contentEnd = getSlidesContentDuration(slides, timing, audio, template);
  if (template.showEndCard && globalTime >= contentEnd) {
    if (template.endCardAudio?.dataUrl) {
      const elapsed = globalTime - contentEnd;
      return elapsed <= (template.endCardAudio.duration || 2.5) ? 0.85 : 0.12;
    }
    return 0.2;
  }

  const info = getSlideTimeInfo(globalTime, slides, timing, audio, template);
  if (!info) return 0;
  const { slide, localTime, schedule } = info;
  const qDur = slide.voiceover?.question?.duration ?? 0;
  if (qDur > 0 && localTime >= schedule.tQuestionStart && localTime <= schedule.tQuestionStart + qDur) {
    return 0.92;
  }
  const optCount =
    slide.slideType === 'trueFalse' || slide.slideType === 'versus'
      ? 2
      : slide.slideType === 'clues' || slide.slideType === 'multiple3'
        ? 3
        : 4;
  for (let i = 0; i < optCount; i++) {
    const oClip = slide.voiceover?.options?.[i];
    if (oClip?.dataUrl && oClip.duration > 0) {
      const start = schedule.tOptionStarts[i] ?? 0;
      if (localTime >= start && localTime <= start + oClip.duration) {
        return 0.88;
      }
    }
  }
  const ansDur = slide.voiceover?.answer?.duration ?? 0;
  if (ansDur > 0 && localTime >= schedule.tRevealStart && localTime <= schedule.tRevealStart + ansDur) {
    return 0.94;
  }
  const expDur = slide.voiceover?.explanation?.duration ?? 0;
  if (expDur > 0) {
    const expStart = schedule.tRevealStart + (ansDur > 0 ? ansDur + 0.15 : 0.45);
    if (localTime >= expStart && localTime <= expStart + expDur) {
      return 0.9;
    }
  }
  if (localTime >= schedule.tQuestionStart && localTime < schedule.tThinkingStart) {
    return 0.42;
  }
  if (localTime >= schedule.tThinkingStart && localTime < schedule.tRevealStart) {
    return 0.34;
  }
  return 0.25;
}

function drawAudioWaveformVisualizer(
  ctx: CanvasRenderingContext2D,
  template: TemplateSettings,
  globalTime: number,
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  W: number,
  H: number,
  isPreview: boolean,
  interactiveState?: InteractiveStageState,
  underQuestionY?: number
): void {
  if (!template.showAudioWaveform || slides.length === 0) return;

  const isWide = template.aspectRatio === '16:9';
  const liveAmp =
    isPreview && interactiveState?.isLivePlayback ? soundEngine.getLiveVoiceAmplitude() : 0;
  const schedEnv = getSpeechActivityAtTime(globalTime, slides, timing, audio, template);
  const baseEnergy = Math.max(liveAmp, schedEnv);

  const wfStyle = template.waveformStyle || 'bars';
  const wfPos = template.waveformPosition || 'bottom';
  const waveColor =
    (template.waveformColor || '').trim() ||
    template.brandAccentColor?.trim() ||
    template.correctColor ||
    '#22D3EE';
  const darkBg = isBackgroundDark(template);

  const areaW = isWide ? 420 : 480;
  const areaH = isWide ? 44 : 54;
  const centerX = W / 2;
  const centerY =
    wfPos === 'underQuestion' && typeof underQuestionY === 'number'
      ? Math.min(H - 120, underQuestionY)
      : isWide
        ? H - 54
        : H - 156;

  ctx.save();
  drawRoundedRect(ctx, centerX - areaW / 2 - 18, centerY - areaH / 2 - 8, areaW + 36, areaH + 16, 999);
  ctx.fillStyle = darkBg ? 'rgba(6, 10, 22, 0.56)' : 'rgba(255, 255, 255, 0.72)';
  ctx.fill();
  ctx.strokeStyle = hexToRgba(waveColor, 0.45);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (wfStyle === 'pulseLine') {
    const pts = 36;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const frac = i / pts;
      const x = centerX - areaW / 2 + frac * areaW;
      const windowBell = Math.sin(frac * Math.PI);
      const wave =
        Math.sin(globalTime * 15 + frac * 14) * 0.55 +
        Math.cos(globalTime * 23 - frac * 22) * 0.45;
      const amp = (0.14 + 0.86 * baseEnergy) * windowBell * (areaH * 0.46) * wave;
      const y = centerY + amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = waveColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.shadowColor = waveColor;
    ctx.shadowBlur = 12;
    ctx.stroke();
  } else {
    const barCount = 24;
    const step = areaW / barCount;
    const barW = Math.max(6, step * 0.54);
    for (let i = 0; i < barCount; i++) {
      const normIdx = i / Math.max(1, barCount - 1);
      const bell = 0.35 + 0.65 * Math.sin(normIdx * Math.PI);
      const harmonic =
        0.5 +
        0.3 * Math.sin(globalTime * 13.5 + i * 0.78) +
        0.2 * Math.cos(globalTime * 19.2 - i * 1.15);
      const level = clamp01((0.15 + 0.85 * baseEnergy) * bell * harmonic);
      const h = Math.max(6, level * areaH);
      const bx = centerX - areaW / 2 + i * step + (step - barW) / 2;
      const by = wfStyle === 'mirrorWave' ? centerY - h / 2 : centerY + areaH / 2 - h;
      drawRoundedRect(ctx, bx, by, barW, h, barW / 2);
      ctx.fillStyle = hexToRgba(waveColor, 0.55 + 0.45 * level);
      ctx.fill();
    }
  }
  ctx.restore();
}

interface NarrativeSceneRenderParams {
  slide: QuestionSlide;
  slideIndex: number;
  totalSlides: number;
  localTime: number;
  schedule: SlideSchedule;
  template: TemplateSettings;
  W: number;
  H: number;
  fontStack: string;
  slideImg: HTMLImageElement | null;
  isWide: boolean;
  darkBg: boolean;
  enhanced: boolean;
  shadowIntensity: number;
  glowIntensity: number;
  hasBadge: boolean;
  wideLeftBound?: number;
  wideRightBound?: number;
}

function drawNarrativeBox(
  ctx: CanvasRenderingContext2D,
  p: {
    x: number;
    y: number;
    w: number;
    h: number;
    radius: number;
    bgColor: string;
    borderColor: string;
    borderWidth: number;
    boxStyle: BoxShapeStyle;
    borderStyle: BoxBorderStyle;
    boxGloss: boolean;
    enhanced: boolean;
    shadowIntensity: number;
    glowIntensity: number;
    opacity?: number;
  }
): void {
  const opacity = p.opacity ?? 0.92;
  drawStyledBoxContainer(ctx, {
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    radius: p.radius,
    fillColorHex: p.bgColor,
    fillRgba: hexToRgba(p.bgColor, opacity),
    opacity,
    borderColor: p.borderColor,
    borderWidth: p.borderWidth,
    boxStyle: p.boxStyle,
    borderStyle: p.borderStyle,
    boxGloss: p.boxGloss,
    enhanced: p.enhanced,
    shadowIntensity: p.shadowIntensity,
    glowIntensity: p.glowIntensity,
  });
}

function drawNarrativeSlideScene(
  ctx: CanvasRenderingContext2D,
  p: NarrativeSceneRenderParams
): void {
  const {
    slide,
    slideIndex,
    localTime,
    schedule,
    template,
    W,
    H,
    fontStack,
    slideImg,
    isWide,
    darkBg,
    enhanced,
    shadowIntensity,
    glowIntensity,
  } = p;

  const st = slide.slideType;
  const dur = Math.max(1.5, schedule.duration || 5);
  const sceneProg = clamp01(localTime / dur);
  const enterProg = easeOutCubic(clamp01(localTime / 0.38));
  const accent = template.brandAccentColor?.trim() || '#EDD6A2';
  const primaryCorrect = template.correctColor || '#00B050';
  const padRight = isWide ? 110 : 68;
  const padLeft = isWide && typeof p.wideLeftBound === 'number' && p.wideLeftBound > 110 ? p.wideLeftBound : padRight;
  const stageLeft = padLeft;
  const stageRight = isWide && typeof p.wideRightBound === 'number' ? p.wideRightBound : W - padRight;
  const contentW = Math.max(420, stageRight - stageLeft);
  const stageCX = (stageLeft + stageRight) / 2;
  const padX = stageLeft;
  const topOffset = isWide ? 132 : 210;
  const items = (slide.options || []).map((o) => o.trim()).filter(Boolean);

  ctx.save();
  ctx.globalAlpha *= enterProg;

  if (st === 'reminderKaraoke') {
    const mood: ReminderMoodId = slide.reminderMood || 'dawnMist';
    const moodPalettes: Record<
      ReminderMoodId,
      { top: string; mid: string; bottom: string; glow: string; highlight: string }
    > = {
      dawnMist: {
        top: '#0b1026',
        mid: '#1e1b4b',
        bottom: '#3b2647',
        glow: '#f59e0b',
        highlight: '#fde68a',
      },
      starryNight: {
        top: '#030712',
        mid: '#0f172a',
        bottom: '#172554',
        glow: '#38bdf8',
        highlight: '#bae6fd',
      },
      goldenDesert: {
        top: '#1c120b',
        mid: '#3b2314',
        bottom: '#5c3317',
        glow: '#fbbf24',
        highlight: '#fef08a',
      },
      rainCalm: {
        top: '#071318',
        mid: '#0f2933',
        bottom: '#163a47',
        glow: '#2dd4bf',
        highlight: '#99f6e4',
      },
      emeraldMosque: {
        top: '#031712',
        mid: '#063326',
        bottom: '#0b4a36',
        glow: '#eab308',
        highlight: '#fde047',
      },
    };
    const pal = moodPalettes[mood] || moodPalettes.dawnMist;

    // Atmospheric Sky / Backdrop Overlay
    const moodGrad = ctx.createLinearGradient(0, 0, 0, H);
    moodGrad.addColorStop(0, pal.top);
    moodGrad.addColorStop(0.55, pal.mid);
    moodGrad.addColorStop(1, pal.bottom);
    ctx.save();
    ctx.globalAlpha *= slideImg ? 0.52 : 0.88;
    ctx.fillStyle = moodGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    if (slideImg) {
      ctx.save();
      ctx.globalAlpha *= 0.42;
      const kZoom = 1.0 + sceneProg * 0.09;
      ctx.translate(W / 2, H / 2);
      ctx.scale(kZoom, kZoom);
      drawImageWithFit(
        ctx,
        slideImg,
        slideImg.naturalWidth || slideImg.width || 1,
        slideImg.naturalHeight || slideImg.height || 1,
        -W / 2,
        -H / 2,
        W,
        H,
        'cover'
      );
      ctx.restore();
    }

    // Soft radial ambient halo
    const halo = ctx.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H * 0.42, Math.max(W, H) * 0.65);
    halo.addColorStop(0, hexToRgba(pal.glow, 0.22));
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    // Mood-specific subtle procedural particles (stars / rain / embers / mist)
    ctx.save();
    if (mood === 'rainCalm') {
      ctx.strokeStyle = 'rgba(204, 251, 241, 0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 34; i++) {
        const rx = ((i * 193) % (W + 160)) - 80;
        const ry = ((i * 137 + localTime * 760) % (H + 220)) - 110;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 14, ry + 54);
        ctx.stroke();
      }
    } else {
      const count = mood === 'starryNight' ? 38 : 22;
      for (let i = 0; i < count; i++) {
        const px = ((i * 227 + 61) % W);
        const driftY = mood === 'starryNight' ? 0 : -localTime * (22 + (i % 4) * 9);
        const py = (((i * 311 + 83 + driftY) % H) + H) % H;
        const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(localTime * (1.8 + (i % 5) * 0.4) + i));
        const rad = mood === 'starryNight' ? 1.8 + (i % 3) * 1.1 : 2.5 + (i % 4) * 1.4;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(pal.highlight, twinkle * 0.65);
        ctx.fill();
      }
    }
    ctx.restore();

    // Subtle top spiritual ornament & badge
    const topLabel = slide.badgeText?.trim() || 'تذكير خام ✦';
    ctx.save();
    ctx.font = `800 ${isWide ? 24 : 27}px ${fontStack}`;
    ctx.direction = 'rtl';
    const bW = Math.min(W - 120, Math.max(220, ctx.measureText(topLabel).width + 64));
    const bY = isWide ? 82 : 168;
    drawRoundedRect(ctx, W / 2 - bW / 2, bY, bW, 48, 999);
    ctx.fillStyle = 'rgba(10, 14, 26, 0.58)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(pal.highlight, 0.55);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = pal.highlight;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(topLabel, W / 2, bY + 25);
    ctx.restore();

    // Central Karaoke Word-by-Word Arabic Text
    const reminderText = (slide.question || '').trim() || (slide.explanationText || '').trim();
    const words = reminderText.split(/\s+/).filter(Boolean);
    const karaokeFont = `'Amiri', ${fontStack}`;
    const kFontSize = isWide
      ? words.length > 18
        ? 44
        : 54
      : words.length > 22
        ? 48
        : words.length > 12
          ? 56
          : 64;
    const maxTextW = Math.min(contentW - 40, isWide ? 1320 : 900);
    const wordGap = 15;

    ctx.save();
    ctx.font = `800 ${kFontSize}px ${karaokeFont}`;
    ctx.textBaseline = 'middle';

    const spanStart = 0.25;
    const spanEnd = Math.max(spanStart + 1.0, dur - 0.55);
    const kProg = clamp01((localTime - spanStart) / (spanEnd - spanStart));
    let activeWordIdx =
      words.length > 0 ? Math.min(words.length - 1, Math.floor(kProg * words.length)) : 0;
    const customTimings = slide.reminderWordTimings;
    if (Array.isArray(customTimings) && customTimings.length > 0 && words.length > 0) {
      let foundIdx = 0;
      for (let tIdx = 0; tIdx < Math.min(words.length, customTimings.length); tIdx++) {
        if (localTime >= customTimings[tIdx].startSec) {
          foundIdx = tIdx;
        }
      }
      activeWordIdx = foundIdx;
    }

    // Group words into RTL lines
    type WordBox = { word: string; width: number; isActive: boolean; isPast: boolean };
    const lines: WordBox[][] = [[]];
    let curW = 0;
    words.forEach((w, idx) => {
      const ww = ctx.measureText(w).width + 10;
      const item: WordBox = {
        word: w,
        width: ww,
        isActive: idx === activeWordIdx,
        isPast: idx < activeWordIdx,
      };
      const added = ww + (lines[lines.length - 1].length > 0 ? wordGap : 0);
      if (lines[lines.length - 1].length > 0 && curW + added > maxTextW) {
        lines.push([item]);
        curW = ww;
      } else {
        lines[lines.length - 1].push(item);
        curW += added;
      }
    });

    const lineH = kFontSize * 1.56;
    const blockH = lines.length * lineH;
    const blockCenterY = H * (isWide ? 0.5 : 0.47);
    const firstLineY = blockCenterY - blockH / 2 + lineH / 2;

    // Soft dark readability vignette behind text
    drawRoundedRect(
      ctx,
      W / 2 - maxTextW / 2 - 36,
      blockCenterY - blockH / 2 - 40,
      maxTextW + 72,
      blockH + 80,
      36
    );
    ctx.fillStyle = 'rgba(5, 8, 18, 0.42)';
    ctx.fill();

    const isRtlText = /[\u0600-\u06FF]/.test(reminderText);
    lines.forEach((line, lIdx) => {
      const lineW =
        line.reduce((acc, it) => acc + it.width, 0) + Math.max(0, line.length - 1) * wordGap;
      const cy = firstLineY + lIdx * lineH;
      let cursor = isRtlText ? W / 2 + lineW / 2 : W / 2 - lineW / 2;

      for (const item of line) {
        const wX = isRtlText ? cursor - item.width : cursor;
        const wCenterX = wX + item.width / 2;

        ctx.save();
        if (item.isActive) {
          ctx.translate(wCenterX, cy);
          ctx.scale(1.09, 1.09);
          ctx.translate(-wCenterX, -cy);
          ctx.shadowColor = hexToRgba(pal.glow, 0.85);
          ctx.shadowBlur = 22;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,0.7)';
          ctx.shadowBlur = 10;
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = item.isActive
          ? pal.highlight
          : item.isPast
            ? '#FFFFFF'
            : 'rgba(241, 245, 249, 0.56)';
        ctx.fillText(item.word, wCenterX, cy);
        ctx.restore();

        cursor = isRtlText ? wX - wordGap : wX + item.width + wordGap;
      }
    });
    ctx.restore();

    // Source Attribution Pill (Quran verse / Hadith / Dua ref)
    const sourceLabel = slide.explanationSource?.trim() || items[0] || '';
    const refTopY = blockCenterY + blockH / 2 + 64;
    if (sourceLabel) {
      ctx.save();
      ctx.font = `700 ${isWide ? 24 : 26}px ${fontStack}`;
      ctx.direction = 'rtl';
      const sW = Math.min(maxTextW, Math.max(240, ctx.measureText(sourceLabel).width + 64));
      drawRoundedRect(ctx, W / 2 - sW / 2, refTopY, sW, 48, 999);
      ctx.fillStyle = hexToRgba(pal.glow, 0.16);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(pal.highlight, 0.55);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = pal.highlight;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`— ${sourceLabel} —`, W / 2, refTopY + 25);
      ctx.restore();
    }

    // Gentle Reflective Note near the end
    const reflectText = slide.explanationText?.trim();
    if (reflectText) {
      const refAlpha = clamp01((localTime - dur * 0.42) / 0.55);
      if (refAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha *= refAlpha;
        ctx.font = `700 ${isWide ? 26 : 30}px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
        const rLines = wrapArabicText(ctx, reflectText, maxTextW).slice(0, 2);
        const rStartY = (sourceLabel ? refTopY + 90 : refTopY + 24);
        rLines.forEach((rl, i) => {
          ctx.fillText(rl, W / 2, rStartY + i * 40);
        });
        ctx.restore();
      }
    }

    ctx.restore();
    return;
  }

  if (st === 'stickmanScene') {
    const actorStyle: SceneActorStyle =
      slide.sceneActorStyle ||
      (template.presenterStyle === 'animeHero' ? 'animeHero' : 'stickman');
    const sceneAction: SceneCharacterAction = slide.sceneAction || 'explain';

    // Storyboard Backdrop Card
    const stageCardW = Math.min(contentW, isWide ? 1480 : 940);
    const stageCardX = (W - stageCardW) / 2;
    const actorBoxH = isWide ? 360 : 520;
    const actorBoxW = isWide ? 420 : stageCardW;
    const actorBoxX = isWide ? W - padX - actorBoxW : stageCardX;
    const actorBoxY = topOffset;

    ctx.save();
    drawRoundedRect(ctx, actorBoxX, actorBoxY, actorBoxW, actorBoxH, 32);
    const stageBg = ctx.createRadialGradient(
      actorBoxX + actorBoxW / 2,
      actorBoxY + actorBoxH * 0.45,
      30,
      actorBoxX + actorBoxW / 2,
      actorBoxY + actorBoxH / 2,
      Math.max(actorBoxW, actorBoxH) * 0.72
    );
    stageBg.addColorStop(0, actorStyle === 'animeHero' ? '#1e293b' : '#0f172a');
    stageBg.addColorStop(1, '#050814');
    ctx.fillStyle = stageBg;
    ctx.fill();
    ctx.clip();

    const camMotion = slide.sceneCameraMotion || 'zoomIn';
    if (camMotion !== 'static') {
      let camScale = 1;
      let camShiftX = 0;
      let camShiftY = 0;
      if (camMotion === 'zoomIn') {
        camScale = 1 + sceneProg * 0.1;
      } else if (camMotion === 'zoomOut') {
        camScale = 1.12 - sceneProg * 0.1;
      } else if (camMotion === 'panLeft') {
        camScale = 1.06;
        camShiftX = (0.5 - sceneProg) * 28;
      } else if (camMotion === 'shake') {
        camScale = 1.04;
        camShiftX = Math.sin(localTime * 22) * 5;
        camShiftY = Math.cos(localTime * 19) * 4;
      }
      ctx.translate(actorBoxX + actorBoxW / 2 + camShiftX, actorBoxY + actorBoxH / 2 + camShiftY);
      ctx.scale(camScale, camScale);
      ctx.translate(-(actorBoxX + actorBoxW / 2), -(actorBoxY + actorBoxH / 2));
    }

    if (slideImg) {
      ctx.save();
      ctx.globalAlpha *= 0.48;
      const zoom = 1.02 + sceneProg * 0.08;
      ctx.translate(actorBoxX + actorBoxW / 2, actorBoxY + actorBoxH / 2);
      ctx.scale(zoom, zoom);
      drawImageWithFit(
        ctx,
        slideImg,
        slideImg.naturalWidth || slideImg.width || 1,
        slideImg.naturalHeight || slideImg.height || 1,
        -actorBoxW / 2,
        -actorBoxH / 2,
        actorBoxW,
        actorBoxH,
        'cover'
      );
      ctx.restore();
    } else {
      // Comic radial rays behind Stickman / Anime Hero
      ctx.save();
      ctx.translate(actorBoxX + actorBoxW / 2, actorBoxY + actorBoxH * 0.52);
      ctx.strokeStyle = hexToRgba(accent, 0.1);
      ctx.lineWidth = 10;
      for (let r = 0; r < 14; r++) {
        const ang = (r / 14) * Math.PI * 2 + localTime * 0.14;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 70, Math.sin(ang) * 70);
        ctx.lineTo(Math.cos(ang) * 460, Math.sin(ang) * 460);
        ctx.stroke();
      }
      ctx.restore();
    }

    const choreo = computePresenterChoreography(
      schedule.startTime + localTime,
      template,
      'readingQuestion',
      localTime,
      slide,
      schedule,
      localTime,
      { isLivePlayback: true }
    );

    if (actorStyle === 'animeHero') {
      drawAnimeHeroActor(
        ctx,
        actorBoxX + actorBoxW / 2,
        actorBoxY + actorBoxH * 0.55,
        actorBoxW * 0.9,
        actorBoxH * 0.9,
        choreo,
        {
          hairColor: template.presenterHairColor || '#1e1b4b',
          outfitColor: template.presenterSuitColor || '#2563eb',
          accentColor: accent,
          action: sceneAction,
        }
      );
    } else {
      drawStickmanActor(
        ctx,
        actorBoxX + actorBoxW / 2,
        actorBoxY + actorBoxH * 0.56,
        actorBoxW * 0.9,
        actorBoxH * 0.9,
        choreo,
        {
          lineColor: '#FFFFFF',
          accentColor: accent,
          action: sceneAction,
          drawBackdropGlow: true,
        }
      );
    }
    ctx.restore();

    drawRoundedRect(ctx, actorBoxX, actorBoxY, actorBoxW, actorBoxH, 32);
    ctx.strokeStyle = hexToRgba(accent, 0.72);
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Comic / Anime Narration Dialogue Box (Word-by-word highlight)
    const textAreaX = isWide ? padX : stageCardX;
    const textAreaW = isWide ? contentW - actorBoxW - 34 : stageCardW;
    const speechY = isWide ? topOffset : actorBoxY + actorBoxH + 24;
    const narrationText = slide.question?.trim() || '';
    const speechFont = isWide ? 36 : 42;

    ctx.font = `900 ${speechFont}px ${fontStack}`;
    ctx.direction = 'rtl';
    const speechLines = wrapArabicText(ctx, narrationText, textAreaW - 56).slice(0, 3);
    const speechH = Math.max(isWide ? 140 : 156, speechLines.length * (speechFont + 16) + 52);

    drawNarrativeBox(ctx, {
      x: textAreaX,
      y: speechY,
      w: textAreaW,
      h: speechH,
      radius: 28,
      bgColor: template.questionBoxColor || '#0f172a',
      borderColor: accent,
      borderWidth: 3.5,
      boxStyle: template.boxStyle || 'glass',
      borderStyle: 'solid',
      boxGloss: true,
      enhanced,
      shadowIntensity,
      glowIntensity: Math.max(0.25, glowIntensity),
    });

    ctx.font = `900 ${speechFont}px ${fontStack}`;
    ctx.fillStyle = template.questionTextColor || '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sLineH = speechFont + 15;
    const sStartY = speechY + speechH / 2 - ((speechLines.length - 1) * sLineH) / 2;
    speechLines.forEach((ln, idx) => {
      ctx.fillText(ln, textAreaX + textAreaW / 2, sStartY + idx * sLineH);
    });

    // Staggered Story Beat Cards (from options) + Moral Punchline
    const beats = items.slice(0, 4);
    const beatsStartY = speechY + speechH + 22;
    const maxBeatsBottom = H - (isWide ? 96 : 220);
    if (beats.length > 0) {
      const gap = 14;
      const avail = Math.max(100, maxBeatsBottom - beatsStartY);
      const cardH = Math.min(118, Math.max(72, (avail - gap * (beats.length - 1)) / beats.length));

      beats.forEach((beat, idx) => {
        const appearT = schedule.tOptionStarts[idx] ?? idx * 0.75;
        const bProg = easeOutCubic(clamp01((localTime - appearT) / 0.3));
        if (bProg <= 0.01) return;

        const by = beatsStartY + idx * (cardH + gap);
        if (by + cardH > H - 55) return;

        ctx.save();
        ctx.globalAlpha *= bProg;
        ctx.translate((1 - bProg) * 28, 0);

        drawNarrativeBox(ctx, {
          x: textAreaX,
          y: by,
          w: textAreaW,
          h: cardH,
          radius: 20,
          bgColor: template.optionBoxColor || '#1e293b',
          borderColor: template.optionBorderColor || accent,
          borderWidth: 2.2,
          boxStyle: template.boxStyle || 'glass',
          borderStyle: 'solid',
          boxGloss: true,
          enhanced,
          shadowIntensity: shadowIntensity * 0.75,
          glowIntensity: 0,
        });

        // Number badge on right side
        const badgeR = 22;
        const nbX = textAreaX + textAreaW - 38;
        const nbY = by + cardH / 2;
        ctx.beginPath();
        ctx.arc(nbX, nbY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.font = `900 22px 'JetBrains Mono', ${fontStack}`;
        ctx.fillStyle = '#0B0F17';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), nbX, nbY + 1);

        const bFont = isWide ? 25 : 29;
        ctx.font = `700 ${bFont}px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.fillStyle = template.optionTextColor || '#FFFFFF';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const bLines = wrapArabicText(ctx, beat, textAreaW - 110).slice(0, 2);
        const bLH = bFont + 8;
        const bSY = by + cardH / 2 - ((bLines.length - 1) * bLH) / 2;
        bLines.forEach((bl, li) => {
          ctx.fillText(bl, nbX - 34, bSY + li * bLH);
        });
        ctx.restore();
      });
    }

    const moral = slide.explanationText?.trim();
    if (moral && beats.length < 4) {
      const mAlpha = clamp01((localTime - dur * 0.45) / 0.4);
      if (mAlpha > 0.02) {
        const mY = beatsStartY + beats.length * (102 + 14) + 6;
        if (mY + 72 < H - 40) {
          ctx.save();
          ctx.globalAlpha *= mAlpha;
          drawRoundedRect(ctx, textAreaX, mY, textAreaW, 68, 18);
          ctx.fillStyle = hexToRgba(primaryCorrect, 0.2);
          ctx.fill();
          ctx.strokeStyle = hexToRgba(primaryCorrect, 0.72);
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.font = `800 ${isWide ? 24 : 27}px ${fontStack}`;
          ctx.direction = 'rtl';
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(moral, textAreaX + textAreaW / 2, mY + 35);
          ctx.restore();
        }
      }
    }

    ctx.restore();
    return;
  }

  if (st === 'quoteCard') {
    // Ornate Quote Card Layout
    const cardW = Math.min(contentW, isWide ? 1280 : 940);
    const cardX = (W - cardW) / 2;
    const cardH = isWide ? 560 : 880;
    const cardY = Math.max(topOffset, (H - cardH) / 2 - (isWide ? 10 : 40));

    drawNarrativeBox(ctx, {
      x: cardX,
      y: cardY,
      w: cardW,
      h: cardH,
      radius: 36,
      bgColor: template.questionBoxColor || '#0f172a',
      borderColor: accent,
      borderWidth: 3.5,
      boxStyle: 'glass',
      borderStyle: 'double',
      boxGloss: true,
      enhanced,
      shadowIntensity,
      glowIntensity: Math.max(0.35, glowIntensity),
    });

    if (slideImg) {
      ctx.save();
      drawRoundedRect(ctx, cardX + 8, cardY + 8, cardW - 16, cardH - 16, 30);
      ctx.clip();
      ctx.globalAlpha *= 0.24;
      const kenZoom = 1.0 + sceneProg * 0.08;
      ctx.translate(W / 2, cardY + cardH / 2);
      ctx.scale(kenZoom, kenZoom);
      drawImageWithFit(
        ctx,
        slideImg,
        slideImg.naturalWidth || slideImg.width || 1,
        slideImg.naturalHeight || slideImg.height || 1,
        -cardW / 2,
        -cardH / 2,
        cardW,
        cardH,
        'cover'
      );
      ctx.restore();
    }

    // Decorative Quote Marks
    const quoteFont = `'Amiri', ${fontStack}`;
    ctx.save();
    ctx.font = `900 ${isWide ? 110 : 128}px ${quoteFont}`;
    ctx.fillStyle = hexToRgba(accent, 0.45);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('«', W / 2 + cardW * 0.32, cardY + 82);
    ctx.fillText('»', W / 2 - cardW * 0.32, cardY + cardH - 82);
    ctx.restore();

    // Main Quote Text
    const qText = slide.question?.trim() || slide.explanationText?.trim() || '';
    const qFontSize = isWide ? 54 : 58;
    ctx.font = `800 ${qFontSize}px ${quoteFont}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const qLines = wrapArabicText(ctx, qText, cardW - 130).slice(0, 6);
    const lineH = qFontSize + 20;
    const textCenterY = cardY + cardH * 0.46;
    const startY = textCenterY - ((qLines.length - 1) * lineH) / 2;

    ctx.fillStyle = template.questionTextColor || '#FFFFFF';
    qLines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, startY + idx * lineH);
    });

    // Attribution / Author
    const author =
      slide.badgeText?.trim() ||
      (items[0] ? items[0] : slide.explanationText?.trim().slice(0, 72) || '');
    if (author) {
      const pillW = Math.min(cardW - 120, Math.max(260, author.length * 22 + 80));
      const pillY = cardY + cardH - 110;
      drawRoundedRect(ctx, W / 2 - pillW / 2, pillY, pillW, 54, 999);
      ctx.fillStyle = hexToRgba(accent, 0.18);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(accent, 0.72);
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `800 ${isWide ? 26 : 28}px ${fontStack}`;
      ctx.fillStyle = accent;
      ctx.fillText(`— ${author}`, W / 2, pillY + 28);
    }

    ctx.restore();
    return;
  }

  if (st === 'dialogue') {
    // Two-speaker conversation / podcast cards with active-speaker studio highlight
    const speakerA = slide.speakerNames?.[0]?.trim() || 'المذيع الأول';
    const speakerB = slide.speakerNames?.[1]?.trim() || 'المذيع الثاني';

    // Top topic pill
    const headerText = slide.question?.trim() || slide.badgeText?.trim() || 'حوار قصير';
    const headerW = Math.min(contentW, isWide ? 1120 : 900);
    const headerX = stageCX - headerW / 2;
    const headerY = topOffset;
    drawRoundedRect(ctx, headerX, headerY, headerW, isWide ? 82 : 96, 22);
    ctx.fillStyle = darkBg ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accent, 0.55);
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = `900 ${isWide ? 34 : 36}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = darkBg ? '#FFFFFF' : '#0f172a';
    const hdrLines = wrapArabicText(ctx, headerText, headerW - 60).slice(0, 2);
    hdrLines.forEach((ln, idx) => {
      ctx.fillText(ln, stageCX, headerY + (hdrLines.length > 1 ? 30 + idx * 36 : (isWide ? 42 : 49)));
    });

    const linesToDraw = items.length > 0 ? items.slice(0, 4) : [slide.explanationText?.trim() || headerText];
    let activeLineIdx = -1;
    for (let li = 0; li < linesToDraw.length; li++) {
      const startT = schedule.tOptionStarts[li] ?? li * 0.9;
      if (localTime >= startT) activeLineIdx = li;
    }

    // Dual-host mini indicator chips above bubbles
    const chipsY = headerY + (isWide ? 94 : 108);
    const activeIsA = activeLineIdx >= 0 && activeLineIdx % 2 === 0;
    const activeIsB = activeLineIdx >= 0 && activeLineIdx % 2 === 1;
    const chipW = Math.min(250, Math.floor((headerW - 24) / 2));
    const chipH = 34;

    const drawHostChip = (label: string, cx: number, isActive: boolean, color: string) => {
      ctx.save();
      drawRoundedRect(ctx, cx - chipW / 2, chipsY, chipW, chipH, 999);
      ctx.fillStyle = isActive ? color : darkBg ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.86)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = isActive ? 2.4 : 1.5;
      ctx.stroke();
      ctx.font = `800 18px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = isActive ? (isColorDark(color) ? '#FFFFFF' : '#0b0f17') : darkBg ? '#e2e8f0' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${isActive ? '🎙️ ' : ''}${label}`, cx, chipsY + chipH / 2 + 1);
      ctx.restore();
    };
    drawHostChip(speakerA, headerX + headerW - chipW / 2, activeIsA, accent);
    drawHostChip(speakerB, headerX + chipW / 2, activeIsB, primaryCorrect);

    // Optional compact visual header image
    let cursorY = chipsY + chipH + (isWide ? 16 : 20);
    if (slideImg && !isWide) {
      const imgH = 240;
      const imgW = Math.min(contentW, 740);
      const imgX = stageCX - imgW / 2;
      ctx.save();
      drawRoundedRect(ctx, imgX, cursorY, imgW, imgH, 24);
      ctx.clip();
      drawImageWithFit(
        ctx,
        slideImg,
        slideImg.naturalWidth || slideImg.width || 1,
        slideImg.naturalHeight || slideImg.height || 1,
        imgX,
        cursorY,
        imgW,
        imgH,
        'cover'
      );
      ctx.restore();
      ctx.strokeStyle = hexToRgba(accent, 0.5);
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, imgX, cursorY, imgW, imgH, 24);
      ctx.stroke();
      cursorY += imgH + 22;
    }

    const bubbleGap = isWide ? 16 : 24;
    const availH = H - cursorY - (isWide ? 96 : 220);
    const bubbleH = Math.min(isWide ? 124 : 200, Math.max(96, (availH - bubbleGap * (linesToDraw.length - 1)) / Math.max(1, linesToDraw.length)));
    const maxBubbleW = Math.min(contentW * 0.84, isWide ? 960 : 790);

    linesToDraw.forEach((line, idx) => {
      const appearT = schedule.tOptionStarts[idx] ?? idx * 0.9;
      const bProg = easeOutCubic(clamp01((localTime - appearT) / 0.34));
      if (bProg <= 0.01) return;

      const isActiveBubble = idx === activeLineIdx;
      const isFirstSpeaker = idx % 2 === 0;
      const speakerLabel = isFirstSpeaker ? speakerA : speakerB;
      const bx = isFirstSpeaker ? stageRight - maxBubbleW : stageLeft;
      const by = cursorY + idx * (bubbleH + bubbleGap);
      const slideShift = (1 - bProg) * (isFirstSpeaker ? 40 : -40);
      const bubbleColor = isFirstSpeaker
        ? template.questionBoxColor || '#1e293b'
        : template.optionBoxColor || '#0f172a';
      const borderCol = isFirstSpeaker ? accent : primaryCorrect;
      const activeScale = isActiveBubble ? 1.018 : 1;

      ctx.save();
      ctx.globalAlpha *= bProg * (isActiveBubble || activeLineIdx < 0 ? 1 : 0.84);
      ctx.translate(bx + maxBubbleW / 2 + slideShift, by + bubbleH / 2);
      ctx.scale(activeScale, activeScale);
      ctx.translate(-(bx + maxBubbleW / 2), -(by + bubbleH / 2));

      drawNarrativeBox(ctx, {
        x: bx,
        y: by,
        w: maxBubbleW,
        h: bubbleH,
        radius: 26,
        bgColor: bubbleColor,
        borderColor: borderCol,
        borderWidth: isActiveBubble ? 3.8 : 2.2,
        boxStyle: template.boxStyle || 'glass',
        borderStyle: 'solid',
        boxGloss: true,
        enhanced,
        shadowIntensity,
        glowIntensity: isActiveBubble ? Math.max(0.42, glowIntensity) : glowIntensity * 0.4,
      });

      // Speaker tag pill
      ctx.font = `800 22px ${fontStack}`;
      const tagLabel = isActiveBubble ? `🎙️ ${speakerLabel}` : speakerLabel;
      const tagW = Math.min(280, ctx.measureText(tagLabel).width + 34);
      const tagX = isFirstSpeaker ? bx + maxBubbleW - tagW - 22 : bx + 22;
      drawRoundedRect(ctx, tagX, by - 16, tagW, 34, 999);
      ctx.fillStyle = borderCol;
      ctx.fill();
      ctx.fillStyle = isColorDark(borderCol) ? '#FFFFFF' : '#0b0f17';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagLabel, tagX + tagW / 2, by + 1);

      // Animated mini equalizer wave on opposite corner of active speaker
      if (isActiveBubble) {
        const eqX = isFirstSpeaker ? bx + 32 : bx + maxBubbleW - 58;
        const eqY = by + 22;
        for (let bar = 0; bar < 3; bar++) {
          const bh = 8 + Math.abs(Math.sin(localTime * 11 + bar * 1.4)) * 12;
          drawRoundedRect(ctx, eqX + bar * 8, eqY - bh / 2, 5, bh, 2.5);
          ctx.fillStyle = borderCol;
          ctx.fill();
        }
      }

      // Bubble text
      const bFontSize = isWide ? 27 : 31;
      ctx.font = `700 ${bFontSize}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = isFirstSpeaker ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = template.optionTextColor || '#FFFFFF';
      const wrapped = wrapArabicText(ctx, line, maxBubbleW - 64).slice(0, 3);
      const lh = bFontSize + 10;
      const textStartY = by + bubbleH / 2 + 6 - ((wrapped.length - 1) * lh) / 2;
      const textAnchorX = isFirstSpeaker ? bx + maxBubbleW - 32 : bx + 32;
      wrapped.forEach((wl, li) => {
        ctx.fillText(wl, textAnchorX, textStartY + li * lh);
      });

      ctx.restore();
    });

    ctx.restore();
    return;
  }

  if (st === 'tierList') {
    const headerText = slide.question?.trim() || slide.badgeText?.trim() || 'ترتيب القوة S / A / B / C';
    const headerW = Math.min(contentW, isWide ? 1200 : 920);
    const headerX = (W - headerW) / 2;
    const headerY = topOffset;
    const headerH = isWide ? 96 : 114;

    drawNarrativeBox(ctx, {
      x: headerX,
      y: headerY,
      w: headerW,
      h: headerH,
      radius: 26,
      bgColor: template.questionBoxColor || '#0f172a',
      borderColor: '#FACC15',
      borderWidth: 3.5,
      boxStyle: template.boxStyle || 'bevel3d',
      borderStyle: 'solid',
      boxGloss: true,
      enhanced,
      shadowIntensity,
      glowIntensity: Math.max(0.25, glowIntensity),
    });

    ctx.font = `900 ${isWide ? 36 : 38}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = template.questionTextColor || '#FFFFFF';
    const hdrLines = wrapArabicText(ctx, headerText, headerW - 60).slice(0, 2);
    const hdrLineH = isWide ? 42 : 44;
    const hdrStartY = headerY + headerH / 2 - ((hdrLines.length - 1) * hdrLineH) / 2;
    hdrLines.forEach((ln, li) => {
      ctx.fillText(ln, W / 2, hdrStartY + li * hdrLineH);
    });

    const tierConfigs = [
      { letter: 'S', sub: 'أسطوري 👑', color: '#EF4444', gradEnd: '#F59E0B' },
      { letter: 'A', sub: 'ممتاز 🔥', color: '#F97316', gradEnd: '#FB923C' },
      { letter: 'B', sub: 'قوي ⚡', color: '#06B6D4', gradEnd: '#38BDF8' },
      { letter: 'C', sub: 'عادي 📌', color: '#10B981', gradEnd: '#34D399' },
    ];
    const rowGap = isWide ? 14 : 20;
    const rowsStartY = headerY + headerH + (isWide ? 22 : 34);
    const footerReserve = isWide ? 100 : 210;
    const availH = Math.max(240, H - rowsStartY - footerReserve);
    const rowH = Math.min(isWide ? 104 : 162, Math.max(78, (availH - rowGap * 3) / 4));
    const badgeW = isWide ? 112 : 124;

    tierConfigs.forEach((tier, idx) => {
      const appearT = schedule.tOptionStarts[idx] ?? idx * 0.7;
      const tProg = easeOutBack(clamp01((localTime - appearT) / 0.34));
      if (tProg <= 0.01) return;

      const ry = rowsStartY + idx * (rowH + rowGap);
      const slideShift = (1 - Math.min(1, tProg)) * 46;
      const itemLabel = (slide.options?.[idx] || '').trim() || `العنصر ${idx + 1}`;

      ctx.save();
      ctx.globalAlpha *= clamp01(tProg * 1.25);
      ctx.translate(slideShift, 0);

      drawNarrativeBox(ctx, {
        x: headerX,
        y: ry,
        w: headerW,
        h: rowH,
        radius: 22,
        bgColor: template.optionBoxColor || '#1e293b',
        borderColor: tier.color,
        borderWidth: 2.8,
        boxStyle: template.boxStyle || 'glass',
        borderStyle: 'solid',
        boxGloss: true,
        enhanced,
        shadowIntensity: shadowIntensity * 0.85,
        glowIntensity: idx === 0 ? 0.3 : 0,
      });

      // Right-anchored Tier Rank Block (RTL reading flow)
      const bx = headerX + headerW - badgeW - 10;
      const by = ry + 10;
      const bh = rowH - 20;
      drawRoundedRect(ctx, bx, by, badgeW, bh, 16);
      const tGrad = ctx.createLinearGradient(bx, by, bx + badgeW, by + bh);
      tGrad.addColorStop(0, tier.color);
      tGrad.addColorStop(1, tier.gradEnd);
      ctx.fillStyle = tGrad;
      ctx.fill();

      ctx.direction = 'ltr';
      ctx.font = `900 ${isWide ? 44 : 52}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tier.letter, bx + badgeW / 2, by + bh / 2 + 2);

      // Item Label
      const txtMaxW = headerW - badgeW - 60;
      let tFont = isWide ? 32 : 36;
      ctx.font = `800 ${tFont}px ${fontStack}`;
      ctx.direction = 'rtl';
      let tLines = wrapArabicText(ctx, itemLabel, txtMaxW);
      while (tFont > 22 && (tLines.length > 2 || tLines.length * (tFont + 10) > rowH - 24)) {
        tFont -= 2;
        ctx.font = `800 ${tFont}px ${fontStack}`;
        tLines = wrapArabicText(ctx, itemLabel, txtMaxW);
      }
      ctx.fillStyle = template.optionTextColor || '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const lineH = tFont + 10;
      const textStartY = ry + rowH / 2 - ((Math.min(2, tLines.length) - 1) * lineH) / 2;
      tLines.slice(0, 2).forEach((ln, li) => {
        ctx.fillText(ln, bx - 24, textStartY + li * lineH);
      });

      ctx.restore();
    });

    const debateText = slide.explanationText?.trim() || '💬 هل تتفق مع هذا الترتيب؟ اكتب رأيك في التعليقات!';
    const fAlpha = clamp01((localTime - dur * 0.55) / 0.35);
    if (fAlpha > 0.02) {
      const fy = rowsStartY + 4 * rowH + 3 * rowGap + 24;
      if (fy + 64 < H - 30) {
        ctx.save();
        ctx.globalAlpha *= fAlpha;
        drawRoundedRect(ctx, headerX, fy, headerW, 64, 20);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.font = `800 ${isWide ? 24 : 26}px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.fillStyle = '#FEF08A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(debateText, W / 2, fy + 33);
        ctx.restore();
      }
    }

    ctx.restore();
    return;
  }

  // 'fakeText' WhatsApp / iMessage Viral Chat Story Layout
  if (st === 'fakeText') {
    const senderA = (slide.speakerNames?.[0] || '').trim() || 'أحمد';
    const senderB = (slide.speakerNames?.[1] || '').trim() || 'سارة';
    const msgs = (slide.options || []).map((o) => (o || '').trim()).filter(Boolean).slice(0, 4);
    const activeMsgs =
      msgs.length > 0
        ? msgs
        : ['شفت الرسالة اللي وصلتك؟ 😳', 'أي رسالة؟ لا تخوفني!', 'افتح الخاص بسرعة الآن 🔥', 'يا ساتر وش صاير!! 😱'];

    const cardW = isWide ? Math.min(1040, contentW) : Math.min(contentW, 950);
    const cardX = (W - cardW) / 2;
    const cardTop = topOffset;
    const hookText = (slide.question || '').trim() || 'محادثة صادمة لن تصدق نهايتها 💬';
    const hookH = isWide ? 62 : 76;
    const chatHeaderH = isWide ? 72 : 84;
    const footerH = 66;
    const bodyGap = 14;
    const chatY = cardTop + hookH + bodyGap;
    const availChatH = Math.max(320, H - chatY - footerH - 46);

    // Top Viral Hook Pill
    drawRoundedRect(ctx, cardX, cardTop, cardW, hookH, 20);
    ctx.fillStyle = darkBg ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accent, 0.8);
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = `900 ${isWide ? 28 : 31}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const hookLines = wrapArabicText(ctx, hookText, cardW - 44);
    ctx.fillText(hookLines[0] || hookText, W / 2, cardTop + hookH / 2 + 1);

    // Phone Chat Shell
    drawRoundedRect(ctx, cardX, chatY, cardW, availChatH, 28);
    ctx.fillStyle = 'rgba(11, 20, 26, 0.96)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Chat App Header Bar
    ctx.save();
    drawRoundedRect(ctx, cardX, chatY, cardW, chatHeaderH, 28);
    ctx.clip();
    ctx.fillStyle = '#1F2C34';
    ctx.fillRect(cardX, chatY, cardW, chatHeaderH);
    ctx.restore();

    // Avatar + Names + Online dot
    const avR = isWide ? 22 : 25;
    const avX = cardX + cardW - 42;
    const avY = chatY + chatHeaderH / 2;
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.fillStyle = '#10B981';
    ctx.fill();
    ctx.font = `900 ${isWide ? 20 : 22}px ${fontStack}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Array.from(senderB)[0] || '💬', avX, avY + 1);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.font = `800 ${isWide ? 24 : 26}px ${fontStack}`;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(`${senderB} 💬 ${senderA}`, avX - avR - 16, avY - 10);
    ctx.font = `700 ${isWide ? 16 : 18}px ${fontStack}`;
    ctx.fillStyle = '#34D399';
    ctx.fillText('● متصل الآن • محادثة خاصة', avX - avR - 16, avY + 16);

    // Chat Bubbles Area
    const innerPadX = 28;
    const bubblesTop = chatY + chatHeaderH + 22;
    const bubblesAreaH = availChatH - chatHeaderH - 44;
    const slotH = Math.min(isWide ? 105 : 145, bubblesAreaH / Math.max(1, activeMsgs.length));
    const bubbleMaxW = cardW * 0.76;

    activeMsgs.forEach((msg, mi) => {
      const appearAt = mi / (activeMsgs.length + 0.45);
      const bProg = clamp01((sceneProg - appearAt) / 0.14);
      if (bProg <= 0.01) return;

      const isSenderA = mi % 2 === 0;
      const isLastMsg = mi === activeMsgs.length - 1;
      const speaker = isSenderA ? senderA : senderB;
      const bFont = isWide ? 25 : 29;
      ctx.font = `700 ${bFont}px ${fontStack}`;
      ctx.direction = 'rtl';
      const lines = wrapArabicText(ctx, msg, bubbleMaxW - 52).slice(0, 3);
      const lineH = bFont + 10;
      const textW = Math.max(
        180,
        ...lines.map((l) => ctx.measureText(l).width)
      );
      const bw = Math.min(bubbleMaxW, Math.max(220, textW + 64));
      const bh = Math.min(slotH - 12, Math.max(68, lines.length * lineH + 40));
      const rowCenterY = bubblesTop + mi * slotH + slotH / 2;
      const bx = isSenderA ? cardX + cardW - innerPadX - bw : cardX + innerPadX;
      const by = rowCenterY - bh / 2;

      const pop = easeOutBack(bProg);
      const slideX = (1 - easeOutCubic(bProg)) * (isSenderA ? 36 : -36);

      ctx.save();
      ctx.globalAlpha *= clamp01(bProg * 1.4);
      ctx.translate(bx + bw / 2 + slideX, by + bh / 2);
      ctx.scale(0.9 + 0.1 * pop, 0.9 + 0.1 * pop);

      drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 20);
      ctx.fillStyle = isSenderA
        ? isLastMsg
          ? '#047857'
          : '#005C4B'
        : isLastMsg
          ? '#312E81'
          : '#202C33';
      ctx.fill();
      ctx.strokeStyle = isLastMsg ? '#FACC15' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = isLastMsg ? 2.5 : 1.2;
      ctx.stroke();

      // Sender tag + checkmarks
      ctx.font = `800 ${isWide ? 15 : 17}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isSenderA ? '#A7F3D0' : '#7DD3FC';
      ctx.fillText(speaker, bw / 2 - 20, -bh / 2 + 10);

      // Message text
      ctx.font = `700 ${bFont}px ${fontStack}`;
      ctx.fillStyle = '#F8FAFC';
      lines.forEach((ln, li) => {
        ctx.fillText(ln, bw / 2 - 20, -bh / 2 + 34 + li * lineH);
      });

      // Tiny blue read ticks bottom-left
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.font = `800 14px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = isSenderA ? '#38BDF8' : 'rgba(255,255,255,0.45)';
      ctx.fillText(isSenderA ? '✓✓' : '11:42', -bw / 2 + 16, bh / 2 - 22);

      ctx.restore();
    });

    // Bottom debate CTA
    const debateText = slide.explanationText?.trim() || '💬 وش تتوقع يصير بعد هالرسالة؟ اكتب بالتعليقات!';
    const fAlpha = clamp01((sceneProg - 0.62) / 0.25);
    if (fAlpha > 0.02) {
      const fy = chatY + availChatH + 14;
      ctx.save();
      ctx.globalAlpha *= fAlpha;
      drawRoundedRect(ctx, cardX, fy, cardW, 56, 18);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `800 ${isWide ? 22 : 24}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#A7F3D0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(debateText, W / 2, fy + 29);
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  // 'storyScene' or 'topList' Cinematic Storytelling / Countdown Layout
  const isTopList = st === 'topList';
  const stageTop = topOffset;
  const imgH = slideImg ? (isWide ? 360 : 620) : 0;
  const imgW = isWide ? Math.min(720, contentW * 0.54) : Math.min(contentW, 920);
  const imgX = isWide ? stageRight - imgW : stageCX - imgW / 2;
  const imgY = stageTop;

  if (slideImg && imgH > 0) {
    ctx.save();
    drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
    ctx.clip();

    // Respect per-scene camera motion preset (zoomIn / zoomOut / panLeft / shake / static)
    const camMotion = slide.sceneCameraMotion || 'zoomIn';
    let kenScale = 1.02;
    let panX = 0;
    let panY = 0;
    if (camMotion === 'zoomIn') {
      kenScale = 1.02 + sceneProg * 0.12;
      panX = Math.sin(sceneProg * Math.PI) * 10 * (slideIndex % 2 === 0 ? 1 : -1);
    } else if (camMotion === 'zoomOut') {
      kenScale = 1.14 - sceneProg * 0.11;
    } else if (camMotion === 'panLeft') {
      kenScale = 1.08;
      panX = (0.5 - sceneProg) * 32;
    } else if (camMotion === 'shake') {
      kenScale = 1.05;
      panX = Math.sin(localTime * 18) * 5;
      panY = Math.cos(localTime * 15) * 4;
    }
    ctx.save();
    ctx.translate(imgX + imgW / 2 + panX, imgY + imgH / 2 + panY);
    ctx.scale(kenScale, kenScale);
    drawImageWithFit(
      ctx,
      slideImg,
      slideImg.naturalWidth || slideImg.width || 1,
      slideImg.naturalHeight || slideImg.height || 1,
      -imgW / 2,
      -imgH / 2,
      imgW,
      imgH,
      slide.imageFit || 'cover'
    );
    ctx.restore();

    // Cinematic bottom gradient scrim
    const scrim = ctx.createLinearGradient(0, imgY + imgH * 0.45, 0, imgY + imgH);
    scrim.addColorStop(0, 'rgba(0,0,0,0)');
    scrim.addColorStop(1, 'rgba(6,10,22,0.72)');
    ctx.fillStyle = scrim;
    ctx.fillRect(imgX, imgY, imgW, imgH);
    ctx.restore();

    drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
    ctx.strokeStyle = hexToRgba(accent, 0.65);
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Top-List Rank Badge Overlay
  if (isTopList) {
    const rankLabel = `#${slideIndex + 1}`;
    const rx = slideImg ? imgX + imgW - 58 : stageCX;
    const ry = slideImg ? imgY + 52 : stageTop + 40;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, 44, 0, Math.PI * 2);
    const rankGrad = ctx.createLinearGradient(rx - 44, ry - 44, rx + 44, ry + 44);
    rankGrad.addColorStop(0, '#FACC15');
    rankGrad.addColorStop(1, '#D97706');
    ctx.fillStyle = rankGrad;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.font = `900 38px 'JetBrains Mono', ${fontStack}`;
    ctx.fillStyle = '#0B0F17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rankLabel, rx, ry + 2);
    ctx.restore();
  }

  // Headline Card
  const textAreaW = isWide && slideImg ? contentW - imgW - 32 : Math.min(contentW, 920);
  const textAreaX = isWide && slideImg ? stageLeft : stageCX - textAreaW / 2;
  const headlineY = isWide && slideImg ? stageTop : stageTop + (imgH > 0 ? imgH + 28 : (isTopList ? 96 : 20));
  const headlineText = slide.question?.trim() || slide.badgeText?.trim() || '';
  const headFontSize = isWide ? 38 : 44;
  ctx.font = `900 ${headFontSize}px ${fontStack}`;
  ctx.direction = 'rtl';
  const headLines = wrapArabicText(ctx, headlineText, textAreaW - 56).slice(0, 3);
  const headH = Math.max(isWide ? 116 : 134, headLines.length * (headFontSize + 14) + 46);

  drawNarrativeBox(ctx, {
    x: textAreaX,
    y: headlineY,
    w: textAreaW,
    h: headH,
    radius: 26,
    bgColor: template.questionBoxColor || '#0f172a',
    borderColor: isTopList ? '#FACC15' : template.questionBorderColor || accent,
    borderWidth: 3,
    boxStyle: template.boxStyle || 'glass',
    borderStyle: template.borderStyle || 'solid',
    boxGloss: true,
    enhanced,
    shadowIntensity,
    glowIntensity,
  });

  ctx.font = `900 ${headFontSize}px ${fontStack}`;
  ctx.fillStyle = template.questionTextColor || '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const headLineH = headFontSize + 14;
  const headStartY = headlineY + headH / 2 - ((headLines.length - 1) * headLineH) / 2;
  headLines.forEach((ln, idx) => {
    ctx.fillText(ln, textAreaX + textAreaW / 2, headStartY + idx * headLineH);
  });

  // Staggered Visual Key Points OR Narrative Narration Card
  let listY = headlineY + headH + 24;
  const displayBullets =
    items.length > 0
      ? items.slice(0, 4)
      : slide.explanationText?.trim()
        ? [slide.explanationText.trim()]
        : [];

  if (displayBullets.length > 0) {
    const bulletGap = 16;
    const maxListBottom = H - (isWide ? 105 : 240);
    const availListH = Math.max(120, maxListBottom - listY);
    const singleH = Math.min(
      displayBullets.length === 1 ? 220 : 124,
      Math.max(76, (availListH - bulletGap * (displayBullets.length - 1)) / displayBullets.length)
    );

    displayBullets.forEach((txt, idx) => {
      const appearT = schedule.tOptionStarts[idx] ?? idx * 0.7;
      const bProg = easeOutCubic(clamp01((localTime - appearT) / 0.32));
      if (bProg <= 0.01) return;

      const by = listY + idx * (singleH + bulletGap);
      if (by + singleH > H - 60) return;

      ctx.save();
      ctx.globalAlpha *= bProg;
      ctx.translate(0, (1 - bProg) * 18);

      drawNarrativeBox(ctx, {
        x: textAreaX,
        y: by,
        w: textAreaW,
        h: singleH,
        radius: 20,
        bgColor: template.optionBoxColor || '#1e293b',
        borderColor: isTopList && idx === 0 ? '#FACC15' : template.optionBorderColor || accent,
        borderWidth: 2,
        boxStyle: template.boxStyle || 'glass',
        borderStyle: 'solid',
        boxGloss: true,
        enhanced,
        shadowIntensity: shadowIntensity * 0.7,
        glowIntensity: 0,
      });

      const bFont = displayBullets.length === 1 ? (isWide ? 28 : 32) : (isWide ? 26 : 30);
      ctx.font = `700 ${bFont}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = template.optionTextColor || '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const bLines = wrapArabicText(ctx, txt, textAreaW - 60).slice(0, displayBullets.length === 1 ? 4 : 2);
      const bLineH = bFont + 10;
      const bStartY = by + singleH / 2 - ((bLines.length - 1) * bLineH) / 2;
      bLines.forEach((bl, li) => {
        ctx.fillText(bl, textAreaX + textAreaW / 2, bStartY + li * bLineH);
      });

      ctx.restore();
    });
  }

  ctx.restore();
}

export function renderQuizFrame(
  ctx: CanvasRenderingContext2D,
  globalTime: number,
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings,
  isPreview = false,
  interactiveState?: InteractiveStageState,
  outHitboxes?: StageElementHitbox[]
): void {
  const { width: W, height: H } = getCanvasDimensions(template);
  const isWide = template.aspectRatio === '16:9';
  const isFreeLayout = Boolean(template.freeLayoutMode);
  const fontStack = `'${template.fontFamily}', 'Cairo', 'Tajawal', sans-serif`;

  const boxStyle: BoxShapeStyle = template.boxStyle || 'flat';
  const borderStyle: BoxBorderStyle = template.borderStyle || 'solid';
  const shadowIntensity = template.shadowIntensity ?? 1;
  const glowIntensity = template.glowIntensity ?? 0;
  const globalScale = Math.max(0.75, Math.min(1.25, template.globalScale ?? 1));
  const timerScale = Math.max(0.5, Math.min(1.8, template.timerScale ?? 1));
  const badgeScale = Math.max(0.6, Math.min(1.8, template.badgeScale ?? 1));

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Cached Background Layer + Optional Motion & Particles
  drawCachedBackdrop(ctx, template, globalTime, W, H, undefined, isPreview);

  const introDur = getIntroHookDuration(template, timing);
  if (introDur > 0 && slides.length > 0 && globalTime < introDur) {
    // Anti-Swipe First-Second Flash Teaser (optional quick 0.52s dramatic teaser peek of final hardest slide)
    const showFlashTeaser = Boolean(template.introFlashTeaser) && introDur >= 0.9 && globalTime < 0.54;
    if (showFlashTeaser) {
      const lastSlide = slides[slides.length - 1];
      const teaserAlpha =
        globalTime < 0.08
          ? clamp01(globalTime / 0.08)
          : globalTime > 0.42
            ? clamp01((0.54 - globalTime) / 0.12)
            : 1;
      const lastImg = getCachedImage(lastSlide?.imageDataUrl);
      ctx.save();
      ctx.globalAlpha = teaserAlpha;
      ctx.fillStyle = 'rgba(6, 10, 22, 0.86)';
      ctx.fillRect(0, 0, W, H);

      if (lastImg) {
        const pulseScale = 1.08 + (globalTime / 0.54) * 0.08;
        ctx.save();
        ctx.globalAlpha *= 0.35;
        ctx.translate(W / 2, H / 2);
        ctx.scale(pulseScale, pulseScale);
        drawBlurredChallengeImage(ctx, lastImg, -W * 0.4, -H * 0.25, W * 0.8, H * 0.5, 22, 0.5, fontStack, 'cover');
        ctx.restore();
      }

      const warnText = (template.introFlashHookText || '92% يغلطون في السؤال الأخير! ⚠️').trim();
      const previewQ = lastSlide?.question || '';
      const fW = isWide ? Math.min(W - 240, 1180) : W - 96;
      const fH = previewQ ? (isWide ? 360 : 440) : 240;
      ctx.save();
      ctx.translate(W / 2, H / 2);
      drawStyledBoxContainer(ctx, {
        x: -fW / 2,
        y: -fH / 2,
        w: fW,
        h: fH,
        radius: 34,
        fillColorHex: '#7f1d1d',
        fillRgba: 'rgba(127, 29, 29, 0.94)',
        opacity: 0.94,
        borderColor: '#facc15',
        borderWidth: 5,
        boxStyle: 'bevel3d',
        borderStyle: 'gradientGold',
        boxGloss: true,
        enhanced: true,
        shadowIntensity: 1.2,
        glowIntensity: 0.45,
      });
      ctx.font = `900 ${isWide ? 62 : 58}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      const wLines = wrapArabicText(ctx, warnText, fW - 84).slice(0, 2);
      wLines.forEach((ln, idx) => {
        ctx.fillText(ln, 0, (previewQ ? -78 : 0) + (idx - (wLines.length - 1) / 2) * 74);
      });

      if (previewQ) {
        ctx.font = `700 ${isWide ? 36 : 38}px ${fontStack}`;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        const teaserSnippet = previewQ.length > 52 ? `${previewQ.slice(0, 49)}...` : previewQ;
        ctx.fillText(`«${teaserSnippet}»`, 0, 95);
      }
      ctx.restore();
      ctx.restore();
      drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
      drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
      ctx.restore();
      return;
    }

    const hookTime = template.introFlashTeaser && introDur >= 0.9 ? Math.max(0, globalTime - 0.54) : globalTime;
    const enterProg = clamp01(hookTime / 0.3);
    const exitProg = globalTime > introDur - 0.22 ? clamp01((introDur - globalTime) / 0.22) : 1;
    const alpha = easeOutCubic(enterProg) * exitProg;
    const popScale = (0.84 + 0.16 * easeOutBack(enterProg)) * globalScale;
    const hookText = (template.introHookText || 'اختبر معلوماتك الآن!').trim();
    const aiIntroTiming = computeAiPresenterFrameTiming(globalTime, slides, template, timing, audio);
    const useAiIntroHero = Boolean(aiIntroTiming && aiIntroTiming.isFullscreenHero && template.aiPresenter?.enabled);
    const usePresenterIntroHero =
      useAiIntroHero ||
      (Boolean(template.presenterEnabled) && template.presenterIntroFullscreen !== false);

    if (usePresenterIntroHero) {
      const choreo = computePresenterChoreography(
        globalTime,
        template,
        'intro',
        globalTime,
        undefined,
        undefined,
        0,
        {
          forcedPose: interactiveState?.demoPresenterPose ?? null,
          animClock: interactiveState?.demoPresenterAnimClock,
          isLivePlayback: interactiveState?.isLivePlayback ?? !isPreview,
        }
      );
      ctx.save();
      ctx.globalAlpha = alpha;

      // Fullscreen Studio Showcase Backdrop
      ctx.fillStyle = 'rgba(6, 10, 22, 0.52)';
      ctx.fillRect(0, 0, W, H);

      const heroW = isWide ? Math.round(W * 0.34) : Math.round(W * 0.72);
      const heroH = isWide ? Math.round(H * 0.74) : Math.round(H * 0.44);
      const heroX = isWide ? Math.round(W * 0.07) : Math.round((W - heroW) / 2);
      const heroY = isWide ? Math.round((H - heroH) / 2) : Math.round(H - heroH - H * 0.055);

      if (useAiIntroHero && template.aiPresenter) {
        drawAiPresenterVideoFrame(
          ctx,
          template,
          template.aiPresenter,
          { x: heroX, y: heroY, w: heroW, h: heroH },
          fontStack,
          {
            isFullscreenHero: true,
            videoTimeSec: aiIntroTiming?.videoTimeSec,
            globalTime,
            isIdleAfterSpeech: aiIntroTiming?.isIdleAfterSpeech,
          }
        );
      } else {
        drawPresenterHostFrame(
          ctx,
          template,
          choreo,
          { x: heroX, y: heroY, w: heroW, h: heroH },
          fontStack,
          { isFullscreenHero: true }
        );
      }

      // Hook Caption Card beside (16:9) or above (9:16) bottom-anchored hero presenter
      const cardW = isWide ? Math.round(W * 0.48) : Math.min(W - 84, 920);
      ctx.font = `900 ${isWide ? 56 : 54}px ${fontStack}`;
      ctx.direction = 'rtl';
      const lines = wrapArabicText(ctx, hookText, cardW - 84);
      const lineH = isWide ? 76 : 74;
      const cardH = Math.max(190, lines.length * lineH + 74);
      const cardCX = isWide ? W * 0.71 : W / 2;
      const cardCY = isWide ? H / 2 : Math.max(cardH / 2 + 120, heroY - 46 - cardH / 2);

      const hookBadgeText = (template.introHookBadge || '').trim();
      const hookAccent = (template.introHookAccentColor || '').trim();
      const cardBorderCol = hookAccent || template.questionBorderColor;

      ctx.save();
      ctx.translate(cardCX, cardCY);
      ctx.scale(popScale, popScale);
      drawStyledBoxContainer(ctx, {
        x: -cardW / 2,
        y: -cardH / 2,
        w: cardW,
        h: cardH,
        radius: template.questionBorderRadius,
        fillColorHex: template.questionBoxColor,
        fillRgba: hexToRgba(template.questionBoxColor, Math.max(0.88, template.questionBoxOpacity)),
        opacity: Math.max(0.88, template.questionBoxOpacity),
        borderColor: cardBorderCol,
        borderWidth: Math.max(4, template.questionBorderWidth),
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced: template.enhanceAppearance ?? true,
        shadowIntensity,
        glowIntensity: Math.max(hookAccent ? 0.52 : 0.35, glowIntensity),
      });
      if (hookBadgeText) {
        const badgeFill = hookAccent || template.badgeBgColor || '#f59e0b';
        ctx.font = `800 ${isWide ? 30 : 28}px ${fontStack}`;
        ctx.direction = 'rtl';
        const bw = Math.min(cardW - 48, Math.max(220, ctx.measureText(hookBadgeText).width + 64));
        const bh = 54;
        drawStyledBoxContainer(ctx, {
          x: -bw / 2,
          y: -cardH / 2 - bh / 2 - 4,
          w: bw,
          h: bh,
          radius: bh / 2,
          fillColorHex: badgeFill,
          fillRgba: hexToRgba(badgeFill, 0.98),
          opacity: 0.98,
          borderColor: '#FFFFFF',
          borderWidth: 3,
          boxStyle: 'pill3d',
          borderStyle: 'solid',
          boxGloss: true,
          enhanced: true,
          shadowIntensity: 1,
          glowIntensity: 0.35,
        });
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(hookBadgeText, 0, -cardH / 2 - 4);
      }
      ctx.font = `900 ${isWide ? 56 : 54}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = template.questionTextColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const startY = -((lines.length - 1) * lineH) / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, startY + idx * lineH);
      });
      ctx.restore();
      ctx.restore();

      drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
      drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
      ctx.restore();
      return;
    }

    const hookBadgeText = (template.introHookBadge || '').trim();
    const hookAccent = (template.introHookAccentColor || '').trim();
    const cardBorderCol = hookAccent || template.questionBorderColor;

    if (template.introHookStyle === 'channelBumper') {
      const accentCol = hookAccent || template.brandAccentColor || template.correctColor || '#f59e0b';
      const channelTitle =
        (template.brandChannelName || '').trim() ||
        (template.brandHandleText || '').trim() ||
        'استوديو المسابقات';
      const subText = (template.introBumperSubtitle || 'هل يمكنك حل جميع الأسئلة؟').trim();
      const logoImg = getCachedImage(template.brandLogoDataUrl);

      ctx.save();
      ctx.globalAlpha = alpha;

      // Kinetic concentric light rings
      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const ringT = clamp01((hookTime - rIdx * 0.12) / Math.max(0.5, introDur - 0.15));
        const ringRad = (isWide ? 160 : 180) + ringT * (isWide ? 360 : 420);
        ctx.save();
        ctx.beginPath();
        ctx.arc(W / 2, H / 2 - 40, ringRad, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(accentCol, (1 - ringT) * 0.42);
        ctx.lineWidth = 5 - rIdx;
        ctx.stroke();
        ctx.restore();
      }

      ctx.translate(W / 2, H / 2);
      ctx.scale(popScale, popScale);

      // Emblem Circle (Channel Logo or Stylized Sparkle Emblem)
      const emblemR = isWide ? 82 : 96;
      const emblemY = isWide ? -148 : -178;
      ctx.save();
      ctx.shadowColor = accentCol;
      ctx.shadowBlur = 28;
      ctx.beginPath();
      ctx.arc(0, emblemY, emblemR, 0, Math.PI * 2);
      ctx.fillStyle = template.questionBoxColor || '#111827';
      ctx.fill();
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 6;
      ctx.stroke();
      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, emblemY, emblemR - 6, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(logoImg, -emblemR + 6, emblemY - emblemR + 6, (emblemR - 6) * 2, (emblemR - 6) * 2);
        ctx.restore();
      } else {
        ctx.font = `900 ${isWide ? 64 : 74}px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = accentCol;
        ctx.fillText('⚡', 0, emblemY + 4);
      }
      ctx.restore();

      // Channel Name Pill
      ctx.font = `800 ${isWide ? 28 : 30}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(channelTitle);
      const chW = Math.min(W - 140, Math.max(240, ctx.measureText(channelTitle).width + 64));
      drawRoundedRect(ctx, -chW / 2, emblemY + emblemR + 22, chW, 48, 24);
      ctx.fillStyle = hexToRgba(accentCol, 0.22);
      ctx.fill();
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(channelTitle, 0, emblemY + emblemR + 47);

      // Bumper Main Title
      const titleY = emblemY + emblemR + 124;
      ctx.font = `900 ${isWide ? 68 : 64}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(hookText);
      const bLines = wrapArabicText(ctx, hookText, isWide ? W - 260 : W - 120).slice(0, 2);
      const bLineH = isWide ? 82 : 78;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      bLines.forEach((ln, idx) => ctx.fillText(ln, 0, titleY + idx * bLineH + 4));
      ctx.fillStyle = '#FFFFFF';
      bLines.forEach((ln, idx) => ctx.fillText(ln, 0, titleY + idx * bLineH));

      // Subtitle
      if (subText) {
        const subY = titleY + bLines.length * bLineH + 26;
        ctx.font = `700 ${isWide ? 32 : 34}px ${fontStack}`;
        ctx.direction = resolveCanvasDirection(subText);
        ctx.fillStyle = accentCol;
        ctx.fillText(subText, 0, subY);
      }
      ctx.restore();

      drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
      drawAudioWaveformVisualizer(ctx, template, globalTime, slides, timing, audio, W, H, isPreview, interactiveState);
      drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2, H / 2);
    ctx.scale(popScale, popScale);

    const cardW = isWide ? Math.min(W - 260, 1180) : Math.min(W - 120, 860);
    ctx.font = `900 ${isWide ? 72 : 66}px ${fontStack}`;
    ctx.direction = resolveCanvasDirection(hookText);
    const lines = wrapArabicText(ctx, hookText, cardW - 100);
    const lineH = isWide ? 94 : 88;
    const cardH = Math.max(220, lines.length * lineH + 96);

    drawStyledBoxContainer(ctx, {
      x: -cardW / 2,
      y: -cardH / 2,
      w: cardW,
      h: cardH,
      radius: template.questionBorderRadius,
      fillColorHex: template.questionBoxColor,
      fillRgba: hexToRgba(template.questionBoxColor, Math.max(0.85, template.questionBoxOpacity)),
      opacity: Math.max(0.85, template.questionBoxOpacity),
      borderColor: cardBorderCol,
      borderWidth: Math.max(4, template.questionBorderWidth),
      boxStyle,
      borderStyle,
      boxGloss: template.boxGloss,
      enhanced: template.enhanceAppearance ?? true,
      shadowIntensity,
      glowIntensity: Math.max(hookAccent ? 0.55 : 0.35, glowIntensity),
      wingExtensions: boxStyle === 'millionaireHex',
    });

    if (hookBadgeText) {
      const badgeFill = hookAccent || template.badgeBgColor || '#f59e0b';
      ctx.font = `800 ${isWide ? 34 : 32}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(hookBadgeText);
      const bw = Math.min(cardW - 60, Math.max(240, ctx.measureText(hookBadgeText).width + 72));
      const bh = 60;
      drawStyledBoxContainer(ctx, {
        x: -bw / 2,
        y: -cardH / 2 - bh / 2 - 6,
        w: bw,
        h: bh,
        radius: bh / 2,
        fillColorHex: badgeFill,
        fillRgba: hexToRgba(badgeFill, 0.98),
        opacity: 0.98,
        borderColor: '#FFFFFF',
        borderWidth: 3,
        boxStyle: 'pill3d',
        borderStyle: 'solid',
        boxGloss: true,
        enhanced: true,
        shadowIntensity: 1,
        glowIntensity: 0.4,
      });
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hookBadgeText, 0, -cardH / 2 - 6);
    }

    ctx.font = `900 ${isWide ? 72 : 66}px ${fontStack}`;
    ctx.direction = resolveCanvasDirection(hookText);
    ctx.fillStyle = template.questionTextColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = -((lines.length - 1) * lineH) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * lineH);
    });
    ctx.restore();

    drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
    if (aiIntroTiming && template.aiPresenter?.enabled && !aiIntroTiming.isFullscreenHero) {
      const pRect = resolveAiPresenterRect(template.aiPresenter, W, H, template.aspectRatio);
      drawAiPresenterVideoFrame(ctx, template, template.aiPresenter, pRect, fontStack, {
        videoTimeSec: aiIntroTiming.videoTimeSec,
        globalTime,
        isIdleAfterSpeech: aiIntroTiming.isIdleAfterSpeech,
      });
    }
    drawAudioWaveformVisualizer(ctx, template, globalTime, slides, timing, audio, W, H, isPreview, interactiveState);
    drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
    ctx.restore();
    return;
  }

  const contentEnd = getSlidesContentDuration(slides, timing, audio, template);

  // Check if currently in End Card window
  if (template.showEndCard && slides.length > 0 && globalTime >= contentEnd) {
    const endElapsed = globalTime - contentEnd;
    const alpha = clamp01(endElapsed / 0.35);
    const popScale = 0.92 + 0.08 * easeOutCubic(alpha);
    const aiOutroTiming = computeAiPresenterFrameTiming(globalTime, slides, template, timing, audio);
    const useAiOutroHero = Boolean(aiOutroTiming && aiOutroTiming.isFullscreenHero && template.aiPresenter?.enabled);
    const usePresenterOutroHero =
      useAiOutroHero ||
      (Boolean(template.presenterEnabled) && template.presenterOutroFullscreen !== false);
    const endText = (template.endCardText || 'شكراً لمشاهدتكم').trim();
    const defaultScoreCta =
      slides.length > 1
        ? `إذا جبت ${slides.length}/${slides.length} اكتب نتيجتك واشترك 🔔`
        : 'اشترك في القناة · فعّل الجرس واكتب إجابتك';
    const ctaLabel = (template.endCtaText || '').trim() || defaultScoreCta;

    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.78 * alpha})`;
    ctx.fillRect(0, 0, W, H);

    if (usePresenterOutroHero) {
      const choreo = computePresenterChoreography(
        globalTime,
        template,
        'outro',
        endElapsed,
        undefined,
        undefined,
        0,
        {
          forcedPose: interactiveState?.demoPresenterPose ?? null,
          animClock: interactiveState?.demoPresenterAnimClock,
          isLivePlayback: interactiveState?.isLivePlayback ?? !isPreview,
        }
      );
      ctx.save();
      ctx.globalAlpha = alpha;

      const heroW = isWide ? Math.round(W * 0.33) : Math.round(W * 0.68);
      const heroH = isWide ? Math.round(H * 0.74) : Math.round(H * 0.43);
      const heroX = isWide ? Math.round(W * 0.07) : Math.round((W - heroW) / 2);
      const heroY = isWide ? Math.round((H - heroH) / 2) : Math.round(H - heroH - H * 0.05);

      const endCardW = isWide ? Math.round(W * 0.49) : Math.min(W - 84, 920);
      const endCardH = isWide ? 470 : 490;
      const cardCX = isWide ? W * 0.71 : W / 2;
      const cardCY = isWide ? H / 2 : Math.max(endCardH / 2 + 120, heroY - 46 - endCardH / 2);

      const ctaRelY = 82;
      const targetBtnX = isWide ? cardCX : W / 2;
      const targetBtnY = isWide ? cardCY + ctaRelY - 58 : cardCY + ctaRelY;

      if (useAiOutroHero && template.aiPresenter) {
        drawAiPresenterVideoFrame(
          ctx,
          template,
          template.aiPresenter,
          { x: heroX, y: heroY, w: heroW, h: heroH },
          fontStack,
          {
            isFullscreenHero: true,
            videoTimeSec: aiOutroTiming?.videoTimeSec,
            globalTime,
            isIdleAfterSpeech: aiOutroTiming?.isIdleAfterSpeech,
          }
        );
      } else {
        drawPresenterHostFrame(
          ctx,
          template,
          choreo,
          { x: heroX, y: heroY, w: heroW, h: heroH },
          fontStack,
          {
            isFullscreenHero: true,
            targetPointX: isWide ? heroX + heroW + 26 : targetBtnX,
            targetPointY: isWide ? H / 2 + 20 : targetBtnY,
          }
        );
      }

      ctx.save();
      ctx.translate(cardCX, cardCY);
      ctx.scale(popScale, popScale);
      drawStyledBoxContainer(ctx, {
        x: -endCardW / 2,
        y: -endCardH / 2,
        w: endCardW,
        h: endCardH,
        radius: 36,
        fillColorHex: template.questionBoxColor,
        fillRgba: hexToRgba(template.questionBoxColor, 0.94),
        opacity: 0.94,
        borderColor: template.questionBorderColor || '#D4A73A',
        borderWidth: 4,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced: template.enhanceAppearance ?? true,
        shadowIntensity: Math.min(1.2, shadowIntensity),
        glowIntensity: Math.max(0.25, glowIntensity),
      });

      ctx.font = `900 ${isWide ? 64 : 62}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(endText);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = wrapArabicText(ctx, endText, endCardW - 84).slice(0, 2);
      const lineH = 78;
      const startY = -92 - ((lines.length - 1) * lineH) / 2;
      ctx.fillStyle = template.questionTextColor || '#FFFFFF';
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, startY + idx * lineH);
      });

      // Score Challenge Prompt Pill
      const heroPollText = (template.endCommentPollText || '').trim() ||
        (slides.length > 1 ? `كم إجابة صح جبت من ${slides.length}؟ 👇` : '');
      if (heroPollText) {
        ctx.font = `800 ${isWide ? 28 : 30}px ${fontStack}`;
        ctx.direction = resolveCanvasDirection(heroPollText);
        ctx.fillStyle = isColorDark(template.questionBoxColor) ? '#EDD6A2' : '#0f172a';
        ctx.fillText(heroPollText, 0, -6);
      }

      // Red Animated Subscribe & Bell CTA Button (Hero Presenter points toward this!)
      const ctaScale = 1 + 0.04 * Math.sin(endElapsed * 5.5);
      const ctaW = Math.min(endCardW - 64, isWide ? 680 : 760);
      const ctaH = 92;
      ctx.save();
      ctx.translate(0, ctaRelY);
      ctx.scale(ctaScale, ctaScale);
      drawRoundedRect(ctx, -ctaW / 2, -ctaH / 2, ctaW, ctaH, 26);
      const ctaGrad = ctx.createLinearGradient(-ctaW / 2, -ctaH / 2, ctaW / 2, ctaH / 2);
      ctaGrad.addColorStop(0, '#ef4444');
      ctaGrad.addColorStop(1, '#b91c1c');
      ctx.fillStyle = ctaGrad;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      let ctaFont = isWide ? 29 : 30;
      ctx.font = `900 ${ctaFont}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(ctaLabel);
      while (ctaFont > 18 && ctx.measureText(ctaLabel).width > ctaW - 80) {
        ctaFont -= 2;
        ctx.font = `900 ${ctaFont}px ${fontStack}`;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(ctaLabel, 0, 2);
      ctx.restore();

      ctx.restore();
      ctx.restore();
      ctx.restore();

      if (template.showEndQrCode && (template.endQrUrl || '').trim()) {
        const qrUrl = (template.endQrUrl || '').trim();
        const qrLabel = (template.endQrLabel || '').trim() || 'امسح الكود 🔗';
        const qrBoxW = isWide ? 360 : 410;
        const qrBoxH = isWide ? 132 : 144;
        const qrCX = isWide ? W - qrBoxW / 2 - 48 : W / 2;
        const qrCY = isWide ? H - qrBoxH / 2 - 46 : Math.min(H - 120, heroY + heroH + 62);
        const qrSize = qrBoxH - 22;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(qrCX, qrCY);
        drawRoundedRect(ctx, -qrBoxW / 2, -qrBoxH / 2, qrBoxW, qrBoxH, 22);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        drawQrCodeOnCanvas(ctx, qrUrl, -qrBoxW / 2 + 12, -qrSize / 2, qrSize, {
          quietModules: 2,
          borderRadius: 12,
        });

        ctx.direction = resolveCanvasDirection(qrLabel);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = `800 ${isWide ? 22 : 24}px ${fontStack}`;
        ctx.fillStyle = '#FEF08A';
        const qrTextX = qrBoxW / 2 - 18;
        ctx.fillText(qrLabel, qrTextX, -14);
        ctx.direction = 'ltr';
        ctx.font = `600 16px 'JetBrains Mono', ${fontStack}`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
        const cleanUrlHint = qrUrl.replace(/^https?:\/\//i, '').slice(0, 26);
        ctx.fillText(cleanUrlHint, qrTextX, 18);
        ctx.restore();
      }

      drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
      drawAudioWaveformVisualizer(ctx, template, globalTime, slides, timing, audio, W, H, isPreview, interactiveState);
      drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2, H / 2);
    ctx.scale(popScale, popScale);

    const endCardW = isWide ? Math.min(W - 220, 1220) : Math.min(W - 96, 920);
    const hasCta = Boolean(template.showEndSubscribeCta);
    const pollPrompt = (template.endCommentPollText || '').trim() ||
      (hasCta && slides.length > 1 ? `كم إجابة صحيحة جبت من ${slides.length}؟ اكتب في التعليقات 👇` : '');
    const endCardH = hasCta
      ? pollPrompt
        ? isWide
          ? 530
          : 610
        : isWide
          ? 470
          : 540
      : isWide
        ? 340
        : 380;

    drawStyledBoxContainer(ctx, {
      x: -endCardW / 2,
      y: -endCardH / 2,
      w: endCardW,
      h: endCardH,
      radius: 36,
      fillColorHex: template.questionBoxColor,
      fillRgba: hexToRgba(template.questionBoxColor, 0.92),
      opacity: 0.92,
      borderColor: template.questionBorderColor || '#D4A73A',
      borderWidth: 4,
      boxStyle,
      borderStyle,
      boxGloss: template.boxGloss,
      enhanced: template.enhanceAppearance ?? true,
      shadowIntensity: Math.min(1.2, shadowIntensity),
      glowIntensity: Math.max(0.25, glowIntensity),
    });

    ctx.font = `900 ${isWide ? 76 : 68}px ${fontStack}`;
    ctx.direction = resolveCanvasDirection(endText);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapArabicText(ctx, endText, endCardW - 100);
    const lineH = 92;
    const startY = (hasCta ? (pollPrompt ? -115 : -75) : 0) - ((lines.length - 1) * lineH) / 2;

    ctx.fillStyle = isColorDark(template.questionBoxColor) ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.35)';
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * lineH + 3);
    });
    ctx.fillStyle = template.questionTextColor || '#FFFFFF';
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * lineH);
    });

    if (template.showIqMeter) {
      const finalIq = computeLiveIqHudStats(
        Math.max(0, slides.length - 1),
        Math.max(1, slides.length),
        template.iqStartValue ?? 90
      );
      const iqY = -endCardH / 2 + 28;
      const iqLabel = `🧠 مستوى التحدي النهائي: IQ ${finalIq.iq} (${finalIq.rankLabel})`;
      ctx.save();
      ctx.font = `800 ${isWide ? 22 : 23}px ${fontStack}`;
      ctx.direction = 'rtl';
      const iqW = Math.min(endCardW - 60, ctx.measureText(iqLabel).width + 44);
      drawRoundedRect(ctx, -iqW / 2, iqY - 19, iqW, 38, 12);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fill();
      ctx.strokeStyle = finalIq.rankColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = finalIq.rankColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(iqLabel, 0, iqY + 1);
      ctx.restore();
    }

    if (hasCta && pollPrompt) {
      const pollY = startY + (lines.length - 1) * lineH + 92;
      const pollW = Math.min(endCardW - 72, isWide ? 780 : 760);
      drawRoundedRect(ctx, -pollW / 2, pollY - 28, pollW, 56, 18);
      ctx.fillStyle = isColorDark(template.questionBoxColor)
        ? 'rgba(250, 204, 21, 0.16)'
        : 'rgba(15, 23, 42, 0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `800 ${isWide ? 27 : 28}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(pollPrompt);
      ctx.fillStyle = isColorDark(template.questionBoxColor) ? '#FDE68A' : '#0f172a';
      ctx.fillText(`💬 ${pollPrompt}`, 0, pollY + 2);
    }

    if (hasCta) {
      const ctaStyle = template.endCtaStyle || 'likeAndSubscribe';
      const ctaY = startY + (lines.length - 1) * lineH + (pollPrompt ? 190 : 135);
      const ctaScale = 1 + 0.032 * Math.sin(endElapsed * 5);

      if (ctaStyle === 'likeAndSubscribe') {
        const subW = isWide ? 420 : 450;
        const likeW = isWide ? 240 : 250;
        const gap = 20;
        const totalW = subW + likeW + gap;
        const subCX = totalW / 2 - subW / 2;
        const likeCX = -totalW / 2 + likeW / 2;
        const btnH = 82;

        // Animated Subscribe Pill (Right side RTL)
        ctx.save();
        ctx.translate(subCX, ctaY);
        ctx.scale(ctaScale, ctaScale);
        drawRoundedRect(ctx, -subW / 2, -btnH / 2, subW, btnH, 24);
        const ctaGrad = ctx.createLinearGradient(-subW / 2, -btnH / 2, subW / 2, btnH / 2);
        ctaGrad.addColorStop(0, '#ef4444');
        ctaGrad.addColorStop(1, '#b91c1c');
        ctx.fillStyle = ctaGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Wiggle bell
        const bellWiggle = Math.sin(endElapsed * 9) * 0.16;
        ctx.save();
        ctx.translate(-subW / 2 + 44, 0);
        ctx.rotate(bellWiggle);
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(0, -3, 9, Math.PI, 0);
        ctx.lineTo(12, 8);
        ctx.lineTo(-12, 8);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 11, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.font = `900 ${isWide ? 28 : 29}px ${fontStack}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('اشترك الآن 🔔', 16, 2);
        ctx.restore();

        // Animated Like Pill (Left side RTL)
        const likePulse = 1 + 0.04 * Math.sin(endElapsed * 5 + 1.2);
        ctx.save();
        ctx.translate(likeCX, ctaY);
        ctx.scale(likePulse, likePulse);
        drawRoundedRect(ctx, -likeW / 2, -btnH / 2, likeW, btnH, 24);
        ctx.fillStyle = '#0ea5e9';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.font = `900 ${isWide ? 27 : 28}px ${fontStack}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('👍 أعجبني', 0, 2);
        ctx.restore();
      } else if (ctaStyle === 'seamlessLoop') {
        const loopW = Math.min(endCardW - 72, isWide ? 760 : 800);
        const loopH = 92;
        const loopText =
          (template.seamlessLoopBridgeText || '').trim() ||
          (template.endCtaText || '').trim() ||
          'والسبب وراء الإجابة في بداية الفيديو...';

        ctx.save();
        ctx.translate(0, ctaY);
        ctx.scale(ctaScale, ctaScale);
        drawRoundedRect(ctx, -loopW / 2, -loopH / 2, loopW, loopH, 26);
        const loopGrad = ctx.createLinearGradient(-loopW / 2, -loopH / 2, loopW / 2, loopH / 2);
        loopGrad.addColorStop(0, '#7c3aed');
        loopGrad.addColorStop(0.5, '#0284c7');
        loopGrad.addColorStop(1, '#059669');
        ctx.fillStyle = loopGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Spinning Loop Arc Badge
        ctx.save();
        ctx.translate(loopW / 2 - 48, 0);
        ctx.rotate(endElapsed * 2.8);
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0.3, Math.PI * 1.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(12, -13);
        ctx.lineTo(20, -4);
        ctx.lineTo(10, -2);
        ctx.closePath();
        ctx.fillStyle = '#FACC15';
        ctx.fill();
        ctx.restore();

        let loopFont = isWide ? 27 : 28;
        ctx.direction = 'rtl';
        ctx.font = `900 ${loopFont}px ${fontStack}`;
        while (loopFont > 17 && ctx.measureText(loopText).width > loopW - 125) {
          loopFont -= 2;
          ctx.font = `900 ${loopFont}px ${fontStack}`;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(loopText, -16, 2);
        ctx.restore();
      } else {
        const ctaW = Math.min(endCardW - 72, isWide ? 700 : 740);
        const ctaH = 84;

        ctx.save();
        ctx.translate(0, ctaY);
        ctx.scale(ctaScale, ctaScale);
        drawRoundedRect(ctx, -ctaW / 2, -ctaH / 2, ctaW, ctaH, 24);
        const ctaGrad = ctx.createLinearGradient(-ctaW / 2, -ctaH / 2, ctaW / 2, ctaH / 2);
        ctaGrad.addColorStop(0, ctaStyle === 'commentChallenge' ? '#059669' : '#dc2626');
        ctaGrad.addColorStop(1, ctaStyle === 'commentChallenge' ? '#047857' : '#b91c1c');
        ctx.fillStyle = ctaGrad;
        ctx.fill();

        // Animated light sweep across CTA button
        ctx.save();
        drawRoundedRect(ctx, -ctaW / 2, -ctaH / 2, ctaW, ctaH, 24);
        ctx.clip();
        const ctaSweep = ((endElapsed * 0.85) % 1.6) - 0.3;
        const beamX = -ctaW / 2 + ctaW * ctaSweep;
        const shineGrad = ctx.createLinearGradient(beamX - 70, -ctaH / 2, beamX + 70, ctaH / 2);
        shineGrad.addColorStop(0, 'rgba(255,255,255,0)');
        shineGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
        shineGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = shineGrad;
        ctx.fillRect(-ctaW / 2, -ctaH / 2, ctaW, ctaH);
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Left bell badge & right play triangle icon inside CTA pill
        const iconEdge = ctaW / 2 - 42;
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.beginPath();
        ctx.arc(iconEdge, 0, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(iconEdge - 5, -9);
        ctx.lineTo(iconEdge + 10, 0);
        ctx.lineTo(iconEdge - 5, 9);
        ctx.closePath();
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();

        // Crisp bell icon on opposite side with gentle wiggle
        const bellWiggle = Math.sin(endElapsed * 9) * 0.14;
        ctx.save();
        ctx.translate(-iconEdge, 0);
        ctx.rotate(bellWiggle);
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(0, -3, 9, Math.PI, 0);
        ctx.lineTo(12, 8);
        ctx.lineTo(-12, 8);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 11, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        let ctaFont = isWide ? 29 : 30;
        ctx.direction = 'rtl';
        ctx.font = `800 ${ctaFont}px ${fontStack}`;
        while (ctaFont > 18 && ctx.measureText(ctaLabel).width > ctaW - 140) {
          ctaFont -= 2;
          ctx.font = `800 ${ctaFont}px ${fontStack}`;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ctaLabel, 0, 2);
        ctx.restore();
      }
    }

    ctx.restore();
    ctx.restore();

    if (template.showEndQrCode && (template.endQrUrl || '').trim()) {
      const qrUrl = (template.endQrUrl || '').trim();
      const qrLabel = (template.endQrLabel || '').trim() || 'امسح الكود 🔗';
      const brandPos = template.brandLogoPosition || 'topRight';
      const qrBoxW = isWide ? 360 : 440;
      const qrBoxH = isWide ? 140 : 154;
      const qrCX = isWide
        ? brandPos === 'bottomRight'
          ? qrBoxW / 2 + 44
          : W - qrBoxW / 2 - 44
        : W / 2;
      const qrCY = isWide
        ? H - qrBoxH / 2 - 52
        : Math.min(H - 180 - qrBoxH / 2, H / 2 + endCardH / 2 + 26 + qrBoxH / 2);
      const qrSize = qrBoxH - 22;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(qrCX, qrCY);
      drawRoundedRect(ctx, -qrBoxW / 2, -qrBoxH / 2, qrBoxW, qrBoxH, 24);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      drawQrCodeOnCanvas(ctx, qrUrl, -qrBoxW / 2 + 12, -qrSize / 2, qrSize, {
        quietModules: 2,
        borderRadius: 12,
      });

      ctx.direction = resolveCanvasDirection(qrLabel);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${isWide ? 22 : 25}px ${fontStack}`;
      ctx.fillStyle = '#FEF08A';
      const qrTextX = qrBoxW / 2 - 18;
      ctx.fillText(qrLabel, qrTextX, -15);
      ctx.direction = 'ltr';
      ctx.font = `600 17px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
      const cleanUrlHint = qrUrl.replace(/^https?:\/\//i, '').slice(0, 26);
      ctx.fillText(cleanUrlHint, qrTextX, 18);
      ctx.restore();
    }

    drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
    if (aiOutroTiming && template.aiPresenter?.enabled && !aiOutroTiming.isFullscreenHero) {
      const pRect = resolveAiPresenterRect(template.aiPresenter, W, H, template.aspectRatio);
      drawAiPresenterVideoFrame(ctx, template, template.aiPresenter, pRect, fontStack, {
        videoTimeSec: aiOutroTiming.videoTimeSec,
        globalTime,
        isIdleAfterSpeech: aiOutroTiming.isIdleAfterSpeech,
      });
    }
    drawAudioWaveformVisualizer(ctx, template, globalTime, slides, timing, audio, W, H, isPreview, interactiveState);
    drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
    ctx.restore();
    return;
  }

  // 2. Active Slide & Audio-Synced Schedule
  const info = getSlideTimeInfo(globalTime, slides, timing, audio, template);
  if (!info) {
    ctx.restore();
    return;
  }

  const { slide, localTime, schedule, slideIndex } = info;
  const {
    tQuestionStart,
    tOptionStarts,
    tThinkingStart,
    tTimerExitStart,
    tSuspenseStart,
    tRevealStart,
  } = schedule;

  const animDuration = 0.35;
  const isChannelLayout = template.optionsLayout === 'channel2x2';
  const isTrueFalse = slide.slideType === 'trueFalse';
  const isVersus = slide.slideType === 'versus';
  const isClues = slide.slideType === 'clues';
  const isTwoOptionSideBySide =
    isTrueFalse ||
    isVersus ||
    slide.slideType === 'higherLower' ||
    slide.slideType === 'wouldYouRather' ||
    slide.slideType === 'teamBattle';
  const enhanced = template.enhanceAppearance ?? true;
  const hideSlideMedia = Boolean(template.hiddenLayers?.slideMedia);
  const rawSlideImg = hideSlideMedia ? null : getCachedImage(slide.imageDataUrl);
  const rawRevealImg = hideSlideMedia ? null : getCachedImage(slide.revealImageDataUrl);
  const slideImg =
    hideSlideMedia ||
    slide.imagePlacement === 'slideBackground' ||
    slide.slideType === 'silhouetteGuess'
      ? null
      : rawSlideImg;
  const revealSlideImg =
    hideSlideMedia ||
    slide.imagePlacement === 'slideBackground' ||
    slide.slideType === 'silhouetteGuess'
      ? null
      : rawRevealImg;
  let darkBg = isBackgroundDark(template);
  const isCliffhangerSlide =
    Boolean(slide.commentBaitCliffhanger) && !isNarrativeSlideType(slide.slideType);
  const rawRevealed = localTime >= tRevealStart;
  const isFakeoutSlide =
    Boolean(slide.fakeoutPlotTwist) &&
    !isCliffhangerSlide &&
    !isNarrativeSlideType(slide.slideType) &&
    slide.slideType !== 'clues' &&
    slide.slideType !== 'elimination';
  const fakeDelay = isFakeoutSlide
    ? Math.min(0.82, Math.max(0.42, (timing.revealHoldDuration || 3) * 0.3))
    : 0;
  const rawRevealElapsed = Math.max(0, localTime - tRevealStart);
  const isFakeoutActive = isFakeoutSlide && rawRevealed && rawRevealElapsed < fakeDelay;
  const isRevealed = rawRevealed && !isCliffhangerSlide && !isFakeoutActive;
  const revealElapsed = Math.max(0, localTime - (tRevealStart + fakeDelay));
  const revealImgFade =
    isRevealed && revealSlideImg ? easeOutCubic(clamp01(revealElapsed / 0.35)) : 0;
  const activeStageImg = slideImg ?? (isRevealed ? revealSlideImg : null);
  const layoutRefImg = slideImg ?? (isRevealed ? revealSlideImg : null);

  if ((template.bgMotion || 'none') === 'dynamicTension') {
    drawCachedBackdrop(
      ctx,
      template,
      globalTime,
      W,
      H,
      {
        difficulty: slide.difficulty,
        progress01: slides.length > 1 ? slideIndex / (slides.length - 1) : 1,
      },
      isPreview
    );
  }

  // Slide-to-Slide Transition Envelope
  const slideTrans: SlideTransitionStyle = template.slideTransition || 'none';
  const hasNextSlide = slideIndex < slides.length - 1;
  const rawGap = Math.max(0, timing.transitionGap || 0);
  let transOutProg = 0;
  if (slideTrans !== 'none' && hasNextSlide) {
    if (rawGap >= 0.15) {
      if (globalTime >= schedule.endTime) {
        transOutProg = clamp01((globalTime - schedule.endTime) / rawGap);
      }
    } else {
      const nextStart = schedule.endTime + rawGap;
      const outWin = 0.24;
      if (globalTime >= nextStart - outWin) {
        transOutProg = clamp01((globalTime - (nextStart - outWin)) / outWin);
      }
    }
  }
  const transInDur = 0.32;
  const transInProg =
    slideTrans !== 'none' && (slideIndex > 0 || introDur > 0)
      ? clamp01(localTime / transInDur)
      : 1;

  ctx.save();
  if (slideTrans !== 'none' && (transInProg < 1 || transOutProg > 0)) {
    const inEase = easeOutCubic(transInProg);
    const outEase = easeOutCubic(transOutProg);
    const fadeFactor = inEase * (1 - outEase);

    if (slideTrans === 'fade' || slideTrans === 'wipeGold') {
      ctx.globalAlpha *= fadeFactor;
    } else if (slideTrans === 'slideLeft') {
      ctx.globalAlpha *= fadeFactor;
      const offsetX =
        transOutProg > 0 ? W * 0.55 * outEase : -W * 0.55 * (1 - inEase);
      ctx.translate(offsetX, 0);
    } else if (slideTrans === 'slideRight') {
      ctx.globalAlpha *= fadeFactor;
      const offsetX =
        transOutProg > 0 ? -W * 0.55 * outEase : W * 0.55 * (1 - inEase);
      ctx.translate(offsetX, 0);
    } else if (slideTrans === 'zoomFade') {
      ctx.globalAlpha *= fadeFactor;
      const s =
        transOutProg > 0 ? 1 + 0.12 * outEase : 0.86 + 0.14 * inEase;
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.translate(-W / 2, -H / 2);
    } else if (slideTrans === 'whipPanBlur') {
      ctx.globalAlpha *= Math.max(0.2, fadeFactor);
      const offsetX = transOutProg > 0 ? -W * 0.78 * outEase : W * 0.78 * (1 - inEase);
      const vel = transOutProg > 0 ? Math.sin(transOutProg * Math.PI) : Math.sin(transInProg * Math.PI);
      ctx.translate(W / 2 + offsetX, H / 2);
      ctx.scale(1 + 0.16 * vel, 1 - 0.04 * vel);
      ctx.translate(-W / 2, -H / 2);
    } else if (slideTrans === 'glitchFlash') {
      const gPhase = transOutProg > 0 ? transOutProg : 1 - transInProg;
      const jitterX = Math.sin(gPhase * 42) * 18 * gPhase;
      ctx.globalAlpha *= Math.max(0.35, fadeFactor);
      ctx.translate(jitterX, 0);
    } else if (slideTrans === 'shutterSplit') {
      const s = transOutProg > 0 ? 1 - 0.08 * outEase : 0.92 + 0.08 * inEase;
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.translate(-W / 2, -H / 2);
    } else if (slideTrans === 'zoomPunch') {
      ctx.globalAlpha *= fadeFactor;
      const s =
        transOutProg > 0
          ? 1 + 0.24 * outEase
          : 0.74 + 0.26 * easeOutBack(transInProg);
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.translate(-W / 2, -H / 2);
    } else if (slideTrans === 'cinemaFlash') {
      ctx.globalAlpha *= fadeFactor;
      const s =
        transOutProg > 0 ? 1 + 0.05 * outEase : 0.94 + 0.06 * inEase;
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.translate(-W / 2, -H / 2);
    }
  }

  if (!template.hiddenLayers?.slideMedia) {
    const slideBgResult = drawPerSlideBackdrop(
      ctx,
      template,
      slide,
      localTime,
      globalTime,
      W,
      H,
      fontStack,
      isPreview
    );
    if (slideBgResult.darkBgOverride !== null) {
      darkBg = slideBgResult.darkBgOverride;
    }
  }

  // Opt-in Long-Form Dynamic Round Palette Shift
  const roundInterval = Math.max(2, Math.min(15, Math.round(template.roundThemeInterval || 5)));
  const roundIdx = Math.floor(slideIndex / roundInterval);
  const ROUND_ACCENTS = [
    { name: 'الجولة الافتتاحية', color: '#00B050', glow: 'rgba(0, 176, 80, 0.16)' },
    { name: 'جولة التصعيد ⚡', color: '#F59E0B', glow: 'rgba(245, 158, 11, 0.22)' },
    { name: 'جولة التحدي 🔥', color: '#06B6D4', glow: 'rgba(6, 182, 212, 0.22)' },
    { name: 'الجولة الحاسمة 💎', color: '#A855F7', glow: 'rgba(168, 85, 247, 0.24)' },
    { name: 'الجولة النهائية 👑', color: '#EF4444', glow: 'rgba(239, 68, 68, 0.24)' },
  ];
  const activeRoundTheme = ROUND_ACCENTS[roundIdx % ROUND_ACCENTS.length];
  if (template.roundThemeShift && roundIdx > 0) {
    ctx.save();
    const rGrad = ctx.createRadialGradient(
      W * 0.5,
      H * 0.26,
      30,
      W * 0.5,
      H * 0.48,
      Math.max(W, H) * 0.8
    );
    rGrad.addColorStop(0, activeRoundTheme.glow);
    rGrad.addColorStop(0.6, hexToRgba(activeRoundTheme.color, 0.08));
    rGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  const layout = computeStageLayerLayout(
    ctx,
    slide,
    slides.length,
    template,
    timing,
    layoutRefImg ? { width: layoutRefImg.naturalWidth, height: layoutRefImg.naturalHeight } : null
  );
  const {
    badge: layoutBadge,
    image: layoutImage,
    question: layoutQuestion,
    options: layoutOptions,
    timer: layoutTimer,
    explanation: layoutExplanation,
  } = layout;

  // 2.5 Optional Slide Progress Counter & Dots/Segments/Bar (Layer 1A)
  if (!template.hiddenLayers?.overlays && layout.header.progress && slides.length > 1) {
    const pRect = layout.header.progress;
    const progW = pRect.w;
    const progX = pRect.x;
    const progY = pRect.y + 18;
    const ratio = clamp01((slideIndex + 1) / slides.length);
    const progStyle = template.quizProgressStyle || 'dots';

    ctx.save();
    drawRoundedRect(ctx, progX, pRect.y, progW, pRect.h, 12);
    ctx.fillStyle = darkBg ? 'rgba(11, 15, 23, 0.65)' : 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
    ctx.strokeStyle = darkBg ? 'rgba(237, 214, 162, 0.35)' : 'rgba(18, 24, 38, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `800 ${progW < 230 ? 19 : isWide ? 22 : 24}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = darkBg ? '#EDD6A2' : '#121826';
    const progressNoun = isNarrativeSlideType(slide.slideType) ? 'مشهد' : 'سؤال';
    ctx.fillText(`${progressNoun} ${slideIndex + 1} من ${slides.length}`, W / 2, progY - 3);

    const trackW = progW - 32;
    const trackX = W / 2 - trackW / 2;
    const trackY = progY + 13;

    if (progStyle === 'dots' && slides.length <= 12) {
      const count = slides.length;
      const dotR = count > 8 ? 5.5 : 6.5;
      const maxSpan = Math.min(trackW, count * 28);
      const step = count > 1 ? maxSpan / (count - 1) : 0;
      const startDotX = W / 2 + maxSpan / 2;
      for (let d = 0; d < count; d++) {
        const dx = count > 1 ? startDotX - d * step : W / 2;
        const dy = trackY + 2;
        const isDone = d < slideIndex;
        const isCurrent = d === slideIndex;
        ctx.beginPath();
        ctx.arc(dx, dy, isCurrent ? dotR + 2 : dotR, 0, Math.PI * 2);
        ctx.fillStyle = isDone
          ? template.correctColor || '#00B050'
          : isCurrent
            ? '#FACC15'
            : darkBg
              ? 'rgba(255,255,255,0.22)'
              : 'rgba(15,23,42,0.18)';
        ctx.fill();
        if (isCurrent) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    } else if (progStyle === 'segments' && slides.length <= 12) {
      const count = slides.length;
      const segGap = 6;
      const segW = Math.max(10, (trackW - segGap * (count - 1)) / count);
      for (let d = 0; d < count; d++) {
        const sx = trackX + trackW - (d + 1) * segW - d * segGap;
        const isDone = d < slideIndex;
        const isCurrent = d === slideIndex;
        drawRoundedRect(ctx, sx, trackY - 1, segW, 7, 3.5);
        ctx.fillStyle = isDone
          ? template.correctColor || '#00B050'
          : isCurrent
            ? '#FACC15'
            : darkBg
              ? 'rgba(255,255,255,0.18)'
              : 'rgba(0,0,0,0.12)';
        ctx.fill();
      }
    } else {
      drawRoundedRect(ctx, trackX, trackY, trackW, 5, 2.5);
      ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
      ctx.fill();

      const fillW = Math.max(12, trackW * ratio);
      drawRoundedRect(ctx, trackX + (trackW - fillW), trackY, fillW, 5, 2.5);
      ctx.fillStyle = template.correctColor || '#00B050';
      ctx.fill();
    }
    ctx.restore();
  }

  // 2.52 Opt-in Round Divider Header Pill (placed cleanly below progress bar if present)
  if (!template.hiddenLayers?.overlays && template.roundDividerBanner) {
    const isRoundStart = slideIndex % roundInterval === 0;
    const enterEase = isRoundStart ? easeOutBack(clamp01(localTime / 0.42)) : 1;
    const roundLabel = `الجولة ${roundIdx + 1} · ${activeRoundTheme.name}`;
    ctx.save();
    ctx.font = `800 ${isWide ? 20 : 21}px ${fontStack}`;
    ctx.direction = 'rtl';
    const rW = Math.min(W - 80, Math.max(240, ctx.measureText(roundLabel).width + 52));
    const rH = 38;
    const rY = layout.header.progress
      ? layout.header.progress.y + layout.header.progress.h + 10
      : isWide
        ? 20
        : 78;
    ctx.translate(W / 2, rY + rH / 2);
    ctx.scale(enterEase, enterEase);
    drawRoundedRect(ctx, -rW / 2, -rH / 2, rW, rH, 19);
    ctx.fillStyle = darkBg ? 'rgba(11, 15, 23, 0.84)' : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = activeRoundTheme.color;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = darkBg ? '#F8FAFC' : '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(roundLabel, 0, 1);
    ctx.restore();
  }

  // 2.55 Optional Per-Slide Viral Difficulty Signal Meter (Layer 1B)
  const diffMode = slide.difficulty || 'none';
  if (!template.hiddenLayers?.overlays && layout.header.diffPill && diffMode !== 'none') {
    const isRtlUi = resolveCanvasDirection(slide.question) === 'rtl';
    const diffCfg =
      diffMode === 'easy'
        ? {
            label: isRtlUi ? 'سهل · 90%' : 'EASY · 90%',
            dot: '#22C55E',
            border: 'rgba(34, 197, 94, 0.72)',
            bars: 1,
          }
        : diffMode === 'medium'
          ? {
              label: isRtlUi ? 'متوسط · 40%' : 'MEDIUM · 40%',
              dot: '#F59E0B',
              border: 'rgba(245, 158, 11, 0.78)',
              bars: 2,
            }
          : {
              label: isRtlUi ? 'مستحيل · 1%' : 'IMPOSSIBLE · 1%',
              dot: '#EF4444',
              border: 'rgba(239, 68, 68, 0.92)',
              bars: 3,
            };

    const { x: pillX, y: pillY, w: pillW, h: pillH } = layout.header.diffPill;
    const hardUrgency =
      diffMode === 'hard' && !isRevealed
        ? 0.55 + 0.45 * Math.abs(Math.sin(globalTime * 5.2))
        : 0;

    ctx.save();
    if (diffMode === 'hard' && !isRevealed) {
      ctx.shadowColor = `rgba(239, 68, 68, ${(0.35 + hardUrgency * 0.35).toFixed(3)})`;
      ctx.shadowBlur = 16;
    }
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 14);
    ctx.fillStyle = darkBg ? 'rgba(11, 15, 23, 0.84)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = diffCfg.border;
    ctx.lineWidth = diffMode === 'hard' ? 2.8 : 2;
    ctx.stroke();

    // 3-bar ascending viral signal meter inside right edge of pill
    const meterRight = pillX + pillW - 14;
    const meterBaseY = pillY + pillH - 11;
    for (let b = 0; b < 3; b++) {
      const barH = 7 + b * 4.5;
      const barX = meterRight - (2 - b) * 7 - 4;
      const barActive = b < diffCfg.bars;
      drawRoundedRect(ctx, barX, meterBaseY - barH, 4.5, barH, 2);
      ctx.fillStyle = barActive
        ? diffCfg.dot
        : darkBg
          ? 'rgba(255,255,255,0.18)'
          : 'rgba(15,23,42,0.16)';
      ctx.fill();
    }

    ctx.font = `800 ${isWide ? 19 : 20}px ${fontStack}`;
    ctx.direction = resolveCanvasDirection(diffCfg.label);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = darkBg ? '#FFFFFF' : '#0F172A';
    ctx.fillText(diffCfg.label, pillX + (pillW - 36) / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // 2.6 Optional Millionaire Prize Ladder (Layer 1C)
  if (!template.hiddenLayers?.overlays && template.showPrizeLadder && !(isWide && template.wideLayoutMode === 'tvSidebar' && (template.prizeLadderStyle || 'topStrip') === 'sideColumn')) {
    drawPrizeLadder(
      ctx,
      template,
      slides.length,
      slideIndex,
      isRevealed,
      revealElapsed,
      W,
      H,
      fontStack,
      diffMode !== 'none'
    );
  }

  // 2.62 Optional 16:9 TV Show Two-Column Studio Sidebar
  if (!template.hiddenLayers?.overlays && layout.header.tvSidebar) {
    drawTvStudioSidebar(
      ctx,
      template,
      slide,
      slides,
      slideIndex,
      isRevealed,
      globalTime,
      W,
      H,
      fontStack,
      diffMode !== 'none',
      layout.header.tvSidebar
    );
  }

  // 2.65 Optional Live Challenge Scoreboard & Escalating Speed HUD
  if (!template.hiddenLayers?.overlays && template.showLiveScoreboard) {
    const rankLabel =
      slides.length <= 1
        ? 'جولة التحدي'
        : slideIndex >= slides.length - 1
          ? 'المستوى: خبير 🏆'
          : slideIndex >= Math.floor(slides.length * 0.5)
            ? 'المستوى: متقدّم ⚡'
            : 'المستوى: إحماء ✨';
    const sbTitle = (template.scoreBoardLabel || 'تحدي الذكاء').trim();
    const speedTag =
      timing.escalatingSpeed && schedule.thinkingDuration < timing.thinkingDuration
        ? ` · تسريع ${schedule.thinkingDuration.toFixed(1)}ث`
        : '';
    const sbText = `${sbTitle} · ${rankLabel}${speedTag}`;
    const sbY = layout.header.progress ? layout.header.progress.y + layout.header.progress.h + 10 : isWide ? 22 : 34;

    ctx.save();
    ctx.font = `800 ${isWide ? 20 : 21}px ${fontStack}`;
    ctx.direction = 'rtl';
    const sbW = Math.min(W - 80, ctx.measureText(sbText).width + 44);
    const sbH = 38;
    const sbX = (W - sbW) / 2;
    drawRoundedRect(ctx, sbX, sbY, sbW, sbH, 12);
    ctx.fillStyle = darkBg ? 'rgba(11, 15, 23, 0.78)' : 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 176, 80, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = darkBg ? '#6ee7b7' : '#047857';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sbText, W / 2, sbY + sbH / 2 + 1);
    ctx.restore();
  }

  // 2.68 Optional Live IQ & Rank Meter HUD
  if (!template.hiddenLayers?.overlays && template.showIqMeter) {
    const iqStats = computeLiveIqHudStats(slideIndex, slides.length, template.iqStartValue ?? 90);
    const iqText = `🧠 IQ ${iqStats.iq} · ${iqStats.rankLabel}`;
    const iqX =
      layout.header.diffPill && layout.header.diffPill.x < W * 0.45
        ? layout.header.diffPill.x
        : isWide
          ? 48
          : 32;
    const iqY = layout.header.diffPill
      ? layout.header.diffPill.y + layout.header.diffPill.h + 10
      : isWide
        ? 24
        : 54;

    ctx.save();
    ctx.font = `800 ${isWide ? 19 : 20}px ${fontStack}`;
    ctx.direction = 'rtl';
    const iqW = Math.min(280, ctx.measureText(iqText).width + 32);
    const iqH = 38;
    const pulse = isRevealed && revealElapsed < 0.6 ? 1 + 0.06 * Math.sin((revealElapsed / 0.6) * Math.PI) : 1;
    ctx.translate(iqX + iqW / 2, iqY + iqH / 2);
    ctx.scale(pulse, pulse);
    drawRoundedRect(ctx, -iqW / 2, -iqH / 2, iqW, iqH, 12);
    ctx.fillStyle = darkBg ? 'rgba(11, 15, 23, 0.84)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = iqStats.rankColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = iqStats.rankColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(iqText, 0, 1);
    ctx.restore();
  }

  // 2.69 Optional Blitz Speed Rush Top HUD Badge
  if (slide.slideType === 'blitzRush') {
    const blitzText = '⚡ تحدي السرعة الخاطف · فكر في 3 ثوانٍ';
    const blitzY = layout.header.progress
      ? layout.header.progress.y + layout.header.progress.h + (template.showLiveScoreboard ? 54 : 10)
      : isWide
        ? 22
        : 44;
    ctx.save();
    ctx.font = `900 ${isWide ? 19 : 21}px ${fontStack}`;
    ctx.direction = 'rtl';
    const bw = Math.min(W - 80, ctx.measureText(blitzText).width + 42);
    const bh = 36;
    const pulse = 1 + 0.025 * Math.sin(globalTime * 11);
    ctx.translate(W / 2, blitzY + bh / 2);
    ctx.scale(pulse, pulse);
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 18);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(blitzText, 0, 1);
    ctx.restore();
  }

  // Dynamic Camera Motion (Beat-punch zoom on question/options/reveal + urgent countdown shake)
  const motionMode = template.cameraMotionIntensity || 'off';
  let cameraScale = 1;
  let cameraOffsetX = 0;
  let cameraOffsetY = 0;
  let urgentVignetteAlpha = 0;
  if (motionMode !== 'off') {
    const strength = motionMode === 'energetic' ? 1.0 : 0.52;
    const pulseDecay = (dt: number, peak: number) => {
      if (dt < 0 || dt > 0.34) return 0;
      const p = dt / 0.34;
      return peak * Math.sin(p * Math.PI) * (1 - p * 0.35);
    };
    let beat = pulseDecay(localTime - tQuestionStart, 0.036 * strength);
    for (let oi = 0; oi < tOptionStarts.length; oi++) {
      beat = Math.max(beat, pulseDecay(localTime - tOptionStarts[oi], 0.022 * strength));
    }
    if (isRevealed) {
      beat = Math.max(beat, pulseDecay(revealElapsed, 0.042 * strength));
    }
    cameraScale += beat;

    const remThink = tTimerExitStart - localTime;
    if (localTime >= tThinkingStart && remThink > 0 && remThink <= 2.0) {
      const urg = 1 - remThink / 2.0;
      const shakeAmp = (motionMode === 'energetic' ? 5.5 : 2.5) * urg;
      cameraOffsetX = Math.sin(globalTime * 42) * shakeAmp;
      cameraOffsetY = Math.cos(globalTime * 51) * (shakeAmp * 0.7);
      cameraScale += 0.012 * strength * Math.abs(Math.sin(globalTime * 8));
      urgentVignetteAlpha = (0.12 + 0.16 * Math.abs(Math.sin(globalTime * 7))) * strength * urg;
    }
  }

  // Last-3s Urgent Tension Mode (works independently even if cameraMotionIntensity === 'off')
  if (template.urgentTensionMode) {
    const remThink = tTimerExitStart - localTime;
    if (localTime >= tThinkingStart && remThink > 0 && remThink <= 3.0) {
      const urg3 = 1 - remThink / 3.0;
      cameraScale += 0.04 * urg3;
      const microShake = 3.2 * urg3;
      cameraOffsetX += Math.sin(globalTime * 46) * microShake;
      cameraOffsetY += Math.cos(globalTime * 54) * (microShake * 0.75);
      urgentVignetteAlpha = Math.max(
        urgentVignetteAlpha,
        (0.14 + 0.24 * Math.abs(Math.sin(globalTime * 8.5))) * urg3
      );
    }
  }

  // Apply Global Scale + Dynamic Camera Motion around stage focal center
  const combinedScale = globalScale * cameraScale;
  const hasGlobalScale =
    Math.abs(combinedScale - 1) > 0.002 ||
    Math.abs(cameraOffsetX) > 0.2 ||
    Math.abs(cameraOffsetY) > 0.2;
  ctx.save();
  if (hasGlobalScale) {
    ctx.translate(W / 2 + cameraOffsetX, H * 0.52 + cameraOffsetY);
    ctx.scale(combinedScale, combinedScale);
    ctx.translate(-W / 2, -H * 0.52);
  }

  if (isNarrativeSlideType(slide.slideType)) {
    drawNarrativeSlideScene(ctx, {
      slide,
      slideIndex,
      totalSlides: slides.length,
      localTime,
      schedule,
      template,
      W,
      H,
      fontStack,
      slideImg,
      isWide,
      darkBg,
      enhanced,
      shadowIntensity,
      glowIntensity,
      hasBadge: Boolean(layoutBadge),
      wideLeftBound: layout.wideLeftBound,
      wideRightBound: layout.wideRightBound,
    });
  } else {

  // 3. Layer 2: Optional Top Badge
  if (layoutBadge && !template.hiddenLayers?.badge) {
    const badgeProgress = clamp01((localTime - tQuestionStart) / animDuration);
    if (badgeProgress > 0) {
      const tr = computeAnimTransform(badgeProgress, 'fade');
      ctx.save();
      ctx.globalAlpha *= tr.opacity;
      ctx.translate(layoutBadge.centerX + tr.offsetX, layoutBadge.centerY + tr.offsetY);
      ctx.scale(layoutBadge.scale, layoutBadge.scale);

      drawRoundedRect(
        ctx,
        -layoutBadge.boxW / 2,
        -layoutBadge.boxH / 2,
        layoutBadge.boxW,
        layoutBadge.boxH,
        template.badgeBorderRadius ?? 33
      );
      ctx.fillStyle = template.badgeBgColor;
      ctx.fill();

      ctx.font = `700 ${layoutBadge.font}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(layoutBadge.text);
      ctx.fillStyle = template.badgeTextColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(layoutBadge.text, 0, 2);
      ctx.restore();
    }
  }

  // 4. Layer 3 (Image) & Layer 4 (Question Box)
  const qProgress = clamp01((localTime - tQuestionStart) / animDuration);
  if (qProgress > 0 && !template.hiddenLayers?.question) {
    const tr = computeAnimTransform(qProgress, template.questionAnim);

    const imgFit: ImageFitMode = slide.imageFit || 'cover';
    const imgRadius = Math.max(0, Math.min(48, slide.imageBorderRadius ?? 22));
    const imgMode: ImageChallengeMode = slide.imageChallengeMode || 'normal';
    const maxBlur = Math.max(10, Math.min(50, slide.imageBlurStrength ?? 28));
    let activeBlur = 0;
    let mysteryAlpha = 0;
    let challengeRevealProg = 1;
    if (slideImg) {
      if (imgMode === 'blurToClear') {
        if (!isRevealed) {
          activeBlur = maxBlur;
          mysteryAlpha = 1;
          challengeRevealProg = 0;
        } else {
          const clearT = easeOutCubic(clamp01(revealElapsed / 0.45));
          activeBlur = maxBlur * (1 - clearT);
          mysteryAlpha = 1 - clearT;
          challengeRevealProg = clearT;
        }
      } else if (
        imgMode === 'gradualClear' ||
        imgMode === 'zoomOutReveal' ||
        imgMode === 'tileGridReveal' ||
        imgMode === 'pixelMosaicReveal'
      ) {
        if (localTime < tThinkingStart) {
          activeBlur = maxBlur;
          mysteryAlpha = 1;
          challengeRevealProg = 0;
        } else if (!isRevealed) {
          const thinkDur = Math.max(0.5, tRevealStart - tThinkingStart);
          const prog = clamp01((localTime - tThinkingStart) / thinkDur);
          activeBlur = maxBlur * (1 - 0.68 * prog);
          mysteryAlpha = 1 - 0.6 * prog;
          challengeRevealProg = 0.85 * prog;
        } else {
          const clearT = easeOutCubic(clamp01(revealElapsed / 0.32));
          activeBlur = maxBlur * 0.32 * (1 - clearT);
          mysteryAlpha = 0.4 * (1 - clearT);
          challengeRevealProg = 0.85 + 0.15 * clearT;
        }
      }
    }

    // Layer 3: Optional External Question Illustration Image (or Reveal Proof Crossfade)
    if (activeStageImg && layoutImage) {
      const { frameW: imgFrameW, frameH: imgFrameH } = layoutImage;
      const revealBorderActive =
        isRevealed && (imgMode !== 'normal' || Boolean(revealSlideImg));
      ctx.save();
      ctx.globalAlpha *= slideImg ? tr.opacity : tr.opacity * Math.max(0.05, revealImgFade);
      ctx.translate(layoutImage.centerX + tr.offsetX, layoutImage.centerY + tr.offsetY);
      ctx.scale(tr.scale, tr.scale);
      drawRoundedRect(
        ctx,
        -imgFrameW / 2 - 8,
        -imgFrameH / 2 - 8,
        imgFrameW + 16,
        imgFrameH + 16,
        Math.min(54, imgRadius + 4)
      );
      ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.fill();

      ctx.save();
      drawRoundedRect(ctx, -imgFrameW / 2, -imgFrameH / 2, imgFrameW, imgFrameH, imgRadius);
      ctx.clip();

      if (slideImg || (isRevealed && revealSlideImg && revealImgFade > 0.01)) {
        drawEnhancedStageImageFrame(
          ctx,
          template,
          slideImg,
          revealSlideImg,
          isRevealed,
          revealImgFade,
          revealElapsed,
          localTime,
          schedule.duration,
          -imgFrameW / 2,
          -imgFrameH / 2,
          imgFrameW,
          imgFrameH,
          activeBlur,
          mysteryAlpha,
          fontStack,
          imgFit,
          imgMode,
          challengeRevealProg
        );
      }
      if (slide.spotDiffTarget) {
        drawSpotDiffPinpointOverlay(
          ctx,
          -imgFrameW / 2,
          -imgFrameH / 2,
          imgFrameW,
          imgFrameH,
          slide.spotDiffTarget,
          isRevealed,
          revealElapsed,
          localTime,
          fontStack,
          template.correctColor || '#00B050'
        );
      }
      if (isRevealed && revealSlideImg && revealImgFade > 0.2) {
        ctx.save();
        ctx.globalAlpha *= revealImgFade;
        const badgeW = 148;
        const badgeH = 30;
        const bx = imgFrameW / 2 - badgeW - 12;
        const by = -imgFrameH / 2 + 12;
        drawRoundedRect(ctx, bx, by, badgeW, badgeH, 10);
        ctx.fillStyle = template.correctColor || '#00B050';
        ctx.fill();
        ctx.font = `900 16px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('✓ كشف اللغز', bx + badgeW / 2, by + badgeH / 2 + 1);
        ctx.restore();
      }
      ctx.restore();

      drawRoundedRect(ctx, -imgFrameW / 2, -imgFrameH / 2, imgFrameW, imgFrameH, imgRadius);
      ctx.strokeStyle = revealBorderActive
        ? template.correctColor || '#00B050'
        : template.questionBorderColor || '#FFFFFF';
      ctx.lineWidth = revealBorderActive ? 5 : 4;
      ctx.stroke();
      ctx.restore();
    }

    // Layer 4: Question Box
    const {
      w: qW,
      h: qH,
      fontSize: qFontSize,
      lines: qLines,
      lineHeight: qLineHeight,
      hasMath: qHasMath,
      padX: qPadX,
      rawText: qRawText,
      insideImage,
    } = layoutQuestion;

    ctx.save();
    ctx.globalAlpha *= tr.opacity;
    ctx.translate(layoutQuestion.centerX + tr.offsetX, layoutQuestion.centerY + tr.offsetY);
    ctx.scale(tr.scale, tr.scale);

    const hasQBody = template.questionBoxOpacity > 0.01;
    if (hasQBody) {
      drawStyledBoxContainer(ctx, {
        x: -qW / 2,
        y: -qH / 2,
        w: qW,
        h: qH,
        radius: template.questionBorderRadius,
        fillColorHex: template.questionBoxColor,
        fillRgba: hexToRgba(template.questionBoxColor, template.questionBoxOpacity),
        opacity: template.questionBoxOpacity,
        borderColor: template.questionBorderColor,
        borderWidth: template.questionBorderWidth,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
        shadowOffsetY: 10,
        drawFill: true,
        drawBorder: template.questionBorderWidth > 0,
        wingExtensions: boxStyle === 'millionaireHex' && !isWide,
      });
    }

    // Inside-Box Question Image (Backdrop or Framed Inside)
    if (activeStageImg && insideImage) {
      const revealBorderActive =
        isRevealed && (imgMode !== 'normal' || Boolean(revealSlideImg));
      if (insideImage.layout === 'backdrop') {
        ctx.save();
        traceBoxPath(ctx, -qW / 2, -qH / 2, qW, qH, template.questionBorderRadius, boxStyle);
        ctx.clip();
        const bgZoom = Math.max(0.5, Math.min(1.8, (slide.imageScale ?? 100) / 100));
        const zw = qW * bgZoom;
        const zh = qH * bgZoom;
        if (slideImg) {
          drawBlurredChallengeImage(
            ctx,
            slideImg,
            -zw / 2 + (slide.imageOffsetX ?? 0),
            -zh / 2 + (slide.imageOffsetY ?? 0),
            zw,
            zh,
            activeBlur,
            mysteryAlpha,
            fontStack,
            imgFit,
            imgMode,
            challengeRevealProg
          );
        }
        if (isRevealed && revealSlideImg && revealImgFade > 0.01) {
          ctx.save();
          ctx.globalAlpha *= revealImgFade;
          drawBlurredChallengeImage(
            ctx,
            revealSlideImg,
            -zw / 2 + (slide.imageOffsetX ?? 0),
            -zh / 2 + (slide.imageOffsetY ?? 0),
            zw,
            zh,
            0,
            0,
            fontStack,
            imgFit,
            'normal',
            1
          );
          ctx.restore();
        }
        ctx.fillStyle = isColorDark(template.questionBoxColor)
          ? 'rgba(8, 12, 22, 0.45)'
          : 'rgba(255, 255, 255, 0.42)';
        ctx.fillRect(-qW / 2, -qH / 2, qW, qH);
        ctx.restore();
      } else {
        ctx.save();
        traceBoxPath(ctx, -qW / 2, -qH / 2, qW, qH, template.questionBorderRadius, boxStyle);
        ctx.clip();

        ctx.save();
        drawRoundedRect(
          ctx,
          insideImage.x,
          insideImage.y,
          insideImage.w,
          insideImage.h,
          Math.min(imgRadius, Math.min(insideImage.w, insideImage.h) / 2)
        );
        ctx.clip();
        if (slideImg || (isRevealed && revealSlideImg && revealImgFade > 0.01)) {
          drawEnhancedStageImageFrame(
            ctx,
            template,
            slideImg,
            revealSlideImg,
            isRevealed,
            revealImgFade,
            revealElapsed,
            localTime,
            schedule.duration,
            insideImage.x,
            insideImage.y,
            insideImage.w,
            insideImage.h,
            activeBlur,
            mysteryAlpha,
            fontStack,
            imgFit,
            imgMode,
            challengeRevealProg
          );
        }
        if (slide.spotDiffTarget) {
          drawSpotDiffPinpointOverlay(
            ctx,
            insideImage.x,
            insideImage.y,
            insideImage.w,
            insideImage.h,
            slide.spotDiffTarget,
            isRevealed,
            revealElapsed,
            localTime,
            fontStack,
            template.correctColor || '#00B050'
          );
        }
        ctx.restore();

        drawRoundedRect(
          ctx,
          insideImage.x,
          insideImage.y,
          insideImage.w,
          insideImage.h,
          Math.min(imgRadius, Math.min(insideImage.w, insideImage.h) / 2)
        );
        ctx.strokeStyle = revealBorderActive
          ? template.correctColor || '#00B050'
          : hexToRgba(template.questionBorderColor || '#FFFFFF', 0.72);
        ctx.lineWidth = revealBorderActive ? 4 : 2.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    const qTxtCX = insideImage ? insideImage.textCenterX : 0;
    const qTxtCY = insideImage ? insideImage.textCenterY : 0;
    const qTxtMaxW = insideImage ? insideImage.textMaxW : qW - qPadX * 2;

    if (qHasMath) {
      if (enhanced) {
        drawSmartQuizText(
          ctx,
          qRawText,
          qTxtCX,
          qTxtCY + 2,
          qTxtMaxW,
          qFontSize,
          fontStack,
          800,
          'rgba(0,0,0,0.22)',
          3
        );
      }
      drawSmartQuizText(
        ctx,
        qRawText,
        qTxtCX,
        qTxtCY,
        qTxtMaxW,
        qFontSize,
        fontStack,
        800,
        template.questionTextColor,
        3
      );
    } else {
      ctx.font = `800 ${qFontSize}px ${fontStack}`;
      const qDir = resolveCanvasDirection(qRawText);
      ctx.direction = qDir;
      const qAlignRaw = template.questionTextAlign || 'center';
      const qAlign = qAlignRaw;
      ctx.textAlign = qAlign;
      ctx.textBaseline = 'middle';
      const qTextDrawX =
        qAlign === 'right'
          ? qTxtCX + qTxtMaxW / 2
          : qAlign === 'left'
            ? qTxtCX - qTxtMaxW / 2
            : qTxtCX;
      const startLineY = qTxtCY - ((qLines.length - 1) * qLineHeight) / 2;
      const qReadStart = tQuestionStart;
      const qReadEnd =
        tOptionStarts[0] > tQuestionStart + 0.25
          ? tOptionStarts[0]
          : Math.max(tQuestionStart + 0.6, tThinkingStart);
      const karaokeActive =
        Boolean(template.questionKaraokeHighlight) &&
        localTime >= qReadStart &&
        localTime < qReadEnd;

      if (karaokeActive) {
        const lineWordsList = qLines.map((ln) => ln.trim().split(/\s+/).filter(Boolean));
        const allWords = lineWordsList.flat();
        let activeWordGlobalIdx = -1;
        if (allWords.length > 0) {
          const readProg = clamp01((localTime - qReadStart) / Math.max(0.2, qReadEnd - qReadStart));
          const weights = allWords.map((w) => Math.max(2, w.length + 1));
          const totalWeight = weights.reduce((a, b) => a + b, 0);
          let acc = 0;
          const targetWeight = readProg * totalWeight;
          for (let wi = 0; wi < weights.length; wi++) {
            acc += weights[wi];
            if (targetWeight <= acc) {
              activeWordGlobalIdx = wi;
              break;
            }
          }
          if (activeWordGlobalIdx < 0) activeWordGlobalIdx = allWords.length - 1;
        }

        const karaokeColor = (template.questionKaraokeColor || '#FACC15').trim() || '#FACC15';
        const shadowTextColor = isColorDark(template.questionBoxColor)
          ? 'rgba(0,0,0,0.35)'
          : 'rgba(255,255,255,0.3)';
        const spaceW = Math.max(6, ctx.measureText(' ').width);
        let globalWordCursor = 0;

        qLines.forEach((line, idx) => {
          const words = lineWordsList[idx];
          const ly = startLineY + idx * qLineHeight;
          if (words.length === 0) {
            ctx.fillStyle = template.questionTextColor;
            ctx.fillText(line, qTextDrawX, ly);
            return;
          }
          const lineW = ctx.measureText(line).width;
          const wordWidths = words.map((w) => ctx.measureText(w).width);
          const totalWordsW = wordWidths.reduce((a, b) => a + b, 0);
          const gapW =
            words.length > 1
              ? Math.max(spaceW * 0.65, (lineW - totalWordsW) / (words.length - 1))
              : 0;
          const lineLeftX =
            qAlign === 'center'
              ? qTextDrawX - lineW / 2
              : qAlign === 'right'
                ? qTextDrawX - lineW
                : qTextDrawX;
          const lineRightX = lineLeftX + lineW;

          ctx.save();
          ctx.textAlign = qDir === 'rtl' ? 'right' : 'left';
          let cursorX = qDir === 'rtl' ? lineRightX : lineLeftX;
          for (let wi = 0; wi < words.length; wi++) {
            const wStr = words[wi];
            const wW = wordWidths[wi];
            const isSpokenActive = globalWordCursor === activeWordGlobalIdx;
            if (enhanced) {
              ctx.fillStyle = shadowTextColor;
              ctx.fillText(wStr, cursorX, ly + 2);
            }
            if (isSpokenActive) {
              ctx.save();
              ctx.shadowColor = karaokeColor;
              ctx.shadowBlur = 12;
              ctx.fillStyle = karaokeColor;
              ctx.fillText(wStr, cursorX, ly);
              const uX = qDir === 'rtl' ? cursorX - wW : cursorX;
              drawRoundedRect(ctx, uX, ly + qFontSize * 0.44, wW, Math.max(3, Math.round(qFontSize * 0.08)), 2);
              ctx.fill();
              ctx.restore();
            } else {
              ctx.fillStyle = template.questionTextColor;
              ctx.fillText(wStr, cursorX, ly);
            }
            cursorX += qDir === 'rtl' ? -(wW + gapW) : wW + gapW;
            globalWordCursor += 1;
          }
          ctx.restore();
        });
      } else {
        if (enhanced) {
          ctx.fillStyle = isColorDark(template.questionBoxColor)
            ? 'rgba(0,0,0,0.35)'
            : 'rgba(255,255,255,0.3)';
          qLines.forEach((line, idx) => {
            ctx.fillText(line, qTextDrawX, startLineY + idx * qLineHeight + 2);
          });
        }
        ctx.fillStyle = template.questionTextColor;
        qLines.forEach((line, idx) => {
          ctx.fillText(line, qTextDrawX, startLineY + idx * qLineHeight);
        });
      }
    }

    ctx.restore();
  }

  // 5. Layer 5: Options Grid / List / Viral Interactive Puzzle Renderers
  const isOddOneOut = slide.slideType === 'oddOneOut';
  const isEmojiPuzzle = slide.slideType === 'emojiPuzzle';
  const isHigherLower = slide.slideType === 'higherLower';
  const isElimination = slide.slideType === 'elimination';
  const isStroopTest = slide.slideType === 'stroopTest';
  const isMemoryFlash = slide.slideType === 'memoryFlash';
  const isWouldYouRather = slide.slideType === 'wouldYouRather';
  const isBracket = slide.slideType === 'bracket';
  const isWordCipher = slide.slideType === 'wordCipher';
  const isOpticalIllusion = slide.slideType === 'opticalIllusion';
  const isBarRace = slide.slideType === 'barRace';
  const isSilhouetteGuess = slide.slideType === 'silhouetteGuess';
  const isConnectionLink = slide.slideType === 'connectionLink';
  const isTeamBattle = slide.slideType === 'teamBattle';
  const optionCount = layoutOptions.items.length;
  const effectiveOptH = layoutOptions.optH;
  const isSuspending =
    localTime >= tSuspenseStart && localTime < tRevealStart && timing.suspenseDuration > 0;
  const revealAnim = isRevealed ? easeOutBack(clamp01(revealElapsed / 0.35)) : 0;
  const revealFade = isRevealed ? clamp01(revealElapsed / 0.25) : 0;

  const wrongColor = template.wrongColor || '#DC2626';
  const isRedWrongMode = template.revealStyle === 'redWrongGreenCorrect';
  let correctOriginX = layoutOptions.areaCenterX;
  let correctOriginY = layoutOptions.startPx + effectiveOptH;

  if (!template.hiddenLayers?.options) {
  if (isSilhouetteGuess && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const answerLabel = (slide.options?.[0] || '').trim() || 'الإجابة الصحيحة';
      const clueLabel = (slide.options?.[1] || '').trim() || 'خمّن من الشكل المظلّل!';

      correctOriginX = stageBox.centerX;
      correctOriginY = stageBox.centerY;

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 32,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.92),
        opacity: 0.92,
        borderColor: isRevealed ? template.correctColor : template.optionBorderColor || '#38bdf8',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity: isRevealed ? 0.45 : glowIntensity,
      });

      // Top clue tag
      const clueW = Math.min(stageW - 60, Math.max(260, clueLabel.length * 18 + 70));
      const clueY = -stageH / 2 + 38;
      drawRoundedRect(ctx, -clueW / 2, clueY - 20, clueW, 40, 20);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `800 ${isWide ? 21 : 23}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#BAE6FD';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`🔍 تلميح: ${clueLabel}`, 0, clueY + 1);

      // Center Mystery Silhouette Spotlight Area
      const boxTop = clueY + 32;
      const ansH = Math.min(isWide ? 78 : 96, stageH * 0.24);
      const boxBottom = stageH / 2 - ansH - 36;
      const availH = Math.max(96, boxBottom - boxTop);
      const availW = stageW - 80;
      const imgCenterY = boxTop + availH / 2;

      const glowRad = ctx.createRadialGradient(0, imgCenterY, 12, 0, imgCenterY, Math.min(availW, availH) * 0.65);
      glowRad.addColorStop(0, isRevealed ? hexToRgba(template.correctColor, 0.45) : 'rgba(56, 189, 248, 0.35)');
      glowRad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = glowRad;
      ctx.beginPath();
      ctx.arc(0, imgCenterY, Math.min(availW, availH) * 0.65, 0, Math.PI * 2);
      ctx.fill();

      if (rawSlideImg && rawSlideImg.naturalWidth > 0) {
        const aspect = rawSlideImg.naturalWidth / Math.max(1, rawSlideImg.naturalHeight);
        let drawH = availH * 0.92;
        let drawW = drawH * aspect;
        if (drawW > availW * 0.92) {
          drawW = availW * 0.92;
          drawH = drawW / Math.max(0.1, aspect);
        }
        const revealPop = isRevealed ? 1 + 0.06 * clamp01(revealAnim) : 1;
        ctx.save();
        ctx.translate(0, imgCenterY);
        ctx.scale(revealPop, revealPop);
        if (!isRevealed) {
          let drewSilhouette = false;
          if (typeof document !== 'undefined') {
            try {
              const silCanvas = document.createElement('canvas');
              silCanvas.width = Math.max(32, Math.round(drawW));
              silCanvas.height = Math.max(32, Math.round(drawH));
              const sCtx = silCanvas.getContext('2d');
              if (sCtx) {
                sCtx.drawImage(rawSlideImg, 0, 0, silCanvas.width, silCanvas.height);
                sCtx.globalCompositeOperation = 'source-in';
                sCtx.fillStyle = '#020617';
                sCtx.fillRect(0, 0, silCanvas.width, silCanvas.height);
                ctx.shadowColor = 'rgba(56, 189, 248, 0.95)';
                ctx.shadowBlur = 18;
                ctx.drawImage(silCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
                drewSilhouette = true;
              }
            } catch {
              drewSilhouette = false;
            }
          }
          if (!drewSilhouette) {
            ctx.drawImage(rawSlideImg, -drawW / 2, -drawH / 2, drawW, drawH);
            ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
            ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
          }
        } else {
          ctx.shadowColor = hexToRgba(template.correctColor, 0.7);
          ctx.shadowBlur = 22;
          ctx.drawImage(rawSlideImg, -drawW / 2, -drawH / 2, drawW, drawH);
        }
        ctx.restore();
      } else {
        // Crisp fallback vector mystery emblem when image hasn't been uploaded yet
        const pulse = isRevealed ? 1 + 0.08 * clamp01(revealAnim) : 1 + 0.04 * Math.sin(localTime * 4);
        ctx.save();
        ctx.translate(0, imgCenterY);
        ctx.scale(pulse, pulse);
        ctx.font = `900 ${Math.round(availH * 0.62)}px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isRevealed ? '#4ADE80' : '#020617';
        ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#38BDF8';
        ctx.lineWidth = 4;
        const sym = isRevealed ? '✨' : '؟';
        ctx.strokeText(sym, 0, 4);
        ctx.fillText(sym, 0, 4);
        ctx.restore();
      }

      // Bottom Answer Pill
      const ansW = stageW - 68;
      const ansY = stageH / 2 - ansH / 2 - 20;
      drawRoundedRect(ctx, -ansW / 2, ansY - ansH / 2, ansW, ansH, 22);
      ctx.fillStyle = isRevealed ? template.correctColor : 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#38BDF8';
      ctx.lineWidth = isRevealed ? 4 : 2.5;
      ctx.stroke();

      ctx.font = `900 ${isWide ? 32 : 38}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(answerLabel);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isRevealed ? '#FFFFFF' : '#BAE6FD';
      ctx.fillText(
        isRevealed
          ? `✓ ${answerLabel}`
          : isCliffhangerSlide && rawRevealed
            ? '❓ اكتب الحل بالتعليقات'
            : '👤 من صاحب هذا الظل؟',
        0,
        ansY + 2
      );

      ctx.restore();
    }
  } else if (isConnectionLink && layoutOptions.items.length >= 4) {
    // 4-Clue Hub linking to a hidden central connection answer
    const cards = layoutOptions.items.slice(0, 4);
    const hubX = cards.reduce((acc, c) => acc + c.centerX, 0) / 4;
    const hubY = cards.reduce((acc, c) => acc + c.centerY, 0) / 4;
    const linkAnswer = (slide.explanationText || '').trim() || 'الرابط المشترك!';

    correctOriginX = hubX;
    correctOriginY = hubY;

    // Connecting glowing laser lines from cards to hub
    ctx.save();
    const bridgeColor = isRevealed ? '#4ADE80' : isSuspending ? '#FACC15' : '#38BDF8';
    ctx.strokeStyle = hexToRgba(bridgeColor, isRevealed ? 0.92 : 0.55);
    ctx.lineWidth = isRevealed ? 5 : 3.5;
    cards.forEach((c, ci) => {
      const optProg = clamp01((localTime - (tOptionStarts[ci] ?? 0)) / animDuration);
      if (optProg <= 0) return;
      ctx.beginPath();
      ctx.moveTo(c.centerX, c.centerY);
      ctx.lineTo(
        c.centerX + (hubX - c.centerX) * optProg,
        c.centerY + (hubY - c.centerY) * optProg
      );
      ctx.stroke();
    });
    ctx.restore();

    // Draw the 4 clue cards
    cards.forEach((c, ci) => {
      const optProg = clamp01((localTime - (tOptionStarts[ci] ?? 0)) / animDuration);
      if (optProg <= 0) return;
      const tr = computeAnimTransform(optProg, template.optionAnim);
      const clueTxt = (slide.options?.[ci] || '').trim() || `دليل ${ci + 1}`;
      ctx.save();
      ctx.globalAlpha *= tr.opacity;
      ctx.translate(c.centerX + tr.offsetX, c.centerY + tr.offsetY);
      ctx.scale(tr.scale, tr.scale);
      drawStyledBoxContainer(ctx, {
        x: -c.boxW / 2,
        y: -c.boxH / 2,
        w: c.boxW,
        h: c.boxH,
        radius: template.optionBorderRadius,
        fillColorHex: template.optionBoxColor,
        fillRgba: hexToRgba(template.optionBoxColor, Math.max(0.88, template.optionBoxOpacity)),
        opacity: Math.max(0.88, template.optionBoxOpacity),
        borderColor: isRevealed ? template.correctColor : template.optionBorderColor || '#38bdf8',
        borderWidth: isRevealed ? 4 : 3,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      let fSz = isWide ? 28 : 32;
      ctx.font = `800 ${fSz}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(clueTxt);
      let lines = wrapArabicText(ctx, clueTxt, c.boxW - 36).slice(0, 3);
      while (fSz > 18 && lines.length > 2) {
        fSz -= 2;
        ctx.font = `800 ${fSz}px ${fontStack}`;
        lines = wrapArabicText(ctx, clueTxt, c.boxW - 36).slice(0, 3);
      }
      ctx.fillStyle = template.optionTextColor || '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lh = fSz + 8;
      const sy = -((lines.length - 1) * lh) / 2;
      lines.forEach((ln, li) => ctx.fillText(ln, 0, sy + li * lh));
      ctx.restore();
    });

    // Central Link Hub Node
    const hubW = isRevealed ? Math.min(layoutOptions.totalW * 0.72, 540) : isWide ? 168 : 196;
    const hubH = isWide ? 66 : 74;
    const hubScale = isRevealed ? 1 + 0.06 * clamp01(revealAnim) : 1 + 0.03 * Math.sin(localTime * 4.5);
    ctx.save();
    ctx.translate(hubX, hubY);
    ctx.scale(hubScale, hubScale);
    drawRoundedRect(ctx, -hubW / 2, -hubH / 2, hubW, hubH, hubH / 2);
    ctx.fillStyle = isRevealed ? template.correctColor : '#0F172A';
    ctx.fill();
    ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#FACC15';
    ctx.lineWidth = isRevealed ? 4 : 3;
    ctx.stroke();

    const hubText = isRevealed ? `🔗 ${linkAnswer}` : '🔗 ما الرابط؟';
    let hubFont = isWide ? 24 : 26;
    ctx.font = `900 ${hubFont}px ${fontStack}`;
    ctx.direction = resolveCanvasDirection(hubText);
    while (hubFont > 17 && ctx.measureText(hubText).width > hubW - 32) {
      hubFont -= 2;
      ctx.font = `900 ${hubFont}px ${fontStack}`;
    }
    ctx.fillStyle = isRevealed ? '#FFFFFF' : '#FEF08A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hubText, 0, 2);
    ctx.restore();
  } else if (isTeamBattle && layoutOptions.items.length >= 2) {
    const redCard = layoutOptions.items[0];
    const blueCard = layoutOptions.items[1];
    const redChoice = (slide.options?.[0] || '').trim() || 'إجابة الفريق الأحمر';
    const blueChoice = (slide.options?.[1] || '').trim() || 'إجابة الفريق الأزرق';
    const redTeamName = (slide.options?.[2] || '').trim() || 'الفريق الأحمر 🟥';
    const blueTeamName = (slide.options?.[3] || '').trim() || 'الفريق الأزرق 🟦';
    const winnerIdx = (slide.correctIndex ?? 0) === 1 ? 1 : 0;

    let redPts = 0;
    let bluePts = 0;
    for (let pi = 0; pi < slideIndex; pi++) {
      const ps = slides[pi];
      if (ps?.slideType === 'teamBattle') {
        if ((ps.correctIndex ?? 0) === 1) bluePts++;
        else redPts++;
      }
    }
    if (isRevealed) {
      if (winnerIdx === 0) redPts++;
      else bluePts++;
    }

    for (let side = 0; side < 2; side++) {
      const card = side === 0 ? redCard : blueCard;
      const optProg = clamp01((localTime - tOptionStarts[side]) / animDuration);
      if (optProg <= 0) continue;

      const tr = computeAnimTransform(optProg, template.optionAnim);
      const isWinner = isRevealed && side === winnerIdx;
      const teamBaseHex = side === 0 ? '#DC2626' : '#2563EB';
      const teamTitle = side === 0 ? redTeamName : blueTeamName;
      const choiceText = side === 0 ? redChoice : blueChoice;

      if (side === winnerIdx) {
        correctOriginX = card.centerX;
        correctOriginY = card.centerY;
      }

      ctx.save();
      ctx.globalAlpha *= tr.opacity * (isRevealed && !isWinner ? 0.58 : 1);
      ctx.translate(card.centerX + tr.offsetX, card.centerY + tr.offsetY);
      ctx.scale(tr.scale * (isWinner ? 1 + 0.05 * clamp01(revealAnim) : 1), tr.scale * (isWinner ? 1 + 0.05 * clamp01(revealAnim) : 1));

      drawStyledBoxContainer(ctx, {
        x: -card.boxW / 2,
        y: -card.boxH / 2,
        w: card.boxW,
        h: card.boxH,
        radius: template.optionBorderRadius,
        fillColorHex: isWinner ? template.correctColor : teamBaseHex,
        fillRgba: hexToRgba(isWinner ? template.correctColor : teamBaseHex, 0.92),
        opacity: 0.92,
        borderColor: isWinner ? '#FACC15' : '#FFFFFF',
        borderWidth: isWinner ? 5 : 3,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity: isWinner ? 0.55 : glowIntensity,
      });

      // Team Header Strip
      const tagW = Math.min(card.boxW - 24, 240);
      drawRoundedRect(ctx, -tagW / 2, -card.boxH / 2 + 16, tagW, 40, 14);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
      ctx.fill();
      ctx.font = `900 ${isWide ? 20 : 22}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = isWinner ? '#FACC15' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isWinner ? `👑 ${teamTitle}` : teamTitle, 0, -card.boxH / 2 + 37);

      let cFont = isWide ? 29 : 34;
      ctx.font = `800 ${cFont}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(choiceText);
      let cLines = wrapArabicText(ctx, choiceText, card.boxW - 36).slice(0, 3);
      while (cFont > 20 && cLines.length > 3) {
        cFont -= 2;
        ctx.font = `800 ${cFont}px ${fontStack}`;
        cLines = wrapArabicText(ctx, choiceText, card.boxW - 36);
      }
      ctx.fillStyle = '#FFFFFF';
      const clh = cFont + 10;
      const csy = 16 - ((cLines.length - 1) * clh) / 2;
      cLines.forEach((ln, li) => ctx.fillText(ln, 0, csy + li * clh));
      ctx.restore();
    }

    // Center Score Ticker Pill (🟥 X — Y 🟦) + VS
    const vsProg = clamp01((localTime - tOptionStarts[1]) / animDuration);
    if (vsProg > 0) {
      const mx = (redCard.centerX + blueCard.centerX) / 2;
      const my = (redCard.centerY + blueCard.centerY) / 2;
      ctx.save();
      ctx.globalAlpha *= vsProg;
      ctx.translate(mx, my);
      ctx.scale(easeOutBack(vsProg), easeOutBack(vsProg));
      ctx.beginPath();
      ctx.arc(0, 0, isWide ? 34 : 38, 0, Math.PI * 2);
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.direction = 'ltr';
      ctx.font = `900 ${isWide ? 22 : 24}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${redPts}-${bluePts}`, 0, 1);
      ctx.restore();
    }
  } else if (isOddOneOut && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const cols = isWide ? 6 : 4;
      const rows = isWide ? 4 : 6;
      const totalTiles = cols * rows;
      const normalEmoji = (slide.options?.[0] || '').trim() || '🍏';
      const oddEmoji = (slide.options?.[1] || '').trim() || '🍐';
      const hintTag = (slide.options?.[2] || '').trim();

      // Deterministic intruder slot derived from slide identity + odd symbol
      let seedHash = 0;
      const seedStr = `${slide.id || ''}:${slide.question || ''}:${oddEmoji}`;
      for (let c = 0; c < seedStr.length; c++) {
        seedHash = (seedHash * 31 + seedStr.charCodeAt(c)) >>> 0;
      }
      const intruderIdx = (seedHash % (totalTiles - 2)) + 1;

      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 30,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.88),
        opacity: 0.88,
        borderColor: isRevealed ? template.correctColor : template.optionBorderColor || '#38bdf8',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      const pad = 22;
      const topHintH = hintTag ? 46 : 0;
      if (hintTag) {
        ctx.font = `800 ${isWide ? 22 : 24}px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = template.optionTextColor || '#F8FAFC';
        ctx.fillText(hintTag, 0, -stageH / 2 + 28);
      }

      const gridW = stageW - pad * 2;
      const gridH = stageH - pad * 2 - topHintH;
      const cellW = gridW / cols;
      const cellH = gridH / rows;
      const tileR = Math.min(cellW, cellH) * 0.42;
      const emojiSize = Math.round(Math.min(cellW, cellH) * 0.62);

      for (let t = 0; t < totalTiles; t++) {
        const col = t % cols;
        const row = Math.floor(t / cols);
        const tx = -gridW / 2 + col * cellW + cellW / 2;
        const ty = -stageH / 2 + pad + topHintH + row * cellH + cellH / 2;
        const isIntruder = t === intruderIdx;

        if (isIntruder) {
          correctOriginX = stageBox.centerX + tx;
          correctOriginY = stageBox.centerY + ty;
        }

        const waveOffset = Math.sin(localTime * 3.2 + t * 0.65) * 2.5;
        let tileScale = 1;
        let tileAlpha = 1;
        if (isRevealed) {
          if (isIntruder) {
            tileScale = 1 + 0.28 * clamp01(revealAnim);
          } else {
            tileAlpha = 1 - 0.62 * revealFade;
            tileScale = 0.92;
          }
        }

        ctx.save();
        ctx.globalAlpha *= tileAlpha;
        ctx.translate(tx, ty + (isRevealed && isIntruder ? 0 : waveOffset));
        ctx.scale(tileScale, tileScale);

        drawRoundedRect(ctx, -tileR, -tileR, tileR * 2, tileR * 2, Math.min(18, tileR * 0.38));
        ctx.fillStyle =
          isRevealed && isIntruder
            ? hexToRgba(template.correctColor, 0.34)
            : darkBg
              ? 'rgba(255,255,255,0.06)'
              : 'rgba(15,23,42,0.06)';
        ctx.fill();

        if (isRevealed && isIntruder) {
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 5;
          ctx.shadowColor = '#FACC15';
          ctx.shadowBlur = 18;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        ctx.font = `700 ${emojiSize}px 'Noto Color Emoji', 'Apple Color Emoji', ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = template.optionTextColor || '#FFFFFF';
        ctx.fillText(isIntruder ? oddEmoji : normalEmoji, 0, 2);
        ctx.restore();
      }
      ctx.restore();
    }
  } else if (isEmojiPuzzle && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const rawEmojiSeq = (slide.options?.[0] || '').trim() || '👑🦁🌍';
      const categoryClue = (slide.options?.[1] || '').trim() || 'خمّن الإجابة الصحيحة';
      const secretAnswer = (slide.options?.[2] || '').trim() || 'الإجابة';

      // Extract clean grapheme tokens cleanly (whitespace-separated or grapheme-cluster split)
      let emojiTokens = rawEmojiSeq.includes(' ')
        ? rawEmojiSeq.split(/\s+/).filter(Boolean)
        : Array.from(rawEmojiSeq.replace(/\s+/g, '')).filter((ch) => ch !== '\uFE0F' && ch !== '\u200D');
      if (emojiTokens.length === 0) emojiTokens = [rawEmojiSeq];
      emojiTokens = emojiTokens.slice(0, 5);

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 32,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.88),
        opacity: 0.88,
        borderColor: isRevealed ? template.correctColor : template.optionBorderColor || '#f59e0b',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      // Category clue badge at top
      const clueW = Math.min(stageW - 60, Math.max(260, categoryClue.length * 19 + 72));
      const clueY = -stageH / 2 + 44;
      drawRoundedRect(ctx, -clueW / 2, clueY - 22, clueW, 44, 22);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.2)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = `800 ${isWide ? 22 : 25}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#FEF08A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`💡 تلميح: ${categoryClue}`, 0, clueY + 1);

      // Bouncing Emoji Cards across center row
      const tileCount = emojiTokens.length;
      const tileGap = isWide ? 20 : 18;
      const tileSize = Math.min(isWide ? 132 : 165, (stageW - 68 - tileGap * (tileCount - 1)) / tileCount);
      const totalRowW = tileCount * tileSize + (tileCount - 1) * tileGap;
      const cardsY = -stageH * 0.08;

      emojiTokens.forEach((tok, ti) => {
        const tx = -totalRowW / 2 + ti * (tileSize + tileGap) + tileSize / 2;
        const bob = Math.sin(localTime * 3.4 + ti * 0.9) * 7;
        ctx.save();
        ctx.translate(tx, cardsY + bob);
        drawRoundedRect(ctx, -tileSize / 2, -tileSize / 2, tileSize, tileSize, 24);
        ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.font = `700 ${Math.round(tileSize * 0.56)}px 'Noto Color Emoji', 'Apple Color Emoji', ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(tok, 0, 4);
        ctx.restore();
      });

      // Bottom Mystery / Revealed Answer Banner
      const ansW = stageW - 68;
      const ansH = Math.min(isWide ? 96 : 122, stageH * 0.28);
      const ansCenterY = stageH / 2 - ansH / 2 - 24;
      correctOriginX = stageBox.centerX;
      correctOriginY = stageBox.centerY + ansCenterY;

      const ansScale = isRevealed ? 1 + 0.04 * clamp01(revealAnim) : 1 + 0.025 * Math.sin(localTime * 4);
      ctx.save();
      ctx.translate(0, ansCenterY);
      ctx.scale(ansScale, ansScale);

      drawRoundedRect(ctx, -ansW / 2, -ansH / 2, ansW, ansH, 24);
      ctx.fillStyle = isRevealed
        ? template.correctColor
        : isSuspending
          ? 'rgba(245, 158, 11, 0.25)'
          : 'rgba(15, 23, 42, 0.72)';
      ctx.fill();
      ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#FACC15';
      ctx.lineWidth = isRevealed ? 4 : 3;
      ctx.stroke();

      ctx.font = `900 ${isWide ? 36 : 42}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isRevealed ? '#FFFFFF' : '#FEF08A';
      ctx.fillText(
        isRevealed
          ? `✓ ${secretAnswer}`
          : isCliffhangerSlide && rawRevealed
            ? '❓ اكتب الحل بالتعليقات'
            : '؟؟؟ ما الحل ؟؟؟',
        0,
        2
      );
      ctx.restore();
      ctx.restore();
    }
  } else if (isStroopTest && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const wordText = (slide.options?.[0] || '').trim() || 'أزرق';
      const inkName = (slide.options?.[1] || '').trim() || 'أحمر';
      const revealBanner = (slide.options?.[2] || '').trim() || `اللون الحقيقي: ${inkName}`;

      const colorMap: Record<string, string> = {
        أحمر: '#EF4444',
        أزرق: '#38BDF8',
        أخضر: '#22C55E',
        أصفر: '#FACC15',
        بنفسجي: '#A855F7',
        برتقالي: '#F97316',
        وردي: '#EC4899',
        أبيض: '#F8FAFC',
        سماوي: '#06B6D4',
      };
      const matchedKey = Object.keys(colorMap).find((k) => inkName.includes(k));
      const inkHex = matchedKey ? colorMap[matchedKey] : '#EF4444';

      correctOriginX = stageBox.centerX;
      correctOriginY = stageBox.centerY;

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 32,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.92),
        opacity: 0.92,
        borderColor: isRevealed ? inkHex : template.optionBorderColor || '#f43f5e',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      // Top Rule Tag
      const topTagW = Math.min(stageW - 60, 460);
      drawRoundedRect(ctx, -topTagW / 2, -stageH / 2 + 24, topTagW, 44, 22);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `800 ${isWide ? 21 : 23}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#FECDD3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🧠 انطق لون الحبر — لا تقرأ الكلمة!', 0, -stageH / 2 + 47);

      // Center Giant Conflicting Color Word
      const pulse = 1 + 0.035 * Math.sin(localTime * 5.2);
      ctx.save();
      ctx.translate(0, -16);
      ctx.scale(pulse, pulse);
      const wordFontSize = isWide ? 112 : 136;
      ctx.font = `900 ${wordFontSize}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.strokeText(wordText, 0, 0);
      ctx.shadowColor = hexToRgba(inkHex, 0.65);
      ctx.shadowBlur = 24;
      ctx.fillStyle = inkHex;
      ctx.fillText(wordText, 0, 0);
      ctx.restore();

      // Bottom Answer Banner
      const ansW = stageW - 68;
      const ansH = Math.min(isWide ? 90 : 112, stageH * 0.24);
      const ansY = stageH / 2 - ansH / 2 - 22;
      drawRoundedRect(ctx, -ansW / 2, ansY - ansH / 2, ansW, ansH, 22);
      ctx.fillStyle = isRevealed ? inkHex : 'rgba(15, 23, 42, 0.76)';
      ctx.fill();
      ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#FACC15';
      ctx.lineWidth = isRevealed ? 4 : 2.5;
      ctx.stroke();

      ctx.font = `900 ${isWide ? 32 : 36}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = isRevealed ? (inkHex === '#FACC15' || inkHex === '#F8FAFC' ? '#0F172A' : '#FFFFFF') : '#FEF08A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isRevealed ? `✓ ${revealBanner}` : '⏳ ما لون الحبر الحقيقي؟',
        0,
        ansY + 2
      );

      ctx.restore();
    }
  } else if (isMemoryFlash && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const rawGrid = (slide.options?.[0] || '').trim().split(/\s+/).filter(Boolean);
      const fallbackGrid = ['🍎', '🚀', '⚽', '💎', '🔥', '👑', '🎧', '⚡', '🌙'];
      const cells = Array.from({ length: 9 }, (_, i) => rawGrid[i] || fallbackGrid[i]);
      const targetEmoji = (slide.options?.[1] || '').trim() || cells[4];
      const parsedCellNum = parseInt((slide.options?.[2] || '').trim(), 10);
      const targetIdx =
        !Number.isNaN(parsedCellNum) && parsedCellNum >= 1 && parsedCellNum <= 9
          ? parsedCellNum - 1
          : Math.max(0, cells.indexOf(targetEmoji));

      const thinkElapsed = Math.max(0, localTime - tThinkingStart);
      const thinkDur = Math.max(0.5, schedule.thinkingDuration || timing.thinkingDuration || 4);
      const thinkProg = localTime >= tThinkingStart ? clamp01(thinkElapsed / thinkDur) : 0;
      const isMemorizePhase = !isRevealed && thinkProg < 0.45;
      const memLeft = Math.max(1, Math.ceil((0.45 - thinkProg) * thinkDur));

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 30,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.9),
        opacity: 0.9,
        borderColor: isRevealed ? template.correctColor : isMemorizePhase ? '#38BDF8' : '#FACC15',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      // Top phase banner
      const statusText = isRevealed
        ? `✓ ${targetEmoji} في المربع رقم ${targetIdx + 1}`
        : isMemorizePhase
          ? `👀 احفظ الأماكن خلال ${memLeft}ث!`
          : `❓ في أي رقم كان (${targetEmoji})؟`;
      ctx.font = `900 ${isWide ? 24 : 28}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isRevealed ? '#86EFAC' : isMemorizePhase ? '#7DD3FC' : '#FEF08A';
      ctx.fillText(statusText, 0, -stageH / 2 + 32);

      drawMemoryMemorizeProgressBar(
        ctx,
        stageW,
        -stageH / 2 + 52,
        thinkProg,
        isMemorizePhase,
        isRevealed
      );

      const gridPadX = 28;
      const gridTop = -stageH / 2 + 68;
      const gridW = stageW - gridPadX * 2;
      const gridH = stageH - 86;
      const cellGap = 14;
      const cellW = (gridW - cellGap * 2) / 3;
      const cellH = (gridH - cellGap * 2) / 3;

      for (let c = 0; c < 9; c++) {
        const col = c % 3;
        const row = Math.floor(c / 3);
        const cx = -gridW / 2 + col * (cellW + cellGap) + cellW / 2;
        const cy = gridTop + row * (cellH + cellGap) + cellH / 2;
        const isWin = isRevealed && c === targetIdx;

        if (isWin) {
          correctOriginX = stageBox.centerX + cx;
          correctOriginY = stageBox.centerY + cy;
        }

        ctx.save();
        ctx.translate(cx, cy);
        if (isWin) {
          const s = 1 + 0.08 * clamp01(revealAnim);
          ctx.scale(s, s);
        }

        drawRoundedRect(ctx, -cellW / 2, -cellH / 2, cellW, cellH, 20);
        ctx.fillStyle = isWin
          ? hexToRgba(template.correctColor, 0.36)
          : isMemorizePhase
            ? 'rgba(255,255,255,0.09)'
            : 'rgba(15, 23, 42, 0.85)';
        ctx.fill();
        ctx.strokeStyle = isWin ? '#FACC15' : isMemorizePhase ? 'rgba(56,189,248,0.45)' : 'rgba(250,204,21,0.4)';
        ctx.lineWidth = isWin ? 4.5 : 2;
        ctx.stroke();

        // Corner number tag
        ctx.direction = 'ltr';
        ctx.font = `800 ${isWide ? 16 : 18}px 'JetBrains Mono', ${fontStack}`;
        ctx.fillStyle = isWin ? '#FEF08A' : 'rgba(255,255,255,0.55)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`#${c + 1}`, -cellW / 2 + 12, -cellH / 2 + 8);

        if (isMemorizePhase || isRevealed) {
          ctx.save();
          ctx.globalAlpha *= isRevealed && !isWin ? 0.38 : 1;
          ctx.font = `700 ${Math.round(Math.min(cellW, cellH) * 0.56)}px 'Noto Color Emoji', 'Apple Color Emoji', ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(cells[c], 0, 4);
          ctx.restore();
        } else {
          ctx.font = `900 ${Math.round(Math.min(cellW, cellH) * 0.42)}px 'JetBrains Mono', ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#FACC15';
          ctx.fillText(`${c + 1}`, 0, 2);
        }

        ctx.restore();
      }
      ctx.restore();
    }
  } else if (isWordCipher && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const secretWord = (slide.options?.[0] || '').trim() || 'الرياض';
      const hint1 = (slide.options?.[1] || '').trim() || 'عاصمة عربية شهيرة';
      const hint2 = (slide.options?.[2] || '').trim();
      const chars = Array.from(secretWord.replace(/\s+/g, '')).slice(0, 9);
      const thinkDur = Math.max(0.5, schedule.thinkingDuration || timing.thinkingDuration || 4);
      const thinkProg = localTime >= tThinkingStart ? clamp01((localTime - tThinkingStart) / thinkDur) : 0;
      const showFirstHintLetter = thinkProg >= 0.30;
      const showSecondHintLetter = chars.length >= 4 && thinkProg >= 0.65;

      correctOriginX = stageBox.centerX;
      correctOriginY = stageBox.centerY;

      if (slide.cipherVisualMode === 'opticalGrid') {
        ctx.save();
        ctx.globalAlpha *= easeOutCubic(enterProg);
        drawOpticalCamouflageWordStage({
          ctx,
          centerX: stageBox.centerX,
          centerY: stageBox.centerY,
          stageW,
          stageH,
          isWide,
          slide,
          template,
          isRevealed,
          revealAnim,
          localTime,
          thinkProg,
          fontStack,
        });
        ctx.restore();
      } else {
      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawStyledBoxContainer(ctx, {
        x: -stageW / 2,
        y: -stageH / 2,
        w: stageW,
        h: stageH,
        radius: 32,
        fillColorHex: template.optionBoxColor || '#0f172a',
        fillRgba: hexToRgba(template.optionBoxColor || '#0f172a', 0.9),
        opacity: 0.9,
        borderColor: isRevealed ? template.correctColor : template.optionBorderColor || '#a855f7',
        borderWidth: 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity,
      });

      // Clue pills
      const clueW = Math.min(stageW - 60, Math.max(280, hint1.length * 19 + 80));
      drawRoundedRect(ctx, -clueW / 2, -stageH / 2 + 28, clueW, 46, 23);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `800 ${isWide ? 22 : 25}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#E9D5FF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`🔍 تلميح: ${hint1}`, 0, -stageH / 2 + 52);

      if (hint2) {
        ctx.font = `700 ${isWide ? 19 : 22}px ${fontStack}`;
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(hint2, 0, -stageH / 2 + 96);
      }

      // RTL Letter Tiles (index 0 on right, last index on left)
      const n = Math.max(1, chars.length);
      const tileGap = isWide ? 14 : 12;
      const tileW = Math.min(isWide ? 86 : 96, (stageW - 68 - tileGap * (n - 1)) / n);
      const tileH = Math.min(isWide ? 100 : 118, tileW * 1.18);
      const totalRowW = n * tileW + (n - 1) * tileGap;
      const rowY = hint2 ? 6 : -10;

      for (let ci = 0; ci < n; ci++) {
        // Right-to-left placement
        const rtlPos = n - 1 - ci;
        const tx = -totalRowW / 2 + rtlPos * (tileW + tileGap) + tileW / 2;
        const isLetterOpen =
          isRevealed ||
          (ci === 0 && showFirstHintLetter) ||
          (ci === n - 1 && showSecondHintLetter);

        ctx.save();
        ctx.translate(tx, rowY);
        drawRoundedRect(ctx, -tileW / 2, -tileH / 2, tileW, tileH, 16);
        ctx.fillStyle = isRevealed
          ? hexToRgba(template.correctColor, 0.35)
          : isLetterOpen
            ? 'rgba(250, 204, 21, 0.22)'
            : 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.strokeStyle = isRevealed ? '#4ADE80' : isLetterOpen ? '#FACC15' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = isRevealed || isLetterOpen ? 3 : 2;
        ctx.stroke();

        ctx.font = `900 ${Math.round(tileW * 0.56)}px ${fontStack}`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isRevealed ? '#FFFFFF' : isLetterOpen ? '#FEF08A' : 'rgba(255,255,255,0.4)';
        ctx.fillText(isLetterOpen ? chars[ci] : '؟', 0, 3);
        ctx.restore();
      }

      // Bottom Banner
      const ansW = stageW - 68;
      const ansH = Math.min(isWide ? 84 : 104, stageH * 0.24);
      const ansY = stageH / 2 - ansH / 2 - 22;
      drawRoundedRect(ctx, -ansW / 2, ansY - ansH / 2, ansW, ansH, 22);
      ctx.fillStyle = isRevealed ? template.correctColor : 'rgba(15, 23, 42, 0.72)';
      ctx.fill();
      ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#A855F7';
      ctx.lineWidth = isRevealed ? 4 : 2.5;
      ctx.stroke();

      ctx.font = `900 ${isWide ? 34 : 38}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = isRevealed ? '#FFFFFF' : '#E9D5FF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isRevealed ? `✓ الكلمة: ${secretWord}` : `${n} حروف — خمّن الكلمة!`,
        0,
        ansY + 2
      );

      ctx.restore();
      }
    }
  } else if (isOpticalIllusion && layoutOptions.items[0]) {
    const stageBox = layoutOptions.items[0];
    const enterProg = clamp01((localTime - tOptionStarts[0]) / animDuration);
    if (enterProg > 0) {
      const stageW = stageBox.boxW;
      const stageH = stageBox.boxH;
      const focusPrompt = (slide.options?.[0] || '').trim() || 'حدّق في النقطة (+) في المركز 5 ثوانٍ!';
      const revealTruth = (slide.options?.[1] || '').trim() || 'الدوائر ثابتة تماماً — عقلك خدعك!';
      const illusionMode = (slide.options?.[2] || '').trim() || 'spiral';

      correctOriginX = stageBox.centerX;
      correctOriginY = stageBox.centerY;

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(enterProg);
      ctx.translate(stageBox.centerX, stageBox.centerY);

      drawRoundedRect(ctx, -stageW / 2, -stageH / 2, stageW, stageH, 32);
      ctx.fillStyle = '#030712';
      ctx.fill();
      ctx.strokeStyle = isRevealed ? template.correctColor : '#38BDF8';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.save();
      drawRoundedRect(ctx, -stageW / 2 + 4, -stageH / 2 + 4, stageW - 8, stageH - 8, 28);
      ctx.clip();

      const maxR = Math.min(stageW, stageH) * 0.45;
      if (illusionMode === 'movingDots') {
        // Rotating hypnotic peripheral ring dots
        const rings = 3;
        for (let r = 1; r <= rings; r++) {
          const rad = (maxR * r) / rings;
          const count = 8 + r * 4;
          const dir = r % 2 === 0 ? 1 : -1;
          for (let k = 0; k < count; k++) {
            const ang = (k / count) * Math.PI * 2 + localTime * 0.7 * dir;
            const dx = Math.cos(ang) * rad;
            const dy = Math.sin(ang) * rad;
            ctx.beginPath();
            ctx.arc(dx, dy, 10 + r * 2, 0, Math.PI * 2);
            ctx.fillStyle = k % 2 === 0 ? '#38BDF8' : '#FACC15';
            ctx.fill();
          }
        }
      } else if (illusionMode === 'breathingRings') {
        for (let ring = 9; ring >= 1; ring--) {
          const phase = ((localTime * 0.8 + ring * 0.12) % 1);
          const rad = Math.max(18, phase * maxR * 1.15);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.strokeStyle = ring % 2 === 0 ? '#22D3EE' : '#F43F5E';
          ctx.lineWidth = 10;
          ctx.stroke();
        }
      } else {
        // High-contrast hypnotizing spinning Archimedes spiral
        ctx.save();
        ctx.rotate(localTime * 2.4);
        const arms = 6;
        for (let a = 0; a < arms; a++) {
          ctx.beginPath();
          const baseAng = (a / arms) * Math.PI * 2;
          for (let s = 0; s <= 46; s++) {
            const frac = s / 46;
            const r = frac * maxR * 1.25;
            const theta = baseAng + frac * Math.PI * 3.5;
            const px = Math.cos(theta) * r;
            const py = Math.sin(theta) * r;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = a % 2 === 0 ? '#F8FAFC' : '#38BDF8';
          ctx.lineWidth = 11;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // Center Fixation Target (+)
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.font = `900 32px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = '#FACC15';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', 0, 2);

      // Top Prompt Pill
      const pW = stageW - 56;
      drawRoundedRect(ctx, -pW / 2, -stageH / 2 + 18, pW, 48, 24);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fill();
      ctx.font = `800 ${isWide ? 21 : 23}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(`👁️ ${focusPrompt}`, 0, -stageH / 2 + 43);

      // Reveal Truth Banner
      if (isRevealed) {
        const bH = 92;
        drawRoundedRect(ctx, -pW / 2, stageH / 2 - bH - 18, pW, bH, 22);
        ctx.fillStyle = hexToRgba(template.correctColor, 0.95);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.font = `900 ${isWide ? 26 : 29}px ${fontStack}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`🤯 ${revealTruth}`, 0, stageH / 2 - bH / 2 - 17);
      }

      ctx.restore();
      ctx.restore();
    }
  } else if (isWouldYouRather && layoutOptions.items.length >= 2) {
    const leftCard = layoutOptions.items[0];
    const rightCard = layoutOptions.items[1];
    const choiceA = (slide.options?.[0] || '').trim() || 'الخيار الأول';
    const choiceB = (slide.options?.[1] || '').trim() || 'الخيار الثاني';
    const rawPct = parseInt((slide.options?.[2] || '').trim(), 10);
    const pctA = !Number.isNaN(rawPct) ? Math.min(95, Math.max(5, rawPct)) : 62;
    const pctB = 100 - pctA;
    const winnerSide = pctA >= pctB ? 0 : 1;

    for (let side = 0; side < 2; side++) {
      const card = side === 0 ? leftCard : rightCard;
      const optProg = clamp01((localTime - tOptionStarts[side]) / animDuration);
      if (optProg <= 0) continue;

      const tr = computeAnimTransform(optProg, template.optionAnim);
      const boxW = card.boxW;
      const boxH = card.boxH;
      const isWinner = isRevealed && side === winnerSide;
      const pct = side === 0 ? pctA : pctB;
      const sideBaseHex = side === 0 ? '#E11D48' : '#2563EB';

      if (side === winnerSide) {
        correctOriginX = card.centerX;
        correctOriginY = card.centerY;
      }

      ctx.save();
      ctx.globalAlpha *= tr.opacity * (isRevealed && !isWinner ? 0.68 : 1);
      ctx.translate(card.centerX + tr.offsetX, card.centerY + tr.offsetY);
      ctx.scale(tr.scale * (isWinner ? 1 + 0.04 * clamp01(revealAnim) : 1), tr.scale * (isWinner ? 1 + 0.04 * clamp01(revealAnim) : 1));

      drawStyledBoxContainer(ctx, {
        x: -boxW / 2,
        y: -boxH / 2,
        w: boxW,
        h: boxH,
        radius: template.optionBorderRadius,
        fillColorHex: isWinner ? template.correctColor : sideBaseHex,
        fillRgba: hexToRgba(isWinner ? template.correctColor : sideBaseHex, 0.9),
        opacity: 0.9,
        borderColor: isWinner ? '#FACC15' : '#FFFFFF',
        borderWidth: isWinner ? 4.5 : 3,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity: isWinner ? 0.5 : glowIntensity,
      });

      const txt = side === 0 ? choiceA : choiceB;
      let tFont = isWide ? 28 : 32;
      ctx.font = `800 ${tFont}px ${fontStack}`;
      ctx.direction = 'rtl';
      let tLines = wrapArabicText(ctx, txt, boxW - 36).slice(0, 3);
      while (tFont > 20 && tLines.length > 3) {
        tFont -= 2;
        ctx.font = `800 ${tFont}px ${fontStack}`;
        tLines = wrapArabicText(ctx, txt, boxW - 36);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lh = tFont + 10;
      const startY = -boxH * 0.14 - ((tLines.length - 1) * lh) / 2;
      tLines.forEach((ln, li) => ctx.fillText(ln, 0, startY + li * lh));

      // Animated Vote % Bar at bottom
      if (isRevealed) {
        const fillT = easeOutCubic(clamp01(revealElapsed / 0.65));
        const shownPct = Math.round(pct * fillT);
        const barW = boxW - 44;
        const barH = 38;
        const barY = boxH * 0.27;
        drawRoundedRect(ctx, -barW / 2, barY - barH / 2, barW, barH, 19);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
        ctx.fill();
        drawRoundedRect(ctx, -barW / 2, barY - barH / 2, Math.max(24, (barW * pct * fillT) / 100), barH, 19);
        ctx.fillStyle = isWinner ? '#FACC15' : 'rgba(255,255,255,0.65)';
        ctx.fill();

        ctx.direction = 'ltr';
        ctx.font = `900 ${isWide ? 22 : 24}px 'JetBrains Mono', ${fontStack}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`${isWinner ? '👑 ' : ''}${shownPct}%`, 0, barY + 1);
      }

      ctx.restore();
    }

    // Center "أو" Badge between choices
    const opt2Prog = clamp01((localTime - tOptionStarts[1]) / animDuration);
    if (opt2Prog > 0) {
      const mx = (leftCard.centerX + rightCard.centerX) / 2;
      const my = (leftCard.centerY + rightCard.centerY) / 2;
      ctx.save();
      ctx.globalAlpha *= opt2Prog;
      ctx.translate(mx, my);
      ctx.scale(easeOutBack(opt2Prog), easeOutBack(opt2Prog));
      ctx.beginPath();
      ctx.arc(0, 0, isWide ? 34 : 38, 0, Math.PI * 2);
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.direction = 'rtl';
      ctx.font = `900 ${isWide ? 24 : 26}px ${fontStack}`;
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('أو', 0, 2);
      ctx.restore();
    }
  } else if (isBracket && layoutOptions.items.length >= 4) {
    // 4-Contender Tournament Bracket View spanning full options bounding box
    const bx = layoutOptions.areaCenterX - layoutOptions.totalW / 2;
    const by = layoutOptions.startPx;
    const bw = layoutOptions.totalW;
    const bh = layoutOptions.totalH;
    const champIdx = Math.max(0, Math.min(3, slide.correctIndex ?? 0));
    const sf1Winner = champIdx <= 1 ? champIdx : 0;
    const sf2Winner = champIdx >= 2 ? champIdx : 2;
    const thinkDur = Math.max(0.5, schedule.thinkingDuration || timing.thinkingDuration || 4);
    const thinkProg = localTime >= tThinkingStart ? clamp01((localTime - tThinkingStart) / thinkDur) : 0;
    const showSemis = isRevealed || thinkProg >= 0.45;

    const podW = (bw - 24) / 2;
    const podH = isWide ? 74 : 92;
    const topY = by + 4;
    const midY = by + bh * 0.44;
    const botY = by + bh - podH - 4;
    const leftX = bx + podW / 2;
    const rightX = bx + bw - podW / 2;

    const pods = [
      { idx: 0, cx: rightX, cy: topY + podH / 2 },
      { idx: 1, cx: leftX, cy: topY + podH / 2 },
      { idx: 2, cx: rightX, cy: botY + podH / 2 },
      { idx: 3, cx: leftX, cy: botY + podH / 2 },
    ];

    // Connector lines into center champion box
    ctx.save();
    ctx.strokeStyle = isRevealed ? '#FACC15' : showSemis ? 'rgba(250, 204, 21, 0.7)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 3.5;
    // Top semi-final bridge
    ctx.beginPath();
    ctx.moveTo(rightX, topY + podH);
    ctx.lineTo(rightX, midY);
    ctx.moveTo(leftX, topY + podH);
    ctx.lineTo(leftX, midY);
    ctx.moveTo(rightX, midY);
    ctx.lineTo(leftX, midY);
    // Bottom semi-final bridge
    ctx.moveTo(rightX, botY);
    ctx.lineTo(rightX, midY);
    ctx.moveTo(leftX, botY);
    ctx.lineTo(leftX, midY);
    ctx.stroke();
    ctx.restore();

    pods.forEach((pod) => {
      const optProg = clamp01((localTime - (tOptionStarts[pod.idx] ?? 0)) / animDuration);
      if (optProg <= 0) return;
      const isChamp = isRevealed && pod.idx === champIdx;
      const isFinalist = showSemis && (pod.idx === sf1Winner || pod.idx === sf2Winner);
      const isDim = isRevealed && !isChamp;
      const label = (slide.options?.[pod.idx] || '').trim() || `متنافس ${pod.idx + 1}`;

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(optProg) * (isDim ? 0.45 : 1);
      ctx.translate(pod.cx, pod.cy);
      drawRoundedRect(ctx, -podW / 2, -podH / 2, podW, podH, 18);
      ctx.fillStyle = isChamp
        ? template.correctColor
        : isFinalist
          ? 'rgba(245, 158, 11, 0.35)'
          : hexToRgba(template.optionBoxColor || '#0f172a', 0.92);
      ctx.fill();
      ctx.strokeStyle = isChamp ? '#FFFFFF' : isFinalist ? '#FACC15' : template.optionBorderColor || '#38bdf8';
      ctx.lineWidth = isChamp ? 4 : 2.5;
      ctx.stroke();

      ctx.font = `800 ${isWide ? 24 : 27}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = wrapArabicText(ctx, label, podW - 28).slice(0, 2);
      const lh = isWide ? 28 : 32;
      lines.forEach((ln, li) => ctx.fillText(ln, 0, -((lines.length - 1) * lh) / 2 + li * lh + 1));
      ctx.restore();
    });

    // Center Champion Pod
    const champW = Math.min(bw * 0.68, 520);
    const champH = isWide ? 82 : 96;
    correctOriginX = layoutOptions.areaCenterX;
    correctOriginY = midY;
    ctx.save();
    ctx.translate(layoutOptions.areaCenterX, midY);
    if (isRevealed) {
      const s = 1 + 0.06 * clamp01(revealAnim);
      ctx.scale(s, s);
    }
    drawRoundedRect(ctx, -champW / 2, -champH / 2, champW, champH, 24);
    ctx.fillStyle = isRevealed ? template.correctColor : 'rgba(15, 23, 42, 0.95)';
    ctx.fill();
    ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#FACC15';
    ctx.lineWidth = isRevealed ? 4.5 : 3;
    ctx.stroke();
    ctx.font = `900 ${isWide ? 27 : 31}px ${fontStack}`;
    ctx.direction = 'rtl';
    ctx.fillStyle = isRevealed ? '#FFFFFF' : '#FEF08A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const champName = (slide.options?.[champIdx] || '').trim() || 'البطل';
    ctx.fillText(
      isRevealed ? `🏆 البطل: ${champName}` : showSemis ? '🔥 النهائي الكبير...' : '🏆 من سيفوز بالكأس؟',
      0,
      2
    );
    ctx.restore();
  } else if (isBarRace && layoutOptions.items.length >= 4) {
    // 4-Bar Animated Number Race across stacked rows
    const parsedRows = [0, 1, 2, 3].map((idx) => {
      const raw = (slide.options?.[idx] || '').trim();
      const parts = raw.split('|');
      const label = (parts[0] || `عنصر ${idx + 1}`).trim();
      const numMatch = (parts[1] || raw).replace(/,/g, '').match(/[\d.]+/);
      const value = numMatch ? Math.max(1, parseFloat(numMatch[0])) : (idx === slide.correctIndex ? 100 : 40 + idx * 15);
      return { idx, label, value };
    });
    const maxVal = Math.max(1, ...parsedRows.map((r) => r.value));
    const thinkDur = Math.max(0.5, schedule.thinkingDuration || timing.thinkingDuration || 4);
    const raceProg = isRevealed
      ? 1
      : localTime >= tThinkingStart
        ? clamp01((localTime - tThinkingStart) / thinkDur)
        : 0.12;
    const barPalette = ['#38BDF8', '#A855F7', '#F59E0B', '#EC4899'];

    parsedRows.forEach((row, i) => {
      const item = layoutOptions.items[i];
      if (!item) return;
      const optProg = clamp01((localTime - (tOptionStarts[i] ?? 0)) / animDuration);
      if (optProg <= 0) return;

      const isWinner = isRevealed && i === slide.correctIndex;
      if (i === slide.correctIndex) {
        correctOriginX = item.centerX;
        correctOriginY = item.centerY;
      }

      const waveMod = isRevealed ? 1 : 0.25 + 0.75 * easeOutCubic(clamp01(raceProg * (0.85 + 0.15 * ((i % 2) + 1))));
      const targetRatio = row.value / maxVal;
      const fillRatio = isRevealed ? targetRatio : Math.min(0.95, Math.max(0.14, targetRatio * waveMod));
      const shownNum = Math.round(row.value * (isRevealed ? 1 : waveMod));
      const boxW = item.boxW;
      const boxH = item.boxH;

      ctx.save();
      ctx.globalAlpha *= easeOutCubic(optProg) * (isRevealed && !isWinner ? 0.65 : 1);
      ctx.translate(item.centerX, item.centerY);

      drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius);
      ctx.fillStyle = hexToRgba(template.optionBoxColor || '#0f172a', 0.9);
      ctx.fill();
      ctx.strokeStyle = isWinner ? '#FACC15' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = isWinner ? 4 : 2;
      ctx.stroke();

      // Racing Progress Bar (RTL from right edge)
      const innerPad = 10;
      const trackW = boxW - innerPad * 2;
      const fillW = Math.max(40, trackW * fillRatio);
      drawRoundedRect(ctx, boxW / 2 - innerPad - fillW, -boxH / 2 + innerPad, fillW, boxH - innerPad * 2, Math.max(12, template.optionBorderRadius - 6));
      ctx.fillStyle = isWinner ? template.correctColor : hexToRgba(barPalette[i % barPalette.length], 0.85);
      ctx.fill();

      // Label on Right
      ctx.direction = 'rtl';
      ctx.font = `900 ${isWide ? 24 : 28}px ${fontStack}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${isWinner ? '🥇 ' : ''}${row.label}`, boxW / 2 - 26, 1);

      // Animated Counter on Left
      ctx.direction = 'ltr';
      ctx.font = `900 ${isWide ? 24 : 28}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = isWinner ? '#FEF08A' : '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.fillText(shownNum.toLocaleString('en-US'), -boxW / 2 + 26, 1);

      ctx.restore();
    });
  } else if (isHigherLower && layoutOptions.items.length >= 2) {
    const leftCard = layoutOptions.items[0];
    const rightCard = layoutOptions.items[1];
    const itemAName = (slide.options?.[0] || '').trim() || 'الطرف الأول';
    const itemAVal = (slide.options?.[1] || '').trim() || '100';
    const itemBName = (slide.options?.[2] || '').trim() || 'الطرف الثاني';
    const itemBVal = (slide.options?.[3] || '').trim() || '؟؟؟';
    const isHigherCorrect = slide.correctIndex === 0;

    // Draw the two comparison cards + Higher/Lower indicator buttons inside each slot
    for (let side = 0; side < 2; side++) {
      const card = side === 0 ? leftCard : rightCard;
      const optProg = clamp01((localTime - tOptionStarts[side]) / animDuration);
      if (optProg <= 0) continue;

      const tr = computeAnimTransform(optProg, template.optionAnim);
      const isSecond = side === 1;
      const boxW = card.boxW;
      const boxH = card.boxH;

      if (isSecond) {
        correctOriginX = card.centerX;
        correctOriginY = card.centerY;
      }

      ctx.save();
      ctx.globalAlpha *= tr.opacity;
      ctx.translate(card.centerX + tr.offsetX, card.centerY + tr.offsetY);
      ctx.scale(tr.scale, tr.scale);

      drawStyledBoxContainer(ctx, {
        x: -boxW / 2,
        y: -boxH / 2,
        w: boxW,
        h: boxH,
        radius: template.optionBorderRadius,
        fillColorHex: isRevealed && isSecond ? template.correctColor : template.optionBoxColor,
        fillRgba: hexToRgba(
          isRevealed && isSecond ? template.correctColor : template.optionBoxColor,
          isRevealed && isSecond ? 0.96 : template.optionBoxOpacity
        ),
        opacity: isRevealed && isSecond ? 0.96 : template.optionBoxOpacity,
        borderColor: isSecond ? (isRevealed ? '#FFFFFF' : '#FACC15') : '#38BDF8',
        borderWidth: isRevealed && isSecond ? 4.5 : 3.5,
        boxStyle,
        borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity,
        glowIntensity: isSecond && isRevealed ? 0.45 : glowIntensity,
      });

      const titleStr = isSecond ? itemBName : itemAName;
      let tFont = isWide ? 30 : 34;
      ctx.font = `800 ${tFont}px ${fontStack}`;
      ctx.direction = 'rtl';
      let tLines = wrapArabicText(ctx, titleStr, boxW - 36).slice(0, 2);
      while (tFont > 20 && tLines.length > 2) {
        tFont -= 2;
        ctx.font = `800 ${tFont}px ${fontStack}`;
        tLines = wrapArabicText(ctx, titleStr, boxW - 36);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tLH = tFont + 8;
      const titleY = -boxH * 0.24 - ((tLines.length - 1) * tLH) / 2;
      tLines.forEach((ln, li) => {
        ctx.fillText(ln, 0, titleY + li * tLH);
      });

      // Known vs Mystery Value Pill
      const valY = isSecond && !isRevealed ? boxH * 0.02 : boxH * 0.16;
      const valText = !isSecond
        ? itemAVal
        : isRevealed
          ? itemBVal
          : isCliffhangerSlide && rawRevealed
            ? '؟؟؟'
            : '؟؟؟';
      ctx.font = `900 ${isWide ? 40 : 44}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = !isSecond ? '#7DD3FC' : isRevealed ? '#FFFFFF' : '#FACC15';
      ctx.fillText(valText, 0, valY);

      if (isSecond) {
        // Higher vs Lower action pills inside lower half of Card 2
        const pillW = Math.min(boxW * 0.42, 175);
        const pillH = isWide ? 48 : 54;
        const py = boxH * 0.29;
        const choices = [
          { idx: 0, label: '⬆️ أعلى', bg: '#059669' },
          { idx: 1, label: '⬇️ أقل', bg: '#E11D48' },
        ];
        choices.forEach((ch, ci) => {
          const px = ci === 0 ? pillW / 2 + 8 : -pillW / 2 - 8;
          const isWin = isRevealed && ch.idx === (isHigherCorrect ? 0 : 1);
          const isDim = isRevealed && !isWin;
          ctx.save();
          ctx.globalAlpha *= isDim ? 0.35 : 1;
          drawRoundedRect(ctx, px - pillW / 2, py - pillH / 2, pillW, pillH, 16);
          ctx.fillStyle = isWin ? template.correctColor : ch.bg;
          ctx.fill();
          ctx.strokeStyle = isWin ? '#FFFFFF' : 'rgba(255,255,255,0.45)';
          ctx.lineWidth = isWin ? 3.5 : 2;
          ctx.stroke();

          ctx.font = `900 ${isWide ? 22 : 24}px ${fontStack}`;
          ctx.direction = 'rtl';
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch.label, px, py + 1);
          ctx.restore();
        });
      }

      ctx.restore();
    }
  } else {
  // Precompute deterministic progressive elimination order for 'elimination' slides
  let eliminationThresholds: Record<number, number> = {};
  if (isElimination) {
    const wrongIndices = [0, 1, 2, 3].filter((idx) => idx !== slide.correctIndex);
    let h = 0;
    const s = `${slide.id || ''}:${slide.question || ''}`;
    for (let c = 0; c < s.length; c++) h = (h * 33 + s.charCodeAt(c)) >>> 0;
    if (h % 2 === 1 && wrongIndices.length === 3) {
      const tmp = wrongIndices[0];
      wrongIndices[0] = wrongIndices[2];
      wrongIndices[2] = tmp;
    }
    const ratios = [0.28, 0.56, 0.84];
    wrongIndices.forEach((optIdx, k) => {
      eliminationThresholds[optIdx] = ratios[k] ?? 0.85;
    });
  }
  const thinkProgForElim =
    isElimination && schedule.thinkingDuration > 0 && localTime >= tThinkingStart
      ? clamp01((localTime - tThinkingStart) / schedule.thinkingDuration)
      : 0;

  for (let i = 0; i < optionCount; i++) {
    const optElapsed = localTime - tOptionStarts[i];
    const optProgress = clamp01(optElapsed / animDuration);
    if (optProgress <= 0) continue;

    const tr = computeAnimTransform(optProgress, template.optionAnim);
    const effectTr = computeOptionAppearEffect(
      optElapsed,
      template.optionAppearEffect,
      template.optionAppearEffectIntensity ?? 1
    );
    const isCorrect = !isClues && i === slide.correctIndex;
    const elimAt = eliminationThresholds[i];
    const isEliminatedNow =
      isElimination &&
      !isCorrect &&
      typeof elimAt === 'number' &&
      (thinkProgForElim >= elimAt || isRevealed);
    const elimAge =
      isEliminatedNow && typeof elimAt === 'number'
        ? isRevealed
          ? 1
          : clamp01((thinkProgForElim - elimAt) / 0.14)
        : 0;
    const elimShake =
      isEliminatedNow && !isRevealed && elimAge > 0 && elimAge < 1
        ? Math.sin(elimAge * Math.PI * 6) * (1 - elimAge) * 14
        : 0;
    const isWrongRed = (!isClues && isRevealed && !isCorrect && isRedWrongMode) || isEliminatedNow;
    const fakeoutIndex =
      optionCount > 1
        ? (Math.max(0, Math.min(optionCount - 1, slide.correctIndex ?? 0)) + 1) % optionCount
        : -1;
    const isFakeDecoy = isFakeoutActive && i === fakeoutIndex;

    let groupStart = i;
    while (groupStart > 0 && Math.abs(tOptionStarts[groupStart - 1] - tOptionStarts[i]) <= 0.01) {
      groupStart -= 1;
    }
    let groupEnd = i;
    while (
      groupEnd + 1 < optionCount &&
      Math.abs(tOptionStarts[groupEnd + 1] - tOptionStarts[i]) <= 0.01
    ) {
      groupEnd += 1;
    }
    let optWindowStart = tOptionStarts[i];
    let optWindowEnd = tThinkingStart;
    for (let k = groupEnd + 1; k < optionCount; k++) {
      if (tOptionStarts[k] > tOptionStarts[i] + 0.01) {
        optWindowEnd = tOptionStarts[k];
        break;
      }
    }
    if (groupEnd > groupStart) {
      const groupCount = groupEnd - groupStart + 1;
      const vRate = getVoiceSpeedRate(timing);
      const hasAnyGroupVoice = Array.from({ length: groupCount }, (_, g) =>
        Boolean(slide.voiceover?.options?.[groupStart + g]?.dataUrl)
      ).some(Boolean);
      if (hasAnyGroupVoice) {
        let cursor = tOptionStarts[groupStart];
        for (let idx = groupStart; idx <= groupEnd; idx++) {
          const clip = slide.voiceover?.options?.[idx];
          const remaining = groupEnd - idx + 1;
          const avail = Math.max(0.15, optWindowEnd - cursor);
          const span = clip?.dataUrl
            ? Math.min(avail, (clip.duration > 0.05 ? clip.duration : 1.0) / vRate + 0.04)
            : avail / remaining;
          const nextCursor = Math.min(optWindowEnd, cursor + span);
          if (idx === i) {
            optWindowStart = cursor;
            optWindowEnd = nextCursor;
            break;
          }
          cursor = nextCursor;
        }
      } else {
        const slice = Math.max(0.08, (optWindowEnd - tOptionStarts[groupStart]) / groupCount);
        const offsetIdx = i - groupStart;
        optWindowStart = tOptionStarts[groupStart] + offsetIdx * slice;
        optWindowEnd =
          offsetIdx === groupCount - 1 ? optWindowEnd : optWindowStart + slice;
      }
    }
    const isSpokenHighlight =
      template.highlightSpokenOption !== false &&
      !isRevealed &&
      !isFakeDecoy &&
      !isEliminatedNow &&
      localTime >= optWindowStart &&
      localTime < optWindowEnd;

    const { boxW, boxH, centerX, centerY } = layoutOptions.items[i];

    if (isCorrect) {
      correctOriginX = centerX + tr.offsetX + effectTr.offsetX;
      correctOriginY = centerY + tr.offsetY + effectTr.offsetY;
    }

    let finalScale = tr.scale * effectTr.scaleMult;
    let finalAlpha = tr.opacity;

    if (isSpokenHighlight) {
      const spokenProg = clamp01((localTime - optWindowStart) / 0.16);
      finalScale *= 1.036 + 0.012 * Math.sin(spokenProg * Math.PI);
    }

    if (isFakeDecoy) {
      finalScale *= 1.045 + 0.03 * Math.sin(rawRevealElapsed * 16);
    }

    if (isSuspending && !isEliminatedNow) {
      const pulsePhase = Math.sin(((localTime - tSuspenseStart) / 0.5) * Math.PI);
      finalScale *= 1 + 0.03 * Math.abs(pulsePhase);
    }

    if (isEliminatedNow && !(isRevealed && isCorrect)) {
      finalScale *= 1 - 0.035 * elimAge;
      finalAlpha *= 1 - 0.42 * elimAge;
    }

    if (isRevealed) {
      if (isClues) {
        finalAlpha *= 1 - 0.82 * clamp01(revealElapsed / 0.28);
      } else if (isCorrect) {
        finalScale *= 1 + (isChannelLayout ? 0.06 : 0.05) * clamp01(revealAnim);
      } else if (template.revealStyle === 'dimOthers' && !isEliminatedNow) {
        finalAlpha *= 1 - 0.7 * clamp01(revealElapsed / 0.28);
      } else if (isRedWrongMode) {
        finalScale *= 1 - 0.025 * revealFade;
      }
    }

    ctx.save();
    ctx.globalAlpha *= finalAlpha;
    ctx.translate(
      centerX + tr.offsetX + effectTr.offsetX + elimShake,
      centerY + tr.offsetY + effectTr.offsetY
    );
    if (effectTr.rotationRad !== 0) {
      ctx.rotate(effectTr.rotationRad);
    }
    ctx.scale(finalScale, finalScale);

    const optHexLow = (template.optionBoxColor || '').toLowerCase();
    const defaultSpokenHex =
      optHexLow === '#f59e0b' || optHexLow === '#d97706' ? '#0284C7' : '#D97706';
    const spokenFillHex = (template.spokenOptionColor || '').trim() || defaultSpokenHex;
    const spokenUseLightText = isColorDark(spokenFillHex);

    const effectiveFillHex =
      isRevealed && isCorrect
        ? template.correctColor
        : isFakeDecoy
          ? '#d97706'
          : isWrongRed
            ? wrongColor
            : isSpokenHighlight
              ? spokenFillHex
              : template.optionBoxColor;

    const effectiveFillOpacity =
      (isRevealed && isCorrect) || isFakeDecoy
        ? 1
        : isWrongRed
          ? 0.94
          : isSpokenHighlight
            ? Math.max(0.95, template.optionBoxOpacity)
            : template.optionBoxOpacity;

    const boxFill = hexToRgba(effectiveFillHex, effectiveFillOpacity);

    const borderCol =
      isRevealed && isCorrect
        ? '#FFFFFF'
        : isFakeDecoy
          ? '#FEF08A'
          : isWrongRed
            ? '#FECACA'
            : isSpokenHighlight
              ? spokenUseLightText
                ? '#FEF08A'
                : '#0B0F17'
              : isVersus
                ? i === 0
                  ? '#F59E0B'
                  : '#38BDF8'
                : template.optionBorderColor;

    const shouldDrawBody =
      template.optionBoxOpacity > 0.01 ||
      (isRevealed && isCorrect) ||
      isWrongRed ||
      isFakeDecoy ||
      isSpokenHighlight;

    if (shouldDrawBody) {
      if (isRevealed && isCorrect) {
        traceBoxPath(
          ctx,
          -boxW / 2 - 6,
          -boxH / 2 - 6,
          boxW + 12,
          boxH + 12,
          template.optionBorderRadius + 4,
          boxStyle
        );
        ctx.fillStyle = hexToRgba(template.correctColor, 0.34);
        ctx.fill();
      } else if (isSpokenHighlight) {
        traceBoxPath(
          ctx,
          -boxW / 2 - 6,
          -boxH / 2 - 6,
          boxW + 12,
          boxH + 12,
          template.optionBorderRadius + 4,
          boxStyle
        );
        ctx.fillStyle = hexToRgba(spokenFillHex, 0.32);
        ctx.fill();
      } else if (isWrongRed) {
        traceBoxPath(
          ctx,
          -boxW / 2 - 3,
          -boxH / 2 - 3,
          boxW + 6,
          boxH + 6,
          template.optionBorderRadius + 2,
          boxStyle
        );
        ctx.fillStyle = hexToRgba(wrongColor, 0.22);
        ctx.fill();
      }

      drawStyledBoxContainer(ctx, {
        x: -boxW / 2,
        y: -boxH / 2,
        w: boxW,
        h: boxH,
        radius: template.optionBorderRadius,
        fillColorHex: effectiveFillHex,
        fillRgba: boxFill,
        opacity: effectiveFillOpacity,
        borderColor: borderCol,
        borderWidth:
          (isRevealed && isCorrect) || isWrongRed
            ? Math.max(4, template.optionBorderWidth)
            : isSpokenHighlight
              ? Math.max(5, template.optionBorderWidth + 1)
              : template.optionBorderWidth,
        boxStyle,
        borderStyle: (isRevealed && isCorrect) || isWrongRed ? 'solid' : borderStyle,
        boxGloss: template.boxGloss && !((isRevealed && isCorrect) || isWrongRed),
        enhanced: enhanced && !((isRevealed && isCorrect) || isWrongRed),
        shadowIntensity: (isRevealed && isCorrect) || isWrongRed ? 0.5 : shadowIntensity,
        glowIntensity: isSpokenHighlight ? Math.max(0.62, glowIntensity) : glowIntensity,
        isHighlighted: isSpokenHighlight,
        shadowOffsetY: 8,
        drawFill: true,
        drawBorder: template.optionBorderWidth > 0 || isSpokenHighlight || isVersus || boxStyle === 'minimalOutline',
      });

      // Enhanced VS duel inner contrast gradient (warm gold side vs cool sky blue side)
      if (isVersus && !isRevealed) {
        ctx.save();
        traceBoxPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius, boxStyle);
        ctx.clip();
        const duelTint = ctx.createLinearGradient(-boxW / 2, -boxH / 2, boxW / 2, boxH / 2);
        duelTint.addColorStop(0, i === 0 ? 'rgba(245, 158, 11, 0.24)' : 'rgba(56, 189, 248, 0.24)');
        duelTint.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = duelTint;
        ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
        ctx.restore();
      }

      // Appearance Flash Halo & Shimmer Sweep when optionAppearEffect uses flash
      if (!isRevealed && effectTr.flashAlpha > 0.01) {
        ctx.save();
        traceBoxPath(
          ctx,
          -boxW / 2 - 6,
          -boxH / 2 - 6,
          boxW + 12,
          boxH + 12,
          template.optionBorderRadius + 4,
          boxStyle
        );
        ctx.strokeStyle = hexToRgba(template.optionBorderColor || '#FACC15', effectTr.flashAlpha);
        ctx.lineWidth = 6;
        ctx.stroke();

        if (effectTr.flashSweep >= 0) {
          traceBoxPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius, boxStyle);
          ctx.clip();
          const swCenterX = -boxW / 2 - 110 + (boxW + 220) * easeOutCubic(effectTr.flashSweep);
          const swGrad = ctx.createLinearGradient(swCenterX - 80, -boxH / 2, swCenterX + 80, boxH / 2);
          swGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          swGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.45 * Math.sin(effectTr.flashSweep * Math.PI)).toFixed(3)})`);
          swGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = swGrad;
          ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
        }
        ctx.restore();
      }

      // Broadcast Shimmer Sweep across revealed correct box
      if (isRevealed && isCorrect && revealElapsed >= 0 && revealElapsed < 1.25) {
        ctx.save();
        traceBoxPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius, boxStyle);
        ctx.clip();
        const sweepT = clamp01(revealElapsed / 0.85);
        const shimmerCenterX = -boxW / 2 - 120 + (boxW + 240) * easeOutCubic(sweepT);
        const shimmerGrad = ctx.createLinearGradient(
          shimmerCenterX - 95,
          -boxH / 2,
          shimmerCenterX + 95,
          boxH / 2
        );
        shimmerGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        shimmerGrad.addColorStop(0.5, template.correctRevealSheen ? 'rgba(255, 251, 210, 0.62)' : 'rgba(255, 255, 255, 0.42)');
        shimmerGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = shimmerGrad;
        ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
        ctx.restore();
      }

      // Opt-in Extra Glossy Corner Star Glints + Secondary Gold Sweep
      if (template.correctRevealSheen && isRevealed && isCorrect && revealElapsed >= 0) {
        const glintPulse = 0.55 + 0.45 * Math.sin(revealElapsed * 7.5);
        const starPts: Array<[number, number, number]> = [
          [-boxW / 2 + 22, -boxH / 2 + 16, 10],
          [boxW / 2 - 22, -boxH / 2 + 16, 8.5],
          [boxW / 2 - 26, boxH / 2 - 16, 9.5],
        ];
        ctx.save();
        for (const [sx, sy, sr] of starPts) {
          const rOuter = sr * (0.78 + 0.35 * glintPulse);
          const rInner = rOuter * 0.28;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const rad = k % 2 === 0 ? rOuter : rInner;
            const ang = (k * Math.PI) / 4;
            const px = sx + Math.cos(ang) * rad;
            const py = sy + Math.sin(ang) * rad;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = `rgba(254, 240, 138, ${(0.75 * glintPulse).toFixed(3)})`;
          ctx.shadowColor = '#FACC15';
          ctx.shadowBlur = 10;
          ctx.fill();
        }
        ctx.restore();
      }
    }

    const optImgCfg = slide.optionImages?.[i];
    const optImg = optImgCfg?.dataUrl ? getCachedImage(optImgCfg.dataUrl) : null;
    const optImgPlace: OptionImagePlacement = slide.optionImagePlacement || 'insideRight';
    const optImgFit: ImageFitMode = slide.optionImageFit || 'cover';
    const optImgRad = Math.max(0, Math.min(36, slide.optionImageRadius ?? 14));
    const optImgItemScale = optImgCfg?.scale ? Math.max(0.5, Math.min(1.6, optImgCfg.scale / 100)) : 1;
    const optImgScaleTotal = Math.max(0.4, Math.min(1.9, ((slide.optionImageScale ?? 100) / 100) * optImgItemScale));
    const optImgOffX = Math.max(-120, Math.min(120, slide.optionImageOffsetX ?? 0));
    const optImgOffY = Math.max(-120, Math.min(120, slide.optionImageOffsetY ?? 0));

    // CoverFill option image inside box behind text/badges
    if (optImg && optImgPlace === 'coverFill') {
      ctx.save();
      traceBoxPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius, boxStyle);
      ctx.clip();
      const zw = boxW * optImgScaleTotal;
      const zh = boxH * optImgScaleTotal;
      drawImageWithFit(
        ctx,
        optImg,
        optImg.naturalWidth || optImg.width || 1,
        optImg.naturalHeight || optImg.height || 1,
        -zw / 2 + optImgOffX,
        -zh / 2 + optImgOffY,
        zw,
        zh,
        optImgFit
      );
      ctx.fillStyle =
        isRevealed && isCorrect
          ? hexToRgba(template.correctColor, 0.36)
          : isWrongRed
            ? hexToRgba(wrongColor, 0.42)
            : 'rgba(8, 12, 22, 0.42)';
      ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
      ctx.restore();
    }

    // External Option Image (Above or Below Option Box)
    if (optImg && (optImgPlace === 'aboveBox' || optImgPlace === 'belowBox')) {
      const extH = Math.max(44, (layoutOptions.extImgHeight || 96) * optImgItemScale);
      const imgAspectOpt = (optImg.naturalWidth || 1) / Math.max(1, optImg.naturalHeight || 1);
      const extW = Math.min(boxW - 12, Math.max(extH * 1.15, extH * imgAspectOpt));
      const extX = -extW / 2 + optImgOffX;
      const extY =
        (optImgPlace === 'aboveBox' ? -boxH / 2 - extH - 8 : boxH / 2 + 8) + optImgOffY;
      ctx.save();
      drawRoundedRect(ctx, extX - 3, extY - 3, extW + 6, extH + 6, Math.min(40, optImgRad + 3));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fill();

      ctx.save();
      drawRoundedRect(ctx, extX, extY, extW, extH, optImgRad);
      ctx.clip();
      drawImageWithFit(
        ctx,
        optImg,
        optImg.naturalWidth || optImg.width || 1,
        optImg.naturalHeight || optImg.height || 1,
        extX,
        extY,
        extW,
        extH,
        optImgFit
      );
      ctx.restore();

      drawRoundedRect(ctx, extX, extY, extW, extH, optImgRad);
      ctx.strokeStyle =
        isRevealed && isCorrect
          ? template.correctColor
          : isWrongRed
            ? wrongColor
            : template.optionBorderColor || '#FFFFFF';
      ctx.lineWidth = isRevealed && (isCorrect || isWrongRed) ? 4 : 2.5;
      ctx.stroke();
      ctx.restore();
    }

    const labelStr = isClues
      ? String(i + 1)
      : isTrueFalse
        ? template.optionLabelStyle === 'none'
          ? i === 0
            ? '✓'
            : '✗'
          : getOptionBadgeLabel(i, template.optionLabelStyle)
        : isVersus && template.optionLabelStyle === 'none'
          ? ''
          : getOptionBadgeLabel(i, template.optionLabelStyle);
    const hasBadge = labelStr.length > 0;
    const badgeSize = Math.min(boxH - 26, 66);
    const isHexStyle = boxStyle === 'millionaireHex' || boxStyle === 'chamfer';
    const badgeMarginRight = isHexStyle ? 38 : 24;

    if (hasBadge) {
      const badgeCenterX = boxW / 2 - badgeMarginRight - badgeSize / 2;
      const badgeCenterY =
        optImg && optImgPlace === 'insideTop' ? boxH / 2 - badgeSize / 2 - 12 : 0;
      drawRoundedRect(
        ctx,
        badgeCenterX - badgeSize / 2,
        badgeCenterY - badgeSize / 2,
        badgeSize,
        badgeSize,
        Math.min(18, template.optionBorderRadius)
      );
      ctx.fillStyle =
        isRevealed && isCorrect
          ? '#FFFFFF'
          : isWrongRed
            ? '#FEE2E2'
            : isSpokenHighlight
              ? '#FFFFFF'
              : isTrueFalse && template.optionLabelStyle === 'none'
                ? i === 0
                  ? '#16a34a'
                  : '#dc2626'
                : template.optionLabelBgColor;
      ctx.fill();

      ctx.font = `800 ${Math.round(badgeSize * 0.52)}px ${fontStack}`;
      ctx.fillStyle =
        isRevealed && isCorrect
          ? template.correctColor
          : isWrongRed
            ? wrongColor
            : isSpokenHighlight
              ? spokenFillHex
              : isTrueFalse && template.optionLabelStyle === 'none'
                ? '#FFFFFF'
                : template.optionLabelTextColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelStr, badgeCenterX, badgeCenterY + 2);
    }

    const showCheck =
      isRevealed &&
      isCorrect &&
      (template.revealStyle === 'scaleCheck' || isRedWrongMode || isTwoOptionSideBySide) &&
      (!isChannelLayout || isWide || isRedWrongMode || isTwoOptionSideBySide);

    const showCross = isWrongRed && (!isChannelLayout || isTwoOptionSideBySide);

    const iconReserve = showCheck || showCross ? (isHexStyle ? 86 : 76) : isHexStyle ? 36 : 22;
    const rightReserve = hasBadge ? badgeMarginRight + badgeSize + 24 : isHexStyle ? 36 : 22;

    if (showCheck) {
      const checkX = -boxW / 2 + (isHexStyle ? 54 : 44);
      ctx.beginPath();
      ctx.arc(checkX, 0, 22, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(checkX - 9, 1);
      ctx.lineTo(checkX - 2, 8);
      ctx.lineTo(checkX + 10, -7);
      ctx.strokeStyle = template.correctColor;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else if (showCross) {
      const crossX = -boxW / 2 + (isHexStyle ? 54 : 44);
      ctx.beginPath();
      ctx.arc(crossX, 0, 20, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(crossX - 7, -7);
      ctx.lineTo(crossX + 7, 7);
      ctx.moveTo(crossX + 7, -7);
      ctx.lineTo(crossX - 7, 7);
      ctx.strokeStyle = wrongColor;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Inside-Box Option Image (insideRight, insideLeft, insideTop)
    let insideThumbReserveRight = 0;
    let insideThumbReserveLeft = 0;
    let textZoneCenterY = 0;
    let textZoneAvailH = Math.max(36, boxH - 16);

    if (optImg && (optImgPlace === 'insideRight' || optImgPlace === 'insideLeft' || optImgPlace === 'insideTop')) {
      const natAsp = (optImg.naturalWidth || 1) / Math.max(1, optImg.naturalHeight || 1);
      ctx.save();
      traceBoxPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, template.optionBorderRadius, boxStyle);
      ctx.clip();

      if (optImgPlace === 'insideTop') {
        const topH = Math.max(46, Math.min(boxH * 0.64, boxH * 0.48 * optImgScaleTotal));
        const topW = Math.min(boxW - 24, Math.max(topH * 1.15, topH * natAsp));
        const ix = -topW / 2 + optImgOffX;
        const iy = -boxH / 2 + 10 + optImgOffY;
        ctx.save();
        drawRoundedRect(ctx, ix, iy, topW, topH, Math.min(optImgRad, topH / 2));
        ctx.clip();
        drawImageWithFit(
          ctx,
          optImg,
          optImg.naturalWidth || optImg.width || 1,
          optImg.naturalHeight || optImg.height || 1,
          ix,
          iy,
          topW,
          topH,
          optImgFit
        );
        ctx.restore();
        drawRoundedRect(ctx, ix, iy, topW, topH, Math.min(optImgRad, topH / 2));
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();

        const remTop = -boxH / 2 + 10 + topH + 6;
        textZoneCenterY = (remTop + boxH / 2 - 6) / 2;
        textZoneAvailH = Math.max(32, boxH / 2 - 6 - remTop);
      } else {
        const thumbH = Math.max(36, Math.min(boxH - 14, (boxH - 22) * optImgScaleTotal));
        const thumbW = Math.min(boxW * 0.45, Math.max(thumbH * 0.9, thumbH * Math.min(1.5, natAsp)));
        const padEdge = isHexStyle ? 34 : 16;
        const ix =
          (optImgPlace === 'insideRight'
            ? boxW / 2 - (hasBadge ? badgeMarginRight + badgeSize + 12 : padEdge) - thumbW
            : -boxW / 2 + (showCheck || showCross ? iconReserve - 6 : padEdge)) + optImgOffX;
        const iy = -thumbH / 2 + optImgOffY;

        ctx.save();
        drawRoundedRect(ctx, ix, iy, thumbW, thumbH, Math.min(optImgRad, thumbH / 2));
        ctx.clip();
        drawImageWithFit(
          ctx,
          optImg,
          optImg.naturalWidth || optImg.width || 1,
          optImg.naturalHeight || optImg.height || 1,
          ix,
          iy,
          thumbW,
          thumbH,
          optImgFit
        );
        ctx.restore();
        drawRoundedRect(ctx, ix, iy, thumbW, thumbH, Math.min(optImgRad, thumbH / 2));
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (optImgPlace === 'insideRight') {
          insideThumbReserveRight = thumbW + 14;
        } else {
          insideThumbReserveLeft = thumbW + 14;
        }
      }
      ctx.restore();
    }

    const optText =
      slide.options[i] ||
      (isTrueFalse
        ? i === 0
          ? 'صح'
          : 'خطأ'
        : isClues
          ? `تلميح ${i + 1}`
          : isVersus
            ? `الطرف ${i + 1}`
            : `الخيار ${i + 1}`);
    const optHasMath = hasMathSyntax(optText);

    let optFontSize = isWide
      ? Math.min(50, Math.max(34, template.optionFontSize))
      : template.optionFontSize;

    if (effectiveOptH < 105) {
      optFontSize = Math.min(optFontSize, Math.round(effectiveOptH * 0.42));
    }
    if (optImg && optImgPlace === 'insideTop') {
      optFontSize = Math.min(optFontSize, Math.max(24, Math.round(textZoneAvailH * 0.56)));
    }

    if (isTrueFalse) {
      optFontSize = Math.round(optFontSize * 1.15);
    } else if (isVersus) {
      optFontSize = Math.round(optFontSize * (optText.length > 18 ? 0.94 : 1.08));
    } else if (isClues) {
      optFontSize = Math.round(optFontSize * (optText.length > 42 ? 0.8 : 0.92));
    } else if (isChannelLayout) {
      if (optText.length > 60) optFontSize = Math.round(optFontSize * 0.62);
      else if (optText.length > 35) optFontSize = Math.round(optFontSize * 0.78);
    }

    const leftPad = (showCheck || showCross ? iconReserve : isHexStyle ? 38 : 22) + insideThumbReserveLeft;
    const rightPad = (hasBadge ? rightReserve : isHexStyle ? 38 : 22) + insideThumbReserveRight;
    const textMaxW = Math.max(84, boxW - leftPad - rightPad);
    const centerTextX = (leftPad - rightPad) / 2;
    const optColor =
      optImg && optImgPlace === 'coverFill'
        ? '#FFFFFF'
        : (isRevealed && isCorrect) || isWrongRed
          ? '#FFFFFF'
          : isSpokenHighlight
            ? spokenUseLightText
              ? '#FFFFFF'
              : '#0B0F17'
            : template.optionTextColor;

    if (optHasMath) {
      drawSmartQuizText(
        ctx,
        optText,
        centerTextX,
        textZoneCenterY,
        textMaxW,
        optFontSize,
        fontStack,
        700,
        optColor,
        2
      );
    } else {
      ctx.font = `${isTrueFalse || isVersus ? 800 : 700} ${optFontSize}px ${fontStack}`;
      const optDir = resolveCanvasDirection(optText);
      ctx.direction = optDir;
      ctx.fillStyle = optColor;

      const safeTextMaxW = textMaxW;
      let optLines = wrapArabicText(ctx, optText, safeTextMaxW);
      const maxVisibleLines =
        optImg && optImgPlace === 'insideTop'
          ? 2
          : template.autoFitText && boxH >= 130
            ? 3
            : 2;
      if (template.autoFitText || (optImg && (insideThumbReserveLeft > 0 || insideThumbReserveRight > 0 || optImgPlace === 'insideTop'))) {
        const availOptH = textZoneAvailH;
        while (
          optFontSize > 20 &&
          (optLines.length > maxVisibleLines ||
            optLines.length * (optFontSize * 1.25) > availOptH)
        ) {
          optFontSize -= 2;
          ctx.font = `${isTrueFalse || isVersus ? 800 : 700} ${optFontSize}px ${fontStack}`;
          optLines = wrapArabicText(ctx, optText, safeTextMaxW);
        }
      }
      const renderedOptLines = optLines.slice(0, maxVisibleLines);
      const optLineH = optFontSize * 1.25;
      const optStartY = textZoneCenterY - ((renderedOptLines.length - 1) * optLineH) / 2;

      const alignMode = template.optionTextAlign || 'auto';
      const resolvedAlign: 'center' | 'right' | 'left' =
        alignMode === 'center'
          ? 'center'
          : alignMode === 'right'
            ? 'right'
            : alignMode === 'left'
              ? 'left'
              : isClues
                ? optDir === 'ltr'
                  ? 'left'
                  : 'right'
                : ((isChannelLayout || template.optionsLayout === 'grid2x2') && !hasBadge) ||
                    isTwoOptionSideBySide ||
                    (optImg && optImgPlace === 'insideTop')
                  ? 'center'
                  : optDir === 'ltr'
                    ? 'left'
                    : 'right';

      if (resolvedAlign === 'center') {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (enhanced) {
          ctx.fillStyle =
            isRevealed || isColorDark(effectiveFillHex) || (optImg && optImgPlace === 'coverFill')
              ? 'rgba(0,0,0,0.45)'
              : 'rgba(255,255,255,0.28)';
          renderedOptLines.forEach((line, lIdx) => {
            ctx.fillText(line, centerTextX, optStartY + lIdx * optLineH + 2);
          });
        }
        ctx.fillStyle = optColor;
        renderedOptLines.forEach((line, lIdx) => {
          ctx.fillText(line, centerTextX, optStartY + lIdx * optLineH);
        });
      } else if (resolvedAlign === 'left') {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const textLeftX = -boxW / 2 + leftPad;
        renderedOptLines.forEach((line, lIdx) => {
          ctx.fillText(line, textLeftX, optStartY + lIdx * optLineH);
        });
      } else {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const textRightX = boxW / 2 - rightPad;
        renderedOptLines.forEach((line, lIdx) => {
          ctx.fillText(line, textRightX, optStartY + lIdx * optLineH);
        });
      }
    }

    if (isFakeDecoy || (isFakeoutSlide && isRevealed && isCorrect && revealElapsed < 1.25)) {
      const twistLabel = isFakeDecoy ? 'لحظة... أم هذا؟ 🤔' : 'خدعة! الصح هو ✓';
      const twistBg = isFakeDecoy ? '#f59e0b' : '#16a34a';
      ctx.save();
      ctx.font = `900 ${isWide ? 18 : 20}px ${fontStack}`;
      ctx.direction = 'rtl';
      const tw = Math.min(boxW - 24, ctx.measureText(twistLabel).width + 32);
      const th = 32;
      drawRoundedRect(ctx, -tw / 2, -boxH / 2 - th / 2 - 2, tw, th, 10);
      ctx.fillStyle = twistBg;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = isFakeDecoy ? '#0b0f17' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(twistLabel, 0, -boxH / 2 - 1);
      ctx.restore();
    }

    ctx.restore();
  }
  }

  // 5.2 Versus Mode Center "VS" Medallion
  if (isVersus && layoutOptions.items.length >= 2) {
    const opt2Prog = clamp01((localTime - tOptionStarts[1]) / animDuration);
    if (opt2Prog > 0) {
      const vsX = (layoutOptions.items[0].centerX + layoutOptions.items[1].centerX) / 2;
      const vsY = (layoutOptions.items[0].centerY + layoutOptions.items[1].centerY) / 2;
      const vsScale = easeOutBack(opt2Prog) * (isSuspending ? 1 + 0.06 * Math.abs(Math.sin(((localTime - tSuspenseStart) / 0.4) * Math.PI)) : 1);
      ctx.save();
      ctx.globalAlpha *= opt2Prog;
      ctx.translate(vsX, vsY);
      ctx.scale(vsScale, vsScale);
      const vsRadius = isWide ? 38 : 42;
      ctx.beginPath();
      ctx.arc(0, 0, vsRadius + 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fill();

      const vsGrad = ctx.createLinearGradient(-vsRadius, -vsRadius, vsRadius, vsRadius);
      vsGrad.addColorStop(0, '#F59E0B');
      vsGrad.addColorStop(1, '#DC2626');
      ctx.beginPath();
      ctx.arc(0, 0, vsRadius, 0, Math.PI * 2);
      ctx.fillStyle = vsGrad;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.direction = 'ltr';
      ctx.font = `900 ${isWide ? 30 : 32}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', 0, 2);
      ctx.restore();
    }
  }

  // 5.3 Clues Mode Final Answer Reveal Card (centered cleanly inside options area)
  if (isClues && isRevealed) {
    const cardPop = easeOutBack(clamp01(revealElapsed / 0.38));
    const cardAlpha = clamp01(revealElapsed / 0.22);
    const ansX = layoutOptions.areaCenterX;
    const ansY = layoutOptions.startPx + layoutOptions.totalH / 2;
    const ansW = Math.min(layoutOptions.totalW, isWide ? 980 : 920);
    const ansH = Math.min(layoutOptions.totalH - 12, Math.max(175, isWide ? 190 : 230));
    correctOriginX = ansX;
    correctOriginY = ansY;

    ctx.save();
    ctx.globalAlpha *= cardAlpha;
    ctx.translate(ansX, ansY);
    ctx.scale(0.84 + 0.16 * cardPop, 0.84 + 0.16 * cardPop);

    drawRoundedRect(ctx, -ansW / 2 - 8, -ansH / 2 - 8, ansW + 16, ansH + 16, 34);
    ctx.fillStyle = hexToRgba(template.correctColor, 0.34);
    ctx.fill();

    drawStyledBoxContainer(ctx, {
      x: -ansW / 2,
      y: -ansH / 2,
      w: ansW,
      h: ansH,
      radius: 28,
      fillColorHex: template.correctColor,
      fillRgba: hexToRgba(template.correctColor, 0.98),
      opacity: 0.98,
      borderColor: '#FFFFFF',
      borderWidth: 5,
      boxStyle,
      borderStyle: 'solid',
      boxGloss: true,
      enhanced: true,
      shadowIntensity: 1.1,
      glowIntensity: 0.45,
      drawFill: true,
      drawBorder: true,
    });

    const clueAnswer = (slide.options[3] || slide.explanationText || 'الإجابة').trim();
    const clueIsLtr = resolveCanvasDirection(clueAnswer) === 'ltr';
    ctx.font = `800 ${isWide ? 28 : 30}px ${fontStack}`;
    ctx.direction = clueIsLtr ? 'ltr' : 'rtl';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clueIsLtr ? '✓ Correct Answer' : '✓ الإجابة الصحيحة', 0, -ansH * 0.25);

    if (hasMathSyntax(clueAnswer)) {
      drawSmartQuizText(
        ctx,
        clueAnswer,
        0,
        ansH * 0.12,
        ansW - 72,
        isWide ? 52 : 58,
        fontStack,
        900,
        '#FFFFFF',
        2
      );
    } else {
      let aFont = isWide ? 52 : 58;
      ctx.font = `900 ${aFont}px ${fontStack}`;
      ctx.direction = resolveCanvasDirection(clueAnswer);
      let aLines = wrapArabicText(ctx, clueAnswer, ansW - 72);
      while (aFont > 28 && (aLines.length > 2 || aLines.length * aFont * 1.25 > ansH * 0.54)) {
        aFont -= 2;
        ctx.font = `900 ${aFont}px ${fontStack}`;
        aLines = wrapArabicText(ctx, clueAnswer, ansW - 72);
      }
      const lineH = aFont * 1.22;
      const startY = ansH * 0.1 - ((aLines.length - 1) * lineH) / 2;
      ctx.fillStyle = '#FFFFFF';
      aLines.slice(0, 2).forEach((ln, lIdx) => {
        ctx.fillText(ln, 0, startY + lIdx * lineH);
      });
    }
    ctx.restore();
  }
  } // end !template.hiddenLayers?.options

  // 6. Countdown Timer (#tm) — Enters after options (default), supports flexible placement & disappears cleanly before answer reveal
  const timerVisMode: TimerVisibilityMode =
    template.timerVisibilityMode || 'afterOptionsBeforeAnswer';
  const enterStart =
    timerVisMode === 'fromQuestion' ? tQuestionStart + 0.55 : tThinkingStart;
  const susWindow = Math.max(0, tRevealStart - tTimerExitStart);

  let timerExitStart = tRevealStart;
  let timerExitEnd = tRevealStart;
  if (timerVisMode !== 'untilReveal') {
    if (susWindow >= 0.22) {
      timerExitStart = tTimerExitStart;
      timerExitEnd = Math.min(tRevealStart - 0.03, tTimerExitStart + 0.22);
    } else {
      timerExitStart = Math.max(enterStart + 0.1, tRevealStart - 0.2);
      timerExitEnd = Math.max(timerExitStart + 0.05, tRevealStart - 0.02);
    }
  }

  const showTimer =
    !template.hiddenLayers?.timer &&
    layoutTimer.enabled &&
    localTime >= enterStart &&
    localTime < timerExitEnd;

  if (showTimer) {
    const isThinking = localTime >= tThinkingStart && localTime < tTimerExitStart;
    const enterProg = clamp01((localTime - enterStart) / 0.22);
    const exitProg =
      timerVisMode === 'untilReveal' || localTime <= timerExitStart
        ? 0
        : clamp01((localTime - timerExitStart) / Math.max(0.05, timerExitEnd - timerExitStart));
    const visAlpha = easeOutCubic(enterProg) * (1 - easeOutCubic(exitProg));

    const slideThinkingDur = schedule.thinkingDuration;
    const elapsedThink = isThinking
      ? Math.min(slideThinkingDur, localTime - tThinkingStart)
      : localTime < tThinkingStart
        ? 0
        : slideThinkingDur;
    const remaining = Math.max(0, slideThinkingDur - elapsedThink);
    const ratio = clamp01(remaining / Math.max(0.01, slideThinkingDur));
    const urgentThreshold = Math.max(1, Math.min(10, template.timerUrgentThreshold ?? 3));
    const urgentColor = template.timerUrgentColor?.trim() || '#EF4444';
    const urgentEnabled = template.timerUrgentPulse !== false;
    const urgentMode = template.timerUrgentColorMode || 'instant';
    const isUrgent = isThinking && remaining <= urgentThreshold && urgentEnabled;
    const urgentMix = !isUrgent
      ? 0
      : urgentMode === 'gradual'
        ? 0.18 + 0.82 * clamp01((urgentThreshold - remaining) / Math.max(0.35, urgentThreshold))
        : urgentMode === 'flash'
          ? Math.sin(elapsedThink * Math.PI * 4) >= 0
            ? 1
            : 0.12
          : 1;
    const urgentPulse = isUrgent
      ? 1 +
        (0.04 + 0.03 * urgentMix) *
          Math.pow(Math.max(0, Math.sin(elapsedThink * Math.PI * 2)), 2)
      : 1;

    const timerOpacity = clamp01(template.timerOpacity ?? 1);
    const isAroundQ = layoutTimer.placement === 'aroundQuestion';
    const matchBg = template.timerMatchBackground !== false;
    const timerBoxHex = matchBg
      ? template.questionBoxColor || template.timerBgColor || '#F2E3BA'
      : template.timerBgColor || '#F2E3BA';
    const rawTimerColor = (template.timerColor || '#000000').trim();
    const effectiveTimerColor = matchBg
      ? isColorDark(timerBoxHex) &&
        (rawTimerColor.toLowerCase() === '#000000' || rawTimerColor === '#000')
        ? '#FFFFFF'
        : !isColorDark(timerBoxHex) &&
            (rawTimerColor.toLowerCase() === '#ffffff' || rawTimerColor === '#fff')
          ? '#0f172a'
          : rawTimerColor
      : rawTimerColor;
    const activeAccentColor = isUrgent
      ? lerpHexColor(effectiveTimerColor, urgentColor, urgentMix)
      : effectiveTimerColor;
    const customBorderColor = template.timerBorderColor?.trim();
    const baseStrokeColor = customBorderColor || template.questionBorderColor || '#FFFFFF';
    const timerStrokeColor = isUrgent
      ? lerpHexColor(baseStrokeColor, urgentColor, urgentMix)
      : baseStrokeColor;
    const customBorderW = template.timerBorderWidth ?? -1;
    const timerStrokeWidth =
      customBorderW >= 0
        ? customBorderW
        : Math.max(3, Math.min(5, template.questionBorderWidth || 4));
    const unitSuffix = template.timerUnitSuffix ?? '';

    if (isAroundQ) {
      // Animated perimeter progress ring framing the Question Box
      const pad = 12;
      const rx = layoutQuestion.centerX - layoutQuestion.w / 2 - pad;
      const ry = layoutQuestion.centerY - layoutQuestion.h / 2 - pad;
      const rw = layoutQuestion.w + pad * 2;
      const rh = layoutQuestion.h + pad * 2;
      const rad = Math.min(rw / 2, rh / 2, (template.questionBorderRadius || 24) + pad);

      ctx.save();
      ctx.globalAlpha *= visAlpha * timerOpacity;
      drawRoundedRect(ctx, rx, ry, rw, rh, rad);
      ctx.strokeStyle = darkBg ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.16)';
      ctx.lineWidth = 7;
      ctx.stroke();

      const straightW = Math.max(0, rw - 2 * rad);
      const straightH = Math.max(0, rh - 2 * rad);
      const perimeter = 2 * straightW + 2 * straightH + 2 * Math.PI * rad;
      if (ratio > 0.01 && perimeter > 0) {
        const aroundColor = isUrgent
          ? lerpHexColor(customBorderColor || effectiveTimerColor, urgentColor, urgentMix)
          : customBorderColor || effectiveTimerColor;
        drawRoundedRect(ctx, rx, ry, rw, rh, rad);
        ctx.strokeStyle = aroundColor;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.setLineDash([perimeter * ratio, perimeter * (1 - ratio) + 10]);
        ctx.shadowColor = aroundColor;
        ctx.shadowBlur = isUrgent ? 10 + 10 * urgentMix : 10;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha *= visAlpha * timerOpacity;
    const anchorTimerX = isAroundQ ? layoutQuestion.centerX : layoutTimer.centerX;
    const anchorTimerY = isAroundQ
      ? layoutQuestion.centerY + layoutQuestion.h / 2 + 12
      : layoutTimer.centerY;
    ctx.translate(anchorTimerX, anchorTimerY);
    const aroundScale = isAroundQ ? 0.78 : 1;
    const s =
      (0.84 + 0.16 * easeOutBack(enterProg)) *
      (1 - 0.22 * exitProg) *
      layoutTimer.effectiveScale *
      aroundScale *
      urgentPulse;
    ctx.scale(s, s);

    const secDisplay = isThinking
      ? Math.max(1, Math.ceil(remaining))
      : localTime < tThinkingStart
        ? Math.max(1, Math.ceil(slideThinkingDur))
        : 0;
    const secLabel = `${secDisplay}${unitSuffix}`;
    const secFrac = isThinking ? elapsedThink - Math.floor(elapsedThink) : 1;
    const popScale = isThinking
      ? 1 + 0.14 * (1 - easeOutCubic(Math.min(1, secFrac / 0.24)))
      : 1;

    if (template.timerStyle === 'channelBox') {
      const boxW = isWide ? 124 : 142;
      const boxH = isWide ? 98 : 114;

      drawStyledBoxContainer(ctx, {
        x: -boxW / 2,
        y: -boxH / 2,
        w: boxW,
        h: boxH,
        radius: 26,
        fillColorHex: timerBoxHex,
        fillRgba: hexToRgba(timerBoxHex, matchBg ? 0.92 : 0.98),
        opacity: matchBg ? 0.92 : 0.98,
        borderColor: timerStrokeColor,
        borderWidth: timerStrokeWidth,
        boxStyle: boxStyle === 'millionaireHex' || boxStyle === 'ticket' ? 'bevel3d' : boxStyle,
        borderStyle: isUrgent ? 'solid' : borderStyle,
        boxGloss: template.boxGloss,
        enhanced,
        shadowIntensity: Math.min(1, shadowIntensity),
        glowIntensity: isUrgent ? Math.max(0.45, glowIntensity) : glowIntensity,
        isHighlighted: isUrgent,
        shadowOffsetY: 6,
        drawFill: true,
        drawBorder: timerStrokeWidth > 0,
      });

      ctx.save();
      if (!isThinking && localTime < tThinkingStart) {
        ctx.globalAlpha *= 0.65;
      }
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `900 ${(unitSuffix ? (isWide ? 50 : 58) : isWide ? 64 : 74)}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isColorDark(timerBoxHex) ? 'rgba(0, 0, 0, 0.35)' : 'rgba(0, 0, 0, 0.12)';
      ctx.fillText(secLabel, 0, 6);
      ctx.fillStyle = activeAccentColor;
      ctx.fillText(secLabel, 0, 2);
      ctx.restore();
    } else if (template.timerStyle === 'hexBadge') {
      const boxW = isWide ? 128 : 144;
      const boxH = isWide ? 100 : 116;

      drawStyledBoxContainer(ctx, {
        x: -boxW / 2,
        y: -boxH / 2,
        w: boxW,
        h: boxH,
        radius: 24,
        fillColorHex: timerBoxHex,
        fillRgba: hexToRgba(timerBoxHex, 0.96),
        opacity: 0.96,
        borderColor: isUrgent
          ? lerpHexColor(customBorderColor || '#FACC15', urgentColor, urgentMix)
          : customBorderColor || '#FACC15',
        borderWidth: customBorderW >= 0 ? customBorderW : 4,
        boxStyle: 'millionaireHex',
        borderStyle: isUrgent && urgentMix > 0.5 ? 'solid' : 'gradientGold',
        boxGloss: true,
        enhanced: true,
        shadowIntensity: Math.min(1.2, shadowIntensity),
        glowIntensity: isUrgent ? Math.max(0.25 + 0.3 * urgentMix, glowIntensity) : Math.max(0.25, glowIntensity),
        isHighlighted: isUrgent && urgentMix > 0.35,
        shadowOffsetY: 6,
        drawFill: true,
        drawBorder: (customBorderW >= 0 ? customBorderW : 4) > 0,
      });

      ctx.save();
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `900 ${unitSuffix ? (isWide ? 44 : 52) : isWide ? 56 : 64}px 'JetBrains Mono', ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isColorDark(timerBoxHex) ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.14)';
      ctx.fillText(secLabel, 0, 5);
      ctx.fillStyle = activeAccentColor;
      ctx.fillText(secLabel, 0, 2);
      ctx.restore();
    } else if (template.timerStyle === 'neonRing') {
      const radius = isWide ? 47 : 54;
      const baseRingColor = customBorderColor || '#22D3EE';
      const ringColor = isUrgent ? lerpHexColor(baseRingColor, urgentColor, urgentMix) : baseRingColor;
      const neonTextColor = isUrgent
        ? lerpHexColor(matchBg ? '#FFFFFF' : effectiveTimerColor, urgentColor, urgentMix)
        : matchBg
          ? '#FFFFFF'
          : effectiveTimerColor;

      ctx.save();
      ctx.shadowColor = ringColor;
      ctx.shadowBlur = isUrgent ? 18 + 10 * urgentMix : 18;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = matchBg ? 'rgba(7, 11, 24, 0.88)' : hexToRgba(timerBoxHex, 0.92);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 9;
      ctx.stroke();

      if (ratio > 0.01) {
        ctx.beginPath();
        ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `900 ${unitSuffix ? (isWide ? 34 : 40) : isWide ? 42 : 48}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = neonTextColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(secLabel, 0, 2);
      ctx.restore();
    } else if (template.timerStyle === 'pillCountdown') {
      const pillW = isWide ? 210 : 236;
      const pillH = isWide ? 74 : 84;
      drawStyledBoxContainer(ctx, {
        x: -pillW / 2,
        y: -pillH / 2,
        w: pillW,
        h: pillH,
        radius: pillH / 2,
        fillColorHex: timerBoxHex,
        fillRgba: hexToRgba(timerBoxHex, 0.94),
        opacity: 0.94,
        borderColor: timerStrokeColor,
        borderWidth: customBorderW >= 0 ? customBorderW : 3.5,
        boxStyle: 'pill3d',
        borderStyle: isUrgent && urgentMix > 0.5 ? 'solid' : borderStyle,
        boxGloss: true,
        enhanced: true,
        shadowIntensity: Math.min(1, shadowIntensity),
        glowIntensity: isUrgent ? Math.max(0.4 * urgentMix, glowIntensity) : glowIntensity,
        drawFill: true,
        drawBorder: (customBorderW >= 0 ? customBorderW : 3.5) > 0,
      });

      const trackW = pillW - 56;
      const trackX = -trackW / 2;
      const trackY = pillH / 2 - 17;
      drawRoundedRect(ctx, trackX, trackY, trackW, 7, 3.5);
      ctx.fillStyle = isColorDark(timerBoxHex) ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
      ctx.fill();

      const baseBarColor = template.correctColor || '#00B050';
      const fillW = Math.max(8, trackW * ratio);
      drawRoundedRect(ctx, trackX + (trackW - fillW), trackY, fillW, 7, 3.5);
      ctx.fillStyle = isUrgent ? lerpHexColor(baseBarColor, urgentColor, urgentMix) : baseBarColor;
      ctx.fill();

      ctx.save();
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `900 ${isWide ? 38 : 42}px 'JetBrains Mono', ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = activeAccentColor;
      ctx.fillText(unitSuffix ? secLabel : `${secDisplay}s`, 0, -6);
      ctx.restore();
    } else if (template.timerStyle === 'bar') {
      const barW = layoutTimer.boxW / Math.max(0.01, layoutTimer.effectiveScale);
      const barH = 22;
      const barX = -barW / 2;
      const barY = -barH / 2 + 16;

      drawRoundedRect(ctx, barX, barY, barW, barH, 11);
      ctx.fillStyle = darkBg ? 'rgba(255, 255, 255, 0.18)' : 'rgba(0, 0, 0, 0.14)';
      ctx.fill();

      const fillW = Math.max(20, barW * ratio);
      ctx.save();
      if (isUrgent) {
        ctx.shadowColor = activeAccentColor;
        ctx.shadowBlur = 14 * urgentMix;
      }
      drawRoundedRect(ctx, barX + (barW - fillW), barY, fillW, barH, 11);
      ctx.fillStyle = activeAccentColor;
      ctx.fill();
      ctx.restore();

      ctx.direction = 'ltr';
      ctx.font = `800 34px ${fontStack}`;
      ctx.fillStyle = activeAccentColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(secLabel, 0, barY - 6);
    } else if (template.timerStyle === 'circle') {
      const radius = isWide ? 44 : 50;
      const baseRingStroke = customBorderColor || effectiveTimerColor;
      const circleStrokeColor = isUrgent
        ? lerpHexColor(baseRingStroke, urgentColor, urgentMix)
        : baseRingStroke;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(timerBoxHex, matchBg ? 0.85 : 0.96);
      ctx.fill();
      ctx.strokeStyle = isColorDark(timerBoxHex) ? 'rgba(255, 255, 255, 0.24)' : 'rgba(0, 0, 0, 0.16)';
      ctx.lineWidth = 9;
      ctx.stroke();

      if (ratio > 0.01) {
        ctx.save();
        if (isUrgent) {
          ctx.shadowColor = circleStrokeColor;
          ctx.shadowBlur = 12 * urgentMix;
        }
        ctx.beginPath();
        ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.strokeStyle = circleStrokeColor;
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `800 ${unitSuffix ? (isWide ? 30 : 35) : isWide ? 36 : 42}px 'JetBrains Mono', ${fontStack}`;
      ctx.fillStyle = activeAccentColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(secLabel, 0, 2);
      ctx.restore();
    } else if (template.timerStyle === 'digits') {
      const pillColor = activeAccentColor;
      ctx.save();
      ctx.scale(popScale, popScale);
      ctx.direction = 'ltr';
      ctx.font = `900 ${unitSuffix ? (isWide ? 66 : 78) : isWide ? 84 : 96}px 'JetBrains Mono', ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (isUrgent) {
        ctx.shadowColor = pillColor;
        ctx.shadowBlur = 18 * urgentMix;
      }
      ctx.fillStyle = darkBg ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.16)';
      ctx.fillText(secLabel, 0, 5);
      ctx.fillStyle = pillColor;
      ctx.fillText(secLabel, 0, 0);
      ctx.restore();
    }

    ctx.restore();

    if (template.timerUrgentRushBanner && isUrgent) {
      const rushText = (template.timerUrgentRushText || 'الوقت ينفد! 🔥').trim() || 'الوقت ينفد! 🔥';
      const rushBeat = 0.5 + 0.5 * Math.sin(elapsedThink * Math.PI * 4);
      const bannerW = Math.min(isWide ? 360 : 340, Math.max(220, rushText.length * 16 + 72));
      const bannerH = 44;
      const rawBannerY = anchorTimerY - (isAroundQ ? 58 : 74) - rushBeat * 4;
      const bannerY = Math.max(isWide ? 54 : 110, rawBannerY);
      const bannerX = Math.max(bannerW / 2 + 24, Math.min(W - bannerW / 2 - 24, anchorTimerX));

      ctx.save();
      ctx.globalAlpha *= visAlpha * (0.86 + 0.14 * rushBeat);
      ctx.translate(bannerX, bannerY);
      const rushScale = 1 + 0.04 * rushBeat;
      ctx.scale(rushScale, rushScale);
      ctx.shadowColor = urgentColor;
      ctx.shadowBlur = 18;
      drawRoundedRect(ctx, -bannerW / 2, -bannerH / 2, bannerW, bannerH, 22);
      ctx.fillStyle = urgentColor;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.direction = 'rtl';
      ctx.font = `900 24px ${fontStack}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rushText, 0, 1);
      ctx.restore();
    }
  }

  // 7. Layer 7: Optional Explanation Note & Verified Source on Reveal
  const isDragPreviewExplanation =
    isPreview && Boolean(interactiveState?.dragMode) && !isRevealed;
  if ((isRevealed || isDragPreviewExplanation) && layoutExplanation) {
    const expMaxDur = Math.max(0, template.explanationDuration ?? 0);
    const expHoldAlpha =
      isRevealed && expMaxDur > 0 && revealElapsed > expMaxDur - 0.25
        ? clamp01(1 - (revealElapsed - (expMaxDur - 0.25)) / 0.25)
        : 1;
    const expAlpha = isRevealed
      ? clamp01(revealElapsed / 0.35) * expHoldAlpha
      : interactiveState?.activeTarget === 'explanation'
        ? 0.92
        : 0.58;
    if (expAlpha > 0.01) {
      const expBg = template.explanationBgColor?.trim() || template.correctColor;
      const expFg = template.explanationTextColor?.trim() || '#FFFFFF';
      const {
        x: boxX,
        y: boxY,
        boxW: expBoxW,
        boxH: expBoxH,
        centerX: expCenterX,
        centerY: textCenterY,
        lines: expLines,
        hasMath: expHasMath,
        fontSize: expFontSize,
        text: expTextTrimmed,
        sourceText,
        fontStack: expFontStack,
        cardStyle: expCardStyle,
      } = layoutExplanation;

      ctx.save();
      ctx.globalAlpha *= expAlpha;
      const maxW = expBoxW - 48;
      const lineH = expFontSize + 10;

      if (expCardStyle === 'minimal') {
        drawRoundedRect(ctx, boxX, boxY, expBoxW, expBoxH, 16);
        ctx.fillStyle = 'rgba(11, 15, 23, 0.72)';
        ctx.fill();
        ctx.strokeStyle = hexToRgba(expBg, 0.8);
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (expCardStyle === 'pill') {
        drawRoundedRect(ctx, boxX, boxY, expBoxW, expBoxH, expBoxH / 2);
        ctx.fillStyle = hexToRgba(expBg, 0.94);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else {
        drawRoundedRect(ctx, boxX, boxY, expBoxW, expBoxH, 24);
        ctx.fillStyle = hexToRgba(expBg, 0.94);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      const mainTextCenterY = sourceText ? textCenterY - 14 : textCenterY;
      if (expHasMath) {
        drawSmartQuizText(
          ctx,
          expTextTrimmed,
          expCenterX,
          mainTextCenterY,
          maxW,
          expFontSize,
          expFontStack,
          700,
          expFg,
          2
        );
      } else {
        ctx.font = `700 ${expFontSize}px ${expFontStack}`;
        ctx.direction = resolveCanvasDirection(expTextTrimmed);
        ctx.fillStyle = expFg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const startLineY = mainTextCenterY - ((expLines.length - 1) * lineH) / 2;
        expLines.forEach((line, idx) => {
          ctx.fillText(line, expCenterX, startLineY + idx * lineH);
        });
      }

      if (sourceText) {
        const srcY = boxY + expBoxH - 22;
        ctx.font = `700 20px ${expFontStack}`;
        ctx.direction = resolveCanvasDirection(sourceText);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          resolveCanvasDirection(sourceText) === 'ltr'
            ? `Source: ${sourceText}`
            : `المصدر: ${sourceText}`,
          expCenterX,
          srcY
        );
      }
      ctx.restore();
    }
  }

  // 7.2 Optional Celebration Confetti Burst & Shockwave Ring on Answer Reveal
  if (isRevealed && template.revealShockwave && revealElapsed <= 0.75) {
    const p = clamp01(revealElapsed / 0.72);
    const easeP = easeOutCubic(p);
    const ringAlpha = (1 - p) * 0.85;
    if (ringAlpha > 0.02) {
      ctx.save();
      const maxRadius = isWide ? 420 : 460;
      const r1 = 48 + easeP * maxRadius;
      const r2 = 24 + easeOutCubic(clamp01((revealElapsed - 0.08) / 0.65)) * (maxRadius * 0.75);
      ctx.beginPath();
      ctx.arc(correctOriginX, correctOriginY, r1, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(template.correctColor || '#00B050', ringAlpha);
      ctx.lineWidth = Math.max(3, (1 - p) * 18);
      ctx.shadowColor = template.correctColor || '#00B050';
      ctx.shadowBlur = 24;
      ctx.stroke();

      if (revealElapsed > 0.08) {
        ctx.beginPath();
        ctx.arc(correctOriginX, correctOriginY, r2, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(250, 204, 21, ${(ringAlpha * 0.75).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, (1 - p) * 10);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  if (isRevealed && template.revealConfetti) {
    drawRevealConfetti(ctx, correctOriginX, correctOriginY, revealElapsed);
  }

  // 7.3 Comment-Bait Cliffhanger Banner (replaces answer reveal on cliffhanger slides)
  if (isCliffhangerSlide && rawRevealed) {
    const cliffPop = easeOutBack(clamp01(revealElapsed / 0.34));
    const cliffPulse = 1 + 0.028 * Math.sin(revealElapsed * 6);
    const bannerW = Math.min(W - 96, isWide ? 820 : 860);
    const bannerH = isWide ? 116 : 128;
    const bannerY = Math.min(
      H - (isWide ? 115 : 220),
      layoutOptions.startPx + layoutOptions.totalH + bannerH / 2 + 26
    );
    ctx.save();
    ctx.globalAlpha *= clamp01(revealElapsed / 0.22);
    ctx.translate(W / 2, bannerY);
    ctx.scale(cliffPop * cliffPulse, cliffPop * cliffPulse);

    drawRoundedRect(ctx, -bannerW / 2, -bannerH / 2, bannerW, bannerH, 28);
    const cGrad = ctx.createLinearGradient(-bannerW / 2, -bannerH / 2, bannerW / 2, bannerH / 2);
    cGrad.addColorStop(0, '#f59e0b');
    cGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = cGrad;
    ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${isWide ? 32 : 34}px ${fontStack}`;
    ctx.fillStyle = '#0b0f17';
    ctx.fillText('❓ الإجابة متروكة لك الآن!', 0, -19);
    ctx.font = `800 ${isWide ? 24 : 26}px ${fontStack}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('💬 اكتب إجابتك في التعليقات وتحدى أصدقاءك 👇', 0, 22);
    ctx.restore();
  }
  } // Close quiz-only branch

  // Close Global Scale Transform Scope
  ctx.restore();

  if (urgentVignetteAlpha > 0.01) {
    ctx.save();
    const urgVig = ctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.28,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.72
    );
    urgVig.addColorStop(0, 'rgba(239, 68, 68, 0)');
    urgVig.addColorStop(1, `rgba(220, 38, 38, ${urgentVignetteAlpha.toFixed(3)})`);
    ctx.fillStyle = urgVig;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // Close Slide-to-Slide Transition Scope
  ctx.restore();

  // Optional Viral Slide Transition Overlay Passes
  if (slideTrans !== 'none' && (transInProg < 1 || transOutProg > 0)) {
    const sweepProg = transOutProg > 0 ? transOutProg * 0.5 : 0.5 + transInProg * 0.5;
    if (slideTrans === 'wipeGold') {
      const beamX = -W * 0.25 + W * 1.5 * sweepProg;
      const beamAlpha = Math.sin(sweepProg * Math.PI) * 0.55;
      if (beamAlpha > 0.02) {
        ctx.save();
        const beamGrad = ctx.createLinearGradient(beamX - 180, 0, beamX + 180, H * 0.25);
        beamGrad.addColorStop(0, 'rgba(237, 214, 162, 0)');
        beamGrad.addColorStop(0.5, `rgba(255, 243, 176, ${beamAlpha.toFixed(3)})`);
        beamGrad.addColorStop(1, 'rgba(237, 214, 162, 0)');
        ctx.fillStyle = beamGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    } else if (slideTrans === 'glitchFlash') {
      const intensity = transOutProg > 0 ? transOutProg : 1 - transInProg;
      if (intensity > 0.04) {
        ctx.save();
        for (let b = 0; b < 5; b++) {
          const bandY = ((b * 0.21 + sweepProg * 1.7) % 1) * H;
          const bandH = 18 + (b % 3) * 16;
          ctx.fillStyle =
            b % 2 === 0
              ? `rgba(56, 189, 248, ${(0.28 * intensity).toFixed(3)})`
              : `rgba(244, 63, 94, ${(0.28 * intensity).toFixed(3)})`;
          ctx.fillRect(0, bandY, W, bandH);
        }
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.22 * intensity).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    } else if (slideTrans === 'shutterSplit') {
      const closeFrac = transOutProg > 0 ? easeOutCubic(transOutProg) * 0.5 : (1 - easeOutCubic(transInProg)) * 0.5;
      if (closeFrac > 0.01) {
        const bladeH = H * closeFrac;
        ctx.save();
        ctx.fillStyle = '#070a12';
        ctx.fillRect(0, 0, W, bladeH);
        ctx.fillRect(0, H - bladeH, W, bladeH);
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(0, bladeH - 4, W, 4);
        ctx.fillRect(0, H - bladeH, W, 4);
        ctx.restore();
      }
    } else if (slideTrans === 'whipPanBlur') {
      const streakAlpha = Math.sin(sweepProg * Math.PI) * 0.26;
      if (streakAlpha > 0.02) {
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${streakAlpha.toFixed(3)})`;
        for (let s = 0; s < 6; s++) {
          ctx.fillRect(0, (s + 0.5) * (H / 6), W, 6);
        }
        ctx.restore();
      }
    } else if (slideTrans === 'cinemaFlash') {
      const flashAlpha = Math.sin(sweepProg * Math.PI) * 0.48;
      if (flashAlpha > 0.02) {
        ctx.save();
        const fGrad = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, Math.max(W, H) * 0.72);
        fGrad.addColorStop(0, `rgba(255, 252, 232, ${flashAlpha.toFixed(3)})`);
        fGrad.addColorStop(0.65, `rgba(250, 204, 21, ${(flashAlpha * 0.42).toFixed(3)})`);
        fGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = fGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
  }

  // Viral 50/50 Split-Screen Bottom Gameplay / Satisfying Visual Loop
  drawSplitScreenBottomStage(ctx, template, globalTime, W, H, isPreview);

  // Subtle Floating Viewer Chat Reactions Overlay
  if (!template.hiddenLayers?.overlays) {
    drawLiveChatReactionsOverlay(ctx, template, slideIndex, localTime, isRevealed, W, H, fontStack);
  }

  // 7.5 Channel Brand Logo / Animated Watermark & Handle
  if (!template.hiddenLayers?.brand) {
    drawBrandWatermark(ctx, template, globalTime, W, H, fontStack);
  }

  // 7.8 Interactive Studio Presenter / Real Human AI Video Presenter Overlay
  let presenterRectForHitbox: { x: number; y: number; w: number; h: number } | null = null;
  const aiSlideTiming = computeAiPresenterFrameTiming(globalTime, slides, template, timing, audio);
  if (!template.hiddenLayers?.presenter && aiSlideTiming && template.aiPresenter?.enabled) {
    const pRect = resolveAiPresenterRect(
      template.aiPresenter,
      W,
      H,
      template.aspectRatio,
      template.wideLayoutMode
    );
    presenterRectForHitbox = pRect;
    drawAiPresenterVideoFrame(ctx, template, template.aiPresenter, pRect, fontStack, {
      videoTimeSec: aiSlideTiming.videoTimeSec,
      globalTime,
      isIdleAfterSpeech: aiSlideTiming.isIdleAfterSpeech,
    });
  } else if (
    !template.hiddenLayers?.presenter &&
    template.presenterEnabled &&
    slide.slideType !== 'stickmanScene' &&
    slide.slideType !== 'reminderKaraoke'
  ) {
    let pPhase: PresenterPhase = 'readingQuestion';
    let phaseElapsed = Math.max(0, localTime - tQuestionStart);
    if (isRevealed) {
      pPhase = 'reveal';
      phaseElapsed = revealElapsed;
    } else if (isCliffhangerSlide && rawRevealed) {
      pPhase = 'suspense';
      phaseElapsed = revealElapsed;
    } else if (localTime >= tSuspenseStart && localTime < tRevealStart) {
      pPhase = 'suspense';
      phaseElapsed = Math.max(0, localTime - tSuspenseStart);
    } else if (localTime >= tThinkingStart) {
      pPhase = 'thinking';
      phaseElapsed = Math.max(0, localTime - tThinkingStart);
    } else if (localTime >= tOptionStarts[0]) {
      pPhase = 'readingOptions';
      phaseElapsed = Math.max(0, localTime - tOptionStarts[0]);
    }
    const choreo = computePresenterChoreography(
      globalTime,
      template,
      pPhase,
      phaseElapsed,
      slide,
      schedule,
      localTime,
      {
        forcedPose: interactiveState?.demoPresenterPose ?? null,
        animClock: interactiveState?.demoPresenterAnimClock,
        isLivePlayback: interactiveState?.isLivePlayback ?? !isPreview,
      }
    );
    const pRect = resolveSlidePresenterRect(template, W, H);
    presenterRectForHitbox = pRect;
    drawPresenterHostFrame(ctx, template, choreo, pRect, fontStack);
  }

  // 7.6 Post-Answer Engagement Banner (Like / Subscribe / Comment between slides)
  if (schedule.tEngagementStart !== undefined && localTime >= schedule.tEngagementStart) {
    const engMeta = resolveSlideEngagementCta(slide, slideIndex, slides.length, template);
    if (engMeta.active) {
      const engElapsed = Math.max(0, localTime - schedule.tEngagementStart);
      const engDur = Math.max(1.2, schedule.engagementDuration ?? engMeta.durationSec ?? 2.4);
      const enterProg = clamp01(engElapsed / 0.28);
      const exitProg = engElapsed > engDur - 0.2 ? clamp01((engDur - engElapsed) / 0.2) : 1;
      const alpha = easeOutCubic(enterProg) * exitProg;
      if (alpha > 0.02) {
        const popScale = 0.88 + 0.12 * easeOutBack(enterProg);
        const bannerW = Math.min(W - 84, isWide ? 840 : 880);
        const bannerH = isWide ? 142 : 168;
        const captionLow =
          Boolean(template.showDynamicCaptions) && (template.dynamicCaptionY ?? 85) >= 75;
        const bannerCY = isWide
          ? captionLow
            ? H - 235
            : H - 155
          : captionLow
            ? H - 460
            : H - 350;

        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.translate(W / 2, bannerCY);
        ctx.scale(popScale, popScale);

        ctx.shadowColor = 'rgba(0, 176, 80, 0.36)';
        ctx.shadowBlur = 28;
        ctx.shadowOffsetY = 10;
        drawRoundedRect(ctx, -bannerW / 2, -bannerH / 2, bannerW, bannerH, 30);
        const bgGrad = ctx.createLinearGradient(-bannerW / 2, -bannerH / 2, bannerW / 2, bannerH / 2);
        bgGrad.addColorStop(0, 'rgba(15, 23, 42, 0.96)');
        bgGrad.addColorStop(1, 'rgba(6, 78, 59, 0.94)');
        ctx.fillStyle = bgGrad;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = '#d4a73a';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Action badges row (Like / Subscribe / Comment)
        const badges = [
          { emoji: '👍', label: 'لايك', bg: '#2563eb' },
          { emoji: '🔔', label: 'اشتراك', bg: '#dc2626' },
          { emoji: '💬', label: 'تعليق', bg: '#059669' },
        ];
        const badgeW = isWide ? 148 : 156;
        const badgeH = isWide ? 42 : 46;
        const badgeGap = 16;
        const totalRowW = badges.length * badgeW + (badges.length - 1) * badgeGap;
        const startX = -totalRowW / 2;
        const badgeY = -bannerH / 2 + (isWide ? 34 : 38);

        badges.forEach((b, bIdx) => {
          const pulse = 1 + 0.055 * Math.max(0, Math.sin(engElapsed * 7.2 - bIdx * 1.1));
          const cx = startX + bIdx * (badgeW + badgeGap) + badgeW / 2;
          ctx.save();
          ctx.translate(cx, badgeY);
          ctx.scale(pulse, pulse);
          drawRoundedRect(ctx, -badgeW / 2, -badgeH / 2, badgeW, badgeH, 21);
          ctx.fillStyle = b.bg;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.font = `800 ${isWide ? 22 : 24}px ${fontStack}`;
          ctx.direction = 'rtl';
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${b.emoji} ${b.label}`, 0, 2);
          ctx.restore();
        });

        // Main CTA text line
        const ctaText = engMeta.text;
        let fSize = isWide ? 30 : 32;
        ctx.font = `900 ${fSize}px ${fontStack}`;
        ctx.direction = 'rtl';
        while (fSize > 20 && ctx.measureText(ctaText).width > bannerW - 56) {
          fSize -= 2;
          ctx.font = `900 ${fSize}px ${fontStack}`;
        }
        ctx.fillStyle = '#FEF9C3';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ctaText, 0, isWide ? 30 : 36);

        ctx.restore();
      }
    }
  }

  if (
    template.showDynamicCaptions &&
    !template.hiddenLayers?.captions &&
    slide.slideType !== 'reminderKaraoke'
  ) {
    const captionState = computeActiveCaptionState(
      slide,
      localTime,
      schedule,
      slideIndex,
      slides.length,
      template
    );
    drawDynamicCaptionsOverlay(ctx, captionState, template, W, H, fontStack);
  }

  if (!template.hiddenLayers?.overlays) {
    drawAudioWaveformVisualizer(
      ctx,
      template,
      globalTime,
      slides,
      timing,
      audio,
      W,
      H,
      isPreview,
      interactiveState,
      layoutQuestion.centerY + layoutQuestion.h / 2 + 40
    );

    drawCinematicVideoProgressBar(ctx, template, globalTime, slides, timing, audio, W);
  }

  // 7.9 Instant 0-Second Viral Hook Ribbon (overlaid directly on Q1 at t=0..3.2s)
  if (
    !template.hiddenLayers?.introHook &&
    template.showIntroHook &&
    template.introHookStyle === 'instantViral' &&
    globalTime < 3.2
  ) {
    const hookStr = (template.introHookText || '92% يخطئون في هذا التحدي! 🔥').trim();
    if (hookStr) {
      const inA = clamp01(globalTime / 0.22);
      const outA = globalTime > 2.7 ? clamp01((3.2 - globalTime) / 0.5) : 1;
      const pop = easeOutBack(clamp01(globalTime / 0.34));
      const accentClr = (template.introHookAccentColor || '').trim() || '#f59e0b';
      const maxRibbonW = Math.min(W - 88, isWide ? 820 : 880);
      ctx.save();
      ctx.globalAlpha = inA * outA;
      ctx.font = `900 ${isWide ? 30 : 32}px ${fontStack}`;
      ctx.direction = 'rtl';
      const textW = ctx.measureText(hookStr).width;
      const rW = Math.min(maxRibbonW, Math.max(320, textW + 76));
      const rH = isWide ? 64 : 68;
      const rY = isWide ? 62 : 128;
      ctx.translate(W / 2, rY);
      ctx.scale(0.84 + 0.16 * pop, 0.84 + 0.16 * pop);

      ctx.shadowColor = hexToRgba(accentClr, 0.55);
      ctx.shadowBlur = 22;
      drawRoundedRect(ctx, -rW / 2, -rH / 2, rW, rH, 22);
      const rGrad = ctx.createLinearGradient(-rW / 2, -rH / 2, rW / 2, rH / 2);
      rGrad.addColorStop(0, accentClr);
      rGrad.addColorStop(1, '#dc2626');
      ctx.fillStyle = rGrad;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 3;
      ctx.stroke();

      let hFont = isWide ? 28 : 30;
      ctx.font = `900 ${hFont}px ${fontStack}`;
      while (hFont > 18 && ctx.measureText(hookStr).width > rW - 44) {
        hFont -= 2;
        ctx.font = `900 ${hFont}px ${fontStack}`;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hookStr, 0, 2);
      ctx.restore();
    }
  }

  // Collect exact stage hitboxes for interactive preview dragging (account for globalScale around H*0.52)
  const mapScaledBox = (cx: number, cy: number, bw: number, bh: number) => {
    const scCx = W / 2 + (cx - W / 2) * globalScale;
    const scCy = H * 0.52 + (cy - H * 0.52) * globalScale;
    const scW = bw * globalScale;
    const scH = bh * globalScale;
    return { x: scCx - scW / 2, y: scCy - scH / 2, w: scW, h: scH };
  };

  const collectedHitboxes: StageElementHitbox[] = [];
  if (layoutBadge && !template.hiddenLayers?.badge) {
    collectedHitboxes.push({
      id: 'badge',
      ...mapScaledBox(
        layoutBadge.centerX,
        layoutBadge.centerY,
        layoutBadge.boxW * layoutBadge.scale,
        layoutBadge.boxH * layoutBadge.scale
      ),
      label: template.lockedLayers?.badge ? 'الشارة 🔒' : 'الشارة',
    });
  }
  if (!template.hiddenLayers?.question) {
    collectedHitboxes.push({
      id: 'question',
      ...mapScaledBox(layoutQuestion.centerX, layoutQuestion.centerY, layoutQuestion.w, layoutQuestion.h),
      label: template.lockedLayers?.question ? 'السؤال 🔒' : 'السؤال',
    });
  }
  if (!template.hiddenLayers?.options) {
    collectedHitboxes.push({
      id: 'options',
      ...mapScaledBox(
        layoutOptions.areaCenterX,
        layoutOptions.startPx + layoutOptions.totalH / 2,
        layoutOptions.totalW,
        layoutOptions.totalH
      ),
      label: template.lockedLayers?.options ? 'الخيارات 🔒' : 'الخيارات',
    });
  }
  if (
    layoutExplanation &&
    !template.hiddenLayers?.explanation &&
    (isRevealed || (isPreview && interactiveState?.dragMode))
  ) {
    collectedHitboxes.push({
      id: 'explanation',
      ...mapScaledBox(
        layoutExplanation.centerX,
        layoutExplanation.centerY,
        layoutExplanation.boxW,
        layoutExplanation.boxH
      ),
      label: template.lockedLayers?.explanation ? 'المعلومة الإضافية 🔒' : 'المعلومة الإضافية',
    });
  }
  if (layoutTimer.enabled && !template.hiddenLayers?.timer) {
    collectedHitboxes.push({
      id: 'timer',
      ...mapScaledBox(
        layoutTimer.centerX,
        layoutTimer.centerY,
        Math.max(96, layoutTimer.boxW),
        Math.max(84, layoutTimer.boxH)
      ),
      label: template.lockedLayers?.timer ? 'المؤقت 🔒' : 'المؤقت',
    });
  }
  if (presenterRectForHitbox && !template.hiddenLayers?.presenter) {
    collectedHitboxes.push({
      id: 'presenter',
      x: presenterRectForHitbox.x,
      y: presenterRectForHitbox.y,
      w: presenterRectForHitbox.w,
      h: presenterRectForHitbox.h,
      label: template.lockedLayers?.presenter ? 'المذيع 🔒' : 'المذيع',
    });
  }
  if (
    !template.hiddenLayers?.brand &&
    (template.brandLogoDataUrl ||
      (template.brandHandleText || '').trim() ||
      (template.showChannelName !== false && (template.brandChannelName || '').trim()))
  ) {
    const bAnchor = resolveBrandAnchor(template, W, H);
    collectedHitboxes.push({
      id: 'brand',
      x: bAnchor.anchorX - bAnchor.size / 2,
      y: bAnchor.anchorY - bAnchor.size / 2,
      w: bAnchor.size,
      h: bAnchor.size + bAnchor.handleHeight,
      label: template.lockedLayers?.brand ? 'الشعار 🔒' : 'الشعار',
    });
  }
  if (outHitboxes) {
    outHitboxes.push(...collectedHitboxes);
  }

  // Interactive Canvas Drag Outlines (Preview drag mode ONLY, never exported)
  if (isPreview && interactiveState?.dragMode) {
    ctx.save();
    for (const hb of collectedHitboxes) {
      const isSelected = interactiveState.activeTarget === hb.id;
      ctx.strokeStyle = isSelected ? '#00B050' : 'rgba(237, 214, 162, 0.85)';
      ctx.lineWidth = isSelected ? 4 : 2.5;
      ctx.setLineDash(isSelected ? [] : [10, 8]);
      ctx.strokeRect(hb.x - 6, hb.y - 6, hb.w + 12, hb.h + 12);

      ctx.setLineDash([]);
      ctx.font = `700 22px 'Cairo', sans-serif`;
      ctx.direction = 'rtl';
      const labelW = ctx.measureText(hb.label).width + 20;
      const tagX = Math.max(8, Math.min(W - labelW - 8, hb.x + hb.w - labelW));
      const tagY = Math.max(8, hb.y - 38);
      drawRoundedRect(ctx, tagX, tagY, labelW, 30, 8);
      ctx.fillStyle = isSelected ? '#00B050' : 'rgba(11, 15, 23, 0.88)';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hb.label, tagX + labelW / 2, tagY + 16);
    }
    ctx.restore();
  }

  // Optional Global Composite Mood Overlay when bgFilterTarget === 'all'
  if ((template.bgFilter || 'none') !== 'none' && template.bgFilterTarget === 'all') {
    const fAmt = clamp01(template.bgFilterIntensity ?? 0.65);
    const fId = template.bgFilter!;
    ctx.save();
    if (fId === 'warm') {
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.12 * fAmt).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (fId === 'cool') {
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.12 * fAmt).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (fId === 'sepia' || fId === 'vintage') {
      ctx.fillStyle = `rgba(180, 130, 70, ${(0.14 * fAmt).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (fId === 'grayscale') {
      ctx.fillStyle = `rgba(15, 23, 42, ${(0.16 * fAmt).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (fId === 'highContrast') {
      const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${(0.32 * fAmt).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  // 8. Multi-Platform Safe Zone Guide (Preview ONLY, never exported)
  if (isPreview && template.showSafeGuides) {
    ctx.save();
    const safePlatform = template.safeZonePlatform || 'youtube';
    const hazardBoxes = isWide
      ? [
          { x: 0, y: 0, w: W, h: 72, label: 'منطقة العنوان العلوي' },
          { x: 0, y: H - 118, w: W, h: 118, label: 'شريط التشغيل وأزرار يوتيوب 16:9' },
        ]
      : safePlatform === 'tiktok'
        ? [
            { x: 0, y: 0, w: W, h: 195, label: 'شريط أتابع / لك TikTok العلوي' },
            { x: W - 170, y: H - 920, w: 170, h: 520, label: 'أزرار TikTok (لايك/تعليق/حفظ)' },
            { x: 0, y: H - 390, w: W, h: 390, label: 'وصف الفيديو والصوت TikTok' },
          ]
        : safePlatform === 'reels'
          ? [
              { x: 0, y: 0, w: W, h: 180, label: 'رأس شاشة Instagram Reels' },
              { x: W - 160, y: H - 860, w: 160, h: 490, label: 'أزرار التفاعل Reels' },
              { x: 0, y: H - 360, w: W, h: 360, label: 'اسم الحساب والوصف Reels' },
            ]
          : [
              { x: 0, y: 0, w: W, h: 165, label: 'شريط البحث والعنوان العلوي' },
              { x: W - 156, y: H - 860, w: 156, h: 550, label: 'أزرار التفاعل (لايك/تعليق)' },
              { x: 0, y: H - 310, w: W, h: 310, label: 'اسم القناة والوصف السفلي' },
            ];

    const safeBounds = isWide
      ? { x: 64, y: 72, w: W - 128, h: H - 190 }
      : safePlatform === 'tiktok'
        ? { x: 48, y: 195, w: W - 218, h: H - 585 }
        : safePlatform === 'reels'
          ? { x: 48, y: 180, w: W - 208, h: H - 540 }
          : { x: 48, y: 165, w: W - 204, h: H - 475 };

    // Detect overlaps with content layers
    const overlapLabels: string[] = [];
    const checkList: Array<{ label: string; rect: { x: number; y: number; w: number; h: number } }> = [
      { label: 'السؤال', rect: mapScaledBox(layoutQuestion.centerX, layoutQuestion.centerY, layoutQuestion.w, layoutQuestion.h) },
      { label: 'الخيارات', rect: mapScaledBox(layoutOptions.areaCenterX, layoutOptions.startPx + layoutOptions.totalH / 2, layoutOptions.totalW, layoutOptions.totalH) },
    ];
    if (layout.header.brand) {
      checkList.push({ label: 'هوية القناة', rect: layout.header.brand });
    }
    for (const item of checkList) {
      const hitsHazard = hazardBoxes.some(
        (hz) =>
          item.rect.x < hz.x + hz.w &&
          item.rect.x + item.rect.w > hz.x &&
          item.rect.y < hz.y + hz.h &&
          item.rect.y + item.rect.h > hz.y
      );
      if (hitsHazard) {
        overlapLabels.push(item.label);
      }
    }

    for (const hz of hazardBoxes) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
      ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.strokeRect(hz.x + 1, hz.y + 1, hz.w - 2, hz.h - 2);
      ctx.setLineDash([]);
      ctx.font = `700 ${isWide ? 20 : 19}px 'Cairo', sans-serif`;
      ctx.direction = 'rtl';
      ctx.fillStyle = 'rgba(254, 202, 202, 0.92)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (hz.w > 220) {
        ctx.fillText(hz.label, hz.x + hz.w / 2, hz.y + Math.min(48, hz.h / 2));
      } else {
        ctx.save();
        ctx.translate(hz.x + hz.w / 2, hz.y + hz.h / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(hz.label, 0, 0);
        ctx.restore();
      }
    }

    // Draw subtle vertical social UI button silhouettes (Like / Comment / Share / Audio)
    if (!isWide) {
      const iconX = W - 82;
      const startIconY = safePlatform === 'tiktok' ? H - 830 : H - 780;
      const stepY = 112;
      ctx.save();
      for (let idx = 0; idx < 4; idx++) {
        const cy = startIconY + idx * stepY;
        ctx.beginPath();
        ctx.arc(iconX, cy, 26, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.strokeStyle = overlapLabels.length > 0 ? 'rgba(245, 158, 11, 0.88)' : 'rgba(16, 185, 129, 0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(safeBounds.x, safeBounds.y, safeBounds.w, safeBounds.h);
    ctx.setLineDash([]);

    const platformArabicName =
      safePlatform === 'tiktok'
        ? 'تيك توك'
        : safePlatform === 'reels'
          ? 'إنستغرام ريلز'
          : 'يوتيوب شورتس';
    const bannerText =
      overlapLabels.length > 0
        ? `تنبيه منطقة الأمان (${platformArabicName}): تداخل محتمل مع (${overlapLabels.join('، ')}) — لا تظهر في التصدير`
        : `منطقة الأمان الآمنة لـ ${platformArabicName} (إرشادية للمعاينة فقط ولا تظهر في التصدير)`;
    ctx.font = `700 ${isWide ? 21 : 20}px 'Cairo', sans-serif`;
    ctx.direction = 'rtl';
    const bW = Math.min(W - 40, ctx.measureText(bannerText).width + 36);
    const bX = (W - bW) / 2;
    const bY = isWide ? 18 : 114;
    drawRoundedRect(ctx, bX, bY, bW, 38, 10);
    ctx.fillStyle = overlapLabels.length > 0 ? 'rgba(180, 83, 9, 0.92)' : 'rgba(6, 78, 59, 0.88)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bannerText, W / 2, bY + 20);
    ctx.restore();
  }

  ctx.restore();
}

export async function exportThumbnailJpg(
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings,
  globalTime: number
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const { width, height } = getCanvasDimensions(template);

  await ensureQuizFontsLoaded(template.fontFamily);
  await preloadTemplateBackground(template, slides);
  clearRendererCaches();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  renderQuizFrame(ctx, globalTime, slides, template, timing, audio, false);

  return await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.94);
  });
}
