import {
  QuestionSlide,
  QuizCategory,
  SceneCharacterAction,
  SlideType,
  createUniqueId,
  isNarrativeSlideType,
} from '../types/quiz';

export type BulkSplitMode = 'auto' | 'paragraphs' | 'lines';
export type FlexibleImportFormat = 'auto' | SlideType;

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const normDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));

const Q_HEADER_RE =
  /^\s*(?:(?:السؤال|سؤال|اللغز|لغز|س|Q|Riddle)\s*[\d٠-٩]*\s*[).:\-/،]\s*|[\d٠-٩]+\s*[).:\-/،]\s+)/i;
const OPT_PREFIX_RE = /^\s*(?:[أابجدهـ]|[A-Da-d]|[1-4١-٤])\s*[).:\-،]\s+/;
const BULLET_PREFIX_RE = /^\s*[-•●▪◆]\s+/;
const ANSWER_LINE_RE =
  /^\s*(?:الإجابة|الاجابة|الجواب|الحل|Correct(?:\s*Answer)?|Answer)(?:\s*الصحيحة|\s*الصحيح)?\s*[:：\-]\s*(.+)$/i;
const REVEAL_EXPLANATION_RE =
  /^\s*(?:كشف\s*اللغز|التفسير|التوضيح|السبب|السر|الشرح|التحليل|Reveal|Explanation)\s*[:：\-]\s*(.+)$/i;
const HINT_LINE_RE =
  /^\s*(?:تلميح\s*[\d٠-٩]*|التلميح\s*[\d٠-٩]*|Hint\s*\d*)\s*[:：\-]\s*(.+)$/i;
const SOURCE_LINE_RE = /^\s*(?:—|-|المصدر\s*[:：]|سورة\s+|حديث\s+)/;

const ACTION_TAG_MAP: Array<{ patterns: string[]; action: SceneCharacterAction }> = [
  { patterns: ['[مندهش]', '[صدمة]', '[shock]'], action: 'shock' },
  { patterns: ['[يفكر]', '[تفكير]', '[think]'], action: 'think' },
  { patterns: ['[يتساءل]', '[سؤال]', '[question]'], action: 'question' },
  { patterns: ['[يحتفل]', '[فوز]', '[نجاح]', '[celebrate]'], action: 'celebrate' },
  { patterns: ['[خاشع]', '[دعاء]', '[pray]'], action: 'pray' },
  { patterns: ['[يشرح]', '[explain]'], action: 'explain' },
];

const VALID_SLIDE_TYPES = new Set<SlideType>([
  'multiple',
  'multiple3',
  'trueFalse',
  'clues',
  'versus',
  'oddOneOut',
  'emojiPuzzle',
  'elimination',
  'higherLower',
  'tierList',
  'fakeText',
  'stroopTest',
  'memoryFlash',
  'wouldYouRather',
  'bracket',
  'wordCipher',
  'opticalIllusion',
  'barRace',
  'storyScene',
  'topList',
  'quoteCard',
  'dialogue',
  'reminderKaraoke',
  'stickmanScene',
  'blitzRush',
  'silhouetteGuess',
  'connectionLink',
  'teamBattle',
]);

export function extractSceneActionTag(line: string): {
  cleanLine: string;
  action: SceneCharacterAction;
} {
  let cleanLine = line.trim();
  let action: SceneCharacterAction = 'explain';
  for (const entry of ACTION_TAG_MAP) {
    for (const pat of entry.patterns) {
      if (cleanLine.includes(pat)) {
        action = entry.action;
        cleanLine = cleanLine.replace(pat, '').trim();
        return { cleanLine, action };
      }
    }
  }
  return { cleanLine, action };
}

function letterOrDigitToIndex(raw: string): number {
  const t = normDigits(raw.trim()).replace(/[().:\s]/g, '');
  if (/^[1-4]$/.test(t)) return Number(t) - 1;
  if (/^[أا]$/.test(t) || /^[Aa]$/.test(t)) return 0;
  if (/^ب$/.test(t) || /^[Bb]$/.test(t)) return 1;
  if (/^ج$/.test(t) || /^[Cc]$/.test(t)) return 2;
  if (/^د$/.test(t) || /^[Dd]$/.test(t)) return 3;
  return -1;
}

