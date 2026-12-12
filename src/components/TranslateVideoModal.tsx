import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe, Loader2, Sparkles, Volume2, X } from 'lucide-react';
import {
  AI_VOICE_OPTIONS,
  AiVoiceMode,
  AiVoiceName,
  generateSlideVoiceoverSafe,
  translateVideoProject,
} from '../services/aiClient';
import { saveProjectToStore } from '../storage/projectStore';
import { QuizProject } from '../types/quiz';
import {
  TRANSLATABLE_VIDEO_LANGUAGES,
  TranslationLanguageCode,
  buildTranslatedProjectClone,
} from '../utils/videoRetention';

interface TranslateVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: QuizProject;
  onClonedProject: (clonedProject: QuizProject, notice: string) => void;
}

export const TranslateVideoModal: React.FC<TranslateVideoModalProps> = ({
  isOpen,
  onClose,
  project,
  onClonedProject,
}) => {
  const [targetLang, setTargetLang] = useState<TranslationLanguageCode>('en');
  const [generateVoice, setGenerateVoice] = useState(true);
  const [voiceName, setVoiceName] = useState<AiVoiceName>(
    project.preferredAiVoice || 'Kore'
  );
  const [voiceMode, setVoiceMode] = useState<AiVoiceMode>('questionAndAnswer');
  const [isRunning, setIsRunning] = useState(false);
  const [stepLabel, setStepLabel] = useState('');
  const [completedSlides, setCompletedSlides] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      cancelledRef.current = false;
      setErrorMsg('');
      setStepLabel('');
      setCompletedSlides(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const selectedLangMeta =
    TRANSLATABLE_VIDEO_LANGUAGES.find((l) => l.code === targetLang) ||
    TRANSLATABLE_VIDEO_LANGUAGES[0];

  const handleClose = () => {
    cancelledRef.current = true;
    onClose();
  };

  const handleCloneAndTranslate = async () => {
    if (isRunning) return;
    if (project.slides.length === 0) {
      setErrorMsg('أضف شريحة واحدة على الأقل قبل الاستنساخ والترجمة.');
      return;
    }

    cancelledRef.current = false;
    setIsRunning(true);
    setErrorMsg('');
    setCompletedSlides(0);
    setStepLabel(`جارٍ ترجمة النصوص والأسئلة إلى ${selectedLangMeta.nameAr}...`);

    try {
      const translatedPayload = await translateVideoProject(project, targetLang);
      if (cancelledRef.current) return;

      const cloned = buildTranslatedProjectClone(
        project,
        translatedPayload,
        targetLang
      );

      let ttsWarning = '';
      if (generateVoice) {
        const nextSlides = [...cloned.slides];
        for (let i = 0; i < nextSlides.length; i++) {
          if (cancelledRef.current) return;
          setStepLabel(
            `توليد الصوت (${selectedLangMeta.nameNative}) للشريحة ${i + 1} من ${nextSlides.length}...`
          );
          const res = await generateSlideVoiceoverSafe(
            nextSlides[i],
            voiceName,
            voiceMode,
            undefined,
            undefined,
            selectedLangMeta.ttsPromptLanguage
          );
          nextSlides[i] = res.slide;
          setCompletedSlides(i + 1);
          if (res.warning && !ttsWarning) {
            ttsWarning = res.warning;
          }
          if (res.quotaExhausted) break;
        }
        cloned.slides = nextSlides;
        if (ttsWarning) {
          cloned.timing = { ...cloned.timing };
        } else {
          cloned.timing = { ...cloned.timing, autoSyncWithAudio: true };
        }
      }

      if (cancelledRef.current) return;
      await saveProjectToStore(cloned);
      const notice = ttsWarning
        ? `تم استنساخ الفيديو إلى ${selectedLangMeta.nameAr} (${selectedLangMeta.nameNative})، مع تنبيه صوتي: ${ttsWarning}`
        : `تم استنساخ الفيديو إلى ${selectedLangMeta.nameAr} (${selectedLangMeta.nameNative})${
            generateVoice ? ' مع التعليق الصوتي تلقائياً' : ''
          } ✓`;
      onClonedProject(cloned, notice);
      onClose();
    } catch (err) {
      if (!cancelledRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : 'تعذر ترجمة واستنساخ الفيديو.'
        );
      }
    } finally {
      setIsRunning(false);
    }
  };

  const totalSlideCount = Math.max(1, project.slides.length);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="استنساخ الفيديو بلغة عالمية"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[var(--panel)] border border-[var(--pline)] shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--pline)] bg-[var(--surface)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#00B050]/15 border border-[#00B050]/40 flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4 text-[#00B050]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[var(--ptxt)] truncate">
                استنساخ الفيديو بلغة عالمية
              </h2>
              <p className="text-[11px] text-[var(--pmuted)] truncate">
                ينشئ نسخة فيديو جديدة بنفس التصميم والمؤثرات مع اتجاه نص LTR وأصوات اللغة الجديدة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--pmuted)] hover:text-[var(--ptxt)] hover:bg-[var(--panel)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col gap-4 overflow-y-auto">
          {/* Source summary */}
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)] text-xs">
            <span className="font-bold text-[var(--ptxt)] truncate">
              الأصل: {project.name}
            </span>
            <span className="text-[11px] font-semibold text-[var(--pmuted)] tabular-nums shrink-0">
              {project.slides.length} شريحة · {project.template.aspectRatio}
            </span>
          </div>

          {/* Language grid */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-extrabold text-[var(--ptxt)]">
              اختر لغة الفيديو المستنسخ:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TRANSLATABLE_VIDEO_LANGUAGES.map((lang) => {
                const active = targetLang === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTargetLang(lang.code)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-right transition-colors cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'bg-[#00B050]/18 border-[#00B050] text-[var(--ptxt)] font-extrabold'
                        : 'bg-[var(--surface)] border-[var(--pline)] text-[var(--pmuted)] hover:border-[var(--gold)] hover:text-[var(--ptxt)]'
                    }`}
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-bold truncate" dir="ltr">
                        {lang.nameNative}
                      </span>
                      <span className="text-[10.5px] opacity-85 truncate">
                        {lang.nameAr}
                      </span>
                    </div>
                    {active && <Check className="w-3.5 h-3.5 text-[#00B050] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Voiceover Settings */}
          <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--pline)]">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div className="flex items-center gap-2 min-w-0">
                <Volume2 className="w-4 h-4 text-[var(--gold)] shrink-0" />
                <span className="text-xs font-extrabold text-[var(--ptxt)]">
                  توليد تعليق صوتي بالذكاء الاصطناعي بلغة الفيديو
                </span>
              </div>
              <input
                type="checkbox"
                checked={generateVoice}
                disabled={isRunning}
                onChange={(e) => setGenerateVoice(e.target.checked)}
                className="accent-[#00B050] w-4 h-4 shrink-0"
              />
            </label>

            {generateVoice && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[var(--pline)]/70">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">
                    نبرة المعلق الصوتي:
                  </span>
                  <select
                    value={voiceName}
                    disabled={isRunning}
                    onChange={(e) => setVoiceName(e.target.value as AiVoiceName)}
                    className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                  >
                    {AI_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-[var(--pmuted)]">
                    تغطية الصوت لكل شريحة:
                  </span>
                  <select
                    value={voiceMode}
                    disabled={isRunning}
                    onChange={(e) => setVoiceMode(e.target.value as AiVoiceMode)}
                    className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-xs text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
                  >
                    <option value="questionAndAnswer">السؤال + الجواب (الأسرع والأكثر توازناً)</option>
                    <option value="questionOnly">السؤال فقط</option>
                    <option value="full">السؤال + الخيارات + الجواب</option>
                  </select>
                </label>
              </div>
            )}

            <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
              تبقى الموسيقى الخلفية ومؤثرات التوقيت والشعار والألوان كما هي، ويتم إنشاء مشروع منفصل دون تعديل مشروعك العربي الأصلي.
            </p>
          </div>

          {isRunning && (
            <div className="flex flex-col gap-2 px-3.5 py-3 rounded-xl bg-[#00B050]/10 border border-[#00B050]/40">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#00B050] dark:text-[#6ee7b7]">
                <span className="flex items-center gap-2 truncate">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="truncate">{stepLabel || 'جارٍ العمل...'}</span>
                </span>
                {generateVoice && (
                  <span className="tabular-nums shrink-0">
                    {completedSlides}/{totalSlideCount}
                  </span>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-500 dark:text-rose-300 leading-relaxed">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--pline)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={handleClose}
            className="h-9 px-3.5 rounded-xl border border-[var(--pline)] bg-[var(--panel)] text-xs font-bold text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer whitespace-nowrap"
          >
            {isRunning ? 'إلغاء' : 'إغلاق'}
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleCloneAndTranslate()}
            className="flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#00B050] hover:bg-[#00c85b] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {isRunning
                ? 'جارٍ الاستنساخ...'
                : `استنساخ إلى ${selectedLangMeta.nameNative}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
