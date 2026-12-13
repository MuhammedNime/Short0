import JSZip from 'jszip';
import { soundEngine } from '../audio/soundEngine';
import {
  AudioSettings,
  QuestionSlide,
  QuizProject,
  TemplateSettings,
  TimingSettings,
  computeProjectTimeline,
  computeStoryTimeline,
  getActiveExportSlides,
  getCanvasDimensions,
  getEndCardDuration,
  getIntroHookDuration,
  getSlidesContentDuration,
  getStoryContentDuration,
  getStoryTotalDuration,
  getTotalDuration,
} from '../types/quiz';
import { exportSessionManager } from './exportSession';
import { stepClawatarAtGlobalTime, setClawatarExportMode, restoreClawatarPreviewSize } from './presenterRenderer';
import { seekAiPresenterVideoForExportFrame } from './aiPresenterMedia';
import {
  ensureQuizFontsLoaded,
  preloadTemplateBackground,
  renderQuizFrame,
} from './quizRenderer';
import { preloadStoryAssets, renderStoryFrame } from './storyRenderer';
import { computeScaledDimensions } from './exportCapabilities';

export interface PptxExportProgress {
  progress: number;
  statusText: string;
  currentSlide: number;
  totalSlides: number;
}

export interface PptxExportOptions {
  includeAudio?: boolean;
  resolutionPreference?: '720p' | '1080p';
  slidesOverride?: QuestionSlide[];
  templateOverride?: TemplateSettings;
}

export interface PptxExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'pptx';
  slideCount: number;
  hasAudio: boolean;
  audioSlideCount: number;
  durationSec: number;
}

interface SlidePlanItem {
  label: string;
  visualTimeSec: number;
  audioStartSec: number;
  audioEndSec: number;
  durationMs: number;
}

export const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const PPTX_WAV_SAMPLE_RATE = 22050;

// Valid 1x1 transparent PNG fallback for headless environments without canvas.toBlob
const FALLBACK_ICON_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

// Minimal 1x1 JPEG fallback if canvas.toBlob is unavailable in mocked test environments
const FALLBACK_SLIDE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
  0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20,
  0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27,
  0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x1f, 0x00, 0x00, 0x01, 0x05, 0x01, 0x01,
  0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04,
  0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f,
  0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9,
]);

function escapeXml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function yieldQuick(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality?: number
): Promise<Uint8Array> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), mimeType, quality);
      } catch {
        resolve(null);
      }
    });
    if (blob && blob.size > 0) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }

  if (typeof canvas.toDataURL === 'function') {
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      const marker = ';base64,';
      const idx = dataUrl.indexOf(marker);
      if (idx >= 0) {
        const b64 = dataUrl.slice(idx + marker.length);
        const raw = atob(b64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) {
          bytes[i] = raw.charCodeAt(i);
        }
        if (bytes.byteLength > 0) return bytes;
      }
    } catch {
      // fall through
    }
  }

  return mimeType === 'image/png' ? FALLBACK_ICON_PNG_BYTES : FALLBACK_SLIDE_JPEG_BYTES;
}

async function buildSpeakerIconPng(): Promise<Uint8Array> {
  if (typeof document === 'undefined') return FALLBACK_ICON_PNG_BYTES;
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = 64;
  iconCanvas.height = 64;
  const ctx = iconCanvas.getContext('2d');
  if (!ctx) return FALLBACK_ICON_PNG_BYTES;

  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Speaker cone
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(18, 26);
  ctx.lineTo(26, 26);
  ctx.lineTo(36, 18);
  ctx.lineTo(36, 46);
  ctx.lineTo(26, 38);
  ctx.lineTo(18, 38);
  ctx.closePath();
  ctx.fill();

  // Sound arcs
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(38, 32, 7, -Math.PI / 3, Math.PI / 3);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(38, 32, 13, -Math.PI / 3, Math.PI / 3);
  ctx.stroke();

  const bytes = await canvasToBytes(iconCanvas, 'image/png');
  try {
    iconCanvas.width = 0;
    iconCanvas.height = 0;
  } catch {
    // ignore
  }
  return bytes;
}

/**
 * Slices a segment from the mixed AudioBuffer and writes a compact 22.05kHz mono 16-bit PCM WAV
 * so every embedded slide audio plays universally across PowerPoint, WPS, and LibreOffice.
 */
