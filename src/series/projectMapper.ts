import {
  BuiltInBgMusicId,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  ProjectWorkspaceType,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  SlideType,
  TemplateSettings,
  applyStudioThemePreset,
  cloneAudioSettings,
  createDefaultProject,
  isNarrativeSlideType,
} from '../types/quiz';
import { BrandPreset, Episode, Scene, Series, SeriesFormat, SeriesStylePreset } from '../types/series';

const VALID_BG_MUSIC_IDS = new Set<BuiltInBgMusicId>([
  'none',
  'bgQuizPulse',
  'bgUpbeatArcade',
  'bgMysteryTension',
  'bgLoFiChill',
  'bgCinematicAmbient',
  'bgIslamicCalm',
  'bgEpicTrailer',
  'bgSportsStadium',
  'bgDarkDetective',
  'bgWarmAcoustic',
  'bgCyberSynth',
  'bgQuizGoldShow',
  'bgFastTikTok',
  'bgDocumentaryKeys',
]);

export function resolveSeriesBgMusicPresetId(
  rawId: string | undefined,
  stylePreset?: SeriesStylePreset
): BuiltInBgMusicId {
  const trimmed = (rawId || '').trim();
  if (VALID_BG_MUSIC_IDS.has(trimmed as BuiltInBgMusicId)) {
    return trimmed as BuiltInBgMusicId;
  }
  if (trimmed === 'calmPulse' || !trimmed) {
    if (stylePreset === 'quizChallenge') return 'bgQuizPulse';
    if (stylePreset === 'documentary' || stylePreset === 'mythBuster') return 'bgDocumentaryKeys';
    if (stylePreset === 'fastFacts') return 'bgUpbeatArcade';
    return 'bgCinematicAmbient';
  }
  return stylePreset === 'quizChallenge' ? 'bgQuizPulse' : 'bgLoFiChill';
}

export function resolveSeriesWorkspaceType(series: Pick<Series, 'stylePreset'>): ProjectWorkspaceType {
  return series.stylePreset === 'quizChallenge' ? 'quiz4' : 'narrative';
}

export function brandPresetToTemplatePatch(
  brand: BrandPreset,
  format: SeriesFormat,
  baseTemplate?: TemplateSettings
): TemplateSettings {
  const seed = baseTemplate
    ? { ...baseTemplate }
    : applyStudioThemePreset({ ...DEFAULT_TEMPLATE, aspectRatio: format }, brand.presetId);

  return {
    ...seed,
    aspectRatio: format,
    fontFamily: brand.typography.fontFamily,
    brandLogoDataUrl: brand.logo.dataUrl ?? seed.brandLogoDataUrl,
    brandLogoName: brand.logo.name ?? seed.brandLogoName,
    brandLogoPosition: brand.logo.position,
    brandLogoSize: brand.logo.size,
    brandChannelName: brand.lowerThirdStyle.channelName,
    showChannelName: brand.lowerThirdStyle.showChannelName,
    brandHandleText: brand.lowerThirdStyle.handleText,
    brandAccentColor: brand.lowerThirdStyle.accentColor || brand.primaryColors.accent,
    correctColor: brand.secondaryColors.correct,
    wrongColor: brand.secondaryColors.wrong,
    questionBorderColor: brand.secondaryColors.border,
    optionBorderColor: brand.secondaryColors.border,
    showIntroHook: brand.intro.enabled,
    introHookText: brand.intro.text,
    introHookDuration: brand.intro.duration,
    introHookStyle: brand.intro.style,
    showEndCard: brand.outro.enabled,
    endCardText: brand.outro.text,
    endCtaText: brand.outro.ctaText,
    showEndSubscribeCta: brand.outro.enabled,
    showDynamicCaptions: brand.subtitleStyle.enabled,
    dynamicCaptionStyle: brand.subtitleStyle.style,
    dynamicCaptionY: brand.subtitleStyle.yPct,
  };
}

