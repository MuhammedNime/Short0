import {
  InstalledAppVersionInfo,
  getInstalledAppVersionInfo,
} from './nativeDownload';

const GITHUB_RELEASES_LATEST_API =
  'https://api.github.com/repos/MuhammedNime/Short0/releases/latest';
const GITHUB_RELEASES_PAGE_URL = 'https://github.com/MuhammedNime/Short0/releases';

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubLatestReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export interface AppUpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  versionInfo: InstalledAppVersionInfo;
  apkUrl: string | null;
  apkSizeBytes?: number;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string;
  error?: string;
}

function parseVersionParts(raw: string): number[] {
  const cleaned = (raw || '')
    .trim()
    .replace(/^v/i, '')
    .replace(/[^\d.]+/g, '.')
    .split('.')
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10))
    .filter((n) => Number.isFinite(n));
  return cleaned.length > 0 ? cleaned : [1, 0, 0];
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function extractVersionFromRelease(payload: GitHubLatestReleasePayload): string {
  const tag = (payload.tag_name || '').trim();
  const title = (payload.name || '').trim();
  const tagMatch = tag.match(/(\d+(?:\.\d+)+)/);
  if (tagMatch?.[1]) return tagMatch[1];
  const titleMatch = title.match(/(\d+(?:\.\d+)+)/);
  if (titleMatch?.[1]) return titleMatch[1];
  return tag || title || '1.0.0';
}

export async function checkLatestAppUpdate(): Promise<AppUpdateCheckResult> {
  const versionInfo = getInstalledAppVersionInfo();
  const currentVersion = versionInfo.versionName;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(GITHUB_RELEASES_LATEST_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        versionInfo,
        apkUrl: null,
        releaseUrl: GITHUB_RELEASES_PAGE_URL,
        releaseNotes: '',
        error:
          res.status === 404
            ? 'لا يوجد إصدار منشور بعد على GitHub Releases.'
            : `تعذر التحقق من التحديثات (HTTP ${res.status}).`,
      };
    }

    const payload = (await res.json()) as GitHubLatestReleasePayload;
    const latestVersion = extractVersionFromRelease(payload);
    const assets = Array.isArray(payload.assets) ? payload.assets : [];
    const preferredApk =
      assets.find((a) => /quizforge-pro.*-release\.apk$/i.test(a.name || '')) ??
      assets.find((a) => /quizforge-pro-release\.apk$/i.test(a.name || '')) ??
      assets.find((a) => /release.*\.apk$/i.test(a.name || '')) ??
      assets.find((a) => /\.apk$/i.test(a.name || ''));

    const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;

    return {
      hasUpdate,
      currentVersion,
      latestVersion,
      versionInfo,
      apkUrl: preferredApk?.browser_download_url ?? null,
      apkSizeBytes: preferredApk?.size,
      releaseUrl: payload.html_url || GITHUB_RELEASES_PAGE_URL,
      releaseNotes: (payload.body || '').trim(),
      publishedAt: payload.published_at,
    };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      versionInfo,
      apkUrl: null,
      releaseUrl: GITHUB_RELEASES_PAGE_URL,
      releaseNotes: '',
      error: aborted
        ? 'انتهت مهلة الاتصال بخادم التحديثات. تحقق من الإنترنت وحاول مجدداً.'
        : 'تعذر الاتصال بخادم التحديثات حالياً.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
