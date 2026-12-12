import { describe, expect, it } from 'vitest';
import { parseStudioRoute } from '../StudioRouter';
import {
  STUDIO_LAYERS_CATALOG,
  dragTargetToLayerId,
  isLayerHidden,
  isLayerLocked,
  resetSingleLayerTransform,
  toggleLayerLock,
  toggleLayerVisibility,
} from '../layers/studioLayers';
import { normalizeLoadedProject } from '../storage/projectStore';
import { DEFAULT_TEMPLATE, TemplateSettings, createWorkspaceProject } from '../types/quiz';

describe('Project & Layer Separation Isolation', () => {
  it('routes hub, isolated workspace/game routes, project routes, and interactive challenges accurately', () => {
    expect(parseStudioRoute('/', '')).toEqual({ view: 'hub' });
    expect(parseStudioRoute('/hub', '')).toEqual({ view: 'hub' });

    expect(parseStudioRoute('/workspace/math', '')).toEqual({
      view: 'studio',
      workspaceType: 'math',
      gameSlideType: undefined,
      returnSeriesId: undefined,
    });

    expect(parseStudioRoute('/workspace/viralTrends', '?game=oddOneOut')).toEqual({
      view: 'studio',
      workspaceType: 'viralTrends',
      gameSlideType: 'oddOneOut',
      returnSeriesId: undefined,
    });

    // Invalid game query param is ignored safely without leaking into route state
    expect(parseStudioRoute('/workspace/viralTrends', '?game=nonexistent')).toEqual({
      view: 'studio',
      workspaceType: 'viralTrends',
      gameSlideType: undefined,
      returnSeriesId: undefined,
    });

    expect(parseStudioRoute('/advanced/proj-isolated-99', '?seriesId=s1')).toEqual({
      view: 'studio',
      projectId: 'proj-isolated-99',
      returnSeriesId: 's1',
    });

    expect(parseStudioRoute('/challenge', '?c=abc123')).toEqual({
      view: 'challenge',
      token: 'abc123',
    });
    expect(parseStudioRoute('/', '?challenge=xyz789')).toEqual({
      view: 'challenge',
      token: 'xyz789',
    });
  });

  it('separates slide-scoped media layer from project-scoped canvas layers in explicit z-order', () => {
    const slideLayers = STUDIO_LAYERS_CATALOG.filter((l) => l.scope === 'slide');
    const projectLayers = STUDIO_LAYERS_CATALOG.filter((l) => l.scope === 'project');

    expect(slideLayers.map((l) => l.id)).toEqual(['slideMedia']);
    expect(projectLayers.length).toBeGreaterThanOrEqual(9);
    expect(dragTargetToLayerId('question')).toBe('question');
    expect(dragTargetToLayerId('presenter')).toBe('presenter');
    expect(dragTargetToLayerId('brand')).toBe('brand');

    // Catalog is ordered descending by zOrder
    for (let i = 1; i < STUDIO_LAYERS_CATALOG.length; i++) {
      expect(STUDIO_LAYERS_CATALOG[i - 1].zOrder).toBeGreaterThan(STUDIO_LAYERS_CATALOG[i].zOrder);
    }
  });

  it('toggles visibility & lock and resets transforms strictly for the targeted layer only', () => {
    let tpl: TemplateSettings = {
      ...DEFAULT_TEMPLATE,
      questionX: 30,
      questionY: 22,
      questionWidth: 70,
      timerX: 80,
      timerY: 75,
    };

    expect(isLayerHidden(tpl, 'question')).toBe(false);
    expect(isLayerLocked(tpl, 'question')).toBe(false);

    tpl = toggleLayerVisibility(tpl, 'question');
    expect(isLayerHidden(tpl, 'question')).toBe(true);
    expect(isLayerHidden(tpl, 'options')).toBe(false);

    tpl = toggleLayerLock(tpl, 'question');
    expect(isLayerLocked(tpl, 'question')).toBe(true);
    expect(isLayerLocked(tpl, 'timer')).toBe(false);

    // Resetting question only resets question transforms without affecting timer
    const resetQuestion = resetSingleLayerTransform(tpl, 'question');
    expect(resetQuestion.questionX).toBe(DEFAULT_TEMPLATE.questionX ?? 50);
    expect(resetQuestion.questionY).toBe(DEFAULT_TEMPLATE.questionY);
    expect(resetQuestion.questionWidth).toBe(DEFAULT_TEMPLATE.questionWidth);
    expect(resetQuestion.timerX).toBe(80);
    expect(resetQuestion.timerY).toBe(75);
  });

  it('preserves primaryGameType, hiddenLayers, and lockedLayers cleanly inside each isolated project', () => {
    const gameProj = createWorkspaceProject('viralTrends', 'أوجد المختلف 1', false, 'oddOneOut');
    expect(gameProj.workspaceType).toBe('viralTrends');
    expect(gameProj.primaryGameType).toBe('oddOneOut');

    gameProj.template.hiddenLayers = { badge: true, captions: true };
    gameProj.template.lockedLayers = { options: true };

    const normalized = normalizeLoadedProject(gameProj);
    expect(normalized.workspaceType).toBe('viralTrends');
    expect(normalized.primaryGameType).toBe('oddOneOut');
    expect(normalized.template.hiddenLayers).toEqual({ badge: true, captions: true });
    expect(normalized.template.lockedLayers).toEqual({ options: true });
  });
});
