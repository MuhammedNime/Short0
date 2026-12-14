import { describe, expect, it } from 'vitest';
import { collectSoundEventsInInterval } from '../canvas/quizRenderer';
import {
  STUDIO_LAYERS_CATALOG,
  isLayerHidden,
  toggleLayerVisibility,
} from '../layers/studioLayers';
import { DEFAULT_BRAND_PRESET } from '../series/migrations';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  CHANNEL_STARTER_KITS,
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  QuestionSlide,
  computeProjectTimeline,
  createDefaultProject,
  getIntroHookDuration,
} from '../types/quiz';
import { sliceLongformIntoShorts } from '../utils/compilationBuilder';
import {
  buildAlternating20MarathonPackage,
  buildEscalating3ShortsPackage,
} from '../utils/marathonBlueprints';
import {
  materializeDirectorProject,
  normalizeDirectorPlan,
  timingFromDirectorProfile,
} from '../utils/studioDirectorBuilder';

const SAMPLE_SLIDES: QuestionSlide[] = [
  {
    id: 'uc-s1',
    badgeText: 'سؤال 1',
    question: 'ما أكبر كوكب في المجموعة الشمسية؟',
    options: ['الأرض', 'المشتري', 'المريخ', 'زحل'],
    correctIndex: 1,
    thinkingDuration: 3,
  },
  {
    id: 'uc-s2',
    badgeText: 'سؤال 2',
    question: 'كم عدد أركان الإسلام؟',
    options: ['3', '4', '5', '6'],
    correctIndex: 2,
    thinkingDuration: 10,
  },
  {
    id: 'uc-s3',
    badgeText: 'سؤال 3',
    question: 'ما عاصمة الأردن؟',
    options: ['عمان', 'إربد', 'الزرقاء', 'العقبة'],
    correctIndex: 0,
  },
];

describe('User Controls & Separation Fixes', () => {
  it('honors exact global and per-slide countdown seconds without automatic shrinkage', () => {
    const fastTiming = timingFromDirectorProfile('fastShorts');
    expect(fastTiming.escalatingSpeed).toBe(false);

    const customTiming = {
      ...DEFAULT_TIMING,
      thinkingDuration: 7,
      escalatingSpeed: false,
    };
    const schedules = computeProjectTimeline(
      SAMPLE_SLIDES,
      customTiming,
      DEFAULT_AUDIO,
      DEFAULT_TEMPLATE
    );

    expect(schedules[0].thinkingDuration).toBe(3);
    expect(schedules[1].thinkingDuration).toBe(10);
    expect(schedules[2].thinkingDuration).toBe(7);

    const normalized = normalizeLoadedProject({
      id: 'proj-timer-fix',
      schemaVersion: 9,
      name: 'اختبار العداد',
      slides: SAMPLE_SLIDES,
      timing: customTiming,
      template: DEFAULT_TEMPLATE,
    });
    expect(normalized.slides[0].thinkingDuration).toBe(3);
    expect(normalized.slides[1].thinkingDuration).toBe(10);
    expect(normalized.slides[2].thinkingDuration).toBeUndefined();
    expect(normalized.timing.thinkingDuration).toBe(7);
  });

  it('separates AI Director intro hook before slide 1 and keeps introHook layer independent', () => {
    const plan = normalizeDirectorPlan(
      {
        projectTitle: 'تحدي ذكي',
        aspectRatio: '9:16',
        timingProfile: 'fastShorts',
        introHookText: 'تحدي الـ 10 ثواني!',
        slides: [
          {
            slideType: 'multiple',
            question: 'سؤال 1؟',
            options: ['أ', 'ب', 'ج', 'د'],
            correctIndex: 0,
          },
        ],
      },
      'سؤال ذكي'
    );

    const built = materializeDirectorProject(plan);
    expect(built.project.template.showIntroHook).toBe(true);
    expect(built.project.template.introHookStyle).not.toBe('instantViral');
    expect(built.project.timing.escalatingSpeed).toBe(false);
    expect(built.project.template.showDynamicCaptions).toBe(false);

    const introDur = getIntroHookDuration(built.project.template, built.project.timing);
    expect(introDur).toBeGreaterThan(1.0);

    const schedules = computeProjectTimeline(
      built.slides,
      built.project.timing,
      DEFAULT_AUDIO,
      built.project.template
    );
    expect(schedules[0].startTime).toBeCloseTo(introDur, 2);

    // Layer catalog includes independent introHook layer in descending zOrder
    expect(STUDIO_LAYERS_CATALOG[0].id).toBe('introHook');
    for (let i = 1; i < STUDIO_LAYERS_CATALOG.length; i++) {
      expect(STUDIO_LAYERS_CATALOG[i - 1].zOrder).toBeGreaterThan(
        STUDIO_LAYERS_CATALOG[i].zOrder
      );
    }

    // Toggling introHook off disables hook without affecting slides
    const hiddenTpl = toggleLayerVisibility(built.project.template, 'introHook');
    expect(isLayerHidden(hiddenTpl, 'introHook')).toBe(true);
    expect(hiddenTpl.showIntroHook).toBe(false);
    expect(getIntroHookDuration(hiddenTpl, built.project.timing)).toBe(0);

    const hookEvents = collectSoundEventsInInterval(
      -0.05,
      0.05,
      built.slides,
      built.project.timing,
      DEFAULT_AUDIO,
      hiddenTpl
    );
    expect(hookEvents.some((e) => e.type === 'introHook')).toBe(false);
  });

  it('keeps bottom dynamic captions opt-in everywhere and toggles on first click', () => {
    expect(DEFAULT_TEMPLATE.showDynamicCaptions).toBe(false);
    expect(DEFAULT_BRAND_PRESET.subtitleStyle.enabled).toBe(false);

    for (const kit of CHANNEL_STARTER_KITS) {
      expect(Boolean(kit.templatePatch.showDynamicCaptions)).toBe(false);
      expect(kit.templatePatch.introHookStyle).not.toBe('instantViral');
      expect(Boolean(kit.timingPatch.escalatingSpeed)).toBe(false);
    }

    const esc3 = buildEscalating3ShortsPackage();
    expect(esc3.project.template.showDynamicCaptions).toBe(false);
    expect(esc3.project.template.introHookStyle).toBe('card');
    expect(esc3.project.timing.escalatingSpeed).toBe(false);

    const marathon20 = buildAlternating20MarathonPackage({ targetCount: 6 });
    expect(marathon20.project.template.showDynamicCaptions).toBe(false);

    const baseProj = createDefaultProject();
    baseProj.slides = SAMPLE_SLIDES;
    const splitShorts = sliceLongformIntoShorts(baseProj, { slidesPerShort: 2 });
    expect(splitShorts.length).toBeGreaterThan(0);
    expect(splitShorts[0].template.showDynamicCaptions).toBe(false);
    expect(splitShorts[0].template.introHookStyle).toBe('card');

    // First click on captions toggles OFF -> ON cleanly
    let tpl = { ...DEFAULT_TEMPLATE };
    expect(isLayerHidden(tpl, 'captions')).toBe(true);
    tpl = toggleLayerVisibility(tpl, 'captions');
    expect(tpl.showDynamicCaptions).toBe(true);
    expect(isLayerHidden(tpl, 'captions')).toBe(false);
    // Second click toggles ON -> OFF cleanly
    tpl = toggleLayerVisibility(tpl, 'captions');
    expect(tpl.showDynamicCaptions).toBe(false);
    expect(isLayerHidden(tpl, 'captions')).toBe(true);
  });
});
