import React, { useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Gamepad2,
  Image as ImageIcon,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { YoutubePublishKit, generateYoutubePublishKit } from '../services/aiClient';
import {
  YouTubeChannelInfo,
  YouTubePlaylistItem,
  YouTubePrivacyStatus,
  getWebLoginBaseUrl,
  getYouTubeNativeMode,
  launchWebLinkLoginForApk,
  setWebLoginBaseUrl,
} from '../services/youtubeClient';
import { QuizProject } from '../types/quiz';
import { buildChallengeShareUrlAsync } from '../utils/challengeShare';
import { generateYouTubeChaptersFromProject } from '../utils/compilationBuilder';
import { buildOfflineTitleVariants, evaluateShortsTitleFit } from '../utils/videoRetention';

import { GoogleSignInButton } from './GoogleSignInButton';
export { GoogleSignInButton };

interface YouTubePublishPanelProps {
  project: QuizProject;
  publishKit: YoutubePublishKit;
  tagsInput: string;
  onUpdatePublishKit: (updater: (prev: YoutubePublishKit) => YoutubePublishKit) => void;
  onUpdateTagsInput: (val: string) => void;
  onResetDefaultKit: () => void;
  ytConnected: boolean;
  ytChannel: YouTubeChannelInfo | null;
  ytEmail: string | null;
  ytPlaylists: YouTubePlaylistItem[];
  selectedPlaylistId: string;
  onSelectPlaylistId: (id: string) => void;
  ytPrivacy: YouTubePrivacyStatus;
  onChangePrivacy: (privacy: YouTubePrivacyStatus) => void;
  ytUseSchedule: boolean;
  onChangeUseSchedule: (useSchedule: boolean) => void;
  ytScheduleLocal: string;
  onChangeScheduleLocal: (val: string) => void;
  ytAutoPostComment: boolean;
  onChangeAutoPostComment: (autoPost: boolean) => void;
  isConnectingYt: boolean;
  ytAuthError: string;
  onConnectYouTube: () => void;
  onDisconnectYouTube: () => void;
  onOpenExport: () => void;
  customThumbnailPreviewUrl?: string | null;
  onOpenThumbnailStudio?: () => void;
  onOpenCalendar?: () => void;
  onPreviewInteractiveChallenge?: (challengeUrl: string) => void;
}

export const YouTubePublishPanel: React.FC<YouTubePublishPanelProps> = ({
  project,
  publishKit,
  tagsInput,
  onUpdatePublishKit,
  onUpdateTagsInput,
  onResetDefaultKit,
  ytConnected,
  ytChannel,
  ytEmail,
  ytPlaylists,
  selectedPlaylistId,
  onSelectPlaylistId,
  ytPrivacy,
  onChangePrivacy,
  ytUseSchedule,
  onChangeUseSchedule,
  ytScheduleLocal,
  onChangeScheduleLocal,
  ytAutoPostComment,
  onChangeAutoPostComment,
  isConnectingYt,
  ytAuthError,
  onConnectYouTube,
  onDisconnectYouTube,
  onOpenExport,
  customThumbnailPreviewUrl,
  onOpenThumbnailStudio,
  onOpenCalendar,
  onPreviewInteractiveChallenge,
}) => {
  const [isGeneratingKit, setIsGeneratingKit] = useState(false);
  const [kitError, setKitError] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [webLoginUrl, setWebLoginUrl] = useState(() => getWebLoginBaseUrl());
  const [showWebUrlEdit, setShowWebUrlEdit] = useState(false);
  const [webLinkError, setWebLinkError] = useState('');
  const [challengeUrl, setChallengeUrl] = useState('');
  const [isBuildingChallenge, setIsBuildingChallenge] = useState(false);
  const [sharePlatform, setSharePlatform] = useState<'tiktok' | 'instagram' | 'shorts' | 'facebook'>('tiktok');

  const multiPlatformText = React.useMemo(() => {
    const baseTitle = (publishKit.title || project.name || 'تحدي اليوم').trim();
    const baseDesc = (publishKit.description || '').trim();
    const firstQuestion = project.slides[0]?.question?.trim() || '';
    const extraTags = tagsInput
      .split(/[،,]+/)
      .map((t) => t.trim().replace(/^#/, '').replace(/\s+/g, '_'))
      .filter(Boolean)
      .slice(0, 6)
      .map((t) => `#${t}`);
    const linkLine = challengeUrl ? `\n🔗 جرب التحدي التفاعلي: ${challengeUrl}` : '';

    if (sharePlatform === 'tiktok') {
      const tags = ['#تيك_توك_العرب', '#تحدي', '#أسئلة', '#معلومات', '#fyp', ...extraTags];
      return `${baseTitle} 🔥\n${firstQuestion ? `❓ ${firstQuestion}\n` : ''}كم جبت من ${Math.max(1, project.slides.length)}؟ اكتب نتيجتك في التعليقات! 👇${linkLine}\n\n${[...new Set(tags)].join(' ')}`.trim();
    }
    if (sharePlatform === 'instagram') {
      const tags = ['#ريلز', '#مسابقات', '#ذكاء', '#ثقافة_عامة', '#reels', ...extraTags];
      return `✨ ${baseTitle}\n${baseDesc ? `${baseDesc}\n` : ''}💬 منشن صديقك وتحداه يجيبها كلها صح!${linkLine}\n.\n.\n${[...new Set(tags)].join(' ')}`.trim();
    }
    if (sharePlatform === 'facebook') {
      const tags = ['#ريلز_فيسبوك', '#تحدي_المعرفة', '#مسابقة_يومية', ...extraTags];
      return `🏆 ${baseTitle}\n${firstQuestion ? `السؤال الأول: ${firstQuestion}\n` : ''}${baseDesc ? `${baseDesc}\n` : ''}شاركنا إجابتك في التعليقات وأرسل التحدي لأصدقائك!${linkLine}\n\n${[...new Set(tags)].join(' ')}`.trim();
    }
    const tags = ['#Shorts', '#يوتيوب_شورتس', '#أسئلة_وأجوبة', ...extraTags];
    return `${baseTitle}\n${baseDesc}${linkLine}\n\n${[...new Set(tags)].join(' ')}`.trim();
  }, [sharePlatform, publishKit.title, publishKit.description, project.name, project.slides, tagsInput, challengeUrl]);

  const autoChapters = React.useMemo(
    () => generateYouTubeChaptersFromProject(project),
    [project]
  );

  const handleGenerateChallengeLink = async () => {
    if (isBuildingChallenge) return;
    setIsBuildingChallenge(true);
    try {
      const url = await buildChallengeShareUrlAsync(project);
      setChallengeUrl(url);
      await navigator.clipboard.writeText(url).catch(() => {});
      setCopiedField('challenge');
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === 'challenge' ? null : cur));
      }, 2000);
    } finally {
      setIsBuildingChallenge(false);
    }
  };

  const isStoryStudio = project.studioMode === 'storyStudio';

  const handleGenerateKit = async () => {
    if (isGeneratingKit) return;
    setIsGeneratingKit(true);
    setKitError('');
    try {
      const targetSlides = isStoryStudio
        ? (project.storyScenes ?? []).map((sc, idx) => ({
            id: sc.id || `story-kit-${idx}`,
            slideType: 'storyScene' as const,
            badgeText: `مشهد ${idx + 1}`,
            question: sc.title || `المشهد ${idx + 1}`,
            options: [
              sc.lines[0]?.text || '',
              sc.lines[1]?.text || '',
              sc.lines[2]?.text || '',
              sc.lines[3]?.text || '',
            ] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: project.storySettings?.endMoralTitle || '',
          }))
        : project.slides;

      const generated = await generateYoutubePublishKit(
        targetSlides,
        project.template.aspectRatio,
        isStoryStudio
          ? project.storyTitle || project.name
          : project.template.showIntroHook
            ? project.template.introHookText
            : undefined,
        isStoryStudio ? 'story' : 'quiz'
      );
      const hashtagsLine = generated.hashtags.join(' ');
      const fullDescription =
        hashtagsLine && !generated.description.includes(generated.hashtags[0] || '')
          ? `${generated.description}\n\n${hashtagsLine}`.trim()
          : generated.description;

      onUpdatePublishKit(() => ({
        ...generated,
        description: fullDescription,
      }));
      onUpdateTagsInput(generated.tags.join('، '));
    } catch (err) {
      setKitError(
        err instanceof Error ? err.message : 'تعذر توليد حزمة النشر بالذكاء الاصطناعي.'
      );
    } finally {
      setIsGeneratingKit(false);
    }
  };

  const copyText = async (field: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* 1. Google / YouTube Channel Account Connection */}
      <section className="rounded-xl bg-[var(--surface)] border border-rose-500/35 p-3.5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Youtube className="w-4 h-4 text-rose-500 shrink-0" />
            <h2 className="text-xs sm:text-sm font-extrabold text-[var(--ptxt)]">
              حساب وقناة YouTube للرفع المباشر
            </h2>
          </div>
          {ytConnected && (
            <span className="text-[11px] font-bold text-[#00B050] dark:text-[#6ee7b7] whitespace-nowrap">
              متصل وجاهز
            </span>
          )}
        </div>

        {!ytConnected ? (
          getYouTubeNativeMode() === 'standalone-apk' ? (
            <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)]">
              <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                يمكنك تسجيل الدخول عبر{' '}
                <strong className="text-[var(--ptxt)]">رابط الموقع في المتصفح</strong>{' '}
                (تضغط الرابط فيفتح Chrome لتسجيل الدخول بحساب Google ثم يعود بك تلقائياً للتطبيق)، أو تصدير الفيديو ومشاركته لتطبيق يوتيوب مباشرة.
              </p>

              <button
                type="button"
                onClick={() => {
                  setWebLinkError('');
                  const ok = launchWebLinkLoginForApk(webLoginUrl);
                  if (!ok) {
                    setWebLinkError('يرجى التأكد من صحة رابط الموقع (يبدأ بـ https://).');
                  }
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-white hover:bg-[#f8f9fa] text-[#1f1f1f] border border-[#747775]/45 text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4 text-[#4285F4]" />
                <span>تسجيل الدخول عبر رابط الموقع (Chrome) والعودة للتطبيق</span>
              </button>

              <div className="flex items-center justify-between text-[10px] text-[var(--pmuted)]">
                <span className="truncate max-w-[210px]" dir="ltr">
                  {webLoginUrl}
                </span>
                <button
                  type="button"
                  onClick={() => setShowWebUrlEdit((v) => !v)}
                  className="text-[#00B050] font-bold hover:underline cursor-pointer shrink-0"
                >
                  {showWebUrlEdit ? 'إغلاق' : 'تعديل رابط الموقع'}
                </button>
              </div>

              {showWebUrlEdit && (
                <input
                  type="url"
                  dir="ltr"
                  value={webLoginUrl}
                  onChange={(e) => {
                    const nextUrl = e.target.value;
                    setWebLoginUrl(nextUrl);
                    setWebLoginBaseUrl(nextUrl);
                  }}
                  placeholder="https://..."
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
              )}

              {webLinkError && (
                <p className="text-[11px] text-rose-400">{webLinkError}</p>
              )}

              <button
                type="button"
                onClick={onOpenExport}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Film className="w-4 h-4" />
                <span>تصدير الفيديو والحفظ في المعرض / النشر</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
                سجّل الدخول بأي حساب Google تريده (حسابك الشخصي أو حساب قناة أخرى). يمكنك اختيار الحساب وتبديل القناة في أي وقت.
              </p>
              <GoogleSignInButton
                loading={isConnectingYt}
                label="تسجيل الدخول بحساب Google / ربط قناة"
                onClick={onConnectYouTube}
              />
            </div>
          )
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)]">
              <div className="flex items-center gap-2.5 min-w-0">
                {ytChannel?.thumbnailUrl ? (
                  <img
                    src={ytChannel.thumbnailUrl}
                    alt={ytChannel.title}
                    className="w-9 h-9 rounded-full shrink-0 border border-[var(--pline)]"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0">
                    <Youtube className="w-4 h-4 text-rose-500" />
                  </div>
                )}
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                    {ytChannel?.title || 'حساب Google متصل'}
                  </span>
                  {ytEmail && (
                    <span className="text-[11px] text-[var(--pmuted)] truncate" dir="ltr">
                      {ytEmail}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isConnectingYt}
                  onClick={onConnectYouTube}
                  title="اختيار حساب Google أو قناة أخرى"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 text-[#00B050] ${isConnectingYt ? 'animate-spin' : ''}`} />
                  <span>تبديل الحساب</span>
                </button>
                <button
                  type="button"
                  onClick={onDisconnectYouTube}
                  title="تسجيل الخروج"
                  className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-rose-500/50 text-[11px] font-semibold text-[var(--pmuted)] hover:text-rose-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3 h-3" />
                  <span>خروج</span>
                </button>
              </div>
            </div>

            {!ytChannel && (
              <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-700 dark:text-amber-200 leading-relaxed">
                هذا الحساب متصل، لكن لا توجد عليه قناة YouTube مفعّلة بعد. أنشئ قناة على YouTube لهذا الحساب أو اضغط «تبديل الحساب» لاختيار حسابك الذي يحتوي على القناة.
              </div>
            )}
          </div>
        )}

        {ytAuthError && (
          <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-[11px] text-rose-600 dark:text-rose-300 leading-relaxed">
            {ytAuthError}
          </div>
        )}
      </section>

      {/* 2. AI YouTube Publishing Kit */}
      <section className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0" />
            <h2 className="text-xs sm:text-sm font-extrabold text-[var(--ptxt)]">
              حزمة النشر بالذكاء الاصطناعي
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isGeneratingKit}
              onClick={() => void handleGenerateKit()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              {isGeneratingKit ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isGeneratingKit ? 'جارٍ التوليد...' : 'توليد بالذكاء الاصطناعي'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void copyText(
                  'all',
                  `العنوان:\n${publishKit.title}\n\nالوصف:\n${publishKit.description}\n\nالكلمات المفتاحية:\n${tagsInput}\n\nالتعليق المثبت:\n${publishKit.pinnedComment}`
                )
              }
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              {copiedField === 'all' ? (
                <Check className="w-3.5 h-3.5 text-[#00B050]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--gold)]" />
              )}
              <span>{copiedField === 'all' ? 'تم النسخ' : 'نسخ الكل'}</span>
            </button>
            <button
              type="button"
              onClick={onResetDefaultKit}
              title="إعادة التوليد التلقائي من أسئلة المشروع الحالية"
              className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {kitError && (
          <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-[11px] text-rose-600 dark:text-rose-300">
            {kitError}
          </div>
        )}

        <div className="flex flex-col gap-3">
          {/* Title + Live Shorts Feed Meter + Competing A/B Angles */}
          {(() => {
            const titleFit = evaluateShortsTitleFit(
              publishKit.title,
              project.template.aspectRatio
            );
            const activeVariants =
              publishKit.titleVariants && publishKit.titleVariants.length > 0
                ? publishKit.titleVariants
                : null;
            const barWidthPct = Math.min(100, Math.round((titleFit.length / 80) * 100));
            const meterTone =
              titleFit.status === 'optimal'
                ? 'bg-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                : titleFit.status === 'acceptable'
                  ? 'bg-amber-500 text-amber-600 dark:text-amber-300'
                  : 'bg-rose-500 text-rose-600 dark:text-rose-300';
            const meterBg =
              titleFit.status === 'optimal'
                ? 'bg-[#00B050]'
                : titleFit.status === 'acceptable'
                  ? 'bg-amber-500'
                  : 'bg-rose-500';
            return (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--pmuted)] tabular-nums">
                    عنوان الفيديو ({titleFit.length}/100)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const variants = buildOfflineTitleVariants(
                          project.slides,
                          project.template.aspectRatio
                        );
                        onUpdatePublishKit((p) => ({
                          ...p,
                          titleVariants: variants,
                          title: variants[0]?.title || p.title,
                        }));
                      }}
                      className="text-[11px] font-bold text-[var(--gold)] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      3 زوايا فيروسية
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText('title', publishKit.title)}
                      className="text-[11px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {copiedField === 'title' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedField === 'title' ? 'نُسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={publishKit.title}
                  onChange={(e) =>
                    onUpdatePublishKit((p) => ({ ...p, title: e.target.value }))
                  }
                  maxLength={100}
                  placeholder="مثال: اختبار معلومات عامة مستحيل تجيب كل الأسئلة #Shorts"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-24 grid grid-cols-10 gap-0.5 shrink-0" aria-hidden="true">
                    {Array.from({ length: 10 }).map((_, segIdx) => {
                      const activeSegs = Math.max(
                        titleFit.length > 0 ? 1 : 0,
                        Math.min(10, Math.round((barWidthPct / 100) * 10))
                      );
                      return (
                        <span
                          key={segIdx}
                          className={`h-1 rounded-sm transition-colors ${
                            segIdx < activeSegs ? meterBg : 'bg-[var(--panel)]'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className={`text-[10.5px] font-semibold tabular-nums truncate ${meterTone.split(' ').slice(1).join(' ')}`}>
                    {titleFit.hint}
                  </span>
                </div>
                {activeVariants && (
                  <div className="flex flex-col gap-1 pt-1">
                    <span className="text-[10.5px] font-bold text-[var(--pmuted)]">
                      اختر زاوية العنوان المنافسة (A/B):
                    </span>
                    <div className="grid grid-cols-1 gap-1">
                      {activeVariants.map((variant, vIdx) => {
                        const selected = publishKit.title.trim() === variant.title.trim();
                        return (
                          <button
                            key={`${variant.angle}-${vIdx}`}
                            type="button"
                            onClick={() =>
                              onUpdatePublishKit((p) => ({ ...p, title: variant.title }))
                            }
                            className={`flex items-center justify-between gap-2 text-right px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#00B050]/15 border-[#00B050] text-[var(--ptxt)] font-bold'
                                : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:border-[var(--gold)] hover:text-[var(--ptxt)]'
                            }`}
                          >
                            <span className="truncate">{variant.title}</span>
                            <span className="text-[10px] font-extrabold text-[var(--gold)] shrink-0 whitespace-nowrap">
                              {variant.angle}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Description & Hashtags */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[var(--pmuted)]">
                الوصف والهاشتاغات (#Shorts)
              </span>
              <button
                type="button"
                onClick={() => void copyText('desc', publishKit.description)}
                className="text-[11px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiedField === 'desc' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedField === 'desc' ? 'نُسخ' : 'نسخ'}</span>
              </button>
            </div>
            <textarea
              rows={4}
              value={publishKit.description}
              onChange={(e) =>
                onUpdatePublishKit((p) => ({ ...p, description: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none resize-y leading-relaxed"
            />
          </div>

          {/* Automatic YouTube Chapters (00:00) */}
          {autoChapters.items.length > 0 && (
            <div className="flex flex-col gap-1.5 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--ptxt)]">
                  <Clock className="w-3.5 h-3.5 text-[#00B050]" />
                  <span>فصول يوتيوب التلقائية ({autoChapters.items.length} فصل)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePublishKit((p) => ({
                        ...p,
                        description: p.description.includes('00:00')
                          ? p.description
                          : `${p.description}\n\nفصول الفيديو:\n${autoChapters.chaptersText}`.trim(),
                      }));
                    }}
                    className="text-[11px] font-bold text-[var(--gold)] hover:underline cursor-pointer"
                  >
                    إدراج بالوصف
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('chapters', autoChapters.chaptersText)}
                    className="text-[11px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'chapters' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'chapters' ? 'نُسخت' : 'نسخ الفصول'}</span>
                  </button>
                </div>
              </div>
              <pre
                dir="rtl"
                className="max-h-24 overflow-y-auto text-[10.5px] font-mono-nums text-[var(--pmuted)] leading-relaxed whitespace-pre-wrap select-all"
              >
                {autoChapters.chaptersText}
              </pre>
            </div>
          )}

          {/* Keywords / Tags */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[var(--pmuted)]">
                الكلمات المفتاحية (Tags - مفصولة بفاصلة)
              </span>
              <button
                type="button"
                onClick={() => void copyText('tags', tagsInput)}
                className="text-[11px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiedField === 'tags' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedField === 'tags' ? 'نُسخ' : 'نسخ'}</span>
              </button>
            </div>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => onUpdateTagsInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
            />
          </div>

          {/* Pinned Comment */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[var(--pmuted)]">
                التعليق التفاعلي الجاهز للتثبيت
              </span>
              <button
                type="button"
                onClick={() => void copyText('comment', publishKit.pinnedComment)}
                className="text-[11px] text-[#00B050] hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiedField === 'comment' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedField === 'comment' ? 'نُسخ' : 'نسخ'}</span>
              </button>
            </div>
            <input
              type="text"
              value={publishKit.pinnedComment}
              onChange={(e) =>
                onUpdatePublishKit((p) => ({ ...p, pinnedComment: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 3. Direct Upload Preferences */}
      <section className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-3">
        <span className="text-xs font-extrabold text-[var(--ptxt)]">
          إعدادات النشر على القناة
        </span>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'private', label: 'خاص (آمن)' },
              { id: 'unlisted', label: 'غير مدرج' },
              { id: 'public', label: 'علني مباشرة' },
            ] as { id: YouTubePrivacyStatus; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={ytUseSchedule}
              onClick={() => onChangePrivacy(opt.id)}
              className={`py-2 px-2 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                !ytUseSchedule && ytPrivacy === opt.id
                  ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={ytUseSchedule}
              onChange={(e) => onChangeUseSchedule(e.target.checked)}
              className="accent-[#00B050]"
            />
            <CalendarClock className="w-3.5 h-3.5 text-[var(--gold)]" />
            <span>جدولة موعد النشر</span>
          </label>
          {ytUseSchedule && (
            <input
              type="datetime-local"
              value={ytScheduleLocal}
              onChange={(e) => onChangeScheduleLocal(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)]"
            />
          )}
        </div>

        {ytPlaylists.length > 0 && (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-[var(--pmuted)]">
              إضافة إلى قائمة تشغيل (اختياري):
            </span>
            <select
              value={selectedPlaylistId}
              onChange={(e) => onSelectPlaylistId(e.target.value)}
              className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)]"
            >
              <option value="">بدون قائمة تشغيل</option>
              {ytPlaylists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.title}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={ytAutoPostComment}
            onChange={(e) => onChangeAutoPostComment(e.target.checked)}
            className="accent-[#00B050]"
          />
          <span>نشر التعليق التفاعلي تلقائياً تحت الفيديو (عند النشر كغير مدرج أو علني)</span>
        </label>
      </section>

      {/* 4. Interactive Web Challenge Link for Description / Bio */}
      <section className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Gamepad2 className="w-4 h-4 text-[#00B050] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                رابط التحدي التفاعلي للمتابعين
              </h3>
              <p className="text-[10.5px] text-[var(--pmuted)] truncate">
                حول أسئلة الفيديو إلى اختبار تفاعلي يُلعب من الوصف أو البايو
              </p>
            </div>
          </div>
          {onOpenCalendar && (
            <button
              type="button"
              onClick={onOpenCalendar}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold text-[var(--ptxt)] shrink-0 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>التقويم</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isBuildingChallenge}
            onClick={() => void handleGenerateChallengeLink()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
          >
            {copiedField === 'challenge' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedField === 'challenge' ? 'تم نسخ رابط التحدي ✓' : 'إنشاء ونسخ رابط التحدي'}</span>
          </button>

          {challengeUrl && (
            <>
              <button
                type="button"
                onClick={() => {
                  onUpdatePublishKit((p) => ({
                    ...p,
                    description: p.description.includes(challengeUrl)
                      ? p.description
                      : `${p.description}\n\nجرب التحدي التفاعلي بنفسك:\n${challengeUrl}`.trim(),
                  }));
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer whitespace-nowrap"
              >
                إدراج في الوصف
              </button>
              {onPreviewInteractiveChallenge && (
                <button
                  type="button"
                  onClick={() => onPreviewInteractiveChallenge(challengeUrl)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[var(--gold)] text-[11px] font-bold text-[var(--gold)] cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>تجربة التحدي</span>
                </button>
              )}
            </>
          )}
        </div>
      </section>

      {/* 4b. Multi-Platform Share Pack (TikTok / Instagram Reels / Facebook / Shorts) */}
      <section className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3.5 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 text-[#00B050] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                حزمة النشر لجميع المنصات (TikTok · Reels · Facebook)
              </h3>
              <p className="text-[10.5px] text-[var(--pmuted)] truncate">
                نصوص وهاشتاغات مهيأة تلقائياً لكل منصة بضغطة واحدة
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--panel)] border border-[var(--pline)]">
          {(
            [
              { id: 'tiktok', label: 'TikTok' },
              { id: 'instagram', label: 'Reels' },
              { id: 'facebook', label: 'Facebook' },
              { id: 'shorts', label: 'Shorts' },
            ] as const
          ).map((pf) => (
            <button
              key={pf.id}
              type="button"
              onClick={() => setSharePlatform(pf.id)}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-extrabold transition-colors cursor-pointer ${
                sharePlatform === pf.id
                  ? 'bg-[#00B050] text-white'
                  : 'text-[var(--pmuted)] hover:text-[var(--ptxt)]'
              }`}
            >
              {pf.label}
            </button>
          ))}
        </div>

        <pre className="p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--pline)] text-[11px] leading-relaxed text-[var(--ptxt)] whitespace-pre-wrap break-words font-sans max-h-36 overflow-y-auto">
          {multiPlatformText}
        </pre>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void copyText('multiplatform', multiPlatformText)}
            className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-[11px] font-extrabold cursor-pointer"
          >
            {copiedField === 'multiplatform' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              {copiedField === 'multiplatform' ? 'تم النسخ للحافظة ✓' : 'نسخ النص والهاشتاغات'}
            </span>
          </button>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => {
                void navigator
                  .share({
                    title: publishKit.title || project.name,
                    text: multiPlatformText,
                  })
                  .catch(() => {});
              }}
              className="flex items-center gap-1.5 py-2 px-3 rounded-lg bg-[var(--panel)] border border-[var(--pline)] hover:border-[#00B050] text-[11px] font-bold text-[var(--ptxt)] cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#00B050]" />
              <span>مشاركة سريعة</span>
            </button>
          )}
        </div>
      </section>

      {/* 5. Thumbnail & Export CTA */}
      {onOpenThumbnailStudio && (
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--pline)] p-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {customThumbnailPreviewUrl ? (
              <img
                src={customThumbnailPreviewUrl}
                alt="غلاف يوتيوب المخصص"
                className="w-16 h-10 rounded-lg object-cover border border-[#00B050]/60 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-[var(--panel)] border border-[var(--pline)] flex items-center justify-center shrink-0">
                <ImageIcon className="w-5 h-5 text-[var(--gold)]" />
              </div>
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-extrabold text-[var(--ptxt)] truncate">
                {customThumbnailPreviewUrl ? 'غلاف يوتيوب مخصص مُرفق ✅' : 'غلاف الفيديو (Thumbnail)'}
              </span>
              <span className="text-[10px] text-[var(--pmuted)] truncate">
                {customThumbnailPreviewUrl
                  ? 'سيُرفع تلقائياً كصورة غلاف للفيديو'
                  : 'صمّم غلافاً احترافياً لزيادة نسبة النقر'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenThumbnailStudio}
            className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--gold)]/60 hover:border-[var(--gold)] text-[11px] font-extrabold text-[var(--gold)] shrink-0 cursor-pointer"
          >
            {customThumbnailPreviewUrl ? 'تعديل الغلاف' : 'تصميم الغلاف'}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={onOpenExport}
        className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs sm:text-sm font-extrabold shadow-sm transition-colors cursor-pointer"
      >
        <Film className="w-4 h-4" />
        <span>تصدير الفيديو والرفع المباشر إلى YouTube</span>
      </button>
    </div>
  );
};
