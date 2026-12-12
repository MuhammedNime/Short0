import {
  AudioSettings,
  QuestionSlide,
  TemplateSettings,
  TimingSettings,
  computeProjectTimeline,
  getActiveExportSlides,
  getEndCardDuration,
  getIntroHookDuration,
  getSlidesContentDuration,
  resolveSlideEngagementCta,
} from '../types/quiz';

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.floor(totalMin / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hr)}:${pad2(min)}:${pad2(sec)},${pad3(ms)}`;
}

function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

export interface SubtitleCue {
  index: number;
  start: number;
  end: number;
  text: string;
}

export function buildProjectSubtitleCues(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template: TemplateSettings
): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const pushCue = (start: number, end: number, rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    const safeStart = Math.max(0, start);
    const safeEnd = Math.max(safeStart + 0.35, end);
    cues.push({
      index: cues.length + 1,
      start: safeStart,
      end: safeEnd,
      text,
    });
  };

  const activeSlides = getActiveExportSlides(slides);
  const schedules = computeProjectTimeline(activeSlides, timing, audio, template);
  const introDur = getIntroHookDuration(template, timing);
  if (introDur > 0 && activeSlides.length > 0) {
    const hookTitle = (template.introHookText || 'اختبر معلوماتك الآن!').trim();
    const hookSub = (template.introBumperSubtitle || '').trim();
    pushCue(0, introDur - 0.05, hookSub ? `${hookTitle}\n${hookSub}` : hookTitle);
  }

  for (let i = 0; i < schedules.length; i++) {
    const sched = schedules[i];
    const slide = activeSlides[sched.slideIndex];
    if (!slide) continue;
    const base = sched.startTime;
    const qStart = base + sched.tQuestionStart;
    const opt0Start = base + sched.tOptionStarts[0];
    const thinkStart = base + sched.tThinkingStart;
    const revealStart = base + sched.tRevealStart;
    const slideEnd = sched.endTime;

    const qText = (slide.question || '').trim();
    const secQ = template.showDualCaptions ? (slide.secondaryQuestion || '').trim() : '';
    if (qText) {
      pushCue(
        qStart,
        Math.max(qStart + 0.5, opt0Start - 0.05),
        secQ ? `${qText}\n${secQ}` : qText
      );
    }

    const optCount =
      slide.slideType === 'oddOneOut' ||
      slide.slideType === 'emojiPuzzle' ||
      slide.slideType === 'stroopTest' ||
      slide.slideType === 'memoryFlash' ||
      slide.slideType === 'wordCipher' ||
      slide.slideType === 'opticalIllusion' ||
      slide.slideType === 'silhouetteGuess'
        ? 1
        : slide.slideType === 'trueFalse' ||
            slide.slideType === 'versus' ||
            slide.slideType === 'higherLower' ||
            slide.slideType === 'wouldYouRather' ||
            slide.slideType === 'teamBattle'
          ? 2
          : slide.slideType === 'clues' || slide.slideType === 'multiple3'
            ? 3
            : 4;
    const optionSummary =
      slide.slideType === 'oddOneOut'
        ? slide.options[2]?.trim() || 'ركّز جيداً لتجد المختلف!'
        : slide.slideType === 'silhouetteGuess'
          ? slide.options[1]?.trim() || 'خمّن الظل قبل الكشف!'
          : slide.slideType === 'emojiPuzzle'
          ? [slide.options[0]?.trim(), slide.options[1]?.trim()].filter(Boolean).join(' · ')
          : slide.slideType === 'higherLower'
            ? `${slide.options[0] || ''} (${slide.options[1] || ''}) vs ${slide.options[2] || ''} (؟؟؟)`
            : slide.slideType === 'stroopTest'
              ? 'انطق لون الخط الفعلي لا الكلمة المكتوبة!'
              : slide.slideType === 'memoryFlash'
                ? `احفظ مكان الرمز ${slide.options[1]?.trim() || ''} جيداً!`
                : slide.slideType === 'wordCipher'
                  ? [slide.options[1]?.trim(), slide.options[2]?.trim()].filter(Boolean).join(' · ') ||
                    'أكمل الحروف الناقصة!'
                  : slide.slideType === 'opticalIllusion'
                    ? slide.options[0]?.trim() || 'حدّق في المركز دون أن ترمش!'
                    : slide.slideType === 'barRace'
                      ? slide.options
                          .slice(0, 4)
                          .map((o) => o.split('|')[0]?.trim())
                          .filter(Boolean)
                          .join(' · ')
                      : slide.options
                          .slice(0, optCount)
                          .map((o) => o.trim())
                          .filter(Boolean)
                          .join(' · ');
    if (optionSummary) {
      pushCue(opt0Start, Math.max(opt0Start + 0.5, thinkStart - 0.05), optionSummary);
    }

    const engMeta = resolveSlideEngagementCta(slide, i, activeSlides.length, template);
    const engStartAbs =
      engMeta.active && sched.tEngagementStart !== undefined
        ? base + sched.tEngagementStart
        : undefined;
    const revealEndBound = engStartAbs !== undefined ? engStartAbs - 0.05 : slideEnd - 0.05;

    const explanation = (slide.explanationText || '').trim();
    if (slide.commentBaitCliffhanger) {
      pushCue(
        revealStart,
        Math.max(revealStart + 0.5, revealEndBound),
        '❓ اكتب إجابتك في التعليقات 👇'
      );
    } else {
      const revealAns =
        slide.slideType === 'oddOneOut'
          ? slide.options[1]?.trim() || ''
          : slide.slideType === 'silhouetteGuess'
            ? slide.options[0]?.trim() || ''
            : slide.slideType === 'connectionLink'
              ? ''
              : slide.slideType === 'emojiPuzzle'
            ? slide.options[2]?.trim() || ''
            : slide.slideType === 'higherLower'
              ? `${slide.options[3]?.trim() || ''} (${slide.correctIndex === 0 ? 'أعلى' : 'أقل'})`
              : slide.slideType === 'stroopTest'
                ? slide.options[2]?.trim() || slide.options[1]?.trim() || ''
                : slide.slideType === 'memoryFlash'
                  ? `${slide.options[1]?.trim() || ''} في الخانة ${slide.options[2]?.trim() || ''}`
                  : slide.slideType === 'wordCipher'
                    ? slide.options[0]?.trim() || ''
                    : slide.slideType === 'opticalIllusion'
                      ? slide.options[1]?.trim() || ''
                      : slide.slideType === 'barRace'
                        ? (slide.options[slide.correctIndex] || '').replace('|', ':').trim()
                        : slide.slideType === 'fakeText'
                          ? slide.options[3]?.trim() || slide.options[2]?.trim() || ''
                          : (
                              slide.options[slide.slideType === 'clues' ? 3 : slide.correctIndex] || ''
                            ).trim();
      const secExpl = template.showDualCaptions ? (slide.secondaryExplanation || '').trim() : '';
      const revealLines = [
        revealAns
          ? slide.slideType === 'opticalIllusion' || slide.slideType === 'fakeText'
            ? revealAns
            : `الإجابة الصحيحة: ${revealAns}`
          : '',
        explanation ? explanation : '',
        secExpl ? secExpl : '',
      ]
        .filter(Boolean)
        .join('\n');
      if (revealLines) {
        pushCue(revealStart, Math.max(revealStart + 0.5, revealEndBound), revealLines);
      }
    }

    if (engMeta.active && engStartAbs !== undefined) {
      pushCue(engStartAbs, Math.max(engStartAbs + 0.5, slideEnd - 0.05), engMeta.text);
    }
  }

  const endDur = getEndCardDuration(template, timing);
  if (endDur > 0 && activeSlides.length > 0) {
    const contentEnd = getSlidesContentDuration(activeSlides, timing, audio, template);
    const endText = (template.endCardText || 'شكراً لمشاهدتكم').trim();
    const poll = (template.endCommentPollText || template.endCtaText || '').trim();
    pushCue(contentEnd, contentEnd + endDur, poll ? `${endText}\n${poll}` : endText);
  }

  return cues;
}

export function generateProjectSrt(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template: TemplateSettings
): string {
  const cues = buildProjectSubtitleCues(slides, timing, audio, template);
  return (
    cues
      .map(
        (c) =>
          `${c.index}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`
      )
      .join('\n')
      .trim() + '\n'
  );
}

export function generateProjectVtt(
  slides: QuestionSlide[],
  timing: TimingSettings,
  audio: AudioSettings,
  template: TemplateSettings
): string {
  const cues = buildProjectSubtitleCues(slides, timing, audio, template);
  return (
    'WEBVTT\n\n' +
    cues
      .map(
        (c) =>
          `${c.index}\n${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${c.text}\n`
      )
      .join('\n')
      .trim() +
    '\n'
  );
}
