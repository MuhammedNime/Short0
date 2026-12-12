import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeAudioBufferToWavBlob, soundEngine } from '../audio/soundEngine';
import { collectSoundEventsInInterval, renderQuizFrame } from '../canvas/quizRenderer';
import { renderQuizThumbnailCanvas } from '../canvas/thumbnailRenderer';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  computeProjectTimeline,
  computeSlideSchedule,
  createDefaultProject,
  getActiveExportSlides,
  getTotalDuration,
  getVoiceSpeedRate,
  resolveSlideEngagementCta,
} from '../types/quiz';
import { generateYouTubeChaptersFromProject } from '../utils/compilationBuilder';
import { parseFlexibleBulkImportText } from '../utils/flexibleBulkParser';
import { analyzeProjectBeforeExport } from '../utils/projectAnalyzer';
import { drawQrCodeOnCanvas, generateQrMatrix } from '../utils/qrMatrix';
import { buildProjectSubtitleCues } from '../utils/subtitleExport';

function createMockCanvasContext(): CanvasRenderingContext2D {
  const grad = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    canvas: { width: 1080, height: 1920 },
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

describe('QR matrix generator & End Card canvas drawing', () => {
  it('generates valid square QR matrices with finder squares across URL lengths', () => {
    expect(generateQrMatrix('')).toBeNull();
    expect(generateQrMatrix('   ')).toBeNull();

    const shortQr = generateQrMatrix('https://youtube.com/@QuizPro');
    expect(shortQr).not.toBeNull();
    expect(shortQr!.size).toBeGreaterThanOrEqual(21);
    expect(shortQr!.modules.length).toBe(shortQr!.size);
    expect(shortQr!.modules[0].length).toBe(shortQr!.size);
    // Top-left finder corners are always dark modules
    expect(shortQr!.modules[0][0]).toBe(true);
    expect(shortQr!.modules[0][6]).toBe(true);
    expect(shortQr!.modules[6][0]).toBe(true);

    const longQr = generateQrMatrix(
      'https://youtube.com/watch?v=dQw4w9WgXcQ&list=PL_QuizPro_LongForm_Series_2026'
    );
    expect(longQr).not.toBeNull();
    expect(longQr!.version).toBeGreaterThanOrEqual(shortQr!.version);
  });

  it('draws QR code onto a 2D canvas without throwing', () => {
    const ctx = createMockCanvasContext();
    expect(drawQrCodeOnCanvas(ctx, 'https://t.me/quizpro', 100, 100, 200)).toBe(true);
    expect(drawQrCodeOnCanvas(ctx, '', 100, 100, 200)).toBe(false);
  });
});

describe('RFC-4180 CSV & semicolon bulk import parser', () => {
  it('parses comma CSV with headers, Arabic letters, quoted commas, and escaped quotes', () => {
    const csv = [
      'question,option1,option2,option3,option4,correct,explanation',
      '"ما هي عاصمة ""الأردن""، ومتى تأسست؟",عمان,الزرقاء,إربد,العقبة,أ,"عمّان هي العاصمة منذ 1921"',
      'ما هو الكوكب الأحمر؟,الزهرة,المريخ,زحل,عطارد,2,أكسيد الحديد يمنحه اللون الأحمر',
    ].join('\n');

    const slides = parseFlexibleBulkImportText(csv);
    expect(slides.length).toBe(2);
    expect(slides[0].question).toContain('"الأردن"،');
    expect(slides[0].options).toEqual(['عمان', 'الزرقاء', 'إربد', 'العقبة']);
    expect(slides[0].correctIndex).toBe(0);
    expect(slides[0].explanationText).toContain('1921');
    expect(slides[1].correctIndex).toBe(1);
    expect(slides[1].options[1]).toBe('المريخ');
  });

  it('parses semicolon-delimited Excel CSV rows and respects format overrides', () => {
    const csv = [
      'السؤال;أ;ب;ج;د;الإجابة',
      'أسرع جولة: ما رمز الذهب؟;Au;Ag;Fe;Cu;1',
    ].join('\n');

    const slides = parseFlexibleBulkImportText(csv, {
      defaultCategory: 'science',
      formatOverride: 'blitzRush',
    });
    expect(slides.length).toBe(1);
    expect(slides[0].slideType).toBe('blitzRush');
    expect(slides[0].category).toBe('science');
    expect(slides[0].options[0]).toBe('Au');
    expect(slides[0].correctIndex).toBe(0);
  });
});

describe('Voice speed rate, blitzRush timing & skipped slide filtering', () => {
  it('clamps voiceSpeed between 0.75 and 1.35 and scales voiceover durations accordingly', () => {
    expect(getVoiceSpeedRate(undefined)).toBe(1);
    expect(getVoiceSpeedRate({ voiceSpeed: 0.4 })).toBe(0.75);
    expect(getVoiceSpeedRate({ voiceSpeed: 2.0 })).toBe(1.35);
    expect(getVoiceSpeedRate({ voiceSpeed: 1.25 })).toBe(1.25);

    const project = createDefaultProject();
    project.slides[0] = {
      ...project.slides[0],
      voiceover: {
        question: { fileName: 'q.wav', dataUrl: 'data:audio/wav;base64,AAAA', duration: 4 },
      },
    };
    const normalTiming = { ...project.timing, autoSyncWithAudio: true, voiceSpeed: 1.0 };
    const fastTiming = { ...project.timing, autoSyncWithAudio: true, voiceSpeed: 1.25 };

    const sNormal = computeSlideSchedule(
      project.slides[0],
      0,
      0,
      normalTiming,
      project.audio,
      project.template
    );
    const sFast = computeSlideSchedule(
      project.slides[0],
      0,
      0,
      fastTiming,
      project.audio,
      project.template
    );
    expect(sFast.tOptionStarts[0]).toBeLessThan(sNormal.tOptionStarts[0]);
  });

  it('keeps blitzRush thinking duration tight and snappy (<= 3.2s)', () => {
    const project = createDefaultProject();
    const blitzSlide = {
      ...project.slides[0],
      slideType: 'blitzRush' as const,
      voiceover: undefined,
    };
    const slowTiming = { ...project.timing, thinkingDuration: 8, autoSyncWithAudio: false };
    const sched = computeSlideSchedule(
      blitzSlide,
      0,
      0,
      slowTiming,
      project.audio,
      project.template
    );
    expect(sched.thinkingDuration).toBeLessThanOrEqual(3.2);
  });

  it('excludes disabled slides from active export, chapters, subtitles, and pre-export analyzer', () => {
    const project = createDefaultProject();
    const base = project.slides[0];
    project.template = { ...project.template, showIntroHook: false, showEndCard: false };
    project.slides = [
      { ...base, id: 's-1', question: 'السؤال النشط الأول', disabled: false },
      { ...base, id: 's-2', question: 'السؤال المستبعد مؤقتاً', disabled: true },
      { ...base, id: 's-3', question: 'السؤال النشط الثاني' },
    ];

    const active = getActiveExportSlides(project.slides);
    expect(active.map((s) => s.id)).toEqual(['s-1', 's-3']);

    const cues = buildProjectSubtitleCues(
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    const allCueText = cues.map((c) => c.text).join('\n');
    expect(allCueText).toContain('السؤال النشط الأول');
    expect(allCueText).toContain('السؤال النشط الثاني');
    expect(allCueText).not.toContain('السؤال المستبعد مؤقتاً');

    const chapters = generateYouTubeChaptersFromProject(project);
    expect(chapters.chaptersText).not.toContain('السؤال المستبعد مؤقتاً');
    expect(chapters.items.length).toBe(2);

    const analysis = analyzeProjectBeforeExport(project);
    expect(analysis.totalDurationSec).toBeLessThan(
      analyzeProjectBeforeExport({
        ...project,
        slides: project.slides.map((s) => ({ ...s, disabled: false })),
      }).totalDurationSec
    );
  });
});

describe('Lossless WAV encoder & backward-compatible project normalization', () => {
  it('encodes a stereo AudioBuffer into a valid 44-byte RIFF/WAVE header + PCM payload', () => {
    const ch0 = new Float32Array([0, 0.5, -0.5, 1]);
    const ch1 = new Float32Array([0, -0.5, 0.5, -1]);
    const fakeBuffer = {
      numberOfChannels: 2,
      sampleRate: 48000,
      length: 4,
      getChannelData: (c: number) => (c === 0 ? ch0 : ch1),
    } as unknown as AudioBuffer;

    const blob = encodeAudioBufferToWavBlob(fakeBuffer);
    expect(blob.type).toBe('audio/wav');
    // 44 header bytes + 4 frames * 2 channels * 2 bytes = 60 bytes
    expect(blob.size).toBe(60);
  });

  it('normalizes voiceSpeed, QR end-card settings, slide disabled flag, and new slide types', () => {
    const base = createDefaultProject();
    const normalized = normalizeLoadedProject({
      ...base,
      timing: {
        ...base.timing,
        voiceSpeed: 1.5,
      },
      template: {
        ...base.template,
        showEndQrCode: true,
        endQrUrl: 'https://youtube.com/@Channel',
        endQrLabel: 'امسح للاشتراك',
      },
      slides: [
        {
          ...base.slides[0],
          slideType: 'teamBattle',
          disabled: true,
        },
        {
          ...base.slides[0],
          id: 'conn-1',
          slideType: 'connectionLink',
        },
      ],
    });

    expect(normalized.timing.voiceSpeed).toBe(1.35);
    expect(normalized.template.showEndQrCode).toBe(true);
    expect(normalized.template.endQrUrl).toBe('https://youtube.com/@Channel');
    expect(normalized.template.endQrLabel).toBe('امسح للاشتراك');
    expect(normalized.slides[0].slideType).toBe('teamBattle');
    expect(normalized.slides[0].disabled).toBe(true);
    expect(normalized.slides[1].slideType).toBe('connectionLink');
  });
});

describe('New game modes & End Card QR + Thumbnail Studio rendering smoke tests', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubCanvasEnvironment() {
    const ctx = createMockCanvasContext();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('document', {
      fonts: { ready: Promise.resolve(), load: async () => [] },
      createElement: () => ({
        width: 1080,
        height: 1920,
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
    return ctx;
  }

  it('renders blitzRush, silhouetteGuess, connectionLink, teamBattle, and End Card QR cleanly', () => {
    const ctx = stubCanvasEnvironment();
    const project = createDefaultProject();
    project.template = {
      ...project.template,
      showIntroHook: false,
      showEndCard: true,
      showEndQrCode: true,
      endQrUrl: 'https://youtube.com/@QuizPro',
      endQrLabel: 'امسح الآن',
    };
    const base = project.slides[0];
    project.slides = [
      { ...base, id: 'b-1', slideType: 'blitzRush', question: 'برق سريع: ما هو أسرع حيوان؟' },
      {
        ...base,
        id: 'sil-1',
        slideType: 'silhouetteGuess',
        question: 'من صاحب هذا الظل؟',
        options: ['الفهد', 'أفريقي وسريع', '', ''],
      },
      {
        ...base,
        id: 'conn-1',
        slideType: 'connectionLink',
        question: 'ما الرابط بين الكلمات؟',
        options: ['أهرامات', 'نيل', 'فرعون', 'أبو الهول'],
        explanationText: 'مصر القديمة',
      },
      {
        ...base,
        id: 'tb-1',
        slideType: 'teamBattle',
        question: 'مبارزة الفريقين: عاصمة كندا؟',
        options: ['أوتاوا', 'تورونتو', 'فريق النجوم', 'فريق الصقور'],
        correctIndex: 0,
      },
    ];

    expect(() => {
      // Test thinking + reveal phases across slides + End Card QR timepoint
      renderQuizFrame(ctx, 1.5, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 7.5, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 15.5, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 24.5, project.slides, project.template, project.timing, project.audio, true);
      renderQuizFrame(ctx, 45.0, project.slides, project.template, project.timing, project.audio, true);
    }).not.toThrow();
  });

  it('renders Thumbnail Studio layouts (classic, vsSplit, mysteryCard) with vector stickers', async () => {
    const ctx = stubCanvasEnvironment();
    const canvas = {
      width: 1280,
      height: 720,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;
    const project = createDefaultProject();

    for (const layoutStyle of ['classic', 'vsSplit', 'mysteryCard'] as const) {
      await expect(
        renderQuizThumbnailCanvas(canvas, project.template, project.slides[0], {
          aspectRatio: '16:9',
          headline: 'تحدي العباقرة 1%',
          subline: 'هل تصمد للنهاية؟',
          badgeText: '1% فقط!',
          badgeBgColor: '#EF4444',
          headlineColor: '#FDE047',
          includeSlideImage: false,
          blurSlideImage: false,
          layoutStyle,
          stickerId: layoutStyle === 'vsSplit' ? 'redArrow' : 'fail99',
        })
      ).resolves.toBeUndefined();
    }
  });

  it('schedules, collects sound events, splits subtitles, normalizes, and renders post-answer engagement CTA cleanly', () => {
    const ctx = stubCanvasEnvironment();
    const project = createDefaultProject();
    const base = project.slides[0];
    project.template = {
      ...project.template,
      showIntroHook: false,
      showEndCard: false,
      midEngagementEveryN: 2,
      midEngagementText: 'حط لايك واشترك بالتعليقات! 🔔',
    };
    project.slides = [
      {
        ...base,
        id: 'eng-s1',
        question: 'السؤال الأول؟',
        engagementCtaText: 'لو عرفت الإجابة حط لايك 👍',
        engagementCtaDuration: 2.5,
      },
      {
        ...base,
        id: 'eng-s2',
        question: 'السؤال الثاني؟',
      },
      {
        ...base,
        id: 'eng-s3',
        question: 'السؤال الثالث؟',
      },
    ];

    // Explicit per-slide CTA on slide 0, recurring interval=2 triggers on slide 1 (not last slide 2)
    const r0 = resolveSlideEngagementCta(project.slides[0], 0, 3, project.template);
    const r1 = resolveSlideEngagementCta(project.slides[1], 1, 3, project.template);
    const r2 = resolveSlideEngagementCta(project.slides[2], 2, 3, project.template);
    expect(r0.active).toBe(true);
    expect(r0.source).toBe('slide');
    expect(r1.active).toBe(true);
    expect(r1.source).toBe('template');
    expect(r2.active).toBe(false);

    const schedules = computeProjectTimeline(
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    expect(schedules[0].tEngagementStart).toBeDefined();
    expect(schedules[1].tEngagementStart).toBeDefined();
    expect(schedules[2].tEngagementStart).toBeUndefined();

    const engAbsTime = schedules[0].startTime + schedules[0].tEngagementStart!;
    const events = collectSoundEventsInInterval(
      engAbsTime - 0.1,
      engAbsTime + 0.1,
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    expect(events.some((e) => e.type === 'engagementCta' && e.slideIndex === 0)).toBe(true);

    const cues = buildProjectSubtitleCues(
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    expect(cues.some((c) => c.text.includes('لو عرفت الإجابة حط لايك 👍'))).toBe(true);
    expect(cues.some((c) => c.text.includes('حط لايك واشترك بالتعليقات! 🔔'))).toBe(true);

    const normalized = normalizeLoadedProject(project);
    expect(normalized.template.midEngagementEveryN).toBe(2);
    expect(normalized.slides[0].engagementCtaText).toBe('لو عرفت الإجابة حط لايك 👍');
    expect(normalized.slides[0].engagementCtaDuration).toBe(2.5);

    expect(() => {
      renderQuizFrame(
        ctx,
        engAbsTime + 0.35,
        project.slides,
        project.template,
        project.timing,
        project.audio,
        true
      );
    }).not.toThrow();
  });

  it('enforces global export locking and fallback audio planner parity across multi-slide timelines', async () => {
    const { exportSessionManager } = await import('../canvas/exportSession');
    const { __exporterInternals } = await import('../canvas/videoExporter');

    const observedStates: boolean[] = [];
    const unsubscribe = exportSessionManager.subscribeActiveState((active) => {
      observedStates.push(active);
    });

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const lock1 = exportSessionManager.acquireGlobalLock(ac1.signal);
    expect(exportSessionManager.isAnySessionActive()).toBe(true);
    expect(lock1.signal.aborted).toBe(false);

    const lock2 = exportSessionManager.acquireGlobalLock(ac2.signal);
    expect(lock1.signal.aborted).toBe(true);
    expect(lock2.signal.aborted).toBe(false);

    lock1.release();
    expect(exportSessionManager.isAnySessionActive()).toBe(true);
    lock2.release();
    expect(exportSessionManager.isAnySessionActive()).toBe(false);
    expect(observedStates).toEqual([true, false]);
    unsubscribe();

    const project = createDefaultProject();
    const baseSlide = project.slides[0];
    project.template = {
      ...project.template,
      showIntroHook: true,
      introHookStyle: 'instantViral',
      introHookSfx: 'impactBoom',
      optionAppearSfx: 'softPop',
      optionsAppearMode: 'rowByRow',
      showEndCard: false,
    };
    const fakeClip = (dur: number) => ({
      fileName: 'v.wav',
      dataUrl: 'data:audio/wav;base64,AAAA',
      duration: dur,
    });
    project.slides = [
      { ...baseSlide, id: 'p-1' },
      {
        ...baseSlide,
        id: 'p-2',
        voiceover: {
          options: [fakeClip(1.2), fakeClip(1.0), undefined, undefined],
          explanation: fakeClip(1.5),
        },
      },
      {
        ...baseSlide,
        id: 'p-3',
        slideType: 'dialogue',
        options: ['سطر أول', 'سطر ثانٍ', '', ''],
        voiceover: {
          options: [fakeClip(1.0), fakeClip(1.0), undefined, undefined],
          explanation: fakeClip(1.3),
        },
      },
    ];

    const plan = __exporterInternals.buildScheduledAudioPlan(
      project.slides,
      project.timing,
      project.audio,
      project.template,
      60
    );

    expect(plan.events.some((e) => e.event.type === 'introHook')).toBe(true);
    expect(
      plan.events.some((e) => e.event.type === 'optionAppearSfx' && e.event.slideIndex === 1)
    ).toBe(true);

    const slide2Opt0 = plan.events.find(
      (e) => e.event.type === 'optionEnter' && e.event.slideIndex === 1 && e.event.optionIndex === 0
    );
    const slide2Opt1 = plan.events.find(
      (e) => e.event.type === 'optionEnter' && e.event.slideIndex === 1 && e.event.optionIndex === 1
    );
    expect(slide2Opt0).toBeDefined();
    expect(slide2Opt1).toBeDefined();
    expect(slide2Opt1!.time).toBeGreaterThan(slide2Opt0!.time + 1.0);

    expect(
      plan.events.some((e) => e.event.type === 'explanationReveal' && e.event.slideIndex === 1)
    ).toBe(true);
    expect(
      plan.events.some((e) => e.event.type === 'explanationReveal' && e.event.slideIndex === 2)
    ).toBe(true);
  });

  it('produces collision-proof dataUrl keys, bounds preload concurrency for 20+ slides, and syncs voiceSpeed audio events', async () => {
    const header = 'data:audio/wav;base64,' + 'A'.repeat(64);
    const tail = 'Z'.repeat(32);
    const urlA = `${header}${'B'.repeat(4096)}${tail}`;
    const urlB = `${header}${'C'.repeat(4096)}${tail}`;
    expect(urlA.length).toBe(urlB.length);
    expect(soundEngine.getDataUrlKey(urlA)).not.toBe(soundEngine.getDataUrlKey(urlB));

    let activeDecodes = 0;
    let maxConcurrent = 0;
    let totalDecodes = 0;
    const fakeCtx = {
      sampleRate: 48000,
      currentTime: 0,
      decodeAudioData: async () => {
        activeDecodes += 1;
        totalDecodes += 1;
        maxConcurrent = Math.max(maxConcurrent, activeDecodes);
        await new Promise((r) => setTimeout(r, 4));
        activeDecodes -= 1;
        return {
          duration: 1.8,
          sampleRate: 48000,
          numberOfChannels: 1,
          length: 86400,
          getChannelData: () => new Float32Array(86400),
        } as unknown as AudioBuffer;
      },
    } as unknown as BaseAudioContext;

    const project = createDefaultProject();
    const base = project.slides[0];
    const makeUniqueClip = (tag: string, dur: number) => ({
      fileName: `${tag}.wav`,
      dataUrl: `data:audio/wav;base64,${btoa(`RIFF-${tag}-${'x'.repeat(24)}`)}`,
      duration: dur,
    });

    project.slides = Array.from({ length: 22 }, (_, i) => ({
      ...base,
      id: `long-${i}`,
      question: `سؤال طويل رقم ${i + 1}`,
      voiceover: {
        question: makeUniqueClip(`q-${i}`, 2.4),
        answer: makeUniqueClip(`a-${i}`, 2.0),
        explanation: makeUniqueClip(`e-${i}`, 2.2),
        options: [
          makeUniqueClip(`o0-${i}`, 1.2),
          makeUniqueClip(`o1-${i}`, 1.2),
          makeUniqueClip(`o2-${i}`, 1.2),
          makeUniqueClip(`o3-${i}`, 1.2),
        ],
      },
    }));

    await soundEngine.preloadAllAudio(project.audio, project.slides, fakeCtx, project.template);
    expect(totalDecodes).toBe(22 * 7);
    expect(maxConcurrent).toBeGreaterThan(1);
    expect(maxConcurrent).toBeLessThanOrEqual(6);

    // Verify voiceSpeed scaling in live sound event collection + 500s+ long-form plan stability
    project.timing = { ...project.timing, voiceSpeed: 1.25, thinkingDuration: 15 };
    project.template = {
      ...project.template,
      showIntroHook: false,
      showEndCard: false,
      optionsAppearMode: 'allAtOnce',
    };
    const totalDur = getTotalDuration(project.slides, project.timing, project.audio, project.template);
    expect(totalDur).toBeGreaterThan(500);

    const sched0 = computeSlideSchedule(
      project.slides[0],
      0,
      0,
      project.timing,
      project.audio,
      project.template,
      project.slides.length
    );
    const expectedExpStart = sched0.tRevealStart + 2.0 / 1.25 + 0.15;
    const eventsBefore = collectSoundEventsInInterval(
      expectedExpStart - 0.05,
      expectedExpStart + 0.05,
      project.slides,
      project.timing,
      project.audio,
      project.template
    );
    expect(eventsBefore.some((ev) => ev.type === 'explanationVoice' && ev.slideIndex === 0)).toBe(
      true
    );

    const { __exporterInternals } = await import('../canvas/videoExporter');
    const longPlan = __exporterInternals.buildScheduledAudioPlan(
      project.slides,
      project.timing,
      project.audio,
      project.template,
      totalDur
    );
    const expReveals = longPlan.events.filter((e) => e.event.type === 'explanationReveal');
    expect(expReveals.length).toBe(22);
  });
});
