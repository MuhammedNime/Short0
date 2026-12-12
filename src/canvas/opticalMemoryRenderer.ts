import { QuestionSlide, TemplateSettings } from '../types/quiz';

function drawRoundedHelper(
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

function easeOutBackHelper(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.max(0, Math.min(1, t));
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Draws an animated spotlight & pulsing pinpoint marker over a slide image
 * when `slide.spotDiffTarget` is configured and the slide reveals the answer.
 */
export function drawSpotDiffPinpointOverlay(
  ctx: CanvasRenderingContext2D,
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  target: NonNullable<QuestionSlide['spotDiffTarget']>,
  isRevealed: boolean,
  revealElapsed: number,
  localTime: number,
  fontStack: string,
  correctColor = '#00B050'
): void {
  const xPct = Math.max(5, Math.min(95, Number(target.xPct) || 50));
  const yPct = Math.max(5, Math.min(95, Number(target.yPct) || 50));
  const radPct = Math.max(4, Math.min(28, Number(target.radiusPct) || 11));

  const cx = frameX + (frameW * xPct) / 100;
  const cy = frameY + (frameH * yPct) / 100;
  const r = Math.min(frameW, frameH) * (radPct / 100);

  if (!isRevealed) {
    // Subtle scanning radar sweep line during thinking
    const sweepRatio = ((localTime * 0.45) % 1);
    const sweepY = frameY + frameH * sweepRatio;
    ctx.save();
    const grad = ctx.createLinearGradient(frameX, sweepY - 14, frameX, sweepY + 14);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.28)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(frameX, sweepY - 14, frameW, 28);
    ctx.restore();
    return;
  }

  const pop = easeOutBackHelper(Math.min(1, revealElapsed / 0.36));
  const pulse = 1 + 0.08 * Math.sin(localTime * 7);

  ctx.save();
  // Darken surroundings lightly while keeping pinpoint clear
  ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
  ctx.beginPath();
  ctx.rect(frameX, frameY, frameW, frameH);
  ctx.arc(cx, cy, r * pop * 1.15, 0, Math.PI * 2, true);
  ctx.fill();

  // Outer expanding pulse ring
  ctx.beginPath();
  ctx.arc(cx, cy, r * pop * pulse * 1.24, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Main pinpoint highlight ring
  ctx.beginPath();
  ctx.arc(cx, cy, r * pop, 0, Math.PI * 2);
  ctx.strokeStyle = correctColor || '#00B050';
  ctx.lineWidth = 6;
  ctx.shadowColor = '#FACC15';
  ctx.shadowBlur = 18;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * pop, 0, Math.PI * 2);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.shadowBlur = 0;
  ctx.stroke();

  const label = (target.label || 'هنا الفرق! ✓').trim();
  if (label) {
    ctx.font = `900 22px ${fontStack}`;
    ctx.direction = 'rtl';
    const textW = ctx.measureText(label).width;
    const pillW = Math.min(frameW - 24, Math.max(120, textW + 30));
    const pillH = 34;
    const rawPillY = cy - r * pop - pillH - 10;
    const pillY = rawPillY < frameY + 8 ? cy + r * pop + 10 : rawPillY;
    const pillX = Math.max(frameX + 8, Math.min(frameX + frameW - pillW - 8, cx - pillW / 2));

    drawRoundedHelper(ctx, pillX, pillY, pillW, pillH, 17);
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 1);
  }
  ctx.restore();
}

const ARABIC_DISTRACTORS = [
  'أ', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ر', 'ز', 'س', 'ش',
  'ص', 'ض', 'ط', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
];

/**
 * Draws a "لغز فقط" style Optical Camouflaged Word/Surah Matrix where target letters
 * blend inside an optical scanline grid and light up crisply when revealed.
 */
