import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Crown,
  Lock,
  Music,
  Pin,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { BUILTIN_BG_MUSIC_OPTIONS } from '../audio/soundEngine';
import {
  ChannelBrandKit,
  applyBrandKitToProject,
  bindBrandKitToWorkspace,
  deleteBrandKitAsync,
  getBoundBrandKitId,
  loadAllBrandKitsAsync,
  saveBrandKitAsync,
} from '../storage/brandKits';
import {
  AMBIENT_SOUND_PRESETS,
  ProjectWorkspaceType,
  QuizProject,
  WORKSPACE_TYPES,
} from '../types/quiz';

interface BrandKitSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: QuizProject;
  workspaceType: ProjectWorkspaceType;
  onApplyProject: (updated: QuizProject, notice: string) => void;
}

export const BrandKitSwitcherModal: React.FC<BrandKitSwitcherModalProps> = ({
  isOpen,
  onClose,
  project,
  workspaceType,
  onApplyProject,
}) => {
  const [kits, setKits] = useState<ChannelBrandKit[]>([]);
  const [boundId, setBoundId] = useState<string | null>(() =>
    getBoundBrandKitId(workspaceType)
  );
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const workspaceMeta =
    WORKSPACE_TYPES.find((w) => w.id === workspaceType) ?? WORKSPACE_TYPES[0];

  useEffect(() => {
    if (!isOpen) return;
    setBoundId(getBoundBrandKitId(workspaceType));
    setStatusMsg('');
    void loadAllBrandKitsAsync().then(setKits);
  }, [isOpen, workspaceType]);

  if (!isOpen) return null;

  const handleSaveCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      newName.trim() ||
      project.template.brandChannelName?.trim() ||
      project.template.brandHandleText?.trim() ||
      `هوية ${workspaceMeta.shortLabel}`;
    const { created } = await saveBrandKitAsync(
      label,
      project.template,
      project.timing,
      project.audio
    );
    if (newDesc.trim()) {
      created.description = newDesc.trim();
    }
    const updated = await loadAllBrandKitsAsync();
    setKits(updated);
    setNewName('');
    setNewDesc('');
    setStatusMsg(`تم حفظ الهوية «${created.name}» مع التصميم والصوت المحيطي ✓`);
  };

  const handleApplyKit = (kit: ChannelBrandKit) => {
    const nextProject = applyBrandKitToProject(project, kit);
    onApplyProject(
      nextProject,
      `تم تفعيل هوية «${kit.name}» على كامل المشاهد والصوت ✓`
    );
    onClose();
  };

  const handleToggleBind = (kit: ChannelBrandKit) => {
    const nextId = boundId === kit.id ? null : kit.id;
    bindBrandKitToWorkspace(workspaceType, nextId);
    setBoundId(nextId);
    setStatusMsg(
      nextId
        ? `تم تثبيت «${kit.name}» تلقائياً لجميع مشاريع ${workspaceMeta.shortLabel} الجديدة ✓`
        : `تم إلغاء الربط التلقائي لقسم ${workspaceMeta.shortLabel}`
    );
  };

  const handleDeleteCustom = async (kit: ChannelBrandKit) => {
    if (kit.isBuiltIn) return;
    await deleteBrandKitAsync(kit.id);
    const updated = await loadAllBrandKitsAsync();
    setKits(updated);
    setBoundId(getBoundBrandKitId(workspaceType));
    setStatusMsg(`تم حذف الهوية «${kit.name}»`);
  };

  const customKits = kits.filter((k) => !k.isBuiltIn);
  const starterKits = kits.filter((k) => k.isBuiltIn);

  const renderKitCard = (kit: ChannelBrandKit) => {
    const isBound = boundId === kit.id;
    const isRecommended = kit.recommendedWorkspaces?.includes(workspaceType);
    const ambientMeta = AMBIENT_SOUND_PRESETS.find((a) => a.id === kit.ambientPreset);
    const musicMeta = BUILTIN_BG_MUSIC_OPTIONS.find((m) => m.id === kit.bgMusicPreset);

    return (
      <div
        key={kit.id}
        className={`flex flex-col justify-between gap-3 p-3.5 rounded-xl border transition-colors ${
          isBound
            ? 'bg-[#00B050]/10 border-[#00B050]'
            : 'bg-[var(--surface)] border-[var(--pline)] hover:border-[var(--gold)]/70'
        }`}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {kit.brandLogoDataUrl ? (
                <img
                  src={kit.brandLogoDataUrl}
                  alt={kit.name}
                  className="w-8 h-8 rounded-lg object-cover border border-[var(--pline)] shrink-0"
                />
              ) : (
                <div
                  className="w-8 h-8 rounded-lg border border-white/20 flex items-center justify-center shrink-0 text-xs font-extrabold"
                  style={{
                    backgroundColor: kit.questionBoxColor,
                    color: kit.questionTextColor,
                  }}
                >
                  {(kit.brandChannelName || kit.name).slice(0, 1)}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-extrabold text-[var(--ptxt)] truncate">
                  {kit.name}
                </h3>
                <p className="text-[11px] text-[var(--pmuted)] truncate">
                  {kit.brandHandleText || kit.brandChannelName || 'بدون معرف قناة'}
                  {isRecommended ? ' · مقترحة لهذا القسم' : ''}
                </p>
              </div>
            </div>

            {!kit.isBuiltIn && (
              <button
                type="button"
                onClick={() => void handleDeleteCustom(kit)}
                title="حذف الهوية"
                aria-label={`حذف ${kit.name}`}
                className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {kit.description && (
            <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
              {kit.description}
            </p>
          )}

          {/* Color palette strip + unboxed metadata */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--pmuted)] pt-0.5">
            <span className="inline-flex items-center gap-1" aria-label="ألوان الهوية">
              <span
                className="w-3 h-3 rounded-sm border border-white/25"
                style={{ backgroundColor: kit.solidBgColor }}
              />
              <span
                className="w-3 h-3 rounded-sm border border-white/25"
                style={{ backgroundColor: kit.questionBoxColor }}
              />
              <span
                className="w-3 h-3 rounded-sm border border-white/25"
                style={{ backgroundColor: kit.optionLabelBgColor }}
              />
            </span>
            <span aria-hidden="true">·</span>
            <span>خط {kit.fontFamily}</span>
            {kit.thinkingDuration && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">{kit.thinkingDuration} ث</span>
              </>
            )}
          </div>

          {(ambientMeta && ambientMeta.id !== 'none') ||
          (musicMeta && musicMeta.id !== 'none') ? (
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--ptxt)]/80">
              {ambientMeta && ambientMeta.id !== 'none' && (
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3 text-[#00B050]" />
                  <span>{ambientMeta.label}</span>
                </span>
              )}
              {musicMeta && musicMeta.id !== 'none' && (
                <span className="inline-flex items-center gap-1">
                  <Music className="w-3 h-3 text-[var(--gold)]" />
                  <span>{musicMeta.label.split('(')[0].trim()}</span>
                </span>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--pline)]">
          <button
            type="button"
            onClick={() => handleApplyKit(kit)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>تفعيل على المشروع</span>
          </button>
          <button
            type="button"
            onClick={() => handleToggleBind(kit)}
            title={`تثبيت تلقائي لمشاريع ${workspaceMeta.shortLabel} الجديدة`}
            className={`flex items-center gap-1 py-2 px-2.5 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isBound
                ? 'bg-[var(--panel)] border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            {isBound ? <Lock className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            <span>{isBound ? 'مثبتة للقسم' : 'تثبيت للقسم'}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--pline)] text-[var(--ptxt)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--pline)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crown className="w-5 h-5 text-[var(--gold)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                هويات القنوات السريعة (Brand Kits)
              </h2>
              <p className="text-[11px] text-[var(--pmuted)] truncate">
                تبديل كامل التصميم والشعار والألوان والصوت المحيطي بضغطة واحدة · قسم{' '}
                {workspaceMeta.shortLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg border border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 overscroll-contain">
          {statusMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#00B050]/12 border border-[#00B050]/45 text-xs font-semibold text-[#00B050] dark:text-[#6ee7b7]">
              {statusMsg}
            </div>
          )}

          {/* Save Current Project as Brand Kit */}
          <form
            onSubmit={(e) => void handleSaveCurrent(e)}
            className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[var(--ptxt)]">
                حفظ إعدادات المشروع الحالي كهوية قناة قابلة لإعادة الاستخدام
              </span>
              <span className="text-[10.5px] text-[var(--pmuted)]">
                تشمل الشعار + الخط + الألوان + الصوت المحيطي
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="اسم الهوية (مثلاً: قناتي الدينية)"
                className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="وصف مختصر (اختياري)"
                className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
              <button
                type="submit"
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>حفظ الهوية الحالية</span>
              </button>
            </div>
          </form>

          {/* Custom Saved Kits */}
          {customKits.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-extrabold text-[var(--ptxt)]">
                هوياتك المحفوظة ({customKits.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {customKits.map(renderKitCard)}
              </div>
            </section>
          )}

          {/* Curated Starter Kits */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[var(--gold)]">
              قوالب هويات جاهزة للتبديل الفوري ({starterKits.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {starterKits.map(renderKitCard)}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
