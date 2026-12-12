import React from 'react';
import {
  BookOpen,
  Calculator,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Film,
  Flame,
  Gamepad2,
  Grid2x2,
  HelpCircle,
  LayoutGrid,
  Moon,
  Plus,
  Smile,
  Swords,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { ProjectSummary } from '../storage/projectStore';
import {
  ProjectWorkspaceType,
  SlideType,
  VIRAL_GAME_OPTIONS,
  WORKSPACE_TYPES,
} from '../types/quiz';

interface WorkspaceSidebarProps {
  activeWorkspaceType: ProjectWorkspaceType;
  activeSlideType?: SlideType;
  activeProjectId: string;
  projects: ProjectSummary[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectWorkspace: (workspaceType: ProjectWorkspaceType) => void;
  onCreateProjectInWorkspace: (workspaceType: ProjectWorkspaceType) => void;
  onSelectGameChallenge?: (slideType: SlideType) => void;
  onCreateGameChallenge?: (slideType: SlideType) => void;
  onSelectProjectId: (projectId: string) => void;
  onDeleteProjectId: (projectId: string) => void;
  onOpenAllProjectsModal: () => void;
  onOpenBatchExport?: () => void;
  onOpenCalendar?: () => void;
  onOpenSeriesStudio?: () => void;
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

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeWorkspaceType,
  activeSlideType,
  activeProjectId,
  projects,
  mobileOpen,
  onCloseMobile,
  onSelectWorkspace,
  onCreateProjectInWorkspace,
  onSelectGameChallenge,
  onCreateGameChallenge,
  onSelectProjectId,
  onDeleteProjectId,
  onOpenAllProjectsModal,
  onOpenBatchExport,
  onOpenCalendar,
  onOpenSeriesStudio,
}) => {
  const [gamesExpanded, setGamesExpanded] = React.useState(true);

  const countsByWorkspace = React.useMemo(() => {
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
      const wt = p.workspaceType ?? 'quiz4';
      counts[wt] = (counts[wt] ?? 0) + 1;
    }
    return counts;
  }, [projects]);

  const countsByGameSlide = React.useMemo(() => {
    const counts: Partial<Record<SlideType, number>> = {};
    for (const p of projects) {
      if ((p.workspaceType ?? 'quiz4') === 'viralTrends' && p.primarySlideType) {
        counts[p.primarySlideType] = (counts[p.primarySlideType] ?? 0) + 1;
      }
    }
    return counts;
  }, [projects]);

  const activeWorkspaceMeta =
    WORKSPACE_TYPES.find((w) => w.id === activeWorkspaceType) ?? WORKSPACE_TYPES[0];

  const workspaceProjects = React.useMemo(
    () => projects.filter((p) => (p.workspaceType ?? 'quiz4') === activeWorkspaceType),
    [projects, activeWorkspaceType]
  );

  const quizWorkspaces = WORKSPACE_TYPES.filter((w) => w.group === 'quiz');
  const creativeWorkspaces = WORKSPACE_TYPES.filter(
    (w) => w.group === 'spiritual' || w.group === 'story'
  );

  const renderWorkspaceButton = (ws: (typeof WORKSPACE_TYPES)[number]) => {
    const Icon = getWorkspaceIcon(ws.id);
    const active = activeWorkspaceType === ws.id;
    const count = countsByWorkspace[ws.id] ?? 0;

    return (
      <div key={ws.id} className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            onSelectWorkspace(ws.id);
            onCloseMobile();
          }}
          className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
            active
              ? 'bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] font-extrabold border border-[#00B050]/45'
              : 'text-[var(--ptxt)] hover:bg-[var(--surface)] font-semibold border border-transparent'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Icon
              className={`w-3.5 h-3.5 shrink-0 ${
                active ? 'text-[#00B050] dark:text-[#6ee7b7]' : 'text-[var(--pmuted)]'
              }`}
            />
            <span className="truncate">{ws.label}</span>
          </span>
          {count > 0 && (
            <span className="font-mono-nums text-[10px] text-[var(--pmuted)] shrink-0">
              {count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            onCreateProjectInWorkspace(ws.id);
            onCloseMobile();
          }}
          title={`إنشاء مشروع ${ws.shortLabel} جديد`}
          aria-label={`إنشاء مشروع ${ws.shortLabel} جديد`}
          className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-[#00B050] hover:bg-[var(--surface)] transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderGameChallengeButton = (game: (typeof VIRAL_GAME_OPTIONS)[number]) => {
    const active = activeWorkspaceType === 'viralTrends' && activeSlideType === game.id;
    const count = countsByGameSlide[game.id] ?? 0;

    return (
      <div key={game.id} className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            if (onSelectGameChallenge) {
              onSelectGameChallenge(game.id);
            } else {
              onSelectWorkspace('viralTrends');
            }
            onCloseMobile();
          }}
          title={game.description}
          className={`flex-1 min-w-0 flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] transition-colors cursor-pointer whitespace-nowrap ${
            active
              ? 'bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] font-extrabold border border-[#00B050]/45'
              : 'text-[var(--ptxt)] hover:bg-[var(--surface)] font-semibold border border-transparent'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="text-xs leading-none shrink-0" aria-hidden="true">
              {game.emoji}
            </span>
            <span className="truncate">{game.shortLabel}</span>
          </span>
          {count > 0 && (
            <span className="font-mono-nums text-[10px] text-[var(--pmuted)] shrink-0">
              {count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            if (onCreateGameChallenge) {
              onCreateGameChallenge(game.id);
            } else {
              onCreateProjectInWorkspace('viralTrends');
            }
            onCloseMobile();
          }}
          title={`إنشاء مشروع ${game.shortLabel} جديد`}
          aria-label={`إنشاء مشروع ${game.shortLabel} جديد`}
          className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-[#00B050] hover:bg-[var(--surface)] transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const sidebarBody = (
    <div className="flex flex-col h-full bg-[var(--panel)] text-[var(--ptxt)] select-none">
      {/* Header on mobile drawer */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-[var(--pline)] lg:py-2.5">
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-extrabold text-[var(--ptxt)] truncate">
            أقسام المشاريع المعزولة
          </span>
          <span className="text-[10px] text-[var(--pmuted)] truncate">
            كل نوع في مساحة عمل مستقلة
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة"
          className="p-1.5 rounded-lg border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable workspaces + isolated project list */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4 overscroll-contain">
        {/* Quiz Workspaces */}
        <div className="space-y-1">
          <p className="px-2 text-[10px] font-bold text-[var(--pmuted)]">
            المسابقات والأسئلة
          </p>
          <div className="flex flex-col gap-0.5">
            {quizWorkspaces.map(renderWorkspaceButton)}
          </div>
        </div>

        {/* Dedicated Games & Challenges Section (Find Odd One Out & All 13 Games) */}
        <div className="space-y-1 pt-2 border-t border-[var(--pline)]">
          <button
            type="button"
            onClick={() => setGamesExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-1.5 px-2 py-0.5 text-[10px] font-bold text-[var(--gold)] hover:text-[var(--ptxt)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">ألعاب وتحديات (أوجد والألغاز)</span>
            </span>
            <span className="flex items-center gap-1 shrink-0 font-mono-nums text-[10px]">
              <span>{VIRAL_GAME_OPTIONS.length}</span>
              {gamesExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </button>
          {gamesExpanded && (
            <div className="flex flex-col gap-0.5">
              {VIRAL_GAME_OPTIONS.map(renderGameChallengeButton)}
            </div>
          )}
        </div>

        {/* Spiritual & Story Workspaces */}
        <div className="space-y-1 pt-2 border-t border-[var(--pline)]">
          <p className="px-2 text-[10px] font-bold text-[var(--pmuted)]">
            الأدعية والقصص المصورة
          </p>
          <div className="flex flex-col gap-0.5">
            {creativeWorkspaces.map(renderWorkspaceButton)}
          </div>
        </div>

        {/* Projects strictly belonging to active workspace */}
        <div className="space-y-1.5 pt-2.5 border-t border-[var(--pline)]">
          <div className="flex items-center justify-between gap-2 px-1.5">
            <span className="text-[11px] font-extrabold text-[var(--ptxt)] truncate">
              مشاريع {activeWorkspaceMeta.shortLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                onCreateProjectInWorkspace(activeWorkspaceType);
                onCloseMobile();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#00B050] hover:bg-[#00c85b] text-white text-[10px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3 h-3" />
              <span>مشروع جديد</span>
            </button>
          </div>

          {workspaceProjects.length === 0 ? (
            <div className="px-2.5 py-3 rounded-lg border border-dashed border-[var(--pline)] text-[11px] text-[var(--pmuted)] text-center">
              لا توجد مشاريع أخرى في هذا القسم.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {workspaceProjects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                const gameBadge =
                  activeWorkspaceType === 'viralTrends' && proj.primarySlideType
                    ? VIRAL_GAME_OPTIONS.find((g) => g.id === proj.primarySlideType)?.label
                    : undefined;
                return (
                  <div
                    key={proj.id}
                    className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border transition-colors ${
                      isActive
                        ? 'bg-[var(--surface)] border-[#00B050]/55'
                        : 'bg-transparent border-transparent hover:bg-[var(--surface)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProjectId(proj.id);
                        onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-right cursor-pointer"
                    >
                      <p
                        className={`text-[11px] truncate ${
                          isActive
                            ? 'font-extrabold text-[#00B050] dark:text-[#6ee7b7]'
                            : 'font-semibold text-[var(--ptxt)]'
                        }`}
                      >
                        {proj.name}
                      </p>
                      <p className="text-[10px] text-[var(--pmuted)] font-mono-nums truncate">
                        {proj.slideCount} مشهد · {proj.aspectRatio}
                        {gameBadge ? ` · ${gameBadge}` : ''}
                      </p>
                    </button>
                    {projects.length > 1 && !isActive && (
                      <button
                        type="button"
                        onClick={() => onDeleteProjectId(proj.id)}
                        title="حذف المشروع"
                        aria-label={`حذف ${proj.name}`}
                        className="p-1 rounded-md text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onOpenAllProjectsModal();
              onCloseMobile();
            }}
            className="w-full py-1.5 px-2 rounded-lg border border-[var(--pline)] text-[11px] font-semibold text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
          >
            إدارة جميع المشاريع والنسخ الاحتياطي
          </button>
          {onOpenBatchExport && (
            <button
              type="button"
              onClick={() => {
                onOpenBatchExport();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-[#00B050]/10 border border-[#00B050]/35 hover:border-[#00B050] text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              <span>تصدير وجدولة دفعة مشاريع</span>
            </button>
          )}
          {onOpenCalendar && (
            <button
              type="button"
              onClick={() => {
                onOpenCalendar();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold text-[var(--ptxt)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Calendar className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
              <span>تقويم النشر وجدولة الحلقات</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom: Series Studio dedicated mode */}
      {onOpenSeriesStudio && (
        <div className="p-2.5 border-t border-[var(--pline)] shrink-0">
          <button
            type="button"
            onClick={() => {
              onOpenSeriesStudio();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-xs font-bold text-[var(--ptxt)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Film className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
              <span className="truncate">استوديو السلاسل الآلي</span>
            </span>
            <BookOpen className="w-3.5 h-3.5 text-[var(--pmuted)] shrink-0" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="w-[290px] max-w-[85vw] h-full shadow-2xl border-l border-[var(--pline)] bg-[var(--panel)]">
            {sidebarBody}
          </div>
          <button
            type="button"
            aria-label="إغلاق القائمة"
            onClick={onCloseMobile}
            className="flex-1 bg-black/60 backdrop-blur-xs cursor-pointer"
          />
        </div>
      )}
    </>
  );
};
