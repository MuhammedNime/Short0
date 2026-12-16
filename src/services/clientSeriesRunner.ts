import { syncEpisodeToStudioProject } from '../series/episodeAudioHydrator';
import {
  BUILTIN_BRAND_PRESETS,
  DEFAULT_BRAND_PRESET,
  migrateBrandPresetSchema,
  migrateEpisodeSchema,
  migrateSceneSchema,
  migrateSeriesSchema,
} from '../series/migrations';
import {
  EpisodePlanOutline,
  buildEpisodeDetailPrompt,
  buildSceneRegeneratePrompt,
  buildSeriesPlanPrompt,
  evaluateFactConfidenceHeuristic,
} from '../series/promptBuilder';
import { loadSeriesByIdFromStore, saveSeriesToStore } from '../storage/seriesStore';
import {
  BrandPreset,
  CURRENT_SERIES_SCHEMA_VERSION,
  CreateSeriesRequest,
  Episode,
  GenerationJob,
  Scene,
  Series,
} from '../types/series';
import { runClientAiJsonPrompt } from './aiClient';

const localSeriesStore = new Map<string, Series>();
const localJobsStore = new Map<string, GenerationJob>();

function makeLocalId(prefix: string): string {
  return `local-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isLocalSeriesOrJobId(id: string): boolean {
  return (id || '').startsWith('local-');
}

export function hasLocalSeries(seriesId: string): boolean {
  return localSeriesStore.has(seriesId);
}

export function hasLocalJob(jobId: string): boolean {
  return localJobsStore.has(jobId);
}

function sanitizeSvgToDataUrlClient(rawSvg: string): string | null {
  const match = rawSvg.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return null;
  const svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '')
    .trim();

  if (svg.length < 30 || svg.length > 48_000) return null;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function buildFallbackBrandedSvgClient(scene: Scene, brand: BrandPreset, idx: number): string {
  const bg = brand.primaryColors.bg || '#0c0c0c';
  const surface = brand.primaryColors.surface || '#17130c';
  const accent = brand.primaryColors.accent || '#00B050';
  const gold = brand.secondaryColors.border || '#d4a73a';
  const textLine = (scene.onScreenText[0] || scene.narration || `مشهد ${idx + 1}`)
    .replace(/[<>&"']/g, '')
    .slice(0, 42);
  const subLine = (scene.visualPrompt || '')
    .replace(/[<>&"']/g, '')
    .slice(0, 52);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
  <defs>
    <linearGradient id="g${idx}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg}"/>
      <stop offset="55%" stop-color="${surface}"/>
      <stop offset="100%" stop-color="${bg}"/>
    </linearGradient>
    <radialGradient id="glow${idx}" cx="50%" cy="42%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${gold}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="800" height="450" rx="24" fill="url(#g${idx})"/>
  <rect width="800" height="450" rx="24" fill="url(#glow${idx})"/>
  <rect x="34" y="34" width="732" height="382" rx="20" fill="none" stroke="${gold}" stroke-opacity="0.42" stroke-width="2"/>
  <circle cx="400" cy="170" r="46" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="3"/>
  <text x="400" y="182" text-anchor="middle" fill="${gold}" font-family="Cairo, sans-serif" font-size="36" font-weight="800">${idx + 1}</text>
  <text x="400" y="276" text-anchor="middle" fill="#f4ead2" font-family="Cairo, sans-serif" font-size="27" font-weight="800">${textLine}</text>
  <text x="400" y="316" text-anchor="middle" fill="${gold}" fill-opacity="0.78" font-family="Cairo, sans-serif" font-size="16" font-weight="600">${subLine}</text>
</svg>`;
  return sanitizeSvgToDataUrlClient(svg) || '';
}

function resolveBrandPreset(req: CreateSeriesRequest): BrandPreset {
  if (req.brandPreset) {
    return migrateBrandPresetSchema(req.brandPreset);
  }
  if (req.brandPresetId) {
    const match = BUILTIN_BRAND_PRESETS.find((b) => b.id === req.brandPresetId);
    if (match) return migrateBrandPresetSchema(match);
  }
  return migrateBrandPresetSchema(DEFAULT_BRAND_PRESET);
}

function buildCaptionsFromScenes(scenes: Scene[]) {
  let cursor = 0;
  return scenes.map((sc, i) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + (sc.duration || 8)).toFixed(2));
    cursor = endSec;
    return {
      id: `cue-${i + 1}`,
      startSec,
      endSec,
      text: sc.narration || sc.onScreenText[0] || '',
    };
  });
}

