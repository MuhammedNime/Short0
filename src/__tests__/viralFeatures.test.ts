import { describe, expect, it } from 'vitest';
import { computeActiveCaptionState } from '../canvas/captionsRenderer';
import { collectSoundEventsInInterval } from '../canvas/quizRenderer';
import { migrateBrandPresetSchema } from '../series/migrations';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  QuestionSlide,
  TemplateSettings,
  computeProjectTimeline,
  getIntroHookDuration,
} from '../types/quiz';

const SAMPLE_SLIDE: QuestionSlide = {
  id: 'slide-viral-test-1',
  badgeText: 'السؤال 1',
  question: 'ما هو أسرع كوكب في المجموعة الشمسية؟',
  options: ['المريخ', 'عطارد', 'زحل', 'نبتون'],
  correctIndex: 1,
  explanationText: 'عطارد يدور حول الشمس في 88 يوماً فقط.',
};

describe('viral retention & engagement features', () => {
  it('returns 0s intro duration for instantViral so Q1 starts immediately at t=0', () => {
    const template: TemplateSettings = {
      ...DEFAULT_TEMPLATE,
      showIntroHook: true,
      introHookStyle: 'instantViral',
      introHookDuration: 2.5,
    };

    expect(getIntroHookDuration(template, DEFAULT_TIMING)).toBe(0);

    const schedules = computeProjectTimeline([SAMPLE_SLIDE], DEFAULT_TIMING, DEFAULT_AUDIO, template);
    expect(schedules[0].startTime).toBe(0);
  });

  it('emits introHook SFX at t=0 for instantViral even when introDuration is 0', () => {
    const template: TemplateSettings = {
      ...DEFAULT_TEMPLATE,
      showIntroHook: true,
      introHookStyle: 'instantViral',
    };

    const events = collectSoundEventsInInterval(
      -0.05,
      0.05,
      [SAMPLE_SLIDE],
      DEFAULT_TIMING,
      DEFAULT_AUDIO,
      template
    );

    expect(events.some((e) => e.type === 'introHook')).toBe(true);
  });

  it('suppresses answer reveal audio and replaces reveal caption on commentBaitCliffhanger slides', () => {
    const cliffSlide: QuestionSlide = {
      ...SAMPLE_SLIDE,
      commentBaitCliffhanger: true,
      explanationText: 'لا يجب إظهار هذا التوضيح في الكابشن',
    };
    const schedules = computeProjectTimeline([cliffSlide], DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const sched = schedules[0];
    const tRevealGlobal = sched.startTime + sched.tRevealStart;

    const events = collectSoundEventsInInterval(
      tRevealGlobal - 0.1,
      tRevealGlobal + 1.0,
      [cliffSlide],
      DEFAULT_TIMING,
      DEFAULT_AUDIO,
      DEFAULT_TEMPLATE
    );

    expect(events.some((e) => e.type === 'correctReveal')).toBe(false);
    expect(events.some((e) => e.type === 'explanationReveal')).toBe(false);

    const captionState = computeActiveCaptionState(cliffSlide, sched.tRevealStart + 0.2, sched);
    expect(captionState?.phase).toBe('explanation');
    expect(captionState?.text).toContain('التعليقات');
    expect(captionState?.text).not.toContain('عطارد');
  });

  it('preserves viral template and slide fields in normalizeLoadedProject and migrateBrandPresetSchema', () => {
    const normalized = normalizeLoadedProject({
      id: 'proj-viral',
      schemaVersion: 8,
      name: 'مشروع فيرال',
      template: {
        ...DEFAULT_TEMPLATE,
        introHookStyle: 'instantViral',
        endCtaStyle: 'seamlessLoop',
        seamlessLoopBridgeText: 'لاحظت أول سؤال؟',
        dynamicCaptionStyle: 'viralPop',
        safeZonePlatform: 'tiktok',
        cameraMotionIntensity: 'energetic',
      },
      slides: [{ ...SAMPLE_SLIDE, commentBaitCliffhanger: true }],
    });

    expect(normalized.template.introHookStyle).toBe('instantViral');
    expect(normalized.template.endCtaStyle).toBe('seamlessLoop');
    expect(normalized.template.seamlessLoopBridgeText).toBe('لاحظت أول سؤال؟');
    expect(normalized.template.dynamicCaptionStyle).toBe('viralPop');
    expect(normalized.template.safeZonePlatform).toBe('tiktok');
    expect(normalized.template.cameraMotionIntensity).toBe('energetic');
    expect(normalized.slides[0].commentBaitCliffhanger).toBe(true);

    const migratedBrand = migrateBrandPresetSchema({
      intro: { enabled: true, text: 'تحدي سريع', duration: 1.2, style: 'instantViral' },
      subtitleStyle: { enabled: true, style: 'viralPop', yPct: 84 },
    });

    expect(migratedBrand.intro.style).toBe('instantViral');
    expect(migratedBrand.subtitleStyle.style).toBe('viralPop');
  });
});
