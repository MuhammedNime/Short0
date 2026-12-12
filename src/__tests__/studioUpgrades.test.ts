import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseStudioRoute } from '../StudioRouter';
import { collectSoundEventsInInterval, renderQuizFrame } from '../canvas/quizRenderer';
import {
  STARTER_BRAND_KITS,
  applyBrandKitToProject,
} from '../storage/brandKits';
import {
  autoScheduleProjectsAsync,
  deleteCalendarEntryAsync,
  loadCalendarEntriesAsync,
  upsertCalendarEntryAsync,
} from '../storage/calendarStore';
import {
  FULL_STUDIO_PACKAGES,
} from '../storage/customPresets';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  PRESET_BACKDROPS,
  PresetId,
  applyStudioThemePreset,
  computeSlideSchedule,
  createDefaultProject,
} from '../types/quiz';
import {
  THEME_METADATA_MAP,
  getThemeLibraryEntries,
} from '../types/themesCatalog';
import {
  buildChallengePayloadFromProject,
  decodeChallengePayloadAsync,
  encodeChallengePayloadAsync,
  encodeChallengePayloadSync,
} from '../utils/challengeShare';
import {
  buildCompilationProject,
  computeLiveIqHudStats,
  formatYouTubeTimestamp,
  generateYouTubeChaptersFromProject,
  insertMidRollBreakSlides,
  isAutoMidRollSlide,
  removeAutoMidRollSlides,
  splitProjectIntoSeriesParts,
} from '../utils/compilationBuilder';
import {
  analyzeProjectBeforeExport,
  applyAnalyzerAutoFixes,
} from '../utils/projectAnalyzer';
import {
  applyViralEscalationToSlides,
  buildOfflineTitleVariants,
  buildTranslatedProjectClone,
  evaluateShortsTitleFit,
  resolveCanvasDirection,
} from '../utils/videoRetention';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('pre-export pacing & density analyzer', () => {
  it('flags Shorts duration > 60s, disabled voiceover sync, out-of-bounds offsets, and fixes them', () => {
    const project = createDefaultProject();
    project.template = {
      ...project.template,
      aspectRatio: '9:16',
      questionY: 8,
      optionsStartY: 78,
      globalScale: 1.25,
    };
    project.timing = {
      ...project.timing,
      thinkingDuration: 1.2,
      autoSyncWithAudio: false,
    };
    project.slides = Array.from({ length: 7 }, (_, i) => ({
      ...project.slides[0],
      id: `slide-${i}`,
      question: `سؤال اختبار رقم ${i + 1}`,
      voiceover:
        i === 0
          ? { question: { dataUrl: 'data:audio/wav;base64,AAAA', fileName: 'q1.wav', duration: 2 } }
          : undefined,
    }));

    const report = analyzeProjectBeforeExport(project);
    expect(report.warningCount).toBeGreaterThan(0);
    expect(report.issues.some((i) => i.id === 'shorts-over-60s')).toBe(true);
    expect(report.issues.some((i) => i.id === 'voice-sync-disabled')).toBe(true);
    expect(report.issues.some((i) => i.id === 'thinking-too-short')).toBe(true);
    expect(report.issues.some((i) => i.id === 'safe-zone-offset-risk')).toBe(true);
    expect(report.fixableCount).toBeGreaterThanOrEqual(3);

    const fixed = applyAnalyzerAutoFixes(project);
    expect(fixed.timing.autoSyncWithAudio).toBe(true);
    expect(fixed.timing.thinkingDuration).toBeGreaterThanOrEqual(3.5);
    expect(fixed.template.questionY).toBeGreaterThanOrEqual(16);
    expect(fixed.template.optionsStartY).toBeLessThanOrEqual(68);
    expect(fixed.template.globalScale).toBeLessThanOrEqual(1.1);

    const postReport = analyzeProjectBeforeExport(fixed);
    expect(postReport.issues.some((i) => i.id === 'voice-sync-disabled')).toBe(false);
    expect(postReport.issues.some((i) => i.id === 'safe-zone-offset-risk')).toBe(false);
    expect(postReport.issues.some((i) => i.id === 'thinking-too-short')).toBe(false);
  });
});

