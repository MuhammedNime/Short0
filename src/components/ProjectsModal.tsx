import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Clapperboard,
  Cloud,
  Copy,
  Download,
  FileUp,
  Film,
  FolderOpen,
  FolderPlus,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Split,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { CloudSyncMeta, deleteCloudProject } from '../services/firebaseClient';
import { buildFullStudioBackup, restoreFullStudioBackup } from '../storage/backupVault';
import { applyBrandKitToTemplate, getBoundBrandKitForWorkspace } from '../storage/brandKits';
import { CustomTemplatePreset, getDefaultCustomPreset } from '../storage/customPresets';
import {
  ProjectSummary,
  createDefaultStoryProject,
  deepCloneProject,
  deepCloneValue,
  deleteProjectFromStore,
  listProjectsFromStore,
  loadProjectById,
  loadProjectByIdReadOnly,
  saveProjectToStore,
} from '../storage/projectStore';
import {
  DEFAULT_TEMPLATE,
  ProjectWorkspaceType,
  QuizProject,
  WORKSPACE_TYPES,
  cloneAudioSettings,
  createUniqueId,
  createWorkspaceProject,
  inferProjectWorkspaceType,
} from '../types/quiz';
import { saveOrDownloadBlob } from '../utils/nativeDownload';

interface ProjectsModalProps {
  isOpen: boolean;
  currentProject: QuizProject;
  activeWorkspaceType?: ProjectWorkspaceType;
  onClose: () => void;
  onBeforeSwitchProject?: () => Promise<void>;
  onSelectProject: (proj: QuizProject) => void;
  onRenameCurrent: (name: string) => void;
  onSplitAllSlidesToProjects?: () => Promise<number>;
  cloudUser?: User | null;
  isCloudSyncing?: boolean;
  cloudSyncMeta?: CloudSyncMeta | null;
  cloudError?: string | null;
  onCloudSignIn?: () => void;
  onCloudSignOut?: () => void;
  onCloudSyncNow?: () => void;
  onOpenBatchExport?: () => void;
  onOpenCompilationBuilder?: () => void;
}