function inferCategoryFromTopic(topic: string): QuizCategory {
  const t = topic.toLowerCase();
  if (/تاريخ|أندلس|فرعون|حضارة|history/.test(t)) return 'history';
  if (/فضاء|كوكب|علوم|طب|جسم|فيزياء|كيمياء|science/.test(t)) return 'science';
  if (/عواصم|دولة|خريطة|نهر|جغراف|geography/.test(t)) return 'geography';
  if (/ذكاء|برمجة|تقنية|كمبيوتر|ai|tech/.test(t)) return 'technology';
  if (/رياضة|كرة|كأس|ملعب|sport/.test(t)) return 'sports';
  if (/قرآن|نبي|سيرة|إسلام|رمضان/.test(t)) return 'islamic';
  if (/أدب|شعر|لغة|رواية/.test(t)) return 'literature';
  if (/حساب|رياضيات|هندسة|جبر/.test(t)) return 'math';
  return 'general';
}

function resolveNarrativeSlideTypeFromSeries(series: Series): SlideType {
  const tone = (series.brandPreset?.narrator?.tone || '').toLowerCase();
  if (tone.includes('[mode:topcountdown]')) return 'topList';
  if (tone.includes('[mode:quoteswisdom]')) return 'quoteCard';
  if (tone.includes('[mode:dialoguepodcast]')) return 'dialogue';
  return 'storyScene';
}

