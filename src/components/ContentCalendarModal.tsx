import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileEdit,
  FolderOpen,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AutoScheduleCadence,
  CalendarEntry,
  CalendarItemStatus,
  CalendarPlatform,
  autoScheduleProjectsAsync,
  deleteCalendarEntryAsync,
  formatLocalDateKey,
  loadCalendarEntriesAsync,
  upsertCalendarEntryAsync,
} from '../storage/calendarStore';
import { ProjectSummary, listProjectsFromStore } from '../storage/projectStore';
import { WORKSPACE_TYPES } from '../types/quiz';

interface ContentCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeProjectId: string;
  onOpenProject: (projectId: string) => void;
}

const WEEKDAYS_AR = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const STATUS_META: Record<
  CalendarItemStatus,
  { label: string; className: string; Icon: React.FC<{ className?: string }> }
> = {
  draft: {
    label: 'مسودة',
    className: 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)]',
    Icon: FileEdit,
  },
  ready: {
    label: 'جاهز',
    className: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
    Icon: Clock,
  },
  scheduled: {
    label: 'مجدول',
    className: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    Icon: CalendarClock,
  },
  published: {
    label: 'تم النشر',
    className: 'bg-[#00B050]/18 border-[#00B050]/50 text-[#6ee7b7]',
    Icon: CheckCircle2,
  },
};

const PLATFORM_LABELS: Record<CalendarPlatform, string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  reels: 'Reels',
  all: 'كل المنصات',
};