function stripOptionDecorators(raw: string): { clean: string; markedCorrect: boolean } {
  let text = raw.trim();
  let markedCorrect = false;
  if (/^[*✓✔+]/.test(text) || /[*✓✔]$/.test(text)) {
    markedCorrect = true;
    text = text.replace(/^[*✓✔+\s]+|[*✓✔\s]+$/g, '');
  }
  text = text.replace(OPT_PREFIX_RE, '').replace(BULLET_PREFIX_RE, '').trim();
  if (/^[*✓✔+]/.test(text) || /[*✓✔]$/.test(text)) {
    markedCorrect = true;
    text = text.replace(/^[*✓✔+\s]+|[*✓✔\s]+$/g, '').trim();
  }
  return { clean: text, markedCorrect };
}

function parseJsonInput(
  trimmed: string,
  defaultCategory: QuizCategory,
  formatOverride: FlexibleImportFormat
): QuestionSlide[] | null {
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? (((parsed as { slides?: unknown; questions?: unknown }).slides ??
            (parsed as { questions?: unknown }).questions ??
            []) as unknown[])
        : [];
    if (!Array.isArray(arr) || arr.length === 0) return null;

    const slides: QuestionSlide[] = [];
    arr.forEach((rawItem, idx) => {
      const obj = rawItem as Record<string, unknown>;
      if (!obj || typeof obj.question !== 'string' || !obj.question.trim()) return;
      const rawSt = typeof obj.slideType === 'string' ? (obj.slideType as SlideType) : undefined;
      const st: SlideType =
        formatOverride !== 'auto'
          ? formatOverride
          : rawSt && VALID_SLIDE_TYPES.has(rawSt)
            ? rawSt
            : 'multiple';
      const optsRaw = Array.isArray(obj.options) ? obj.options.map((o) => String(o ?? '')) : [];
      const maxIdx =
        st === 'trueFalse' || st === 'versus' || st === 'higherLower' || st === 'wouldYouRather'
          ? 1
          : st === 'multiple3'
            ? 2
            : 3;
      const safeOpts: [string, string, string, string] = [
        optsRaw[0] ?? '',
        optsRaw[1] ?? '',
        optsRaw[2] ?? '',
        optsRaw[3] ?? '',
      ];
      slides.push({
        id: createUniqueId(`imp-${idx + 1}`),
        slideType: st,
        category: (typeof obj.category === 'string' ? obj.category : defaultCategory) as QuizCategory,
        badgeText:
          typeof obj.badgeText === 'string' && obj.badgeText.trim()
            ? obj.badgeText.trim()
            : `سؤال ${slides.length + 1}`,
        question: obj.question.trim(),
        options: safeOpts,
        correctIndex: Math.max(0, Math.min(maxIdx, Number(obj.correctIndex) || 0)) as 0 | 1 | 2 | 3,
        explanationText: typeof obj.explanationText === 'string' ? obj.explanationText.trim() : '',
        explanationSource:
          typeof obj.explanationSource === 'string' ? obj.explanationSource.trim() : undefined,
        imageDataUrl: typeof obj.imageDataUrl === 'string' ? obj.imageDataUrl : undefined,
        imageName: typeof obj.imageName === 'string' ? obj.imageName : undefined,
        revealImageDataUrl:
          typeof obj.revealImageDataUrl === 'string' ? obj.revealImageDataUrl : undefined,
        revealImageName:
          typeof obj.revealImageName === 'string' ? obj.revealImageName : undefined,
        spotDiffTarget:
          obj.spotDiffTarget && typeof obj.spotDiffTarget === 'object'
            ? (obj.spotDiffTarget as QuestionSlide['spotDiffTarget'])
            : undefined,
        cipherVisualMode:
          obj.cipherVisualMode === 'opticalGrid' || obj.cipherVisualMode === 'tiles'
            ? obj.cipherVisualMode
            : undefined,
        secondaryQuestion:
          typeof obj.secondaryQuestion === 'string' ? obj.secondaryQuestion : undefined,
        secondaryExplanation:
          typeof obj.secondaryExplanation === 'string' ? obj.secondaryExplanation : undefined,
        speakerNames: Array.isArray(obj.speakerNames)
          ? [String(obj.speakerNames[0] ?? ''), String(obj.speakerNames[1] ?? '')]
          : undefined,
        sceneDurationSec:
          typeof obj.sceneDurationSec === 'number' ? obj.sceneDurationSec : undefined,
        sceneAction:
          typeof obj.sceneAction === 'string' ? (obj.sceneAction as SceneCharacterAction) : undefined,
        reminderMood:
          typeof obj.reminderMood === 'string'
            ? (obj.reminderMood as QuestionSlide['reminderMood'])
            : undefined,
      });
    });
    return slides.length > 0 ? slides : null;
  } catch {
    return null;
  }
}