function normalizeBuiltEpisode(
  raw: Record<string, unknown>,
  series: Series,
  epIndex: number,
  existingEpId?: string
): Episode {
  const epId = existingEpId || `${series.id}-ep-${epIndex + 1}`;
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const scenes: Scene[] = rawScenes.slice(0, 30).map((scRaw, idx) => {
    const base = migrateSceneSchema(scRaw, idx);
    const scObj = (scRaw && typeof scRaw === 'object' ? scRaw : {}) as Record<string, unknown>;
    const evaluated = evaluateFactConfidenceHeuristic(
      base.narration,
      scObj.factCheck && typeof scObj.factCheck === 'object'
        ? (scObj.factCheck as { status?: string; confidence?: number; flagReason?: string })
        : undefined
    );
    return {
      ...base,
      id: `${epId}-sc-${idx + 1}`,
      index: idx,
      factCheck: evaluated,
    };
  });

  const titleOptionsRaw = Array.isArray(raw.titleOptions)
    ? raw.titleOptions.map((t) => String(t ?? '').trim()).filter(Boolean)
    : [];
  const fallbackTitle = `الحلقة ${epIndex + 1}: ${series.topic.slice(0, 42)}`;
  const titleOptions =
    titleOptionsRaw.length >= 4
      ? titleOptionsRaw.slice(0, 4)
      : [
          titleOptionsRaw[0] || fallbackTitle,
          titleOptionsRaw[1] || `${series.topic.slice(0, 32)} — الجزء ${epIndex + 1}`,
          titleOptionsRaw[2] || `حقائق مذهلة في الحلقة ${epIndex + 1}`,
          titleOptionsRaw[3] || `هل كنت تعرف هذا عن ${series.topic.slice(0, 26)}؟`,
        ];

  const strongestTitle = titleOptions[0];
  const hasFlagged = scenes.some((s) => s.factCheck?.status === 'flagged');
  const hasReview = scenes.some((s) => s.factCheck?.status === 'needs_review');

  return migrateEpisodeSchema(
    {
      ...raw,
      id: epId,
      seriesId: series.id,
      index: epIndex,
      title: strongestTitle,
      titleOptions,
      status: hasFlagged || hasReview ? 'reviewing' : 'ready',
      scenes,
      captions: buildCaptionsFromScenes(scenes),
      narration: {
        voice: series.brandPreset.narrator.voice,
        rate: 1,
        scriptSummary: strongestTitle,
      },
      music: {
        mood: typeof raw.musicMood === 'string' ? raw.musicMood : 'ملهم',
        trackId: series.brandPreset.music.builtinId,
        volume: series.brandPreset.music.volume,
      },
      exportSettings: {
        format: 'auto',
        resolution: 'auto',
        aspectRatio: series.format,
      },
      updatedAt: Date.now(),
    },
    series.id,
    epIndex,
    series.format
  );
}

function createPlaceholderEpisodes(
  seriesId: string,
  req: Pick<CreateSeriesRequest, 'targetDurationSec' | 'format'>,
  brand: BrandPreset,
  count: number,
  startIndex = 0
): Episode[] {
  return Array.from({ length: count }, (_, offset) => {
    const idx = startIndex + offset;
    return migrateEpisodeSchema(
      {
        id: `${seriesId}-ep-${idx + 1}`,
        seriesId,
        index: idx,
        title: `الحلقة ${idx + 1} (قيد التجهيز...)`,
        titleOptions: [`الحلقة ${idx + 1}`],
        hook: '',
        script: '',
        duration: req.targetDurationSec,
        status: 'queued',
        scenes: [],
        narration: {
          voice: brand.narrator.voice,
          rate: 1,
          scriptSummary: '',
        },
        music: {
          mood: 'ملهم',
          trackId: brand.music.builtinId,
          volume: brand.music.volume,
        },
        exportSettings: {
          format: 'auto',
          resolution: 'auto',
          aspectRatio: req.format,
        },
      },
      seriesId,
      idx,
      req.format
    );
  });
}