describe('interactive challenge URL sharing & routing', () => {
  it('encodes and decodes Arabic quiz challenge payload via sync and async codecs', async () => {
    const project = createDefaultProject();
    project.name = 'تحدي المعلومات السريع';
    project.slides = [
      {
        id: 'q-1',
        slideType: 'multiple',
        badgeText: 'السؤال 1',
        question: 'ما هي أكبر قارة في العالم؟',
        options: ['أفريقيا', 'آسيا', 'أوروبا', 'أمريكا'],
        correctIndex: 1,
        explanationText: 'آسيا تغطي نحو 30% من مساحة اليابسة.',
      },
    ];

    const payload = buildChallengePayloadFromProject(project);
    const syncToken = encodeChallengePayloadSync(payload);
    expect(syncToken.startsWith('u.')).toBe(true);
    const decodedSync = await decodeChallengePayloadAsync(syncToken);
    expect(decodedSync?.title).toBe('تحدي المعلومات السريع');
    expect(decodedSync?.slides[0].options[1]).toBe('آسيا');

    const asyncToken = await encodeChallengePayloadAsync(payload);
    const decodedAsync = await decodeChallengePayloadAsync(asyncToken);
    expect(decodedAsync?.slides.length).toBe(1);
    expect(decodedAsync?.slides[0].explanationText).toContain('30%');
  });

  it('routes /challenge and ?c= tokens cleanly in StudioRouter', () => {
    const byPath = parseStudioRoute('/challenge', '?c=abc123');
    expect(byPath).toEqual({ view: 'challenge', token: 'abc123' });

    const byQuery = parseStudioRoute('/', '?challenge=xyz789');
    expect(byQuery).toEqual({ view: 'challenge', token: 'xyz789' });
  });
});

describe('starter channel brand kits', () => {
  it('applies brand colors, ambient sound, bgMusic, and thinking duration together', () => {
    const base = createDefaultProject();
    const kit = STARTER_BRAND_KITS[0];
    expect(kit).toBeDefined();

    const updated = applyBrandKitToProject(base, kit);
    expect(updated.template.brandHandleText).toBe(kit.brandHandleText);
    expect(updated.template.fontFamily).toBe(kit.fontFamily);
    expect(updated.audio.ambient?.id).toBe(kit.ambientPreset);
    expect(updated.audio.bgMusic?.bgPresetId).toBe(kit.bgMusicPreset);
    expect(updated.timing.thinkingDuration).toBe(kit.thinkingDuration);
  });
});

describe('publishing content calendar store', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);
    vi.stubGlobal('window', { localStorage: mem });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('upserts, auto-schedules unscheduled projects without day collisions, and deletes entries', async () => {
    await upsertCalendarEntryAsync({
      projectId: 'p-1',
      projectName: 'الحلقة الأولى',
      workspaceType: 'quiz4',
      scheduledDate: '2026-12-10',
      scheduledTime: '18:00',
      status: 'scheduled',
      platform: 'youtube',
    });

    const { entries, addedCount } = await autoScheduleProjectsAsync(
      [
        { id: 'p-1', name: 'الحلقة الأولى', updatedAt: 1, slideCount: 4, workspaceType: 'quiz4', aspectRatio: '9:16' },
        { id: 'p-2', name: 'الحلقة الثانية', updatedAt: 2, slideCount: 5, workspaceType: 'quiz4', aspectRatio: '9:16' },
        { id: 'p-3', name: 'الحلقة الثالثة', updatedAt: 3, slideCount: 5, workspaceType: 'quiz3', aspectRatio: '9:16' },
      ],
      {
        startDate: '2026-12-10',
        time: '19:30',
        cadence: 'every2days',
        platform: 'youtube',
        onlyUnscheduled: true,
      }
    );

    expect(addedCount).toBe(2);
    expect(entries.length).toBe(3);
    const dates = entries.map((e) => e.scheduledDate);
    expect(new Set(dates).size).toBe(3);
    expect(dates).toContain('2026-12-10');
    expect(dates).toContain('2026-12-12');
    expect(dates).toContain('2026-12-14');

    const loaded = await loadCalendarEntriesAsync();
    expect(loaded.length).toBe(3);

    const afterDelete = await deleteCalendarEntryAsync(loaded[0].id);
    expect(afterDelete.length).toBe(2);
  });
});

