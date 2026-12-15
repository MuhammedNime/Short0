import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSeriesJobRequest } from '../services/seriesClient';
import { isLocalSeriesOrJobId } from '../services/clientSeriesRunner';
import type { CreateSeriesRequest } from '../types/series';

const SAMPLE_REQ: CreateSeriesRequest = {
  topic: 'أسرار الفلك للمبتدئين',
  stylePreset: 'documentary',
  language: 'ar',
  audience: 'general',
  targetDurationSec: 60,
  episodeCount: 5,
  initialBatchCount: 3,
  scenesPerEpisode: 8,
  format: '16:9',
};

describe('seriesClient HTML/APK fallback handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('never throws raw JSON doctype error when backend returns HTML fallback page', async () => {
    const htmlFetch = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html><head><title>App</title></head><body></body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    vi.stubGlobal('fetch', htmlFetch);

    try {
      const result = await createSeriesJobRequest(SAMPLE_REQ);
      expect(isLocalSeriesOrJobId(result.series.id)).toBe(true);
      expect(isLocalSeriesOrJobId(result.job.id)).toBe(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).not.toContain("Unexpected token '<'");
      expect(message).not.toContain('is not valid JSON');
      expect(message).toContain('خادم توليد السلاسل');
    }
  });

  it('identifies local client series and job IDs accurately', () => {
    expect(isLocalSeriesOrJobId('local-series-123-abc')).toBe(true);
    expect(isLocalSeriesOrJobId('local-job-456-xyz')).toBe(true);
    expect(isLocalSeriesOrJobId('series-123')).toBe(false);
  });
});