async function generatePlanOutlinesClient(
  req: CreateSeriesRequest,
  options: { startIndex?: number; batchCount?: number; avoidTopics?: string[]; continuationFocus?: string } = {}
): Promise<{ seriesName: string; outlines: EpisodePlanOutline[] }> {
  const startIndex = Math.max(0, Math.round(options.startIndex || 0));
  const batchCount = Math.max(
    1,
    Math.min(20, Math.round(options.batchCount ?? req.initialBatchCount ?? req.episodeCount ?? 3))
  );
  const prompt = buildSeriesPlanPrompt(req, options.avoidTopics || [], {
    startIndex,
    batchCount,
    continuationFocus: options.continuationFocus,
  });

  return runClientAiJsonPrompt({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
    temperature: 0.75,
    parseAndValidate: (payload) => {
      const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
      const rawEps = Array.isArray(obj.episodes) ? obj.episodes : [];
      if (rawEps.length === 0) {
        throw new Error('لم يُرجع الذكاء الاصطناعي خطة حلقات صالحة.');
      }
      const outlines: EpisodePlanOutline[] = Array.from({ length: batchCount }, (_, offset) => {
        const epIdx = startIndex + offset;
        const item = (
          rawEps[offset] && typeof rawEps[offset] === 'object' ? rawEps[offset] : {}
        ) as Record<string, unknown>;
        return {
          index: epIdx,
          title:
            typeof item.title === 'string' && item.title.trim()
              ? item.title.trim()
              : `${req.topic.slice(0, 36)} — الحلقة ${epIdx + 1}`,
          angle:
            typeof item.angle === 'string' && item.angle.trim()
              ? item.angle.trim()
              : `زاوية معرفية مستقلة للحلقة ${epIdx + 1}`,
          hookIdea:
            typeof item.hookIdea === 'string' && item.hookIdea.trim()
              ? item.hookIdea.trim()
              : `حقيقة غير متوقعة في الحلقة ${epIdx + 1}`,
          keyTakeaway:
            typeof item.keyTakeaway === 'string' && item.keyTakeaway.trim()
              ? item.keyTakeaway.trim()
              : `خلاصة الحلقة ${epIdx + 1}`,
        };
      });
      const seriesName =
        typeof obj.seriesName === 'string' && obj.seriesName.trim()
          ? obj.seriesName.trim().slice(0, 110)
          : req.topic.slice(0, 90);
      return { seriesName, outlines };
    },
  });
}

async function generateSingleEpisodeContentClient(
  req: CreateSeriesRequest,
  series: Series,
  outline: EpisodePlanOutline,
  allOutlines: EpisodePlanOutline[],
  existingEpId?: string
): Promise<Episode> {
  const prompt = buildEpisodeDetailPrompt(req, outline, allOutlines);
  const rawEp = await runClientAiJsonPrompt<Record<string, unknown>>({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
    temperature: 0.72,
    parseAndValidate: (payload) => {
      const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
      if (!Array.isArray(obj.scenes) || obj.scenes.length === 0) {
        throw new Error('لم يحتوِ الرد على مشاهد صالحة للحلقة.');
      }
      return obj;
    },
  });
  const built = normalizeBuiltEpisode(rawEp, series, outline.index, existingEpId);
  try {
    const mapped = await syncEpisodeToStudioProject(built, series, { setAsActive: false });
    return { ...built, projectRef: mapped.id };
  } catch {
    return built;
  }
}

function persistLocalStateAsync(series: Series): void {
  localSeriesStore.set(series.id, series);
  void saveSeriesToStore(series).catch(() => {});
}

