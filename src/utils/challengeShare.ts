import { QuizProject, SlideType } from '../types/quiz';

export interface InteractiveChallengeSlide {
  id: string;
  slideType: SlideType;
  badgeText: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanationText?: string;
}

export interface InteractiveChallengePayload {
  v: 1;
  title: string;
  channelName: string;
  accentColor: string;
  thinkingDuration: number;
  slides: InteractiveChallengeSlide[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildChallengePayloadFromProject(
  project: QuizProject
): InteractiveChallengePayload {
  const slides: InteractiveChallengeSlide[] = project.slides
    .filter((s) => (s.question || '').trim().length > 0)
    .slice(0, 20)
    .map((s, idx) => ({
      id: s.id || `q-${idx + 1}`,
      slideType: s.slideType || 'multiple',
      badgeText: (s.badgeText || `السؤال ${idx + 1}`).slice(0, 60),
      question: (s.question || '').trim(),
      options: [
        s.options?.[0] ?? '',
        s.options?.[1] ?? '',
        s.options?.[2] ?? '',
        s.options?.[3] ?? '',
      ],
      correctIndex: Math.max(0, Math.min(3, s.correctIndex ?? 0)),
      explanationText: (s.explanationText || '').trim() || undefined,
    }));

  return {
    v: 1,
    title: (project.name || 'تحدي الأسئلة السريع').trim(),
    channelName:
      (project.template.brandChannelName || project.template.brandHandleText || 'استوديو كويز برو').trim(),
    accentColor: project.template.brandAccentColor || '#00B050',
    thinkingDuration: Math.max(3, Math.min(30, Math.round(project.timing.thinkingDuration || 5))),
    slides,
  };
}

export function encodeChallengePayloadSync(payload: InteractiveChallengePayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return `u.${bytesToBase64Url(bytes)}`;
}

export async function encodeChallengePayloadAsync(
  payload: InteractiveChallengePayload
): Promise<string> {
  const json = JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(json);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(rawBytes);
      await writer.close();
      const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      if (compressed.length > 0 && compressed.length < rawBytes.length) {
        return `z.${bytesToBase64Url(compressed)}`;
      }
    } catch {
      // fallback to uncompressed
    }
  }
  return `u.${bytesToBase64Url(rawBytes)}`;
}

export async function decodeChallengePayloadAsync(
  encoded: string
): Promise<InteractiveChallengePayload | null> {
  const trimmed = (encoded || '').trim();
  if (!trimmed) return null;
  try {
    let jsonStr = '';
    if (trimmed.startsWith('z.') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBytes(trimmed.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(bytes as BufferSource);
      await writer.close();
      const decompressed = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      jsonStr = new TextDecoder().decode(decompressed);
    } else {
      const raw = trimmed.startsWith('u.') ? trimmed.slice(2) : trimmed;
      const bytes = base64UrlToBytes(raw);
      jsonStr = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(jsonStr) as InteractiveChallengePayload;
    if (!parsed || !Array.isArray(parsed.slides) || parsed.slides.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function buildChallengeShareUrlAsync(project: QuizProject): Promise<string> {
  const payload = buildChallengePayloadFromProject(project);
  const token = await encodeChallengePayloadAsync(payload);
  const origin =
    typeof window !== 'undefined' && window.location.protocol !== 'file:'
      ? window.location.origin
      : 'https://quizpro.studio';
  const base = (import.meta.env.BASE_URL || '/').trim();
  const normalizedBase = base === '/' || base === './' ? '' : base.replace(/\/+$/, '');
  return `${origin}${normalizedBase}/challenge?c=${encodeURIComponent(token)}`;
}
