import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  CheckSquare,
  Clapperboard,
  Copy,
  Film,
  Flame,
  FolderOpen,
  Gamepad2,
  Grid2x2,
  HelpCircle,
  Layers,
  LayoutGrid,
  Loader2,
  Moon,
  Plus,
  Search,
  Smartphone,
  Smile,
  Swords,
  Trash2,
} from 'lucide-react';
import { MobileToolsModal } from './MobileToolsModal';
import {
  ProjectSummary,
  deepCloneProject,
  deleteProjectFromStore,
  listProjectsFromStore,
  loadProjectByIdReadOnly,
  loadProjectFromStore,
  saveProjectToStore,
} from '../storage/projectStore';
import {
  deleteSeriesFromStore,
  listSeriesFromStore,
  saveSeriesToStore,
} from '../storage/seriesStore';
import {
  ProjectWorkspaceType,
  SlideType,
  VIRAL_GAME_OPTIONS,
  WORKSPACE_TYPES,
  createUniqueId,
  createWorkspaceProject,
} from '../types/quiz';
import { Series } from '../types/series';
import { triggerHaptic } from '../utils/haptics';

interface StudioHomeHubProps {
  onNavigate: (path: string) => void;
}

function getWorkspaceIcon(id: ProjectWorkspaceType): React.FC<{ className?: string }> {
  switch (id) {
    case 'quiz4':
      return LayoutGrid;
    case 'viralTrends':
      return Flame;
    case 'quiz3':
      return Grid2x2;
    case 'trueFalse':
      return CheckSquare;
    case 'clues':
      return HelpCircle;
    case 'versus':
      return Swords;
    case 'math':
      return Calculator;
    case 'reminder':
      return Moon;
    case 'stickman':
      return Smile;
    case 'narrative':
      return Clapperboard;
  }
}

function formatShortDate(ts?: number): string {
  if (!ts) return 'مسودة';
  try {
    return new Date(ts).toLocaleDateString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'محفوظ';
  }
}

