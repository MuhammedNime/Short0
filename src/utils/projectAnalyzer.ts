import {
  QuestionSlide,
  QuizProject,
  computeProjectTimeline,
  getActiveExportSlides,
  getTotalDuration,
  isNarrativeSlideType,
} from '../types/quiz';

export type AnalyzerSeverity = 'ok' | 'warn' | 'critical';

export interface ProjectAnalysisIssue {
  id: string;
  severity: AnalyzerSeverity;
  category: 'duration' | 'density' | 'timing' | 'safeZone' | 'content';
  slideIndex?: number;
  title: string;
  detail: string;
  fixable?: boolean;
}

export interface ProjectAnalysisReport {
  totalDurationSec: number;
  slideCount: number;
  hasCritical: boolean;
  warningCount: number;
  fixableCount: number;
  issues: ProjectAnalysisIssue[];
}

export function analyzeProjectBeforeExport(project: QuizProject): ProjectAnalysisReport {
  const issues: ProjectAnalysisIssue[] = [];
  const activeSlides = getActiveExportSlides(project.slides);
  const totalDurationSec = getTotalDuration(
    activeSlides,
    project.timing,
    project.audio,
    project.template
  );
  const schedules = computeProjectTimeline(
    activeSlides,
    project.timing,
    project.audio,
    project.template
  );
  const isVerticalShorts = (project.template.aspectRatio || '9:16') === '9:16';

  // 1. Duration & Shorts limit check
  if (isVerticalShorts && totalDurationSec > 180) {
    issues.push({
      id: 'shorts-over-3min',
      severity: 'critical',
      category: 'duration',
      title: `مدة الفيديو (${totalDurationSec.toFixed(1)} ث) تتجاوز حد الشورتس (3 دقائق)`,
      detail: 'في الوضع الرأسي 9:16 يُنصح بتقسيم المشاهد إلى فيديوهات أقصر أو استخدام خيار «كل سؤال كفيديو مستقل».',
    });
  } else if (isVerticalShorts && totalDurationSec > 59.5) {
    issues.push({
      id: 'shorts-over-60s',
      severity: 'warn',
      category: 'duration',
      title: `مدة الفيديو (${totalDurationSec.toFixed(1)} ث) أطول من 60 ثانية المثالية للشورتس`,
      detail: 'الفيديوهات تحت 58 ثانية تحصل غالباً على إكمال مشاهدة أعلى في Reels و Shorts و TikTok.',
    });
  }

  // 2. Thinking timer & voiceover sync checks
  const hasAnyVoiceover = project.slides.some(
    (s) =>
      Boolean(s.voiceover?.question?.dataUrl) ||
      Boolean(s.voiceover?.answer?.dataUrl) ||
      Boolean(s.voiceover?.explanation?.dataUrl) ||
      Boolean(s.voiceover?.options?.some((o) => Boolean(o?.dataUrl)))
  );

  if (hasAnyVoiceover && !project.timing.autoSyncWithAudio) {
    issues.push({
      id: 'voice-sync-disabled',
      severity: 'warn',
      category: 'timing',
      title: 'المزامنة التلقائية مع طول الصوت غير مفعّلة',
      detail: 'توجد مقاطع تعليق صوتي في المشاهد؛ تفعيل المزامنة يمنع انقطاع الصوت قبل انتهائه.',
      fixable: true,
    });
  }

  if (project.timing.thinkingDuration < 2.2) {
    issues.push({
      id: 'thinking-too-short',
      severity: 'warn',
      category: 'timing',
      title: `مهلة التفكير قصيرة جداً (${project.timing.thinkingDuration.toFixed(1)} ث)`,
      detail: 'أقل من ثانيتين لا يمنح المشاهد وقتاً كافياً لقراءة الخيارات والمشاركة في التعليقات.',
      fixable: true,
    });
  } else if (project.timing.thinkingDuration > 9) {
    issues.push({
      id: 'thinking-too-long',
      severity: 'warn',
      category: 'timing',
      title: `مهلة التفكير طويلة نسبياً (${project.timing.thinkingDuration.toFixed(1)} ث)`,
      detail: 'في الفيديوهات القصيرة يُفضل مؤقت بين 3.5 إلى 6 ثوانٍ للحفاظ على الإيقاع السريع.',
      fixable: true,
    });
  }

  // 3. Safe-zone vertical/horizontal alignment & scale check
  const qX = project.template.questionX ?? 50;
  const qY = project.template.questionY ?? 29;
  const oX = project.template.optionsX ?? 50;
  const oY = project.template.optionsStartY ?? 51;
  const gScale = project.template.globalScale ?? 1;
  if (
    isVerticalShorts &&
    (qY < 16 || qY > 44 || oY < 38 || oY > 68 || qX < 25 || qX > 75 || oX < 25 || oX > 75 || gScale > 1.15)
  ) {
    issues.push({
      id: 'safe-zone-offset-risk',
      severity: 'warn',
      category: 'safeZone',
      title: 'موضع العناصر قد يقترب من حواف أزرار YouTube / TikTok / Reels',
      detail: 'يوجد إزاحة كبيرة أو تكبير مفرط؛ يُنصح بمراجعة حدود الأمان أو الضغط على الإصلاح التلقائي.',
      fixable: true,
    });
  }

  // 4. Per-slide density & content checks
  activeSlides.forEach((slide: QuestionSlide, idx: number) => {
    const labelNum = idx + 1;
    const isNarrative = isNarrativeSlideType(slide.slideType);
    const qLen = (slide.question || '').trim().length;
    const maxQuestionLen = isNarrative ? 175 : 125;

    if (qLen === 0) {
      issues.push({
        id: `empty-question-${idx}`,
        severity: 'critical',
        category: 'content',
        slideIndex: idx,
        title: `المشهد ${labelNum}: نص السؤال أو الجملة فارغ`,
        detail: 'أضف نصاً للمشهد حتى لا يظهر صندوق فارغ أثناء الريندر.',
      });
    } else if (qLen > maxQuestionLen) {
      issues.push({
        id: `dense-question-${idx}`,
        severity: 'warn',
        category: 'density',
        slideIndex: idx,
        title: `المشهد ${labelNum}: النص طويل (${qLen} حرف)`,
        detail: 'يفضّل اختصار النص لأقل من 125 حرفاً ليبقى الخط كبيراً ومقروءاً بسرعة على الهاتف.',
      });
    }

    if (!isNarrative) {
      const optLimit =
        slide.slideType === 'trueFalse' ||
        slide.slideType === 'versus' ||
        slide.slideType === 'teamBattle'
          ? 2
          : slide.slideType === 'multiple3' || slide.slideType === 'clues'
            ? 3
            : slide.slideType === 'silhouetteGuess'
              ? 1
              : 4;
      const activeOpts = (slide.options || []).slice(0, optLimit);
      const longOptIdx = activeOpts.findIndex((opt) => (opt || '').trim().length > 48);
      if (longOptIdx !== -1) {
        issues.push({
          id: `dense-option-${idx}-${longOptIdx}`,
          severity: 'warn',
          category: 'density',
          slideIndex: idx,
          title: `المشهد ${labelNum}: الخيار ${longOptIdx + 1} طويل (${activeOpts[longOptIdx].trim().length} حرف)`,
          detail: 'الخيارات القصيرة (أقل من 45 حرفاً) تبدو أوضح وأكثر تناسقاً داخل البطاقات.',
        });
      }

      const emptyOptIdx = activeOpts.findIndex((opt) => !(opt || '').trim());
      if (
        emptyOptIdx !== -1 &&
        slide.slideType !== 'clues' &&
        slide.slideType !== 'emojiPuzzle' &&
        slide.slideType !== 'silhouetteGuess'
      ) {
        issues.push({
          id: `empty-option-${idx}-${emptyOptIdx}`,
          severity: 'warn',
          category: 'content',
          slideIndex: idx,
          title: `المشهد ${labelNum}: الخيار ${emptyOptIdx + 1} فارغ`,
          detail: 'املأ جميع الخيارات الظاهرة أو غيّر نوع السؤال.',
        });
      }
    }

    const qVoiceDur = slide.voiceover?.question?.duration || 0;
    const sched = schedules[idx];
    if (qVoiceDur > 0 && sched && sched.tOptionStarts[0] > 0 && qVoiceDur > sched.tThinkingStart + 0.5) {
      issues.push({
        id: `voice-overlap-${idx}`,
        severity: 'warn',
        category: 'timing',
        slideIndex: idx,
        title: `المشهد ${labelNum}: صوت السؤال (${qVoiceDur.toFixed(1)} ث) أطول من وقت ظهوره`,
        detail: 'قد يتداخل صوت السؤال مع العد التنازلي؛ فعّل المزامنة التلقائية أو زد مهلة القراءة.',
        fixable: true,
      });
    }
  });

  if (issues.length === 0) {
    issues.push({
      id: 'all-clear',
      severity: 'ok',
      category: 'content',
      title: 'الحلقة متوازنة وجاهزة للتصدير',
      detail: 'الأحجام والأطوال والتوقيت ومناطق الأمان ضمن النطاق المثالي للمنصات القصيرة.',
    });
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');
  const warningCount = issues.filter((i) => i.severity === 'warn').length;
  const fixableCount = issues.filter((i) => i.fixable).length;

  return {
    totalDurationSec,
    slideCount: project.slides.length,
    hasCritical,
    warningCount,
    fixableCount,
    issues,
  };
}

export function applyAnalyzerAutoFixes(project: QuizProject): QuizProject {
  const nextTiming = { ...project.timing };
  const hasAnyVoiceover = project.slides.some(
    (s) =>
      Boolean(s.voiceover?.question?.dataUrl) ||
      Boolean(s.voiceover?.answer?.dataUrl) ||
      Boolean(s.voiceover?.explanation?.dataUrl) ||
      Boolean(s.voiceover?.options?.some((o) => Boolean(o?.dataUrl)))
  );
  if (hasAnyVoiceover) {
    nextTiming.autoSyncWithAudio = true;
  }
  if (nextTiming.thinkingDuration < 2.2) {
    nextTiming.thinkingDuration = 4;
  } else if (nextTiming.thinkingDuration > 9) {
    nextTiming.thinkingDuration = 6;
  }

  const nextTemplate = { ...project.template };
  const qY = nextTemplate.questionY ?? 29;
  const oY = nextTemplate.optionsStartY ?? 51;
  const qX = nextTemplate.questionX ?? 50;
  const oX = nextTemplate.optionsX ?? 50;
  if (qY < 16 || qY > 44) {
    nextTemplate.questionY = Math.max(18, Math.min(40, qY));
  }
  if (oY < 38 || oY > 68) {
    nextTemplate.optionsStartY = Math.max(42, Math.min(62, oY));
  }
  if (qX < 25 || qX > 75) {
    nextTemplate.questionX = 50;
  }
  if (oX < 25 || oX > 75) {
    nextTemplate.optionsX = 50;
  }
  if ((nextTemplate.globalScale ?? 1) > 1.15) {
    nextTemplate.globalScale = 1;
  }

  return {
    ...project,
    timing: nextTiming,
    template: nextTemplate,
    updatedAt: Date.now(),
  };
}