function parseDelimitedLine(
  line: string,
  idx: number,
  defaultCategory: QuizCategory,
  targetSlideType: SlideType | 'auto'
): QuestionSlide | null {
  const parts = line
    .split(/\s*\|\s*|\t+/)
    .map((p) => p.trim())
    .filter((p, pIdx) => pIdx === 0 || p.length > 0);
  if (parts.length < 2) return null;

  const question = parts[0].replace(Q_HEADER_RE, '').trim() || parts[0];

  if (targetSlideType === 'reminderKaraoke') {
    const wordCount = question.split(/\s+/).filter(Boolean).length;
    const estSec = Math.min(18, Math.max(4.5, Math.round(wordCount * 0.55 * 2) / 2));
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: 'reminderKaraoke',
      category: defaultCategory,
      badgeText: `تذكير ${idx + 1}`,
      question,
      options: [parts[1] || '', '', '', ''],
      correctIndex: 0,
      explanationText: parts[2] || '',
      sceneDurationSec: estSec,
      reminderMood: 'dawnMist',
    };
  }

  if (targetSlideType === 'storyScene' || targetSlideType === 'stickmanScene') {
    const { cleanLine, action } = extractSceneActionTag(question);
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: targetSlideType,
      category: defaultCategory,
      badgeText: `مشهد ${idx + 1}`,
      question: cleanLine,
      options: [parts[1] || '', parts[2] || '', parts[3] || '', parts[4] || ''],
      correctIndex: 0,
      explanationText: parts[5] || '',
      sceneDurationSec: 5.5,
      sceneActorStyle: 'stickman',
      sceneAction: action,
      sceneCameraMotion: idx % 2 === 0 ? 'zoomIn' : 'static',
    };
  }

  if (targetSlideType === 'quoteCard' || targetSlideType === 'topList' || targetSlideType === 'dialogue' || targetSlideType === 'fakeText') {
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: targetSlideType,
      category: defaultCategory,
      badgeText: `${targetSlideType === 'quoteCard' ? 'اقتباس' : targetSlideType === 'topList' ? 'قائمة' : 'حوار'} ${idx + 1}`,
      question,
      options: [parts[1] || '', parts[2] || '', parts[3] || '', parts[4] || ''],
      correctIndex: 0,
      explanationText: parts[5] || '',
      sceneDurationSec: 6.5,
    };
  }

  // Check if trueFalse or 2-option
  const bodyParts = parts.slice(1);
  const tfTokenRe = /^(?:صح|خطأ|غلط|true|false|نعم|لا)$/i;
  const b0Raw = bodyParts[0] || '';
  const b1Raw = bodyParts[1] || '';
  const b0Clean = b0Raw.replace(/[*✓✔+\s]/g, '');
  const b1Clean = b1Raw.replace(/[*✓✔+\s]/g, '');
  const hasTwoTfTokens = tfTokenRe.test(b0Clean) && tfTokenRe.test(b1Clean);
  const looksTrueFalse =
    targetSlideType === 'trueFalse' ||
    (targetSlideType === 'auto' &&
      tfTokenRe.test(b0Clean) &&
      (bodyParts.length === 1 || hasTwoTfTokens || bodyParts.length === 2));

  if (looksTrueFalse) {
    let isFalse = /خطأ|غلط|false|no|لا|2/i.test(b0Clean);
    if (hasTwoTfTokens) {
      const o0 = stripOptionDecorators(b0Raw);
      const o1 = stripOptionDecorators(b1Raw);
      if (o1.markedCorrect && !o0.markedCorrect) isFalse = true;
      else if (o0.markedCorrect && !o1.markedCorrect) isFalse = false;
    }
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: 'trueFalse',
      category: defaultCategory,
      badgeText: `صح أم خطأ · ${idx + 1}`,
      question,
      options: ['صح', 'خطأ', '', ''],
      correctIndex: isFalse ? 1 : 0,
      explanationText: hasTwoTfTokens ? bodyParts[2] || '' : bodyParts[1] || '',
    };
  }

  if (
    targetSlideType === 'versus' ||
    targetSlideType === 'wouldYouRather' ||
    (targetSlideType === 'auto' && bodyParts.length === 2)
  ) {
    const o0 = stripOptionDecorators(bodyParts[0]);
    const o1 = stripOptionDecorators(bodyParts[1] || '');
    const cIdx: 0 | 1 = o1.markedCorrect && !o0.markedCorrect ? 1 : 0;
    const st: SlideType =
      targetSlideType === 'wouldYouRather' ? 'wouldYouRather' : 'versus';
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: st,
      category: defaultCategory,
      badgeText: st === 'wouldYouRather' ? `لو خيّروك · ${idx + 1}` : `مقارنة VS · ${idx + 1}`,
      question,
      options: [o0.clean || 'الطرف الأول', o1.clean || 'الطرف الثاني', '', ''],
      correctIndex: cIdx,
      explanationText: bodyParts[2] || '',
    };
  }

  // Multiple 3 or 4 options (or clues / elimination / tierList / higherLower / etc.)
  const isThree =
    targetSlideType === 'multiple3' ||
    (targetSlideType === 'auto' && bodyParts.length === 3);

  if (isThree) {
    let correctIndex: 0 | 1 | 2 = 0;
    const opts: [string, string, string, string] = ['', '', '', ''];
    for (let k = 0; k < 3; k++) {
      const parsed = stripOptionDecorators(bodyParts[k] || '');
      if (parsed.markedCorrect) correctIndex = k as 0 | 1 | 2;
      opts[k] = parsed.clean;
    }
    const extra = bodyParts[3] || '';
    let explanation = bodyParts[4] || '';
    if (/^[1-3]$/.test(normDigits(extra))) {
      correctIndex = (Number(normDigits(extra)) - 1) as 0 | 1 | 2;
    } else if (extra) {
      explanation = extra;
    }
    return {
      id: createUniqueId(`imp-${idx + 1}`),
      slideType: 'multiple3',
      category: defaultCategory,
      badgeText: `السؤال ${idx + 1}`,
      question,
      options: opts,
      correctIndex,
      explanationText: explanation,
    };
  }

  // 4-slot types
  const finalType: SlideType =
    targetSlideType === 'auto' ? 'multiple' : targetSlideType;
  let correctIndex: 0 | 1 | 2 | 3 = finalType === 'clues' ? 3 : 0;
  const opts: [string, string, string, string] = ['', '', '', ''];
  for (let k = 0; k < 4; k++) {
    const parsed = stripOptionDecorators(bodyParts[k] || '');
    if (parsed.markedCorrect) correctIndex = k as 0 | 1 | 2 | 3;
    opts[k] = parsed.clean;
  }
  const maybeIdxOrNote = bodyParts[4] || '';
  let explanation = bodyParts[5] || '';
  const normDigit = normDigits(maybeIdxOrNote);
  if (/^[1-4]$/.test(normDigit)) {
    correctIndex = (Number(normDigit) - 1) as 0 | 1 | 2 | 3;
  } else if (maybeIdxOrNote) {
    const mapped = letterOrDigitToIndex(maybeIdxOrNote);
    if (mapped >= 0 && mapped <= 3 && maybeIdxOrNote.length <= 6) {
      correctIndex = mapped as 0 | 1 | 2 | 3;
    } else {
      explanation = maybeIdxOrNote;
    }
  }
  return {
    id: createUniqueId(`imp-${idx + 1}`),
    slideType: finalType,
    category: defaultCategory,
    badgeText:
      finalType === 'clues' ? `تحدي التلميحات · ${idx + 1}` : `السؤال ${idx + 1}`,
    question,
    options: opts,
    correctIndex,
    explanationText: explanation,
  };
}

