import { describe, expect, it } from 'vitest';
import {
  brandPresetToTemplatePatch,
  mapEpisodeToQuizProject,
  mapSceneToQuizSlide,
  resolveSeriesBgMusicPresetId,
  resolveSeriesWorkspaceType,
  syncEpisodeFromQuizProject,
} from '../series/projectMapper';
import { DEFAULT_BRAND_PRESET, migrateSeriesSchema } from '../series/migrations';
import { createDefaultProject } from '../types/quiz';

describe('series-to-QuizProject mapper', () => {
  const sampleSeries = migrateSeriesSchema({
    id: 'series-map-1',
    name: 'روائع الفيزياء',
    topic: 'قوانين الفيزياء اليومية',
    format: '1:1',
    stylePreset: 'quizChallenge',
    brandPreset: {
      ...DEFAULT_BRAND_PRESET,
      lowerThirdStyle: {
        showChannelName: true,
        channelName: 'قناة الفيزياء',
        handleText: '@PhysicsAr',
        accentColor: '#d4a73a',
      },
    },
    episodes: [
      {
        id: 'ep-map-1',
        index: 0,
        title: 'سر الجاذبية',
        hook: 'لماذا لا نطير عن الأرض رغم دورانها؟',
        scenes: [
          {
            id: 'sc-map-1',
            index: 0,
            narration: 'تسارع الجاذبية الأرضية يقارب 9.8 متر في الثانية المربعة.',
            onScreenText: ['الجاذبية الأرضية', '9.8 م/ث²'],
            visualPrompt: 'رسم توضيحي للكرة الأرضية',
            visualAssetUrl: 'data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E',
            quizQuestion: 'كم يبلغ تسارع الجاذبية الأرضية تقريباً؟',
            quizOptions: ['9.8 م/ث²', '2.5 م/ث²', '25 م/ث²', '100 م/ث²'],
            quizCorrectIndex: 0,
            quizExplanation: 'القيمة القياسية على سطح الأرض هي 9.81 م/ث²',
          },
        ],
      },
    ],
  });

  it('applies BrandPreset identity and 1:1 aspect ratio onto TemplateSettings', () => {
    const tpl = brandPresetToTemplatePatch(sampleSeries.brandPreset, '1:1');
    expect(tpl.aspectRatio).toBe('1:1');
    expect(tpl.brandChannelName).toBe('قناة الفيزياء');
    expect(tpl.brandHandleText).toBe('@PhysicsAr');
  });

  it('maps quiz scenes and preserves visual asset URL onto QuestionSlide', () => {
    const ep = sampleSeries.episodes[0];
    const slide = mapSceneToQuizSlide(ep.scenes[0], ep, sampleSeries, 0);
    expect(slide.slideType).toBe('multiple');
    expect(slide.question).toBe('كم يبلغ تسارع الجاذبية الأرضية تقريباً؟');
    expect(slide.options).toEqual(['9.8 م/ث²', '2.5 م/ث²', '25 م/ث²', '100 م/ث²']);
    expect(slide.correctIndex).toBe(0);
    expect(slide.imageDataUrl).toContain('data:image/svg+xml');
    expect(slide.category).toBe('science');
  });

  it('converts Episode to QuizProject while preserving existing project timing and custom slide media', () => {
    const ep = sampleSeries.episodes[0];
    const existing = createDefaultProject();
    existing.id = 'existing-proj-99';
    existing.timing = { ...existing.timing, thinkingDuration: 9 };
    existing.slides[0] = {
      ...existing.slides[0],
      id: 'scene-slide-sc-map-1',
      imageDataUrl: 'data:image/png;base64,CUSTOM',
    };

    const mapped = mapEpisodeToQuizProject(ep, sampleSeries, existing);
    expect(mapped.id).toBe('existing-proj-99');
    expect(mapped.timing.thinkingDuration).toBe(9);
    expect(mapped.template.aspectRatio).toBe('1:1');
    expect(mapped.slides[0].question).toBe('كم يبلغ تسارع الجاذبية الأرضية تقريباً؟');

    // Syncing back preserves edits made inside Advanced Studio
    mapped.slides[0].question = 'سؤال محدث من الاستوديو المتقدم؟';
    const syncedEp = syncEpisodeFromQuizProject(ep, mapped);
    expect(syncedEp.projectRef).toBe('existing-proj-99');
    expect(syncedEp.scenes[0].quizQuestion).toBe('سؤال محدث من الاستوديو المتقدم؟');
  });

  it('maps storytelling & narrative sub-mode scenes without fake 4-option quiz filler', () => {
    const storySeries = migrateSeriesSchema({
      id: 'series-story-1',
      name: 'أجمل القصص',
      topic: 'أسرار الأندلس',
      format: '9:16',
      stylePreset: 'storytelling',
      brandPreset: {
        ...DEFAULT_BRAND_PRESET,
        narrator: { voice: 'Kore', tone: 'درامي [mode:topCountdown]' },
      },
      episodes: [
        {
          id: 'ep-story-1',
          index: 0,
          title: 'قصر الحمراء',
          hook: 'سر هندسي حيّر العلماء لقرون',
          scenes: [
            {
              id: 'sc-story-1',
              index: 0,
              duration: 9,
              narration: 'في قلب غرناطة صُمّم القصر ليجمع بين الجمال والهندسة المائية.',
              onScreenText: ['أعجوبة غرناطة', 'هندسة مائية بدون مضخات'],
              visualPrompt: 'قصر أندلسي وقت الغروب',
            },
          ],
        },
      ],
    });

    const ep = storySeries.episodes[0];
    const slide = mapSceneToQuizSlide(ep.scenes[0], ep, storySeries, 0);
    expect(slide.slideType).toBe('topList');
    expect(slide.question).toBe('أعجوبة غرناطة');
    expect(slide.options).toEqual(['هندسة مائية بدون مضخات', '', '', '']);
    expect(slide.sceneDurationSec).toBe(9);

    const mappedProject = mapEpisodeToQuizProject(ep, storySeries);
    expect(mappedProject.workspaceType).toBe('narrative');
    expect(mappedProject.audio.bgMusic.sourceType).toBe('builtin');
    expect(mappedProject.audio.bgMusic.bgPresetId).toBe('bgCinematicAmbient');
  });

  it('resolves legacy and explicit series background music presets and workspace types', () => {
    expect(resolveSeriesBgMusicPresetId('calmPulse', 'quizChallenge')).toBe('bgQuizPulse');
    expect(resolveSeriesBgMusicPresetId('calmPulse', 'documentary')).toBe('bgDocumentaryKeys');
    expect(resolveSeriesBgMusicPresetId('calmPulse', 'fastFacts')).toBe('bgUpbeatArcade');
    expect(resolveSeriesBgMusicPresetId('bgIslamicCalm', 'storytelling')).toBe('bgIslamicCalm');
    expect(resolveSeriesBgMusicPresetId('none', 'quizChallenge')).toBe('none');
    expect(resolveSeriesBgMusicPresetId('unknownLegacyId', 'storytelling')).toBe('bgLoFiChill');

    expect(resolveSeriesWorkspaceType({ stylePreset: 'quizChallenge' })).toBe('quiz4');
    expect(resolveSeriesWorkspaceType({ stylePreset: 'storytelling' })).toBe('narrative');

    const ep = sampleSeries.episodes[0];
    const customMusicSeries = {
      ...sampleSeries,
      brandPreset: {
        ...sampleSeries.brandPreset,
        music: { builtinId: 'bgEpicTrailer', volume: 0.42 },
      },
    };
    const mapped = mapEpisodeToQuizProject(ep, customMusicSeries);
    expect(mapped.workspaceType).toBe('quiz4');
    expect(mapped.audio.bgMusic.sourceType).toBe('builtin');
    expect(mapped.audio.bgMusic.builtinId).toBe('none');
    expect(mapped.audio.bgMusic.bgPresetId).toBe('bgEpicTrailer');
    expect(mapped.audio.bgMusic.volume).toBeCloseTo(0.42);
  });

  it('maps and syncs per-scene SFX, B-roll video, and custom voiceover clips bidirectionally', () => {
    const ep = sampleSeries.episodes[0];
    const sceneWithExtras = {
      ...ep.scenes[0],
      sfxId: 'impactBoom' as const,
      sfxVolume: 0.7,
      videoAssetUrl: 'data:video/mp4;base64,VIDDATA',
      customVoiceoverDataUrl: 'data:audio/webm;base64,AUDDATA',
      customVoiceoverDuration: 4.5,
    };
    const epWithExtras = { ...ep, scenes: [sceneWithExtras] };
    const mapped = mapEpisodeToQuizProject(epWithExtras, sampleSeries);

    expect(mapped.slides[0].sceneSfxId).toBe('impactBoom');
    expect(mapped.slides[0].sceneSfxVolume).toBeCloseTo(0.7);
    expect(mapped.slides[0].slideBgVideoDataUrl).toBe('data:video/mp4;base64,VIDDATA');
    expect(mapped.slides[0].voiceover?.question?.dataUrl).toBe('data:audio/webm;base64,AUDDATA');
    expect(mapped.slides[0].voiceover?.question?.duration).toBeCloseTo(4.5);

    mapped.slides[0].sceneSfxId = 'whoosh';
    const synced = syncEpisodeFromQuizProject(epWithExtras, mapped);
    expect(synced.scenes[0].sfxId).toBe('whoosh');
    expect(synced.scenes[0].videoAssetUrl).toBe('data:video/mp4;base64,VIDDATA');
    expect(synced.scenes[0].customVoiceoverDataUrl).toBe('data:audio/webm;base64,AUDDATA');
  });
});
