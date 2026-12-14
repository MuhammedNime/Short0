import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAiPresenterEffectivePct,
  getSlidePresenterEffectivePct,
  resolveAiPresenterRect,
  resolveSlidePresenterRect,
} from '../canvas/presenterRenderer';
import { computeStageLayerLayout, renderQuizFrame, StageElementHitbox } from '../canvas/quizRenderer';
import { STUDIO_LAYERS_CATALOG, resetSingleLayerTransform } from '../layers/studioLayers';
import { normalizeLoadedProject } from '../storage/projectStore';
import {
  DEFAULT_TEMPLATE,
  computeSlideSchedule,
  createDefaultProject,
  type QuestionSlide,
} from '../types/quiz';

function createRecordingCanvasContext() {
  const drawnTexts: string[] = [];
  const fillStyles: unknown[] = [];
  const noop = () => undefined;
  const gradientStub = { addColorStop: noop };
  const target: Record<string, unknown> = {
    font: '700 24px Cairo',
    direction: 'rtl',
    textAlign: 'center',
    textBaseline: 'middle',
    fillStyle: '#fff',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    measureText: (txt: string) => ({ width: (txt?.length || 1) * 14 }),
    fillText: (txt: string) => {
      drawnTexts.push(String(txt));
    },
    fill: () => {
      fillStyles.push(target.fillStyle);
    },
    strokeText: noop,
    createLinearGradient: () => gradientStub,
    createRadialGradient: () => gradientStub,
    createPattern: () => null,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };

  const ctx = new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      return noop;
    },
    set(obj, prop, val) {
      obj[prop as string] = val;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

  return { ctx, drawnTexts, fillStyles };
}