function splitAutoBlocks(trimmed: string, splitMode: BulkSplitMode): string[] {
  if (splitMode === 'lines') {
    return trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  if (splitMode === 'paragraphs') {
    return trimmed
      .split(/\r?\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);
  }

  // 'auto': First split by blank lines or horizontal dividers (--- / ===)
  const blankBlocks = trimmed
    .split(/\r?\n\s*(?:---+|\*\*\*+|===+)\s*\r?\n|\r?\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blankBlocks.length > 1) return blankBlocks;

  // Single block with multiple lines: check if pipe-delimited per line OR numbered questions without blank lines
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length <= 1) return blankBlocks;

  // If most lines have | or tab, treat each line as an independent item
  const delimitedCount = lines.filter((l) => l.includes('|') || l.includes('\t')).length;
  if (delimitedCount >= Math.max(1, Math.floor(lines.length * 0.5))) {
    return lines;
  }

  // Check if lines contain explicit numbered/question headers ("1- ", "س1:", "اللغز 1:") without blank lines
  const headerIndices: number[] = [];
  let lastHeaderNum: number | null = null;
  lines.forEach((line, i) => {
    const prevCount =
      headerIndices.length > 0 ? i - headerIndices[headerIndices.length - 1] : 99;
    if (prevCount < 2) return;

    const isNamedHeader =
      /^\s*(?:السؤال|سؤال|اللغز|لغز|س|Q|Riddle)\s*[\d٠-٩]*\s*[).:\-/،]/i.test(line);
    if (isNamedHeader) {
      headerIndices.push(i);
      lastHeaderNum = null;
      return;
    }

    const numMatch = line.match(/^\s*([\d٠-٩]+)\s*[).:\-/،]\s+/);
    if (numMatch) {
      const n = Number(normDigits(numMatch[1]));
      const hasQuestionMark = line.includes('؟') || line.includes('?');
      const nextLine = lines[i + 1] || '';
      const nextIsLetterOpt = /^\s*(?:[*✓✔+]\s*)?(?:[أابجدهـ]|[A-Da-d])\s*[).:\-،]\s+/.test(nextLine) || /^\s*[*✓✔+]\s+/.test(nextLine);
      const isExpectedNextNum = lastHeaderNum !== null && n === lastHeaderNum + 1;
      const isFirstHeader =
        headerIndices.length === 0 &&
        i === 0 &&
        (hasQuestionMark || nextIsLetterOpt);

      if (isFirstHeader || (headerIndices.length > 0 && (isExpectedNextNum || hasQuestionMark || (n === 1 && prevCount >= 3)))) {
        headerIndices.push(i);
        lastHeaderNum = n;
      }
    }
  });

  if (headerIndices.length >= 2) {
    const grouped: string[] = [];
    for (let h = 0; h < headerIndices.length; h++) {
      const start = headerIndices[h];
      const end = h + 1 < headerIndices.length ? headerIndices[h + 1] : lines.length;
      grouped.push(lines.slice(start, end).join('\n'));
    }
    return grouped;
  }

  return blankBlocks;
}

