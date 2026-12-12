import { describe, expect, it } from 'vitest';
import { computeVoiceNormalizationGain } from '../audio/soundEngine';
import { computeActiveCaptionState } from '../canvas/captionsRenderer';
import {
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  QuestionSlide,
  QuizProject,
  computeSlideSchedule,
} from '../types/quiz';
import {
  isAutoMidRollSlide,
  sliceLongformIntoShorts,
} from '../utils/compilationBuilder';
import {
  ESCALATING_3_PRESETS,
  adaptTemplateForAspectRatio,
  buildAlternating20MarathonPackage,
  buildEscalating3ShortsPackage,
} from '../utils/marathonBlueprints';
import { generateProjectSrt } from '../utils/subtitleExport';
import { parseFlexibleBulkImportText } from '../utils/flexibleBulkParser';
import { normalizeLoadedProject } from '../storage/projectStore';

function makeMockAudioBuffer(amplitude: number, length = 4800): Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'getChannelData'> {
  const arr = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    arr[i] = amplitude * (i % 2 === 0 ? 1 : -1);
  }
  return {
    numberOfChannels: 1,
    length,
    getChannelData: () => arr,
  };
}

describe('Studio qualitative upgrade (Shorts + Long-Form + Multi-Ratio + RMS + Dual Captions)', () => {
  it('adapts any template non-destructively across 9:16, 16:9, and 1:1', () => {
    const base = {
      ...DEFAULT_TEMPLATE,
      aspectRatio: '9:16' as const,
      splitScreenEnabled: true,
      wideLayoutMode: 'centered' as const,
      questionFontSize: 52,
    };

    const wide = adaptTemplateForAspectRatio(base, '16:9');
    expect(wide.aspectRatio).toBe('16:9');
    expect(wide.splitScreenEnabled).toBe(false);
    expect(wide.wideLayoutMode).toBe('tvSidebar');
    expect(wide.questionFontSize).toBeLessThanOrEqual(48);
    // Original object untouched
    expect(base.aspectRatio).toBe('9:16');
    expect(base.splitScreenEnabled).toBe(true);

    const square = adaptTemplateForAspectRatio(wide, '1:1');
    expect(square.aspectRatio).toBe('1:1');
    expect(square.splitScreenEnabled).toBe(false);
    expect(square.wideLayoutMode).toBe('centered');

    const backVertical = adaptTemplateForAspectRatio(wide, '9:16');
    expect(backVertical.aspectRatio).toBe('9:16');
    expect(backVertical.wideLayoutMode).toBe('centered');
  });

  it('builds all 3 escalating Shorts presets with Easy->Medium->Genius curve and CTAs', () => {
    for (const preset of ESCALATING_3_PRESETS) {
      const pkg = buildEscalating3ShortsPackage({
        presetPackId: preset.id,
        cliffhangerOnFinal: true,
      });
      expect(pkg.slides).toHaveLength(3);
      expect(pkg.slides[0].difficulty).toBe('easy');
      expect(pkg.slides[1].difficulty).toBe('medium');
      expect(pkg.slides[2].difficulty).toBe('hard');
      expect(pkg.slides[2].commentBaitCliffhanger).toBe(true);
      expect(pkg.slides.every((s) => Boolean(s.engagementCtaText?.trim()))).toBe(true);
      expect(pkg.templatePatch.aspectRatio).toBe('9:16');
      expect(pkg.project.template.aspectRatio).toBe('9:16');
    }
  });

  it('builds 20-riddle alternating long-form marathon (~8.5-10 min) with mid-roll bumpers & chapters', () => {
    const marathon = buildAlternating20MarathonPackage({
      topic: 'ماراثون الذكاء الشامل',
    });
    // 20 core riddles + 3 auto mid-roll bumpers (every 5 riddles)
    expect(marathon.slides).toHaveLength(23);
    expect(marathon.templatePatch.aspectRatio).toBe('16:9');
    expect(marathon.templatePatch.wideLayoutMode).toBe('tvSidebar');
    expect(marathon.templatePatch.showIqMeter).toBe(true);

    const distinctTypes = new Set(marathon.slides.map((s) => s.slideType));
    expect(distinctTypes.size).toBeGreaterThanOrEqual(5);
    expect(distinctTypes.has('wordCipher')).toBe(true);
    expect(distinctTypes.has('memoryFlash')).toBe(true);
    expect(distinctTypes.has('oddOneOut')).toBe(true);
    expect(distinctTypes.has('clues')).toBe(true);

    expect(marathon.slides.some((s) => s.cipherVisualMode === 'opticalGrid')).toBe(true);
    expect(marathon.totalDurationSec).toBeGreaterThanOrEqual(500);
    expect(marathon.chaptersText).toContain('00:00');
  });

  it('slices long-form marathons into standalone 9:16 Shorts stripping mid-roll cards', () => {
    const marathon = buildAlternating20MarathonPackage();
    const shorts = sliceLongformIntoShorts(marathon.project, {
      slidesPerShort: 3,
      cliffhangerLastQuestion: true,
      injectEscalationCtas: true,
    });

    // 20 core riddles grouped by 3 -> 7 Shorts (no mid-roll bumpers included)
    expect(shorts).toHaveLength(7);
    const totalSlicedSlides = shorts.reduce((acc, p) => acc + p.slides.length, 0);
    expect(totalSlicedSlides).toBe(20);
    expect(shorts[0].template.aspectRatio).toBe('9:16');
    expect(shorts[0].template.showIntroHook).toBe(true);
    expect(shorts[0].slides[2].commentBaitCliffhanger).toBe(true);
    expect(shorts[0].slides.every((s) => Boolean(s.engagementCtaText?.trim()))).toBe(true);
    expect(
      shorts.flatMap((p) => p.slides).some((s) => isAutoMidRollSlide(s))
    ).toBe(false);
  });

  it('renders and exports simultaneous dual-language captions only when showDualCaptions is enabled', () => {
    const slide: QuestionSlide = {
      id: 'dual-1',
      slideType: 'multiple',
      badgeText: '1',
      question: 'ما هي عاصمة المغرب؟',
      secondaryQuestion: 'What is the capital of Morocco?',
      options: ['الرباط', 'الدار البيضاء', 'مراكش', 'فاس'],
      correctIndex: 0,
      explanationText: 'الرباط هي العاصمة الإدارية للمملكة المغربية.',
      secondaryExplanation: 'Rabat is the capital city of Morocco.',
    };

    const dualTemplate = {
      ...DEFAULT_TEMPLATE,
      showDynamicCaptions: true,
      showDualCaptions: true,
      showIntroHook: false,
      showEndCard: false,
    };

    const singleTemplate = {
      ...dualTemplate,
      showDualCaptions: false,
    };

    const sched = computeSlideSchedule(slide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO);
    const questionPhaseTime = sched.tQuestionStart + 0.5;

    const stateDual = computeActiveCaptionState(slide, questionPhaseTime, sched, 0, 1, dualTemplate);
    expect(stateDual).not.toBeNull();
    expect(stateDual?.secondaryText).toBe('What is the capital of Morocco?');

    const stateSingle = computeActiveCaptionState(slide, questionPhaseTime, sched, 0, 1, singleTemplate);
    expect(stateSingle?.secondaryText).toBeUndefined();

    const srtDual = generateProjectSrt([slide], DEFAULT_TIMING, DEFAULT_AUDIO, dualTemplate);
    expect(srtDual).toContain('What is the capital of Morocco?');
    expect(srtDual).toContain('Rabat is the capital city of Morocco.');

    const srtSingle = generateProjectSrt([slide], DEFAULT_TIMING, DEFAULT_AUDIO, singleTemplate);
    expect(srtSingle).not.toContain('What is the capital of Morocco?');
  });

  it('computes safe RMS voice normalization gain across quiet, hot, and silent buffers', () => {
    const quietGain = computeVoiceNormalizationGain(makeMockAudioBuffer(0.03), 0.14);
    expect(quietGain).toBeGreaterThan(1.5);
    expect(quietGain).toBeLessThanOrEqual(2.2);

    const hotGain = computeVoiceNormalizationGain(makeMockAudioBuffer(0.75), 0.14);
    expect(hotGain).toBeLessThan(0.6);
    expect(hotGain).toBeGreaterThanOrEqual(0.4);

    const silentGain = computeVoiceNormalizationGain(makeMockAudioBuffer(0), 0.14);
    expect(silentGain).toBe(1);

    const emptyGain = computeVoiceNormalizationGain({
      numberOfChannels: 0,
      length: 0,
      getChannelData: () => new Float32Array(0),
    });
    expect(emptyGain).toBe(1);
  });

  it('produces valid project shape cleanly typed as QuizProject', () => {
    const proj: QuizProject = buildAlternating20MarathonPackage().project;
    expect(proj.schemaVersion).toBe(9);
    expect(proj.slides.length).toBeGreaterThan(20);
  });

  it('scales marathon packages cleanly to flexible riddle counts (e.g., 30 riddles + proportional bumpers)', () => {
    const pkg30 = buildAlternating20MarathonPackage({ targetCount: 30 });
    // 30 core riddles + 5 auto mid-roll bumpers (after #5, #10, #15, #20, #25)
    expect(pkg30.slides).toHaveLength(35);
    const ids = new Set(pkg30.slides.map((s) => s.id));
    expect(ids.size).toBe(35);
    expect(pkg30.slides[pkg30.slides.length - 1].badgeText).toContain('30/30');
    expect(pkg30.project.name).toContain('30');
  });

  it('parses transferred Arabic riddles with كشف اللغز reveal explanations and hints into clues slides', () => {
    const raw = `اللغز 1: رجل يعيش في الطابق العاشر، يصعد بالمصعد للعاشر فقط عندما تمطر السماء!
تلميح 1: يتعلق الأمر بطول الرجل وأزرار المصعد
تلميح 2: في الأيام العادية يضغط الزر السابع ويكمل على الدرج
الحل: لأنه قصير القامة ويستخدم مظلته للضغط على الزر
كشف اللغز: في الأيام الممطرة يحمل مظلة طويلة تمكنه من ضغط الزر رقم 10.

اللغز 2: ما الشيء الذي كلما أخذت منه كَبُر واتسع؟
الحل: الحفرة
كشف اللغز: كلما أزلت التراب من الحفرة ازداد حجمها واتساعها.`;

    const parsed = parseFlexibleBulkImportText(raw, { defaultCategory: 'general' });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].slideType).toBe('clues');
    expect(parsed[0].options[0]).toContain('بطول الرجل');
    expect(parsed[0].options[3]).toContain('قصير القامة');
    expect(parsed[0].correctIndex).toBe(3);
    expect(parsed[0].explanationText).toContain('مظلة طويلة');

    expect(parsed[1].slideType).toBe('clues');
    expect(parsed[1].options[3]).toBe('الحفرة');
    expect(parsed[1].explanationText).toContain('أزلت التراب');
  });

  it('preserves revealImageDataUrl, spotDiffTarget, opticalGrid cipher mode, and dual captions through project normalization', () => {
    const loaded = normalizeLoadedProject({
      slides: [
        {
          id: 'persist-1',
          slideType: 'clues',
          badgeText: '1',
          question: 'أين المفتاح؟',
          imageDataUrl: 'data:image/png;base64,AAA',
          imageName: 'puzzle.png',
          revealImageDataUrl: 'data:image/png;base64,BBB',
          revealImageName: 'proof.png',
          spotDiffTarget: { xPct: 72, yPct: 38, radiusPct: 14, label: 'مكان المفتاح' },
          cipherVisualMode: 'opticalGrid',
          secondaryQuestion: 'Where is the key?',
          secondaryExplanation: 'Behind the curtain!',
          options: ['تلميح 1', 'تلميح 2', '', 'خلف الستار'],
          correctIndex: 3,
          explanationText: 'خلف الستار',
        },
      ],
    });
    const slide = loaded.slides[0];
    expect(slide.revealImageDataUrl).toBe('data:image/png;base64,BBB');
    expect(slide.revealImageName).toBe('proof.png');
    expect(slide.spotDiffTarget?.xPct).toBe(72);
    expect(slide.cipherVisualMode).toBe('opticalGrid');
    expect(slide.secondaryQuestion).toBe('Where is the key?');
    expect(slide.secondaryExplanation).toBe('Behind the curtain!');
  });
});