describe('video viral retention & global translation cloner', () => {
  it('detects LTR for translated Latin scripts and RTL for Arabic scripts', () => {
    expect(resolveCanvasDirection('ما هي عاصمة اليابان؟')).toBe('rtl');
    expect(resolveCanvasDirection('What is the capital of Japan?')).toBe('ltr');
    expect(resolveCanvasDirection('Quelle est la capitale de la France ?')).toBe('ltr');
    expect(resolveCanvasDirection("Türkiye'nin başkenti neresidir?")).toBe('ltr');
    expect(resolveCanvasDirection('12 + 8 = ?')).toBe('rtl');
  });

  it('applies progressive 90%->40%->1% difficulty escalation and preserves narrative slides', () => {
    const base = createDefaultProject();
    const s0 = base.slides[0];
    const slides = [
      { ...s0, id: 's1', slideType: 'multiple' as const },
      { ...s0, id: 's2', slideType: 'multiple' as const },
      { ...s0, id: 's3', slideType: 'multiple' as const },
      { ...s0, id: 's4', slideType: 'stickmanScene' as const },
      { ...s0, id: 's5', slideType: 'multiple' as const },
    ];

    const escalated = applyViralEscalationToSlides(slides, { enableLastCliffhanger: true });
    expect(escalated[0].difficulty).toBe('easy');
    expect(escalated[1].difficulty).toBe('medium');
    expect(escalated[2].difficulty).toBe('medium');
    expect(escalated[3].difficulty).toBeUndefined();
    expect(escalated[4].difficulty).toBe('hard');
    expect(escalated[4].commentBaitCliffhanger).toBe(true);
  });

  it('evaluates Shorts title cut-off thresholds and creates 3 competing viral angles', () => {
    expect(evaluateShortsTitleFit('اختبار ذكاء سريع! #Shorts', '9:16').status).toBe('optimal');
    expect(evaluateShortsTitleFit('ا'.repeat(58), '9:16').status).toBe('acceptable');
    expect(evaluateShortsTitleFit('ا'.repeat(72), '9:16').status).toBe('truncated');

    const base = createDefaultProject();
    const variants = buildOfflineTitleVariants(base.slides, '9:16');
    expect(variants.length).toBe(3);
    expect(variants.every((v) => v.title.includes('#Shorts'))).toBe(true);
  });

  it('clones project into target language while stripping stale Arabic voiceover and preserving styling', () => {
    const src = createDefaultProject();
    src.template = {
      ...src.template,
      introHookText: 'هل أنت ذكي؟',
      introHookAudio: { dataUrl: 'data:audio/wav;base64,AAAA', fileName: 'hook.wav', duration: 1.5 },
      endCardAudio: { dataUrl: 'data:audio/wav;base64,BBBB', fileName: 'end.wav', duration: 2 },
      aiPresenter: {
        enabled: true,
        provider: 'tavus',
        videoId: 'v-1',
        replicaId: 'r-1',
        replicaName: 'Presenter',
        script: 'هل أنت ذكي؟',
        voiceSource: 'script',
        mimeType: 'video/mp4',
        naturalDuration: 4,
        mediaKey: 'pres-1',
        scope: 'intro',
        placement: 'bottomCenter',
        x: 50,
        y: 50,
        scale: 1,
        frameShape: 'circleCam',
        bgMode: 'original',
        trimStart: 0,
        trimEnd: 4,
        startOffset: 0,
        displayDuration: 4,
        volume: 1,
      },
    };
    src.slides = [
      {
        ...src.slides[0],
        correctIndex: 2,
        voiceover: {
          question: { dataUrl: 'data:audio/wav;base64,CCCC', fileName: 'q1.wav', duration: 2 },
        },
      },
    ];

    const cloned = buildTranslatedProjectClone(
      src,
      {
        projectName: 'Brain Challenge EN',
        introHookText: 'Are you smart enough?',
        endCardText: 'Thanks for watching!',
        slides: [
          {
            badgeText: 'Question 1',
            question: 'Which planet is known as the Red Planet?',
            options: ['Venus', 'Jupiter', 'Mars', 'Saturn'],
            explanationText: 'Iron oxide gives Mars its reddish color.',
          },
        ],
      },
      'en'
    );

    expect(cloned.id).not.toBe(src.id);
    expect(cloned.name).toBe('Brain Challenge EN');
    expect(cloned.template.questionBoxColor).toBe(src.template.questionBoxColor);
    expect(cloned.template.introHookText).toBe('Are you smart enough?');
    expect(cloned.template.introHookAudio).toBeUndefined();
    expect(cloned.template.endCardAudio).toBeUndefined();
    expect(cloned.template.aiPresenter?.enabled).toBe(false);
    expect(cloned.slides[0].correctIndex).toBe(2);
    expect(cloned.slides[0].voiceover).toBeUndefined();
    expect(cloned.slides[0].options[2]).toBe('Mars');
    expect(cloned.publishKit).toBeUndefined();
  });
});