function formatSavedTime(ts?: number): string {
  if (!ts) return 'الآن';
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

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  isOpen,
  currentProject,
  activeWorkspaceType,
  onClose,
  onBeforeSwitchProject,
  onSelectProject,
  onRenameCurrent,
  onSplitAllSlidesToProjects,
  cloudUser,
  isCloudSyncing = false,
  cloudSyncMeta,
  cloudError,
  onCloudSignIn,
  onCloudSignOut,
  onCloudSyncNow,
  onOpenBatchExport,
  onOpenCompilationBuilder,
}) => {
  const resolvedWorkspace = activeWorkspaceType ?? inferProjectWorkspaceType(currentProject);
  const activeWorkspaceMeta =
    WORKSPACE_TYPES.find((w) => w.id === resolvedWorkspace) ?? WORKSPACE_TYPES[0];
  const [scopeFilter, setScopeFilter] = useState<'workspace' | 'all'>('workspace');
  const [ratioFilter, setRatioFilter] = useState<'all' | '9:16' | '16:9' | '1:1'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [editingName, setEditingName] = useState(currentProject.name);
  const [defaultPreset, setDefaultPreset] = useState<CustomTemplatePreset | null>(null);
  const [applyDefaultStyleOnNew, setApplyDefaultStyleOnNew] = useState(true);
  const [backupNotice, setBackupNotice] = useState<string>('');
  const [actionNotice, setActionNotice] = useState<string>('');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const flushOutgoing = useCallback(async () => {
    if (onBeforeSwitchProject) {
      await onBeforeSwitchProject();
    } else {
      await saveProjectToStore(currentProject, {
        preserveUpdatedAt: (currentProject.updatedAt || 0) === 0,
      });
    }
  }, [onBeforeSwitchProject, currentProject]);

  const refreshLibrary = useCallback(async () => {
    await flushOutgoing();
    const list = await listProjectsFromStore();
    setProjects(list);
  }, [flushOutgoing]);

  useEffect(() => {
    if (!isOpen) return;
    setEditingName(currentProject.name);
    setBackupNotice('');
    setActionNotice('');
    setConfirmDeleteId(null);
    setSearchQuery('');
    setRatioFilter('all');
    void getDefaultCustomPreset().then(setDefaultPreset);
    void refreshLibrary();
  }, [isOpen, currentProject.id, cloudSyncMeta?.lastSyncedAt]);

  useEffect(() => {
    if (!isOpen) return;
    const onCloudSynced = () => {
      void listProjectsFromStore().then(setProjects);
    };
    window.addEventListener('quizpro-cloud-synced', onCloudSynced);
    return () => window.removeEventListener('quizpro-cloud-synced', onCloudSynced);
  }, [isOpen]);

  const isCurrentStory = currentProject.studioMode === 'storyStudio';
  const filteredOtherProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (p.id === currentProject.id) return false;
      if (scopeFilter === 'workspace') {
        if (isCurrentStory) {
          if (p.studioMode !== 'storyStudio') return false;
        } else if (p.studioMode === 'storyStudio' || (p.workspaceType ?? 'quiz4') !== resolvedWorkspace) {
          return false;
        }
      }
      if (ratioFilter !== 'all' && p.aspectRatio !== ratioFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, currentProject.id, scopeFilter, resolvedWorkspace, isCurrentStory, ratioFilter, searchQuery]);

  if (!isOpen) return null;

  const handleCreateNew = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    try {
      await flushOutgoing();
      const sameWorkspaceCount = projects.filter(
        (p) => (p.workspaceType ?? 'quiz4') === resolvedWorkspace
      ).length;
      const fresh = createWorkspaceProject(
        resolvedWorkspace,
        `${activeWorkspaceMeta.shortLabel} ${sameWorkspaceCount + 1}`,
        true
      );
      fresh.id = createUniqueId('proj');
      if (applyDefaultStyleOnNew) {
        const boundKit = await getBoundBrandKitForWorkspace(resolvedWorkspace);
        if (boundKit) {
          fresh.template = applyBrandKitToTemplate(fresh.template, boundKit);
          if (typeof boundKit.thinkingDuration === 'number' && boundKit.thinkingDuration > 0) {
            fresh.timing = { ...fresh.timing, thinkingDuration: boundKit.thinkingDuration };
          }
        } else if (resolvedWorkspace !== 'reminder' && resolvedWorkspace !== 'math') {
          const customDef = defaultPreset ?? (await getDefaultCustomPreset());
          if (customDef) {
            fresh.template = deepCloneValue({
              ...DEFAULT_TEMPLATE,
              ...customDef.template,
            });
            if (customDef.timing) {
              fresh.timing = deepCloneValue(customDef.timing);
            }
            if (customDef.audio) {
              fresh.audio = cloneAudioSettings(customDef.audio);
            }
          }
        }
      }

      await saveProjectToStore(fresh, { setAsActive: true });
      onSelectProject(fresh);
      onClose();
    } finally {
      setIsSwitching(false);
    }
  };

  const handleCreateStoryProject = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    try {
      await flushOutgoing();
      const freshStory = createDefaultStoryProject(`قصة وحوار 3D · ${projects.length + 1}`);
      await saveProjectToStore(freshStory, { setAsActive: true });
      onSelectProject(freshStory);
      onClose();
    } finally {
      setIsSwitching(false);
    }
  };

  const handleDuplicateCurrent = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    try {
      await flushOutgoing();
      const cloned = deepCloneProject(currentProject, {
        newId: createUniqueId('proj'),
        newName: `${currentProject.name} (نسخة مستقلة)`,
        freshSlideIds: true,
      });
      await saveProjectToStore(cloned, { setAsActive: true });
      onSelectProject(cloned);
      onClose();
    } finally {
      setIsSwitching(false);
    }
  };

  const handleDuplicateSavedProject = async (id: string) => {
    if (isSwitching) return;
    setIsSwitching(true);
    setActionNotice('');
    try {
      await flushOutgoing();
      const source = await loadProjectByIdReadOnly(id);
      if (!source) return;
      const cloned = deepCloneProject(source, {
        newId: createUniqueId('proj'),
        newName: `${source.name} (نسخة)`,
        freshSlideIds: true,
      });
      await saveProjectToStore(cloned, { setAsActive: false });
      const nextList = await listProjectsFromStore();
      setProjects(nextList);
      setActionNotice(`تم إنشاء نسخة مستقلة من «${source.name}».`);
    } finally {
      setIsSwitching(false);
    }
  };

  const handleSplitAllSlides = async () => {
    if (!onSplitAllSlidesToProjects || isSwitching || currentProject.slides.length <= 1) return;
    setIsSwitching(true);
    setActionNotice('');
    try {
      await flushOutgoing();
      const createdCount = await onSplitAllSlidesToProjects();
      const nextList = await listProjectsFromStore();
      setProjects(nextList);
      setActionNotice(
        `تم فصل ${createdCount} سؤال/مشهد إلى مشاريع مستقلة تماماً — يمكنك فتح كل مشروع والعمل عليه وحده.`
      );
    } finally {
      setIsSwitching(false);
    }
  };

  const handleOpenProject = async (id: string) => {
    if (isSwitching) return;
    if (id === currentProject.id) {
      onClose();
      return;
    }
    setIsSwitching(true);
    try {
      await flushOutgoing();
      const loaded = await loadProjectById(id);
      if (loaded) {
        onSelectProject(loaded);
        onClose();
      }
    } finally {
      setIsSwitching(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (id === currentProject.id || projects.length <= 1) return;
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setConfirmDeleteId(null);
    const next = await deleteProjectFromStore(id);
    setProjects(next);
    void deleteCloudProject(id).catch(() => {});
  };

  const handleExportFullBackup = async () => {
    if (isBackingUp) return;
    setIsBackingUp(true);
    setBackupNotice('');
    try {
      const bundle = await buildFullStudioBackup(currentProject);
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const fileName = `shorts-studio-backup-${Date.now()}.json`;
      const res = await saveOrDownloadBlob(blob, fileName, 'application/json');
      if (res.ok) {
        const seriesPart = bundle.series?.length ? ` و ${bundle.series.length} سلسلة` : '';
        setBackupNotice(
          `تم حفظ نسخة احتياطية شاملة (${bundle.projects.length} مشاريع و ${bundle.customPresets.length} ستايل${seriesPart}).`
        );
      } else {
        setBackupNotice('تعذر حفظ النسخة الاحتياطية على الجهاز.');
      }
    } catch {
      setBackupNotice('حدث خطأ أثناء تجهيز النسخة الاحتياطية.');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleRestoreFullBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBackingUp(true);
    setBackupNotice('');
    try {
      const text = await file.text();
      const restored = await restoreFullStudioBackup(text);
      const nextList = await listProjectsFromStore();
      setProjects(nextList);
      onSelectProject(restored.activeProject);
      const seriesPart =
        restored.restoredSeriesCount > 0 ? ` و ${restored.restoredSeriesCount} سلسلة` : '';
      setBackupNotice(
        `تمت استعادة ${restored.restoredProjectsCount} مشروع و ${restored.restoredPresetsCount} ستايل${seriesPart} بنجاح.`
      );
    } catch (err) {
      setBackupNotice(err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية.');
    } finally {
      setIsBackingUp(false);
      e.target.value = '';
    }
  };

  const formatSyncTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      dir="rtl"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl overflow-hidden text-[var(--ptxt)]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--pline)]">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-5 h-5 text-[#00B050]" />
            <div>
              <h2 className="text-sm sm:text-base font-bold leading-tight">
                إدارة وفصل المشاريع والحفظ السحابي ({projects.length})
              </h2>
              <p className="text-[11px] text-[var(--pmuted)] mt-0.5">
                كل مشروع وكل سؤال محفوظان في سجل منفصل تماماً لمنع التداخل
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 flex flex-col gap-5 max-h-[82vh] overflow-y-auto">
          {/* Firebase Cloud Sync Account Card */}
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud
                  className={`w-4 h-4 shrink-0 ${
                    cloudUser ? 'text-[#00B050]' : 'text-[var(--gold)]'
                  }`}
                />
                <span className="text-xs font-extrabold truncate">
                  {cloudUser ? 'الحفظ السحابي مفعّل بالإيميل' : 'اربط إيميلك لحفظ كل شيء'}
                </span>
              </div>
              {cloudUser && (
                <span className="px-2 py-0.5 rounded-md bg-[#00B050]/15 text-[#00B050] dark:text-[#6ee7b7] text-[10px] font-bold shrink-0">
                  متصل
                </span>
              )}
            </div>

            {cloudUser ? (
              <>
                <div className="text-[11px] text-[var(--pmuted)] flex flex-col gap-0.5">
                  <span className="font-bold text-[var(--ptxt)] truncate">
                    {cloudUser.email || cloudUser.displayName || 'حساب Google مرتبط'}
                  </span>
                  <span>
                    يُحفظ تلقائياً كل مشروع، درس، سؤال، مجلد، وستايل على هذا الإيميل.
                    {cloudSyncMeta?.lastSyncedAt
                      ? ` · آخر مزامنة: ${formatSyncTime(cloudSyncMeta.lastSyncedAt)}`
                      : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isCloudSyncing}
                    onClick={onCloudSyncNow}
                    className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`} />
                    <span>{isCloudSyncing ? 'جارٍ المزامنة...' : 'مزامنة الكل الآن'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isCloudSyncing}
                    onClick={onCloudSignOut}
                    className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-rose-400/60 text-[11px] font-bold text-[var(--ptxt)] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-400" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  سجّل الدخول بإيميل Google مرة واحدة ليتم حفظ جميع مشاريعك ودروسك وبنك الأسئلة
                  والستايلات على السحابة واسترجاعها تلقائياً بمجرد الدخول من أي متصفح أو جهاز.
                </p>
                <button
                  type="button"
                  disabled={isCloudSyncing}
                  onClick={onCloudSignIn}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{isCloudSyncing ? 'جارٍ تسجيل الدخول...' : 'ربط الإيميل (Google / Firebase)'}</span>
                </button>
              </>
            )}

            {cloudError && (
              <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-[11px] text-rose-400">
                {cloudError}
              </div>
            )}
          </div>

          {/* Section 1: Active Project Highlighted Workspace */}
          <section className="flex flex-col gap-3 p-4 rounded-xl bg-[var(--surface)] border border-[#00B050]/55">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  المشروع المفتوح الآن ({isCurrentStory ? 'وضع القصة 3D' : activeWorkspaceMeta.shortLabel})
                </span>
              </div>
              <div className="text-[11px] text-[var(--pmuted)] font-mono-nums">
                {isCurrentStory
                  ? `${currentProject.storyScenes?.length ?? 0} مشاهد`
                  : `${currentProject.slides.length} شرائح`}{' '}
                · {currentProject.template.aspectRatio}
              </div>
            </div>

            <input
              type="text"
              value={editingName}
              onChange={(e) => {
                const nextName = e.target.value;
                setEditingName(nextName);
                onRenameCurrent(nextName);
                setProjects((prev) =>
                  prev.map((item) =>
                    item.id === currentProject.id
                      ? { ...item, name: nextName || 'مشروع بدون اسم' }
                      : item
                  )
                );
              }}
              placeholder="اكتب اسم المشروع الحالي..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-sm font-bold"
            />

            {defaultPreset && (
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--gold)]/10 border border-[var(--gold)]/35 text-[11px] text-[var(--gold)] font-semibold cursor-pointer">
                <span className="flex items-center gap-1.5 min-w-0">
                  <Star className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span className="truncate">
                    تطبيق الستايل الافتراضي «{defaultPreset.name}» عند فتح مشروع جديد
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={applyDefaultStyleOnNew}
                  onChange={(e) => setApplyDefaultStyleOnNew(e.target.checked)}
                  className="accent-[#00B050] shrink-0"
                />
              </label>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => void handleCreateStoryProject()}
                className="flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Clapperboard className="w-4 h-4" />
                <span>مشروع قصة 3D جديد</span>
              </button>

              <button
                type="button"
                disabled={isSwitching}
                onClick={() => void handleCreateNew()}
                className="flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>مشروع جديد مستقل</span>
              </button>

              <button
                type="button"
                disabled={isSwitching}
                onClick={() => void handleDuplicateCurrent()}
                className="flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-[var(--panel)] hover:border-[var(--gold)] disabled:opacity-60 border border-[var(--pline)] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>نسخ كمشروع مستقل</span>
              </button>

              {onSplitAllSlidesToProjects && currentProject.slides.length > 1 && (
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => void handleSplitAllSlides()}
                  className="flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-[var(--panel)] hover:border-[#00B050] disabled:opacity-60 border border-[var(--pline)] text-xs font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Split className="w-3.5 h-3.5" />
                  <span>فصل كل سؤال/مشهد بمفرده ({currentProject.slides.length})</span>
                </button>
              )}
            </div>

            {onOpenBatchExport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBatchExport();
                }}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#00B050]/10 hover:bg-[#00B050]/18 border border-[#00B050]/35 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7] transition-colors cursor-pointer"
              >
                <UploadCloud className="w-4 h-4 shrink-0" />
                <span>تصدير وجدولة عدة مشاريع دفعة واحدة على YouTube</span>
              </button>
            )}

            {onOpenCompilationBuilder && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCompilationBuilder();
                }}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--gold)]/12 hover:bg-[var(--gold)]/20 border border-[var(--gold)]/40 text-xs font-bold text-[var(--gold)] transition-colors cursor-pointer"
              >
                <Film className="w-4 h-4 shrink-0" />
                <span>مصنع الفيديوهات: تجميع 16:9 بفصول أو تقسيم لسلسلة أجزاء</span>
              </button>
            )}
          </section>

          {actionNotice && (
            <div className="px-4 py-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/35 text-xs font-semibold text-[#00B050] dark:text-[#6ee7b7]">
              {actionNotice}
            </div>
          )}

          {/* Section 2: Separated Saved Projects Library */}
          <section className="flex flex-col gap-3 border-t border-[var(--pline)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--pmuted)]">
                {scopeFilter === 'workspace'
                  ? `مشاريع ${activeWorkspaceMeta.shortLabel} الأخرى (${filteredOtherProjects.length})`
                  : `المشاريع المحفوظة الأخرى (${filteredOtherProjects.length})`}
              </h3>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
                  <button
                    type="button"
                    onClick={() => setScopeFilter('workspace')}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                      scopeFilter === 'workspace'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    هذا القسم فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeFilter('all')}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                      scopeFilter === 'all'
                        ? 'bg-[#00B050] text-white'
                        : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    الكل ({projects.length})
                  </button>
                </div>

                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)]">
                  {[
                    { id: 'all' as const, label: 'الكل' },
                    { id: '9:16' as const, label: '9:16' },
                    { id: '16:9' as const, label: '16:9' },
                    { id: '1:1' as const, label: '1:1' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRatioFilter(f.id)}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        ratioFilter === f.id
                          ? 'bg-[var(--panel)] text-[#00B050] dark:text-[#6ee7b7]'
                          : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {projects.length > 2 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--pmuted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم المشروع..."
                  className="w-full pr-9 pl-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] focus:border-[#00B050] focus:outline-none text-xs"
                />
              </div>
            )}

            {filteredOtherProjects.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 rounded-xl bg-[var(--surface)]/60 border border-dashed border-[var(--pline)] text-center">
                <FolderPlus className="w-6 h-6 text-[var(--pmuted)]" />
                <p className="text-xs font-semibold text-[var(--pmuted)]">
                  {projects.length <= 1
                    ? 'لا توجد مشاريع أخرى بعد. أنشئ مشروعاً جديداً أو افصل الأسئلة للعمل على كل واحد بمفرده.'
                    : 'لا توجد مشاريع مطابقة للبحث أو القسم أو الفلتر المحدد.'}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filteredOtherProjects.map((p) => {
                  const isConfirmingDelete = confirmDeleteId === p.id;
                  const isStoryItem = p.studioMode === 'storyStudio';
                  const wsLabel = isStoryItem
                    ? 'وضع القصة 3D'
                    : WORKSPACE_TYPES.find((w) => w.id === (p.workspaceType ?? 'quiz4'))?.shortLabel ??
                      '4 خيارات';
                  return (
                    <div
                      key={p.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] transition-colors"
                    >
                      <button
                        type="button"
                        disabled={isSwitching}
                        onClick={() => void handleOpenProject(p.id)}
                        className="flex-1 text-right min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-bold text-[var(--ptxt)] truncate">
                          {p.name}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[var(--pmuted)] mt-1 font-mono-nums">
                          <span className={isStoryItem ? 'text-amber-500 dark:text-amber-300 font-bold' : ''}>
                            {wsLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {p.slideCount} {isStoryItem ? 'مشاهد' : 'شرائح'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{p.aspectRatio}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatSavedTime(p.updatedAt)}</span>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isSwitching}
                          onClick={() => void handleOpenProject(p.id)}
                          className="px-3.5 py-2 rounded-lg bg-[#00B050]/15 hover:bg-[#00B050]/25 border border-[#00B050]/40 text-[#00B050] dark:text-[#6ee7b7] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          فتح المشروع
                        </button>

                        <button
                          type="button"
                          disabled={isSwitching}
                          onClick={() => void handleDuplicateSavedProject(p.id)}
                          title="نسخ كمشروع مستقل"
                          className="p-2 rounded-lg bg-[var(--panel)] hover:border-[var(--gold)] border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(p.id)}
                            title={isConfirmingDelete ? 'اضغط مجدداً لتأكيد الحذف' : 'حذف المشروع'}
                            className={`px-2.5 py-2 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                              isConfirmingDelete
                                ? 'bg-rose-600 text-white'
                                : 'bg-[var(--panel)] border border-[var(--pline)] text-rose-400 hover:bg-rose-500/15'
                            }`}
                          >
                            {isConfirmingDelete ? 'تأكيد الحذف' : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 3: Full Studio Backup & Restore */}
          <section className="border-t border-[var(--pline)] pt-5 flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-[var(--ptxt)]">
                نسخة احتياطية كملف JSON (تصدير/استعادة يدوية)
              </span>
              <span className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                احفظ كل أعمالك في ملف واحد قبل تحديث الـ APK أو نقله لجهاز آخر، واستعدها بضغطة واحدة.
              </span>
            </div>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleRestoreFullBackup(e)}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isBackingUp}
                onClick={() => void handleExportFullBackup()}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] disabled:opacity-60 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>حفظ كل شيء</span>
              </button>
              <button
                type="button"
                disabled={isBackingUp}
                onClick={() => restoreInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] disabled:opacity-60 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5 text-[#00B050]" />
                <span>استعادة الكل</span>
              </button>
            </div>

            {backupNotice && (
              <div className="px-3 py-2 rounded-lg bg-[#00B050]/12 border border-[#00B050]/35 text-xs text-[#00B050] dark:text-[#6ee7b7]">
                {backupNotice}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
