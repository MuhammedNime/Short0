import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, Eye, Image, Sparkles, Wand2, X, Youtube } from 'lucide-react';
import {
  ThumbnailLayoutStyle,
  ThumbnailRenderConfig,
  ThumbnailStickerId,
  exportCustomThumbnailBlob,
  renderQuizThumbnailCanvas,
} from '../canvas/thumbnailRenderer';
import { QuizProject, getActiveExportSlides, getTotalDuration } from '../types/quiz';
import { generateAiViralHooks } from '../services/aiClient';
import { saveOrDownloadBlob } from '../utils/nativeDownload';

interface ThumbnailStudioModalProps {
  isOpen: boolean;
  project: QuizProject;
  activeSlideIndex: number;
  hasAttachedThumbnail: boolean;
  onClose: () => void;
  onAttachForYouTube: (blob: Blob, previewDataUrl: string) => void;
  onClearAttachedThumbnail: () => void;
}

interface AiThumbnailSuggestion {
  label: string;
  badgeText: string;
  headline: string;
  subline: string;
  layoutStyle: ThumbnailLayoutStyle;
  stickerId: ThumbnailStickerId;
  badgeBgColor: string;
}

const BADGE_PRESETS = [
  '90% يخطئون! 🤯',
  'تحدي العباقرة! 🧠',
  'اختبر معلوماتك 🕌',
  'هل تعرف الجواب؟ 🔥',
  'تحدي الأساطير 🏆',
];

const LAYOUT_OPTIONS: { id: ThumbnailLayoutStyle; label: string }[] = [
  { id: 'classic', label: 'كلاسيكي 🎯' },
  { id: 'vsSplit', label: 'مواجهة VS ⚡' },
  { id: 'mysteryCard', label: 'بطاقة الغموض 🕵️' },
];

const STICKER_OPTIONS: { id: ThumbnailStickerId; label: string }[] = [
  { id: 'none', label: 'بدون ملصق' },
  { id: 'redArrow', label: 'سهم أحمر ↗️' },
  { id: 'focusCircle', label: 'دائرة تركيز ⭕' },
  { id: 'fail99', label: '99% يفشلون ❌' },
  { id: 'genius1', label: '1% عباقرة 🧠' },
  { id: 'shockedEmoji', label: 'صدمة 🤯' },
  { id: 'fireStreak', label: 'ترند 🔥' },
];