export const ContentCalendarModal: React.FC<ContentCalendarModalProps> = ({
  isOpen,
  onClose,
  activeProjectId,
  onOpenProject,
}) => {
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDateKey(new Date()));

  // Add / assign form state
  const [pickProjectId, setPickProjectId] = useState('');
  const [pickTime, setPickTime] = useState('18:00');
  const [pickStatus, setPickStatus] = useState<CalendarItemStatus>('ready');
  const [pickPlatform, setPickPlatform] = useState<CalendarPlatform>('youtube');
  const [pickNotes, setPickNotes] = useState('');

  // Auto-distribute bar state
  const [showAutoBar, setShowAutoBar] = useState(false);
  const [cadence, setCadence] = useState<AutoScheduleCadence>('daily');
  const [autoTime, setAutoTime] = useState('18:00');
  const [autoPlatform, setAutoPlatform] = useState<CalendarPlatform>('youtube');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setNotice('');
    void Promise.all([loadCalendarEntriesAsync(), listProjectsFromStore()]).then(
      ([calList, projList]) => {
        setEntries(calList);
        setProjects(projList);
        if (!pickProjectId && projList.length > 0) {
          setPickProjectId(activeProjectId || projList[0].id);
        }
      }
    );
  }, [isOpen, activeProjectId]);

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const todayKey = formatLocalDateKey(new Date());

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Saturday = 0 in Arabic week (JS getDay(): Sun=0..Sat=6 -> (d + 1) % 7 makes Sat=0)
    const leadingBlanks = (firstOfMonth.getDay() + 1) % 7;
    const cells: Array<{ dateKey: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ dateKey: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateKey: key, dayNum: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateKey: null, dayNum: null });
    }
    return cells;
  }, [year, month]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const entry of entries) {
      const list = map.get(entry.scheduledDate) || [];
      list.push(entry);
      map.set(entry.scheduledDate, list);
    }
    return map;
  }, [entries]);

  const selectedDayEntries = entriesByDate.get(selectedDate) || [];

  const counts = useMemo(() => {
    return {
      total: entries.length,
      ready: entries.filter((e) => e.status === 'ready').length,
      scheduled: entries.filter((e) => e.status === 'scheduled').length,
      published: entries.filter((e) => e.status === 'published').length,
    };
  }, [entries]);

  if (!isOpen) return null;

  const handleAssignProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProj = projects.find((p) => p.id === pickProjectId);
    if (!targetProj) return;
    const next = await upsertCalendarEntryAsync({
      projectId: targetProj.id,
      projectName: targetProj.name,
      workspaceType: targetProj.workspaceType,
      scheduledDate: selectedDate,
      scheduledTime: pickTime,
      status: pickStatus,
      platform: pickPlatform,
      notes: pickNotes.trim() || undefined,
    });
    setEntries(next);
    setPickNotes('');
    setNotice(`تمت جدولة «${targetProj.name}» ليوم ${selectedDate} ✓`);
  };

  const handleAutoSchedule = async () => {
    const res = await autoScheduleProjectsAsync(projects, {
      startDate: selectedDate,
      time: autoTime,
      cadence,
      platform: autoPlatform,
      onlyUnscheduled: true,
    });
    setEntries(res.entries);
    setShowAutoBar(false);
    setNotice(
      res.addedCount > 0
        ? `تم توزيع ${res.addedCount} مشروعاً غير مجدول على التقويم تلقائياً ✓`
        : 'جميع مشاريعك مضافة بالفعل إلى التقويم.'
    );
  };

  const handleChangeEntryStatus = async (entry: CalendarEntry, status: CalendarItemStatus) => {
    const next = await upsertCalendarEntryAsync({
      ...entry,
      status,
    });
    setEntries(next);
  };

  const handleDeleteEntry = async (id: string) => {
    const next = await deleteCalendarEntryAsync(id);
    setEntries(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2.5 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--pline)] text-[var(--ptxt)] shadow-2xl overflow-hidden">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[var(--pline)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-5 h-5 text-[#00B050] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                تقويم النشر وجدولة الحلقات
              </h2>
              <p className="text-[11px] text-[var(--pmuted)] font-mono-nums truncate">
                الإجمالي {counts.total} · جاهز {counts.ready} · مجدول {counts.scheduled} · منشور{' '}
                {counts.published}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAutoBar((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>توزيع تلقائي للحلقات</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 rounded-lg border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auto-Distribute Panel */}
        {showAutoBar && (
          <div className="px-4 py-3 bg-[var(--surface)] border-b border-[var(--pline)] flex flex-wrap items-end gap-2.5 shrink-0">
            <label className="flex flex-col gap-1 text-[11px]">
              <span className="font-bold text-[var(--pmuted)]">يبدأ من يوم:</span>
              <span className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] font-mono-nums text-xs">
                {selectedDate}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-[11px]">
              <span className="font-bold text-[var(--pmuted)]">وتيرة النشر:</span>
              <select
                value={cadence}
                onChange={(e) => setCadence(e.target.value as AutoScheduleCadence)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
              >
                <option value="daily">فيديو كل يوم</option>
                <option value="every2days">فيديو كل يومين</option>
                <option value="weekly">فيديو كل أسبوع</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px]">
              <span className="font-bold text-[var(--pmuted)]">ساعة النشر:</span>
              <input
                type="time"
                value={autoTime}
                onChange={(e) => setAutoTime(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs font-mono-nums"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px]">
              <span className="font-bold text-[var(--pmuted)]">المنصة:</span>
              <select
                value={autoPlatform}
                onChange={(e) => setAutoPlatform(e.target.value as CalendarPlatform)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
              >
                <option value="youtube">YouTube Shorts</option>
                <option value="tiktok">TikTok</option>
                <option value="reels">Instagram Reels</option>
                <option value="all">جميع المنصات</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => void handleAutoSchedule()}
              className="px-3.5 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              توزيع المشاريع غير المجدولة الآن
            </button>
          </div>
        )}

        {notice && (
          <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl bg-[#00B050]/12 border border-[#00B050]/45 text-xs font-semibold text-[#00B050] dark:text-[#6ee7b7] shrink-0">
            {notice}
          </div>
        )}

        {/* Two-column Calendar + Day Editor */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
          {/* Monthly Grid */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCursorDate(new Date(year, month - 1, 1))}
                  aria-label="الشهر السابق"
                  className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <h3 className="text-sm font-extrabold font-mono-nums min-w-[120px] text-center">
                  {MONTHS_AR[month]} {year}
                </h3>
                <button
                  type="button"
                  onClick={() => setCursorDate(new Date(year, month + 1, 1))}
                  aria-label="الشهر التالي"
                  className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCursorDate(now);
                  setSelectedDate(formatLocalDateKey(now));
                }}
                className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold cursor-pointer"
              >
                اليوم
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10.5px] font-bold text-[var(--pmuted)]">
              {WEEKDAYS_AR.map((wd) => (
                <div key={wd} className="py-1 truncate">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell.dateKey || !cell.dayNum) {
                  return (
                    <div
                      key={`blank-${idx}`}
                      className="min-h-[72px] rounded-lg bg-[var(--surface)]/30 border border-transparent"
                    />
                  );
                }
                const dayList = entriesByDate.get(cell.dateKey) || [];
                const isSelected = cell.dateKey === selectedDate;
                const isToday = cell.dateKey === todayKey;

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateKey!)}
                    className={`min-h-[76px] sm:min-h-[88px] p-1.5 rounded-lg border text-right flex flex-col gap-1 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#00B050]/12 border-[#00B050]'
                        : isToday
                          ? 'bg-[var(--surface)] border-[var(--gold)]/65'
                          : 'bg-[var(--surface)]/75 border-[var(--pline)] hover:border-[var(--gold)]/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`text-[11px] font-mono-nums font-extrabold ${
                          isToday ? 'text-[var(--gold)]' : 'text-[var(--ptxt)]'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {dayList.length > 0 && (
                        <span className="text-[9.5px] font-mono-nums text-[var(--pmuted)]">
                          {dayList.length}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5 w-full overflow-hidden">
                      {dayList.slice(0, 2).map((item) => {
                        const meta = STATUS_META[item.status];
                        return (
                          <div
                            key={item.id}
                            className={`px-1 py-0.5 rounded border text-[9.5px] font-semibold truncate flex items-center gap-1 ${meta.className}`}
                          >
                            <meta.Icon className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{item.projectName}</span>
                          </div>
                        );
                      })}
                      {dayList.length > 2 && (
                        <span className="text-[9px] text-[var(--pmuted)] font-mono-nums">
                          +{dayList.length - 2} أخرى
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Drawer / Form */}
          <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] h-fit">
            <div className="flex items-center justify-between border-b border-[var(--pline)] pb-2">
              <h3 className="text-xs sm:text-sm font-extrabold">
                مهام يوم <span className="font-mono-nums text-[var(--gold)]">{selectedDate}</span>
              </h3>
              <span className="text-[11px] font-mono-nums text-[var(--pmuted)]">
                {selectedDayEntries.length} حلقة
              </span>
            </div>

            {selectedDayEntries.length === 0 ? (
              <p className="text-xs text-[var(--pmuted)] py-2 leading-relaxed">
                لا توجد حلقات مجدولة في هذا اليوم بعد. أضف مشروعاً من القائمة أدناه أو استخدم
                التوزيع التلقائي.
              </p>
            ) : (
              <div className="flex flex-col gap-2 max-h-[260px] overflow-y-auto">
                {selectedDayEntries.map((item) => {
                  const meta = STATUS_META[item.status];
                  const wsLabel =
                    WORKSPACE_TYPES.find((w) => w.id === item.workspaceType)?.shortLabel || 'كويز';
                  return (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                            {item.projectName}
                          </p>
                          <p className="text-[10.5px] text-[var(--pmuted)] font-mono-nums">
                            {item.scheduledTime} · {PLATFORM_LABELS[item.platform]} · {wsLabel}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(item.id)}
                          aria-label="إزالة من التقويم"
                          className="p-1 text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {item.notes && (
                        <p className="text-[11px] text-[var(--pmuted)]">{item.notes}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--pline)]/70">
                        <select
                          value={item.status}
                          onChange={(e) =>
                            void handleChangeEntryStatus(item, e.target.value as CalendarItemStatus)
                          }
                          aria-label="حالة النشر"
                          className={`px-2 py-1 rounded border text-[10.5px] font-bold cursor-pointer ${meta.className}`}
                        >
                          <option value="draft">مسودة</option>
                          <option value="ready">جاهز للتصدير</option>
                          <option value="scheduled">مجدول</option>
                          <option value="published">تم النشر</option>
                        </select>

                        <div className="flex items-center gap-1">
                          {item.youtubeVideoUrl && (
                            <a
                              href={item.youtubeVideoUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded bg-[var(--surface)] border border-[var(--pline)] text-rose-400 hover:border-rose-400"
                              title="فتح الفيديو على يوتيوب"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onOpenProject(item.projectId);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#00B050] hover:bg-[#00c85b] text-white text-[10.5px] font-bold cursor-pointer"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>فتح</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add Project to Selected Day */}
            <form
              onSubmit={(e) => void handleAssignProject(e)}
              className="pt-2.5 border-t border-[var(--pline)] space-y-2"
            >
              <span className="block text-[11px] font-extrabold text-[var(--gold)]">
                إضافة مشروع لهذا اليوم
              </span>

              <select
                value={pickProjectId}
                onChange={(e) => setPickProjectId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
              >
                {projects.length === 0 ? (
                  <option value="">لا توجد مشاريع محفوظة</option>
                ) : (
                  projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slideCount} مشهد)
                    </option>
                  ))
                )}
              </select>

              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="time"
                  value={pickTime}
                  onChange={(e) => setPickTime(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] font-mono-nums"
                />
                <select
                  value={pickPlatform}
                  onChange={(e) => setPickPlatform(e.target.value as CalendarPlatform)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px]"
                >
                  <option value="youtube">YouTube</option>
                  <option value="tiktok">TikTok</option>
                  <option value="reels">Reels</option>
                  <option value="all">الكل</option>
                </select>
                <select
                  value={pickStatus}
                  onChange={(e) => setPickStatus(e.target.value as CalendarItemStatus)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px]"
                >
                  <option value="ready">جاهز</option>
                  <option value="draft">مسودة</option>
                  <option value="scheduled">مجدول</option>
                  <option value="published">منشور</option>
                </select>
              </div>

              <input
                type="text"
                value={pickNotes}
                onChange={(e) => setPickNotes(e.target.value)}
                placeholder="ملاحظة قصيرة (اختياري)..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs"
              />

              <button
                type="submit"
                disabled={!pickProjectId}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>جدولة في {selectedDate}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
