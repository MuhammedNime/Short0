import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Film,
  Layers,
  Scissors,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  ProjectSummary,
  listProjectsFromStore,
  loadProjectById,
  saveProjectToStore,
  saveProjectsToLibraryBatch,
} from '../storage/projectStore';
import { QuizProject, VideoAspectRatio } from '../types/quiz';
import {
  CompilationBuildResult,
  buildCompilationProject,
  formatYouTubeTimestamp,
  sliceLongformIntoShorts,
  splitProjectIntoSeriesParts,
} from '../utils/compilationBuilder';

interface CompilationBuilderModalProps {
  isOpen: boolean;
  currentProject: QuizProject;
  onClose: () => void;
  onBeforeSwitchProject?: () => Promise<void>;
  onSelectProject: (proj: QuizProject) => void;
}

export const CompilationBuilderModal: React.FC<CompilationBuilderModalProps> = ({
  isOpen,
  currentProject,
  onClose,
  onBeforeSwitchProject,
  onSelectProject,
}) => {
  const [activeTab, setActiveTab] = useState<'compile' | 'split' | 'shortsSlice'>('compile');
  const [summaries, setSummaries] = useState<ProjectSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([currentProject.id]);
  const [title, setTitle] = useState('ماراثون تحدي العباقرة الشامل');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [includeRoundDividers, setIncludeRoundDividers] = useState(true);
  const [enableIqLadder, setEnableIqLadder] = useState(true);
  const [isBuilding, setIsBuilding] = useState(false);
  const [compileResult, setCompileResult] = useState<CompilationBuildResult | null>(null);
  const [copiedChapters, setCopiedChapters] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Series splitter state
  const maxParts = Math.max(2, Math.min(6, currentProject.slides.length));
  const [partsCount, setPartsCount] = useState<number>(Math.min(3, maxParts));
  const [cliffhangerLastQuestion, setCliffhangerLastQuestion] = useState(true);
  const [generatedParts, setGeneratedParts] = useState<QuizProject[]>([]);

  // Auto-Shorts Slicer state (Longform 16:9 -> 9:16 Shorts)
  const [slidesPerShort, setSlidesPerShort] = useState<number>(3);
  const [sliceCliffhanger, setSliceCliffhanger] = useState<boolean>(true);
  const [sliceCtas, setSliceCtas] = useState<boolean>(true);
  const [generatedShorts, setGeneratedShorts] = useState<QuizProject[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setErrorMsg('');
    setCompileResult(null);
    setGeneratedParts([]);
    setGeneratedShorts([]);
    setCopiedChapters(false);
    setPartsCount((prev) => Math.max(2, Math.min(maxParts, prev)));

    void (async () => {
      if (onBeforeSwitchProject) {
        await onBeforeSwitchProject();
      }
      const list = await listProjectsFromStore();
      if (!active) return;
      setSummaries(list);
      const defaults = list.slice(0, Math.min(3, list.length)).map((p) => p.id);
      setSelectedIds(defaults.length > 0 ? defaults : [currentProject.id]);
    })();

    return () => {
      active = false;
    };
  }, [isOpen, currentProject.id, maxParts, onBeforeSwitchProject]);

  if (!isOpen) return null;

  const toggleProject = (id: string) => {
    setCompileResult(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const moveSelected = (id: string, dir: -1 | 1) => {
    setCompileResult(null);
    setSelectedIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleBuildCompilation = async () => {
    if (selectedIds.length === 0) {
      setErrorMsg('يرجى اختيار مشروع واحد على الأقل للتجميع.');
      return;
    }
    setIsBuilding(true);
    setErrorMsg('');
    try {
      const loadedList: QuizProject[] = [];
      for (const id of selectedIds) {
        if (id === currentProject.id) {
          loadedList.push(currentProject);
        } else {
          const loaded = await loadProjectById(id);
          if (loaded) loadedList.push(loaded);
        }
      }
      if (loadedList.length === 0) {
        throw new Error('تعذّر تحميل المشاريع المختارة.');
      }
      const res = buildCompilationProject(loadedList, {
        title,
        aspectRatio,
        includeRoundDividers,
        enableIqLadder,
      });
      await saveProjectToStore(res.project);
      setCompileResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تجميع الماراثون.');
    } finally {
      setIsBuilding(false);
    }
  };

  const handleCopyChapters = async () => {
    if (!compileResult?.chaptersText) return;
    try {
      await navigator.clipboard.writeText(compileResult.chaptersText);
      setCopiedChapters(true);
      window.setTimeout(() => setCopiedChapters(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSplitSeries = async () => {
    if (currentProject.slides.length < 2) {
      setErrorMsg('يحتاج التقسيم إلى مشروع يحتوي على سؤالين على الأقل.');
      return;
    }
    setIsBuilding(true);
    setErrorMsg('');
    try {
      if (onBeforeSwitchProject) {
        await onBeforeSwitchProject();
      }
      const parts = splitProjectIntoSeriesParts(currentProject, {
        partsCount,
        cliffhangerLastQuestion,
      });
      await saveProjectsToLibraryBatch(parts);
      setGeneratedParts(parts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تقسيم المشروع إلى أجزاء.');
    } finally {
      setIsBuilding(false);
    }
  };

  const handleSliceIntoShorts = async () => {
    if (currentProject.slides.length < 1) {
      setErrorMsg('لا توجد شرائح صالحة لاستخراج مقاطع شورتس منها.');
      return;
    }
    setIsBuilding(true);
    setErrorMsg('');
    try {
      if (onBeforeSwitchProject) {
        await onBeforeSwitchProject();
      }
      const shorts = sliceLongformIntoShorts(currentProject, {
        slidesPerShort,
        cliffhangerLastQuestion: sliceCliffhanger,
        injectEscalationCtas: sliceCtas,
      });
      if (shorts.length === 0) {
        throw new Error('لم يتم العثور على أسئلة/ألغاز صالحة غير بطاقات الفواصل.');
      }
      await saveProjectsToLibraryBatch(shorts);
      setGeneratedShorts(shorts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تقطيع المشروع لمقاطع شورتس.');
    } finally {
      setIsBuilding(false);
    }
  };

  const selectedSummaries = selectedIds
    .map((id) => summaries.find((s) => s.id === id))
    .filter((s): s is ProjectSummary => Boolean(s));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
      dir="rtl"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--pline)] text-[var(--ptxt)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--pline)] bg-[var(--surface)]">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-[#00B050]" />
            <div>
              <h2 className="text-sm font-extrabold">مصنع فيديوهات يوتيوب (تجميع 16:9 وتقسيم السلاسل)</h2>
              <p className="text-[11px] text-[var(--pmuted)]">
                ادمج شورتاتك في فيديو طويل مع فصول تلقائية، أو قسّم اختباراً طويلاً لسلسلة أجزاء مترابطة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg hover:bg-[var(--panel)] text-[var(--pmuted)] hover:text-[var(--ptxt)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-3 gap-2 px-5 pt-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('compile');
              setErrorMsg('');
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl border text-[11px] sm:text-xs font-extrabold transition-colors cursor-pointer ${
              activeTab === 'compile'
                ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>تجميع طويل (16:9)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('split');
              setErrorMsg('');
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl border text-[11px] sm:text-xs font-extrabold transition-colors cursor-pointer ${
              activeTab === 'split'
                ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Scissors className="w-3.5 h-3.5 shrink-0" />
            <span>سلسلة أجزاء</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('shortsSlice');
              setErrorMsg('');
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl border text-[11px] sm:text-xs font-extrabold transition-colors cursor-pointer ${
              activeTab === 'shortsSlice'
                ? 'bg-[var(--gold)]/18 border-[var(--gold)] text-[var(--gold)]'
                : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>تقطيع لشورتس 9:16 ⚡</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs font-bold text-rose-400">
              {errorMsg}
            </div>
          )}

          {activeTab === 'compile' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="sm:col-span-2 flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">عنوان الفيديو المجمع</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="ماراثون تحدي العباقرة الشامل"
                    className="px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs font-bold focus:border-[#00B050] focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">الأبعاد</span>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as VideoAspectRatio)}
                    className="px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-xs font-bold focus:border-[#00B050] focus:outline-none"
                  >
                    <option value="16:9">16:9 أفقي (يوتيوب طويل)</option>
                    <option value="9:16">9:16 عمودي (شورتس/ريلز)</option>
                    <option value="1:1">1:1 مربع</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
                  <span className="text-xs font-bold">إضافة بطاقات فصل بين الجولات</span>
                  <input
                    type="checkbox"
                    checked={includeRoundDividers}
                    onChange={(e) => setIncludeRoundDividers(e.target.checked)}
                    className="w-4 h-4 accent-[#00B050] cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
                  <span className="text-xs font-bold">تفعيل عداد الذكاء التراكمي (IQ)</span>
                  <input
                    type="checkbox"
                    checked={enableIqLadder}
                    onChange={(e) => setEnableIqLadder(e.target.checked)}
                    className="w-4 h-4 accent-[#00B050] cursor-pointer"
                  />
                </label>
              </div>

              {/* Project Picker */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--pmuted)]">
                    اختر المشاريع للدمج ({selectedIds.length} محدد)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(summaries.map((s) => s.id))}
                      className="text-[11px] font-bold text-[#00B050] hover:underline cursor-pointer"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-[11px] font-bold text-[var(--pmuted)] hover:underline cursor-pointer"
                    >
                      مسح
                    </button>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5 p-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                  {summaries.map((proj) => {
                    const checked = selectedIds.includes(proj.id);
                    const orderIdx = selectedIds.indexOf(proj.id);
                    return (
                      <div
                        key={proj.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors ${
                          checked
                            ? 'bg-[#00B050]/12 border-[#00B050]/50'
                            : 'bg-[var(--panel)] border-[var(--pline)]'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProject(proj.id)}
                            className="w-4 h-4 accent-[#00B050] cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{proj.name}</div>
                            <div className="text-[10px] text-[var(--pmuted)] font-mono-nums">
                              {proj.slideCount} شرائح · {proj.aspectRatio}
                            </div>
                          </div>
                        </label>

                        {checked && (
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-mono-nums font-bold text-[#00B050] px-1.5">
                              #{orderIdx + 1}
                            </span>
                            <button
                              type="button"
                              disabled={orderIdx === 0}
                              onClick={() => moveSelected(proj.id, -1)}
                              className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] disabled:opacity-35 cursor-pointer"
                              title="أعلى"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={orderIdx === selectedIds.length - 1}
                              onClick={() => moveSelected(proj.id, 1)}
                              className="p-1 rounded bg-[var(--surface)] border border-[var(--pline)] disabled:opacity-35 cursor-pointer"
                              title="أسفل"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {selectedSummaries.length > 0 && (
                  <div className="text-[11px] text-[var(--pmuted)]">
                    الترتيب النهائي:{' '}
                    {selectedSummaries.map((s, idx) => `${idx + 1}. ${s.name}`).join('  ←  ')}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isBuilding || selectedIds.length === 0}
                onClick={() => void handleBuildCompilation()}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-55 text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {isBuilding
                    ? 'جارٍ تجميع الماراثون...'
                    : `بناء وحفظ الفيديو المجمع (${selectedIds.length} جولات)`}
                </span>
              </button>

              {compileResult && (
                <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[#00B050]/10 border border-[#00B050]/45">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                      تم بناء الماراثون ({compileResult.project.slides.length} شريحة · المدة{' '}
                      {formatYouTubeTimestamp(compileResult.totalDurationSec)})
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyChapters()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] font-bold hover:border-[#00B050] cursor-pointer"
                    >
                      {copiedChapters ? (
                        <Check className="w-3.5 h-3.5 text-[#00B050]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedChapters ? 'تم النسخ' : 'نسخ الفصول ليوتيوب'}</span>
                    </button>
                  </div>

                  <pre
                    dir="rtl"
                    className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] font-mono-nums whitespace-pre-wrap leading-relaxed"
                  >
                    {compileResult.chaptersText}
                  </pre>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(compileResult.project);
                      onClose();
                    }}
                    className="py-2 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-extrabold cursor-pointer"
                  >
                    فتح الفيديو المجمع في الاستوديو الآن
                  </button>
                </div>
              )}
            </>
          ) : activeTab === 'split' ? (
            <>
              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex flex-col gap-1">
                <div className="text-xs font-bold">
                  المشروع الحالي: <span className="text-[#00B050]">{currentProject.name}</span>
                </div>
                <div className="text-[11px] text-[var(--pmuted)] font-mono-nums">
                  عدد الشرائح القابلة للتقسيم: {currentProject.slides.length}
                </div>
              </div>

              {currentProject.slides.length < 2 ? (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs font-bold text-amber-300">
                  يحتاج التقسيم إلى مشروع يحتوي على سؤالين أو مشهدين على الأقل.
                </div>
              ) : (
                <>
                  <label className="flex flex-col gap-1.5 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>عدد الأجزاء المطلوبة (Shorts / Reels Series)</span>
                      <span className="font-mono-nums text-[#00B050]">{partsCount} أجزاء</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={maxParts}
                      step={1}
                      value={partsCount}
                      onChange={(e) => setPartsCount(parseInt(e.target.value, 10))}
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
                    <div>
                      <div className="text-xs font-bold">
                        تعليق الإجابة الأخيرة لتشويق المشاهد للجزء التالي 💬
                      </div>
                      <div className="text-[10.5px] text-[var(--pmuted)]">
                        يفعّل تشويق التعليقات على آخر سؤال في كل جزء غير أخير ويربطه بالجزء التالي
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={cliffhangerLastQuestion}
                      onChange={(e) => setCliffhangerLastQuestion(e.target.checked)}
                      className="w-4 h-4 accent-[#00B050] cursor-pointer shrink-0"
                    />
                  </label>

                  <button
                    type="button"
                    disabled={isBuilding}
                    onClick={() => void handleSplitSeries()}
                    className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-55 text-white text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    <Scissors className="w-4 h-4" />
                    <span>
                      {isBuilding
                        ? 'جارٍ التقسيم...'
                        : `توليد وحفظ ${partsCount} أجزاء مترابطة بالمكتبة`}
                    </span>
                  </button>
                </>
              )}

              {generatedParts.length > 0 && (
                <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-[#00B050]/10 border border-[#00B050]/45">
                  <div className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                    تم إنشاء وحفظ {generatedParts.length} أجزاء في مكتبة المشاريع:
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {generatedParts.map((part) => (
                      <div
                        key={part.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{part.name}</div>
                          <div className="text-[10px] text-[var(--pmuted)] font-mono-nums">
                            {part.slides.length} أسئلة
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProject(part);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#00B050] text-white text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          فتح الآن
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--gold)]/35 flex flex-col gap-1">
                <div className="text-xs font-extrabold text-[var(--ptxt)]">
                  محوّل الفيديوهات الطويلة إلى باقة شورتس 9:16 فيرالية ⚡
                </div>
                <div className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  يقوم بتحويل مشروعك الحالي ({currentProject.name}) إلى شورتس عمودية مستقلّة 9:16 بإزالة فواصل المنتصف تلقائياً وضبط أوقات اللعب السريعة وإضافة خطاف التشويق.
                </div>
              </div>

              <div className="flex flex-col gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>عدد الألغاز داخل كل شورتس</span>
                  <span className="font-mono-nums text-[#00B050]">{slidesPerShort} أسئلة</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setSlidesPerShort(num)}
                      className={`py-1.5 rounded-lg border text-xs font-mono-nums font-bold cursor-pointer transition-colors ${
                        slidesPerShort === num
                          ? 'bg-[#00B050] border-[#00B050] text-white'
                          : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                      }`}
                    >
                      {num === 3 ? '3 (تصاعدي 🏆)' : num}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
                <div>
                  <div className="text-xs font-bold">إضافة جمل تفاعل التصاعد (لايك 👍 · اشتراك 🔔 · تعليق 💬)</div>
                  <div className="text-[10.5px] text-[var(--pmuted)]">
                    يزوّد كل مستوى بدعوة تفاعل مخصصة بين الأسئلة
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={sliceCtas}
                  onChange={(e) => setSliceCtas(e.target.checked)}
                  className="w-4 h-4 accent-[#00B050] cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] cursor-pointer">
                <div>
                  <div className="text-xs font-bold">إخفاء حل السؤال الأخير في كل شورتس 💬</div>
                  <div className="text-[10.5px] text-[var(--pmuted)]">
                    يدفع المشاهدين لكتابة الحل في التعليقات وإعادة مشاهدة المقطع
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={sliceCliffhanger}
                  onChange={(e) => setSliceCliffhanger(e.target.checked)}
                  className="w-4 h-4 accent-[#00B050] cursor-pointer shrink-0"
                />
              </label>

              <button
                type="button"
                disabled={isBuilding}
                onClick={() => void handleSliceIntoShorts()}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-55 text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                <span>
                  {isBuilding
                    ? 'جارٍ التقطيع والحفظ...'
                    : 'توليد وحفظ باقة الشورتس 9:16 في المكتبة'}
                </span>
              </button>

              {generatedShorts.length > 0 && (
                <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-[#00B050]/10 border border-[#00B050]/45">
                  <div className="text-xs font-extrabold text-[#00B050] dark:text-[#6ee7b7]">
                    تم استخراج وحفظ {generatedShorts.length} مقاطع شورتس (9:16) بالمكتبة:
                  </div>
                  <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                    {generatedShorts.map((shortProj) => (
                      <div
                        key={shortProj.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{shortProj.name}</div>
                          <div className="text-[10px] text-[var(--pmuted)] font-mono-nums">
                            {shortProj.slides.length} ألغاز · 9:16 جاهز
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProject(shortProj);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#00B050] text-white text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          فتح الآن
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