describe('viral YouTube growth formats, audio tension & project normalization', () => {
  it('builds a 16:9 compilation project with round dividers, IQ ladder, and YouTube chapters', () => {
    const p1 = createDefaultProject();
    p1.name = 'تحدي العواصم';
    const p2 = createDefaultProject();
    p2.name = 'تحدي الفضاء';

    const res = buildCompilationProject([p1, p2], {
      title: 'أقوى تحدي مجمّع',
      aspectRatio: '16:9',
      includeRoundDividers: true,
      enableIqLadder: true,
    });

    expect(res.project.template.aspectRatio).toBe('16:9');
    expect(res.project.template.showIqMeter).toBe(true);
    expect(res.project.template.iqStartValue).toBe(90);
    expect(res.project.slides.some((s) => s.slideType === 'quoteCard')).toBe(true);
    expect(res.roundCount).toBe(2);
    expect(res.chaptersText).toContain('00:00');
    expect(res.chaptersText).toContain('تحدي الفضاء');
    expect(formatYouTubeTimestamp(3665)).toBe('1:01:05');
  });

  it('splits a 5-slide project into series parts with cliffhanger bait on non-final parts', () => {
    const src = createDefaultProject();
    const s0 = src.slides[0];
    src.name = 'اختبار الذكاء';
    src.slides = Array.from({ length: 5 }, (_, i) => ({
      ...s0,
      id: `s-${i + 1}`,
      slideType: 'multiple' as const,
      question: `سؤال رقم ${i + 1}`,
    }));

    const parts = splitProjectIntoSeriesParts(src, {
      partsCount: 2,
      cliffhangerLastQuestion: true,
    });

    expect(parts.length).toBe(2);
    expect(parts[0].name).toContain('الجزء 1 من 2');
    expect(parts[1].name).toContain('الجزء 2 من 2');
    expect(parts[0].slides.length + parts[1].slides.length).toBe(5);
    expect(parts[0].slides[parts[0].slides.length - 1].commentBaitCliffhanger).toBe(true);
    expect(Boolean(parts[1].slides[parts[1].slides.length - 1].commentBaitCliffhanger)).toBe(false);
  });

  it('scales Live IQ HUD stats from starting IQ up to genius 1% rank', () => {
    const first = computeLiveIqHudStats(0, 5, 90);
    const last = computeLiveIqHudStats(4, 5, 90);
    expect(first.iq).toBe(90);
    expect(last.iq).toBeGreaterThan(125);
    expect(last.rankLabel).toBe('عبقري 1% 🧠');
  });

  it('schedules urgentTensionMode heartbeats and fakeoutPlotTwist decoy + delayed reveal SFX', () => {
    const project = createDefaultProject();
    project.template = {
      ...project.template,
      showIntroHook: false,
      urgentTensionMode: true,
    };
    project.timing = {
      ...project.timing,
      thinkingDuration: 4,
      revealHoldDuration: 3,
      autoSyncWithAudio: false,
    };
    project.slides = [
      {
        ...project.slides[0],
        fakeoutPlotTwist: true,
        voiceover: undefined,
      },
    ];

    const events = collectSoundEventsInInterval(
      -0.1,
      20,
      project.slides,
      project.timing,
      project.audio,
      project.template
    );

    const heartbeats = events.filter((e) => e.type === 'heartbeat');
    const fakeouts = events.filter((e) => e.type === 'fakeoutDecoy');
    const reveals = events.filter((e) => e.type === 'correctReveal');

    expect(heartbeats.length).toBe(5);
    expect(fakeouts.length).toBe(1);
    expect(reveals.length).toBe(1);
  });

  it('normalizes new viral cuts, backgrounds, split-screen, and retention flags safely', () => {
    const base = createDefaultProject();
    const normalized = normalizeLoadedProject({
      ...base,
      template: {
        ...base.template,
        bgMotion: 'ringEscape',
        slideTransition: 'whipPanBlur',
        splitScreenEnabled: true,
        splitScreenPreset: 'synthwaveGrid' as never,
        showIqMeter: true,
        iqStartValue: 105,
        urgentTensionMode: true,
        showLiveChatReactions: true,
      },
      slides: [
        {
          ...base.slides[0],
          imageChallengeMode: 'pixelMosaicReveal',
          fakeoutPlotTwist: true,
        },
      ],
    });

    expect(normalized.template.bgMotion).toBe('ringEscape');
    expect(normalized.template.slideTransition).toBe('whipPanBlur');
    expect(normalized.template.splitScreenEnabled).toBe(true);
    expect(normalized.template.splitScreenPreset).toBe('parkourRunner');
    expect(normalized.template.showIqMeter).toBe(true);
    expect(normalized.template.iqStartValue).toBe(105);
    expect(normalized.template.urgentTensionMode).toBe(true);
    expect(normalized.template.showLiveChatReactions).toBe(true);
    expect(normalized.slides[0].imageChallengeMode).toBe('pixelMosaicReveal');
    expect(normalized.slides[0].fakeoutPlotTwist).toBe(true);
  });
});