export async function createLocalSeriesJob(
  input: CreateSeriesRequest
): Promise<{ series: Series; job: GenerationJob }> {
  const cleanTopic = (input.topic || '').trim();
  if (cleanTopic.length < 3) {
    throw new Error('أدخل موضوعاً أو فكرة واضحة (3 أحرف على الأقل) لبدء السلسلة.');
  }

  const now = Date.now();
  const seriesId = makeLocalId('series');
  const jobId = makeLocalId('job');
  const brand = resolveBrandPreset(input);
  const episodeCount = Math.max(1, Math.min(500, Math.round(input.episodeCount || 5)));
  const batchLimit = Math.max(
    1,
    Math.min(20, Math.round(input.initialBatchCount ?? Math.min(episodeCount, 8)))
  );

  const req: CreateSeriesRequest = {
    ...input,
    topic: cleanTopic,
    episodeCount,
    initialBatchCount: batchLimit,
    scenesPerEpisode: Math.max(0, Math.min(30, Math.round(input.scenesPerEpisode || 0))),
  };

  const series: Series = {
    id: seriesId,
    schemaVersion: CURRENT_SERIES_SCHEMA_VERSION,
    name: cleanTopic.slice(0, 90),
    topic: cleanTopic,
    prompt: cleanTopic,
    language: req.language,
    audience: req.audience,
    status: 'queued',
    episodeCount: req.episodeCount,
    isOpenEnded: Boolean(req.isOpenEnded),
    scenesPerEpisode: req.scenesPerEpisode || 0,
    targetDurationSec: req.targetDurationSec,
    stylePreset: req.stylePreset,
    brandPreset: brand,
    format: req.format,
    episodes: createPlaceholderEpisodes(seriesId, req, brand, batchLimit, 0),
    activeJobId: jobId,
    createdAt: now,
    updatedAt: now,
  };

  const job: GenerationJob = {
    id: jobId,
    seriesId,
    type: 'fullSeries',
    status: 'queued',
    progress: 6,
    stageLabel: 'تم بدء توليد السلسلة محلياً عبر الذكاء الاصطناعي...',
    completedEpisodes: 0,
    totalEpisodes: batchLimit,
    failedEpisodeIds: [],
    createdAt: now,
    updatedAt: now,
  };

  localSeriesStore.set(seriesId, series);
  localJobsStore.set(jobId, job);
  await saveSeriesToStore(series);

  void (async () => {
    const currentSeries = localSeriesStore.get(seriesId);
    const currentJob = localJobsStore.get(jobId);
    if (!currentSeries || !currentJob) return;

    currentSeries.status = 'generating';
    currentJob.status = 'generating';
    currentJob.progress = 12;
    currentJob.stageLabel = 'جارٍ بناء خطة السلسلة وتوزيع محاور الحلقات...';
    currentJob.updatedAt = Date.now();
    persistLocalStateAsync(currentSeries);

    let outlines: EpisodePlanOutline[] = [];
    try {
      const plan = await generatePlanOutlinesClient(req, {
        startIndex: 0,
        batchCount: batchLimit,
      });
      outlines = plan.outlines;
      currentSeries.name = plan.seriesName;
      currentSeries.episodes = currentSeries.episodes.map((ep, idx) => ({
        ...ep,
        title: outlines[idx]?.title || ep.title,
        hook: outlines[idx]?.hookIdea || ep.hook,
        updatedAt: Date.now(),
      }));
      currentSeries.updatedAt = Date.now();
      currentJob.progress = 24;
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تخطيط السلسلة.';
      currentSeries.status = 'failed';
      currentSeries.error = msg;
      currentSeries.episodes = currentSeries.episodes.map((ep) => ({
        ...ep,
        status: 'failed',
        error: msg,
      }));
      currentSeries.updatedAt = Date.now();
      currentJob.status = 'failed';
      currentJob.error = msg;
      currentJob.stageLabel = msg;
      currentJob.progress = 100;
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
      return;
    }

    for (let i = 0; i < outlines.length; i++) {
      const outline = outlines[i];
      const targetEp = currentSeries.episodes[i];
      if (targetEp) {
        currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
          idx === i ? { ...ep, status: 'generating', updatedAt: Date.now() } : ep
        );
      }
      currentJob.stageLabel = `جارٍ كتابة وتجهيز الحلقة ${i + 1} من ${outlines.length}...`;
      currentJob.progress = Math.min(94, 24 + Math.round((i / outlines.length) * 70));
      currentJob.updatedAt = Date.now();

      try {
        const builtEp = await generateSingleEpisodeContentClient(
          req,
          currentSeries,
          outline,
          outlines,
          targetEp?.id
        );
        currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
          idx === i ? builtEp : ep
        );
        currentJob.completedEpisodes += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر توليد الحلقة.';
        if (targetEp) {
          currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
            idx === i ? { ...ep, status: 'failed', error: msg, updatedAt: Date.now() } : ep
          );
          currentJob.failedEpisodeIds = [...currentJob.failedEpisodeIds, targetEp.id];
        }
      }
      currentSeries.updatedAt = Date.now();
      currentJob.progress = Math.min(96, 24 + Math.round(((i + 1) / outlines.length) * 72));
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
    }

    const anySucceeded = currentJob.completedEpisodes > 0;
    const anyFailed = currentJob.failedEpisodeIds.length > 0;
    const anyReviewing = currentSeries.episodes.some((e) => e.status === 'reviewing');

    if (!anySucceeded) {
      currentSeries.status = 'failed';
      currentSeries.error = 'تعذر توليد جميع الحلقات. يمكنك إعادة المحاولة.';
      currentJob.status = 'failed';
      currentJob.stageLabel = 'فشل توليد الحلقات.';
    } else if (anyFailed || anyReviewing) {
      currentSeries.status = 'reviewing';
      currentSeries.error = anyFailed
        ? `نجحت ${currentJob.completedEpisodes} حلقات وفشلت ${currentJob.failedEpisodeIds.length} حلقات — يمكنك إعادة توليدها.`
        : undefined;
      currentJob.status = 'reviewing';
      currentJob.stageLabel = anyFailed
        ? 'اكتمل التوليد الجزئي — بعض الحلقات تحتاج إعادة محاولة'
        : 'اكتملت الدفعة — بعض المعلومات بحاجة لمراجعة سريعة';
    } else {
      currentSeries.status = 'ready';
      currentJob.status = 'ready';
      currentJob.stageLabel = 'الحلقات جاهزة للمعاينة والتصدير ويمكنك متابعة توليد المزيد!';
    }

    currentJob.progress = 100;
    currentJob.updatedAt = Date.now();
    currentSeries.updatedAt = Date.now();
    persistLocalStateAsync(currentSeries);
  })();

  return { series: migrateSeriesSchema(series), job };
}

