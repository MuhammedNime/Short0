import {
  AiVoiceMode,
  AiVoiceName,
  generateSlideVoiceoverSafe,
} from '../services/aiClient';
import {
  loadProjectByIdReadOnly,
  saveProjectToStore,
} from '../storage/projectStore';
import { saveSeriesToStore } from '../storage/seriesStore';
import {
  QuestionSlide,
  QuizProject,
  getActiveExportSlides,
  isNarrativeSlideType,
} from '../types/quiz';
import { Episode, Series } from '../types/series';
import { mapEpisodeToQuizProject } from './projectMapper';

export function hasSlideVoiceoverAudio(slide: QuestionSlide): boolean {
  if (!slide.voiceover) return false;
  if (slide.voiceover.question?.dataUrl) return true;
  if (slide.voiceover.answer?.dataUrl) return true;
  if (slide.voiceover.explanation?.dataUrl) return true;
  if (slide.voiceover.options?.some((clip) => Boolean(clip?.dataUrl))) return true;
  return false;
}

export function slideHasSpeakableText(slide: QuestionSlide): boolean {
  if ((slide.spokenQuestion || '').trim().length > 0) return true;
  if ((slide.question || '').trim().length > 0) return true;
  if (slide.slideType === 'dialogue' && slide.options.some((o) => o.trim().length > 0)) {
    return true;
  }
  return false;
}

export function countMissingVoiceoverSlides(slides: QuestionSlide[]): number {
  return getActiveExportSlides(slides).filter(
    (s) => slideHasSpeakableText(s) && !hasSlideVoiceoverAudio(s)
  ).length;
}

export interface HydrateVoiceoverOptions {
  voiceName?: AiVoiceName;
  languageName?: string;
  mode?: AiVoiceMode;
  forceRegenerate?: boolean;
  persist?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, label: string) => void;
}

export interface HydrateVoiceoverResult {
  project: QuizProject;
  generatedCount: number;
  skippedCount: number;
  failedCount: number;
  warning?: string;
}

export async function hydrateQuizProjectVoiceover(
  project: QuizProject,
  options: HydrateVoiceoverOptions = {}
): Promise<HydrateVoiceoverResult> {
  const voice: AiVoiceName = options.voiceName || project.preferredAiVoice || 'Kore';
  const languageName = options.languageName || 'Modern Standard Arabic';
  const total = project.slides.length;
  const nextSlides: QuestionSlide[] = [...project.slides];

  let generatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let firstWarning: string | undefined;
  let quotaStopped = false;

  for (let idx = 0; idx < total; idx++) {
    if (options.signal?.aborted || quotaStopped) {
      break;
    }

    const slide = nextSlides[idx];
    if (!slide || slide.disabled || !slideHasSpeakableText(slide)) {
      skippedCount += 1;
      continue;
    }

    if (!options.forceRegenerate && hasSlideVoiceoverAudio(slide)) {
      skippedCount += 1;
      continue;
    }

    const slideLabel = `توليد التعليق الصوتي للمشهد ${idx + 1} من ${total}...`;
    options.onProgress?.(idx, total, slideLabel);

    const effectiveMode: AiVoiceMode =
      options.mode ??
      (isNarrativeSlideType(slide.slideType) ? 'questionOnly' : 'questionAndAnswer');

    const res = await generateSlideVoiceoverSafe(
      slide,
      voice,
      effectiveMode,
      (stepText) => {
        options.onProgress?.(idx, total, `${stepText} (${idx + 1}/${total})`);
      },
      undefined,
      languageName
    );

    if (hasSlideVoiceoverAudio(res.slide)) {
      nextSlides[idx] = res.slide;
      generatedCount += 1;
    } else {
      failedCount += 1;
    }

    if (res.warning) {
      firstWarning = firstWarning || res.warning;
    }
    if (res.quotaExhausted) {
      quotaStopped = true;
    }
  }

  options.onProgress?.(total, total, 'اكتمل تجهيز التعليق الصوتي ✓');

  const updatedProject: QuizProject = {
    ...project,
    preferredAiVoice: voice,
    slides: nextSlides,
    timing:
      generatedCount > 0
        ? { ...project.timing, autoSyncWithAudio: true }
        : project.timing,
    updatedAt: generatedCount > 0 ? Date.now() : project.updatedAt,
  };

  if (options.persist !== false && generatedCount > 0) {
    try {
      await saveProjectToStore(updatedProject, { setAsActive: false });
    } catch {
      // ignore persistence errors when caller handles in-memory project
    }
  }

  return {
    project: updatedProject,
    generatedCount,
    skippedCount,
    failedCount,
    warning: firstWarning,
  };
}

export async function syncEpisodeToStudioProject(
  episode: Episode,
  series: Series,
  options?: { setAsActive?: boolean }
): Promise<QuizProject> {
  const candidateId = episode.projectRef || `series-ep-${episode.id}`;
  const existing = await loadProjectByIdReadOnly(candidateId);
  const mapped = mapEpisodeToQuizProject(episode, series, existing || undefined);
  await saveProjectToStore(mapped, { setAsActive: options?.setAsActive ?? false });
  return mapped;
}

export async function syncSeriesReadyEpisodesToStudioProjects(
  series: Series
): Promise<{ series: Series; syncedCount: number }> {
  let syncedCount = 0;
  let linkedChanged = false;
  const nextEpisodes: Episode[] = [];

  for (const ep of series.episodes) {
    if (ep.scenes.length === 0 || ep.status === 'queued' || ep.status === 'failed') {
      nextEpisodes.push(ep);
      continue;
    }

    const candidateId = ep.projectRef || `series-ep-${ep.id}`;
    const existing = await loadProjectByIdReadOnly(candidateId);

    // Avoid churning storage when already linked and newer or equal
    if (existing && ep.projectRef === existing.id && existing.updatedAt >= ep.updatedAt) {
      nextEpisodes.push(ep);
      continue;
    }

    const mapped = mapEpisodeToQuizProject(ep, series, existing || undefined);
    await saveProjectToStore(mapped, { setAsActive: false });
    syncedCount += 1;

    if (ep.projectRef !== mapped.id) {
      linkedChanged = true;
      nextEpisodes.push({ ...ep, projectRef: mapped.id });
    } else {
      nextEpisodes.push(ep);
    }
  }

  if (!linkedChanged) {
    return { series, syncedCount };
  }

  const nextSeries: Series = {
    ...series,
    episodes: nextEpisodes,
    updatedAt: Date.now(),
  };
  await saveSeriesToStore(nextSeries);
  return { series: nextSeries, syncedCount };
}