function parseCsvRowCells(line: string, delimiter: ',' | ';'): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseCsvInput(
  trimmed: string,
  defaultCategory: QuizCategory,
  formatOverride: FlexibleImportFormat
): QuestionSlide[] | null {
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  // Only engage CSV mode if lines do not already use pipe/tab delimiters and look tabular
  if (lines.some((l) => l.includes('|') || l.includes('\t'))) return null;
  const firstCommaCount = (lines[0].match(/,/g) || []).length;
  const firstSemiCount = (lines[0].match(/;/g) || []).length;
  const delimiter: ',' | ';' | null =
    firstSemiCount >= 2 ? ';' : firstCommaCount >= 2 ? ',' : null;
  if (!delimiter) return null;

  const matchingRows = lines.filter((l) => parseCsvRowCells(l, delimiter).length >= 3);
  if (matchingRows.length < Math.max(1, Math.floor(lines.length * 0.6))) return null;

  const parsedRows = lines.map((l) => parseCsvRowCells(l, delimiter));
  // Skip header row if first row contains header keywords
  const headerProbe = (parsedRows[0]?.[0] || '').toLowerCase();
  const looksLikeHeader =
    headerProbe === 'question' ||
    headerProbe === 'السؤال' ||
    headerProbe === 'سؤال' ||
    headerProbe === 'نص السؤال' ||
    headerProbe === 'q';
  const dataRows = looksLikeHeader ? parsedRows.slice(1) : parsedRows;
  if (dataRows.length === 0) return null;

  const slides: QuestionSlide[] = [];
  dataRows.forEach((cells, idx) => {
    const q = (cells[0] || '').trim();
    if (!q) return;
    // Map CSV columns cleanly via parseDelimitedLine style using pipe join
    const normalizedLine = cells.map((c) => c.replace(/\|/g, ' ')).join(' | ');
    const slide = parseDelimitedLine(normalizedLine, idx, defaultCategory, formatOverride);
    if (slide) slides.push(slide);
  });
  return slides.length > 0 ? slides : null;
}