export async function appendLocalEpisodesJob(
  series: Series,
  params: { count: number; focusTopic?: string; scenesPerEpisode?: number }
): Promise<{ series: Series; job: GenerationJob }> {
  const safeCount = Math.max(1, Math.min(20, Math.round(params.count || 5)));
  const startIndex = series.episodes.length;
  const now = Date.now();
  const jobId = makeLocalId('job-append');

  const placeholders = createPlaceholderEpisodes(
    series.id,
    { targetDurationSec: series.targetDurationSec, format: series.format },
    series.brandPreset,
    safeCount,
    startIndex
  );

  const nextScenesPerEp =
    typeof params.scenesPerEpisode === 'number'
      ? Math.max(0, Math.min(30, Math.round(params.scenesPerEpisode)))
      : series.scenesPerEpisode || 0;

  const updatedSeries: Series = {
    ...series,
    scenesPerEpisode: nextScenesPerEp,
    episodeCount: Math.max(series.episodeCount, startIndex + safeCount),
    status: 'generating',
    activeJobId: jobId,
    episodes: [...series.episodes, ...placeholders],
    updatedAt: now,
  };

  const job: GenerationJob = {
    id: jobId,
    seriesId: series.id,
    type: 'fullSeries',
    status: 'queued',
    progress: 6,
    stageLabel: `تحضير دفعة جديدة (+${safeCount} حلقات) تبدأ من الحلقة ${startIndex + 1}...`,
    completedEpisodes: 0,
    totalEpisodes: safeCount,
    failedEpisodeIds: [],
    createdAt: now,
    updatedAt: now,
  };

  localSeriesStore.set(series.id, updatedSeries);
  localJobsStore.set(jobId, job);
  await saveSeriesToStore(updatedSeries);

  void (async () => {
    const currentSeries = localSeriesStore.get(series.id);
    const currentJob = localJobsStore.get(jobId);
    if (!currentSeries || !currentJob) return;

    const req: CreateSeriesRequest = {
      topic: currentSeries.topic,
      stylePreset: currentSeries.stylePreset,
      language: currentSeries.language,
      audience: currentSeries.audience,
      targetDurationSec: currentSeries.targetDurationSec,
      episodeCount: currentSeries.episodeCount,
      isOpenEnded: currentSeries.isOpenEnded,
      scenesPerEpisode: nextScenesPerEp,
      initialBatchCount: safeCount,
      format: currentSeries.format,
      brandPreset: currentSeries.brandPreset,
    };

    const existingTitles = currentSeries.episodes
      .slice(0, startIndex)
      .map((e) => e.title)
      .filter(Boolean);

    currentJob.status = 'generating';
    currentJob.progress = 14;
    currentJob.stageLabel = 'جارٍ تخطيط استكمال الحلقات بدون تكرار...';
    currentJob.updatedAt = Date.now();
    persistLocalStateAsync(currentSeries);

    let outlines: EpisodePlanOutline[] = [];
    try {
      const plan = await generatePlanOutlinesClient(req, {
        startIndex,
        batchCount: safeCount,
        avoidTopics: existingTitles,
        continuationFocus: params.focusTopic,
      });
      outlines = plan.outlines;
      const nextEpisodes = [...currentSeries.episodes];
      for (let offset = 0; offset < outlines.length; offset++) {
        const epPos = startIndex + offset;
        if (nextEpisodes[epPos]) {
          nextEpisodes[epPos] = {
            ...nextEpisodes[epPos],
            title: outlines[offset].title,
            hook: outlines[offset].hookIdea,
            updatedAt: Date.now(),
          };
        }
      }
      currentSeries.episodes = nextEpisodes;
      currentSeries.updatedAt = Date.now();
      currentJob.progress = 26;
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تخطيط الدفعة الجديدة.';
      const nextEpisodes = [...currentSeries.episodes];
      const nextFailedIds = [...currentJob.failedEpisodeIds];
      for (let offset = 0; offset < safeCount; offset++) {
        const epPos = startIndex + offset;
        if (nextEpisodes[epPos]) {
          nextEpisodes[epPos] = {
            ...nextEpisodes[epPos],
            status: 'failed',
            error: msg,
          };
          nextFailedIds.push(nextEpisodes[epPos].id);
        }
      }
      currentSeries.episodes = nextEpisodes;
      currentJob.failedEpisodeIds = nextFailedIds;
      currentSeries.status = 'reviewing';
      currentJob.status = 'failed';
      currentJob.error = msg;
      currentJob.stageLabel = msg;
      currentJob.progress = 100;
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
      return;
    }

    const siblingPool: EpisodePlanOutline[] = [
      ...currentSeries.episodes.slice(0, startIndex).map((ep, idx) => ({
        index: idx,
        title: ep.title,
        angle: ep.narration.scriptSummary || ep.title,
        hookIdea: ep.hook,
        keyTakeaway: ep.publishKit.pinnedComment || ep.title,
      })),
      ...outlines,
    ];

    for (let offset = 0; offset < outlines.length; offset++) {
      const epPos = startIndex + offset;
      const outline = outlines[offset];
      const targetEp = currentSeries.episodes[epPos];
      if (targetEp) {
        currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
          idx === epPos ? { ...ep, status: 'generating', updatedAt: Date.now() } : ep
        );
      }
      currentJob.stageLabel = `جارٍ كتابة الحلقة ${epPos + 1} (دفعة +${safeCount})...`;
      currentJob.progress = Math.min(94, 26 + Math.round((offset / outlines.length) * 68));
      currentJob.updatedAt = Date.now();

      try {
        const builtEp = await generateSingleEpisodeContentClient(
          req,
          currentSeries,
          outline,
          siblingPool,
          targetEp?.id
        );
        currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
          idx === epPos ? builtEp : ep
        );
        currentJob.completedEpisodes += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر توليد الحلقة.';
        if (targetEp) {
          currentSeries.episodes = currentSeries.episodes.map((ep, idx) =>
            idx === epPos ? { ...ep, status: 'failed', error: msg, updatedAt: Date.now() } : ep
          );
          currentJob.failedEpisodeIds = [...currentJob.failedEpisodeIds, targetEp.id];
        }
      }
      currentSeries.updatedAt = Date.now();
      currentJob.progress = Math.min(96, 26 + Math.round(((offset + 1) / outlines.length) * 70));
      currentJob.updatedAt = Date.now();
      persistLocalStateAsync(currentSeries);
    }

    const anyFailed = currentSeries.episodes.some((e) => e.status === 'failed');
    const anyReviewing = currentSeries.episodes.some((e) => e.status === 'reviewing');
    currentSeries.status = anyFailed || anyReviewing ? 'reviewing' : 'ready';
    currentSeries.updatedAt = Date.now();
    currentJob.status =
      currentJob.completedEpisodes === 0
        ? 'failed'
        : currentJob.failedEpisodeIds.length > 0 || anyReviewing
          ? 'reviewing'
          : 'ready';
    currentJob.stageLabel =
      currentJob.completedEpisodes > 0
        ? `تمت إضافة ${currentJob.completedEpisodes} حلقات جديدة بنجاح!`
        : 'تعذر توليد الحلقات الإضافية.';
    currentJob.progress = 100;
    currentJob.updatedAt = Date.now();
    persistLocalStateAsync(currentSeries);
  })();

  return { series: migrateSeriesSchema(updatedSeries), job };
}