describe('long-form 16:9 studio themes, widescreen backdrops & packages', () => {
  const LONGFORM_IDS: PresetId[] = [
    'podcastStudio',
    'documentaryNoir',
    'lateNightBroadcast',
    'atlasGeography',
    'futureObservatory',
    'marathonGrandArena',
  ];

  it('registers all 6 long-form presets with 16:9 wideSrc backdrops and catalog metadata', () => {
    const entries = getThemeLibraryEntries('16:9');
    for (const id of LONGFORM_IDS) {
      const backdrop = PRESET_BACKDROPS.find((p) => p.id === id);
      expect(backdrop).toBeDefined();
      expect(backdrop?.src).toBeTruthy();
      expect(backdrop?.wideSrc).toContain('bg_wide_');

      const meta = THEME_METADATA_MAP[id];
      expect(meta?.category).toBe('longform');
      expect(meta?.wideStage).toBe(true);

      const entry = entries.find((e) => e.id === id);
      expect(entry).toBeDefined();

      const base = createDefaultProject();
      const applied = applyStudioThemePreset({ ...base.template, aspectRatio: '16:9' }, id);
      expect(applied.presetId).toBe(id);
      expect(applied.questionTextColor).toBeTruthy();
      expect(applied.optionBoxColor).toBeTruthy();
    }
  });

  it('provides 3 full 16:9 long-form studio packages in FULL_STUDIO_PACKAGES', () => {
    const longPackages = FULL_STUDIO_PACKAGES.filter((p) =>
      p.id.startsWith('longform-')
    );
    expect(longPackages.length).toBe(3);
    for (const pkg of longPackages) {
      expect(LONGFORM_IDS).toContain(pkg.presetId);
      expect(pkg.templatePatch.aspectRatio).toBe('16:9');
      expect(pkg.timingPatch.thinkingDuration).toBeGreaterThanOrEqual(6);
    }
  });

  it('preserves long-form presetId and 16:9 aspectRatio in normalizeLoadedProject', () => {
    for (const id of ['podcastStudio', 'documentaryNoir', 'marathonGrandArena'] as PresetId[]) {
      const base = createDefaultProject();
      const themed = applyStudioThemePreset({ ...base.template, aspectRatio: '16:9' }, id);
      const normalized = normalizeLoadedProject({
        ...base,
        template: themed,
      });
      expect(normalized.template.presetId).toBe(id);
      expect(normalized.template.aspectRatio).toBe('16:9');
    }
  });
});