export function mapSceneToQuizSlide(
  scene: Scene,
  episode: Episode,
  series: Series,
  sceneIndex: number,
  existingSlide?: QuestionSlide
): QuestionSlide {
  const category = inferCategoryFromTopic(series.topic);
  const hasExplicitQuiz =
    Boolean(scene.quizQuestion?.trim()) &&
    Array.isArray(scene.quizOptions) &&
    scene.quizOptions.filter((o) => o.trim().length > 0).length >= 2;

  const badgeText = `${episode.title.slice(0, 26)} · مشهد ${sceneIndex + 1}`;
  const headline = hasExplicitQuiz
    ? scene.quizQuestion!.trim()
    : scene.onScreenText[0]?.trim() || scene.narration.slice(0, 80).trim();

  if (hasExplicitQuiz) {
    const quizOpts: [string, string, string, string] = [
      scene.quizOptions![0] || 'الخيار الأول',
      scene.quizOptions![1] || 'الخيار الثاني',
      scene.quizOptions![2] || 'الخيار الثالث',
      scene.quizOptions![3] || 'الخيار الرابع',
    ];

    return {
      ...existingSlide,
      id: existingSlide?.id || `scene-slide-${scene.id}`,
      slideType: 'multiple',
      category,
      badgeText,
      question: headline,
      imageDataUrl: scene.visualAssetUrl || existingSlide?.imageDataUrl,
      imageName: scene.visualAssetUrl ? `scene-${sceneIndex + 1}` : existingSlide?.imageName,
      imagePlacement: scene.visualAssetUrl || existingSlide?.imageDataUrl ? 'aboveBox' : undefined,
      slideBgVideoDataUrl: scene.videoAssetUrl || existingSlide?.slideBgVideoDataUrl,
      slideBgVideoName: scene.videoAssetUrl ? `scene-video-${sceneIndex + 1}` : existingSlide?.slideBgVideoName,
      sceneSfxId: scene.sfxId ?? existingSlide?.sceneSfxId,
      sceneSfxVolume: scene.sfxVolume ?? existingSlide?.sceneSfxVolume,
      voiceover:
        scene.customVoiceoverDataUrl && !existingSlide?.voiceover?.question?.dataUrl
          ? {
              ...existingSlide?.voiceover,
              question: {
                fileName: `scene-${sceneIndex + 1}.webm`,
                dataUrl: scene.customVoiceoverDataUrl,
                duration: scene.customVoiceoverDuration || 3,
              },
            }
          : existingSlide?.voiceover,
      options: quizOpts,
      correctIndex: scene.quizCorrectIndex ?? 0,
      explanationText:
        scene.quizExplanation?.trim() ||
        scene.narration.trim().slice(0, 150) ||
        existingSlide?.explanationText ||
        '',
      spokenQuestion: scene.narration.trim() || headline,
      spokenAnswer: scene.quizExplanation?.trim() || scene.onScreenText[1] || '',
      episodeCliffhanger:
        sceneIndex === episode.scenes.length - 1 ? episode.publishKit.pinnedComment : undefined,
    };
  }

  const narrativeType =
    existingSlide && isNarrativeSlideType(existingSlide.slideType)
      ? existingSlide.slideType
      : resolveNarrativeSlideTypeFromSeries(series);

  const secondaryLines = scene.onScreenText
    .slice(1, 5)
    .map((s) => s.trim())
    .filter(Boolean);
  const narrativeBullets: [string, string, string, string] = [
    secondaryLines[0] || '',
    secondaryLines[1] || '',
    secondaryLines[2] || '',
    secondaryLines[3] || '',
  ];

  return {
    ...existingSlide,
    id: existingSlide?.id || `scene-slide-${scene.id}`,
    slideType: narrativeType,
    category,
    badgeText: narrativeType === 'quoteCard' ? episode.title.slice(0, 32) : badgeText,
    question: headline,
    imageDataUrl: scene.visualAssetUrl || existingSlide?.imageDataUrl,
    imageName: scene.visualAssetUrl ? `scene-${sceneIndex + 1}` : existingSlide?.imageName,
    imagePlacement: scene.visualAssetUrl || existingSlide?.imageDataUrl ? 'aboveBox' : undefined,
    slideBgVideoDataUrl: scene.videoAssetUrl || existingSlide?.slideBgVideoDataUrl,
    slideBgVideoName: scene.videoAssetUrl ? `scene-video-${sceneIndex + 1}` : existingSlide?.slideBgVideoName,
    sceneSfxId: scene.sfxId ?? existingSlide?.sceneSfxId,
    sceneSfxVolume: scene.sfxVolume ?? existingSlide?.sceneSfxVolume,
    voiceover:
      scene.customVoiceoverDataUrl && !existingSlide?.voiceover?.question?.dataUrl
        ? {
            ...existingSlide?.voiceover,
            question: {
              fileName: `scene-${sceneIndex + 1}.webm`,
              dataUrl: scene.customVoiceoverDataUrl,
              duration: scene.customVoiceoverDuration || 3,
            },
          }
        : existingSlide?.voiceover,
    options: narrativeBullets,
    correctIndex: 0,
    explanationText:
      scene.narration.trim().slice(0, 220) ||
      existingSlide?.explanationText ||
      '',
    spokenQuestion: scene.narration.trim() || headline,
    spokenAnswer: '',
    sceneDurationSec: Math.max(2.5, Number(scene.duration) || existingSlide?.sceneDurationSec || 6),
    speakerNames:
      narrativeType === 'dialogue'
        ? existingSlide?.speakerNames || ['المذيع', 'الخبير']
        : existingSlide?.speakerNames,
    episodeCliffhanger:
      sceneIndex === episode.scenes.length - 1 ? episode.publishKit.pinnedComment : undefined,
  };
}