export function drawOpticalCamouflageWordStage(opts: {
  ctx: CanvasRenderingContext2D;
  centerX: number;
  centerY: number;
  stageW: number;
  stageH: number;
  isWide: boolean;
  slide: QuestionSlide;
  template: TemplateSettings;
  isRevealed: boolean;
  revealAnim: number;
  localTime: number;
  thinkProg: number;
  fontStack: string;
}): void {
  const {
    ctx,
    centerX,
    centerY,
    stageW,
    stageH,
    isWide,
    slide,
    template,
    isRevealed,
    revealAnim,
    localTime,
    thinkProg,
    fontStack,
  } = opts;

  const secretWord = (slide.options?.[0] || '').trim() || 'الفاتحة';
  const hint1 = (slide.options?.[1] || '').trim() || 'اقرأ الكلمة المخفية داخل الخطوط!';
  const chars = Array.from(secretWord.replace(/\s+/g, '')).slice(0, 9);
  const wordLen = Math.max(1, chars.length);

  const cols = Math.max(wordLen + 2, isWide ? 9 : 8);
  const rows = isWide ? 4 : 5;
  const targetRow = Math.floor(rows / 2);
  // In RTL layout, col index 0 is rightmost and col index cols-1 is leftmost
  const startRtlCol = Math.max(0, Math.floor((cols - wordLen) / 2));

  // Deterministic pseudo-random distractor seed
  let seed = 0;
  const seedKey = `${slide.id}:${secretWord}`;
  for (let i = 0; i < seedKey.length; i++) {
    seed = (seed * 33 + seedKey.charCodeAt(i)) >>> 0;
  }

  ctx.save();
  ctx.translate(centerX, centerY);

  // Optical Dark Stage Frame
  drawRoundedHelper(ctx, -stageW / 2, -stageH / 2, stageW, stageH, 30);
  ctx.fillStyle = '#070B19';
  ctx.fill();
  ctx.strokeStyle = isRevealed ? template.correctColor || '#00B050' : '#38BDF8';
  ctx.lineWidth = isRevealed ? 4.5 : 3;
  ctx.stroke();

  // Clip inner optical stripes
  ctx.save();
  drawRoundedHelper(ctx, -stageW / 2 + 4, -stageH / 2 + 4, stageW - 8, stageH - 8, 26);
  ctx.clip();

  // Camouflage optical stripes behind letters (fade slightly when revealed)
  const stripeAlpha = isRevealed ? 0.14 : 0.34;
  const stripeSpacing = 12;
  ctx.strokeStyle = `rgba(148, 163, 184, ${stripeAlpha})`;
  ctx.lineWidth = 4;
  const shift = (localTime * 18) % (stripeSpacing * 2);
  for (let sx = -stageW; sx < stageW * 1.4; sx += stripeSpacing) {
    ctx.beginPath();
    ctx.moveTo(sx + shift, -stageH / 2);
    ctx.lineTo(sx + shift - stageH * 0.45, stageH / 2);
    ctx.stroke();
  }

  // Top clue banner
  const clueW = Math.min(stageW - 48, Math.max(280, hint1.length * 18 + 70));
  drawRoundedHelper(ctx, -clueW / 2, -stageH / 2 + 18, clueW, 42, 21);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `800 ${isWide ? 20 : 22}px ${fontStack}`;
  ctx.direction = 'rtl';
  ctx.fillStyle = '#BAE6FD';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`👁️ ${hint1}`, 0, -stageH / 2 + 40);

  // Matrix Grid Geometry
  const ansH = Math.min(isWide ? 74 : 88, stageH * 0.22);
  const gridTop = -stageH / 2 + 72;
  const gridBottom = stageH / 2 - ansH - 28;
  const gridW = stageW - 44;
  const gridH = Math.max(120, gridBottom - gridTop);
  const cellW = gridW / cols;
  const cellH = gridH / rows;
  const fontSize = Math.round(Math.min(cellW * 0.64, cellH * 0.68));

  for (let r = 0; r < rows; r++) {
    for (let rtlC = 0; rtlC < cols; rtlC++) {
      // rtlC = 0 is rightmost column
      const cx = gridW / 2 - rtlC * cellW - cellW / 2;
      const cy = gridTop + r * cellH + cellH / 2;

      const charPos = r === targetRow ? rtlC - startRtlCol : -1;
      const isTargetCell = charPos >= 0 && charPos < wordLen;

      let ch: string;
      if (isTargetCell) {
        ch = chars[charPos];
      } else {
        const hashIdx = (seed + r * 41 + rtlC * 17) % ARABIC_DISTRACTORS.length;
        ch = ARABIC_DISTRACTORS[hashIdx];
      }

      const cellPad = 3;
      const boxW = cellW - cellPad * 2;
      const boxH = cellH - cellPad * 2;

      ctx.save();
      ctx.translate(cx, cy);
      if (isRevealed && isTargetCell) {
        const s = 1 + 0.08 * Math.min(1, revealAnim);
        ctx.scale(s, s);
      }

      if (isRevealed && isTargetCell) {
        drawRoundedHelper(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.fillStyle = template.correctColor || '#00B050';
        ctx.fill();
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (!isRevealed) {
        // Subtle optical checker contrast
        drawRoundedHelper(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 8);
        ctx.fillStyle =
          (r + rtlC) % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(15, 23, 42, 0.35)';
        ctx.fill();
      }

      // Target letters before reveal blend smoothly with slightly brighter contrast as time passes
      const hintBoost = !isRevealed && isTargetCell && thinkProg > 0.65 ? 0.14 : 0;
      ctx.font = `900 ${fontSize}px ${fontStack}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (isRevealed) {
        ctx.fillStyle = isTargetCell ? '#FFFFFF' : 'rgba(148, 163, 184, 0.2)';
      } else if (isTargetCell) {
        ctx.fillStyle = `rgba(226, 232, 240, ${0.58 + hintBoost})`;
      } else {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.46)';
      }
      ctx.fillText(ch, 0, 2);
      ctx.restore();
    }
  }

  // Bottom Reveal / Prompt Banner
  const ansW = stageW - 56;
  const ansY = stageH / 2 - ansH / 2 - 16;
  drawRoundedHelper(ctx, -ansW / 2, ansY - ansH / 2, ansW, ansH, 20);
  ctx.fillStyle = isRevealed ? template.correctColor || '#00B050' : 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.strokeStyle = isRevealed ? '#FFFFFF' : '#FACC15';
  ctx.lineWidth = isRevealed ? 4 : 2.5;
  ctx.stroke();

  ctx.font = `900 ${isWide ? 32 : 36}px ${fontStack}`;
  ctx.direction = 'rtl';
  ctx.fillStyle = isRevealed ? '#FFFFFF' : '#FEF08A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    isRevealed ? `✓ الكلمة المخفية: ${secretWord}` : `👀 استخرج الكلمة (${wordLen} حروف)`,
    0,
    ansY + 2
  );

  ctx.restore();
  ctx.restore();
}

/**
 * Draws a sleek memorization progress bar inside the Memory Flash puzzle stage
 * so viewers can count down visually before tiles flip to numbers.
 */
export function drawMemoryMemorizeProgressBar(
  ctx: CanvasRenderingContext2D,
  stageW: number,
  topY: number,
  thinkProg: number,
  isMemorizePhase: boolean,
  isRevealed: boolean
): void {
  if (isRevealed || !isMemorizePhase) return;
  const barW = Math.max(160, stageW - 84);
  const barH = 8;
  const frac = Math.max(0, Math.min(1, 1 - thinkProg / 0.45));

  ctx.save();
  drawRoundedHelper(ctx, -barW / 2, topY, barW, barH, 4);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();

  if (frac > 0.02) {
    drawRoundedHelper(ctx, -barW / 2, topY, Math.max(10, barW * frac), barH, 4);
    ctx.fillStyle = frac < 0.35 ? '#FACC15' : '#38BDF8';
    ctx.fill();
  }
  ctx.restore();
}