function createMockCanvasContext(): CanvasRenderingContext2D {
  const grad = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    canvas: { width: 1920, height: 1080 },
    measureText: (txt: string) => ({ width: (txt || '').length * 14 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      return () => {};
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('opt-in dual-host dialogue, mid-roll breaks, chapters & 16:9 TV studio stage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults wideLayoutMode to centered and safely normalizes tvSidebar & midRollEveryN', () => {
    const base = createDefaultProject();
    expect(normalizeLoadedProject(base).template.wideLayoutMode).toBe('centered');

    const normalized = normalizeLoadedProject({
      ...base,
      template: {
        ...base.template,
        aspectRatio: '16:9',
        wideLayoutMode: 'tvSidebar',
        midRollEveryN: 5,
        midRollPromptText: 'استراحة سريعة!',
      },
    });
    expect(normalized.template.wideLayoutMode).toBe('tvSidebar');
    expect(normalized.template.midRollEveryN).toBe(5);
    expect(normalized.template.midRollPromptText).toBe('استراحة سريعة!');
  });

  it('inserts and removes non-destructive auto mid-roll break cards cleanly', () => {
    const base = createDefaultProject();
    const s0 = base.slides[0];
    const tenQuizSlides = Array.from({ length: 10 }, (_, i) => ({
      ...s0,
      id: `q-${i + 1}`,
      slideType: 'multiple' as const,
      question: `سؤال رقم ${i + 1}`,
    }));

    const withBreaks = insertMidRollBreakSlides(tenQuizSlides, 5);
    expect(withBreaks.length).toBe(11);
    expect(isAutoMidRollSlide(withBreaks[5])).toBe(true);
    expect(withBreaks[5].slideType).toBe('quoteCard');

    const restored = removeAutoMidRollSlides(withBreaks);
    expect(restored.length).toBe(10);
    expect(restored.every((s) => !isAutoMidRollSlide(s))).toBe(true);
  });

  it('generates standalone YouTube chapters starting at 00:00 with monotonic timestamps', () => {
    const project = createDefaultProject();
    project.template = { ...project.template, showIntroHook: true, introHookDuration: 2.0 };
    project.slides = Array.from({ length: 4 }, (_, i) => ({
      ...project.slides[0],
      id: `ch-${i + 1}`,
      question: `السؤال التفاعلي رقم ${i + 1}`,
    }));

    const res = generateYouTubeChaptersFromProject(project);
    expect(res.items.length).toBeGreaterThanOrEqual(4);
    expect(res.items[0].timestamp).toBe('00:00');
    expect(res.chaptersText.startsWith('00:00')).toBe(true);
    for (let i = 1; i < res.items.length; i++) {
      expect(res.items[i].seconds).toBeGreaterThanOrEqual(res.items[i - 1].seconds);
    }
  });

  it('schedules dual-host dialogue audio lines sequentially without overlap', () => {
    const project = createDefaultProject();
    project.template = { ...project.template, showIntroHook: false };
    project.timing = { ...project.timing, autoSyncWithAudio: true, audioEndGap: 0.2 };
    const clip = (name: string, duration: number) => ({
      fileName: name,
      dataUrl: 'data:audio/wav;base64,AAAA',
      duration,
    });
    const dialogueSlide = {
      ...project.slides[0],
      slideType: 'dialogue' as const,
      speakerNames: ['المقدم', 'المحلل'] as [string, string],
      options: ['السطر الأول', 'السطر الثاني', 'السطر الثالث', 'السطر الرابع'] as [
        string,
        string,
        string,
        string,
      ],
      voiceover: {
        options: [
          clip('l1.wav', 1.5),
          clip('l2.wav', 2.0),
          clip('l3.wav', 1.4),
          clip('l4.wav', 1.8),
        ] as [
          ReturnType<typeof clip>,
          ReturnType<typeof clip>,
          ReturnType<typeof clip>,
          ReturnType<typeof clip>,
        ],
      },
    };

    const sched = computeSlideSchedule(dialogueSlide, 0, 0, project.timing, project.audio, project.template);
    expect(sched.tOptionStarts[1]).toBeGreaterThanOrEqual(sched.tOptionStarts[0] + 1.5);
    expect(sched.tOptionStarts[2]).toBeGreaterThanOrEqual(sched.tOptionStarts[1] + 2.0);
    expect(sched.tOptionStarts[3]).toBeGreaterThanOrEqual(sched.tOptionStarts[2] + 1.4);

    const events = collectSoundEventsInInterval(
      -0.1,
      sched.duration + 0.5,
      [dialogueSlide],
      project.timing,
      project.audio,
      project.template
    );
    const lineEvents = events.filter((e) => e.type === 'optionEnter');
    expect(lineEvents.length).toBe(4);
  });

  it('renders 16:9 tvSidebar layout, dialogue stage, and storyScene without runtime errors', () => {
    const ctx = createMockCanvasContext();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 1920,
        height: 1080,
        getContext: () => ctx,
      }),
    });
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onerror?.());
        }
      }
    );

    const project = createDefaultProject();
    project.template = {
      ...project.template,
      aspectRatio: '16:9',
      wideLayoutMode: 'tvSidebar',
      showIqMeter: true,
      showPrizeLadder: true,
      showIntroHook: false,
    };
    project.slides = [
      { ...project.slides[0], slideType: 'multiple', question: 'اختبار عمود الاستوديو' },
      {
        ...project.slides[0],
        id: 'dial-1',
        slideType: 'dialogue',
        speakerNames: ['أحمد', 'سارة'],
        question: 'حوار بودكاست',
        options: ['أهلاً بكم', 'مرحباً', 'نقطة مهمة', 'بالتأكيد'],
      },
      {
        ...project.slides[0],
        id: 'story-1',
        slideType: 'storyScene',
        question: 'فصل وثائقي أول',
        options: ['نقطة أولى', 'نقطة ثانية', '', ''],
        sceneCameraMotion: 'zoomIn',
      },
    ];

    expect(() => {
      renderQuizFrame(ctx, 1.5, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 14.0, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 22.0, project.slides, project.template, project.timing, project.audio, true);
    }).not.toThrow();
  });
});


