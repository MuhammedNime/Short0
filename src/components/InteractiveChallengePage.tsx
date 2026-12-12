import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Flame,
  Loader2,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import {
  InteractiveChallengePayload,
  decodeChallengePayloadAsync,
} from '../utils/challengeShare';

interface InteractiveChallengePageProps {
  encodedToken: string;
  onNavigateHome: () => void;
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];

export const InteractiveChallengePage: React.FC<InteractiveChallengePageProps> = ({
  encodedToken,
  onNavigateHome,
}) => {
  const [payload, setPayload] = useState<InteractiveChallengePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [timeLeft, setTimeLeft] = useState(5);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [finished, setFinished] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void decodeChallengePayloadAsync(encodedToken).then((decoded) => {
      if (!alive) return;
      setPayload(decoded);
      if (decoded) {
        setTimeLeft(decoded.thinkingDuration || 5);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [encodedToken]);

  const currentSlide = payload?.slides[currentIdx] ?? null;

  const isChoiceSlide = useMemo(() => {
    if (!currentSlide) return false;
    const validOpts = currentSlide.options.filter((o) => (o || '').trim().length > 0);
    if (currentSlide.slideType === 'clues' || currentSlide.slideType === 'emojiPuzzle') {
      return validOpts.length >= 2 && currentSlide.slideType !== 'clues';
    }
    if (
      currentSlide.slideType === 'storyScene' ||
      currentSlide.slideType === 'quoteCard' ||
      currentSlide.slideType === 'dialogue' ||
      currentSlide.slideType === 'reminderKaraoke' ||
      currentSlide.slideType === 'stickmanScene' ||
      currentSlide.slideType === 'topList' ||
      currentSlide.slideType === 'tierList' ||
      currentSlide.slideType === 'fakeText'
    ) {
      return false;
    }
    return validOpts.length >= 2;
  }, [currentSlide]);

  useEffect(() => {
    if (!payload || finished || revealed || !currentSlide) return;
    if (timeLeft <= 0) {
      setRevealed(true);
      if (soundEnabled) {
        try {
          const ctx = soundEngine.getContext();
          soundEngine.playBuiltInSfx('chime', 0.4, ctx, ctx.destination, ctx.currentTime);
        } catch {
          // ignore audio unlock constraints
        }
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [payload, finished, revealed, currentSlide, timeLeft, soundEnabled]);

  const handleSelectOption = (optIdx: number) => {
    if (revealed || !currentSlide) return;
    setSelectedOption(optIdx);
    setRevealed(true);
    const isCorrect =
      currentSlide.slideType === 'versus' ? true : optIdx === currentSlide.correctIndex;
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => {
        const nextSt = st + 1;
        setBestStreak((b) => Math.max(b, nextSt));
        return nextSt;
      });
    } else {
      setStreak(0);
    }

    if (soundEnabled) {
      try {
        const ctx = soundEngine.getContext();
        soundEngine.playBuiltInSfx(
          isCorrect ? 'successFanfare' : 'wrongBuzzer',
          0.55,
          ctx,
          ctx.destination,
          ctx.currentTime
        );
      } catch {
        // ignore
      }
    }
  };

  const handleRevealSelfCheck = (knewAnswer: boolean) => {
    if (!currentSlide) return;
    if (!revealed) {
      setRevealed(true);
      return;
    }
    if (knewAnswer) {
      setScore((s) => s + 1);
      setStreak((st) => {
        const nextSt = st + 1;
        setBestStreak((b) => Math.max(b, nextSt));
        return nextSt;
      });
    } else {
      setStreak(0);
    }
    handleNextQuestion();
  };

  const handleNextQuestion = () => {
    if (!payload) return;
    if (currentIdx + 1 >= payload.slides.length) {
      setFinished(true);
      return;
    }
    setCurrentIdx((i) => i + 1);
    setSelectedOption(null);
    setRevealed(false);
    setTimeLeft(payload.thinkingDuration || 5);
  };

  const handleRestart = () => {
    if (!payload) return;
    setCurrentIdx(0);
    setSelectedOption(null);
    setRevealed(false);
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setFinished(false);
    setTimeLeft(payload.thinkingDuration || 5);
  };

  const handleCopyResult = async () => {
    if (!payload) return;
    const summary = `حصلت على ${score} من ${payload.slides.length} في «${payload.title}» (${payload.channelName})!\nجرب التحدي بنفسك:\n${window.location.href}`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-[#0c0c0c] text-[#f4efe4] p-4">
        <Loader2 className="w-7 h-7 animate-spin text-[#00B050]" />
        <p className="text-sm font-bold">جارٍ تجهيز التحدي التفاعلي...</p>
      </div>
    );
  }

  if (!payload || !currentSlide) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-[#0c0c0c] text-[#f4efe4] p-6 text-center">
        <XCircle className="w-10 h-10 text-rose-400" />
        <h1 className="text-lg font-extrabold">تعذر قراءة رابط التحدي</h1>
        <p className="text-sm text-[#a6a095] max-w-md">
          قد يكون الرابط غير مكتمل أو مقصوصاً. اطلب من صاحب القناة إعادة نسخ الرابط الكامل أو افتح
          الاستوديو لإنشاء تحدٍ جديد.
        </p>
        <button
          type="button"
          onClick={onNavigateHome}
          className="px-5 py-2.5 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-sm font-bold cursor-pointer"
        >
          العودة إلى استوديو كويز برو
        </button>
      </div>
    );
  }

  const optCount =
    currentSlide.slideType === 'trueFalse' || currentSlide.slideType === 'versus'
      ? 2
      : currentSlide.slideType === 'multiple3'
        ? 3
        : 4;
  const visibleOptions = currentSlide.options.slice(0, optCount);

  return (
    <div className="min-h-[100dvh] bg-[#0c0c0c] text-[#f4efe4] flex flex-col">
      {/* Clean 3-Zone Top Header */}
      <header className="flex items-center justify-between gap-4 px-4 sm:px-6 h-14 border-b border-white/10 bg-[#141414] shrink-0">
        <span className="font-extrabold text-sm sm:text-base truncate whitespace-nowrap">
          {payload.channelName}
        </span>
        <div className="flex items-center gap-3 text-xs text-[#a6a095] font-mono-nums whitespace-nowrap">
          <span>
            سؤال {Math.min(currentIdx + 1, payload.slides.length)} / {payload.slides.length}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-[#6ee7b7] font-bold">النقاط {score}</span>
          {streak > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                <Flame className="w-3.5 h-3.5" />
                {streak}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'كتم المؤثرات' : 'تفعيل المؤثرات'}
            className="p-2 rounded-lg bg-[#1d1d1d] border border-white/10 text-[#f4efe4] cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1d1d1d] border border-white/10 hover:border-[#00B050] text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5 text-[#00B050]" />
            <span>الاستوديو</span>
          </button>
        </div>
      </header>

      {/* Main Challenge Stage */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        {finished ? (
          <div className="w-full max-w-lg rounded-2xl bg-[#151515] border border-white/12 p-6 text-center space-y-5">
            <Award className="w-12 h-12 text-[#d4a73a] mx-auto" />
            <div className="space-y-1.5">
              <p className="text-xs text-[#a6a095]">{payload.title}</p>
              <h1 className="text-2xl font-extrabold font-mono-nums">
                نتيجتك: {score} من {payload.slides.length}
              </h1>
              <p className="text-sm text-[#a6a095]">
                أعلى سلسلة إجابات صحيحة متتالية:{' '}
                <span className="font-mono-nums font-bold text-[#6ee7b7]">{bestStreak}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void handleCopyResult()}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-sm font-bold cursor-pointer"
              >
                {copiedShare ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                <span>{copiedShare ? 'تم نسخ نتيجتك!' : 'مشاركة نتيجتي'}</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1d1d1d] border border-white/12 hover:border-[#d4a73a] text-sm font-bold cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>إعادة التحدي</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-xl rounded-2xl bg-[#151515] border border-white/12 p-5 sm:p-6 space-y-5">
            {/* Progress & Countdown */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-[#d4a73a]">
                {currentSlide.badgeText || `السؤال ${currentIdx + 1}`}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-sm font-mono-nums font-extrabold ${
                  timeLeft <= 2 && !revealed ? 'text-rose-400' : 'text-[#6ee7b7]'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{revealed ? 'انتهى' : `${timeLeft} ث`}</span>
              </span>
            </div>

            {/* Question Card */}
            <div className="p-4 sm:p-5 rounded-xl bg-[#1c1c1c] border border-white/10">
              <h2 className="text-base sm:text-xl font-extrabold leading-relaxed text-center">
                {currentSlide.question}
              </h2>
            </div>

            {/* Options / Reveal */}
            {isChoiceSlide ? (
              <div className="grid grid-cols-1 gap-2.5">
                {visibleOptions.map((optText, idx) => {
                  const isSelected = selectedOption === idx;
                  const isCorrect = idx === currentSlide.correctIndex;
                  let rowStyle =
                    'bg-[#1a1a1a] border-white/10 hover:border-[#d4a73a]/70 text-[#f4efe4]';
                  if (revealed) {
                    if (isCorrect) {
                      rowStyle = 'bg-[#00B050]/20 border-[#00B050] text-white';
                    } else if (isSelected) {
                      rowStyle = 'bg-rose-500/20 border-rose-500 text-rose-200';
                    } else {
                      rowStyle = 'bg-[#171717] border-white/5 text-[#8a857b]';
                    }
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={revealed}
                      onClick={() => handleSelectOption(idx)}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-right transition-colors cursor-pointer disabled:cursor-default ${rowStyle}`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-xs font-extrabold shrink-0">
                          {OPTION_LETTERS[idx] || idx + 1}
                        </span>
                        <span className="text-sm font-bold leading-snug">{optText}</span>
                      </span>
                      {revealed && isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#6ee7b7] shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>صحيح</span>
                        </span>
                      )}
                      {revealed && isSelected && !isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-300 shrink-0">
                          <XCircle className="w-4 h-4" />
                          <span>خطأ</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => handleRevealSelfCheck(true)}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-sm font-bold cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>اكشف الإجابة الصحيحة</span>
                  </button>
                ) : (
                  <div className="p-4 rounded-xl bg-[#00B050]/15 border border-[#00B050]/50 space-y-2">
                    <p className="text-xs font-bold text-[#6ee7b7]">الإجابة:</p>
                    <p className="text-sm sm:text-base font-extrabold">
                      {currentSlide.options[currentSlide.correctIndex] ||
                        currentSlide.options.filter(Boolean).join(' · ') ||
                        currentSlide.explanationText ||
                        'تم العرض'}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Explanation & Next Button */}
            {revealed && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                {currentSlide.explanationText && (
                  <p className="text-xs sm:text-sm text-[#c7c1b5] leading-relaxed bg-[#191919] p-3 rounded-xl border border-white/10">
                    {currentSlide.explanationText}
                  </p>
                )}

                {!isChoiceSlide ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleRevealSelfCheck(true)}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>عرفتها (+1)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevealSelfCheck(false)}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#1f1f1f] border border-white/12 text-xs font-bold cursor-pointer"
                    >
                      <span>لم أعرفها — التالي</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="w-full py-3 rounded-xl bg-[#00B050] hover:bg-[#00c85b] text-white text-sm font-extrabold cursor-pointer"
                  >
                    {currentIdx + 1 >= payload.slides.length ? 'عرض النتيجة النهائية' : 'السؤال التالي'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