export function parseFlexibleBulkImportText(
  rawText: string,
  options?: {
    defaultCategory?: QuizCategory;
    formatOverride?: FlexibleImportFormat;
    splitMode?: BulkSplitMode;
  }
): QuestionSlide[] {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  const defaultCategory: QuizCategory = options?.defaultCategory ?? 'general';
  const formatOverride: FlexibleImportFormat = options?.formatOverride ?? 'auto';
  const splitMode: BulkSplitMode = options?.splitMode ?? 'auto';

  // 1) Try JSON array / object directly
  const fromJson = parseJsonInput(trimmed, defaultCategory, formatOverride);
  if (fromJson) return fromJson;

  // 1b) Try CSV / Excel semicolon-or-comma table rows directly
  const fromCsv = parseCsvInput(trimmed, defaultCategory, formatOverride);
  if (fromCsv) return fromCsv;

  // 2) Split blocks flexibly
  const blocks = splitAutoBlocks(trimmed, splitMode);
  const parsed: QuestionSlide[] = [];

  blocks.forEach((block, bIdx) => {
    // Check if the entire block is a single delimited line ("Question | opt1 | opt2 ...")
    if (!block.includes('\n') && (block.includes('|') || block.includes('\t'))) {
      const slide = parseDelimitedLine(block, bIdx, defaultCategory, formatOverride);
      if (slide) parsed.push(slide);
      return;
    }

    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    // 2a) Reminder / Raw Dua Mode
    if (formatOverride === 'reminderKaraoke') {
      let sourceLine = '';
      let bodyLines = lines;
      if (lines.length >= 2 && SOURCE_LINE_RE.test(lines[lines.length - 1])) {
        sourceLine = lines[lines.length - 1].replace(/^(?:—|-|المصدر\s*[:：])\s*/, '').trim();
        bodyLines = lines.slice(0, -1);
      }
      const prayerText = bodyLines.join(' ');
      const wordCount = prayerText.split(/\s+/).filter(Boolean).length;
      const estSec = Math.min(18, Math.max(4.5, Math.round(wordCount * 0.55 * 2) / 2));
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: 'reminderKaraoke',
        category: defaultCategory,
        badgeText: `تذكير ${parsed.length + 1}`,
        question: prayerText,
        options: [sourceLine, '', '', ''],
        correctIndex: 0,
        explanationText: '',
        sceneDurationSec: estSec,
        reminderMood: 'dawnMist',
      });
      return;
    }

    // 2b) Narrative / Stickman / Story / Quote / TopList / Dialogue / FakeText Mode
    if (
      formatOverride !== 'auto' &&
      isNarrativeSlideType(formatOverride)
    ) {
      const { cleanLine, action } = extractSceneActionTag(lines[0] || '');
      const notes = lines.slice(1, 5);
      const extraNote = lines.slice(5).join(' ');
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: formatOverride,
        category: defaultCategory,
        badgeText:
          formatOverride === 'quoteCard'
            ? `اقتباس ${parsed.length + 1}`
            : formatOverride === 'topList'
              ? `قائمة ${parsed.length + 1}`
              : `مشهد ${parsed.length + 1}`,
        question: cleanLine,
        options: [notes[0] || '', notes[1] || '', notes[2] || '', notes[3] || ''],
        correctIndex: 0,
        explanationText: extraNote,
        sceneDurationSec: 5.8,
        sceneActorStyle: 'stickman',
        sceneAction: action,
        sceneCameraMotion: bIdx % 2 === 0 ? 'zoomIn' : 'static',
      });
      return;
    }

    // 2c) Single-line item in 'lines' mode (flashcard or quick sentence without options)
    if (lines.length === 1) {
      const singleText = lines[0].replace(Q_HEADER_RE, '').trim() || lines[0];
      const { cleanLine, action } = extractSceneActionTag(singleText);
      const fallbackType: SlideType =
        formatOverride === 'auto' ? 'quoteCard' : formatOverride;
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: fallbackType,
        category: defaultCategory,
        badgeText:
          fallbackType === 'quoteCard' ? `فكرة ${parsed.length + 1}` : `عنصر ${parsed.length + 1}`,
        question: cleanLine,
        options: ['', '', '', ''],
        correctIndex: 0,
        explanationText: '',
        sceneDurationSec: 5.5,
        sceneAction: action,
      });
      return;
    }

    // 2d) 2-line Q & A block ("س: ..." / "ج: ..." or Riddle + Solution or Question + Answer)
    if (lines.length === 2 && formatOverride === 'auto') {
      const looksRiddleHeader = /^\s*(?:اللغز|لغز|Riddle)\b/i.test(lines[0]);
      const q = lines[0].replace(Q_HEADER_RE, '').trim() || lines[0];
      const line2 = lines[1];
      const ansMatch = line2.match(ANSWER_LINE_RE);
      const revMatch = line2.match(REVEAL_EXPLANATION_RE);
      const ans = (ansMatch ? ansMatch[1] : revMatch ? revMatch[1] : line2)
        .replace(OPT_PREFIX_RE, '')
        .trim();
      const isTf = /^(?:صح|خطأ|غلط|true|false)$/i.test(ans.replace(/[*✓✔+\s]/g, ''));
      if (isTf) {
        const isFalse = /خطأ|غلط|false/i.test(ans);
        parsed.push({
          id: createUniqueId(`imp-${bIdx + 1}`),
          slideType: 'trueFalse',
          category: defaultCategory,
          badgeText: `صح أم خطأ · ${parsed.length + 1}`,
          question: q,
          options: ['صح', 'خطأ', '', ''],
          correctIndex: isFalse ? 1 : 0,
          explanationText: '',
        });
      } else if (looksRiddleHeader || Boolean(ansMatch) || Boolean(revMatch)) {
        parsed.push({
          id: createUniqueId(`imp-${bIdx + 1}`),
          slideType: 'clues',
          category: defaultCategory,
          badgeText: `🔍 لغز وحل · ${parsed.length + 1}`,
          question: q,
          options: ['ركّز في تفاصيل اللغز...', '', '', ans],
          correctIndex: 3,
          explanationText: revMatch ? revMatch[1].trim() : `الإجابة الصحيحة: ${ans}`,
        });
      } else {
        parsed.push({
          id: createUniqueId(`imp-${bIdx + 1}`),
          slideType: 'quoteCard',
          category: defaultCategory,
          badgeText: `سؤال وجواب · ${parsed.length + 1}`,
          question: q,
          options: [ans, '', '', ''],
          correctIndex: 0,
          explanationText: '',
        });
      }
      return;
    }

    // 2e) Multi-line quiz or detective riddle block
    const looksRiddleHeader = /^\s*(?:اللغز|لغز|Riddle)\b/i.test(lines[0]);
    const rawQuestion = lines[0].replace(Q_HEADER_RE, '').trim() || lines[0];
    const bodyLines = lines.slice(1);

    // Separate explicit Answer ("الحل:" / "الإجابة:"), Reveal ("كشف اللغز:" / "التفسير:"), and Hints ("تلميح:")
    let explicitAnswerLine: string | null = null;
    const explicitRevealLines: string[] = [];
    const explicitHintLines: string[] = [];
    const candidateLines: string[] = [];
    for (const l of bodyLines) {
      const am = l.match(ANSWER_LINE_RE);
      if (am && explicitAnswerLine === null) {
        explicitAnswerLine = am[1].trim();
        continue;
      }
      const rm = l.match(REVEAL_EXPLANATION_RE);
      if (rm) {
        explicitRevealLines.push(rm[1].trim());
        continue;
      }
      const hm = l.match(HINT_LINE_RE);
      if (hm) {
        explicitHintLines.push(hm[1].trim());
        continue;
      }
      candidateLines.push(l);
    }

    // Detect Detective Riddle / Mystery Clues mode automatically
    const isAutoDetectiveRiddle =
      formatOverride === 'clues' ||
      (formatOverride === 'auto' &&
        (explicitHintLines.length > 0 ||
          ((looksRiddleHeader || Boolean(explicitAnswerLine) || explicitRevealLines.length > 0) &&
            candidateLines.length <= 2 &&
            !(
              candidateLines.length === 2 &&
              /^(?:صح|خطأ|غلط|true|false)$/i.test(
                (candidateLines[0] || '').replace(/[*✓✔+\s]/g, '')
              )
            ))));

    if (isAutoDetectiveRiddle && (explicitAnswerLine || explicitHintLines.length > 0 || explicitRevealLines.length > 0)) {
      const hintPool = [
        ...explicitHintLines,
        ...candidateLines.map((cl) => stripOptionDecorators(cl).clean),
      ].filter(Boolean);
      const ans =
        explicitAnswerLine ||
        (hintPool.length >= 4 ? hintPool[3] : undefined) ||
        explicitRevealLines[0] ||
        'الإجابة';
      const cluesOpts: [string, string, string, string] = [
        hintPool[0] || 'ركّز في تفاصيل الموقف بدقة...',
        hintPool[1] || '',
        hintPool[2] || '',
        ans,
      ];
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: 'clues',
        category: defaultCategory,
        badgeText: `🔍 كشف اللغز · ${parsed.length + 1}`,
        question: rawQuestion,
        options: cluesOpts,
        correctIndex: 3,
        explanationText: explicitRevealLines.join(' ').trim(),
      });
      return;
    }

    // Determine effective format
    let effType: SlideType;
    if (formatOverride !== 'auto') {
      effType = formatOverride;
    } else if (candidateLines.length === 3) {
      effType = 'multiple3';
    } else if (candidateLines.length <= 2) {
      const firstClean = candidateLines[0]?.replace(/[*✓✔+\s]/g, '') || '';
      effType = /^(?:صح|خطأ|غلط|true|false)$/i.test(firstClean) ? 'trueFalse' : 'versus';
    } else {
      effType = 'multiple';
    }

    if (effType === 'trueFalse' || effType === 'versus' || effType === 'wouldYouRather') {
      const o0 = stripOptionDecorators(candidateLines[0] || '');
      const o1 = stripOptionDecorators(candidateLines[1] || '');
      let correctIndex: 0 | 1 = o1.markedCorrect && !o0.markedCorrect ? 1 : 0;
      if (explicitAnswerLine) {
        const idx = letterOrDigitToIndex(explicitAnswerLine);
        if (idx === 0 || idx === 1) correctIndex = idx;
        else if (/خطأ|غلط|false|الثاني/i.test(explicitAnswerLine)) correctIndex = 1;
        else if (/صح|true|الأول/i.test(explicitAnswerLine)) correctIndex = 0;
      }
      const explanationText = [...candidateLines.slice(2), ...explicitRevealLines]
        .filter(Boolean)
        .join(' ');
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: effType,
        category: defaultCategory,
        badgeText:
          effType === 'trueFalse'
            ? `صح أم خطأ · ${parsed.length + 1}`
            : effType === 'wouldYouRather'
              ? `لو خيّروك · ${parsed.length + 1}`
              : `مواجهة · ${parsed.length + 1}`,
        question: rawQuestion,
        options: [
          o0.clean || (effType === 'trueFalse' ? 'صح' : 'الطرف الأول'),
          o1.clean || (effType === 'trueFalse' ? 'خطأ' : 'الطرف الثاني'),
          '',
          '',
        ],
        correctIndex,
        explanationText,
      });
      return;
    }

    if (effType === 'multiple3') {
      let correctIndex: 0 | 1 | 2 = 0;
      const opts: [string, string, string, string] = ['', '', '', ''];
      for (let k = 0; k < 3; k++) {
        const dec = stripOptionDecorators(candidateLines[k] || '');
        if (dec.markedCorrect) correctIndex = k as 0 | 1 | 2;
        opts[k] = dec.clean;
      }
      if (explicitAnswerLine) {
        const idx = letterOrDigitToIndex(explicitAnswerLine);
        if (idx >= 0 && idx <= 2) correctIndex = idx as 0 | 1 | 2;
        else {
          const matchIdx = opts.findIndex((o) => o && explicitAnswerLine!.includes(o));
          if (matchIdx >= 0 && matchIdx <= 2) correctIndex = matchIdx as 0 | 1 | 2;
        }
      }
      const explanationText = [...candidateLines.slice(3), ...explicitRevealLines]
        .filter(Boolean)
        .join(' ');
      parsed.push({
        id: createUniqueId(`imp-${bIdx + 1}`),
        slideType: 'multiple3',
        category: defaultCategory,
        badgeText: `السؤال ${parsed.length + 1}`,
        question: rawQuestion,
        options: opts,
        correctIndex,
        explanationText,
      });
      return;
    }

    // 4-option types (multiple / clues / elimination / etc.)
    let correctIndex: 0 | 1 | 2 | 3 = effType === 'clues' ? 3 : 0;
    const opts: [string, string, string, string] = ['', '', '', ''];
    for (let k = 0; k < 4; k++) {
      const dec = stripOptionDecorators(candidateLines[k] || '');
      if (dec.markedCorrect) correctIndex = k as 0 | 1 | 2 | 3;
      opts[k] = dec.clean;
    }
    if (explicitAnswerLine && effType !== 'clues') {
      const idx = letterOrDigitToIndex(explicitAnswerLine);
      if (idx >= 0 && idx <= 3) correctIndex = idx as 0 | 1 | 2 | 3;
      else {
        const matchIdx = opts.findIndex((o) => o && explicitAnswerLine!.includes(o));
        if (matchIdx >= 0 && matchIdx <= 3) correctIndex = matchIdx as 0 | 1 | 2 | 3;
      }
    }
    const explanationText = [...candidateLines.slice(4), ...explicitRevealLines]
      .filter(Boolean)
      .join(' ');
    parsed.push({
      id: createUniqueId(`imp-${bIdx + 1}`),
      slideType: effType,
      category: defaultCategory,
      badgeText:
        effType === 'clues'
          ? `تحدي التلميحات · ${parsed.length + 1}`
          : `السؤال ${parsed.length + 1}`,
      question: rawQuestion,
      options: opts,
      correctIndex,
      explanationText,
    });
  });

  return parsed;
}
