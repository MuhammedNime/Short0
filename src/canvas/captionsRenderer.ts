import {
  DynamicCaptionStyle,
  QuestionSlide,
  SlideSchedule,
  TemplateSettings,
  isNarrativeSlideType,
  resolveSlideEngagementCta,
} from '../types/quiz';

export interface ActiveCaptionState {
  text: string;
  secondaryText?: string;
  words: string[];
  activeWordIndex: number;
  phase: 'question' | 'option' | 'explanation';
  alpha: number;
}

export function tokenizeCaptionWords(rawText: string): string[] {
  if (!rawText) return [];
  const cleaned = rawText
    .replace(/\$\$?/g, ' ')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\sqrt\{([^}]+)\}/g, '√$1')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 / $2')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];
  return cleaned.split(' ').filter(Boolean);
}

export function computeActiveCaptionState(
  slide: QuestionSlide,
  localTime: number,
  schedule: SlideSchedule,
  slideIndex = 0,
  totalSlides = 1,
  template?: TemplateSettings
): ActiveCaptionState | null {
  const {
    tQuestionStart,
    tOptionStarts,
    tThinkingStart,
    tRevealStart,
    tEngagementStart,
    endTime,
    startTime,
  } = schedule;
  const slideDur = endTime - startTime;

  if (tEngagementStart !== undefined && localTime >= tEngagementStart) {
    const engMeta = resolveSlideEngagementCta(slide, slideIndex, totalSlides, template);
    if (engMeta.active) {
      const words = tokenizeCaptionWords(engMeta.text);
      if (words.length === 0) return null;
      const span = Math.max(0.4, slideDur - tEngagementStart - 0.08);
      const p = Math.max(0, Math.min(0.999, (localTime - tEngagementStart) / span));
      return {
        text: words.join(' '),
        words,
        activeWordIndex: Math.min(words.length - 1, Math.floor(p * words.length)),
        phase: 'explanation',
        alpha: Math.min(1, (localTime - tEngagementStart) / 0.16),
      };
    }
  }

  if (isNarrativeSlideType(slide.slideType)) {
    const rawSpoken =
      slide.spokenQuestion?.trim() ||
      slide.explanationText?.trim() ||
      slide.question?.trim() ||
      '';
    const words = tokenizeCaptionWords(rawSpoken);
    if (words.length === 0) return null;
    const span = Math.max(0.5, slideDur - tQuestionStart - 0.15);
    const p = Math.max(0, Math.min(0.999, (localTime - tQuestionStart) / span));
    return {
      text: words.join(' '),
      words,
      activeWordIndex: Math.min(words.length - 1, Math.floor(p * words.length)),
      phase: 'question',
      alpha: Math.min(1, Math.max(0, localTime - tQuestionStart) / 0.16),
    };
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

  // Phase 1: Question reading
  if (localTime >= tQuestionStart && localTime < tOptionStarts[0]) {
    const words = tokenizeCaptionWords(slide.question);
    if (words.length === 0) return null;
    const span = Math.max(0.25, tOptionStarts[0] - tQuestionStart);
    const p = Math.max(0, Math.min(0.999, (localTime - tQuestionStart) / span));
    return {
      text: words.join(' '),
      secondaryText: template?.showDualCaptions ? slide.secondaryQuestion?.trim() : undefined,
      words,
      activeWordIndex: Math.min(words.length - 1, Math.floor(p * words.length)),
      phase: 'question',
      alpha: Math.min(1, (localTime - tQuestionStart) / 0.16),
    };
  }

  // Phase 2: Options reading (strictly non-spoiler for puzzle/guessing modes)
  if (localTime >= tOptionStarts[0] && localTime < tThinkingStart) {
    let activeOpt = 0;
    for (let i = 0; i < optCount; i++) {
      if (localTime >= tOptionStarts[i]) {
        activeOpt = i;
      }
    }
    const optStart = tOptionStarts[activeOpt];
    const optEnd =
      activeOpt < optCount - 1 && tOptionStarts[activeOpt + 1] > optStart + 0.02
        ? tOptionStarts[activeOpt + 1]
        : tThinkingStart;
    let optText = slide.options[activeOpt] || '';
    if (slide.slideType === 'oddOneOut') {
      optText = slide.options[2]?.trim() || 'ركّز جيداً! أين المختلف؟ 👀';
    } else if (slide.slideType === 'emojiPuzzle') {
      const hint = slide.options[1]?.trim();
      optText = hint ? `تلميح: ${hint}` : 'خمّن الإجابة من الرموز 🤔';
    } else if (slide.slideType === 'higherLower') {
      optText =
        activeOpt === 0
          ? `${slide.options[0] || ''}: ${slide.options[1] || ''}`.trim()
          : `${slide.options[2] || ''}: أعلى أم أقل؟ ⬆️⬇️`.trim();
    } else if (slide.slideType === 'stroopTest') {
      optText = 'انطق لون الحبر الفعلي بسرعة وليس الكلمة! 🎨';
    } else if (slide.slideType === 'memoryFlash') {
      const targetEmoji = slide.options[1]?.trim() || '🎯';
      optText = `احفظ مكان الرمز ${targetEmoji} قبل أن يختفي! 🧠`;
    } else if (slide.slideType === 'wordCipher') {
      const hint = slide.options[1]?.trim();
      optText = hint ? `تلميح: ${hint}` : 'أكمل الحروف الناقصة لتكشف الكلمة 🔤';
    } else if (slide.slideType === 'opticalIllusion') {
      optText = slide.options[0]?.trim() || 'حدّق في النقطة دون أن ترمش 🌀';
    } else if (slide.slideType === 'silhouetteGuess') {
      optText = slide.options[1]?.trim() || 'ركّز في شكل الظل وخمّن الإجابة! 🗺️';
    } else if (slide.slideType === 'barRace') {
      optText = (slide.options[activeOpt] || '').split('|')[0]?.trim() || '';
    }
    const words = tokenizeCaptionWords(optText);
    if (words.length === 0) return null;
    const span = Math.max(0.22, optEnd - optStart);
    const p = Math.max(0, Math.min(0.999, (localTime - optStart) / span));
    return {
      text: words.join(' '),
      words,
      activeWordIndex: Math.min(words.length - 1, Math.floor(p * words.length)),
      phase: 'option',
      alpha: Math.min(1, (localTime - optStart) / 0.12),
    };
  }

  // Phase 3: Answer & Explanation reveal (or Comment-Bait Cliffhanger)
  const revealWindowEnd = tEngagementStart !== undefined ? tEngagementStart : slideDur;
  if (localTime >= tRevealStart && localTime <= revealWindowEnd) {
    const fullPhrase = slide.commentBaitCliffhanger
      ? '❓ اكتب إجابتك في التعليقات 👇'
      : (() => {
          const expl = slide.explanationText?.trim() || '';
          if (slide.slideType === 'oddOneOut') {
            const ans = slide.options[1]?.trim() || '';
            return expl ? `المختلف: ${ans} — ${expl}` : `المختلف هو: ${ans}`;
          }
          if (slide.slideType === 'emojiPuzzle') {
            const ans = slide.options[2]?.trim() || '';
            return expl ? `${ans} — ${expl}` : `الإجابة الصحيحة: ${ans}`;
          }
          if (slide.slideType === 'higherLower') {
            const dir = slide.correctIndex === 0 ? '⬆️ أعلى' : '⬇️ أقل';
            const val = slide.options[3]?.trim() || '';
            const baseAns = `${slide.options[2] || ''}: ${val} (${dir})`;
            return expl ? `${baseAns} — ${expl}` : baseAns;
          }
          if (slide.slideType === 'stroopTest') {
            const ans = slide.options[2]?.trim() || `اللون هو: ${slide.options[1] || ''}`;
            return expl ? `${ans} — ${expl}` : ans;
          }
          if (slide.slideType === 'memoryFlash') {
            const target = slide.options[1]?.trim() || '';
            const cell = slide.options[2]?.trim() || '';
            const baseAns = `الرمز ${target} في الخانة ${cell}`;
            return expl ? `${baseAns} — ${expl}` : baseAns;
          }
          if (slide.slideType === 'wordCipher') {
            const word = slide.options[0]?.trim() || '';
            return expl ? `الكلمة: ${word} — ${expl}` : `الكلمة الصحيحة: ${word}`;
          }
          if (slide.slideType === 'opticalIllusion') {
            const truth = slide.options[1]?.trim() || '';
            return expl ? `${truth} — ${expl}` : truth;
          }
          if (slide.slideType === 'silhouetteGuess') {
            const ans = slide.options[0]?.trim() || '';
            return expl ? `${ans} — ${expl}` : `الإجابة الصحيحة: ${ans}`;
          }
          if (slide.slideType === 'connectionLink') {
            return expl || 'اكتشف الرابط المشترك!';
          }
          if (slide.slideType === 'teamBattle') {
            const winTeam =
              slide.correctIndex === 1
                ? (slide.options[3] || 'الفريق الأزرق 🟦').trim()
                : (slide.options[2] || 'الفريق الأحمر 🟥').trim();
            const winOpt = slide.options[slide.correctIndex === 1 ? 1 : 0] || '';
            const baseAns = `${winTeam}: ${winOpt}`;
            return expl ? `${baseAns} — ${expl}` : baseAns;
          }
          if (slide.slideType === 'wouldYouRather') {
            const pctA = Math.max(10, Math.min(90, Number(slide.options[2]) || 62));
            const pctB = 100 - pctA;
            const winOpt = slide.correctIndex === 1 ? slide.options[1] : slide.options[0];
            const winPct = slide.correctIndex === 1 ? pctB : pctA;
            const baseAns = `الأكثر تصويتاً: ${winOpt} (${winPct}%)`;
            return expl ? `${baseAns} — ${expl}` : baseAns;
          }
          if (slide.slideType === 'barRace') {
            const raw = slide.options[slide.correctIndex] || '';
            const [lbl, val] = raw.split('|').map((s) => s.trim());
            const baseAns = val ? `المتصدر #1: ${lbl} (${val})` : `المتصدر #1: ${lbl}`;
            return expl ? `${baseAns} — ${expl}` : baseAns;
          }
          const ansIdx = slide.slideType === 'clues' ? 3 : slide.correctIndex;
          const answerText = slide.options[ansIdx] || '';
          return expl ? `${answerText} — ${expl}` : `الإجابة الصحيحة: ${answerText}`;
        })();
    const words = tokenizeCaptionWords(fullPhrase);
    if (words.length === 0) return null;
    const span = Math.max(0.5, revealWindowEnd - tRevealStart - 0.15);
    const p = Math.max(0, Math.min(0.999, (localTime - tRevealStart) / span));
    return {
      text: words.join(' '),
      secondaryText: template?.showDualCaptions ? slide.secondaryExplanation?.trim() : undefined,
      words,
      activeWordIndex: Math.min(words.length - 1, Math.floor(p * words.length)),
      phase: 'explanation',
      alpha: Math.min(1, (localTime - tRevealStart) / 0.18),
    };
  }

  return null;
}

function drawRoundedCaptionPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawDynamicCaptionsOverlay(
  ctx: CanvasRenderingContext2D,
  state: ActiveCaptionState | null,
  template: TemplateSettings,
  W: number,
  H: number,
  fontStack: string
): void {
  if (!state || state.words.length === 0 || state.alpha <= 0.02) return;

  const isWide = W > H;
  const style: DynamicCaptionStyle = template.dynamicCaptionStyle || 'pillKaraoke';
  const defaultY = isWide ? 87 : 85;
  const captionY = H * (Math.max(12, Math.min(93, template.dynamicCaptionY ?? defaultY)) / 100);
  const maxBoxW = isWide ? W * 0.72 : W * 0.84;

  // Show a focused window of words so Shorts captions remain punchy and readable
  const windowSize =
    style === 'viralPop' ? (isWide ? 4 : 3) : isWide ? 8 : 6;
  const chunkIdx = Math.floor(state.activeWordIndex / windowSize);
  const startWord = chunkIdx * windowSize;
  const visibleWords = state.words.slice(startWord, startWord + windowSize);
  const localActiveIdx = state.activeWordIndex - startWord;

  if (visibleWords.length === 0) return;

  const fontSize =
    style === 'viralPop' ? (isWide ? 46 : 52) : isWide ? 36 : 42;
  const wordGap = style === 'viralPop' ? 18 : 14;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, state.alpha));
  ctx.font = `${style === 'viralPop' ? '900' : '800'} ${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'middle';

  // Wrap visibleWords into at most 2 lines RTL-aware
  const measured = visibleWords.map((w, idx) => ({
    word: w,
    isActive: idx === localActiveIdx,
    isPast: idx < localActiveIdx,
    width: ctx.measureText(w).width + (style === 'pillKaraoke' ? 22 : style === 'viralPop' ? 10 : 6),
  }));

  const lines: typeof measured[] = [[]];
  let currentLineW = 0;
  for (const item of measured) {
    const added = item.width + (lines[lines.length - 1].length > 0 ? wordGap : 0);
    if (lines[lines.length - 1].length > 0 && currentLineW + added > maxBoxW - 44) {
      lines.push([item]);
      currentLineW = item.width;
    } else {
      lines[lines.length - 1].push(item);
      currentLineW += added;
    }
  }

  const lineH = fontSize * 1.48;
  const totalH = lines.length * lineH + 22;
  const maxLineW = Math.max(
    180,
    ...lines.map(
      (ln) => ln.reduce((acc, it) => acc + it.width, 0) + Math.max(0, ln.length - 1) * wordGap
    )
  );
  const containerW = Math.min(maxBoxW, maxLineW + 46);
  const containerX = (W - containerW) / 2;
  const containerY = captionY - totalH / 2;

  if (style === 'cleanGlass') {
    drawRoundedCaptionPill(ctx, containerX, containerY, containerW, totalH, 24);
    ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (style === 'pillKaraoke') {
    drawRoundedCaptionPill(ctx, containerX, containerY, containerW, totalH, 26);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 214, 162, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const hasArabicText = /[\u0600-\u06FF]/.test(visibleWords.join(' '));
  const activeBg =
    state.phase === 'explanation'
      ? template.correctColor || '#10b981'
      : style === 'boldYellow'
        ? '#facc15'
        : '#f59e0b';

  for (let lIdx = 0; lIdx < lines.length; lIdx++) {
    const line = lines[lIdx];
    const lineW =
      line.reduce((acc, it) => acc + it.width, 0) + Math.max(0, line.length - 1) * wordGap;
    const cy = containerY + 11 + lineH * (lIdx + 0.5);

    // Draw words right-to-left if Arabic, left-to-right if English/Numbers
    let cursor = hasArabicText ? W / 2 + lineW / 2 : W / 2 - lineW / 2;

    for (const item of line) {
      const wX = hasArabicText ? cursor - item.width : cursor;
      const wordCenterX = wX + item.width / 2;

      ctx.save();
      if (item.isActive) {
        const popAmt = style === 'viralPop' ? 1.16 : 1.07;
        ctx.translate(wordCenterX, cy);
        ctx.scale(popAmt, popAmt);
        ctx.translate(-wordCenterX, -cy);
      }

      if (item.isActive && style === 'pillKaraoke') {
        drawRoundedCaptionPill(ctx, wX, cy - lineH * 0.42, item.width, lineH * 0.84, 14);
        ctx.fillStyle = activeBg;
        ctx.fill();
      }

      ctx.textAlign = 'center';
      if (style === 'viralPop') {
        const hasDigitOrHook = /[\d٠-٩?!؟%🔥⚡]/.test(item.word);
        ctx.lineJoin = 'round';
        ctx.lineWidth = item.isActive ? 14 : 12;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.96)';
        ctx.strokeText(item.word, wordCenterX, cy);
        ctx.shadowColor = item.isActive
          ? state.phase === 'explanation'
            ? 'rgba(74, 222, 128, 0.72)'
            : 'rgba(250, 204, 21, 0.72)'
          : 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = item.isActive ? 16 : 8;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = item.isActive
          ? state.phase === 'explanation'
            ? '#4ade80'
            : hasDigitOrHook
              ? '#38bdf8'
              : '#facc15'
          : hasDigitOrHook
            ? '#fde047'
            : '#FFFFFF';
        ctx.fillText(item.word, wordCenterX, cy);
      } else if (style === 'boldYellow') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
        ctx.strokeText(item.word, wordCenterX, cy);
        if (item.isActive) {
          ctx.shadowColor = state.phase === 'explanation' ? 'rgba(74,222,128,0.6)' : 'rgba(250,204,21,0.6)';
          ctx.shadowBlur = 12;
        }
        ctx.fillStyle = item.isActive
          ? state.phase === 'explanation'
            ? '#4ade80'
            : '#facc15'
          : item.isPast
            ? '#FFFFFF'
            : 'rgba(255, 255, 255, 0.78)';
        ctx.fillText(item.word, wordCenterX, cy);
      } else if (style === 'cleanGlass') {
        ctx.fillStyle = item.isActive
          ? state.phase === 'explanation'
            ? '#4ade80'
            : '#fde047'
          : item.isPast
            ? '#F8FAFC'
            : 'rgba(226, 232, 240, 0.72)';
        ctx.fillText(item.word, wordCenterX, cy);
      } else {
        // pillKaraoke
        ctx.fillStyle = item.isActive
          ? '#0b0f17'
          : item.isPast
            ? '#FFFFFF'
            : 'rgba(255, 255, 255, 0.74)';
        ctx.fillText(item.word, wordCenterX, cy);
      }
      ctx.restore();

      cursor = hasArabicText ? wX - wordGap : wX + item.width + wordGap;
    }
  }

  // Optional Simultaneous Dual-Language Translated Subtitle Pill below primary line
  const secLine = template.showDualCaptions ? (state.secondaryText || '').trim() : '';
  if (secLine) {
    const secFontSize = isWide ? 24 : 26;
    ctx.font = `700 ${secFontSize}px ${fontStack}`;
    const hasSecArabic = /[\u0600-\u06FF]/.test(secLine);
    ctx.direction = hasSecArabic ? 'rtl' : 'ltr';
    const maxSecW = Math.min(maxBoxW, W * 0.86);
    const measuredSecW = Math.min(maxSecW - 36, ctx.measureText(secLine).width);
    const secBoxW = Math.max(180, measuredSecW + 34);
    const secBoxH = secFontSize * 1.55;
    const secY = containerY + totalH + 8;
    if (secY + secBoxH < H - 14) {
      drawRoundedCaptionPill(ctx, (W - secBoxW) / 2, secY, secBoxW, secBoxH, 16);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(secLine, W / 2, secY + secBoxH / 2 + 1, maxSecW - 24);
    }
  }

  ctx.restore();
}