describe('Studio layout, overlapping protection, and presenter centering fixes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('omits bottom "بث استوديو 16:9 مباشر" pill from 16:9 tvSidebar sidebar', () => {
    const { ctx, drawnTexts } = createRecordingCanvasContext();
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
      showIntroHook: false,
    };

    renderQuizFrame(
      ctx,
      1.2,
      project.slides,
      project.template,
      project.timing,
      project.audio,
      true
    );

    expect(drawnTexts.some((t) => t.includes('بث استوديو'))).toBe(false);
    expect(drawnTexts.some((t) => t.includes('السؤال 1 من'))).toBe(true);
  });

  it('keeps question and option boxes clear of Studio counter sidebar and sized proportionally when freeLayoutMode ("فوق بعض") is enabled', () => {
    const { ctx } = createRecordingCanvasContext();
    const project = createDefaultProject();
    const slide = {
      ...project.slides[0],
      slideType: 'multiple' as const,
      question: 'سؤال تجريبي طويل لاختبار حماية العمود الجانبي في وضع الاستوديو مع تراكب الطبقات',
      badgeText: 'معلومة',
    };
    const template = {
      ...DEFAULT_TEMPLATE,
      aspectRatio: '16:9' as const,
      wideLayoutMode: 'tvSidebar' as const,
      freeLayoutMode: true,
      optionsLayout: 'vertical' as const,
      questionWidth: 96,
      optionsWidth: 98,
      optionHeight: 150,
      questionFontSize: 72,
      showBadge: true,
      badgeX: 5,
      questionX: 5,
      optionsX: 5,
    };

    const layout = computeStageLayerLayout(ctx, slide, 5, template, project.timing);
    const sidebar = layout.header.tvSidebar!;
    expect(sidebar).toBeDefined();

    const sidebarRightEdge = sidebar.outerX + sidebar.outerW;

    expect(layout.question.outerX).toBeGreaterThanOrEqual(sidebarRightEdge);
    expect(layout.question.outerX + layout.question.outerW).toBeLessThanOrEqual(layout.W);
    expect(layout.question.fontSize).toBeLessThanOrEqual(68);

    expect(layout.options.optH).toBeLessThanOrEqual(112);
    for (const item of layout.options.items) {
      expect(item.outerX).toBeGreaterThanOrEqual(sidebarRightEdge);
      expect(item.outerX + item.outerW).toBeLessThanOrEqual(layout.W);
    }

    if (layout.badge) {
      expect(layout.badge.outerX).toBeGreaterThanOrEqual(sidebarRightEdge);
      expect(layout.badge.outerX + layout.badge.outerW).toBeLessThanOrEqual(layout.W);
    }
  });

  it('defaults presenter and AI presenter to centered bottomCenter (50%) instead of far right and respects floating X/Y controls', () => {
    const project = createDefaultProject();
    expect(project.template.presenterPlacement).toBe('bottomCenter');
    expect(project.template.presenterX).toBe(50);

    const normalized = normalizeLoadedProject({
      ...project,
      template: { ...project.template, presenterPlacement: undefined, presenterX: undefined },
    });
    expect(normalized.template.presenterPlacement).toBe('bottomCenter');
    expect(normalized.template.presenterX).toBe(50);

    // 9:16 vertical stage should center at 50% (x + w/2 = 540)
    const rectVertical = resolveSlidePresenterRect(normalized.template, 1080, 1920);
    expect(rectVertical.x + rectVertical.w / 2).toBeCloseTo(540, 0);
    expect(getSlidePresenterEffectivePct(normalized.template).x).toBe(50);

    // 16:9 tvSidebar stage should center inside active stage (not far right edge)
    const wideStudioTpl = {
      ...normalized.template,
      aspectRatio: '16:9' as const,
      wideLayoutMode: 'tvSidebar' as const,
    };
    const rectWide = resolveSlidePresenterRect(wideStudioTpl, 1920, 1080);
    const wideCenterX = rectWide.x + rectWide.w / 2;
    expect(wideCenterX).toBeGreaterThan(960);
    expect(wideCenterX).toBeLessThan(1250);

    // Custom floating X/Y user control
    const floatingTpl = {
      ...normalized.template,
      presenterPlacement: 'floating' as const,
      presenterX: 30,
      presenterY: 45,
    };
    const rectCustom = resolveSlidePresenterRect(floatingTpl, 1080, 1920);
    expect(rectCustom.x + rectCustom.w / 2).toBeCloseTo(1080 * 0.3, 0);
    expect(rectCustom.y + rectCustom.h / 2).toBeCloseTo(1920 * 0.45, 0);

    // AI Presenter default center + reset
    const aiRect = resolveAiPresenterRect(
      {
        enabled: true,
        provider: 'tavus' as const,
        videoId: 'v1',
        replicaId: 'r1',
        replicaName: 'Host',
        script: 'hi',
        voiceSource: 'script',
        transparentRequested: false,
        fastRequested: true,
        mimeType: 'video/mp4',
        naturalDuration: 4,
        mediaKey: 'k1',
        scope: 'fullTimeline',
        placement: undefined as unknown as 'bottomCenter',
        x: 50,
        y: 78,
        scale: 100,
        frameShape: 'broadcastCard',
        bgMode: 'original',
        trimStart: 0,
        trimEnd: 4,
        startOffset: 0,
        displayDuration: 0,
        volume: 1,
        showNameBadge: true,
        fullscreenInIntro: false,
        fullscreenInOutro: false,
        muteOtherVoices: true,
      },
      1080,
      1920,
      '9:16'
    );
    expect(aiRect.x + aiRect.w / 2).toBeCloseTo(540, 0);
    expect(
      getAiPresenterEffectivePct(
        {
          enabled: true,
          provider: 'tavus' as const,
          videoId: 'v1',
          replicaId: 'r1',
          replicaName: 'Host',
          script: 'hi',
          voiceSource: 'script',
          transparentRequested: false,
          fastRequested: true,
          mimeType: 'video/mp4',
          naturalDuration: 4,
          mediaKey: 'k1',
          scope: 'fullTimeline',
          placement: 'bottomCenter',
          x: 50,
          y: 78,
          scale: 100,
          frameShape: 'broadcastCard',
          bgMode: 'original',
          trimStart: 0,
          trimEnd: 4,
          startOffset: 0,
          displayDuration: 0,
          volume: 1,
          showNameBadge: true,
          fullscreenInIntro: false,
          fullscreenInOutro: false,
          muteOtherVoices: true,
        },
        '9:16'
      ).x
    ).toBe(50);

    const resetTpl = resetSingleLayerTransform(floatingTpl, 'presenter');
    expect(resetTpl.presenterPlacement).toBe('bottomCenter');
    expect(resetTpl.presenterX).toBe(50);
  });

  it('gives full positioning, width, hitbox, and reset control over the explanation card', () => {
    expect(STUDIO_LAYERS_CATALOG.some((l) => l.id === 'explanation')).toBe(true);

    const { ctx } = createRecordingCanvasContext();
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
    const slide = {
      ...project.slides[0],
      explanationText: 'سورة الفاتحة هي أعظم سورة في القرآن الكريم وتسمى أم الكتاب.',
    };
    const tpl = {
      ...DEFAULT_TEMPLATE,
      aspectRatio: '16:9' as const,
      wideLayoutMode: 'tvSidebar' as const,
      freeLayoutMode: true,
      showIntroHook: false,
      showExplanationOnReveal: true,
      explanationX: 62,
      explanationY: 84,
      explanationWidth: 52,
    };

    const layout = computeStageLayerLayout(ctx, slide, 5, tpl, project.timing);
    expect(layout.explanation).toBeDefined();
    expect(layout.explanation!.boxW).toBeCloseTo(1920 * 0.52, 0);
    expect(layout.explanation!.centerY).toBeCloseTo(1080 * 0.84, 0);
    expect(layout.explanation!.centerX).toBeGreaterThan(layout.header.tvSidebar!.outerX + layout.header.tvSidebar!.outerW);

    const sched = computeSlideSchedule(slide, 0, 0, project.timing, project.audio, tpl, 1);
    const revealHitboxes: StageElementHitbox[] = [];
    renderQuizFrame(
      ctx,
      sched.tRevealStart + 0.6,
      [slide],
      tpl,
      project.timing,
      project.audio,
      true,
      { dragMode: true, activeTarget: 'explanation' },
      revealHitboxes
    );
    const expHb = revealHitboxes.find((h) => h.id === 'explanation');
    expect(expHb).toBeDefined();
    expect(expHb!.label).toContain('المعلومة الإضافية');

    const normalized = normalizeLoadedProject({
      ...project,
      template: tpl,
    });
    expect(normalized.template.explanationX).toBe(62);
    expect(normalized.template.explanationY).toBe(84);
    expect(normalized.template.explanationWidth).toBe(52);

    const resetExp = resetSingleLayerTransform(tpl, 'explanation');
    expect(resetExp.explanationX).toBeUndefined();
    expect(resetExp.explanationY).toBeUndefined();
    expect(resetExp.explanationWidth).toBeUndefined();
    expect(resetExp.explanationOffsetY).toBe(0);
  });

  it('colors the active option box vividly while being read across stagger and allAtOnce modes', () => {
    expect(DEFAULT_TEMPLATE.highlightSpokenOption).toBe(true);

    const { ctx, fillStyles } = createRecordingCanvasContext();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('document', {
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

    const project = createDefaultProject();
    const slide: QuestionSlide = {
      ...project.slides[0],
      voiceover: {
        options: [
          { dataUrl: 'data:audio/wav;base64,AA==', fileName: 'opt0.wav', duration: 1.0 },
          { dataUrl: 'data:audio/wav;base64,AA==', fileName: 'opt1.wav', duration: 1.0 },
          { dataUrl: 'data:audio/wav;base64,AA==', fileName: 'opt2.wav', duration: 1.0 },
          { dataUrl: 'data:audio/wav;base64,AA==', fileName: 'opt3.wav', duration: 1.0 },
        ],
      },
    };
    const tpl = {
      ...DEFAULT_TEMPLATE,
      showIntroHook: false,
      optionsAppearMode: 'allAtOnce' as const,
      highlightSpokenOption: true,
      spokenOptionColor: '#0284C7',
    };
    const sched = computeSlideSchedule(slide, 0, 0, project.timing, project.audio, tpl, 1);

    // During option reading window
    fillStyles.length = 0;
    renderQuizFrame(
      ctx,
      sched.tOptionStarts[0] + 0.3,
      [slide],
      tpl,
      project.timing,
      project.audio,
      true
    );
    const hasSpokenSkyBlueFill = fillStyles.some(
      (s) => typeof s === 'string' && s.includes('2, 132, 199')
    );
    expect(hasSpokenSkyBlueFill).toBe(true);

    // During thinking timer (no longer reading options -> no spoken fill)
    fillStyles.length = 0;
    renderQuizFrame(
      ctx,
      sched.tThinkingStart + 0.3,
      [slide],
      tpl,
      project.timing,
      project.audio,
      true
    );
    const hasSpokenFillInTimer = fillStyles.some(
      (s) => typeof s === 'string' && s.includes('2, 132, 199')
    );
    expect(hasSpokenFillInTimer).toBe(false);
  });
});

