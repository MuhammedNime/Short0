import { ProjectWorkspaceType } from '../types/quiz';
import { ProjectSummary, idbGet, idbSet } from './projectStore';

const CALENDAR_LOCAL_KEY = 'quizpro_publishing_calendar_v1';
const CALENDAR_IDB_KEY = 'quizpro_publishing_calendar_entries_v1';

export type CalendarItemStatus = 'draft' | 'ready' | 'scheduled' | 'published';
export type CalendarPlatform = 'youtube' | 'tiktok' | 'reels' | 'all';

export interface CalendarEntry {
  id: string;
  projectId: string;
  projectName: string;
  workspaceType?: ProjectWorkspaceType;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM
  status: CalendarItemStatus;
  platform: CalendarPlatform;
  youtubeVideoUrl?: string;
  notes?: string;
  updatedAt: number;
}

function mirrorCalendarToLocal(entries: CalendarEntry[]): void {
  try {
    window.localStorage.setItem(CALENDAR_LOCAL_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

export function loadCalendarEntriesSync(): CalendarEntry[] {
  try {
    const raw = window.localStorage.getItem(CALENDAR_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CalendarEntry[]) : [];
  } catch {
    return [];
  }
}

export async function loadCalendarEntriesAsync(): Promise<CalendarEntry[]> {
  try {
    const fromIdb = await idbGet<CalendarEntry[]>(CALENDAR_IDB_KEY);
    if (Array.isArray(fromIdb)) {
      mirrorCalendarToLocal(fromIdb);
      return fromIdb;
    }
  } catch {
    // fallback to localStorage
  }
  return loadCalendarEntriesSync();
}

async function persistCalendarEntries(entries: CalendarEntry[]): Promise<CalendarEntry[]> {
  const sorted = [...entries].sort((a, b) => {
    const dtA = `${a.scheduledDate}T${a.scheduledTime || '00:00'}`;
    const dtB = `${b.scheduledDate}T${b.scheduledTime || '00:00'}`;
    return dtA.localeCompare(dtB);
  });
  mirrorCalendarToLocal(sorted);
  try {
    await idbSet(CALENDAR_IDB_KEY, sorted);
  } catch {
    // ignore idb write error
  }
  return sorted;
}

export async function upsertCalendarEntryAsync(
  entry: Omit<CalendarEntry, 'id' | 'updatedAt'> & { id?: string }
): Promise<CalendarEntry[]> {
  const existing = await loadCalendarEntriesAsync();
  const now = Date.now();
  const targetId = entry.id || `cal-${entry.projectId}-${entry.scheduledDate}`;
  const idxById = existing.findIndex((e) => e.id === targetId);
  const idxByProject =
    idxById === -1 ? existing.findIndex((e) => e.projectId === entry.projectId) : idxById;

  const normalized: CalendarEntry = {
    id: idxByProject !== -1 ? existing[idxByProject].id : targetId,
    projectId: entry.projectId,
    projectName: entry.projectName.trim() || 'مشروع بدون عنوان',
    workspaceType: entry.workspaceType,
    scheduledDate: entry.scheduledDate,
    scheduledTime: entry.scheduledTime || '18:00',
    status: entry.status,
    platform: entry.platform || 'youtube',
    youtubeVideoUrl: entry.youtubeVideoUrl,
    notes: entry.notes,
    updatedAt: now,
  };

  const next = [...existing];
  if (idxByProject !== -1) {
    next[idxByProject] = normalized;
  } else {
    next.push(normalized);
  }
  return persistCalendarEntries(next);
}

export async function deleteCalendarEntryAsync(id: string): Promise<CalendarEntry[]> {
  const existing = await loadCalendarEntriesAsync();
  return persistCalendarEntries(existing.filter((e) => e.id !== id));
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type AutoScheduleCadence = 'daily' | 'every2days' | 'weekly';

export async function autoScheduleProjectsAsync(
  projects: ProjectSummary[],
  options: {
    startDate: string; // YYYY-MM-DD
    time: string; // HH:MM
    cadence: AutoScheduleCadence;
    platform: CalendarPlatform;
    onlyUnscheduled?: boolean;
  }
): Promise<{ entries: CalendarEntry[]; addedCount: number }> {
  const existing = await loadCalendarEntriesAsync();
  const scheduledIds = new Set(existing.map((e) => e.projectId));
  const candidates = options.onlyUnscheduled !== false
    ? projects.filter((p) => !scheduledIds.has(p.id))
    : projects;

  if (candidates.length === 0) {
    return { entries: existing, addedCount: 0 };
  }

  const [sy, sm, sd] = options.startDate.split('-').map(Number);
  const startObj = new Date(sy || 2026, (sm || 1) - 1, sd || 1);
  const stepDays = options.cadence === 'weekly' ? 7 : options.cadence === 'every2days' ? 2 : 1;

  // Avoid colliding with days that already have entries when possible
  const occupiedDates = new Set(existing.map((e) => e.scheduledDate));
  let dayOffset = 0;
  const next = [...existing];
  let addedCount = 0;

  for (const proj of candidates) {
    let candidateDateStr = '';
    for (let guard = 0; guard < 365; guard++) {
      const dt = new Date(startObj.getTime());
      dt.setDate(startObj.getDate() + dayOffset);
      const key = formatLocalDateKey(dt);
      dayOffset += stepDays;
      if (!occupiedDates.has(key)) {
        candidateDateStr = key;
        occupiedDates.add(key);
        break;
      }
    }
    if (!candidateDateStr) {
      const dt = new Date(startObj.getTime());
      dt.setDate(startObj.getDate() + dayOffset);
      candidateDateStr = formatLocalDateKey(dt);
      dayOffset += stepDays;
    }

    const existingIdx = next.findIndex((e) => e.projectId === proj.id);
    const entry: CalendarEntry = {
      id: existingIdx !== -1 ? next[existingIdx].id : `cal-${proj.id}`,
      projectId: proj.id,
      projectName: proj.name,
      workspaceType: proj.workspaceType,
      scheduledDate: candidateDateStr,
      scheduledTime: options.time || '18:00',
      status: 'ready',
      platform: options.platform || 'youtube',
      updatedAt: Date.now(),
    };
    if (existingIdx !== -1) {
      next[existingIdx] = entry;
    } else {
      next.push(entry);
    }
    addedCount += 1;
  }

  const saved = await persistCalendarEntries(next);
  return { entries: saved, addedCount };
}

export async function recordYouTubePublishToCalendarAsync(params: {
  projectId: string;
  projectName: string;
  workspaceType?: ProjectWorkspaceType;
  scheduledIso?: string;
  videoUrl?: string;
}): Promise<CalendarEntry[]> {
  const targetDate = params.scheduledIso ? new Date(params.scheduledIso) : new Date();
  const validDate = Number.isNaN(targetDate.getTime()) ? new Date() : targetDate;
  const dateStr = formatLocalDateKey(validDate);
  const timeStr = `${String(validDate.getHours()).padStart(2, '0')}:${String(
    validDate.getMinutes()
  ).padStart(2, '0')}`;
  const isFuture = Boolean(params.scheduledIso) && validDate.getTime() > Date.now() + 60_000;

  return upsertCalendarEntryAsync({
    projectId: params.projectId,
    projectName: params.projectName,
    workspaceType: params.workspaceType,
    scheduledDate: dateStr,
    scheduledTime: timeStr,
    status: isFuture ? 'scheduled' : 'published',
    platform: 'youtube',
    youtubeVideoUrl: params.videoUrl,
  });
}
