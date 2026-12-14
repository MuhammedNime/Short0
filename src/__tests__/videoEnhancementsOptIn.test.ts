import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  renderQuizFrame,
  seekTemplateBgVideoForExportFrame,
} from '../canvas/quizRenderer';
import { renderStoryFrame } from '../canvas/storyRenderer';
import {
  DEFAULT_STORY_CINEMA_SETTINGS,
  createDefaultStoryCharacters,
  createDefaultStoryScenes,
} from '../data/storyAssets';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  DEFAULT_TEMPLATE,
  computeProjectTimeline,
  createDefaultProject,
} from '../types/quiz';

function createMockCanvasContext(width = 1080, height = 1920): CanvasRenderingContext2D {
  const grad = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    canvas: { width, height },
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

function stubCanvasGlobals(width = 1080, height = 1920) {
  const ctx = createMockCanvasContext(width, height);
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  vi.stubGlobal('document', {
    fonts: { ready: Promise.resolve(), load: async () => [] },
    createElement: (tag: string) => {
      if (tag === 'video') {
        return {
          muted: false,
          loop: false,
          playsInline: false,
          preload: 'auto',
          crossOrigin: 'anonymous',
          readyState: 4,
          duration: 6,
          currentTime: 0,
          paused: true,
          videoWidth: width,
          videoHeight: height,
          src: '',
          play: async () => {},
          pause: () => {},
          load: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
        };
      }
      return {
        width,
        height,
        getContext: () => ctx,
      };
    },
  });
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = true;
      naturalWidth = 800;
      naturalHeight = 600;
      width = 800;
      height = 600;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
  return ctx;
}

describe('Opt-in video quality & retention enhancements', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps all new enhancement flags disabled by default to preserve existing look & feel', () => {
    expect(DEFAULT_TEMPLATE.roundThemeShift).toBe(false);
    expect(DEFAULT_TEMPLATE.roundDividerBanner).toBe(false);
    expect(DEFAULT_TEMPLATE.roundThemeInterval).toBe(5);
    expect(DEFAULT_TEMPLATE.questionKaraokeHighlight).toBe(false);
    expect(DEFAULT_TEMPLATE.questionKaraokeColor).toBe('#FACC15');
    expect(DEFAULT_TEMPLATE.imageSmartBackdrop).toBe(false);
    expect(DEFAULT_TEMPLATE.imageCinematicZoom).toBe(false);
    expect(DEFAULT_TEMPLATE.correctRevealSheen).toBe(false);

    expect(DEFAULT_STORY_CINEMA_SETTINGS.autoCameraCuts).toBe(false);
    expect(DEFAULT_STORY_CINEMA_SETTINGS.cinematicLetterbox).toBe(false);
  });

  it('normalizes missing enhancement flags cleanly, clamps roundThemeInterval, and preserves enabled opt-in settings', () => {
    const base = createDefaultProject();
    const withMissingFlags = normalizeLoadedProject({
      ...base,
      template: {
        ...base.template,
        roundThemeShift: undefined,
        roundDividerBanner: undefined,
        roundThemeInterval: undefined,
        questionKaraokeHighlight: undefined,
        imageSmartBackdrop: undefined,
        imageCinematicZoom: undefined,
        correctRevealSheen: undefined,
      },
      storySettings: undefined,
    });

    expect(withMissingFlags.template.roundThemeShift).toBe(false);
    expect(withMissingFlags.template.roundDividerBanner).toBe(false);
    expect(withMissingFlags.template.roundThemeInterval).toBe(5);
    expect(withMissingFlags.template.questionKaraokeHighlight).toBe(false);
    expect(withMissingFlags.template.imageSmartBackdrop).toBe(false);
    expect(withMissingFlags.template.imageCinematicZoom).toBe(false);
    expect(withMissingFlags.template.correctRevealSheen).toBe(false);
    expect(withMissingFlags.storySettings?.autoCameraCuts).toBe(false);
    expect(withMissingFlags.storySettings?.cinematicLetterbox).toBe(false);

    const enabled = normalizeLoadedProject({
      ...base,
      template: {
        ...base.template,
        backgroundType: 'video',
        customBgVideoDataUrl: 'data:video/mp4;base64,AAAA',
        customBgVideoName: 'loop.mp4',
        roundThemeShift: true,
        roundThemeInterval: 99,
        roundDividerBanner: true,
        questionKaraokeHighlight: true,
        questionKaraokeColor: '#22D3EE',
        imageSmartBackdrop: true,
        imageCinematicZoom: true,
        correctRevealSheen: true,
        slideTransition: 'cinemaFlash',
      },
      storySettings: {
        ...DEFAULT_STORY_CINEMA_SETTINGS,
        autoCameraCuts: true,
        cinematicLetterbox: true,
      },
    });

    expect(enabled.template.backgroundType).toBe('video');
    expect(enabled.template.customBgVideoDataUrl).toBe('data:video/mp4;base64,AAAA');
    expect(enabled.template.customBgVideoName).toBe('loop.mp4');
    expect(enabled.template.roundThemeShift).toBe(true);
    expect(enabled.template.roundThemeInterval).toBe(15);
    expect(enabled.template.roundDividerBanner).toBe(true);
    expect(enabled.template.questionKaraokeHighlight).toBe(true);
    expect(enabled.template.questionKaraokeColor).toBe('#22D3EE');
    expect(enabled.template.imageSmartBackdrop).toBe(true);
    expect(enabled.template.imageCinematicZoom).toBe(true);
    expect(enabled.template.correctRevealSheen).toBe(true);
    expect(enabled.template.slideTransition).toBe('cinemaFlash');
    expect(enabled.storySettings?.autoCameraCuts).toBe(true);
    expect(enabled.storySettings?.cinematicLetterbox).toBe(true);

    const lowClamped = normalizeLoadedProject({
      ...base,
      template: { ...base.template, roundThemeInterval: 1 },
    });
    expect(lowClamped.template.roundThemeInterval).toBe(2);
  });

  it('renders quiz frames across 9:16 & 16:9 with all 5 opt-in enhancements enabled without throwing', () => {
    for (const aspectRatio of ['9:16', '16:9'] as const) {
      const width = aspectRatio === '16:9' ? 1920 : 1080;
      const height = aspectRatio === '16:9' ? 1080 : 1920;
      const ctx = stubCanvasGlobals(width, height);

      const project = createDefaultProject();
      const baseSlide = project.slides[0];
      project.template = {
        ...project.template,
        aspectRatio,
        showIntroHook: false,
        showEndCard: false,
        backgroundType: 'video',
        customBgVideoDataUrl: 'data:video/mp4;base64,AAAA',
        roundThemeShift: true,
        roundThemeInterval: 2,
        roundDividerBanner: true,
        questionKaraokeHighlight: true,
        questionKaraokeColor: '#FACC15',
        imageSmartBackdrop: true,
        imageCinematicZoom: true,
        correctRevealSheen: true,
        slideTransition: 'cinemaFlash',
      };

      project.slides = [
        {
          ...baseSlide,
          id: 'enh-1',
          question: 'ما هو الكوكب الأقرب إلى الشمس في مجموعتنا؟',
          imageDataUrl: 'data:image/png;base64,AAAA',
          imagePlacement: 'aboveBox',
        },
        {
          ...baseSlide,
          id: 'enh-2',
          question: 'Which ocean is the deepest on planet Earth?',
          imageDataUrl: 'data:image/png;base64,BBBB',
          imagePlacement: 'insideBox',
        },
        {
          ...baseSlide,
          id: 'enh-3',
          question: 'سؤال الجولة الثانية مع صورة كشف الإجابة الصحيحة؟',
          revealImageDataUrl: 'data:image/png;base64,CCCC',
          imagePlacement: 'insideBox',
        },
      ];

      const schedules = computeProjectTimeline(
        project.slides,
        project.timing,
        project.audio,
        project.template
      );

      expect(() => {
        // Slide 1 question reading (karaoke + image zoom + smart backdrop)
        renderQuizFrame(
          ctx,
          schedules[0].startTime + 0.6,
          project.slides,
          project.template,
          project.timing,
          project.audio,
          true
        );
        // Slide 2 transition cut (cinemaFlash) + LTR karaoke
        renderQuizFrame(
          ctx,
          schedules[1].startTime + 0.1,
          project.slides,
          project.template,
          project.timing,
          project.audio,
          true
        );
        // Slide 3 round divider banner + reveal sheen
        renderQuizFrame(
          ctx,
          schedules[2].startTime + schedules[2].tRevealStart + 0.35,
          project.slides,
          project.template,
          project.timing,
          project.audio,
          false
        );
      }).not.toThrow();
    }
  });

  it('renders Story 3D frames cleanly with autoCameraCuts & cinematicLetterbox enabled', () => {
    const ctx = stubCanvasGlobals(1080, 1920);
    const project = createDefaultProject();
    project.studioMode = 'storyStudio';
    project.storyCharacters = createDefaultStoryCharacters();
    project.storyScenes = createDefaultStoryScenes();
    project.storySettings = {
      ...DEFAULT_STORY_CINEMA_SETTINGS,
      autoCameraCuts: true,
      cinematicLetterbox: true,
    };

    expect(() => {
      renderStoryFrame(ctx, 1.2, project, true);
      renderStoryFrame(ctx, 5.5, project, false);
    }).not.toThrow();
  });

  it('resolves seekTemplateBgVideoForExportFrame safely when not using video or without document', async () => {
    await expect(
      seekTemplateBgVideoForExportFrame(2.5, { ...DEFAULT_TEMPLATE, backgroundType: 'preset' })
    ).resolves.toBeUndefined();

    // Node environment with document undefined
    await expect(
      seekTemplateBgVideoForExportFrame(2.5, {
        ...DEFAULT_TEMPLATE,
        backgroundType: 'video',
        customBgVideoDataUrl: 'data:video/mp4;base64,AAAA',
      })
    ).resolves.toBeUndefined();
  });
});