export async function getLocalSeriesJobStatus(
  jobId: string
): Promise<{ job: GenerationJob; series?: Series } | null> {
  const job = localJobsStore.get(jobId);
  if (!job) return null;
  const series =
    localSeriesStore.get(job.seriesId) || (await loadSeriesByIdFromStore(job.seriesId)) || undefined;
  return {
    job: {
      ...job,
      failedEpisodeIds: [...job.failedEpisodeIds],
    },
    series: series ? migrateSeriesSchema(series) : undefined,
  };
}

export async function getLocalSeriesSnapshot(seriesId: string): Promise<Series | null> {
  const mem = localSeriesStore.get(seriesId);
  if (mem) return migrateSeriesSchema(mem);
  return loadSeriesByIdFromStore(seriesId);
}

export async function regenerateLocalEpisode(
  series: Series,
  episodeId: string
): Promise<{ series: Series; job: GenerationJob }> {
  const epIdx = series.episodes.findIndex((e) => e.id === episodeId);
  if (epIdx === -1) {
    throw new Error('لم يتم العثور على الحلقة المطلوبة لإعادة توليدها.');
  }

  const jobId = makeLocalId('job-ep');
  const now = Date.now();
  const job: GenerationJob = {
    id: jobId,
    seriesId: series.id,
    type: 'episode',
    status: 'queued',
    progress: 10,
    stageLabel: `إعادة توليد الحلقة ${epIdx + 1}...`,
    completedEpisodes: 0,
    totalEpisodes: 1,
    failedEpisodeIds: [],
    createdAt: now,
    updatedAt: now,
  };

  const nextSeries: Series = {
    ...series,
    activeJobId: jobId,
    status: 'generating',
    updatedAt: now,
    episodes: series.episodes.map((ep, i) =>
      i === epIdx ? { ...ep, status: 'generating', error: undefined, updatedAt: now } : ep
    ),
  };

  localSeriesStore.set(series.id, nextSeries);
  localJobsStore.set(jobId, job);
  await saveSeriesToStore(nextSeries);

  void (async () => {
    const targetSeries = localSeriesStore.get(series.id);
    const targetJob = localJobsStore.get(jobId);
    if (!targetSeries || !targetJob) return;

    targetJob.status = 'generating';
    targetJob.progress = 35;
    targetJob.updatedAt = Date.now();

    const outlines: EpisodePlanOutline[] = targetSeries.episodes.map((ep, i) => ({
      index: i,
      title: ep.title,
      angle: ep.narration.scriptSummary || ep.title,
      hookIdea: ep.hook,
      keyTakeaway: ep.publishKit.pinnedComment || ep.title,
    }));

    const req: CreateSeriesRequest = {
      topic: targetSeries.topic,
      stylePreset: targetSeries.stylePreset,
      language: targetSeries.language,
      audience: targetSeries.audience,
      targetDurationSec: targetSeries.targetDurationSec,
      episodeCount: targetSeries.episodeCount,
      isOpenEnded: targetSeries.isOpenEnded,
      scenesPerEpisode: targetSeries.scenesPerEpisode,
      format: targetSeries.format,
      brandPreset: targetSeries.brandPreset,
    };

    try {
      const rebuilt = await generateSingleEpisodeContentClient(
        req,
        targetSeries,
        outlines[epIdx],
        outlines,
        episodeId
      );
      targetSeries.episodes = targetSeries.episodes.map((ep, i) => (i === epIdx ? rebuilt : ep));
      targetJob.completedEpisodes = 1;
      targetJob.status = rebuilt.status === 'reviewing' ? 'reviewing' : 'ready';
      targetJob.stageLabel = 'تمت إعادة توليد الحلقة بنجاح.';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إعادة توليد الحلقة.';
      targetSeries.episodes = targetSeries.episodes.map((ep, i) =>
        i === epIdx ? { ...ep, status: 'failed', error: msg, updatedAt: Date.now() } : ep
      );
      targetJob.status = 'failed';
      targetJob.failedEpisodeIds = [episodeId];
      targetJob.error = msg;
      targetJob.stageLabel = 'فشلت إعادة توليد الحلقة.';
    }

    const anyFailed = targetSeries.episodes.some((e) => e.status === 'failed');
    const anyReview = targetSeries.episodes.some((e) => e.status === 'reviewing');
    targetSeries.status = anyFailed || anyReview ? 'reviewing' : 'ready';
    targetSeries.updatedAt = Date.now();
    targetJob.progress = 100;
    targetJob.updatedAt = Date.now();
    persistLocalStateAsync(targetSeries);
  })();

  return { series: migrateSeriesSchema(nextSeries), job };
}

