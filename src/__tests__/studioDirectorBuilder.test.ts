import { describe, expect, it } from 'vitest';
import {
  AiStudioDirectorPlan,
  materializeDirectorProject,
  normalizeDirectorPlan,
} from '../utils/studioDirectorBuilder';

describe('AI Studio Director Builder', () => {
  it('normalizes mixed-format slides, falls back invalid presets cleanly, and infers aspect ratio', () => {
    const plan = normalizeDirectorPlan(
      {
        projectTitle: 'تحدي المحقق المختلط',
        aspectRatio: '16:9',
        presetId: 'unknownPresetName',
        slides: [
          {
            slideType: 'clues',
            question: 'من الذي ترك المفتاح داخل القطار؟',
            options: ['تلميح 1: القطار توقف بالليل', 'تلميح 2: التذكرة كانت ذهاباً فقط', 'تلميح 3: النافذة كانت مفتوحة', 'المهندس'],
            correctIndex: 0, // should clamp to 3 for clues
            explanationText: 'كشف اللغز: المهندس كان الوحيد الذي معه نسخة المفتاح',
            visualPromptHint: 'قطار ليلي ومفتاح غامض',
            revealVisualHint: 'المهندس يحمل المفتاح الثاني في قمرة القيادة',
          },
          {
            slideType: 'oddOneOut',
            question: 'أوجد الرمز المختلف بسرعة!',
            options: ['🍎', '🍅'],
            correctIndex: 0, // should normalize to 1
            explanationText: 'الطماطم بين التفاح!',
          },
          {
            slideType: 'wordCipher',
            question: 'استخرج العاصمة المخفية!',
            options: ['دمشق', 'أقدم عاصمة مأهولة'],
            correctIndex: 2, // should normalize to 0
            explanationText: 'دمشق هي العاصمة الأقدم',
          },
        ],
      },
      'طلب مخصص'
    );

    expect(plan.aspectRatio).toBe('16:9');
    expect(plan.presetId).toBe('marathonGrandArena');
    expect(plan.wideLayoutMode).toBe('tvSidebar');
    expect(plan.slides).toHaveLength(3);

    expect(plan.slides[0].slideType).toBe('clues');
    expect(plan.slides[0].correctIndex).toBe(3);
    expect(plan.slides[1].correctIndex).toBe(1);
    expect(plan.slides[2].correctIndex).toBe(0);
    expect(plan.slides[2].cipherVisualMode).toBe('opticalGrid');
  });

  it('materializes full project with mid-roll breaks, reveal visual tasks, and respects user overrides', () => {
    const mixedSlides = Array.from({ length: 10 }, (_, idx) => ({
      slideType: idx % 2 === 0 ? ('clues' as const) : ('multiple' as const),
      category: 'general' as const,
      difficulty: idx < 3 ? ('easy' as const) : idx < 7 ? ('medium' as const) : ('hard' as const),
      badgeText: `لغز ${idx + 1}`,
      question: `سؤال التحدي رقم ${idx + 1}؟`,
      options: ['أ', 'ب', 'ج', 'د'] as [string, string, string, string],
      correctIndex: (idx % 2 === 0 ? 3 : 1) as 0 | 1 | 2 | 3,
      explanationText: `كشف اللغز للسؤال ${idx + 1}`,
      visualPromptHint: idx % 2 === 0 ? `مشهد لغز ${idx + 1}` : undefined,
      revealVisualHint: idx % 2 === 0 ? `دليل كشف اللغز ${idx + 1}` : undefined,
    }));

    const plan: AiStudioDirectorPlan = {
      projectTitle: 'ماراثون الذكاء الشامل',
      directorSummary: '10 فقرات متصاعدة مع فواصل وصور وكشف اللغز',
      aspectRatio: '16:9',
      presetId: 'documentaryNoir',
      wideLayoutMode: 'tvSidebar',
      preferredAiVoice: 'Charon',
      timingProfile: 'marathonLong',
      introHookText: 'هل تتجاوز الـ 10 ألغاز؟ 🔥',
      endCardText: 'كم جمعت؟ 🏆',
      endCtaStyle: 'likeAndSubscribe',
      insertMidRollEvery: 5,
      shouldGenerateImages: true,
      shouldGenerateRevealImages: true,
      shouldGenerateVoice: true,
      slides: mixedSlides,
    };

    const builtLong = materializeDirectorProject(plan);
    // 10 slides with mid-roll every 5 adds 1 mid-roll bumper card
    expect(builtLong.slides.length).toBe(11);
    expect(builtLong.templatePatch.aspectRatio).toBe('16:9');
    expect(builtLong.templatePatch.wideLayoutMode).toBe('tvSidebar');
    expect(builtLong.templatePatch.showExplanationOnReveal).toBe(true);
    expect(builtLong.visualTasks.length).toBe(10);
    expect(builtLong.visualTasks.some((t) => Boolean(t.revealHint))).toBe(true);
    expect(builtLong.chaptersText).toContain('00:00');
    expect(builtLong.estimatedMinutes).toBeGreaterThan(1);

    // Respect user overrides: force 9:16 + disable images + disable voice
    const builtShortOverride = materializeDirectorProject(plan, {
      aspectRatioPref: '9:16',
      imagePref: 'none',
      revealImagePref: 'none',
      voicePref: 'none',
    });
    expect(builtShortOverride.templatePatch.aspectRatio).toBe('9:16');
    expect(builtShortOverride.templatePatch.wideLayoutMode).toBe('centered');
    expect(builtShortOverride.shouldGenerateImages).toBe(false);
    expect(builtShortOverride.shouldGenerateRevealImages).toBe(false);
    expect(builtShortOverride.shouldGenerateVoice).toBe(false);
    expect(builtShortOverride.visualTasks).toHaveLength(0);
  });
});