export const StudioHomeHub: React.FC<StudioHomeHubProps> = ({ onNavigate }) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [savedSeries, setSavedSeries] = useState<Series[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [workspaceFilter, setWorkspaceFilter] = useState<ProjectWorkspaceType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [seriesSearchQuery, setSeriesSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteSeriesId, setConfirmDeleteSeriesId] = useState<string | null>(null);
  const [isMobileToolsOpen, setIsMobileToolsOpen] = useState(false);

  const loadHub = useCallback(async () => {
    setLoading(true);
    try {
      const [list, current, seriesList] = await Promise.all([
        listProjectsFromStore(),
        loadProjectFromStore().catch(() => null),
        listSeriesFromStore().catch(() => [] as Series[]),
      ]);
      setProjects(list);
      setSavedSeries(seriesList);
      if (current) {
        setActiveProject(
          list.find((p) => p.id === current.id) ?? {
            id: current.id,
            name: current.name,
            workspaceType: current.workspaceType ?? 'quiz4',
            primarySlideType: current.primaryGameType ?? current.slides[0]?.slideType,
            slideCount: current.slides.length,
            aspectRatio: current.template.aspectRatio,
            updatedAt: current.updatedAt || Date.now(),
          }
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const countsByWorkspace = useMemo(() => {
    const counts: Record<ProjectWorkspaceType, number> = {
      quiz4: 0,
      viralTrends: 0,
      quiz3: 0,
      trueFalse: 0,
      clues: 0,
      versus: 0,
      math: 0,
      reminder: 0,
      stickman: 0,
      narrative: 0,
    };
    for (const p of projects) {
      const ws = p.workspaceType ?? 'quiz4';
      counts[ws] = (counts[ws] ?? 0) + 1;
    }
    return counts;
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (workspaceFilter !== 'all' && (p.workspaceType ?? 'quiz4') !== workspaceFilter) {
        return false;
      }
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, workspaceFilter, searchQuery]);

  const handleCreateIsolatedProject = async (
    wsType: ProjectWorkspaceType,
    gameSlideType?: SlideType
  ) => {
    const key = gameSlideType ? `${wsType}:${gameSlideType}` : wsType;
    if (creatingKey) return;
    setCreatingKey(key);
    triggerHaptic('medium');
    try {
      const meta = WORKSPACE_TYPES.find((w) => w.id === wsType) ?? WORKSPACE_TYPES[0];
      const gameMeta = gameSlideType
        ? VIRAL_GAME_OPTIONS.find((g) => g.id === gameSlideType)
        : undefined;
      const count = gameSlideType
        ? projects.filter(
            (p) => (p.workspaceType ?? 'quiz4') === 'viralTrends' && p.primarySlideType === gameSlideType
          ).length
        : projects.filter((p) => (p.workspaceType ?? 'quiz4') === wsType).length;

      const baseLabel = gameMeta?.projectTitle || meta.shortLabel;
      const fresh = createWorkspaceProject(
        wsType,
        count > 0 ? `${baseLabel} ${count + 1}` : baseLabel,
        wsType !== 'viralTrends',
        gameSlideType
      );
      await saveProjectToStore(fresh, { setAsActive: true });
      onNavigate(`/advanced/${encodeURIComponent(fresh.id)}`);
    } finally {
      setCreatingKey(null);
    }
  };

  const handleDuplicateProject = async (id: string) => {
    triggerHaptic('light');
    const source = await loadProjectByIdReadOnly(id);
    if (!source) return;
    const cloned = deepCloneProject(source, {
      newId: createUniqueId('proj'),
      newName: `${source.name} (نسخة)`,
      freshSlideIds: true,
    });
    await saveProjectToStore(cloned, { setAsActive: false });
    const list = await listProjectsFromStore();
    setProjects(list);
  };

  const handleDeleteProject = async (id: string) => {
    if (projects.length <= 1) return;
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    triggerHaptic('medium');
    setConfirmDeleteId(null);
    const next = await deleteProjectFromStore(id);
    setProjects(next);
    if (activeProject?.id === id) {
      setActiveProject(next[0] ?? null);
    }
  };

  const filteredSeries = useMemo(() => {
    const q = seriesSearchQuery.trim().toLowerCase();
    if (!q) return savedSeries;
    return savedSeries.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.topic || '').toLowerCase().includes(q)
    );
  }, [savedSeries, seriesSearchQuery]);

  const handleDuplicateSeries = async (source: Series) => {
    triggerHaptic('light');
    const newId = createUniqueId('series');
    const cloned: Series = {
      ...source,
      id: newId,
      name: `${source.name} (نسخة)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      episodes: source.episodes.map((ep) => ({
        ...ep,
        id: createUniqueId('ep'),
        seriesId: newId,
        projectRef: undefined,
        scenes: ep.scenes.map((sc) => ({
          ...sc,
          id: createUniqueId('sc'),
        })),
      })),
    };
    const next = await saveSeriesToStore(cloned);
    setSavedSeries(next);
  };

  const handleDeleteSeries = async (id: string) => {
    if (confirmDeleteSeriesId !== id) {
      setConfirmDeleteSeriesId(id);
      return;
    }
    triggerHaptic('medium');
    setConfirmDeleteSeriesId(null);
    const next = await deleteSeriesFromStore(id);
    setSavedSeries(next);
  };

  const quizWorkspaces = WORKSPACE_TYPES.filter(
    (w) => w.id !== 'viralTrends' && w.group === 'quiz'
  );
  const creativeWorkspaces = WORKSPACE_TYPES.filter(
    (w) => w.group === 'spiritual' || w.group === 'story'
  );

  return (
    <div className="min-h-[100dvh] bg-[var(--page)] text-[var(--ptxt)] flex flex-col">
      {/* Crisp Studio Hub Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--pline)] bg-[var(--panel)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#00B050]/15 border border-[#00B050]/45 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5 text-[#00B050]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-extrabold truncate">
                كويز فورج برو — البوابة المفصولة
              </h1>
              <p className="text-[11px] text-[var(--pmuted)] truncate">
                كل قسم، لعبة، ومشروع معزول في مساحته المستقلة لسرعة ووضوح أعلى
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setIsMobileToolsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-[var(--pline)] bg-[var(--surface)] hover:border-[#00B050] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              title="فحص تحديثات APK وسجل الصادرات وتنظيف الكاش"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#00B050]" />
              <span className="hidden sm:inline">أدوات APK والتحديثات</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-[var(--pline)] bg-[var(--surface)] hover:border-[var(--gold)] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Film className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span className="hidden sm:inline">استوديو السلاسل</span>
              <span className="sm:hidden">السلاسل</span>
            </button>

            {activeProject && (
              <button
                type="button"
                onClick={() =>
                  onNavigate(`/advanced/${encodeURIComponent(activeProject.id)}`)
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="truncate max-w-[140px] sm:max-w-[200px]">
                  متابعة: {activeProject.name}
                </span>
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-8 flex-1">
        {savedSeries.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-[var(--gold)]" />
                <h2 className="text-base font-extrabold">
                  السلاسل المحفوظة ({savedSeries.length})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {savedSeries.length > 3 && (
                  <div className="relative flex-1 sm:w-52">
                    <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={seriesSearchQuery}
                      onChange={(e) => setSeriesSearchQuery(e.target.value)}
                      placeholder="بحث في السلاسل..."
                      className="w-full pr-8 pl-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('/create')}
                  className="text-xs font-bold text-[var(--gold)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  + سلسلة جديدة
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredSeries.map((s) => {
                const confirmingDel = confirmDeleteSeriesId === s.id;
                return (
                  <div
                    key={s.id}
                    className="rounded-xl border border-[var(--pline)] hover:border-[var(--gold)]/70 bg-[var(--panel)] p-3.5 flex flex-col justify-between gap-2.5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate(`/series/${encodeURIComponent(s.id)}`)}
                      className="text-right flex flex-col gap-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-extrabold text-[var(--ptxt)] truncate">
                          {s.name}
                        </span>
                        <span className="text-[10px] font-mono-nums px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] text-[var(--gold)] shrink-0">
                          {s.format}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono-nums text-[var(--pmuted)]">
                        {s.episodes.length} حلقات · {formatShortDate(s.updatedAt)}
                      </p>
                    </button>
                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[var(--pline)]">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/series/${encodeURIComponent(s.id)}`)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-[var(--gold)]/15 border border-[var(--gold)]/45 hover:bg-[var(--gold)]/25 text-[var(--gold)] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        <span>إدارة الحلقات</span>
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicateSeries(s)}
                        title="استنساخ السلسلة"
                        aria-label={`استنساخ ${s.name}`}
                        className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSeries(s.id)}
                        title={confirmingDel ? 'اضغط مجدداً لتأكيد الحذف' : 'حذف السلسلة'}
                        className={`p-1.5 rounded-lg border cursor-pointer text-[11px] font-bold ${
                          confirmingDel
                            ? 'bg-rose-600 border-rose-500 text-white px-2'
                            : 'bg-[var(--surface)] border-[var(--pline)] hover:border-rose-500 text-rose-400'
                        }`}
                      >
                        {confirmingDel ? 'تأكيد' : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Section 1: Isolated Projects Library */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-[#00B050]" />
                <span>مشاريعك المحفوظة</span>
                <span className="text-xs font-mono-nums text-[var(--pmuted)]">
                  ({projects.length})
                </span>
              </h2>
              <p className="text-xs text-[var(--pmuted)] mt-0.5">
                افتح أي مشروع في محرره المعزول بالكامل دون تداخل مع الأقسام أو القوالب الأخرى.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-60">
                <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث باسم المشروع..."
                  className="w-full pr-8 pl-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs focus:outline-none focus:border-[#00B050]"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleCreateIsolatedProject(
                    workspaceFilter === 'all' ? 'quiz4' : workspaceFilter
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>مشروع جديد</span>
              </button>
            </div>
          </div>

          {/* Workspace Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setWorkspaceFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                workspaceFilter === 'all'
                  ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                  : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
              }`}
            >
              الكل ({projects.length})
            </button>
            {WORKSPACE_TYPES.map((ws) => {
              const count = countsByWorkspace[ws.id] ?? 0;
              if (count === 0) return null;
              const active = workspaceFilter === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => setWorkspaceFilter(ws.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#00B050]/15 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                      : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                  }`}
                >
                  {ws.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-[var(--pmuted)] gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#00B050]" />
              <span>جارٍ قراءة المشاريع المفصولة...</span>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--pline)] bg-[var(--panel)] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-[var(--pmuted)]">
                لا توجد مشاريع مطابقة في هذا القسم بعد.
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleCreateIsolatedProject(
                    workspaceFilter === 'all' ? 'quiz4' : workspaceFilter
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00B050] text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء أول مشروع في القسم</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredProjects.map((proj) => {
                const wsMeta =
                  WORKSPACE_TYPES.find((w) => w.id === (proj.workspaceType ?? 'quiz4')) ??
                  WORKSPACE_TYPES[0];
                const gameLabel =
                  proj.workspaceType === 'viralTrends' && proj.primarySlideType
                    ? VIRAL_GAME_OPTIONS.find((g) => g.id === proj.primarySlideType)?.shortLabel
                    : undefined;
                const isActive = activeProject?.id === proj.id;
                const confirmingDelete = confirmDeleteId === proj.id;

                return (
                  <div
                    key={proj.id}
                    className={`rounded-xl border p-4 bg-[var(--panel)] flex flex-col justify-between gap-3 transition-colors ${
                      isActive
                        ? 'border-[#00B050]/70 bg-[#00B050]/[0.04]'
                        : 'border-[var(--pline)] hover:border-[var(--gold)]/60'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--pline)] text-[var(--gold)] truncate">
                          {gameLabel ? `${wsMeta.shortLabel} · ${gameLabel}` : wsMeta.shortLabel}
                        </span>
                        <span className="font-mono-nums text-[var(--pmuted)] shrink-0">
                          {proj.aspectRatio}
                        </span>
                      </div>

                      <h3 className="text-sm font-extrabold text-[var(--ptxt)] truncate">
                        {proj.name}
                      </h3>
                      <p className="text-[11px] text-[var(--pmuted)] font-mono-nums">
                        {proj.slideCount} مشهد · {formatShortDate(proj.updatedAt)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--pline)]">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/advanced/${encodeURIComponent(proj.id)}`)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <span>فتح المحرر</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDuplicateProject(proj.id)}
                        title="استنساخ في مشروع مستقل"
                        aria-label={`استنساخ ${proj.name}`}
                        className="p-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[var(--ptxt)] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteProject(proj.id)}
                          title={confirmingDelete ? 'اضغط مجدداً لتأكيد الحذف' : 'حذف المشروع'}
                          className={`p-2 rounded-lg border cursor-pointer text-xs font-bold ${
                            confirmingDelete
                              ? 'bg-rose-600 border-rose-500 text-white px-2.5'
                              : 'bg-[var(--surface)] border-[var(--pline)] hover:border-rose-500 text-rose-400'
                          }`}
                        >
                          {confirmingDelete ? 'تأكيد' : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Isolated Workspaces */}
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold">أقسام الفيديو المعزولة</h2>
            <p className="text-xs text-[var(--pmuted)]">
              كل نوع له بيئته ومشاهده وإعداداته المستقلة دون أن يؤثر على الأقسام الأخرى.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[...quizWorkspaces, ...creativeWorkspaces].map((ws) => {
              const Icon = getWorkspaceIcon(ws.id);
              const count = countsByWorkspace[ws.id] ?? 0;
              return (
                <div
                  key={ws.id}
                  className="rounded-xl border border-[var(--pline)] bg-[var(--panel)] p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[var(--surface)] border border-[var(--pline)] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-[#00B050]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold truncate">{ws.label}</p>
                        <p className="text-[10px] text-[var(--pmuted)] font-mono-nums">
                          {count} مشاريع
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/workspace/${encodeURIComponent(ws.id)}`)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      دخول القسم
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateIsolatedProject(ws.id)}
                      disabled={creatingKey === ws.id}
                      title={`مشروع جديد في ${ws.shortLabel}`}
                      className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>جديد</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Dedicated Viral Games */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-[var(--gold)]" />
                <span>الألعاب والتحديات المستقلة ({VIRAL_GAME_OPTIONS.length})</span>
              </h2>
              <p className="text-xs text-[var(--pmuted)]">
                كل لعبة تفتح مشروعاً مخصصاً بنمطها الرسومي وحدها.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs font-bold cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>السلاسل</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {VIRAL_GAME_OPTIONS.map((game) => {
              const count = projects.filter(
                (p) => (p.workspaceType ?? 'quiz4') === 'viralTrends' && p.primarySlideType === game.id
              ).length;
              return (
                <div
                  key={game.id}
                  className="rounded-xl border border-[var(--pline)] bg-[var(--panel)] p-3 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base leading-none shrink-0" aria-hidden="true">
                      {game.emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{game.shortLabel}</p>
                      <p className="text-[10px] text-[var(--pmuted)] truncate">
                        {count > 0 ? `${count} مشاريع` : 'قالب جاهز'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          `/workspace/viralTrends?game=${encodeURIComponent(game.id)}`
                        )
                      }
                      className="flex-1 py-1 px-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      فتح
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateIsolatedProject('viralTrends', game.id)}
                      className="py-1 px-2 rounded-lg bg-[#00B050]/15 border border-[#00B050]/45 hover:bg-[#00B050] hover:text-white text-[#00B050] dark:text-[#6ee7b7] text-[10.5px] font-bold cursor-pointer"
                      title={`مشروع ${game.shortLabel} جديد`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <MobileToolsModal
        isOpen={isMobileToolsOpen}
        onClose={() => setIsMobileToolsOpen(false)}
      />
    </div>
  );
};