export function encodeAudioSliceToWavBytes(
  masterBuffer: AudioBuffer,
  startSec: number,
  endSec: number,
  targetSampleRate = PPTX_WAV_SAMPLE_RATE
): Uint8Array | null {
  const srcRate = masterBuffer.sampleRate || 48000;
  const totalSrcSamples = masterBuffer.length;
  const clampedStart = Math.max(0, Math.min(startSec, totalSrcSamples / srcRate));
  const clampedEnd = Math.max(clampedStart, Math.min(endSec, totalSrcSamples / srcRate));
  const duration = clampedEnd - clampedStart;
  if (duration < 0.05 || totalSrcSamples <= 0) {
    return null;
  }

  const ch0 = masterBuffer.getChannelData(0);
  const ch1 = masterBuffer.numberOfChannels > 1 ? masterBuffer.getChannelData(1) : null;
  const outSamples = Math.max(1, Math.round(duration * targetSampleRate));
  const dataBytes = outSamples * 2;
  const wavBytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(wavBytes.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const startSrcSample = clampedStart * srcRate;
  const ratio = srcRate / targetSampleRate;
  const lastIdx = totalSrcSamples - 1;
  let peak = 0;

  for (let i = 0; i < outSamples; i++) {
    const srcPos = startSrcSample + i * ratio;
    const idx0 = Math.min(lastIdx, Math.max(0, Math.floor(srcPos)));
    const idx1 = Math.min(lastIdx, idx0 + 1);
    const frac = srcPos - idx0;

    let s = ch0[idx0] * (1 - frac) + ch0[idx1] * frac;
    if (ch1) {
      const sR = ch1[idx0] * (1 - frac) + ch1[idx1] * frac;
      s = (s + sR) * 0.5;
    }
    const clamped = Math.max(-1, Math.min(1, s));
    const absVal = Math.abs(clamped);
    if (absVal > peak) peak = absVal;
    const pcm = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(44 + i * 2, pcm, true);
  }

  // Keep valid slice even if quiet (e.g. pause/thinking slide)
  if (!Number.isFinite(peak)) return null;
  return wavBytes;
}

function buildQuizSlidePlan(
  slides: QuestionSlide[],
  template: TemplateSettings,
  timing: TimingSettings,
  audio: AudioSettings
): { items: SlidePlanItem[]; totalDuration: number } {
  const schedules = computeProjectTimeline(slides, timing, audio, template);
  const introDur = getIntroHookDuration(template, timing);
  const contentEnd = getSlidesContentDuration(slides, timing, audio, template);
  const totalDuration = Math.max(0.5, getTotalDuration(slides, timing, audio, template));
  const items: SlidePlanItem[] = [];

  if (introDur > 0.1) {
    items.push({
      label: 'المقدمة التشويقية',
      visualTimeSec: Math.min(introDur * 0.65, Math.max(0.12, introDur - 0.08)),
      audioStartSec: 0,
      audioEndSec: introDur,
      durationMs: Math.max(800, Math.round(introDur * 1000)),
    });
  }

  for (let i = 0; i < schedules.length; i++) {
    const sched = schedules[i];
    const base = sched.startTime;
    const nextStart = i + 1 < schedules.length ? schedules[i + 1].startTime : contentEnd;
    const revealAbs = Math.min(nextStart, base + sched.tRevealStart);
    const isNarrative = slides[i]?.slideType === 'storyScene' || slides[i]?.slideType === 'dialogue';

    if (isNarrative) {
      const span = Math.max(1.0, nextStart - base);
      items.push({
        label: `المشهد ${i + 1}`,
        visualTimeSec: Math.min(nextStart - 0.08, base + span * 0.6),
        audioStartSec: base,
        audioEndSec: nextStart,
        durationMs: Math.max(1000, Math.round(span * 1000)),
      });
      continue;
    }

    const qSpan = Math.max(0.5, revealAbs - base);
    const qVisual = Math.min(
      Math.max(base + 0.08, base + sched.tTimerExitStart - 0.1),
      Math.max(base + 0.08, revealAbs - 0.12)
    );
    items.push({
      label: `السؤال ${i + 1}`,
      visualTimeSec: qVisual,
      audioStartSec: base,
      audioEndSec: revealAbs,
      durationMs: Math.max(1000, Math.round(qSpan * 1000)),
    });

    const aSpan = Math.max(0.5, nextStart - revealAbs);
    const aVisual = Math.min(
      Math.max(revealAbs + 0.1, revealAbs + Math.min(0.85, aSpan * 0.45)),
      Math.max(revealAbs + 0.08, nextStart - 0.08)
    );
    items.push({
      label: `إجابة السؤال ${i + 1}`,
      visualTimeSec: aVisual,
      audioStartSec: revealAbs,
      audioEndSec: nextStart,
      durationMs: Math.max(1000, Math.round(aSpan * 1000)),
    });
  }

  const endDur = getEndCardDuration(template, timing);
  if (template.showEndCard && endDur > 0.1 && totalDuration > contentEnd + 0.1) {
    items.push({
      label: 'شريحة الختام',
      visualTimeSec: Math.min(totalDuration - 0.08, contentEnd + Math.min(1.0, endDur * 0.5)),
      audioStartSec: contentEnd,
      audioEndSec: totalDuration,
      durationMs: Math.max(1000, Math.round((totalDuration - contentEnd) * 1000)),
    });
  }

  return { items, totalDuration };
}

function buildStorySlidePlan(project: QuizProject): { items: SlidePlanItem[]; totalDuration: number } {
  const scenes = project.storyScenes ?? [];
  const schedules = computeStoryTimeline(
    scenes,
    project.timing,
    project.storySettings,
    project.template
  );
  const introDur = getIntroHookDuration(project.template, project.timing);
  const contentEnd = getStoryContentDuration(
    scenes,
    project.timing,
    project.storySettings,
    project.template
  );
  const totalDuration = Math.max(
    0.5,
    getStoryTotalDuration(scenes, project.timing, project.storySettings, project.template)
  );
  const items: SlidePlanItem[] = [];

  if (introDur > 0.1) {
    items.push({
      label: 'مقدمة القصة',
      visualTimeSec: Math.min(introDur * 0.65, Math.max(0.12, introDur - 0.08)),
      audioStartSec: 0,
      audioEndSec: introDur,
      durationMs: Math.max(800, Math.round(introDur * 1000)),
    });
  }

  for (let sIdx = 0; sIdx < schedules.length; sIdx++) {
    const scSched = schedules[sIdx];
    const nextSceneStart =
      sIdx + 1 < schedules.length ? schedules[sIdx + 1].startTime : contentEnd;
    if (scSched.lines.length === 0) {
      const span = Math.max(1.0, nextSceneStart - scSched.startTime);
      items.push({
        label: `المشهد ${sIdx + 1}`,
        visualTimeSec: scSched.startTime + span * 0.5,
        audioStartSec: scSched.startTime,
        audioEndSec: nextSceneStart,
        durationMs: Math.max(1000, Math.round(span * 1000)),
      });
      continue;
    }

    for (let lIdx = 0; lIdx < scSched.lines.length; lIdx++) {
      const ln = scSched.lines[lIdx];
      const nextTime =
        lIdx + 1 < scSched.lines.length ? scSched.lines[lIdx + 1].startTime : nextSceneStart;
      const span = Math.max(0.6, nextTime - ln.startTime);
      items.push({
        label: `مشهد ${sIdx + 1} · حوار ${lIdx + 1}`,
        visualTimeSec: Math.min(nextTime - 0.05, ln.startTime + Math.min(0.8, span * 0.5)),
        audioStartSec: ln.startTime,
        audioEndSec: nextTime,
        durationMs: Math.max(800, Math.round(span * 1000)),
      });
    }
  }

  if (project.template.showEndCard && totalDuration > contentEnd + 0.1) {
    items.push({
      label: 'شريحة الختام',
      visualTimeSec: Math.min(totalDuration - 0.08, contentEnd + 0.8),
      audioStartSec: contentEnd,
      audioEndSec: totalDuration,
      durationMs: Math.max(1000, Math.round((totalDuration - contentEnd) * 1000)),
    });
  }

  return { items, totalDuration };
}

function getPresentationSlideEmuSize(aspectRatio?: string): { cx: number; cy: number } {
  if (aspectRatio === '16:9') {
    return { cx: 12192000, cy: 6858000 }; // 13.333" x 7.5"
  }
  if (aspectRatio === '1:1') {
    return { cx: 9144000, cy: 9144000 }; // 10" x 10"
  }
  return { cx: 6858000, cy: 12192000 }; // 7.5" x 13.333" (9:16 vertical)
}

function buildContentTypesXml(slideCount: number): string {
  const slideOverrides = Array.from({ length: slideCount }, (_, idx) => {
    const num = idx + 1;
    return `  <Override PartName="/ppt/slides/slide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="wav" ContentType="audio/wav"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
${slideOverrides}
</Types>`;
}

function buildRootRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;
}

function buildPresentationXml(slideCount: number, cx: number, cy: number): string {
  const sldIds = Array.from({ length: slideCount }, (_, idx) => {
    const id = 256 + idx;
    const rId = `rId${idx + 2}`;
    return `    <p:sldId id="${id}" r:id="${rId}"/>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
  <p:sldMasterIdLst>
    <p:sldMasterId id="2147483648" r:id="rId1"/>
  </p:sldMasterIdLst>
  <p:sldIdLst>
${sldIds}
  </p:sldIdLst>
  <p:sldSz cx="${cx}" cy="${cy}" type="custom"/>
  <p:notesSz cx="${cy}" cy="${cx}"/>
</p:presentation>`;
}

function buildPresentationRelsXml(slideCount: number): string {
  const slideRels = Array.from({ length: slideCount }, (_, idx) => {
    const num = idx + 1;
    const rId = `rId${idx + 2}`;
    return `  <Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${num}.xml"/>`;
  }).join('\n');

  const baseIdx = slideCount + 2;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${slideRels}
  <Relationship Id="rId${baseIdx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>
  <Relationship Id="rId${baseIdx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>
  <Relationship Id="rId${baseIdx + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
  <Relationship Id="rId${baseIdx + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>
</Relationships>`;
}

function buildSlideXml(
  slideNum: number,
  label: string,
  cx: number,
  cy: number,
  durationMs: number,
  hasAudio: boolean
): string {
  const safeName = escapeXml(label || `Slide ${slideNum}`);
  const iconSize = Math.round(Math.min(cx, cy) * 0.045);
  const iconX = cx - iconSize - Math.round(iconSize * 0.35);
  const iconY = cy - iconSize - Math.round(iconSize * 0.35);

  const audioShape = hasAudio
    ? `
      <p:pic>
        <p:nvPicPr>
          <p:cNvPr id="3" name="Slide Audio">
            <a:hlinkClick r:id="" action="ppaction://media"/>
          </p:cNvPr>
          <p:cNvPicPr>
            <a:picLocks noChangeAspect="1"/>
          </p:cNvPicPr>
          <p:nvPr>
            <a:audioFile r:link="rId3"/>
            <p:extLst>
              <p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}">
                <p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="rId4"/>
              </p:ext>
            </p:extLst>
          </p:nvPr>
        </p:nvPicPr>
        <p:blipFill>
          <a:blip r:embed="rId5"/>
          <a:stretch><a:fillRect/></a:stretch>
        </p:blipFill>
        <p:spPr>
          <a:xfrm>
            <a:off x="${iconX}" y="${iconY}"/>
            <a:ext cx="${iconSize}" cy="${iconSize}"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>`
    : '';

  const timingBlock = hasAudio
    ? `
  <p:timing>
    <p:tnLst>
      <p:par>
        <p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">
          <p:childTnLst>
            <p:seq concurrent="1" nextAc="seek">
              <p:cTn id="2" dur="indefinite" nodeType="mainSeq">
                <p:childTnLst>
                  <p:par>
                    <p:cTn id="3" fill="hold">
                      <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                      <p:childTnLst>
                        <p:par>
                          <p:cTn id="4" fill="hold">
                            <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                            <p:childTnLst>
                              <p:par>
                                <p:cTn id="5" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="withEffect">
                                  <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                                  <p:childTnLst>
                                    <p:cmd type="call" cmd="playFrom(0)">
                                      <p:cBhvr>
                                        <p:cTn id="6" dur="${durationMs}" fill="hold"/>
                                        <p:tgtEl><p:spTgt spid="3"/></p:tgtEl>
                                      </p:cBhvr>
                                    </p:cmd>
                                  </p:childTnLst>
                                </p:cTn>
                              </p:par>
                            </p:childTnLst>
                          </p:cTn>
                        </p:par>
                      </p:childTnLst>
                    </p:cTn>
                  </p:par>
                </p:childTnLst>
              </p:cTn>
              <p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>
              <p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>
            </p:seq>
            <p:audio>
              <p:cMediaNode vol="100000" mute="0">
                <p:cTn id="7" dur="${durationMs}" fill="hold"/>
                <p:tgtEl><p:spTgt spid="3"/></p:tgtEl>
              </p:cMediaNode>
            </p:audio>
          </p:childTnLst>
        </p:cTn>
      </p:par>
    </p:tnLst>
  </p:timing>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      <p:pic>
        <p:nvPicPr>
          <p:cNvPr id="2" name="${safeName}"/>
          <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
          <p:nvPr/>
        </p:nvPicPr>
        <p:blipFill>
          <a:blip r:embed="rId2"/>
          <a:stretch><a:fillRect/></a:stretch>
        </p:blipFill>
        <p:spPr>
          <a:xfrm>
            <a:off x="0" y="0"/>
            <a:ext cx="${cx}" cy="${cy}"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>${audioShape}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
  <p:transition advClick="1" advTm="${durationMs}"/>${timingBlock}
</p:sld>`;
}

function buildSlideRelsXml(slideNum: number, hasAudio: boolean): string {
  const audioRels = hasAudio
    ? `
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="../media/audio_${slideNum}.wav"/>
  <Relationship Id="rId4" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="../media/audio_${slideNum}.wav"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/audio_icon.png"/>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/slide_${slideNum}.jpg"/>${audioRels}
</Relationships>`;
}

function buildStaticSlideMasterXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;
}

function buildStaticSlideMasterRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;
}

function buildStaticSlideLayoutXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;
}

function buildStaticSlideLayoutRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;
}

function buildStaticThemeXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="QuizPro Theme">
  <a:themeElements>
    <a:clrScheme name="QuizPro">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
      <a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
      <a:accent1><a:srgbClr val="00B050"/></a:accent1>
      <a:accent2><a:srgbClr val="F59E0B"/></a:accent2>
      <a:accent3><a:srgbClr val="3B82F6"/></a:accent3>
      <a:accent4><a:srgbClr val="10B981"/></a:accent4>
      <a:accent5><a:srgbClr val="8B5CF6"/></a:accent5>
      <a:accent6><a:srgbClr val="EC4899"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink>
      <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="QuizPro Fonts">
      <a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:majorFont>
      <a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="QuizPro Format">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;
}

function buildCorePropsXml(title: string): string {
  const nowIso = new Date().toISOString();
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>QuizPro Studio</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;
}

function buildAppPropsXml(slideCount: number): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>QuizPro Studio</Application>
  <Slides>${slideCount}</Slides>
</Properties>`;
}

export async function exportProjectToPptx(
  project: QuizProject,
  onProgress: (p: PptxExportProgress) => void,
  signal: AbortSignal,
  options?: PptxExportOptions
): Promise<PptxExportResult> {
  const lock = exportSessionManager.acquireGlobalLock(signal);
  const lockSignal = lock.signal;
  const checkAborted = () => {
    if (lockSignal.aborted) {
      throw new Error('تم إلغاء تصدير العرض.');
    }
  };

  try {
    checkAborted();
    const includeAudio = options?.includeAudio !== false;
    const isStory = project.studioMode === 'storyStudio';
    const rawSlides = options?.slidesOverride ?? project.slides;
    const activeSlides = isStory ? [] : getActiveExportSlides(rawSlides);
    const activeScenes = isStory ? project.storyScenes ?? [] : [];

    if (!isStory && activeSlides.length === 0) {
      throw new Error('لا توجد شرائح مفعّلة لتصدير عرض PowerPoint.');
    }
    if (isStory && activeScenes.length === 0) {
      throw new Error('لا توجد مشاهد قصة لتصدير عرض PowerPoint.');
    }

    onProgress({
      progress: 0.02,
      statusText: 'جارٍ تحضير الخطوط والصور وملفات الصوت لـ PowerPoint...',
      currentSlide: 0,
      totalSlides: 1,
    });

    const effTemplate = options?.templateOverride ?? project.template;
    const { width: baseW, height: baseH } = getCanvasDimensions(effTemplate);
    const resLabel = options?.resolutionPreference ?? '720p';
    const targetDims = computeScaledDimensions(baseW, baseH, resLabel);

    let sharedCtx: AudioContext | null = null;
    try {
      sharedCtx = soundEngine.getContext();
    } catch {
      sharedCtx = null;
    }

    await Promise.all([
      ensureQuizFontsLoaded(effTemplate.fontFamily),
      isStory
        ? preloadStoryAssets(project)
        : preloadTemplateBackground(effTemplate, activeSlides),
    ]);
    checkAborted();

    let syncedProject: QuizProject = { ...project, template: effTemplate };
    let syncedSlides = activeSlides;
    if (isStory) {
      syncedProject = await soundEngine
        .syncStoryAudioDurations(syncedProject, sharedCtx ?? undefined)
        .catch(() => syncedProject);
    } else {
      const synced = await soundEngine
        .syncProjectAudioDurations(activeSlides, project.audio, effTemplate, sharedCtx ?? undefined)
        .catch(() => ({
          slides: activeSlides,
          audio: project.audio,
          template: effTemplate,
        }));
      syncedSlides = synced.slides;
      syncedProject = {
        ...project,
        slides: synced.slides,
        audio: synced.audio,
        template: synced.template,
      };
    }
    checkAborted();

    const plan = isStory
      ? buildStorySlidePlan(syncedProject)
      : buildQuizSlidePlan(
          syncedSlides,
          syncedProject.template,
          syncedProject.timing,
          syncedProject.audio
        );

    if (plan.items.length === 0) {
      throw new Error('تعذر تجهيز شرائح العرض.');
    }

    let masterAudioBuffer: AudioBuffer | null = null;
    if (includeAudio) {
      onProgress({
        progress: 0.08,
        statusText: 'جارٍ معالجة ودمج الأصوات والموسيقى لكل شريحة...',
        currentSlide: 0,
        totalSlides: plan.items.length,
      });
      try {
        const rendered = isStory
          ? await soundEngine.renderOfflineStoryExportMix(syncedProject, 24000)
          : await soundEngine.renderOfflineExportMix(
              syncedSlides,
              syncedProject.template,
              syncedProject.timing,
              syncedProject.audio,
              24000
            );
        masterAudioBuffer = rendered?.buffer ?? null;
      } catch {
        masterAudioBuffer = null;
      }
      checkAborted();
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetDims.width;
    canvas.height = targetDims.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // ignore
      }
      throw new Error('تعذر تهيئة محرك الرسم لتجهيز شرائح PowerPoint.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const zip = new JSZip();
    const slideCount = plan.items.length;
    const { cx, cy } = getPresentationSlideEmuSize(syncedProject.template.aspectRatio);

    zip.file('[Content_Types].xml', buildContentTypesXml(slideCount));
    zip.file('_rels/.rels', buildRootRelsXml());
    zip.file('docProps/core.xml', buildCorePropsXml(syncedProject.name || syncedProject.storyTitle || 'QuizPro Presentation'));
    zip.file('docProps/app.xml', buildAppPropsXml(slideCount));
    zip.file('ppt/presentation.xml', buildPresentationXml(slideCount, cx, cy));
    zip.file('ppt/_rels/presentation.xml.rels', buildPresentationRelsXml(slideCount));
    zip.file('ppt/slideMasters/slideMaster1.xml', buildStaticSlideMasterXml());
    zip.file('ppt/_rels/slideMasters/slideMaster1.xml.rels', buildStaticSlideMasterRelsXml());
    zip.file('ppt/slideLayouts/slideLayout1.xml', buildStaticSlideLayoutXml());
    zip.file('ppt/_rels/slideLayouts/slideLayout1.xml.rels', buildStaticSlideLayoutRelsXml());
    zip.file('ppt/theme/theme1.xml', buildStaticThemeXml());
    zip.file(
      'ppt/presProps.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presProps xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    );
    zip.file(
      'ppt/viewProps.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewProps xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    );
    zip.file(
      'ppt/tableStyles.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'
    );

    const needsScale = targetDims.width !== baseW || targetDims.height !== baseH;
    const scaleX = targetDims.width / baseW;
    const scaleY = targetDims.height / baseH;
    const useClawatar =
      !isStory &&
      Boolean(syncedProject.template.presenterEnabled && syncedProject.template.presenterStyle === 'clawatar3d');

    let audioSlideCount = 0;
    let iconAdded = false;
    if (useClawatar) {
      setClawatarExportMode(true);
    }

    try {
      for (let idx = 0; idx < slideCount; idx++) {
        checkAborted();
        const item = plan.items[idx];
        const slideNum = idx + 1;

        if (needsScale) {
          ctx.save();
          ctx.scale(scaleX, scaleY);
        }
        try {
          if (isStory) {
            renderStoryFrame(ctx, item.visualTimeSec, syncedProject, false);
          } else {
            if (syncedProject.template.aiPresenter?.enabled && syncedProject.template.aiPresenter?.mediaKey) {
              await seekAiPresenterVideoForExportFrame(
                item.visualTimeSec,
                syncedSlides,
                syncedProject.template,
                syncedProject.timing,
                syncedProject.audio
              );
            }
            if (useClawatar) {
              await stepClawatarAtGlobalTime(
                item.visualTimeSec,
                1 / 30,
                syncedSlides,
                syncedProject.template,
                syncedProject.timing,
                syncedProject.audio
              );
            }
            renderQuizFrame(
              ctx,
              item.visualTimeSec,
              syncedSlides,
              syncedProject.template,
              syncedProject.timing,
              syncedProject.audio,
              false
            );
          }
        } finally {
          if (needsScale) {
            ctx.restore();
          }
        }

        const jpgBytes = await canvasToBytes(canvas, 'image/jpeg', 0.9);
        zip.file(`ppt/media/slide_${slideNum}.jpg`, jpgBytes, { compression: 'STORE' });

        let slideHasAudio = false;
        if (masterAudioBuffer) {
          const wavBytes = encodeAudioSliceToWavBytes(
            masterAudioBuffer,
            item.audioStartSec,
            item.audioEndSec,
            PPTX_WAV_SAMPLE_RATE
          );
          if (wavBytes && wavBytes.byteLength > 44) {
            slideHasAudio = true;
            audioSlideCount += 1;
            if (!iconAdded) {
              iconAdded = true;
              const iconPng = await buildSpeakerIconPng();
              zip.file('ppt/media/audio_icon.png', iconPng, { compression: 'STORE' });
            }
            zip.file(`ppt/media/audio_${slideNum}.wav`, wavBytes, { compression: 'STORE' });
          }
        }

        zip.file(
          `ppt/slides/slide${slideNum}.xml`,
          buildSlideXml(slideNum, item.label, cx, cy, item.durationMs, slideHasAudio)
        );
        zip.file(
          `ppt/slides/_rels/slide${slideNum}.xml.rels`,
          buildSlideRelsXml(slideNum, slideHasAudio)
        );

        onProgress({
          progress: 0.12 + 0.78 * ((idx + 1) / slideCount),
          statusText: `جارٍ تجهيز شرائح PowerPoint (${slideNum} / ${slideCount})...`,
          currentSlide: slideNum,
          totalSlides: slideCount,
        });

        if (idx % 2 === 1) {
          await yieldQuick();
        }
      }
    } finally {
      if (useClawatar) {
        setClawatarExportMode(false);
        restoreClawatarPreviewSize();
      }
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // ignore
      }
    }

    checkAborted();
    onProgress({
      progress: 0.93,
      statusText: 'جارٍ تجميع ملف PowerPoint (.pptx) مع الأصوات...',
      currentSlide: slideCount,
      totalSlides: slideCount,
    });

    const blob = await zip.generateAsync({
      type: 'blob',
      mimeType: PPTX_MIME_TYPE,
      compression: 'DEFLATE',
      compressionOptions: { level: 3 },
    });

    onProgress({
      progress: 1,
      statusText: 'تم تجهيز عرض PowerPoint مع الأصوات بنجاح ✓',
      currentSlide: slideCount,
      totalSlides: slideCount,
    });

    return {
      blob,
      mimeType: PPTX_MIME_TYPE,
      extension: 'pptx',
      slideCount,
      hasAudio: audioSlideCount > 0,
      audioSlideCount,
      durationSec: plan.totalDuration,
    };
  } finally {
    lock.release();
  }
}
