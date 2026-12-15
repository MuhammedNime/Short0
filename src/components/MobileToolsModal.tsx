import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderArchive,
  History,
  Loader2,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  getWebLoginBaseUrl,
  setWebLoginBaseUrl,
} from '../services/youtubeClient';
import {
  ExportHistoryEntry,
  clearExportsHistory,
  formatExportSizeMb,
  loadExportsHistory,
  removeExportHistoryEntry,
} from '../storage/exportsHistory';
import { listProjectsFromStore } from '../storage/projectStore';
import {
  TtsCacheStats,
  clearTtsAudioCacheAsync,
  getTtsCacheStatsAsync,
} from '../storage/ttsCache';
import {
  AppUpdateCheckResult,
  checkLatestAppUpdate,
} from '../utils/appUpdater';
import { triggerHaptic } from '../utils/haptics';
import {
  getInstalledAppVersionInfo,
  openExternalBrowserUrl,
} from '../utils/nativeDownload';
import { BackgroundProtectionControl } from './BackgroundProtectionControl';

export type MobileToolsTab = 'updates' | 'exports' | 'cache' | 'device';

interface MobileToolsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: MobileToolsTab;
}

function estimateLocalStorageBytes(): number {
  if (typeof window === 'undefined') return 0;
  try {
    let total = 0;
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const v = window.localStorage.getItem(k) || '';
      total += (k.length + v.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}

export const MobileToolsModal: React.FC<MobileToolsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'updates',
}) => {
  const [activeTab, setActiveTab] = useState<MobileToolsTab>(initialTab);
  const versionInfo = getInstalledAppVersionInfo();

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<AppUpdateCheckResult | null>(null);

  const [exportsList, setExportsList] = useState<ExportHistoryEntry[]>([]);
  const [ttsStats, setTtsStats] = useState<TtsCacheStats>({ entryCount: 0, estimatedBytes: 0 });
  const [projectCount, setProjectCount] = useState<number>(0);
  const [localStorageBytes, setLocalStorageBytes] = useState<number>(0);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNotice, setCacheNotice] = useState('');

  const [serverUrlInput, setServerUrlInput] = useState(() => getWebLoginBaseUrl());
  const [serverNotice, setServerNotice] = useState('');

  const refreshDiagnostics = useCallback(async () => {
    setExportsList(loadExportsHistory());
    setLocalStorageBytes(estimateLocalStorageBytes());
    const [tts, projects] = await Promise.all([
      getTtsCacheStatsAsync().catch(() => ({ entryCount: 0, estimatedBytes: 0 })),
      listProjectsFromStore().catch(() => []),
    ]);
    setTtsStats(tts);
    setProjectCount(projects.length);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setCacheNotice('');
    setServerNotice('');
    setServerUrlInput(getWebLoginBaseUrl());
    void refreshDiagnostics();
  }, [isOpen, initialTab, refreshDiagnostics]);

  if (!isOpen) return null;

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    triggerHaptic('medium');
    setCheckingUpdate(true);
    try {
      const res = await checkLatestAppUpdate();
      setUpdateResult(res);
      if (res.hasUpdate) {
        triggerHaptic('success');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleClearTtsCache = async () => {
    if (clearingCache) return;
    triggerHaptic('medium');
    setClearingCache(true);
    setCacheNotice('');
    try {
      const removed = await clearTtsAudioCacheAsync();
      await refreshDiagnostics();
      triggerHaptic('success');
      setCacheNotice(
        removed > 0
          ? `تم تنظيف ${removed} مقطع صوتي مؤقت (TTS) من الذاكرة بنجاح دون المساس بمشاريعك ✓`
          : 'كاش الصوتيات فارغ ونظيف بالفعل.'
      );
    } finally {
      setClearingCache(false);
    }
  };

  const handleSaveServerUrl = () => {
    triggerHaptic('light');
    setWebLoginBaseUrl(serverUrlInput);
    setServerUrlInput(getWebLoginBaseUrl());
    setServerNotice('تم حفظ عنوان الخادم بنجاح ✓');
  };

  const formatDate = (ts: number) => {
    try {
      return new Date(ts).toLocaleDateString('ar-EG', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl overflow-hidden text-[var(--ptxt)] max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[var(--pline)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#00B050]/15 border border-[#00B050]/40 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4 text-[#00B050]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold truncate">
                أدوات APK والتحديثات والصادرات
              </h3>
              <p className="text-[10.5px] text-[var(--pmuted)] font-mono-nums truncate">
                {versionInfo.packageName} · v{versionInfo.versionName} (#{versionInfo.versionCode})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 p-2 border-b border-[var(--pline)] bg-[var(--surface)] overflow-x-auto shrink-0">
          {(
            [
              { id: 'updates', label: 'التحديثات', icon: Sparkles },
              { id: 'exports', label: `الصادرات (${exportsList.length})`, icon: History },
              { id: 'cache', label: 'الذاكرة والكاش', icon: FolderArchive },
              { id: 'device', label: 'الجهاز والخادم', icon: Server },
            ] as { id: MobileToolsTab; label: string; icon: React.FC<{ className?: string }> }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setActiveTab(tab.id);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#00B050] text-white'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--panel)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'updates' && (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold">الإصدار المثبت حالياً</p>
                    <p className="text-[11px] text-[var(--pmuted)] mt-0.5">
                      حزمة كويز فورج برو الجديدة القابلة للتحديث المباشر
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#00B050]/15 border border-[#00B050]/40 text-[#00B050] dark:text-[#6ee7b7] text-xs font-extrabold font-mono-nums">
                    v{versionInfo.versionName}
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--pmuted)] font-mono-nums">
                  معرف الحزمة: {versionInfo.packageName} · رقم البناء: {versionInfo.versionCode}
                </p>
              </div>

              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleCheckUpdate()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer transition-colors"
              >
                {checkingUpdate ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>{checkingUpdate ? 'جارٍ فحص الإصدارات الجديدة...' : 'فحص التحديثات الآن'}</span>
              </button>

              {updateResult && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    updateResult.error
                      ? 'bg-rose-500/10 border-rose-500/35'
                      : updateResult.hasUpdate
                        ? 'bg-amber-500/12 border-amber-500/45'
                        : 'bg-[#00B050]/10 border-[#00B050]/35'
                  }`}
                >
                  {updateResult.error ? (
                    <p className="text-xs text-rose-400 font-bold">{updateResult.error}</p>
                  ) : updateResult.hasUpdate ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-amber-300">
                          يتوفر تحديث جديد جاهز: v{updateResult.latestVersion} 🎉
                        </p>
                        {updateResult.apkSizeBytes ? (
                          <span className="text-[10.5px] font-mono-nums text-[var(--pmuted)]">
                            {formatExportSizeMb(updateResult.apkSizeBytes)}
                          </span>
                        ) : null}
                      </div>
                      {updateResult.releaseNotes && (
                        <p className="text-[11px] text-[var(--ptxt)] leading-relaxed whitespace-pre-line max-h-28 overflow-y-auto">
                          {updateResult.releaseNotes}
                        </p>
                      )}
                      {updateResult.apkUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('medium');
                            openExternalBrowserUrl(updateResult.apkUrl!);
                          }}
                          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>تنزيل وتحديث APK مباشرة (v{updateResult.latestVersion})</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>أنت تستخدم أحدث إصدار من كويز فورج برو (v{updateResult.latestVersion}) ✓</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => openExternalBrowserUrl(updateResult.releaseUrl)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح صفحة الإصدارات على GitHub</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'exports' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold">سجل الصادرات الأخيرة ({exportsList.length})</p>
                  <p className="text-[11px] text-[var(--pmuted)]">
                    تُحفظ الفيديوهات تلقائياً في مجلد Movies/QuizForgePro على جهازك
                  </p>
                </div>
                {exportsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      clearExportsHistory();
                      setExportsList([]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-400 text-[11px] font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>مسح السجل</span>
                  </button>
                )}
              </div>

              {exportsList.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-[var(--pline)] text-center text-xs text-[var(--pmuted)]">
                  لا توجد صادرات مسجلة بعد. عند تصدير أي فيديو أو عرض ستظهر تفاصيله هنا.
                </div>
              ) : (
                <div className="space-y-2">
                  {exportsList.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-extrabold truncate">{item.fileName}</p>
                        <p className="text-[11px] text-[var(--pmuted)] truncate">
                          {item.projectName}
                          {item.aspectRatio ? ` · ${item.aspectRatio}` : ''}
                          {item.durationSec ? ` · ${item.durationSec.toFixed(1)}ث` : ''}
                          {` · ${formatExportSizeMb(item.sizeBytes)}`}
                        </p>
                        <p className="text-[10px] text-[var(--pmuted)]">
                          {formatDate(item.createdAt)}
                          {item.savedLocation ? ` · ${item.savedLocation}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExportsList(removeExportHistoryEntry(item.id))}
                        aria-label="حذف من السجل"
                        className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'cache' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                  <p className="text-[10.5px] text-[var(--pmuted)]">كاش التعليق الصوتي (TTS)</p>
                  <p className="text-sm font-extrabold font-mono-nums mt-1">
                    {ttsStats.entryCount} مقطع ({formatExportSizeMb(ttsStats.estimatedBytes)})
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                  <p className="text-[10.5px] text-[var(--pmuted)]">المشاريع المحفوظة</p>
                  <p className="text-sm font-extrabold font-mono-nums mt-1">{projectCount} مشروع</p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                  <p className="text-[10.5px] text-[var(--pmuted)]">إعدادات التطبيق</p>
                  <p className="text-sm font-extrabold font-mono-nums mt-1">
                    {formatExportSizeMb(localStorageBytes)}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] space-y-2.5">
                <p className="text-xs font-extrabold">تنظيف الملفات المؤقتة بأمان</p>
                <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  يمسح كاش المقاطع الصوتية المخزنة مؤقتاً لتحرير مساحة الهاتف وتسريع الأداء، مع إبقاء جميع مشاريعك وبنك الأسئلة كما هي تماماً.
                </p>
                <button
                  type="button"
                  disabled={clearingCache}
                  onClick={() => void handleClearTtsCache()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold cursor-pointer"
                >
                  {clearingCache ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>مسح كاش الصوتيات المؤقت (TTS)</span>
                </button>
                {cacheNotice && (
                  <p className="text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                    {cacheNotice}
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'device' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] space-y-2.5">
                <p className="text-xs font-extrabold">حماية العمل في الخلفية والبطارية</p>
                <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  لاستمرار تصدير الفيديوهات الطويلة على الهاتف دون توقف عند إطفاء الشاشة، فعّل استثناء البطارية للتطبيق.
                </p>
                <BackgroundProtectionControl />
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] space-y-2.5">
                <p className="text-xs font-extrabold">عنوان خادم الويب لربط يوتيوب والمزامنة (APK)</p>
                <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                  يستخدمه التطبيق عند فتح المتصفح لتسجيل دخول YouTube وإعادتك للتطبيق تلقائياً.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    dir="ltr"
                    value={serverUrlInput}
                    onChange={(e) => setServerUrlInput(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-xs font-mono-nums focus:outline-none focus:border-[#00B050]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveServerUrl}
                    className="px-3.5 py-2 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-extrabold cursor-pointer shrink-0"
                  >
                    حفظ
                  </button>
                </div>
                {serverNotice && (
                  <p className="text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                    {serverNotice}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
