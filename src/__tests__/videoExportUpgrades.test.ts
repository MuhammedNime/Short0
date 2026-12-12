import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeAudioBufferToWavBlob } from '../audio/soundEngine';
import { collectSoundEventsInInterval, renderQuizFrame } from '../canvas/quizRenderer';
import { renderQuizThumbnailCanvas } from '../canvas/thumbnailRenderer';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  computeProjectTimeline,
  computeSlideSchedule,
  createDefaultProject,
  getActiveExportSlides,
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
});
