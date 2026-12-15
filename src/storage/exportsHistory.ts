export interface ExportHistoryEntry {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  aspectRatio?: string;
  projectName: string;
  savedLocation?: string;
  createdAt: number;
}

const EXPORTS_HISTORY_KEY = 'quizforge_exports_history_v1';
const MAX_EXPORT_HISTORY_ENTRIES = 30;

export function loadExportsHistory(): ExportHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXPORTS_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ExportHistoryEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ExportHistoryEntry).id === 'string' &&
        typeof (item as ExportHistoryEntry).fileName === 'string'
    );
  } catch {
    return [];
  }
}

export function recordExportHistoryEntry(
  input: Omit<ExportHistoryEntry, 'id' | 'createdAt'>
): ExportHistoryEntry[] {
  const existing = loadExportsHistory();
  const nextEntry: ExportHistoryEntry = {
    id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fileName: input.fileName || 'quizforge-export',
    mimeType: input.mimeType || 'video/mp4',
    sizeBytes: Math.max(0, Number(input.sizeBytes) || 0),
    durationSec: typeof input.durationSec === 'number' ? input.durationSec : undefined,
    aspectRatio: input.aspectRatio,
    projectName: input.projectName || 'مشروع بدون عنوان',
    savedLocation: input.savedLocation,
    createdAt: Date.now(),
  };
  const next = [nextEntry, ...existing].slice(0, MAX_EXPORT_HISTORY_ENTRIES);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXPORTS_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function removeExportHistoryEntry(id: string): ExportHistoryEntry[] {
  const next = loadExportsHistory().filter((e) => e.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXPORTS_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function clearExportsHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(EXPORTS_HISTORY_KEY);
  } catch {
    // ignore
  }
}

export function formatExportSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${mb.toFixed(1)} MB`;
}
