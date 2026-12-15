import {
  AppendEpisodesRequest,
  CreateSeriesRequest,
  Episode,
  GenerationJob,
  Scene,
  Series,
} from '../types/series';
import { migrateSeriesSchema } from '../series/migrations';
import {
  hasEmbeddedClientAiKeys,
  isNativeApkRuntime,
  isStaticPagesRuntime,
} from './aiClient';
import {
  appendLocalEpisodesJob,
  createLocalSeriesJob,
  generateLocalMissingAssets,
  getLocalSeriesJobStatus,
  getLocalSeriesSnapshot,
  hasLocalJob,
  hasLocalSeries,
  isLocalSeriesOrJobId,
  regenerateLocalEpisode,
  regenerateLocalScene,
} from './clientSeriesRunner';

const ENV_MAP = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const BUILD_API_BASE = (ENV_MAP.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');

function apiUrl(path: string): string {
  return BUILD_API_BASE ? `${BUILD_API_BASE}${path}` : path;
}

class SeriesHtmlOrMissingBackendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeriesHtmlOrMissingBackendError';
  }
}

function shouldUseDirectLocalSeriesEngine(): boolean {
  return (isNativeApkRuntime() || isStaticPagesRuntime()) && !BUILD_API_BASE;
}

function canFallbackToLocalSeriesEngine(err: unknown): boolean {
  return err instanceof SeriesHtmlOrMissingBackendError && hasEmbeddedClientAiKeys();
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  const trimmed = text.trim();
  const isHtml =
    trimmed.startsWith('<') ||
    /<!doctype\s+html|<html/i.test(trimmed.slice(0, 200));

  if (isHtml) {
    throw new SeriesHtmlOrMissingBackendError(
      'الخادم الخلفي غير متاح على هذا المسار حالياً (أعاد صفحة HTML بدلاً من JSON).'
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (res.status === 404 || res.status === 405) {
      throw new SeriesHtmlOrMissingBackendError('نقطة اتصال السلاسل غير متوفرة على هذا الخادم.');
    }
    throw new Error(
      res.ok
        ? 'استجابة غير صالحة من الخادم.'
        : `تعذر الاتصال بخادم السلاسل (رمز ${res.status}).`
    );
  }
}

function formatBackendUnavailableError(err: unknown): Error {
  if (err instanceof SeriesHtmlOrMissingBackendError) {
    return new Error(
      'خادم توليد السلاسل غير متصل على هذا المسار. لتشغيل السلاسل داخل التطبيق (APK)، أضف GEMINI_API_KEY أو GROQ_API_KEY في GitHub Secrets ثم أعد البناء.'
    );
  }
  return err instanceof Error ? err : new Error('تعذر الاتصال بخادم توليد السلاسل.');
}

export async function createSeriesJobRequest(
  input: CreateSeriesRequest
): Promise<{ series: Series; job: GenerationJob }> {
  if (shouldUseDirectLocalSeriesEngine()) {
    return createLocalSeriesJob(input);
  }

  try {
    const res = await fetch(apiUrl('/api/series'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await parseJsonSafe<{ series?: Series; job?: GenerationJob; error?: string }>(res);
    if (!res.ok || !data.series || !data.job) {
      throw new Error(data.error || 'تعذر بدء إنشاء السلسلة على الخادم.');
    }
    return {
      series: migrateSeriesSchema(data.series),
      job: data.job,
    };
  } catch (err) {
    if (canFallbackToLocalSeriesEngine(err) || (err instanceof TypeError && hasEmbeddedClientAiKeys())) {
      return createLocalSeriesJob(input);
    }
    throw formatBackendUnavailableError(err);
  }
}

export async function appendEpisodesRequest(
  series: Series,
  params: AppendEpisodesRequest
): Promise<{ series: Series; job: GenerationJob }> {
  if (
    shouldUseDirectLocalSeriesEngine() ||
    isLocalSeriesOrJobId(series.id) ||
    hasLocalSeries(series.id)
  ) {
    return appendLocalEpisodesJob(series, params);
  }

  try {
    const res = await fetch(
      apiUrl(`/api/series/${encodeURIComponent(series.id)}/episodes/append`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          seriesSnapshot: series,
        }),
      }
    );
    const data = await parseJsonSafe<{ series?: Series; job?: GenerationJob; error?: string }>(res);
    if (!res.ok || !data.series || !data.job) {
      throw new Error(data.error || 'تعذر توليد الحلقات الإضافية.');
    }
    return {
      series: migrateSeriesSchema(data.series),
      job: data.job,
    };
  } catch (err) {
    if (canFallbackToLocalSeriesEngine(err) || (err instanceof TypeError && hasEmbeddedClientAiKeys())) {
      return appendLocalEpisodesJob(series, params);
    }
    throw formatBackendUnavailableError(err);
  }
}

export async function fetchSeriesJobStatus(
  jobId: string
): Promise<{ job: GenerationJob; series?: Series }> {
  if (isLocalSeriesOrJobId(jobId) || hasLocalJob(jobId)) {
    const local = await getLocalSeriesJobStatus(jobId);
    if (local) return local;
  }

  if (shouldUseDirectLocalSeriesEngine()) {
    const local = await getLocalSeriesJobStatus(jobId);
    if (local) return local;
    throw new Error('لم يتم العثور على مهمة التوليد المحلية.');
  }

  try {
    const res = await fetch(apiUrl(`/api/series/jobs/${encodeURIComponent(jobId)}`));
    const data = await parseJsonSafe<{ job?: GenerationJob; series?: Series; error?: string }>(res);
    if (!res.ok || !data.job) {
      throw new Error(data.error || 'تعذر جلب حالة التوليد.');
    }
    return {
      job: data.job,
      series: data.series ? migrateSeriesSchema(data.series) : undefined,
    };
  } catch (err) {
    const local = await getLocalSeriesJobStatus(jobId);
    if (local) return local;
    throw formatBackendUnavailableError(err);
  }
}

export async function fetchSeriesFromServer(seriesId: string): Promise<Series | null> {
  if (isLocalSeriesOrJobId(seriesId) || hasLocalSeries(seriesId) || shouldUseDirectLocalSeriesEngine()) {
    return getLocalSeriesSnapshot(seriesId);
  }

  try {
    const res = await fetch(apiUrl(`/api/series/${encodeURIComponent(seriesId)}`));
    if (res.status === 404) return null;
    const data = await parseJsonSafe<{ series?: Series; error?: string }>(res);
    if (!res.ok || !data.series) return null;
    return migrateSeriesSchema(data.series);
  } catch {
    return getLocalSeriesSnapshot(seriesId);
  }
}

export async function regenerateEpisodeRequest(
  series: Series,
  episodeId: string
): Promise<{ series: Series; job: GenerationJob }> {
  if (
    shouldUseDirectLocalSeriesEngine() ||
    isLocalSeriesOrJobId(series.id) ||
    hasLocalSeries(series.id)
  ) {
    return regenerateLocalEpisode(series, episodeId);
  }

  try {
    const res = await fetch(
      apiUrl(
        `/api/series/${encodeURIComponent(series.id)}/episodes/${encodeURIComponent(episodeId)}/regenerate`
      ),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesSnapshot: series }),
      }
    );
    const data = await parseJsonSafe<{ series?: Series; job?: GenerationJob; error?: string }>(res);
    if (!res.ok || !data.series || !data.job) {
      throw new Error(data.error || 'تعذر إعادة توليد الحلقة.');
    }
    return {
      series: migrateSeriesSchema(data.series),
      job: data.job,
    };
  } catch (err) {
    if (canFallbackToLocalSeriesEngine(err) || (err instanceof TypeError && hasEmbeddedClientAiKeys())) {
      return regenerateLocalEpisode(series, episodeId);
    }
    throw formatBackendUnavailableError(err);
  }
}

