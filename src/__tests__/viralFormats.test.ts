import { describe, expect, it } from 'vitest';
import { computeActiveCaptionState } from '../canvas/captionsRenderer';
import { collectSoundEventsInInterval } from '../canvas/quizRenderer';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  CHANNEL_STARTER_KITS,
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  QuestionSlide,
  QuizProject,
  VIRAL_GAME_OPTIONS,
  applyChannelStarterKit,
  computeProjectTimeline,
  computeSlideSchedule,
  createStarterSlideForType,
  createWorkspaceProject,
  inferProjectWorkspaceType,
  isNarrativeSlideType,
} from '../types/quiz';
import { getSlideSpokenAnswer, getSlideSpokenOption } from '../utils/arabicPronunciation';
import { buildProjectSubtitleCues } from '../utils/subtitleExport';

function makeBaseProject(): QuizProject {
  return {
    id: 'proj-viral-formats',
    name: 'اختبار التريندات الفيروسية',
    schemaVersion: 9,
    updatedAt: 1000,
    slides: [],
    template: { ...DEFAULT_TEMPLATE },
    timing: { ...DEFAULT_TIMING },
    audio: { ...DEFAULT_AUDIO },
  };
}

describe('viral Shorts & TikTok trend formats', () => {
  it('marks tierList as a narrative slideType and preserves all 5 new SlideTypes + 3 background loops on load', () => {
    expect(isNarrativeSlideType('tierList')).toBe(true);
    expect(isNarrativeSlideType('oddOneOut')).toBe(false);
    expect(isNarrativeSlideType('emojiPuzzle')).toBe(false);
    expect(isNarrativeSlideType('elimination')).toBe(false);
    expect(isNarrativeSlideType('higherLower')).toBe(false);

    const motions = ['bouncingBallLoop', 'neonTunnel', 'auroraWaves'] as const;
    motions.forEach((bgMotion) => {
      const normalized = normalizeLoadedProject({
        id: `proj-${bgMotion}`,
        schemaVersion: 9,
        name: 'مشروع الخلفيات',
        template: { ...DEFAULT_TEMPLATE, bgMotion },
        slides: [
          {
            id: 's-odd',
            badgeText: '1',
            slideType: 'oddOneOut',
            question: 'أوجد الرمز المختلف',
            options: ['🍎', '🍏', 'ركّز في اللون', ''],
            correctIndex: 1,
          },
          {
            id: 's-emoji',
            badgeText: '2',
            slideType: 'emojiPuzzle',
            question: 'خمّن الفيلم',
            options: ['👑 🦁', 'كرتون', 'الأسد الملك', ''],
            correctIndex: 2,
          },
          {
            id: 's-elim',
            badgeText: '3',
            slideType: 'elimination',
            question: 'أين الباب الناجي؟',
            options: ['باب 1', 'باب 2', 'باب 3', 'باب 4'],
            correctIndex: 2,
          },
          {
            id: 's-hl',
            badgeText: '4',
            slideType: 'higherLower',
            question: 'أيهما أطول؟',
            options: ['برج خليفة', '828 متر', 'برج إيفل', '330 متر'],
            correctIndex: 1,
          },
          {
            id: 's-tier',
            badgeText: '5',
            slideType: 'tierList',
            question: 'تصنيف القوة',
            options: ['أسد', 'نمر', 'فهد', 'ذئب'],
            correctIndex: 0,
          },
        ],
      });

      expect(normalized.template.bgMotion).toBe(bgMotion);
      expect(normalized.slides.map((s) => s.slideType)).toEqual([
        'oddOneOut',
        'emojiPuzzle',
        'elimination',
        'higherLower',
        'tierList',
      ]);
    });
  });

  it('computes single-stage & dual-card timelines accurately for oddOneOut, emojiPuzzle, higherLower, and elimination', () => {
    const oddSlide: QuestionSlide = {
      id: 's-odd-sched',
      badgeText: '1',
      slideType: 'oddOneOut',
      question: 'أوجد المختلف',
      options: ['⚽', '🏀', 'سهل جداً', ''],
      correctIndex: 1,
    };
    const emojiSlide: QuestionSlide = {
      id: 's-emoji-sched',
      badgeText: '2',
      slideType: 'emojiPuzzle',
      question: 'خمّن من الإيموجي',
      options: ['👑 🦁', 'فيلم', 'الأسد الملك', ''],
      correctIndex: 2,
    };
    const hlSlide: QuestionSlide = {
      id: 's-hl-sched',
      badgeText: '3',
      slideType: 'higherLower',
      question: 'هل الثاني أعلى أم أقل؟',
      options: ['الأول', '100', 'الثاني', '250'],
      correctIndex: 0,
    };

    const oddSched = computeSlideSchedule(oddSlide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const emojiSched = computeSlideSchedule(emojiSlide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const hlSched = computeSlideSchedule(hlSlide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);

    // Single-stage puzzle formats collapse options 2..4 to match option 1 start time
    expect(oddSched.tOptionStarts[1]).toBe(oddSched.tOptionStarts[0]);
    expect(emojiSched.tOptionStarts[1]).toBe(emojiSched.tOptionStarts[0]);
    // Dual-card format distinguishes first and second option timing
    expect(hlSched.tOptionStarts[1]).toBeGreaterThanOrEqual(hlSched.tOptionStarts[0]);
    expect(oddSched.tRevealStart).toBeGreaterThan(oddSched.tThinkingStart);
    expect(oddSched.duration).toBeGreaterThan(oddSched.tRevealStart);
  });

  it('never leaks spoilers during Phase 2 in captions, subtitles, or TTS for oddOneOut, emojiPuzzle, and higherLower', () => {
    const oddSlide: QuestionSlide = {
      id: 's-odd-noleak',
      badgeText: '1',
      slideType: 'oddOneOut',
      question: 'أوجد المختلف',
      options: ['🍓', '🍅', 'تلميح سري', ''],
      correctIndex: 1,
    };
    const emojiSlide: QuestionSlide = {
      id: 's-emoji-noleak',
      badgeText: '2',
      slideType: 'emojiPuzzle',
      question: 'خمّن الإيموجي',
      options: ['🕷️ 🧑', 'أبطال خارقون', 'سبايدرمان', ''],
      correctIndex: 2,
    };
    const hlSlide: QuestionSlide = {
      id: 's-hl-noleak',
      badgeText: '3',
      slideType: 'higherLower',
      question: 'أعلى أم أقل؟',
      options: ['القمر', '3474 كم', 'المريخ', '6779 كم'],
      correctIndex: 0,
    };

    // Spoken option getters hide secret answer fields
    expect(getSlideSpokenOption(oddSlide, 1)).toBe('');
    expect(getSlideSpokenOption(emojiSlide, 0)).toContain('أبطال خارقون');
    expect(getSlideSpokenOption(emojiSlide, 0)).not.toContain('سبايدرمان');
    expect(getSlideSpokenOption(hlSlide, 1)).not.toContain('6779');
    expect(getSlideSpokenAnswer(emojiSlide)).toContain('سبايدرمان');
    const hlSpokenAns = getSlideSpokenAnswer(hlSlide).replace(/[\u064B-\u065F\u0670]/g, '');
    expect(hlSpokenAns).toContain('أعلى');
    expect(hlSpokenAns).toContain('6779');

    // Phase 2 captions & subtitle cues do not leak answer strings before reveal
    const emojiSched = computeSlideSchedule(emojiSlide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const phase2Caption = computeActiveCaptionState(emojiSlide, emojiSched.tOptionStarts[0] + 0.05, emojiSched);
    expect(phase2Caption?.text).not.toContain('سبايدرمان');

    const hlSched = computeSlideSchedule(hlSlide, 0, 0, DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const hlPhase2Caption = computeActiveCaptionState(hlSlide, hlSched.tOptionStarts[0] + 0.05, hlSched);
    expect(hlPhase2Caption?.text).not.toContain('6779');

    const cues = buildProjectSubtitleCues([emojiSlide, hlSlide], DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const phase2Cues = cues.filter((c) => !c.text.includes('سبايدرمان') && !c.text.includes('6779'));
    expect(phase2Cues.length).toBeGreaterThan(0);
    expect(cues.some((c) => c.text.includes('سبايدرمان'))).toBe(true);
    expect(cues.some((c) => c.text.includes('6779'))).toBe(true);
  });

  it('keeps elimination doors sound sequence synced and applies new viral starter kits', () => {
    const elimSlide: QuestionSlide = {
      id: 's-elim-sfx',
      badgeText: '1',
      slideType: 'elimination',
      question: 'اختر الباب الصحيح',
      options: ['باب 1', 'باب 2', 'باب 3', 'باب 4'],
      correctIndex: 2,
    };
    const [sched] = computeProjectTimeline([elimSlide], DEFAULT_TIMING, DEFAULT_AUDIO, DEFAULT_TEMPLATE);
    const events = collectSoundEventsInInterval(
      0,
      sched.endTime + 0.5,
      [elimSlide],
      DEFAULT_TIMING,
      DEFAULT_AUDIO,
      DEFAULT_TEMPLATE
    );
    expect(events.some((e) => e.type === 'correctReveal')).toBe(true);

    const newKitIds = ['oddOneOutTrend', 'tierEscalation3Levels', 'eliminationDoors'];
    newKitIds.forEach((kitId) => {
      expect(CHANNEL_STARTER_KITS.some((k) => k.id === kitId)).toBe(true);
      const updated = applyChannelStarterKit(makeBaseProject(), kitId);
      expect(updated.template.bgMotion).toMatch(/bouncingBallLoop|neonTunnel|auroraWaves/);
    });
  });

  it('creates starter slides and viralTrends projects for every game and challenge in VIRAL_GAME_OPTIONS', () => {
    expect(VIRAL_GAME_OPTIONS).toHaveLength(17);
    expect(VIRAL_GAME_OPTIONS.some((g) => g.id === 'oddOneOut')).toBe(true);

    VIRAL_GAME_OPTIONS.forEach((game, idx) => {
      const slide = createStarterSlideForType(game.id, idx + 1);
      expect(slide.slideType).toBe(game.id);
      expect(slide.question.trim().length).toBeGreaterThan(0);

      const proj = createWorkspaceProject('viralTrends', undefined, false, game.id);
      expect(proj.workspaceType).toBe('viralTrends');
      expect(proj.slides[0]?.slideType).toBe(game.id);
      expect(inferProjectWorkspaceType(proj)).toBe('viralTrends');
    });
  });
});