export async function regenerateLocalScene(
  series: Series,
  episodeId: string,
  sceneId: string,
  instruction?: string
): Promise<{ series: Series; episode: Episode; scene: Scene }> {
  const epIdx = series.episodes.findIndex((e) => e.id === episodeId);
  if (epIdx === -1) throw new Error('لم يتم العثور على الحلقة المطلوبة.');
  const episode = series.episodes[epIdx];
  const scIdx = episode.scenes.findIndex((s) => s.id === sceneId);
  if (scIdx === -1) throw new Error('لم يتم العثور على المشهد المطلوب.');
  const oldScene = episode.scenes[scIdx];

  const prompt = buildSceneRegeneratePrompt(series, episode, oldScene, instruction);
  const rawScene = await runClientAiJsonPrompt<Record<string, unknown>>({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
    temperature: 0.78,
    parseAndValidate: (payload) => {
      if (!payload || typeof payload !== 'object') {
        throw new Error('استجابة المشهد غير صالحة.');
      }
      return payload as Record<string, unknown>;
    },
  });

  const migrated = migrateSceneSchema(
    {
      ...oldScene,
      ...rawScene,
      id: oldScene.id,
      index: oldScene.index,
    },
    oldScene.index
  );
  migrated.factCheck = evaluateFactConfidenceHeuristic(
    migrated.narration,
    rawScene.factCheck && typeof rawScene.factCheck === 'object'
      ? (rawScene.factCheck as { status?: string; confidence?: number; flagReason?: string })
      : undefined
  );

  const nextScenes = [...episode.scenes];
  nextScenes[scIdx] = migrated;
  const nextEpisode = migrateEpisodeSchema(
    {
      ...episode,
      scenes: nextScenes,
      script: nextScenes.map((s) => s.narration).join('\n\n'),
      captions: buildCaptionsFromScenes(nextScenes),
      updatedAt: Date.now(),
    },
    series.id,
    epIdx,
    series.format
  );

  const nextSeries: Series = {
    ...series,
    episodes: series.episodes.map((ep, i) => (i === epIdx ? nextEpisode : ep)),
    updatedAt: Date.now(),
  };
  persistLocalStateAsync(nextSeries);
  return { series: migrateSeriesSchema(nextSeries), episode: nextEpisode, scene: migrated };
}