export async function regenerateSceneRequest(
  series: Series,
  episodeId: string,
  sceneId: string,
  instruction?: string
): Promise<{ series: Series; episode: Episode; scene: Scene }> {
  if (
    shouldUseDirectLocalSeriesEngine() ||
    isLocalSeriesOrJobId(series.id) ||
    hasLocalSeries(series.id)
  ) {
    return regenerateLocalScene(series, episodeId, sceneId, instruction);
  }

  try {
    const res = await fetch(
      apiUrl(
        `/api/series/${encodeURIComponent(series.id)}/episodes/${encodeURIComponent(episodeId)}/scenes/${encodeURIComponent(sceneId)}/regenerate`
      ),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, seriesSnapshot: series }),
      }
    );
    const data = await parseJsonSafe<{
      series?: Series;
      episode?: Episode;
      scene?: Scene;
      error?: string;
    }>(res);
    if (!res.ok || !data.series || !data.episode || !data.scene) {
      throw new Error(data.error || 'تعذر إعادة توليد المشهد.');
    }
    return {
      series: migrateSeriesSchema(data.series),
      episode: data.episode,
      scene: data.scene,
    };
  } catch (err) {
    if (canFallbackToLocalSeriesEngine(err) || (err instanceof TypeError && hasEmbeddedClientAiKeys())) {
      return regenerateLocalScene(series, episodeId, sceneId, instruction);
    }
    throw formatBackendUnavailableError(err);
  }
}

export async function generateMissingEpisodeAssetsRequest(
  series: Series,
  episodeId: string
): Promise<{ series: Series; episode: Episode; generatedCount: number }> {
  if (
    shouldUseDirectLocalSeriesEngine() ||
    isLocalSeriesOrJobId(series.id) ||
    hasLocalSeries(series.id)
  ) {
    return generateLocalMissingAssets(series, episodeId);
  }

  try {
    const res = await fetch(
      apiUrl(
        `/api/series/${encodeURIComponent(series.id)}/episodes/${encodeURIComponent(episodeId)}/assets`
      ),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesSnapshot: series }),
      }
    );
    const data = await parseJsonSafe<{
      series?: Series;
      episode?: Episode;
      generatedCount?: number;
      error?: string;
    }>(res);
    if (!res.ok || !data.series || !data.episode) {
      throw new Error(data.error || 'تعذر توليد الأصول البصرية المفقودة.');
    }
    return {
      series: migrateSeriesSchema(data.series),
      episode: data.episode,
      generatedCount: Number(data.generatedCount || 0),
    };
  } catch (err) {
    if (canFallbackToLocalSeriesEngine(err) || (err instanceof TypeError && hasEmbeddedClientAiKeys())) {
      return generateLocalMissingAssets(series, episodeId);
    }
    throw formatBackendUnavailableError(err);
  }
}