export function mapEpisodeToQuizProject(
  episode: Episode,
  series: Series,
  existingProject?: QuizProject
): QuizProject {
  const base = existingProject ? { ...existingProject } : createDefaultProject();
  const existingSlideById = new Map((existingProject?.slides || []).map((s) => [s.id, s]));

  const slides: QuestionSlide[] =
    episode.scenes.length > 0
      ? episode.scenes.map((scene, idx) =>
          mapSceneToQuizSlide(
            scene,
            episode,
            series,
            idx,
            existingSlideById.get(`scene-slide-${scene.id}`) || existingProject?.slides[idx]
          )
        )
      : base.slides;

  const template = brandPresetToTemplatePatch(
    series.brandPreset,
    series.format,
    existingProject?.template
  );

  // Use episode hook as intro hook text if intro enabled
  if (episode.hook.trim()) {
    template.introHookText = episode.hook.trim().slice(0, 90);
  }

  const audio = existingProject?.audio ? cloneAudioSettings(existingProject.audio) : cloneAudioSettings(base.audio);
  if (!existingProject) {
    const resolvedBgId = resolveSeriesBgMusicPresetId(
      series.brandPreset.music.builtinId,
      series.stylePreset
    );
    audio.bgMusic = {
      ...audio.bgMusic,
      sourceType: 'builtin',
      builtinId: 'none',
      bgPresetId: resolvedBgId,
      volume:
        series.brandPreset.music.volume >= 0
          ? series.brandPreset.music.volume
          : audio.bgMusic.volume,
    };
  } else if (series.brandPreset.music.volume >= 0 && !audio.bgMusic.bgPresetId) {
    audio.bgMusic = {
      ...audio.bgMusic,
      sourceType: audio.bgMusic.sourceType || 'builtin',
      bgPresetId: resolveSeriesBgMusicPresetId(
        series.brandPreset.music.builtinId,
        series.stylePreset
      ),
      volume: series.brandPreset.music.volume,
    };
  }

  const projectId = episode.projectRef || existingProject?.id || `series-ep-${episode.id}`;
  const avgSceneDur =
    episode.scenes.length > 0
      ? Math.max(
          3,
          Math.min(
            12,
            Math.round(
              episode.scenes.reduce((s, sc) => s + (sc.duration || 7), 0) /
                episode.scenes.length /
                2
            )
          )
        )
      : DEFAULT_TIMING.thinkingDuration;

  return {
    ...base,
    id: projectId,
    name: `${series.name} — ${episode.title}`.slice(0, 110),
    workspaceType: existingProject?.workspaceType || resolveSeriesWorkspaceType(series),
    schemaVersion: base.schemaVersion || 9,
    preferredAiVoice:
      existingProject?.preferredAiVoice ||
      episode.narration.voice ||
      series.brandPreset.narrator.voice ||
      'Kore',
    slides,
    template,
    timing: existingProject?.timing
      ? existingProject.timing
      : {
          ...DEFAULT_TIMING,
          thinkingDuration: series.stylePreset === 'quizChallenge' ? avgSceneDur : 3,
          revealHoldDuration: series.stylePreset === 'quizChallenge' ? 3 : 2.5,
        },
    audio,
    publishKit: episode.publishKit,
    updatedAt: Date.now(),
  };
}

export function syncEpisodeFromQuizProject(episode: Episode, project: QuizProject): Episode {
  const updatedScenes = episode.scenes.map((scene, idx) => {
    const slide = project.slides[idx];
    if (!slide) return scene;
    const isNarr = isNarrativeSlideType(slide.slideType);
    const cleanedOnScreen = isNarr
      ? [slide.question, ...(slide.options || [])].map((s) => s.trim()).filter(Boolean)
      : scene.onScreenText;
    return {
      ...scene,
      visualAssetUrl: slide.imageDataUrl || scene.visualAssetUrl,
      videoAssetUrl: slide.slideBgVideoDataUrl || scene.videoAssetUrl,
      sfxId: slide.sceneSfxId ?? scene.sfxId,
      sfxVolume: slide.sceneSfxVolume ?? scene.sfxVolume,
      customVoiceoverDataUrl: slide.voiceover?.question?.dataUrl || scene.customVoiceoverDataUrl,
      customVoiceoverDuration: slide.voiceover?.question?.duration || scene.customVoiceoverDuration,
      narration: slide.spokenQuestion?.trim() || scene.narration,
      onScreenText: cleanedOnScreen,
      duration: isNarr && slide.sceneDurationSec ? slide.sceneDurationSec : scene.duration,
      quizQuestion: isNarr ? scene.quizQuestion : slide.question || scene.quizQuestion,
      quizOptions: isNarr ? scene.quizOptions : slide.options || scene.quizOptions,
      quizCorrectIndex: isNarr ? scene.quizCorrectIndex : slide.correctIndex ?? scene.quizCorrectIndex,
      quizExplanation: slide.explanationText || scene.quizExplanation,
    };
  });

  return {
    ...episode,
    projectRef: project.id,
    narration: {
      ...episode.narration,
      voice: project.preferredAiVoice || episode.narration.voice,
    },
    publishKit: project.publishKit || episode.publishKit,
    scenes: updatedScenes,
    updatedAt: Date.now(),
  };
}