function formatDurationBadge(sec: number): string {
  const s = Math.max(1, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const ThumbnailStudioModal: React.FC<ThumbnailStudioModalProps> = ({
  isOpen,
  project,
  activeSlideIndex,
  hasAttachedThumbnail,
  onClose,
  onAttachForYouTube,
  onClearAttachedThumbnail,
}) => {
  const activeSlide = project.slides[activeSlideIndex] ?? project.slides[0];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [config, setConfig] = useState<ThumbnailRenderConfig>(() => ({
    aspectRatio: project.template.aspectRatio === '16:9' ? '16:9' : '16:9',
    headline: activeSlide?.question || 'اختبر ذكاءك في هذا التحدي!',
    subline:
      project.slides.length > 1
        ? `${project.slides.length} أسئلة سريعة — هل تحلها كلها؟`
        : 'اكتب إجابتك في التعليقات!',
    badgeText: 'تحدي الذكاء! 🧠',
    badgeBgColor: '#F59E0B',
    headlineColor: '#FFFFFF',
    includeSlideImage: Boolean(activeSlide?.imageDataUrl),
    blurSlideImage: Boolean(
      activeSlide?.imageChallengeMode && activeSlide.imageChallengeMode !== 'normal'
    ),
    layoutStyle: 'classic',
    stickerId: 'none',
  }));

  const [statusNotice, setStatusNotice] = useState('');
  const [aiError, setAiError] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiVariants, setAiVariants] = useState<AiThumbnailSuggestion[]>([]);
  const [showFeedMockup, setShowFeedMockup] = useState(false);
  const [mockupDataUrl, setMockupDataUrl] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setConfig((prev) => ({
      ...prev,
      headline: activeSlide?.question || prev.headline,
      includeSlideImage: Boolean(activeSlide?.imageDataUrl),
      blurSlideImage: Boolean(
        activeSlide?.imageChallengeMode && activeSlide.imageChallengeMode !== 'normal'
      ),
    }));
    setStatusNotice('');
    setAiError('');
  }, [isOpen, activeSlide?.id]);

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    let cancelled = false;
    void renderQuizThumbnailCanvas(canvasRef.current, project.template, activeSlide, config)
      .then(() => {
        if (!cancelled && canvasRef.current) {
          try {
            setMockupDataUrl(canvasRef.current.toDataURL('image/jpeg', 0.85));
          } catch {
            // ignore tainted canvas preview fallback
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          // ignore transient render error
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, project.template, activeSlide, config]);

  if (!isOpen) return null;

  const totalSec = getTotalDuration(
    getActiveExportSlides(project.slides).length > 0
      ? getActiveExportSlides(project.slides)
      : project.slides,
    project.timing,
    project.audio,
    project.template
  );

  const handleAiSuggestThumbnails = async () => {
    setAiBusy(true);
    setAiError('');
    setStatusNotice('');
    try {
      const res = await generateAiViralHooks({
        questions: project.slides.slice(0, 6).map((s) => ({ question: s.question })),
        topic: project.name,
      });
      const hooks = res.hooks;
      const built: AiThumbnailSuggestion[] = [
        {
          label: 'تصميم الصدمة والفضول 🔥',
          badgeText: '99% يخطئون! 🤯',
          headline: hooks[0] || config.headline,
          subline: `${project.slides.length} تحديات نارية — جرّب الآن!`,
          layoutStyle: 'mysteryCard',
          stickerId: 'fail99',
          badgeBgColor: '#F59E0B',
        },
        {
          label: 'تصميم المواجهة العالية ⚡',
          badgeText: 'هل أنت مستعد؟ ⚡',
          headline: hooks[1] || hooks[0] || config.headline,
          subline: res.loopBridge || 'اكتب نتيجتك في التعليقات 👇',
          layoutStyle: 'vsSplit',
          stickerId: 'shockedEmoji',
          badgeBgColor: '#EF4444',
        },
        {
          label: 'تصميم التركيز والعبقرية 🧠',
          badgeText: 'للعباقرة فقط 🧠',
          headline: hooks[2] || hooks[0] || config.headline,
          subline: `${project.slides.length} أسئلة لاختبار مستواك الحقيقي`,
          layoutStyle: 'classic',
          stickerId: 'genius1',
          badgeBgColor: '#10B981',
        },
      ];
      setAiVariants(built);
      setConfig((prev) => ({
        ...prev,
        badgeText: built[0].badgeText,
        headline: built[0].headline,
        subline: built[0].subline,
        layoutStyle: built[0].layoutStyle,
        stickerId: built[0].stickerId,
        badgeBgColor: built[0].badgeBgColor,
      }));
      setStatusNotice('تم توليد 3 أغلفة مقترحة بالذكاء الاصطناعي — اضغط على أي تصميم لتجربته!');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذر توليد اقتراحات الأغلفة بالذكاء.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleDownloadPng = async () => {
    setBusy(true);
    setStatusNotice('');
    try {
      const out = await exportCustomThumbnailBlob(project.template, activeSlide, config, 'image/png');
      if (!out) return;
      await saveOrDownloadBlob(
        out.blob,
        `thumbnail-${config.aspectRatio === '16:9' ? '1280x720' : '1080x1920'}.png`,
        'image/png'
      );
      setStatusNotice('تم حفظ صورة الغلاف PNG على جهازك بنجاح!');
    } finally {
      setBusy(false);
    }
  };

  const handleAttachToYouTube = async () => {
    setBusy(true);
    setStatusNotice('');
    try {
      // YouTube thumbnail API uses max 2MB JPEG/PNG — JPEG 94% keeps high crispness under 350KB
      const out = await exportCustomThumbnailBlob(project.template, activeSlide, config, 'image/jpeg');
      if (!out) return;
      onAttachForYouTube(out.blob, out.dataUrl);
      setStatusNotice('تم اعتماد الغلاف وسيُرفع تلقائياً مع الفيديو على YouTube!');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[94dvh] rounded-2xl bg-[var(--panel)] border border-[var(--pline)] text-[var(--ptxt)] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[var(--pline)] shrink-0">
          <div className="flex items-center gap-2">
            <Image className="w-5 h-5 text-[var(--gold)]" />
            <h3 className="text-sm sm:text-base font-extrabold">
              استوديو تصميم الغلاف المصغّر (YouTube Thumbnail)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--surface)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4">
          {/* Live Canvas Preview + Optional YouTube Home Mockup */}
          <div className="flex flex-col gap-2.5 items-center justify-start p-3 rounded-2xl bg-[var(--surface)] border border-[var(--pline)]">
            <div className="w-full flex items-center justify-between gap-2 text-[11px] text-[var(--pmuted)]">
              <span>معاينة حية بدقة يوتيوب الأصلية</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFeedMockup((v) => !v)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer transition-colors ${
                    showFeedMockup
                      ? 'bg-[#00B050] border-[#00B050] text-white'
                      : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[var(--gold)]'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>{showFeedMockup ? 'معاينة محرر الغلاف' : 'معاينة واجهة يوتيوب'}</span>
                </button>
                <span className="font-mono-nums font-bold text-[var(--gold)]">
                  {config.aspectRatio === '16:9' ? '1280 × 720' : '1080 × 1920'}
                </span>
              </div>
            </div>

            <div className="w-full flex items-center justify-center max-h-[400px] overflow-hidden rounded-xl bg-black/40 p-2">
              <canvas
                ref={canvasRef}
                className={`max-w-full max-h-[360px] w-auto h-auto rounded-lg shadow-lg ${
                  showFeedMockup ? 'hidden' : 'block'
                }`}
              />
              {showFeedMockup && mockupDataUrl && (
                <div className="w-full max-w-[380px] rounded-xl bg-[#0f0f0f] text-white p-2.5 border border-white/15 shadow-xl">
                  <div className="text-[10px] text-white/60 mb-1.5 font-bold">
                    محاكاة ظهور الفيديو في الصفحة الرئيسية ليوتيوب:
                  </div>
                  <div className="relative rounded-lg overflow-hidden bg-black aspect-video mb-2">
                    <img
                      src={mockupDataUrl}
                      alt="معاينة يوتيوب"
                      className="w-full h-full object-contain"
                    />
                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/85 text-white text-[10px] font-mono-nums font-bold">
                      {formatDurationBadge(totalSec)}
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00B050] to-emerald-700 flex items-center justify-center text-xs font-extrabold shrink-0">
                      {(project.template.brandChannelName || 'ق').slice(0, 1)}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-bold leading-snug line-clamp-2">
                        {config.headline || project.name}
                      </span>
                      <span className="text-[10px] text-white/60 mt-0.5">
                        {project.template.brandChannelName || 'قناتك'} · 124 ألف مشاهدة · قبل ساعة
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* AI 3-Variant Hook & Layout Generator */}
            <div className="w-full flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiSuggestThumbnails()}
                className="flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-300 text-xs font-extrabold cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{aiBusy ? 'جارٍ ابتكار 3 أغلفة جذابة...' : 'اقتراح 3 أغلفة بالذكاء ✨'}</span>
              </button>

              {aiVariants.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {aiVariants.map((variant, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          badgeText: variant.badgeText,
                          headline: variant.headline,
                          subline: variant.subline,
                          layoutStyle: variant.layoutStyle,
                          stickerId: variant.stickerId,
                          badgeBgColor: variant.badgeBgColor,
                        }))
                      }
                      className="text-right p-2 rounded-xl bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] transition-colors cursor-pointer"
                    >
                      <div className="text-[10px] font-extrabold text-[var(--gold)] truncate">
                        {variant.label}
                      </div>
                      <div className="text-[11px] font-bold text-[var(--ptxt)] line-clamp-2 mt-0.5">
                        {variant.headline}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {aiError && (
                <div className="w-full px-3 py-2 rounded-xl bg-rose-500/12 border border-rose-500/40 text-xs font-bold text-rose-400">
                  {aiError}
                </div>
              )}

              {statusNotice && (
                <div className="w-full flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00B050]/14 border border-[#00B050]/45 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{statusNotice}</span>
                </div>
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <button
                type="button"
                onClick={() => setConfig((c) => ({ ...c, aspectRatio: '16:9' }))}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  config.aspectRatio === '16:9'
                    ? 'bg-[#00B050] text-white'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                غلاف عريض 16:9 (يوتيوب)
              </button>
              <button
                type="button"
                onClick={() => setConfig((c) => ({ ...c, aspectRatio: '9:16' }))}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  config.aspectRatio === '9:16'
                    ? 'bg-[#00B050] text-white'
                    : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                غلاف عمودي 9:16 (شورتس)
              </button>
            </div>

            {/* Layout Selector */}
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-[var(--ptxt)]">تصميم الخلفية (Layout)</span>
              <div className="grid grid-cols-3 gap-1.5">
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, layoutStyle: opt.id }))}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                      (config.layoutStyle || 'classic') === opt.id
                        ? 'bg-[#00B050] border-[#00B050] text-white'
                        : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* CTR Stickers */}
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-[var(--ptxt)]">ملصقات الجذب البصرية (Stickers)</span>
              <div className="flex flex-wrap gap-1">
                {STICKER_OPTIONS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, stickerId: st.id }))}
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                      (config.stickerId || 'none') === st.id
                        ? 'bg-amber-500 border-amber-500 text-slate-950'
                        : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-bold text-[var(--ptxt)]">الشارة التحفيزية (أعلى الغلاف)</span>
              <input
                type="text"
                value={config.badgeText}
                onChange={(e) => setConfig((c) => ({ ...c, badgeText: e.target.value }))}
                placeholder="اتركه فارغاً لإخفاء الشارة..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {BADGE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, badgeText: preset }))}
                    className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--pline)] hover:border-[var(--gold)] text-[10px] font-bold text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold text-[var(--ptxt)]">العنوان العريض على الغلاف</span>
              <textarea
                rows={2}
                value={config.headline}
                onChange={(e) => setConfig((c) => ({ ...c, headline: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none resize-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold text-[var(--ptxt)]">سطر فرعي تشويقي (أسفل العنوان)</span>
              <input
                type="text"
                value={config.subline}
                onChange={(e) => setConfig((c) => ({ ...c, subline: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
              <span className="text-xs font-bold">ألوان الغلاف (لون الشارة / لون النص)</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={config.badgeBgColor}
                  onChange={(e) => setConfig((c) => ({ ...c, badgeBgColor: e.target.value }))}
                  title="لون الشارة والإطار"
                  className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                />
                <input
                  type="color"
                  value={config.headlineColor}
                  onChange={(e) => setConfig((c) => ({ ...c, headlineColor: e.target.value }))}
                  title="لون النص الرئيسي"
                  className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>

            {activeSlide?.imageDataUrl && (
              <div className="flex flex-col gap-1.5 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.includeSlideImage}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, includeSlideImage: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#00B050]"
                  />
                  <span>تضمين صورة السؤال داخل الغلاف</span>
                </label>
                {config.includeSlideImage && (
                  <label className="flex items-center gap-2 text-[11px] text-[var(--pmuted)] cursor-pointer pr-6">
                    <input
                      type="checkbox"
                      checked={config.blurSlideImage}
                      onChange={(e) =>
                        setConfig((c) => ({ ...c, blurSlideImage: e.target.checked }))
                      }
                      className="w-3.5 h-3.5 accent-[#00B050]"
                    />
                    <span>تمويه الصورة بعلامة استفهام تشويقية (؟)</span>
                  </label>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAttachToYouTube()}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                <Youtube className="w-4 h-4" />
                <span>اعتماد كغلاف للرفع المباشر على YouTube</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDownloadPng()}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--gold)] hover:brightness-105 disabled:opacity-50 text-black text-xs font-extrabold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل الغلاف PNG</span>
                </button>
                {hasAttachedThumbnail ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearAttachedThumbnail();
                      setStatusNotice('تمت إزالة الغلاف المخصص عن الرفع.');
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-rose-500/12 border border-rose-500/40 text-rose-400 text-xs font-bold cursor-pointer"
                  >
                    <span>إلغاء اعتماد الغلاف</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((c) => ({
                        ...c,
                        badgeText: BADGE_PRESETS[Math.floor(Math.random() * BADGE_PRESETS.length)],
                      }))
                    }
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-xs font-bold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
                    <span>تغيير عبارة الجذب</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