export async function generateLocalMissingAssets(
  series: Series,
  episodeId: string
): Promise<{ series: Series; episode: Episode; generatedCount: number }> {
  const epIdx = series.episodes.findIndex((e) => e.id === episodeId);
  if (epIdx === -1) throw new Error('لم يتم العثور على الحلقة المطلوبة.');
  const episode = series.episodes[epIdx];

  let generatedCount = 0;
  const nextScenes = [...episode.scenes];
  for (let i = 0; i < nextScenes.length; i++) {
    const sc = nextScenes[i];
    if (sc.visualAssetUrl) continue;

    let assetUrl = '';
    try {
      const svgRes = await runClientAiJsonPrompt<{ svg: string }>({
        systemInstruction:
          'أنت مخرج فني ورسام فيكتور SVG سينمائي. أنشئ مشهداً فنياً متعدد الطبقات (تدرجات إضاءة linearGradient/radialGradient، ظلال وعمق، وعناصر بصرية معبرة عن الموضوع) بدون أي نصوص برمجية أو script أو مراجع خارجية.',
        userPrompt: `صمّم لوحة مشهد فنية SVG عالية التباين (viewBox="0 0 800 450") تجسد المشهد التالي بصرياً: "${sc.visualPrompt || sc.narration.slice(0, 100)}".
المزاج البصري: ${sc.mood || 'curious'}.
استخدم ألوان الهوية بتناغم سينمائي: خلفية ${series.brandPreset.primaryColors.bg}، عمق ${series.brandPreset.primaryColors.surface}، إضاءة وتمييز ${series.brandPreset.primaryColors.accent}، وتفاصيل ذهبية ${series.brandPreset.secondaryColors.border}.
أرجع JSON فقط: { "svg": "<svg ...>...</svg>" }`,
        temperature: 0.72,
        parseAndValidate: (payload) => {
          const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<
            string,
            unknown
          >;
          if (typeof obj.svg !== 'string') throw new Error('missing svg');
          return { svg: obj.svg };
        },
      });
      assetUrl = sanitizeSvgToDataUrlClient(svgRes.svg) || '';
    } catch {
      assetUrl = '';
    }

    if (!assetUrl) {
      assetUrl = buildFallbackBrandedSvgClient(sc, series.brandPreset, i);
    }

    if (assetUrl) {
      nextScenes[i] = {
        ...sc,
        visualAssetUrl: assetUrl,
        visualType: 'svg',
      };
      generatedCount += 1;
    }
  }

  const nextEpisode: Episode = {
    ...episode,
    scenes: nextScenes,
    updatedAt: Date.now(),
  };
  const nextSeries: Series = {
    ...series,
    episodes: series.episodes.map((ep, i) => (i === epIdx ? nextEpisode : ep)),
    updatedAt: Date.now(),
  };
  persistLocalStateAsync(nextSeries);
  return { series: migrateSeriesSchema(nextSeries), episode: nextEpisode, generatedCount };
}
