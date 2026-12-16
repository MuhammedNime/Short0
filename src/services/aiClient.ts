import { soundEngine } from '../audio/soundEngine';
import { getAllSavedProjectQuestions } from '../storage/projectStore';
import { getAvoidQuestionsForCategory } from '../storage/questionBankVault';
import {
  QUIZ_CATEGORIES,
  QuestionSlide,
  QuizCategory,
  QuizProject,
  ReminderMoodId,
  SceneActorStyle,
  SceneCameraMotion,
  SceneCharacterAction,
  SlideAudioClip,
  StoryScene,
  isNarrativeSlideType,
} from '../types/quiz';
import {
  getSlideSpokenAnswer,
  getSlideSpokenExplanation,
  getSlideSpokenOption,
  getSlideSpokenQuestion,
  prepareArabicSpokenText,
} from '../utils/arabicPronunciation';
import {
  TRANSLATABLE_VIDEO_LANGUAGES,
  TranslatedVideoProjectPayload,
  TranslationLanguageCode,
} from '../utils/videoRetention';
import {
  AiStudioDirectorPlan,
  DirectorAspectRatioPref,
  DirectorTogglePref,
  normalizeDirectorPlan,
} from '../utils/studioDirectorBuilder';

export type AiVoiceName =
  | 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'
  | 'Aoede' | 'Leda' | 'Orus' | 'Callirrhoe' | 'Autonoe'
  | 'Enceladus' | 'Iapetus' | 'Umbriel' | 'Algieba' | 'Despina'
  | 'Erinome' | 'Algenib' | 'Rasalgethi' | 'Laomedeia' | 'Achernar'
  | 'Alnilam' | 'Schedar' | 'Gacrux' | 'Pulcherrima' | 'Achird'
  | 'Zubenelgenubi' | 'Vindemiatrix' | 'Sadachbia' | 'Sadaltager' | 'Sulafat';
export type AiVoiceMode = 'questionOnly' | 'questionAndAnswer' | 'full';
export type AiQuizContentType =
  | 'general'
  | 'math'
  | 'multiple3'
  | 'trueFalse'
  | 'clues'
  | 'versus'
  | 'oddOneOut'
  | 'emojiPuzzle'
  | 'elimination'
  | 'higherLower'
  | 'tierList'
  | 'escalating3'
  | 'fakeText'
  | 'stroopTest'
  | 'memoryFlash'
  | 'wouldYouRather'
  | 'bracket'
  | 'wordCipher'
  | 'opticalIllusion'
  | 'barRace'
  | 'reminderKaraoke'
  | 'stickmanScene'
  | 'dialogue'
  | 'storyScene'
  | 'zoomMystery'
  | 'spotDiff'
  | 'blitzRush'
  | 'silhouetteGuess'
  | 'connectionLink'
  | 'teamBattle';

export const AI_VOICE_OPTIONS: { id: AiVoiceName; label: string }[] = [
  { id: 'Kore', label: 'كوري — واضح واحترافي (نسائي)' },
  { id: 'Puck', label: 'باك — حماسي سريع (شبابي)' },
  { id: 'Charon', label: 'شارون — عميق رصين (إذاعي)' },
  { id: 'Zephyr', label: 'زيفير — هادئ سلس (نسائي)' },
  { id: 'Fenrir', label: 'فنرير — جهوري قوي (ملحمي)' },
  { id: 'Aoede', label: 'أويدي — عذب دافئ (قصصي)' },
  { id: 'Leda', label: 'ليدا — شبابي مشرق (حيوي)' },
  { id: 'Orus', label: 'أوروس — وقور متزن (وثائقي)' },
  { id: 'Callirrhoe', label: 'كاليروي — ناعم ودود (تعليمي)' },
  { id: 'Autonoe', label: 'أوتونو — واثق مشرق (تقديم)' },
  { id: 'Enceladus', label: 'إنسيلادوس — عميق هادئ (درامي)' },
  { id: 'Iapetus', label: 'إيابيتوس — صافي واضح (إخباري)' },
  { id: 'Umbriel', label: 'أومبرييل — دافئ مريح (مونتاج هادئ)' },
  { id: 'Algieba', label: 'ألجيبا — فخم سلس (مسابقات كبرى)' },
  { id: 'Despina', label: 'دسبينا — سلس لطيف (حواري)' },
  { id: 'Erinome', label: 'إيرينوم — نقي متقن (شرح علمي)' },
  { id: 'Algenib', label: 'ألجنيب — رخيم غامض (ألغاز وتحقيق)' },
  { id: 'Rasalgethi', label: 'رأس الجاثي — حكيم متأمل (تاريخي)' },
  { id: 'Laomedeia', label: 'لاوميديا — متفائل نشيط (شورتس)' },
  { id: 'Achernar', label: 'آخر النهر — رقيق هادئ (روحاني)' },
  { id: 'Alnilam', label: 'النيلم — حازم مباشر (تحدي سريع)' },
  { id: 'Schedar', label: 'شيدار — متزن عملي (بودكاست)' },
  { id: 'Gacrux', label: 'جاكروكس — ناضج دافئ (حكواتي)' },
  { id: 'Pulcherrima', label: 'بولشيريما — معبّر حيوي (ترفيهي)' },
  { id: 'Achird', label: 'أخيرد — قريب للقلب (يوميات)' },
  { id: 'Zubenelgenubi', label: 'زبانى الجنوب — عفوي طبيعي (تفاعل)' },
  { id: 'Vindemiatrix', label: 'فينديمياتريكس — لطيف أنيق (ثقافي)' },
  { id: 'Sadachbia', label: 'سعد الأخبية — متحمس مشوق (مسابقات)' },
  { id: 'Sadaltager', label: 'سعد التاجر — معرفي واثق (معلومات)' },
  { id: 'Sulafat', label: 'السلحفاة — دافئ حنون (قصص أطفال)' },
];

export interface TtsKeyQuotaInfo {
  index: number;
  label: string;
  tail: string;
  limit: number;
  used: number;
  remaining: number;
  status: 'ready' | 'cooldown' | 'exhausted' | 'invalid';
  cooldownRemainingSec: number;
  beyondFreeTier: boolean;
}

export interface TtsQuotaSnapshot {
  utcDate: string;
  perKeyDailyLimit: number;
  totalKeys: number;
  activeKeys: number;
  totalDailyLimit: number;
  usedToday: number;
  remainingToday: number;
  allExhausted: boolean;
  beyondFreeTier: boolean;
  nextResetAtIso: string;
  updatedAtIso: string;
  keys: TtsKeyQuotaInfo[];
}

export class AiApiError extends Error {
  public readonly status: number;
  public readonly quotaExhausted: boolean;

  constructor(message: string, status = 500, quotaExhausted = false) {
    super(message);
    this.name = 'AiApiError';
    this.status = status;
    this.quotaExhausted = quotaExhausted;
  }
}

let cachedTtsQuota: TtsQuotaSnapshot | null = null;
const ttsQuotaListeners = new Set<(q: TtsQuotaSnapshot) => void>();

export function getCachedTtsQuota(): TtsQuotaSnapshot | null {
  return cachedTtsQuota;
}

export function updateCachedTtsQuota(snapshot: TtsQuotaSnapshot | null | undefined): void {
  if (!snapshot) return;
  cachedTtsQuota = snapshot;
  ttsQuotaListeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener error
    }
  });
}

export function subscribeTtsQuota(listener: (q: TtsQuotaSnapshot) => void): () => void {
  ttsQuotaListeners.add(listener);
  if (cachedTtsQuota) {
    listener(cachedTtsQuota);
  }
  return () => {
    ttsQuotaListeners.delete(listener);
  };
}

const ENV_MAP = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const BUILD_API_BASE = (ENV_MAP.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');

function parseEmbeddedClientKeys(names: string[]): string[] {
  const combined = names.map((n) => ENV_MAP[n] || '').join('\n');
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of combined.split(/[\s,;]+/)) {
    const clean = part.trim();
    if (!clean || clean === 'MY_GEMINI_API_KEY' || seen.has(clean)) continue;
    seen.add(clean);
    list.push(clean);
  }
  return list;
}

const EMBEDDED_CLIENT_GEMINI_KEYS = parseEmbeddedClientKeys([
  'VITE_GEMINI_API_KEY',
  'VITE_GEMINI_API_KEYS',
  ...Array.from({ length: 10 }, (_, idx) => `VITE_GEMINI_API_KEY_${idx + 1}`),
]);

const EMBEDDED_CLIENT_GROQ_KEYS = parseEmbeddedClientKeys([
  'VITE_GROQ_API_KEY',
  'VITE_GROQ_API_KEYS',
]);

const EMBEDDED_CLIENT_OPENROUTER_KEYS = parseEmbeddedClientKeys([
  'VITE_OPENROUTER_API_KEY',
  'VITE_OPENROUTER_API_KEYS',
]);

function hasAnyEmbeddedTextAiKeys(): boolean {
  return (
    EMBEDDED_CLIENT_GEMINI_KEYS.length > 0 ||
    EMBEDDED_CLIENT_GROQ_KEYS.length > 0 ||
    EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0
  );
}

export function hasEmbeddedClientAiKeys(): boolean {
  return hasAnyEmbeddedTextAiKeys();
}

function extractClientJsonPayload(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const startObj = cleaned.indexOf('{');
    const startArr = cleaned.indexOf('[');
    const start =
      startObj !== -1 && startArr !== -1
        ? Math.min(startObj, startArr)
        : Math.max(startObj, startArr);
    if (start === -1) throw new Error('لم يُرجع الذكاء الاصطناعي بيانات JSON صالحة.');
    const openChar = cleaned[start];
    const closeChar = openChar === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === openChar) depth++;
      else if (ch === closeChar) {
        depth--;
        if (depth === 0) return JSON.parse(cleaned.slice(start, i + 1));
      }
    }
    throw new Error('تعذر قراءة JSON من استجابة الذكاء الاصطناعي.');
  }
}

async function runApkExternalJsonFallback(
  systemInstruction: string,
  userPrompt: string
): Promise<unknown> {
  const providers: Array<{
    name: 'groq' | 'openrouter';
    endpoint: string;
    keys: string[];
    models: string[];
  }> = [
    {
      name: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      keys: EMBEDDED_CLIENT_GROQ_KEYS,
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    },
    {
      name: 'openrouter',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      keys: EMBEDDED_CLIENT_OPENROUTER_KEYS,
      models: [
        'meta-llama/llama-3.3-70b-instruct:free',
        'google/gemma-3-27b-it:free',
        'openrouter/free',
      ],
    },
  ];

  let lastErr: unknown = new AiApiError('لا توجد مفاتيح احتياطية مضافة.', 500, false);
  for (const provider of providers) {
    if (provider.keys.length === 0) continue;
    for (const apiKey of provider.keys) {
      for (const model of provider.models) {
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          };
          if (provider.name === 'openrouter') {
            headers['X-Title'] = 'QuizPro Reels Studio';
          }
          const res = await fetch(provider.endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model,
              temperature: 0.95,
              ...(provider.name === 'groq' ? { response_format: { type: 'json_object' } } : {}),
              messages: [
                { role: 'system', content: systemInstruction },
                { role: 'user', content: userPrompt },
              ],
            }),
          });
          const bodyText = await res.text();
          if (!res.ok) {
            throw new Error(`${provider.name} HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
          }
          const parsed = JSON.parse(bodyText) as {
            choices?: Array<{ message?: { content?: string | null } }>;
          };
          const content = (parsed.choices?.[0]?.message?.content ?? '').trim();
          if (!content) throw new Error(`${provider.name} empty response`);
          return extractClientJsonPayload(content);
        } catch (err) {
          lastErr = err;
        }
      }
    }
  }
  throw lastErr;
}

const APK_COOLDOWN_STORAGE_KEY = 'quizpro_apk_gemini_key_cooldowns_v1';
const apkMemoryCooldowns = new Map<string, number>();

function getApkKeyCooldowns(): Record<string, number> {
  const out: Record<string, number> = {};
  apkMemoryCooldowns.forEach((v, k) => {
    out[k] = v;
  });
  if (typeof localStorage === 'undefined') return out;
  try {
    const raw = localStorage.getItem(APK_COOLDOWN_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Record<string, number>;
    return { ...parsed, ...out };
  } catch {
    return out;
  }
}

function setApkKeyCooldown(apiKey: string, untilMs: number): void {
  const keyTag = apiKey.slice(-8);
  apkMemoryCooldowns.set(keyTag, untilMs);
  if (typeof localStorage === 'undefined') return;
  try {
    const existing = getApkKeyCooldowns();
    existing[keyTag] = untilMs;
    localStorage.setItem(APK_COOLDOWN_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore
  }
}

function getNextUtcResetMs(): number {
  const now = new Date();
  const nextUtcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    5,
    0
  );
  return Math.max(60_000, nextUtcMidnight - Date.now());
}

const APK_TTS_USAGE_STORAGE_KEY = 'quizpro_apk_tts_daily_usage_v1';
const APK_TTS_DAILY_LIMIT = 10;

interface ApkTtsUsageMap {
  utcDate: string;
  usedByTag: Record<string, number>;
}

function readApkTtsUsageMap(): ApkTtsUsageMap {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const empty: ApkTtsUsageMap = { utcDate: todayUtc, usedByTag: {} };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(APK_TTS_USAGE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<ApkTtsUsageMap>;
    if (parsed.utcDate !== todayUtc || !parsed.usedByTag) return empty;
    return { utcDate: todayUtc, usedByTag: parsed.usedByTag };
  } catch {
    return empty;
  }
}

function incrementApkTtsUsage(apiKey: string, exhaust = false): void {
  const tag = apiKey.slice(-8);
  const map = readApkTtsUsageMap();
  const prev = map.usedByTag[tag] ?? 0;
  map.usedByTag[tag] = exhaust ? Math.max(prev, APK_TTS_DAILY_LIMIT) : prev + 1;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(APK_TTS_USAGE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  }
  updateCachedTtsQuota(buildApkTtsQuotaSnapshot());
}

function buildApkTtsQuotaSnapshot(): TtsQuotaSnapshot {
  const now = Date.now();
  const map = readApkTtsUsageMap();
  const cooldowns = getApkKeyCooldowns();
  let activeKeys = 0;
  let totalDailyLimit = 0;
  let usedToday = 0;
  let remainingToday = 0;
  let anyBeyondFree = false;

  const keys: TtsKeyQuotaInfo[] = EMBEDDED_CLIENT_GEMINI_KEYS.map((apiKey, idx) => {
    const tag = apiKey.slice(-8);
    const cdUntil = cooldowns[tag] ?? 0;
    const rawUsed = map.usedByTag[tag] ?? 0;
    const beyondFreeTier = rawUsed > APK_TTS_DAILY_LIMIT;
    if (beyondFreeTier) anyBeyondFree = true;
    const limit = beyondFreeTier ? rawUsed + 10 : APK_TTS_DAILY_LIMIT;
    const isExhausted = !beyondFreeTier && cdUntil > now + 120_000;
    const used = isExhausted ? limit : Math.min(limit, rawUsed);
    const remaining = isExhausted ? 0 : Math.max(0, limit - used);
    const cooldownRemainingSec = cdUntil > now ? Math.ceil((cdUntil - now) / 1000) : 0;
    const status: TtsKeyQuotaInfo['status'] =
      isExhausted || remaining === 0 ? 'exhausted' : cdUntil > now ? 'cooldown' : 'ready';
    if (status === 'ready') activeKeys += 1;
    totalDailyLimit += limit;
    usedToday += used;
    remainingToday += remaining;
    return {
      index: idx + 1,
      label: `مفتاح ${idx + 1}`,
      tail: apiKey.length > 6 ? `••${apiKey.slice(-4)}` : '••••',
      limit,
      used,
      remaining,
      status,
      cooldownRemainingSec,
      beyondFreeTier,
    };
  });

  return {
    utcDate: map.utcDate,
    perKeyDailyLimit: APK_TTS_DAILY_LIMIT,
    totalKeys: EMBEDDED_CLIENT_GEMINI_KEYS.length,
    activeKeys,
    totalDailyLimit,
    usedToday,
    remainingToday,
    allExhausted: EMBEDDED_CLIENT_GEMINI_KEYS.length > 0 && remainingToday === 0,
    beyondFreeTier: anyBeyondFree,
    nextResetAtIso: new Date(now + getNextUtcResetMs()).toISOString(),
    updatedAtIso: new Date(now).toISOString(),
    keys,
  };
}

async function runApkGeminiWithRotation<T>(
  apiTask: (apiKey: string) => Promise<T>,
  bucket: 'text' | 'tts' = 'text'
): Promise<T> {
  if (EMBEDDED_CLIENT_GEMINI_KEYS.length === 0) {
    throw new AiApiError(
      'مفاتيح Gemini API غير مضبوطة في GitHub Secrets. أضف GEMINI_API_KEY أو GEMINI_API_KEYS (أو GEMINI_API_KEY_1..5) ثم أعد تشغيل البناء.',
      0,
      false
    );
  }
  const now = Date.now();
  const cooldowns = getApkKeyCooldowns();
  const healthy = EMBEDDED_CLIENT_GEMINI_KEYS.filter(
    (k) => (cooldowns[k.slice(-8)] ?? 0) <= now
  );
  const candidates = healthy.length > 0 ? healthy : EMBEDDED_CLIENT_GEMINI_KEYS;

  let lastErr: unknown;
  for (const key of candidates) {
    try {
      const res = await apiTask(key);
      if (bucket === 'tts') {
        incrementApkTtsUsage(key, false);
      }
      return res;
    } catch (err) {
      lastErr = err;
      const raw = err instanceof Error ? err.message : String(err);
      const isDaily =
        raw.includes('PerDay') || raw.includes('per day') || raw.includes('free_tier_requests');
      const isQuotaOrRate = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
      const isAuth =
        raw.includes('403') ||
        raw.includes('PERMISSION_DENIED') ||
        raw.includes('API_KEY_INVALID') ||
        raw.includes('API key not valid');

      if (isDaily) {
        setApkKeyCooldown(key, Date.now() + getNextUtcResetMs());
        if (bucket === 'tts') incrementApkTtsUsage(key, true);
        continue;
      }
      if (isQuotaOrRate) {
        setApkKeyCooldown(key, Date.now() + 45_000);
        continue;
      }
      if (isAuth) {
        setApkKeyCooldown(key, Date.now() + 24 * 60 * 60_000);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function isNativeApkRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    AndroidNativeBridge?: unknown;
  };
  return Boolean(w.Capacitor?.isNativePlatform?.() || w.AndroidNativeBridge);
}

export function isStaticPagesRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.github.io') || host === 'github.io';
}

function normalizeLatexToSpokenArabic(text: string): string {
  let out = text;
  for (let pass = 0; pass < 3; pass++) {
    out = out.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, ' $1 على $2 ');
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, ' الجذر التربيعي لـ $1 ');
  out = out.replace(/\^\{2\}|\^2|²/g, ' تربيع ');
  out = out.replace(/\^\{3\}|\^3|³/g, ' تكعيب ');
  out = out.replace(/\^\{([^{}]+)\}/g, ' أس $1 ');
  out = out.replace(/\^([0-9a-zA-Z])/g, ' أس $1 ');
  out = out.replace(/_\{([^{}]+)\}/g, ' $1 ');
  return out
    .replace(/\\times|×/g, ' ضرب ')
    .replace(/\\cdot/g, ' ضرب ')
    .replace(/\\div|÷/g, ' تقسيم ')
    .replace(/\\pm|±/g, ' زائد أو ناقص ')
    .replace(/\\pi|π/g, ' باي ')
    .replace(/\\theta|θ/g, ' ثيتا ')
    .replace(/\\alpha/g, ' ألفا ')
    .replace(/\\beta/g, ' بيتا ')
    .replace(/\\leq|≤/g, ' أصغر من أو يساوي ')
    .replace(/\\geq|≥/g, ' أكبر من أو يساوي ')
    .replace(/\\neq|≠/g, ' لا يساوي ')
    .replace(/\\approx|≈/g, ' يساوي تقريباً ')
    .replace(/\\infty|∞/g, ' ما لا نهاية ')
    .replace(/\\circ|\\degree|°/g, ' درجة ')
    .replace(/√/g, ' الجذر التربيعي لـ ')
    .replace(/%/g, ' بالمئة ')
    .replace(/−/g, ' ناقص ')
    .replace(/(\d|\s)-(\s|\d)/g, '$1 ناقص $2')
    .replace(/\\left|\\right/g, '')
    .replace(/\$/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\\/g, ' ')
    .replace(/\+/g, ' زائد ')
    .replace(/=/g, ' يساوي ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatGeminiClientError(err: unknown, kind: 'text' | 'tts' = 'text'): AiApiError {
  const raw = err instanceof Error ? err.message : String(err);
  const isDailyQuota =
    raw.includes('PerDay') || raw.includes('per day') || raw.includes('free_tier_requests');
  if (
    raw.includes('403') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid')
  ) {
    return new AiApiError(
      'مفتاح Gemini API المضاف في GitHub Secrets غير صالح أو مرفوض (403). تأكد من صحة المفتاح وقيود النطاق.',
      403,
      false
    );
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    if (isDailyQuota) {
      const keyNote =
        EMBEDDED_CLIENT_GEMINI_KEYS.length > 1
          ? `على جميع المفاتيح المضافة (${EMBEDDED_CLIENT_GEMINI_KEYS.length} مفاتيح)`
          : 'على الباقة المجانية';
      return new AiApiError(
        kind === 'tts'
          ? `اكتملت الحصة اليومية لتوليد الصوت ${keyNote}. يمكنك إضافة مفاتيح إضافية في GitHub Secrets باسم GEMINI_API_KEYS أو GEMINI_API_KEY_1..10.`
          : `اكتملت الحصة اليومية لتوليد الأسئلة والنصوص ${keyNote}. يمكنك استخدام الاستيراد السريع أو الإدخال اليدوي، أو إضافة مفاتيح إضافية في Secrets.`,
        429,
        true
      );
    }
    return new AiApiError('تم تجاوز حد الطلبات مؤقتاً (429). انتظر ثوانٍ وأعد المحاولة.', 429, false);
  }
  if (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('overloaded')
  ) {
    return new AiApiError(
      'خوادم الذكاء الاصطناعي مزدحمة مؤقتاً الآن (503). أعد المحاولة خلال بضع ثوانٍ.',
      503,
      false
    );
  }
  return new AiApiError(raw || 'تعذر الاتصال بخدمة Gemini.', 500, false);
}

function wrapPcmBase64ToWavDataUrl(base64Audio: string, mimeType: string): string {
  if (!mimeType.includes('L16') && !mimeType.includes('pcm')) {
    return `data:${mimeType};base64,${base64Audio}`;
  }
  const binary = atob(base64Audio);
  const pcmLen = binary.length;
  const rateMatch = mimeType.match(/rate=(\d+)/);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;

  const wavBytes = new Uint8Array(44 + pcmLen);
  const view = new DataView(wavBytes.buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) wavBytes[offset + i] = s.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);

  for (let i = 0; i < pcmLen; i++) {
    wavBytes[44 + i] = binary.charCodeAt(i);
  }

  let outBin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < wavBytes.length; i += CHUNK) {
    outBin += String.fromCharCode(...wavBytes.subarray(i, i + CHUNK));
  }
  return `data:audio/wav;base64,${btoa(outBin)}`;
}

const RECENT_AI_QUESTIONS_KEY = 'quizpro_ai_recent_questions_v1';

function normalizeQuestionForDedup(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isDuplicateQuestion(candidate: string, existingNormalized: Set<string>): boolean {
  const norm = normalizeQuestionForDedup(candidate);
  if (!norm) return true;
  if (existingNormalized.has(norm)) return true;

  const candWords = norm.split(' ').filter((w) => w.length > 2);
  if (candWords.length < 3) return false;
  const candSet = new Set(candWords);

  for (const prev of existingNormalized) {
    const prevWords = prev.split(' ').filter((w) => w.length > 2);
    if (prevWords.length < 3) continue;
    let shared = 0;
    for (const w of candSet) {
      if (prevWords.includes(w)) shared += 1;
    }
    const ratio = shared / Math.max(candSet.size, prevWords.length);
    if (ratio >= 0.72) return true;
  }
  return false;
}

function getRecentAiQuestions(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_AI_QUESTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function recordRecentAiQuestions(questions: string[]): void {
  try {
    const current = getRecentAiQuestions();
    const seen = new Set(current.map((q) => normalizeQuestionForDedup(q)));
    const merged = [...current];
    for (const q of questions) {
      const clean = q.trim();
      const norm = normalizeQuestionForDedup(clean);
      if (clean && norm && !seen.has(norm)) {
        seen.add(norm);
        merged.push(clean);
      }
    }
    localStorage.setItem(RECENT_AI_QUESTIONS_KEY, JSON.stringify(merged.slice(-45)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearRecentAiQuestionHistory(): void {
  try {
    localStorage.removeItem(RECENT_AI_QUESTIONS_KEY);
  } catch {
    // ignore
  }
}

const CLIENT_VARIETY_ANGLES = [
  'موقف حياتي شائع يختلف الناس في الحكم عليه',
  'تحدٍّ غير متوقع أو زاوية نفسية واجتماعية عميقة',
  'اختيار صعب بين قيمتين أو خيارين متقاربين',
  'معلومة أو مفارقة نادرة تثير فضول المشاهدين',
  'سؤال يمس التجارب اليومية والشخصية للجمهور',
  'زاوية تاريخية أو مستقبلية أو ثقافية مبتكرة',
  'سؤال ذكي يكسر التوقعات المعتادة ويدفع للتعليق',
  'مقارنة مثيرة بين أسلوبين في الحياة أو التفكير',
];

function getCategoryMeta(category: QuizCategory = 'general') {
  return QUIZ_CATEGORIES.find((c) => c.id === category) ?? QUIZ_CATEGORIES[0];
}

const FALLBACK_CATEGORY_SUBTOPICS: Record<QuizCategory, string[]> = {
  general: [
    'معلومات غريبة وحقائق مدهشة',
    'ألغاز ذكاء وسرعة بديهة',
    'أوائل واختراعات غيرت العالم',
    'عجائب الطبيعة والمحيطات',
    'ثقافة عربية وعالمية متنوعة',
    'أرقام قياسية ومقارنات مذهلة',
  ],
  discussion: [
    'مواقف حياتية وعملية محيرة',
    'لو خيروك بين قيمتين أو خيارين صعبين',
    'العلاقات والصداقة والثقة',
    'التقنية والسوشيال ميديا وتأثيرها',
    'الطموح والمال وإدارة الوقت',
    'قرارات مصيرية وسرعة التصرف',
  ],
  sports: [
    'كأس العالم والبطولات القارية',
    'أساطير كرة القدم والأرقام القياسية',
    'دوري أبطال أوروبا والأندية الكبرى',
    'رياضات أولمبية وعالمية متنوعة',
    'المنتخبات العربية وإنجازاتها التاريخية',
    'قوانين كرة القدم ومواقف تحكيمية',
  ],
  geography: [
    'عواصم ودول عربية وعالمية',
    'الأنهار والبحار والمضائق الشهيرة',
    'أعلى الجبال وأكبر الصحاري',
    'معالم سياحية وعجائب الدنيا',
    'أعلام الدول ومواقعها على الخريطة',
    'دول غريبة ومعلومات جغرافية نادرة',
  ],
  science: [
    'الفضاء والكواكب والثقوب السوداء',
    'جسم الإنسان وأسرار الدماغ',
    'الفيزياء وقوانين الطبيعة المدهشة',
    'الكيمياء والعناصر والمواد',
    'عالم الحيوان والكائنات البحرية',
    'الطب والاختراعات العلمية الحديثة',
  ],
  history: [
    'الحضارة الإسلامية والعصر الذهبي',
    'الحضارات القديمة (الفراعنة وبابل)',
    'شخصيات وقادة عبر التاريخ',
    'معارك وأحداث غيرت مجرى التاريخ',
    'تاريخ الاكتشافات والرحلات',
    'مدن ومعالم تاريخية عريقة',
  ],
  islamic: [
    'القرآن الكريم والسور والآيات',
    'السيرة النبوية والغزوات',
    'قصص الأنبياء عليهم السلام',
    'الصحابة والتابعين ومواقفهم',
    'الفقه والعبادات ومعلومات دينية',
    'تاريخ المساجد والمعالم الإسلامية',
  ],
  technology: [
    'الذكاء الاصطناعي والمستقبل الرقمي',
    'تاريخ الحواسيب والهواتف الذكية',
    'الشركات التقنية الكبرى ومؤسسوها',
    'الأمن السيبراني والإنترنت',
    'تطبيقات وألعاب شهيرة وأسرارها',
    'اختراعات تقنية غيّرت حياتنا اليومية',
  ],
  literature: [
    'أمثال عربية وحكم مأثورة',
    'شعراء العرب وقصائد خالدة',
    'معاني الكلمات والمفردات الفصحى',
    'روايات وكتب عالمية وعربية',
    'النحو والبلاغة بأسلوب ممتع',
    'أقوال مأثورة ومن قائلها',
  ],
  math: [
    'الكسور والعمليات السريعة',
    'الجذور التربيعية والقوى والأسس',
    'المعادلات الجبرية البسيطة',
    'المساحة والمحيط والهندسة',
    'النسبة المئوية والاحتمالات',
    'ألغاز حسابية وذكاء رياضي',
  ],
};

async function generateQuizDirectlyInApk(
  topic: string,
  count: number,
  difficulty: string,
  contentType: AiQuizContentType,
  avoidQuestions: string[] = [],
  category: QuizCategory = 'general',
  extraOpts?: { reminderMood?: ReminderMoodId; sceneActorStyle?: SceneActorStyle }
): Promise<QuestionSlide[]> {
  try {
    const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');

    const safeCount =
      contentType === 'escalating3'
        ? Math.max(3, Math.min(9, Math.round(Number(count) || 3)))
        : Math.max(1, Math.min(12, Math.round(Number(count) || 3)));
    const requestCount = safeCount <= 3 ? Math.min(5, safeCount + 2) : safeCount;
    const cleanAvoidList = avoidQuestions.map((q) => q.trim()).filter(Boolean).slice(-50);
    const avoidNormalizedSet = new Set(
      cleanAvoidList.map((q) => normalizeQuestionForDedup(q)).filter(Boolean)
    );

    const categoryMeta = getCategoryMeta(category);
    const diffLabel = difficulty && difficulty.trim() ? difficulty.trim() : 'متنوع';
    const isReminderKaraoke = contentType === 'reminderKaraoke';
    const isStickmanScene = contentType === 'stickmanScene';
    const isDialogue = contentType === 'dialogue';
    const isStoryScene = contentType === 'storyScene';
    const isZoomMystery = contentType === 'zoomMystery';
    const isSpotDiff = contentType === 'spotDiff';
    const isBlitzRush = contentType === 'blitzRush';
    const isSilhouetteGuess = contentType === 'silhouetteGuess';
    const isConnectionLink = contentType === 'connectionLink';
    const isTeamBattle = contentType === 'teamBattle';
    const isOddOneOut = contentType === 'oddOneOut';
    const isEmojiPuzzle = contentType === 'emojiPuzzle';
    const isElimination = contentType === 'elimination';
    const isHigherLower = contentType === 'higherLower';
    const isTierList = contentType === 'tierList';
    const isEscalating3 = contentType === 'escalating3';
    const isFakeText = contentType === 'fakeText';
    const isStroopTest = contentType === 'stroopTest';
    const isMemoryFlash = contentType === 'memoryFlash';
    const isWouldYouRather = contentType === 'wouldYouRather';
    const isBracket = contentType === 'bracket';
    const isWordCipher = contentType === 'wordCipher';
    const isOpticalIllusion = contentType === 'opticalIllusion';
    const isBarRace = contentType === 'barRace';
    const isTrueFalse = contentType === 'trueFalse';
    const isClues = contentType === 'clues';
    const isVersus = contentType === 'versus';
    const isMultiple3 = contentType === 'multiple3';
    const isMath =
      !isReminderKaraoke &&
      !isStickmanScene &&
      !isDialogue &&
      !isStoryScene &&
      !isZoomMystery &&
      !isSpotDiff &&
      !isSilhouetteGuess &&
      !isConnectionLink &&
      !isTeamBattle &&
      !isOddOneOut &&
      !isEmojiPuzzle &&
      !isElimination &&
      !isHigherLower &&
      !isTierList &&
      !isFakeText &&
      !isStroopTest &&
      !isMemoryFlash &&
      !isWouldYouRather &&
      !isBracket &&
      !isWordCipher &&
      !isOpticalIllusion &&
      !isBarRace &&
      !isTrueFalse &&
      !isClues &&
      !isVersus &&
      !isMultiple3 &&
      (contentType === 'math' ||
        category === 'math' ||
        /رياضيات|جبر|معادل|كسر|كسور|جذر|جذور|حساب|هندسة|مثلث|مشتق|تكامل/i.test(topic));
    const isDiscussion =
      !isMath &&
      !isReminderKaraoke &&
      !isStickmanScene &&
      !isDialogue &&
      !isStoryScene &&
      !isZoomMystery &&
      !isSpotDiff &&
      !isSilhouetteGuess &&
      !isConnectionLink &&
      !isTeamBattle &&
      !isOddOneOut &&
      !isEmojiPuzzle &&
      !isHigherLower &&
      !isFakeText &&
      !isStroopTest &&
      !isMemoryFlash &&
      !isWordCipher &&
      !isOpticalIllusion &&
      !isBarRace &&
      !isTrueFalse &&
      !isClues &&
      (category === 'discussion' ||
        /نقاش|جدل|رأي|رأيك|رايك|لو خي|لو خيروك|تفاعل|تعليقات|تفضل|موقف|اجتماعي/i.test(topic));

    const mathGuidelines = isMath
      ? `\nملاحظات مهمة لأسئلة الرياضيات:
- ضع التعابير الرياضية والكسور والجذور والأسس بصيغة LaTeX واضحة بين علامتي دولار مثل: $\\frac{3}{4} + \\frac{1}{2}$ أو $\\sqrt{81}$ أو $2x + 5 = 15$ أو $5^{2}$.
- اجعل الخيارات الأربعة قصيرة وواضحة (سواء رقمية أو بصيغة LaTeX بين $...$).
- تأكد رياضياً 100% أن الخيار عند correctIndex هو الحل الصحيح الوحيد.`
      : '';

    const discussionGuidelines = isDiscussion
      ? `\nملاحظات مهمة لأسئلة النقاش والتفاعل في التعليقات:
- المطلوب أسئلة نقاشية / «لو خُيّرت» / «ما رأيك» تحفّز المشاهدين على النقاش وكتابة اختياراتهم في التعليقات، وتجنب تماماً الأسئلة المستهلكة المكررة (مثل المال أم السعادة أو السفر للماضي أم المستقبل).
- نوّع الموضوعات بين: العمل، الصداقة، التقنية، العائلة، اتخاذ القرارات، الطموح، العادات اليومية، والمواقف المحيّرة.
- اجعل الخيارات الأربعة (أو الطرفين في VS) تمثل اختيارات/آراء واضحة ومتقاربة القوة تدفع كل شخص لاختيار موقف والدفاع عنه في التعليقات.
- اجعل explanationText عبارة قصيرة مشوقة تدعو المشاهد لكتابة رأيه وسببه في التعليقات.`
      : '';

    const angleHint =
      CLIENT_VARIETY_ANGLES[Math.floor(Math.random() * CLIENT_VARIETY_ANGLES.length)];
    const varietySeed = Math.floor(10000 + Math.random() * 90000);
    const avoidBlock =
      cleanAvoidList.length > 0
        ? `\n\nتنبيه صارم — ممنوع تكرار أو إعادة صياغة أي من الأسئلة التالية التي طُرحت سابقاً:\n${cleanAvoidList
            .map((q, i) => `${i + 1}. ${q}`)
            .join('\n')}\nابتكر أسئلة جديدة ومختلفة كلياً عن القائمة أعلاه.`
        : '';
    const categoryDirective = `\nالمجال / التصنيف المطلوب الالتزام به بدقة: ${categoryMeta.label} (${categoryMeta.promptHint}).`;
    const diversityDirective = `${categoryDirective}\nزاوية التنويع المطلوبة لهذا الطلب (#${varietySeed}): ${angleHint}.${avoidBlock}`;

    const promptText = isDialogue
      ? `الموضوع للحوار البودكاستي: "${topic}"
عدد المشاهد الحوارية: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً حوارياً متسلسلاً بنمط «بودكاست ثنائي بين مقدم ومحلل» لفيديوهات يوتيوب.
أرجع مصفوفة JSON فقط تحتوي:
- badgeText: عنوان الفقرة (مثال: الفقرة 1 · نقطة التحول)
- question: الفكرة المحورية للفقرة (6 إلى 14 كلمة)
- speakerNames: ["المقدم", "المحلل"] أو اسمين مناسبين
- options: 4 جمل حوارية متبادلة (0 و 2 للمتحدث الأول، 1 و 3 للمتحدث الثاني)
- correctIndex: 0
- explanationText: خلاصة سريعة أو سؤال للجمهور`
      : isStoryScene
        ? `موضوع القصة الوثائقية: "${topic}"
عدد المشاهد المتسلسلة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً وثائقياً متسلسلاً يحكي قصة مترابطة بالعربية المشوقة.
أرجع مصفوفة JSON فقط تحتوي:
- badgeText: عنوان الفصل (مثال: الفصل 1 · البداية)
- question: جملة السرد الرئيسية (10 إلى 20 كلمة)
- options: 2 إلى 3 نقاط بصرية قصيرة جداً تدعم المشهد
- correctIndex: 0
- explanationText: حقيقة أو تعليق ختامي قصير للمشهد
- sceneCameraMotion: "zoomIn" أو "zoomOut" أو "panLeft" أو "shake"`
        : isZoomMystery
          ? `الموضوع: "${topic}"
عدد الألغاز البصرية: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} لغزاً بصرياً بنمط «تحدي الصورة المموّهة والزوم العكسي» لعناصر معروفة (حيوانات، معالم، فواكه، كواكب، اختراعات).
أرجع مصفوفة JSON فقط تحتوي badgeText و question و options (4 خيارات) و correctIndex و explanationText.`
          : isSpotDiff
            ? `الموضوع: "${topic}"
عدد تحديات الملاحظة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} تحدياً لقوة الملاحظة بنمط «أوجد الفرق أو الخطأ البصري في المشهد».
أرجع مصفوفة JSON فقط تحتوي badgeText و question (تحدي اكتشاف الفرق) و options (4 تفاصيل بصرية أحدها هو الفرق الدقيق) و correctIndex و explanationText (توضيح مكان الفرق).`
            : isSilhouetteGuess
              ? `الموضوع: "${topic}"
عدد ألغاز الظل: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بنمط «خمّن من الظل المظلم» لعناصر معروفة ذات شكل خارجي واضح (حيوان، معلم سياحي، أداة، آلة موسيقية، مركبة).
أرجع مصفوفة JSON فقط تحتوي badgeText و question (مثل: ما هذا الشيء المختبئ خلف الظل؟) و options ([الإجابة السرية الدقيقة، تلميح قصير لا يكشف الاسم]) و correctIndex: 0 و explanationText (حقيقة ممتعة قصيرة).`
              : isConnectionLink
                ? `الموضوع: "${topic}"
عدد تحديات الرابط: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بنمط «ما الرابط المشترك بين 4 كلمات؟».
أرجع مصفوفة JSON فقط تحتوي badgeText و question (مثل: ما الرابط الخفي بين هذه الكلمات الأربع؟) و options (4 كلمات قصيرة بينها رابط ذكي خفي) و correctIndex: 0 و explanationText (الرابط المشترك الدقيق في 3-7 كلمات).`
                : isTeamBattle
                  ? `الموضوع: "${topic}"
عدد جولات المواجهة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} جولة بنمط «مواجهة الفريقين الأحمر ضد الأزرق».
أرجع مصفوفة JSON فقط تحتوي badgeText و question و options ([إجابة الفريق الأحمر، إجابة الفريق الأزرق، اسم الفريق الأحمر، اسم الفريق الأزرق]) و correctIndex (0 للأحمر أو 1 للأزرق بالتنويع) و explanationText (سبب الفوز).`
                  : isBlitzRush
                    ? `الموضوع: "${topic}"
عدد أسئلة السرعة: ${requestCount}
${mathGuidelines}
${diversityDirective}

أنشئ ${requestCount} سؤالاً سريع الإيقاع بنمط «تحدي السرعة الخاطف — 3 ثوانٍ فقط!» بأسئلة قصيرة جداً (5-10 كلمات) و4 خيارات قصيرة (1-2 كلمة فقط).
أرجع مصفوفة JSON فقط تحتوي badgeText و question و options (4 خيارات قصيرة جداً) و correctIndex و explanationText.`
            : isReminderKaraoke
      ? `الموضوع أو الدعاء أو التذكير المطلوب: "${topic}"
عدد المشاهد المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً إيمانياً مؤثراً بأسلوب فيديوهات «تذكير خام» للريلز والشورتس باللغة العربية الفصحى المؤثرة.
تنبيه ديني صارم: إن ذكرت آية قرآنية أو حديثاً شريفاً فاكتبه بدقة تامة، وإلا فاكتب دعاءً أو تذكيراً إيمانياً مأثوراً بصيغة عامة دون اختلاق رواية.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة أنيقة في الأعلى (مثال: تذكير خام ✦ أو سكينة قلب)
- question: النص الرئيسي المؤثر الذي سيظهر كلمة بكلمة بأسلوب الكاريوكي (10 إلى 24 كلمة قوية تلامس القلب)
- options: مصفوفة فارغة أو مصدر مختصر
- correctIndex: 0
- explanationText: جملة ختامية هادئة أو فائدة إيمانية قصيرة جداً (أقل من 10 كلمات)
- explanationSource: المصدر الموثق إن وجد (مثل: سورة الشرح أو صحيح مسلم أو دعاء جامع)
- reminderMood: اختر من: "dawnMist" أو "starryNight" أو "goldenDesert" أو "rainCalm" أو "emeraldMosque"`
      : isStickmanScene
        ? `الموضوع أو القصة أو الفكرة المطلوبة: "${topic}"
عدد المشاهد المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً قصصياً/توعوياً مترابطاً لفيديو ستيكمان / أنيمي سريع الإيقاع باللغة العربية السلسة والمشوقة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان المشهد القصير (مثال: المشهد 1 · الصدمة)
- question: جملة السرد الرئيسية في هذا المشهد (8 إلى 18 كلمة مشوقة)
- options: مصفوفة من 2 إلى 3 نقاط بصرية قصيرة جداً (كل نقطة أقل من 7 كلمات) تدعم المشهد وتظهر بالتتابع
- correctIndex: 0
- explanationText: خلاصة سريعة أو عبرة خاطفة للمشهد (أقل من 10 كلمات)
- sceneAction: اختر من: "explain" أو "think" أو "shock" أو "celebrate" أو "question" أو "pray"`
        : isOddOneOut
          ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الألغاز المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بصرياً بنمط ترند «أوجد الرمز المختلف» لشورتس يوتيوب وتيك توك.
اختر إيموجيات متقاربة بصرياً (مثل 🍏 و🍐).
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (مثال: اختبار النظر · مستوى 1)
- question: تحدٍ سريع (مثال: أين الرمز المختلف خلال 5 ثوانٍ؟ 👀)
- options: ["الرمز المتكرر", "الرمز المختلف الدخيل", "عبارة تلميح قصيرة"]
- correctIndex: 0
- explanationText: تعليق تشجيعي سريع`
          : isEmojiPuzzle
            ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الألغاز المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بنمط ترند «خمّن من الإيموجي».
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (تحدي الإيموجي)
- question: سؤال جذاب (مثال: خمّن الإجابة من الإيموجي!)
- options: ["3 رموز إيموجي بينها مسافة", "تلميح الفئة فقط", "الحل الصحيح"]
- correctIndex: 0
- explanationText: معلومة ممتعة قصيرة`
            : isHigherLower
              ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد التحديات المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدياً بنمط «أعلى أم أقل؟» بأرقام ومقارنات حقيقية.
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (أعلى أم أقل؟)
- question: سؤال مقارنة قصير
- options: ["العنصر الأول", "قيمته الرقمية", "العنصر الثاني", "قيمته الرقمية الحقيقية"]
- correctIndex: 0 إذا كان العنصر الثاني أعلى، أو 1 إذا كان أقل
- explanationText: مقارنة رقمية مختصرة`
              : isTierList
                ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد القوائم المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} قائمة بنمط «ترتيب القوة S / A / B / C».
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة
- question: عنوان الترتيب
- options: ["رتبة S", "رتبة A", "رتبة B", "رتبة C"]
- correctIndex: 0
- explanationText: دعوة للتصويت بالتعليقات`
                : isElimination
                  ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الأسئلة المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} سؤالاً بنمط «الإقصاء التدريجي / الباب الصحيح» (4 خيارات).
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة
- question: سؤال تشويقي
- options: 4 خيارات قصيرة
- correctIndex: رقم الخيار الوحيد الناجي (0..3)
- explanationText: سبب الفوز باختصار`
                  : isFakeText
                    ? `الموضوع أو القصة المطلوبة: "${topic}"
عدد المحادثات المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} محادثة شات قصيرة (Fake WhatsApp Text Story) مشوقة تنتهي بمفاجأة أو تناقض.
أرجع مصفوفة JSON فقط تحتوي:
- badgeText: عنوان قصير للمحادثة
- question: سؤال الخطاف في الأعلى (مثال: هل لاحظت التناقض؟ 👀)
- speakerNames: ["اسم الطرف الأول", "اسم الطرف الثاني"]
- options: 4 رسائل متبادلة بالتناوب (0 و 2 للطرف الأول، 1 و 3 للطرف الثاني)
- correctIndex: 0
- explanationText: تعليق تشويقي قصير للنتيجة`
                    : isStroopTest
                      ? `الموضوع أو الفكرة: "${topic}"
عدد التحديات: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدياً بنمط اختبار الألوان المعاكس (Stroop Color Test) حيث الكلمة تدل على لون مختلف عن لون الحبر الفعلي.
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (اختبار ستروب 🎨)
- question: "انطق لون الخط لا الكلمة! ⏱️"
- options: ["كلمة اللون المكتوبة مثل أحمر", "اسم اللون الفعلي للخط مثل أزرق", "اللون هو: أزرق 🔵"] (استخدم ألواناً مثل أحمر/أزرق/أخضر/أصفر/بنفسجي/برتقالي)
- correctIndex: 0
- explanationText: تعليق سريع على خدعة الدماغ`
                      : isMemoryFlash
                        ? `الموضوع أو الفكرة: "${topic}"
عدد التحديات: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدياً بصرياً بنمط «اختبار الذاكرة في 5 ثوانٍ» (شبكة 3×3 من 9 إيموجي مختلفة).
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (اختبار الذاكرة 🧠)
- question: "احفظ الأماكن! أين كان رمز ...؟"
- options: ["9 رموز إيموجي مختلفة تماماً بينها مسافة", "الرمز المطلوب (إيموجي واحد من الـ 9)", "رقمه من 1 إلى 9"]
- correctIndex: 0
- explanationText: توضيح مكان الرمز في الشبكة`
                        : isWouldYouRather
                          ? `الموضوع أو الفكرة: "${topic}"
عدد الأسئلة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} سؤالاً محيّراً بنمط «لو خيّروك» مع نسبة تصويت متوقعة %.
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (لو خيّروك % ⚖️)
- question: سؤال التخيير السريع
- options: ["الخيار الأول A", "الخيار الثاني B", "نسبة التصويت للخيار A كرقم بين 15 و 85 مثل 64"]
- correctIndex: 0 إذا كان الخيار A أعلى من 50، أو 1 إذا كان أقل
- explanationText: تعليق يدعو للنقاش بالتعليقات`
                          : isBracket
                            ? `الموضوع أو الفكرة: "${topic}"
عدد البطولات: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدي تصفيات بنمط «بطولة الكأس Bracket» بين 4 متنافسين.
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (بطولة التصفيات 🏆)
- question: عنوان البطولة والمواجهة
- options: ["المنافس 1", "المنافس 2", "المنافس 3", "المنافس 4"]
- correctIndex: رقم الفائز بالكأس (0..3)
- explanationText: سبب فوز البطل أو سؤال للجمهور`
                            : isWordCipher
                              ? `الموضوع أو الفكرة: "${topic}"
عدد الألغاز: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بنمط «تحدي الحروف الناقصة / الكلمة المشفرة».
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (حروف ناقصة 🔤)
- question: سؤال التخمين السريع
- options: ["الكلمة السرية المطلوب تخمينها من كلمة واحدة أو كلمتين", "تلميح قوي بدون ذكر الكلمة", "عدد الحروف أو تلميح إضافي"]
- correctIndex: 0
- explanationText: معلومة سريعة عن الكلمة`
                              : isOpticalIllusion
                                ? `الموضوع أو الفكرة: "${topic}"
عدد التحديات: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدياً بنمط «الخداع البصري وتثبيت النظر».
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (خداع بصري 🌀)
- question: أمر التحديق (مثال: حدّق في + بالمنتصف 5 ثوانٍ دون أن ترمش!)
- options: ["سؤال الوهم أثناء التحديق", "الحقيقة العلمية المدهشة بعد انتهاء الوقت", "spiral أو movingDots أو breathingRings"]
- correctIndex: 0
- explanationText: نصيحة إعادة الفيديو للتحقق`
                                : isBarRace
                                  ? `الموضوع أو الفكرة: "${topic}"
عدد السباقات: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مقارنة رقمية بنمط «سباق الأرقام التصاعدي Bar Race» لأقوى 4 عناصر بأرقام حقيقية.
أرجع مصفوفة JSON فقط:
- badgeText: شارة قصيرة (سباق أرقام 📊)
- question: سؤال المقارنة الرقمية
- options: 4 عناصر بصيغة "الاسم | الرقم" مثل ["برج خليفة | 828", "ميرديكا 118 | 679", "برج شنغهاي | 632", "برج الساعة | 601"]
- correctIndex: رقم العنصر صاحب أعلى رقم (0..3)
- explanationText: تعليق سريع على الرقم القياسي`
                                  : isEscalating3
                    ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الأسئلة المطلوبة: ${safeCount} بتدرّج حقيقي (سهل 90% ← متوسط 40% ← مستحيل 1% فقط!)
${mathGuidelines}
${diversityDirective}

أنشئ ${safeCount} أسئلة متصاعدة الصعوبة. أرجع مصفوفة JSON فقط تحتوي badgeText و question و options (4 خيارات) و correctIndex و explanationText.`
                    : isTrueFalse
      ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الأسئلة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} سؤالاً مختلفاً بنمط (صح أم خطأ) باللغة العربية الفصحى السلسة والمناسبة لفيديوهات الأسئلة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: صح أم خطأ · سؤال 1)
- question: جملة خبرية أو سؤال قصير مشوق يحتمل الصواب أو الخطأ (أقل من 16 كلمة)
- options: مصفوفة تحتوي خيارين بالضبط هما ["صح", "خطأ"]
- correctIndex: 0 إذا كانت العبارة صحيحة، أو 1 إذا كانت خاطئة (نوّع بين 0 و 1)
- explanationText: تصحيح أو توضيح قصير جداً (أقل من 12 كلمة)`
      : isClues
        ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الألغاز المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} لغزاً مختلفاً بنمط (3 تلميحات / من أنا؟) باللغة العربية الفصحى المشوقة والمناسبة لفيديوهات يوتيوب شورتس.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: 3 تلميحات · لغز 1)
- question: سؤال قصير ومشوق (مثال: من أنا؟ أو ما هي هذه الدولة؟ - أقل من 10 كلمات)
- options: مصفوفة من 4 عناصر نصية بالضبط بهذا الترتيب:
  * العنصر [0]: التلميح الأول (غريب وقصير، أقل من 10 كلمات)
  * العنصر [1]: التلميح الثاني (أقرب قليلاً للحل وقصير، أقل من 10 كلمات)
  * العنصر [2]: التلميح الثالث (تلميح واضح يكاد يكشف الحل، أقل من 10 كلمات)
  * العنصر [3]: الإجابة الصحيحة النهائية (كلمة أو كلمتان فقط، بدون شرح)
- correctIndex: دائماً الرقم 3
- explanationText: حقيقة سريعة ومدهشة عن الإجابة (أقل من 12 كلمة)`
        : isVersus
          ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد المقارنات المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${discussionGuidelines}
${diversityDirective}

أنشئ ${requestCount} تحدياً مختلفاً بنمط (مقارنة VS بين طرفين) باللغة العربية الفصحى السلسة والمناسبة لفيديوهات الشورتس.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: مقارنة VS · تحدي 1)
- question: سؤال مقارنة قصير ومباشر (مثال: أيهما أكبر مساحة؟ أو أيهما أسرع؟ أو أيهما تفضل؟ - أقل من 12 كلمة)
- options: مصفوفة تحتوي اسمَي الطرفين المتنافسين بالضبط (اسمان قصيران واضحان)
- correctIndex: 0 إذا كان الطرف الأول هو الصحيح/الأكثر اختياراً، أو 1 إذا كان الطرف الثاني (نوّع بين 0 و 1)
- explanationText: معلومة رقمية أو سبب سريع للفوز أو دعوة للنقاش (أقل من 12 كلمة)`
          : isMultiple3
            ? `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الأسئلة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${mathGuidelines}
${discussionGuidelines}
${diversityDirective}

أنشئ ${requestCount} سؤالاً مختلفاً ومتنوعاً بنمط (3 خيارات فقط) باللغة العربية الفصحى السلسة والمناسبة لفيديوهات الأسئلة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: تحدي المعلومات · سؤال 1)
- question: نص السؤال القصير والمشوق (أقل من 15 كلمة)
- options: مصفوفة من 3 خيارات نصية قصيرة بالضبط
- correctIndex: رقم صحيح من 0 إلى 2 يمثل الإجابة الصحيحة
- explanationText: توضيح قصير جداً للإجابة (أقل من 12 كلمة)`
            : `الموضوع أو الفكرة المطلوبة: "${topic}"
عدد الأسئلة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${mathGuidelines}
${discussionGuidelines}
${diversityDirective}

أنشئ ${requestCount} سؤالاً مختلفاً ومتنوعاً باللغة العربية الفصحى السلسة والمناسبة لفيديوهات الأسئلة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: تحدي المعلومات · سؤال 1)
- question: نص السؤال القصير والمشوق (أقل من 15 كلمة)
- options: مصفوفة من 4 خيارات نصية قصيرة بالضبط
- correctIndex: رقم صحيح من 0 إلى 3 يمثل الإجابة الصحيحة
- explanationText: توضيح قصير جداً للإجابة (أقل من 12 كلمة)`;

    const quizSystemInstruction = isDialogue
      ? 'أنت معدّ ومخرج حلقات بودكاست حوارية عربية مشوقة بين متحاورَين بآراء ذكية وتبادل سريع واضح.'
      : isStoryScene
        ? 'أنت مخرج أفلام وثائقية عربية تكتب مشاهد مترابطة بصرياً وسرداً تشويقياً متصاعداً.'
        : isReminderKaraoke
          ? 'أنت معدّ تذكيرات إيمانية مؤثرة بأسلوب فيديوهات «تذكير خام» بالعربية الفصحى الهادئة. التزم بالدقة الدينية التامة عند الاستشهاد بالآيات والأحاديث.'
          : isStickmanScene
            ? 'أنت كاتب سيناريو ومخرج ريلز ستيكمان وأنيمي سريعة الإيقاع بالعربية. اجعل المشاهد متسلسلة وجذابة وواضحة.'
            : 'أنت خبير في إعداد أسئلة المسابقات والنقاشات التفاعلية والتحديات والرياضيات لفيديوهات يوتيوب باللغة العربية. التزم بالدقة والابتكار وتجنب تكرار الأسئلة المستهلكة والاختصار الواضح.';

    type RawApkQuizItem = {
      badgeText?: string;
      question?: string;
      options?: string[];
      speakerNames?: string[];
      correctIndex?: number;
      explanationText?: string;
      explanationSource?: string;
      reminderMood?: string;
      sceneAction?: string;
      sceneCameraMotion?: string;
    };

    let parsed: RawApkQuizItem[] = [];
    let geminiErr: unknown = null;

    if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
      try {
        const response = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          try {
            return await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: promptText,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction: quizSystemInstruction,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      badgeText: { type: Type.STRING },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      ...(isFakeText || isDialogue
                        ? { speakerNames: { type: Type.ARRAY, items: { type: Type.STRING } } }
                        : {}),
                      ...(isStoryScene
                        ? { sceneCameraMotion: { type: Type.STRING } }
                        : {}),
                      correctIndex: { type: Type.INTEGER },
                      explanationText: { type: Type.STRING },
                    },
                    required: ['badgeText', 'question', 'options', 'correctIndex', 'explanationText'],
                  },
                },
              },
            });
          } catch {
            return ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: promptText,
              config: {
                temperature: isMath ? 0.85 : 1.05,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                systemInstruction: quizSystemInstruction,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      badgeText: { type: Type.STRING },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      ...(isFakeText || isDialogue
                        ? { speakerNames: { type: Type.ARRAY, items: { type: Type.STRING } } }
                        : {}),
                      ...(isStoryScene
                        ? { sceneCameraMotion: { type: Type.STRING } }
                        : {}),
                      correctIndex: { type: Type.INTEGER },
                      explanationText: { type: Type.STRING },
                    },
                    required: ['badgeText', 'question', 'options', 'correctIndex', 'explanationText'],
                  },
                },
              },
            });
          }
        });

        const rawJson = extractClientJsonPayload(response.text ?? '[]');
        parsed = Array.isArray(rawJson) ? (rawJson as RawApkQuizItem[]) : [];
      } catch (err) {
        geminiErr = err;
      }
    }

    if (parsed.length === 0) {
      if (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0) {
        const extPayload = await runApkExternalJsonFallback(
          quizSystemInstruction,
          `${promptText}\n\nتنسيق الإرجاع المطلوب (JSON Object فقط بدون أي نص إضافي):\n{\n  "slides": [\n    {\n      "badgeText": "...",\n      "question": "...",\n      "options": ["..."],\n      "correctIndex": 0,\n      "explanationText": "..."\n    }\n  ]\n}`
        );
        parsed = Array.isArray(extPayload)
          ? (extPayload as RawApkQuizItem[])
          : extPayload && typeof extPayload === 'object'
            ? (((extPayload as { slides?: unknown; questions?: unknown }).slides ??
                (extPayload as { questions?: unknown }).questions ??
                []) as RawApkQuizItem[])
            : [];
      } else if (geminiErr) {
        throw geminiErr;
      }
    }

    const minOpts =
      isReminderKaraoke
        ? 0
        : isStickmanScene || isStoryScene || isSilhouetteGuess
          ? 1
          : isOddOneOut || isTrueFalse || isVersus || isFakeText || isDialogue || isWouldYouRather || isOpticalIllusion || isWordCipher || isTeamBattle
            ? 2
            : isEmojiPuzzle || isMultiple3 || isStroopTest || isMemoryFlash
              ? 3
              : 4;
    const validRaw = parsed.filter(
      (item) =>
        item &&
        item.question &&
        (minOpts === 0 || (Array.isArray(item.options) && item.options.length >= minOpts))
    );

    const seenInBatch = new Set(avoidNormalizedSet);
    const uniqueCandidates: RawApkQuizItem[] = [];
    const fallbackCandidates: RawApkQuizItem[] = [];
    for (const item of validRaw) {
      const qText = String(item.question || '').trim();
      if (!isDuplicateQuestion(qText, seenInBatch)) {
        uniqueCandidates.push(item);
        seenInBatch.add(normalizeQuestionForDedup(qText));
      } else {
        fallbackCandidates.push(item);
      }
    }

    const chosenList = [...uniqueCandidates, ...fallbackCandidates].slice(0, safeCount);
    const normalized = chosenList.map((item, idx) => {
        if (isDialogue) {
          const opts = [0, 1, 2, 3].map((k) => String(item.options?.[k] ?? '').trim()) as [
            string,
            string,
            string,
            string
          ];
          const s0 = String(item.speakerNames?.[0] ?? 'المقدم').trim() || 'المقدم';
          const s1 = String(item.speakerNames?.[1] ?? 'المحلل').trim() || 'المحلل';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'dialogue' as const,
            category,
            badgeText: (item.badgeText ?? `بودكاست حواري · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            speakerNames: [s0, s1] as [string, string],
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            sceneDurationSec: 8.5,
          };
        }

        if (isStoryScene) {
          const rawOpts = (Array.isArray(item.options) ? item.options : [])
            .slice(0, 4)
            .map((o) => String(o).trim());
          const opts: [string, string, string, string] = [
            rawOpts[0] || '',
            rawOpts[1] || '',
            rawOpts[2] || '',
            rawOpts[3] || '',
          ];
          const validMotions: SceneCameraMotion[] = ['zoomIn', 'zoomOut', 'panLeft', 'shake', 'static'];
          const rawMotion = String(item.sceneCameraMotion || '').trim() as SceneCameraMotion;
          const fallbackMotions: SceneCameraMotion[] = ['zoomIn', 'panLeft', 'zoomOut', 'zoomIn'];
          const safeMotion: SceneCameraMotion = validMotions.includes(rawMotion)
            ? rawMotion
            : fallbackMotions[idx % fallbackMotions.length];
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'storyScene' as const,
            category,
            badgeText: (item.badgeText ?? `الفصل ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            sceneCameraMotion: safeMotion,
            sceneDurationSec: Math.max(5.5, Math.min(12, 3.6 + rawOpts.filter(Boolean).length * 1.4)),
          };
        }

        if (isReminderKaraoke) {
          const rawMood = String(item.reminderMood || extraOpts?.reminderMood || 'dawnMist').trim();
          const validMoods: ReminderMoodId[] = ['dawnMist', 'starryNight', 'goldenDesert', 'rainCalm', 'emeraldMosque'];
          const safeMood: ReminderMoodId = validMoods.includes(rawMood as ReminderMoodId)
            ? (rawMood as ReminderMoodId)
            : 'dawnMist';
          const src = (item.explanationSource ?? item.options?.[0] ?? '').trim();
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'reminderKaraoke' as const,
            category: category === 'general' ? 'islamic' : category,
            badgeText: (item.badgeText ?? `تذكير خام · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [src, '', '', ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            explanationSource: src,
            reminderMood: safeMood,
            sceneDurationSec: Math.max(5.5, Math.min(14, Math.ceil(item.question!.trim().split(/\s+/).length * 0.45 + 1.8))),
          };
        }

        if (isStickmanScene) {
          const rawOpts = (Array.isArray(item.options) ? item.options : [])
            .slice(0, 4)
            .map((o) => String(o).trim());
          const opts: [string, string, string, string] = [
            rawOpts[0] || '',
            rawOpts[1] || '',
            rawOpts[2] || '',
            rawOpts[3] || '',
          ];
          const rawAction = String(item.sceneAction || 'explain').trim();
          const validActions: SceneCharacterAction[] = ['explain', 'think', 'shock', 'celebrate', 'question', 'pray'];
          const safeAction: SceneCharacterAction = validActions.includes(rawAction as SceneCharacterAction)
            ? (rawAction as SceneCharacterAction)
            : 'explain';
          const safeActor: SceneActorStyle = extraOpts?.sceneActorStyle === 'animeHero' ? 'animeHero' : 'stickman';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'stickmanScene' as const,
            category,
            badgeText: (item.badgeText ?? `مشهد ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            sceneAction: safeAction,
            sceneActorStyle: safeActor,
            sceneDurationSec: Math.max(5.0, Math.min(12, 3.2 + rawOpts.filter(Boolean).length * 1.4)),
          };
        }

        if (isOddOneOut) {
          const o0 = String(item.options?.[0] ?? '🍏').trim() || '🍏';
          const o1 = String(item.options?.[1] ?? '🍐').trim() || '🍐';
          const o2 = String(item.options?.[2] ?? 'ركّز في الصفوف جيداً!').trim();
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'oddOneOut' as const,
            category,
            badgeText: (item.badgeText ?? `أوجد المختلف · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isEmojiPuzzle) {
          const o0 = String(item.options?.[0] ?? '👑 🦁 🌍').trim() || '👑 🦁 🌍';
          const o1 = String(item.options?.[1] ?? 'فئة عامة').trim() || 'فئة عامة';
          const o2 = String(item.options?.[2] ?? 'الأسد الملك').trim() || 'الأسد الملك';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'emojiPuzzle' as const,
            category,
            badgeText: (item.badgeText ?? `تحدي الإيموجي · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isHigherLower) {
          const rawIdx = Number(item.correctIndex);
          const cIdx = (rawIdx === 1 ? 1 : 0) as 0 | 1;
          const opts: [string, string, string, string] = [
            String(item.options?.[0] ?? 'الأول').trim() || 'الأول',
            String(item.options?.[1] ?? '100').trim() || '100',
            String(item.options?.[2] ?? 'الثاني').trim() || 'الثاني',
            String(item.options?.[3] ?? '200').trim() || '200',
          ];
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'higherLower' as const,
            category,
            badgeText: (item.badgeText ?? `أعلى أم أقل · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isTierList) {
          const opts = [0, 1, 2, 3].map((k) => String(item.options?.[k] ?? `العنصر ${k + 1}`).trim()) as [
            string,
            string,
            string,
            string
          ];
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'tierList' as const,
            category,
            badgeText: (item.badgeText ?? `تير ليست · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            sceneDurationSec: 7.5,
          };
        }

        if (isTrueFalse) {
          const rawIdx = Number(item.correctIndex);
          const cIdx = (rawIdx === 1 ? 1 : 0) as 0 | 1;
          const o0 = String(item.options?.[0] ?? 'صح').trim() || 'صح';
          const o1 = String(item.options?.[1] ?? 'خطأ').trim() || 'خطأ';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'trueFalse' as const,
            category,
            badgeText: (item.badgeText ?? `صح أم خطأ · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, '', ''] as [string, string, string, string],
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isVersus) {
          const rawIdx = Number(item.correctIndex);
          const cIdx = (rawIdx === 1 ? 1 : 0) as 0 | 1;
          const o0 = String(item.options?.[0] ?? 'الطرف الأول').trim() || 'الطرف الأول';
          const o1 = String(item.options?.[1] ?? 'الطرف الثاني').trim() || 'الطرف الثاني';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'versus' as const,
            category,
            badgeText: (item.badgeText ?? `مقارنة VS · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, '', ''] as [string, string, string, string],
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isClues) {
          const opts = item.options!.slice(0, 4).map((o) => String(o).trim()) as [
            string,
            string,
            string,
            string
          ];
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'clues' as const,
            category,
            badgeText: (item.badgeText ?? `3 تلميحات · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: 3 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isMultiple3) {
          const raw3 = item.options!.slice(0, 3).map((o) => String(o).trim());
          const opts: [string, string, string, string] = [
            raw3[0] || 'خيار 1',
            raw3[1] || 'خيار 2',
            raw3[2] || 'خيار 3',
            '',
          ];
          const numIdx = Number(item.correctIndex);
          const cIdx = Math.max(0, Math.min(2, Math.round(Number.isFinite(numIdx) ? numIdx : 0))) as
            | 0
            | 1
            | 2;
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'multiple3' as const,
            category,
            badgeText: (item.badgeText ?? `السؤال ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isFakeText) {
          const opts = [0, 1, 2, 3].map((k) => String(item.options?.[k] ?? '').trim()) as [
            string,
            string,
            string,
            string,
          ];
          const s0 = String(item.speakerNames?.[0] ?? 'المرسل').trim() || 'المرسل';
          const s1 = String(item.speakerNames?.[1] ?? 'المستلم').trim() || 'المستلم';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'fakeText' as const,
            category,
            badgeText: (item.badgeText ?? `محادثة شات · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            speakerNames: [s0, s1] as [string, string],
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            sceneDurationSec: 7.5,
          };
        }

        if (isStroopTest) {
          const o0 = String(item.options?.[0] ?? 'أحمر').trim() || 'أحمر';
          const o1 = String(item.options?.[1] ?? 'أزرق').trim() || 'أزرق';
          const o2 = String(item.options?.[2] ?? `اللون هو: ${o1}`).trim();
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'stroopTest' as const,
            category,
            badgeText: (item.badgeText ?? `اختبار ستروب · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isMemoryFlash) {
          const o0 = String(item.options?.[0] ?? '🦁 🍎 🚗 ⭐ ⚽ 🔥 👑 🎸 🚀').trim();
          const o1 = String(item.options?.[1] ?? '👑').trim() || '👑';
          const o2 = String(item.options?.[2] ?? '7').trim() || '7';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'memoryFlash' as const,
            category,
            badgeText: (item.badgeText ?? `اختبار الذاكرة · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isWouldYouRather) {
          const o0 = String(item.options?.[0] ?? 'الخيار الأول').trim() || 'الخيار الأول';
          const o1 = String(item.options?.[1] ?? 'الخيار الثاني').trim() || 'الخيار الثاني';
          const pctRaw = Math.max(10, Math.min(90, Number(item.options?.[2]) || 62));
          const cIdx = (pctRaw < 50 ? 1 : 0) as 0 | 1;
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'wouldYouRather' as const,
            category,
            badgeText: (item.badgeText ?? `لو خيّروك · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, String(Math.round(pctRaw)), ''] as [string, string, string, string],
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isWordCipher) {
          const o0 = String(item.options?.[0] ?? 'فلسطين').trim() || 'فلسطين';
          const o1 = String(item.options?.[1] ?? 'دولة عربية').trim();
          const o2 = String(item.options?.[2] ?? `${o0.length} حروف`).trim();
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'wordCipher' as const,
            category,
            badgeText: (item.badgeText ?? `تحدي الحروف · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isOpticalIllusion) {
          const o0 = String(item.options?.[0] ?? 'هل الشكل يتحرك؟').trim();
          const o1 = String(item.options?.[1] ?? 'مجرد خداع بصري، الصورة ثابتة!').trim();
          const rawMode = String(item.options?.[2] ?? 'spiral').trim();
          const o2 = rawMode === 'movingDots' || rawMode === 'breathingRings' ? rawMode : 'spiral';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'opticalIllusion' as const,
            category,
            badgeText: (item.badgeText ?? `خداع بصري · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        if (isSilhouetteGuess) {
          const o0 = String(item.options?.[0] ?? 'برج إيفل').trim() || 'برج إيفل';
          const o1 = String(item.options?.[1] ?? 'ركّز في حواف الظل جيداً!').trim() || 'ركّز في حواف الظل جيداً!';
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'silhouetteGuess' as const,
            category,
            badgeText: (item.badgeText ?? `خمّن من الظل · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, '', ''] as [string, string, string, string],
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? '').trim(),
            imageChallengeMode: 'normal' as const,
            imagePlacement: 'aboveBox' as const,
            imageFit: 'contain' as const,
          };
        }

        if (isConnectionLink) {
          const rawOpts = (Array.isArray(item.options) ? item.options : [])
            .slice(0, 4)
            .map((o) => String(o).trim());
          const opts: [string, string, string, string] = [
            rawOpts[0] || 'القاهرة',
            rawOpts[1] || 'الرباط',
            rawOpts[2] || 'تونس',
            rawOpts[3] || 'الجزائر',
          ];
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'connectionLink' as const,
            category,
            badgeText: (item.badgeText ?? `ما الرابط؟ · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: opts,
            correctIndex: 0 as const,
            explanationText: (item.explanationText ?? 'الرابط المشترك').trim() || 'الرابط المشترك',
          };
        }

        if (isTeamBattle) {
          const o0 = String(item.options?.[0] ?? 'إجابة الفريق الأحمر').trim() || 'إجابة الفريق الأحمر';
          const o1 = String(item.options?.[1] ?? 'إجابة الفريق الأزرق').trim() || 'إجابة الفريق الأزرق';
          const o2 = String(item.options?.[2] ?? 'الفريق الأحمر').trim() || 'الفريق الأحمر';
          const o3 = String(item.options?.[3] ?? 'الفريق الأزرق').trim() || 'الفريق الأزرق';
          const rawIdx = Number(item.correctIndex);
          const cIdx = (rawIdx === 1 ? 1 : 0) as 0 | 1;
          return {
            id: `ai-slide-${Date.now()}-${idx}`,
            slideType: 'teamBattle' as const,
            category,
            badgeText: (item.badgeText ?? `تحدي الفريقين · ${idx + 1}`).trim(),
            question: item.question!.trim(),
            options: [o0, o1, o2, o3] as [string, string, string, string],
            correctIndex: cIdx,
            explanationText: (item.explanationText ?? '').trim(),
          };
        }

        const opts = item.options!.slice(0, 4).map((o) => String(o).trim()) as [
          string,
          string,
          string,
          string
        ];
        const numIdx = Number(item.correctIndex);
        const cIdx = Math.max(0, Math.min(3, Math.round(Number.isFinite(numIdx) ? numIdx : 0))) as
          | 0
          | 1
          | 2
          | 3;
        const escDiff = isEscalating3
          ? idx === chosenList.length - 1
            ? ('hard' as const)
            : idx >= Math.floor(chosenList.length / 2)
              ? ('medium' as const)
              : ('easy' as const)
          : undefined;
        const resolvedSlideType = isElimination
          ? ('elimination' as const)
          : isBracket
            ? ('bracket' as const)
            : isBarRace
              ? ('barRace' as const)
              : isBlitzRush
                ? ('blitzRush' as const)
                : ('multiple' as const);
        const zoomCycle = ['zoomOutReveal', 'blurToClear', 'tileGridReveal'] as const;
        return {
          id: `ai-slide-${Date.now()}-${idx}`,
          slideType: resolvedSlideType,
          ...(escDiff ? { difficulty: escDiff } : {}),
          category,
          badgeText: (item.badgeText ?? `السؤال ${idx + 1}`).trim(),
          question: item.question!.trim(),
          options: opts,
          correctIndex: cIdx,
          explanationText: (item.explanationText ?? '').trim(),
          ...(isZoomMystery
            ? {
                imageChallengeMode: zoomCycle[idx % zoomCycle.length],
                imageBlurStrength: 28,
                imagePlacement: 'aboveBox' as const,
                imageFit: 'contain' as const,
              }
            : isSpotDiff
              ? {
                  imageChallengeMode: 'normal' as const,
                  imagePlacement: 'aboveBox' as const,
                  imageFit: 'contain' as const,
                }
              : {}),
        };
      });

    if (normalized.length === 0) {
      throw new AiApiError('لم يتمكن الذكاء الاصطناعي من توليد أسئلة صالحة، حاول صياغة الفكرة بشكل أوضح.', 502);
    }
    return normalized;
  } catch (err) {
    if (err instanceof AiApiError) throw err;
    throw formatGeminiClientError(err);
  }
}

async function generateTtsDirectlyInApk(
  text: string,
  voiceName: AiVoiceName,
  fileName: string,
  style?: string
): Promise<SlideAudioClip> {
  const cleanText = normalizeLatexToSpokenArabic(text) || text.trim();
  if (!cleanText) {
    throw new AiApiError('النص المطلوب تحويله إلى صوت فارغ.', 400);
  }

  const allowedVoices = AI_VOICE_OPTIONS.map((v) => v.id) as string[];
  const chosenVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';

  try {
    const { GoogleGenAI } = await import('@google/genai');

    const response = await runApkGeminiWithRotation(async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      return ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style:
                    style ||
                    'Clear, natural, articulate Modern Standard Arabic quiz presenter; read only the exact provided text cleanly without extra words',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: chosenVoice,
              },
            },
          },
        },
      });
    }, 'tts');

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((p) => p.inlineData?.data);
    const base64Audio = audioPart?.inlineData?.data;
    const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

    if (!base64Audio) {
      throw new AiApiError('تعذر توليد الصوت من النموذج حالياً.', 502);
    }

    const dataUrl = wrapPcmBase64ToWavDataUrl(base64Audio, mimeType);
    const duration = await soundEngine.getAudioDuration(dataUrl);
    return {
      fileName,
      dataUrl,
      duration: duration > 0 ? duration : 1.5,
    };
  } catch (err) {
    if (err instanceof AiApiError) throw err;
    throw formatGeminiClientError(err, 'tts');
  }
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (res.status === 401 || res.status === 403) {
      throw new AiApiError(
        'تم رفض الاتصال بالخادم (خطأ صلاحية). تأكد من تحديث الصفحة، أو مراجعة مفاتيح Gemini في Settings > Secrets.',
        res.status,
        false
      );
    }
    if (res.status === 404 || res.status === 405) {
      throw new AiApiError(
        'لا يوجد خادم خلفي على هذا الرابط. أضف مفاتيح Gemini في GitHub (Settings > Secrets and variables > Actions) ثم أعد تشغيل النشر.',
        res.status,
        false
      );
    }
    const isHtmlWarmup = /<!doctype|<html/i.test(text);
    throw new AiApiError(
      isHtmlWarmup
        ? 'الخادم يعيد التجهيز مؤقتاً، حاول مرة أخرى خلال ثوانٍ.'
        : res.ok
          ? 'استجابة غير صالحة من الخادم.'
          : `تعذر الاتصال بالخادم (رمز ${res.status}).`,
      res.status,
      false
    );
  }
}

function buildApiUrl(path: string): string {
  return BUILD_API_BASE ? `${BUILD_API_BASE}${path}` : path;
}

async function fetchAi(path: string, payload: unknown): Promise<Response> {
  if ((isNativeApkRuntime() || isStaticPagesRuntime()) && !BUILD_API_BASE) {
    throw new AiApiError(
      'لتشغيل الذكاء الاصطناعي على GitHub Pages أو APK، أضف GEMINI_API_KEY أو GEMINI_API_KEYS (أو GEMINI_API_KEY_1..10) في GitHub (Settings > Secrets and variables > Actions) ثم أعد تشغيل البناء.',
      0,
      false
    );
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 95_000);
  try {
    return await fetch(buildApiUrl(path), {
      method: 'POST',
      credentials: BUILD_API_BASE ? 'omit' : 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AiApiError(
        'انتهت مهلة الاتصال بخادم الذكاء الاصطناعي (95 ثانية) بسبب الضغط على الخدمة.',
        504,
        false
      );
    }
    throw new AiApiError(
      'تعذر الوصول إلى خادم الذكاء الاصطناعي. تأكد من الاتصال بالإنترنت، أو أضف أسئلتك يدوياً / عبر الاستيراد السريع.',
      0,
      false
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface BankAdviseResult {
  reply: string;
  subtopics: string[];
  isFallback?: boolean;
}

export async function adviseQuestionBankPlan(params: {
  category: QuizCategory;
  targetCount: number;
  userMessage: string;
  existingSubtopics?: string[];
}): Promise<BankAdviseResult> {
  const meta = getCategoryMeta(params.category);
  const safeTarget = Math.max(10, Math.min(500, Math.round(params.targetCount || 100)));
  const fallbackSubs = FALLBACK_CATEGORY_SUBTOPICS[params.category] ?? FALLBACK_CATEGORY_SUBTOPICS.general;
  const fallbackResult: BankAdviseResult = {
    reply: `جهّزت لك خطة مقترحة لتوليد ${safeTarget} سؤال في مجال «${meta.label}» مقسّمة على ${fallbackSubs.length} محاور فرعية مختلفة حتى نضمن عدم التكرار. يمكنك تعديل أي محور أو الضغط على «اعتماد وتوليد الدفعات الآن».`,
    subtopics: fallbackSubs,
    isFallback: true,
  };

  try {
    if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const prevTopics = (params.existingSubtopics ?? []).slice(0, 10).join('، ');
      const advisePrompt = `أنت مستشار محتوى لقنوات يوتيوب شورتس العربية.
المستخدم يريد بناء بنك ذاكرة كبير (${safeTarget} سؤال) في مجال: "${meta.label} (${meta.promptHint})".
رسالة المستخدم: "${params.userMessage || `أريد تجهيز ${safeTarget} سؤال متنوع`}"
${prevTopics ? `المحاور المقترحة مسبقاً: ${prevTopics}` : ''}

استشر المستخدم بأسلوب ودي مختصر (3 جمل) واقترح عليه 6 إلى 8 محاور فرعية متنوعة تضمن عدم تكرار الأسئلة.
أرجع JSON فقط بالشكل:
{
  "reply": "...",
  "subtopics": ["...", "..."]
}`;
      const sysInst = 'أنت مستشار تخطيط محتوى مسابقات عربية على يوتيوب شورتس. ردودك عملية ومختصرة.';
      let parsed: { reply?: unknown; subtopics?: unknown } | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        try {
          const response = await runApkGeminiWithRotation(async (apiKey) => {
            const ai = new GoogleGenAI({ apiKey });
            try {
              return await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: advisePrompt,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  systemInstruction: sysInst,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      reply: { type: Type.STRING },
                      subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['reply', 'subtopics'],
                  },
                },
              });
            } catch {
              return ai.models.generateContent({
                model: 'gemini-3.5-flash-lite',
                contents: advisePrompt,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                  systemInstruction: sysInst,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      reply: { type: Type.STRING },
                      subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['reply', 'subtopics'],
                  },
                },
              });
            }
          });
          parsed = extractClientJsonPayload(response.text ?? '{}') as {
            reply?: unknown;
            subtopics?: unknown;
          };
        } catch {
          parsed = null;
        }
      }
      if (!parsed && (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0)) {
        parsed = (await runApkExternalJsonFallback(sysInst, advisePrompt)) as {
          reply?: unknown;
          subtopics?: unknown;
        };
      }
      if (parsed) {
        const subtopics = Array.isArray(parsed.subtopics)
          ? parsed.subtopics.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
          : [];
        if (subtopics.length > 0) {
          return {
            reply:
              typeof parsed.reply === 'string' && parsed.reply.trim()
                ? parsed.reply.trim()
                : fallbackResult.reply,
            subtopics,
          };
        }
      }
      return fallbackResult;
    }

    const res = await fetchAi('/api/ai/advise-bank', {
      categoryLabel: `${meta.label} (${meta.promptHint})`,
      targetCount: safeTarget,
      userMessage: params.userMessage,
      existingSubtopics: params.existingSubtopics,
    });
    const data = await parseJsonSafe<{ reply?: string; subtopics?: string[]; error?: string }>(res);
    if (!res.ok || !Array.isArray(data.subtopics) || data.subtopics.length === 0) {
      return fallbackResult;
    }
    return {
      reply: data.reply?.trim() || fallbackResult.reply,
      subtopics: data.subtopics.map((s) => s.trim()).filter(Boolean).slice(0, 10),
    };
  } catch {
    return fallbackResult;
  }
}

export async function generateAiQuizSlides(
  topic: string,
  count: number,
  difficulty: string,
  contentType: AiQuizContentType = 'general',
  existingQuestions: string[] = [],
  category: QuizCategory = 'general',
  extraOpts?: {
    reminderMood?: ReminderMoodId;
    sceneActorStyle?: SceneActorStyle;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<QuestionSlide[]> {
  const bankAvoid = await getAvoidQuestionsForCategory(category, 45);
  const runningAvoid = Array.from(
    new Set(
      [...getRecentAiQuestions(), ...existingQuestions, ...bankAvoid]
        .map((q) => q.trim())
        .filter((q) => q.length >= 4)
    )
  ).slice(-60);

  const categoryMeta = getCategoryMeta(category);
  const safeTotal =
    contentType === 'escalating3'
      ? Math.max(3, Math.min(60, Math.round(Number(count) || 3)))
      : Math.max(1, Math.min(60, Math.round(Number(count) || 3)));
  const maxPerBatch = contentType === 'escalating3' ? 9 : 10;

  const collected: QuestionSlide[] = [];
  const seenInRun = new Set<string>(
    runningAvoid.map((q) => normalizeQuestionForDedup(q)).filter(Boolean)
  );
  const totalBatches = Math.ceil(safeTotal / maxPerBatch);

  for (let batchIdx = 0; collected.length < safeTotal && batchIdx < totalBatches + 2; batchIdx++) {
    const remaining = safeTotal - collected.length;
    const batchCount =
      contentType === 'escalating3'
        ? Math.max(3, Math.min(maxPerBatch, remaining))
        : Math.min(maxPerBatch, remaining);
    const batchAvoid = runningAvoid.slice(-55);
    const batchTopic =
      totalBatches > 1 ? `${topic} (دفعة ${batchIdx + 1} من ${totalBatches})` : topic;

    let batchSlides: QuestionSlide[];
    if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
      batchSlides = await generateQuizDirectlyInApk(
        batchTopic,
        batchCount,
        difficulty,
        contentType,
        batchAvoid,
        category,
        extraOpts
      );
    } else {
      const res = await fetchAi('/api/ai/generate-quiz', {
        topic: batchTopic,
        count: batchCount,
        difficulty,
        contentType,
        category,
        categoryHint: `${categoryMeta.label} (${categoryMeta.promptHint})`,
        avoidQuestions: batchAvoid,
        reminderMood: extraOpts?.reminderMood,
        sceneActorStyle: extraOpts?.sceneActorStyle,
      });

      const data = await parseJsonSafe<{
        slides?: QuestionSlide[];
        error?: string;
        quotaExhausted?: boolean;
      }>(res);
      if (!res.ok || !data.slides) {
        throw new AiApiError(
          data.error || 'تعذر توليد الأسئلة من الخادم.',
          res.status,
          Boolean(data.quotaExhausted)
        );
      }
      batchSlides = data.slides.map((s) => ({
        ...s,
        category: s.category ?? category,
      }));
    }

    let addedInBatch = 0;
    for (let i = 0; i < batchSlides.length && collected.length < safeTotal; i++) {
      const slide = batchSlides[i];
      const norm = normalizeQuestionForDedup(slide.question);
      if (norm && seenInRun.has(norm) && collected.length > 0) {
        continue;
      }
      if (norm) seenInRun.add(norm);
      runningAvoid.push(slide.question.trim());
      collected.push({
        ...slide,
        id: `${slide.id}-b${batchIdx}-${collected.length}`,
      });
      addedInBatch += 1;
    }

    extraOpts?.onProgress?.(Math.min(collected.length, safeTotal), safeTotal);

    if (addedInBatch === 0 && collected.length > 0) {
      break;
    }
  }

  const finalSlides = collected.slice(0, safeTotal);
  recordRecentAiQuestions(finalSlides.map((s) => s.question));
  return finalSlides;
}

export async function generateSingleTtsClip(
  text: string,
  voiceName: AiVoiceName,
  fileName: string
): Promise<SlideAudioClip> {
  const spokenText = prepareArabicSpokenText(text) || text.trim();
  const consistentStyle =
    'Clear, steady, articulate Modern Standard Arabic quiz presenter; read only the exact provided text cleanly at a natural pace';
  return generateTtsClip(spokenText, voiceName, fileName, consistentStyle);
}

export async function fetchTtsQuota(): Promise<TtsQuotaSnapshot | null> {
  if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0 && !BUILD_API_BASE) {
    const snap = buildApkTtsQuotaSnapshot();
    updateCachedTtsQuota(snap);
    return snap;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(buildApiUrl('/api/ai/tts-quota'), {
      method: 'GET',
      credentials: BUILD_API_BASE ? 'omit' : 'same-origin',
      signal: controller.signal,
    });
    if (!res.ok) return cachedTtsQuota;
    const data = await parseJsonSafe<TtsQuotaSnapshot>(res);
    if (typeof data?.totalKeys === 'number') {
      updateCachedTtsQuota(data);
      return data;
    }
    return cachedTtsQuota;
  } catch {
    return cachedTtsQuota;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function generateTtsClip(
  text: string,
  voiceName: AiVoiceName,
  fileName: string,
  style?: string
): Promise<SlideAudioClip> {
  if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0 && !BUILD_API_BASE) {
    return generateTtsDirectlyInApk(text, voiceName, fileName, style);
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchAi('/api/ai/tts', { text, voiceName, style });

      const data = await parseJsonSafe<{
        dataUrl?: string;
        error?: string;
        quotaExhausted?: boolean;
        quota?: TtsQuotaSnapshot;
      }>(res);

      if (data.quota) {
        updateCachedTtsQuota(data.quota);
      }

      if (!res.ok || !data.dataUrl) {
        const errMsg = data.error || 'تعذر توليد الصوت بالذكاء الاصطناعي.';
        if (data.quotaExhausted || res.status === 403 || res.status === 400) {
          throw new AiApiError(errMsg, res.status, Boolean(data.quotaExhausted));
        }
        if ((res.status === 429 || res.status >= 500) && attempt === 0) {
          await new Promise((r) => setTimeout(r, res.status === 429 ? 2000 : 800));
          continue;
        }
        throw new AiApiError(errMsg, res.status, false);
      }

      const duration = await soundEngine.getAudioDuration(data.dataUrl);
      return {
        fileName,
        dataUrl: data.dataUrl,
        duration: duration > 0 ? duration : 1.5,
      };
    } catch (err) {
      if (err instanceof AiApiError && (err.quotaExhausted || err.status === 403 || err.status === 400)) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      break;
    }
  }

  throw lastError ?? new AiApiError('تعذر توليد الصوت بالذكاء الاصطناعي.', 500, false);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface VoiceoverResult {
  slide: QuestionSlide;
  warning?: string;
  quotaExhausted?: boolean;
}

export async function generateSlideVoiceoverSafe(
  slide: QuestionSlide,
  voiceName: AiVoiceName,
  mode: AiVoiceMode,
  onStep?: (label: string) => void,
  secondaryVoiceName?: AiVoiceName,
  languageName?: string
): Promise<VoiceoverResult> {
  const voiceover = {
    question: slide.voiceover?.question,
    options: [...(slide.voiceover?.options ?? [undefined, undefined, undefined, undefined])] as [
      SlideAudioClip | undefined,
      SlideAudioClip | undefined,
      SlideAudioClip | undefined,
      SlideAudioClip | undefined
    ],
    answer: slide.voiceover?.answer,
    explanation: slide.voiceover?.explanation,
  };

  const spokenLang = languageName?.trim() || 'Modern Standard Arabic';
  const consistentStyle =
    `Clear, steady, articulate ${spokenLang} quiz presenter; read only the exact provided text cleanly at a natural pace`;
  const secondNarratorStyle =
    `Clear, warm, authoritative ${spokenLang} documentary narrator explaining the answer concisely`;
  const narrator2Voice = secondaryVoiceName || voiceName;

  const isNarrative = isNarrativeSlideType(slide.slideType);
  const narrativeStyle =
    slide.slideType === 'reminderKaraoke'
      ? 'Calm, deeply spiritual, serene, slow-paced reverent Arabic voiceover; read only the exact text with gentle pauses'
      : `Engaging, energetic, expressive ${spokenLang} storyteller voiceover; clear crisp pacing`;

  try {
    if (slide.slideType === 'dialogue') {
      const hostAVoice = voiceName;
      const hostBVoice =
        secondaryVoiceName || (voiceName === 'Puck' ? 'Charon' : 'Puck');
      const hostAName = slide.speakerNames?.[0]?.trim() || 'المقدم';
      const hostBName = slide.speakerNames?.[1]?.trim() || 'المحلل';
      const hostAStyle = `Expressive, engaging ${spokenLang} podcast host (${hostAName}); clear conversational delivery; read only the exact provided text`;
      const hostBStyle = `Insightful, contrasting ${spokenLang} podcast co-host (${hostBName}); lively conversational delivery; read only the exact provided text`;
      const maxLines = mode === 'questionOnly' ? 2 : 4;

      if (mode === 'full' && (slide.question || '').trim()) {
        const headline = getSlideSpokenQuestion(slide);
        if (headline) {
          onStep?.(`جارٍ توليد صوت عنوان الحوار (${hostAName})...`);
          voiceover.question = await generateTtsClip(
            headline,
            hostAVoice,
            'ai-dialogue-title.wav',
            hostAStyle
          );
          await pause(240);
        }
      }

      for (let i = 0; i < maxLines; i++) {
        const lineText = (slide.options?.[i] || '').trim();
        if (!lineText) continue;
        const spokenLine = prepareArabicSpokenText(lineText) || lineText;
        const isFirstHost = i % 2 === 0;
        const lineVoice = isFirstHost ? hostAVoice : hostBVoice;
        const lineStyle = isFirstHost ? hostAStyle : hostBStyle;
        onStep?.(
          `جارٍ توليد صوت ${isFirstHost ? hostAName : hostBName} (${i + 1})...`
        );
        voiceover.options[i] = await generateTtsClip(
          spokenLine,
          lineVoice,
          `ai-dialogue-${i + 1}.wav`,
          lineStyle
        );
        await pause(240);
      }

      const expText = (slide.explanationText || '').trim();
      if (mode === 'full' && expText) {
        onStep?.(`جارٍ توليد خلاصة الحوار (${hostBName})...`);
        voiceover.explanation = await generateTtsClip(
          prepareArabicSpokenText(expText) || expText,
          hostBVoice,
          'ai-dialogue-outro.wav',
          hostBStyle
        );
      }

      return {
        slide: { ...slide, voiceover },
      };
    }

    if (isNarrative) {
      const mainSpoken = getSlideSpokenQuestion(slide);
      const tierLine =
        slide.slideType === 'tierList'
          ? slide.options
              .map((o, idx) => (o.trim() ? `${['المرتبة الأسطورية', 'مرتبة إيه', 'مرتبة بي', 'مرتبة سي'][idx]}: ${o.trim()}` : ''))
              .filter(Boolean)
              .join(' ... ')
          : slide.slideType === 'fakeText'
            ? slide.options
                .map((o) => o.trim())
                .filter(Boolean)
                .join(' ... ')
            : '';
      const rawExtraText =
        slide.slideType === 'reminderKaraoke'
          ? ''
          : (slide.explanationText || '').trim();
      const normMain = mainSpoken.replace(/\s+/g, ' ').trim();
      const normExtra = rawExtraText.replace(/\s+/g, ' ').trim();
      const extraIsDuplicate =
        Boolean(normExtra) &&
        Boolean(normMain) &&
        (normMain.includes(normExtra.slice(0, 48)) || normExtra.includes(normMain.slice(0, 48)));
      const extraText = extraIsDuplicate ? '' : rawExtraText;
      const combinedNarration = [mainSpoken, tierLine, extraText].filter(Boolean).join(' ... ');
      if (combinedNarration) {
        onStep?.(
          slide.slideType === 'reminderKaraoke'
            ? 'جارٍ توليد التلاوة / التذكير الصوتي...'
            : 'جارٍ توليد السرد الصوتي للمشهد...'
        );
        voiceover.question = await generateTtsClip(
          combinedNarration,
          voiceName,
          'ai-scene.wav',
          narrativeStyle
        );
      }
      return {
        slide: { ...slide, voiceover },
      };
    }

    const spokenQ = getSlideSpokenQuestion(slide);
    if (spokenQ) {
      onStep?.('جارٍ توليد صوت السؤال...');
      voiceover.question = await generateTtsClip(
        spokenQ,
        voiceName,
        'ai-question.wav',
        consistentStyle
      );
    }

    if (mode === 'full') {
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
      const itemLabel =
        slide.slideType === 'clues'
          ? 'التلميح'
          : slide.slideType === 'versus' ||
              slide.slideType === 'wouldYouRather' ||
              slide.slideType === 'teamBattle'
            ? 'الطرف'
            : slide.slideType === 'silhouetteGuess'
              ? 'العنصر'
              : 'الخيار';
      for (let i = 0; i < optCount; i++) {
        const spokenOpt = getSlideSpokenOption(slide, i);
        if (!spokenOpt) continue;
        await pause(280);
        onStep?.(`جارٍ توليد صوت ${itemLabel} ${i + 1} من ${optCount}...`);
        voiceover.options[i] = await generateTtsClip(
          spokenOpt,
          voiceName,
          `ai-option-${i + 1}.wav`,
          consistentStyle
        );
      }
    }

    if (mode === 'questionAndAnswer' || mode === 'full') {
      const spokenAns = getSlideSpokenAnswer(slide);
      if (spokenAns) {
        await pause(280);
        onStep?.(secondaryVoiceName ? 'جارٍ توليد صوت الجواب (المعلق الثاني)...' : 'جارٍ توليد صوت الإجابة الصحيحة...');
        voiceover.answer = await generateTtsClip(
          spokenAns,
          narrator2Voice,
          'ai-answer.wav',
          secondaryVoiceName ? secondNarratorStyle : consistentStyle
        );
      }
      const spokenExp = getSlideSpokenExplanation(slide);
      if (spokenExp && secondaryVoiceName) {
        await pause(280);
        onStep?.('جارٍ توليد صوت المعلومة (المعلق الثاني)...');
        voiceover.explanation = await generateTtsClip(
          spokenExp,
          narrator2Voice,
          'ai-explanation.wav',
          secondNarratorStyle
        );
      }
    }

    return {
      slide: { ...slide, voiceover },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذر إكمال توليد الصوت.';
    const quotaExhausted = err instanceof AiApiError ? err.quotaExhausted : false;
    return {
      slide: { ...slide, voiceover },
      warning: message,
      quotaExhausted,
    };
  }
}

export interface GeneratedStoryPayload {
  storyTitle: string;
  endMoralTitle: string;
  endMoralSubtitle: string;
  scenes: StoryScene[];
}

export interface GenerateStoryRequest {
  topic: string;
  tone: string;
  sceneCount: number;
  characters: Array<{ id: string; name: string; roleTitle?: string }>;
  locations: Array<{ id: string; label: string; subtitle?: string }>;
}

function normalizeStoryPayloadFromAi(
  raw: Record<string, unknown>,
  req: GenerateStoryRequest
): GeneratedStoryPayload {
  const charIds = req.characters.map((c) => c.id);
  const locIds = req.locations.map((l) => l.id);
  const validMotions = ['zoomIn', 'zoomOut', 'panLeft', 'panRight', 'breathing'] as const;
  const validAtmospheres = ['none', 'goldenDust', 'starlight', 'lanternGlow', 'rain'] as const;
  const validPositions = ['left', 'center', 'right'] as const;
  const validExpressions = ['calm', 'happy', 'serious', 'surprised'] as const;
  const validTransitions = ['fade', 'zoomFade', 'wipeGold'] as const;

  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  if (rawScenes.length === 0) {
    throw new AiApiError('لم يتمكن الذكاء الاصطناعي من إنشاء مشاهد صالحة للقصة.', 502);
  }

  const stamp = Date.now();
  const scenes: StoryScene[] = rawScenes.slice(0, 6).map((scRaw, sIdx) => {
    const sc = (scRaw && typeof scRaw === 'object' ? scRaw : {}) as Record<string, unknown>;
    const rawLoc = typeof sc.locationId === 'string' ? sc.locationId.trim() : '';
    const locationId = locIds.includes(rawLoc) ? rawLoc : locIds[sIdx % locIds.length];

    const rawCharIds = Array.isArray(sc.characterIds)
      ? sc.characterIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => charIds.includes(id))
      : [];

    const rawLines = Array.isArray(sc.lines) ? sc.lines : [];
    const lines = rawLines
      .map((lnRaw, lIdx) => {
        const ln = (lnRaw && typeof lnRaw === 'object' ? lnRaw : {}) as Record<string, unknown>;
        const text = typeof ln.text === 'string' ? ln.text.trim() : '';
        if (!text) return null;
        const spRaw = typeof ln.speakerId === 'string' ? ln.speakerId.trim() : '';
        const speakerId = charIds.includes(spRaw)
          ? spRaw
          : rawCharIds[lIdx % Math.max(1, rawCharIds.length)] ?? charIds[0];
        const posRaw = typeof ln.position === 'string' ? ln.position.trim() : '';
        const position = (validPositions as readonly string[]).includes(posRaw)
          ? (posRaw as 'left' | 'center' | 'right')
          : validPositions[lIdx % 3];
        const expRaw = typeof ln.expression === 'string' ? ln.expression.trim() : '';
        const expression = (validExpressions as readonly string[]).includes(expRaw)
          ? (expRaw as 'calm' | 'happy' | 'serious' | 'surprised')
          : 'calm';

        return {
          id: `ai-line-${stamp}-${sIdx}-${lIdx}`,
          speakerId,
          position,
          expression,
          text,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (lines.length === 0) {
      lines.push({
        id: `ai-line-${stamp}-${sIdx}-0`,
        speakerId: charIds[0],
        position: 'center',
        expression: 'calm',
        text: req.topic.trim(),
      });
    }

    const castSet = new Set(rawCharIds);
    for (const ln of lines) {
      if (castSet.size < 3) castSet.add(ln.speakerId);
    }
    const finalCast = Array.from(castSet).slice(0, 3);

    const motRaw = typeof sc.cameraMotion === 'string' ? sc.cameraMotion.trim() : '';
    const atmRaw = typeof sc.atmosphere === 'string' ? sc.atmosphere.trim() : '';

    return {
      id: `ai-scene-${stamp}-${sIdx}`,
      title:
        typeof sc.title === 'string' && sc.title.trim()
          ? sc.title.trim()
          : `المشهد ${sIdx + 1}`,
      locationId,
      cameraMotion: (validMotions as readonly string[]).includes(motRaw)
        ? (motRaw as StoryScene['cameraMotion'])
        : validMotions[sIdx % validMotions.length],
      atmosphere: (validAtmospheres as readonly string[]).includes(atmRaw)
        ? (atmRaw as StoryScene['atmosphere'])
        : 'goldenDust',
      sceneBannerText:
        typeof sc.sceneBannerText === 'string' && sc.sceneBannerText.trim()
          ? sc.sceneBannerText.trim()
          : typeof sc.title === 'string' && sc.title.trim()
            ? sc.title.trim()
            : `المشهد ${sIdx + 1}`,
      characterIds: finalCast.length > 0 ? finalCast : [charIds[0]],
      transition: validTransitions[sIdx % validTransitions.length],
      lines,
    };
  });

  return {
    storyTitle:
      typeof raw.storyTitle === 'string' && raw.storyTitle.trim()
        ? raw.storyTitle.trim()
        : req.topic.trim().slice(0, 60),
    endMoralTitle:
      typeof raw.endMoralTitle === 'string' && raw.endMoralTitle.trim()
        ? raw.endMoralTitle.trim()
        : 'الأمانةُ والصدقُ يرفعانِ صاحبهما في الدنيا والآخرة',
    endMoralSubtitle:
      typeof raw.endMoralSubtitle === 'string' && raw.endMoralSubtitle.trim()
        ? raw.endMoralSubtitle.trim()
        : 'شاركنا رأيك في التعليقات واشترك لمزيد من القصص الهادفة',
    scenes,
  };
}

export async function generateStoryWithAi(
  req: GenerateStoryRequest
): Promise<GeneratedStoryPayload> {
  const cleanTopic = req.topic.trim();
  if (!cleanTopic) {
    throw new AiApiError('يرجى كتابة موضوع القصة أو الحوار أولاً.', 400);
  }
  const safeCount = Math.max(2, Math.min(6, Math.round(Number(req.sceneCount) || 3)));

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const promptText = `الموضوع المطلوب تحويله إلى قصة مصورة متحركة متعددة الشخصيات: "${cleanTopic}"
الأسلوب الدرامي المطلوب: ${req.tone || 'قصة إسلامية هادفة'}
عدد المشاهد المطلوبة: ${safeCount} مشاهد

الشخصيات المتاحة (استخدم فقط المعرّفات التالية في characterIds و speakerId):
${req.characters.map((c) => `- id: "${c.id}" | الاسم: ${c.name} (${c.roleTitle || 'شخصية'})`).join('\n')}

الأماكن المتاحة (استخدم فقط المعرّفات التالية في locationId):
${req.locations.map((l) => `- id: "${l.id}" | المكان: ${l.label}${l.subtitle ? ` (${l.subtitle})` : ''}`).join('\n')}

قواعد التأليف الإلزامية:
1. ممنوع وضع أي أسئلة مسابقات أو خيارات؛ هذا فيديو سينمائي قصصي حواري بالكامل.
2. قسّم القصة إلى ${safeCount} مشاهد مترابطة، وفي كل مشهد 2-3 أسطر حوار عربية فصحى مؤثرة ومختصرة.
3. أرجع JSON Object يحتوي: storyTitle, endMoralTitle, endMoralSubtitle, scenes.`;

      const storySysInst =
        'أنت مخرج وكاتب سيناريو محترف لأفلام الشورتس القصصية الإسلامية والتربوية 3D. تكتب حوارات عربية مؤثرة ومركزة.';

      let parsed: Record<string, unknown> | null = null;
      let geminiErr: unknown = null;

      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        try {
          const response = await runApkGeminiWithRotation(async (apiKey) => {
            const ai = new GoogleGenAI({ apiKey });
            return ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: promptText,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction: storySysInst,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    storyTitle: { type: Type.STRING },
                    endMoralTitle: { type: Type.STRING },
                    endMoralSubtitle: { type: Type.STRING },
                    scenes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          locationId: { type: Type.STRING },
                          cameraMotion: { type: Type.STRING },
                          atmosphere: { type: Type.STRING },
                          sceneBannerText: { type: Type.STRING },
                          characterIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                          lines: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                speakerId: { type: Type.STRING },
                                position: { type: Type.STRING },
                                expression: { type: Type.STRING },
                                text: { type: Type.STRING },
                              },
                              required: ['speakerId', 'position', 'expression', 'text'],
                            },
                          },
                        },
                        required: ['title', 'locationId', 'characterIds', 'lines'],
                      },
                    },
                  },
                  required: ['storyTitle', 'endMoralTitle', 'endMoralSubtitle', 'scenes'],
                },
              },
            });
          });
          parsed = extractClientJsonPayload(response.text ?? '{}') as Record<string, unknown>;
        } catch (err) {
          geminiErr = err;
        }
      }

      if (!parsed && (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0)) {
        parsed = (await runApkExternalJsonFallback(storySysInst, promptText)) as Record<
          string,
          unknown
        >;
      } else if (!parsed && geminiErr) {
        throw geminiErr;
      }

      return normalizeStoryPayloadFromAi(parsed ?? {}, req);
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-story', {
    topic: cleanTopic,
    tone: req.tone,
    sceneCount: safeCount,
    characters: req.characters,
    locations: req.locations,
  });

  const data = await parseJsonSafe<
    Partial<GeneratedStoryPayload> & { error?: string; quotaExhausted?: boolean }
  >(res);
  if (!res.ok || !Array.isArray(data.scenes)) {
    throw new AiApiError(
      data.error || 'تعذر توليد سيناريو القصة من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }
  return normalizeStoryPayloadFromAi(data as Record<string, unknown>, req);
}

export interface YoutubePublishKit {
  title: string;
  titleVariants?: Array<{ angle: string; title: string }>;
  description: string;
  hashtags: string[];
  tags: string[];
  pinnedComment: string;
}

export async function generateYoutubePublishKit(
  slides: QuestionSlide[],
  aspectRatio: '9:16' | '16:9' | '1:1',
  hookText?: string,
  mode: 'quiz' | 'story' = 'quiz'
): Promise<YoutubePublishKit> {
  const validSlides = slides.filter((s) => (s.question || '').trim().length > 0).slice(0, 15);
  if (validSlides.length === 0) {
    throw new AiApiError('لا توجد محتويات صالحة لتوليد بيانات النشر.', 400);
  }

  const isStoryKit = mode === 'story' || validSlides.every((s) => s.slideType === 'storyScene');

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const isShorts = aspectRatio !== '16:9';
      const summaryLines = validSlides
        .map((q, i) => {
          const opts = (q.options || []).filter(Boolean).join(' / ');
          return `${i + 1}) ${q.question.trim()}${opts ? ` [${opts}]` : ''}`;
        })
        .join('\n');

      const promptText = isStoryKit
        ? `لدينا فيديو قصة وحوار سينمائي 3D هادف باللغة العربية بصيغة ${isShorts ? 'YouTube Shorts (عمودي 9:16)' : 'YouTube أفقي (16:9)'}.
${hookText?.trim() ? `عنوان القصة: ${hookText.trim()}\n` : ''}مشاهد وحوارات القصة:
${summaryLines}

المطلوب إنشاء حزمة نشر احترافية باللغة العربية تزيد نسبة النقر والتعليقات على يوتيوب، بصيغة JSON فقط تحتوي الحقول التالية:
- title: عنوان درامي مشوق (أقل من 55 حرفاً${isShorts ? '، مع إضافة #Shorts في نهايته' : ''})
- titleVariants: مصفوفة من 3 عناوين متنافسة بأساليب فيروسية مختلفة (الأول بأسلوب "تشويق"، الثاني بأسلوب "عبرة"، الثالث بأسلوب "حوار مفاجئ")، كل كائن يحتوي { angle, title } وكل عنوان أقل من 55 حرفاً${isShorts ? ' مع #Shorts' : ''}
- description: وصف متكامل وجذاب يوضح قيمة القصة ويدعو للاشتراك، مع الهاشتاغات المناسبة في نهايته
- hashtags: مصفوفة من 5 إلى 8 هاشتاغات تبدأ بـ #
- tags: مصفوفة من 8 إلى 12 كلمة مفتاحية بدون علامة #
- pinnedComment: تعليق تفاعلي يدعو المشاهد لمشاركة العبرة أو رأيه في القصة`
        : `لدينا فيديو مسابقة أسئلة باللغة العربية بصيغة ${isShorts ? 'YouTube Shorts (عمودي 9:16)' : 'YouTube أفقي (16:9)'}.
${hookText?.trim() ? `عبارة البداية (Hook): ${hookText.trim()}\n` : ''}الأسئلة الموجودة في الفيديو:
${summaryLines}

المطلوب إنشاء حزمة نشر احترافية باللغة العربية تزيد نسبة النقر والتعليقات على يوتيوب، بصيغة JSON فقط تحتوي الحقول التالية:
- title: عنوان جذاب ومشوق (أقل من 55 حرفاً${isShorts ? '، مع إضافة #Shorts في نهايته' : ''})
- titleVariants: مصفوفة من 3 عناوين متنافسة بأساليب فيروسية مختلفة (الأول بأسلوب "تحدي 1%"، الثاني بأسلوب "فضول"، الثالث بأسلوب "اختبار ذكاء/سرعة")، كل كائن يحتوي { angle, title } وكل عنوان أقل من 55 حرفاً${isShorts ? ' مع #Shorts' : ''}
- description: وصف متكامل وجذاب للجمهور يوضح التحدي ويدعو للاشتراك والتفاعل، مع تضمين الهاشتاغات المناسبة في نهايته
- hashtags: مصفوفة من 5 إلى 8 هاشتاغات عربية وإنجليزية مناسبة تبدأ بـ #
- tags: مصفوفة من 8 إلى 12 كلمة مفتاحية قوية للبحث في يوتيوب بدون علامة #
- pinnedComment: تعليق تفاعلي قصير وممتع جاهز للتثبيت تحت الفيديو يدفع المشاهدين لكتابة نتيجتهم في التعليقات`;

      const kitSystemInstruction = isStoryKit
        ? 'أنت خبير سيو يوتيوب لقنوات القصص والحكايات الدينية والتربوية العربية.'
        : 'أنت خبير سيو يوتيوب وصناعة محتوى شورتس المسابقات باللغة العربية. اكتب عناوين عالية النقر بدون حشو، وأوصافاً طبيعية، وتعليقات تفاعلية ذكية.';

      let parsed: Partial<YoutubePublishKit> | null = null;
      let geminiErr: unknown = null;

      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        try {
          const response = await runApkGeminiWithRotation(async (apiKey) => {
            const ai = new GoogleGenAI({ apiKey });
            try {
              return await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: promptText,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  systemInstruction: kitSystemInstruction,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      titleVariants: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            angle: { type: Type.STRING },
                            title: { type: Type.STRING },
                          },
                          required: ['angle', 'title'],
                        },
                      },
                      description: { type: Type.STRING },
                      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      pinnedComment: { type: Type.STRING },
                    },
                    required: ['title', 'titleVariants', 'description', 'hashtags', 'tags', 'pinnedComment'],
                  },
                },
              });
            } catch {
              return ai.models.generateContent({
                model: 'gemini-3.5-flash-lite',
                contents: promptText,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                  systemInstruction: kitSystemInstruction,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      titleVariants: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            angle: { type: Type.STRING },
                            title: { type: Type.STRING },
                          },
                          required: ['angle', 'title'],
                        },
                      },
                      description: { type: Type.STRING },
                      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      pinnedComment: { type: Type.STRING },
                    },
                    required: ['title', 'titleVariants', 'description', 'hashtags', 'tags', 'pinnedComment'],
                  },
                },
              });
            }
          });
          parsed = extractClientJsonPayload(response.text ?? '{}') as Partial<YoutubePublishKit>;
        } catch (err) {
          geminiErr = err;
        }
      }

      if (!parsed || (!parsed.title && !parsed.description)) {
        if (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0) {
          parsed = (await runApkExternalJsonFallback(
            kitSystemInstruction,
            `${promptText}\n\nأرجع JSON Object صالح فقط بالحقول: title, titleVariants, description, hashtags, tags, pinnedComment.`
          )) as Partial<YoutubePublishKit>;
        } else if (geminiErr) {
          throw geminiErr;
        } else {
          parsed = {};
        }
      }
      const hashtags = Array.isArray(parsed.hashtags)
        ? parsed.hashtags
            .map((h) => String(h).trim())
            .filter(Boolean)
            .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '_')}`))
            .slice(0, 10)
        : [];
      const tags = Array.isArray(parsed.tags)
        ? parsed.tags
            .map((t) => String(t).replace(/^#/, '').trim())
            .filter(Boolean)
            .slice(0, 15)
        : [];
      const titleVariants = Array.isArray(parsed.titleVariants)
        ? parsed.titleVariants
            .map((v) => ({
              angle: String(v?.angle ?? '').trim().slice(0, 24) || 'عنوان مقترح',
              title: String(v?.title ?? '').trim().slice(0, 100),
            }))
            .filter((v) => v.title.length > 0)
            .slice(0, 3)
        : [];

      return {
        title: (
          parsed.title ||
          (isStoryKit ? 'قصة قصيرة مؤثرة ستغير نظرتك! #Shorts' : 'اختبر ذكاءك في هذا التحدي! #Shorts')
        )
          .trim()
          .slice(0, 100),
        titleVariants,
        description: (parsed.description || '').trim(),
        hashtags,
        tags,
        pinnedComment: (
          parsed.pinnedComment ||
          (isStoryKit
            ? 'ما أكثر مشهد أعجبك في هذه القصة؟ شاركنا رأيك في التعليقات 👇'
            : 'كم إجابة صحيحة جبت؟ اكتب نتيجتك في التعليقات 👇')
        ).trim(),
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-publish-kit', {
    questions: validSlides.map((s) => ({
      question: s.question,
      options: s.options,
      correctIndex: s.correctIndex,
      explanationText: s.explanationText,
    })),
    aspectRatio,
    hookText,
    mode: isStoryKit ? 'story' : 'quiz',
  });

  const data = await parseJsonSafe<Partial<YoutubePublishKit> & { error?: string; quotaExhausted?: boolean }>(res);
  if (!res.ok || !data.title) {
    throw new AiApiError(
      data.error || 'تعذر توليد حزمة النشر من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }

  return {
    title: data.title,
    titleVariants: Array.isArray(data.titleVariants) ? data.titleVariants.slice(0, 3) : [],
    description: data.description || '',
    hashtags: Array.isArray(data.hashtags) ? data.hashtags : [],
    tags: Array.isArray(data.tags) ? data.tags : [],
    pinnedComment: data.pinnedComment || '',
  };
}

export async function translateVideoProject(
  project: QuizProject,
  targetLang: TranslationLanguageCode
): Promise<TranslatedVideoProjectPayload> {
  const langMeta =
    TRANSLATABLE_VIDEO_LANGUAGES.find((l) => l.code === targetLang) ||
    TRANSLATABLE_VIDEO_LANGUAGES[0];

  const payload = {
    targetLang,
    projectName: project.name,
    templateTexts: {
      introHookText: project.template.introHookText || '',
      introHookBadge: project.template.introHookBadge || '',
      introBumperSubtitle: project.template.introBumperSubtitle || '',
      endCardText: project.template.endCardText || '',
      endCtaText: project.template.endCtaText || '',
      endCommentPollText: project.template.endCommentPollText || '',
      scoreBoardLabel: project.template.scoreBoardLabel || '',
    },
    slides: project.slides.slice(0, 20).map((s) => ({
      badgeText: s.badgeText || '',
      question: s.question || '',
      options: [...s.options],
      explanationText: s.explanationText || '',
    })),
  };

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const promptText = `You are a native YouTube Shorts quiz localization director.
Translate and naturally adapt the following JSON quiz video payload into fluent, punchy ${langMeta.ttsPromptLanguage} suitable for fast-paced short-form video viewers.
Keep the exact same ${payload.slides.length} slides and 4-item options order. Keep math ($...$), emojis, and numbers intact.

Input JSON:
${JSON.stringify({
  projectName: payload.projectName,
  ...payload.templateTexts,
  slides: payload.slides,
})}`;
      const sysInst = `Translate quiz video copy into natural ${langMeta.ttsPromptLanguage}. Return valid JSON only.`;

      let parsed: Partial<TranslatedVideoProjectPayload> | null = null;
      let geminiErr: unknown = null;

      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        try {
          const response = await runApkGeminiWithRotation(async (apiKey) => {
            const ai = new GoogleGenAI({ apiKey });
            try {
              return await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: promptText,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  systemInstruction: sysInst,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      projectName: { type: Type.STRING },
                      introHookText: { type: Type.STRING },
                      introHookBadge: { type: Type.STRING },
                      introBumperSubtitle: { type: Type.STRING },
                      endCardText: { type: Type.STRING },
                      endCtaText: { type: Type.STRING },
                      endCommentPollText: { type: Type.STRING },
                      scoreBoardLabel: { type: Type.STRING },
                      slides: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            badgeText: { type: Type.STRING },
                            question: { type: Type.STRING },
                            options: { type: Type.ARRAY, items: { type: Type.STRING } },
                            explanationText: { type: Type.STRING },
                          },
                          required: ['question', 'options'],
                        },
                      },
                    },
                    required: ['slides'],
                  },
                },
              });
            } catch {
              return ai.models.generateContent({
                model: 'gemini-3.5-flash-lite',
                contents: promptText,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                  systemInstruction: sysInst,
                  responseMimeType: 'application/json',
                },
              });
            }
          });
          parsed = extractClientJsonPayload(
            response.text ?? '{}'
          ) as Partial<TranslatedVideoProjectPayload>;
        } catch (err) {
          geminiErr = err;
        }
      }

      if (!parsed || !Array.isArray(parsed.slides) || parsed.slides.length === 0) {
        if (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0) {
          parsed = (await runApkExternalJsonFallback(
            sysInst,
            `${promptText}\n\nReturn valid JSON object only.`
          )) as Partial<TranslatedVideoProjectPayload>;
        } else if (geminiErr) {
          throw geminiErr;
        }
      }

      if (!parsed || !Array.isArray(parsed.slides) || parsed.slides.length === 0) {
        throw new AiApiError('لم يتم إرجاع ترجمة صالحة للشرائح.', 502);
      }

      return {
        projectName: parsed.projectName,
        introHookText: parsed.introHookText,
        introHookBadge: parsed.introHookBadge,
        introBumperSubtitle: parsed.introBumperSubtitle,
        endCardText: parsed.endCardText,
        endCtaText: parsed.endCtaText,
        endCommentPollText: parsed.endCommentPollText,
        scoreBoardLabel: parsed.scoreBoardLabel,
        slides: parsed.slides,
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/translate-project', payload);
  const data = await parseJsonSafe<
    Partial<TranslatedVideoProjectPayload> & { error?: string; quotaExhausted?: boolean }
  >(res);

  if (!res.ok || !Array.isArray(data.slides) || data.slides.length === 0) {
    throw new AiApiError(
      data.error || 'تعذر ترجمة المشروع عبر الذكاء الاصطناعي.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }

  return {
    projectName: data.projectName,
    introHookText: data.introHookText,
    introHookBadge: data.introHookBadge,
    introBumperSubtitle: data.introBumperSubtitle,
    endCardText: data.endCardText,
    endCtaText: data.endCtaText,
    endCommentPollText: data.endCommentPollText,
    scoreBoardLabel: data.scoreBoardLabel,
    slides: data.slides,
  };
}

function sanitizeClientSvg(rawSvg: string): string {
  const cleaned = String(rawSvg || '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
    .trim();
  const match = cleaned.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return '';
  let svg = match[0];
  if (!/viewBox=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg viewBox="0 0 600 450"');
  }
  if (!/xmlns=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

async function rasterizeSvgToPngDataUrl(
  svgString: string,
  width = 600,
  height = 450
): Promise<string> {
  const safeSvg = sanitizeClientSvg(svgString);
  if (!safeSvg) {
    throw new Error('صيغة الرسم التوضيحي غير صالحة.');
  }
  if (typeof document === 'undefined') {
    throw new Error('تعذر تحويل الرسم إلى صورة في هذه البيئة.');
  }

  const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('تعذر تحميل الرسم لتحويله لصورة PNG.'));
      image.src = blobUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('تعذر تهيئة لوحة الرسم.');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function generateSlidePuzzleIllustration(
  question: string,
  categoryLabel?: string,
  hint?: string
): Promise<{ dataUrl: string; imageName: string }> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    throw new AiApiError('اكتب نص السؤال أولاً قبل توليد صورة اللغز.', 400);
  }

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const sys =
        'You are an expert flat-vector geometric illustrator. Output valid JSON with a clean, colorful, recognizable <svg viewBox="0 0 600 450" xmlns="http://www.w3.org/2000/svg"> illustration representing the quiz subject without revealing the answer as written text.';
      const prompt = `Quiz Question (Arabic): ${cleanQuestion}
${categoryLabel ? `Category: ${categoryLabel}\n` : ''}${hint ? `Visual clue hint: ${hint}\n` : ''}
Create a vivid high-contrast vector illustration SVG (viewBox="0 0 600 450") for a blurred mystery quiz card.
NEVER include <text> or <tspan> or written words/numbers inside the SVG.
Return JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`;

      let parsed: { svg?: string; title?: string } | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const response = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          try {
            return await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: prompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction: sys,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    svg: { type: Type.STRING },
                    title: { type: Type.STRING },
                  },
                  required: ['svg', 'title'],
                },
              },
            });
          } catch {
            return ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: prompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                systemInstruction: sys,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    svg: { type: Type.STRING },
                    title: { type: Type.STRING },
                  },
                  required: ['svg', 'title'],
                },
              },
            });
          }
        });
        parsed = extractClientJsonPayload(response.text ?? '{}') as { svg?: string; title?: string };
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as { svg?: string; title?: string };
      }
      const pngDataUrl = await rasterizeSvgToPngDataUrl(parsed?.svg || '', 600, 450);
      return {
        dataUrl: pngDataUrl,
        imageName: `${(parsed?.title || 'لغز بالذكاء').trim()}.png`,
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-puzzle-svg', {
    question: cleanQuestion,
    categoryLabel,
    hint,
  });

  const data = await parseJsonSafe<{
    svg?: string;
    title?: string;
    error?: string;
    quotaExhausted?: boolean;
  }>(res);

  if (!res.ok || !data.svg) {
    throw new AiApiError(
      data.error || 'تعذر توليد صورة اللغز من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }

  const pngDataUrl = await rasterizeSvgToPngDataUrl(data.svg, 600, 450);
  return {
    dataUrl: pngDataUrl,
    imageName: `${(data.title || 'صورة لغز بالذكاء').trim()}.png`,
  };
}

export async function generateAiSceneSvg(
  question: string,
  mode: 'documentary' | 'spotDiff' | 'silhouette' = 'documentary',
  categoryLabel?: string,
  hint?: string
): Promise<{ dataUrl: string; imageName: string }> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    throw new AiApiError('اكتب نص المشهد أو السؤال أولاً قبل توليد الرسم.', 400);
  }

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const sys =
        mode === 'spotDiff'
          ? 'You are a flat-vector puzzle illustrator. Output valid JSON with a crisp <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> split-scene (left vs right at x=480) where one subtle visual element matches the requested difference.'
          : mode === 'silhouette'
            ? 'You are an iconic flat-vector silhouette illustrator. Output valid JSON with a centered colorful vector object <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> on a 100% transparent background (NO full-canvas background rectangle).'
            : 'You are an editorial documentary storyboard vector illustrator. Output valid JSON with a cinematic widescreen <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> illustration without any text spoilers.';
      const prompt =
        mode === 'spotDiff'
          ? `Spot-the-Difference Challenge (Arabic): ${cleanQuestion}\n${hint ? `Visual difference hint: ${hint}\n` : ''}Create a split-panel 960x540 SVG without any <text> elements. Return JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`
          : mode === 'silhouette'
            ? `Silhouette Mystery Subject: ${cleanQuestion}\n${hint ? `Clue: ${hint}\n` : ''}Draw ONLY this single recognizable iconic subject centered (x:240..720, y:60..480) on a 100% TRANSPARENT background (NO background <rect>) without any <text> elements. Return JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`
            : `Documentary Scene (Arabic): ${cleanQuestion}\n${categoryLabel ? `Category: ${categoryLabel}\n` : ''}${hint ? `Scene key detail: ${hint}\n` : ''}Create a dramatic 960x540 vector scene SVG without any <text> elements. Return JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`;

      let parsed: { svg?: string; title?: string } | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const response = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          try {
            return await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: prompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction: sys,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    svg: { type: Type.STRING },
                    title: { type: Type.STRING },
                  },
                  required: ['svg', 'title'],
                },
              },
            });
          } catch {
            return ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: prompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                systemInstruction: sys,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    svg: { type: Type.STRING },
                    title: { type: Type.STRING },
                  },
                  required: ['svg', 'title'],
                },
              },
            });
          }
        });
        parsed = extractClientJsonPayload(response.text ?? '{}') as { svg?: string; title?: string };
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as { svg?: string; title?: string };
      }
      const pngDataUrl = await rasterizeSvgToPngDataUrl(parsed?.svg || '', 960, 540);
      return {
        dataUrl: pngDataUrl,
        imageName: `${(parsed?.title || (mode === 'spotDiff' ? 'تحدي أوجد الفرق' : mode === 'silhouette' ? 'ظل لغز غامض' : 'مشهد وثائقي')).trim()}.png`,
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-scene-svg', {
    question: cleanQuestion,
    mode,
    categoryLabel,
    hint,
  });

  const data = await parseJsonSafe<{
    svg?: string;
    title?: string;
    error?: string;
    quotaExhausted?: boolean;
  }>(res);

  if (!res.ok || !data.svg) {
    throw new AiApiError(
      data.error || 'تعذر توليد رسم المشهد من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }

  const pngDataUrl = await rasterizeSvgToPngDataUrl(data.svg, 960, 540);
  return {
    dataUrl: pngDataUrl,
    imageName: `${(data.title || (mode === 'spotDiff' ? 'تحدي أوجد الفرق' : mode === 'silhouette' ? 'ظل لغز غامض' : 'مشهد وثائقي')).trim()}.png`,
  };
}

export interface PreparedTtsFieldsResult {
  spokenQuestion: string;
  spokenOptions: [string, string, string, string];
  spokenAnswer: string;
}

export async function prepareArabicTtsFields(params: {
  question?: string;
  options?: string[];
  answer?: string;
}): Promise<PreparedTtsFieldsResult> {
  const cleanQ = (params.question ?? '').trim();
  const cleanOpts = [0, 1, 2, 3].map((i) => (params.options?.[i] ?? '').trim());
  const cleanAns = (params.answer ?? '').trim();

  const localFallback: PreparedTtsFieldsResult = {
    spokenQuestion: cleanQ ? prepareArabicSpokenText(cleanQ) : '',
    spokenOptions: [
      cleanOpts[0] ? prepareArabicSpokenText(cleanOpts[0]) : '',
      cleanOpts[1] ? prepareArabicSpokenText(cleanOpts[1]) : '',
      cleanOpts[2] ? prepareArabicSpokenText(cleanOpts[2]) : '',
      cleanOpts[3] ? prepareArabicSpokenText(cleanOpts[3]) : '',
    ],
    spokenAnswer: cleanAns ? prepareArabicSpokenText(cleanAns) : '',
  };

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const sys =
        'أنت مدقق لغوي متخصص في ضبط النطق العربي الفصيح (التشكيل الصوتي الصحيح فقط) لمحركات TTS دون تغيير أي كلمة أو معنى.';
      const prompt = `اضبط التشكيل الصوتي للنصوص التالية للنطق العربي الواضح:
السؤال: ${cleanQ || '(فارغ)'}
الخيارات: ${JSON.stringify(cleanOpts)}
الإجابة: ${cleanAns || '(فارغ)'}
أرجع JSON: {"spokenQuestion":"...","spokenOptions":["...","...","...","..."],"spokenAnswer":"..."}`;

      let parsed: Partial<PreparedTtsFieldsResult> | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const res = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          return ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
              temperature: 0.15,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              systemInstruction: sys,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  spokenQuestion: { type: Type.STRING },
                  spokenOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  spokenAnswer: { type: Type.STRING },
                },
                required: ['spokenQuestion', 'spokenOptions', 'spokenAnswer'],
              },
            },
          });
        });
        parsed = extractClientJsonPayload(res.text ?? '{}') as Partial<PreparedTtsFieldsResult>;
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as Partial<PreparedTtsFieldsResult>;
      }
      return {
        spokenQuestion: cleanQ
          ? prepareArabicSpokenText(String(parsed?.spokenQuestion || cleanQ))
          : '',
        spokenOptions: [0, 1, 2, 3].map((i) =>
          cleanOpts[i]
            ? prepareArabicSpokenText(String(parsed?.spokenOptions?.[i] || cleanOpts[i]))
            : ''
        ) as [string, string, string, string],
        spokenAnswer: cleanAns
          ? prepareArabicSpokenText(String(parsed?.spokenAnswer || cleanAns))
          : '',
      };
    } catch {
      return localFallback;
    }
  }

  try {
    const res = await fetchAi('/api/ai/prepare-tts-text', {
      question: cleanQ,
      options: cleanOpts,
      answer: cleanAns,
    });
    const data = await parseJsonSafe<Partial<PreparedTtsFieldsResult> & { error?: string }>(res);
    if (!res.ok) return localFallback;
    return {
      spokenQuestion: cleanQ
        ? prepareArabicSpokenText(String(data.spokenQuestion || cleanQ))
        : '',
      spokenOptions: [0, 1, 2, 3].map((i) =>
        cleanOpts[i] ? prepareArabicSpokenText(String(data.spokenOptions?.[i] || cleanOpts[i])) : ''
      ) as [string, string, string, string],
      spokenAnswer: cleanAns
        ? prepareArabicSpokenText(String(data.spokenAnswer || cleanAns))
        : '',
    };
  } catch {
    return localFallback;
  }
}

export interface VerifiedEvidenceResult {
  fact: string;
  source: string;
  confident: boolean;
  suggestedDuration: number;
}

export async function generateVerifiedEvidence(params: {
  question: string;
  correctAnswer: string;
  category?: QuizCategory;
}): Promise<VerifiedEvidenceResult> {
  const cleanQ = params.question.trim();
  const cleanAns = params.correctAnswer.trim();
  if (!cleanQ || !cleanAns) {
    throw new AiApiError('اكتب نص السؤال والإجابة الصحيحة أولاً.', 400);
  }
  const catMeta = getCategoryMeta(params.category ?? 'general');

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const sys =
        'أنت باحث علمي وتاريخي وشرعي دقيق. اكتب بطاقة دليل ومعلومة موثقة مختصرة (<16 كلمة). لا تختلق أبداً أي آية أو حديث أو مصدر غير مؤكد 100%؛ عند عدم اليقين اترك source فارغاً واجعل confident: false.';
      const prompt = `التصنيف: ${catMeta.label}\nالسؤال: ${cleanQ}\nالإجابة: ${cleanAns}\nJSON: {"fact":"...","source":"...","confident":true,"suggestedDuration":4}`;

      let parsed: Partial<VerifiedEvidenceResult> | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const res = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          return ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
              temperature: 0.25,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: sys,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  fact: { type: Type.STRING },
                  source: { type: Type.STRING },
                  confident: { type: Type.BOOLEAN },
                  suggestedDuration: { type: Type.NUMBER },
                },
                required: ['fact', 'source', 'confident'],
              },
            },
          });
        });
        parsed = extractClientJsonPayload(res.text ?? '{}') as Partial<VerifiedEvidenceResult>;
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as Partial<VerifiedEvidenceResult>;
      }
      const confident = parsed?.confident !== false;
      return {
        fact: String(parsed?.fact || '').trim(),
        source: confident ? String(parsed?.source || '').trim() : '',
        confident,
        suggestedDuration: Math.max(2, Math.min(10, Math.round(Number(parsed?.suggestedDuration) || 4))),
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-evidence', {
    question: cleanQ,
    correctAnswer: cleanAns,
    categoryLabel: catMeta.label,
  });
  const data = await parseJsonSafe<Partial<VerifiedEvidenceResult> & { error?: string; quotaExhausted?: boolean }>(
    res
  );
  if (!res.ok) {
    throw new AiApiError(
      data.error || 'تعذر توليد بطاقة الدليل والمعلومة.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }
  const confident = data.confident !== false;
  return {
    fact: String(data.fact || '').trim(),
    source: confident ? String(data.source || '').trim() : '',
    confident,
    suggestedDuration: Math.max(2, Math.min(10, Math.round(Number(data.suggestedDuration) || 4))),
  };
}

export interface AiViralHooksResult {
  hooks: string[];
  loopBridge: string;
}

export async function generateAiViralHooks(params: {
  questions?: Array<{ question?: string }>;
  topic?: string;
}): Promise<AiViralHooksResult> {
  const cleanTopic = (params.topic || '').trim().slice(0, 140);
  const validQuestions = Array.isArray(params.questions)
    ? params.questions
        .map((q) => String(q?.question ?? '').trim())
        .filter(Boolean)
        .slice(0, 8)
    : [];
  if (validQuestions.length === 0 && !cleanTopic) {
    throw new AiApiError('أضف سؤالاً واحداً على الأقل لتوليد هوكات ذكية.', 400);
  }

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const contextLines =
        validQuestions.length > 0
          ? validQuestions.map((q, idx) => `${idx + 1}) ${q}`).join('\n')
          : `الموضوع: ${cleanTopic}`;
      const sys =
        'أنت خبير نمو فيديوهات YouTube Shorts وTikTok باللغة العربية. اكتب 3 هوكات مشوقة أقل من 9 كلمات وجملة ربط للحلقة أقل من 8 كلمات.';
      const prompt = `${contextLines}\nJSON: {"hooks":["...","...","..."],"loopBridge":"..."}`;
      let parsed: Partial<AiViralHooksResult> | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const res = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          return ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
              temperature: 0.9,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: sys,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  hooks: { type: Type.ARRAY, items: { type: Type.STRING } },
                  loopBridge: { type: Type.STRING },
                },
                required: ['hooks', 'loopBridge'],
              },
            },
          });
        });
        parsed = extractClientJsonPayload(res.text ?? '{}') as Partial<AiViralHooksResult>;
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as Partial<AiViralHooksResult>;
      }
      const hooks = Array.isArray(parsed?.hooks)
        ? parsed.hooks.map((h) => String(h ?? '').trim()).filter(Boolean).slice(0, 3)
        : [];
      if (hooks.length === 0) throw new Error('لم يتم إرجاع هوكات.');
      return {
        hooks,
        loopBridge:
          String(parsed?.loopBridge || '').trim() ||
          'بس لحظة.. لاحظت السر في السؤال الأول؟',
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-hooks', {
    questions: validQuestions.map((q) => ({ question: q })),
    topic: cleanTopic,
  });
  const data = await parseJsonSafe<Partial<AiViralHooksResult> & { error?: string; quotaExhausted?: boolean }>(
    res
  );
  if (!res.ok) {
    throw new AiApiError(
      data.error || 'تعذر توليد الهوكات الذكية.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }
  const hooks = Array.isArray(data.hooks)
    ? data.hooks.map((h) => String(h ?? '').trim()).filter(Boolean).slice(0, 3)
    : [];
  if (hooks.length === 0) {
    throw new AiApiError('لم يتم إرجاع هوكات صالحة.', 500);
  }
  return {
    hooks,
    loopBridge:
      String(data.loopBridge || '').trim() ||
      'بس لحظة.. لاحظت السر في السؤال الأول؟',
  };
}

export type SeriesPresetId =
  | 'seerah'
  | 'prophets'
  | 'sahaba'
  | 'friday'
  | 'history'
  | 'science'
  | 'custom';

export interface SeriesPresetOption {
  id: SeriesPresetId;
  label: string;
  description: string;
  defaultTopic: string;
  category: QuizCategory;
  recommendedThemeId?: string;
}

export const SERIES_PRESETS: SeriesPresetOption[] = [
  {
    id: 'seerah',
    label: 'السيرة النبوية',
    description: 'حلقات متسلسلة من المولد النبوي والبعثة والهجرة والغزوات.',
    defaultTopic: 'محطات مضيئة من السيرة النبوية الشريفة',
    category: 'islamic',
    recommendedThemeId: 'islamic-emerald',
  },
  {
    id: 'prophets',
    label: 'قصص الأنبياء',
    description: 'أسئلة تربوية وتاريخية عن معجزات الأنبياء ومواقفهم.',
    defaultTopic: 'روائع قصص الأنبياء ومعجزاتهم',
    category: 'islamic',
    recommendedThemeId: 'islamic-emerald',
  },
  {
    id: 'sahaba',
    label: 'الصحابة الكرام',
    description: 'سير ومناقب الصحابة ومواقفهم الخالدة في نصرة الحق.',
    defaultTopic: 'مواقف ومناقب الصحابة الكرام رضوان الله عليهم',
    category: 'islamic',
    recommendedThemeId: 'royal-gold',
  },
  {
    id: 'friday',
    label: 'مسابقات الجمعة',
    description: 'سلسلة مسابقات دينية وثقافية خفيفة ومحببة ليوم الجمعة.',
    defaultTopic: 'مسابقة الجمعة الثقافية والقرآنية المتنوعة',
    category: 'islamic',
    recommendedThemeId: 'islamic-emerald',
  },
  {
    id: 'history',
    label: 'سلاسل تاريخية',
    description: 'فتوحات وحضارات وشخصيات صنعت التاريخ الإسلامي والعالمي.',
    defaultTopic: 'منعطفات وحضارات خالدة في التاريخ',
    category: 'history',
    recommendedThemeId: 'historical-bronze',
  },
  {
    id: 'science',
    label: 'سلاسل علمية',
    description: 'الكون والفيزياء وعجائب الطبيعة والاختراعات الحديثة.',
    defaultTopic: 'أسرار الكون والعجائب العلمية المذهلة',
    category: 'science',
    recommendedThemeId: 'science-lab',
  },
  {
    id: 'custom',
    label: 'سلسلة عامة مخصصة',
    description: 'اختر موضوعك الخاص لبناء حلقات مترابطة ومرقمة فوراً.',
    defaultTopic: 'تحدي المعلومات الشامل',
    category: 'general',
    recommendedThemeId: 'cinematic-dark',
  },
];

export interface GeneratedSeriesEpisodePayload {
  episodeNumber: number;
  title: string;
  subtitle: string;
  cliffhangerText: string;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubePinnedComment: string;
  slides: QuestionSlide[];
}

export interface GeneratedSeriesResult {
  seriesTitle: string;
  episodes: GeneratedSeriesEpisodePayload[];
}

export async function generateConnectedQuizSeries(params: {
  presetId: SeriesPresetId;
  customTopic?: string;
  episodeCount: number;
  questionsPerEpisode: number;
  difficulty?: string;
  includeCliffhanger?: boolean;
  extraAvoidQuestions?: string[];
}): Promise<GeneratedSeriesResult> {
  const preset = SERIES_PRESETS.find((p) => p.id === params.presetId) ?? SERIES_PRESETS[6];
  const categoryMeta = getCategoryMeta(preset.category);
  const bankAvoid = await getAvoidQuestionsForCategory(preset.category, 40);
  const projectAvoid = await getAllSavedProjectQuestions();
  const mergedAvoid = Array.from(
    new Set(
      [
        ...getRecentAiQuestions(),
        ...(params.extraAvoidQuestions ?? []),
        ...bankAvoid,
        ...projectAvoid.map((p) => p.question),
      ]
        .map((q) => q.trim())
        .filter((q) => q.length >= 4)
    )
  ).slice(-60);

  const topic = (params.customTopic || preset.defaultTopic).trim();

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const epCount = Math.max(2, Math.min(25, Math.round(params.episodeCount || 4)));
      const qPerEp = Math.max(1, Math.min(15, Math.round(params.questionsPerEpisode || 3)));
      const sys =
        'أنت منتج سلاسل مسابقات عربية احترافية لقنوات يوتيوب شورتس. تلتزم بالدقة التاريخية والشرعية والعلمية ولا تختلق أبداً أي آية أو حديث أو مرجع غير مؤكد.';
      const prompt = `أنشئ سلسلة متكاملة بعنوان/موضوع "${topic}" (${preset.label}) تتكون من ${epCount} حلقات مرقمة، في كل حلقة ${qPerEp} أسئلة مختلفة (4 خيارات)، مستوى الصعوبة: ${params.difficulty || 'متوسط'}.
تجنب تكرار: ${mergedAvoid.slice(0, 25).join(' | ')}
أرجع JSON: {"seriesTitle":"...","episodes":[{"episodeNumber":1,"title":"...","subtitle":"...","cliffhangerText":"...","youtubeTitle":"...","youtubeDescription":"...","youtubePinnedComment":"...","slides":[{"badgeText":"...","question":"...","options":["...","...","...","..."],"correctIndex":0,"explanationText":"...","explanationSource":""}]}]}`;

      let parsed: Partial<GeneratedSeriesResult> | null = null;
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const res = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          return ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
              temperature: 0.75,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: sys,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  seriesTitle: { type: Type.STRING },
                  episodes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        episodeNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        subtitle: { type: Type.STRING },
                        cliffhangerText: { type: Type.STRING },
                        youtubeTitle: { type: Type.STRING },
                        youtubeDescription: { type: Type.STRING },
                        youtubePinnedComment: { type: Type.STRING },
                        slides: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              badgeText: { type: Type.STRING },
                              question: { type: Type.STRING },
                              options: { type: Type.ARRAY, items: { type: Type.STRING } },
                              correctIndex: { type: Type.INTEGER },
                              explanationText: { type: Type.STRING },
                              explanationSource: { type: Type.STRING },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          });
        });
        parsed = extractClientJsonPayload(res.text ?? '{}') as Partial<GeneratedSeriesResult>;
      } else {
        parsed = (await runApkExternalJsonFallback(sys, prompt)) as Partial<GeneratedSeriesResult>;
      }
      const episodes = (Array.isArray(parsed?.episodes) ? parsed.episodes : [])
        .slice(0, epCount)
        .map((ep, idx) => ({
          episodeNumber: Number(ep.episodeNumber) || idx + 1,
          title: String(ep.title || `${topic} — الحلقة ${idx + 1}`).trim(),
          subtitle: String(ep.subtitle || '').trim(),
          cliffhangerText: String(ep.cliffhangerText || '').trim(),
          youtubeTitle: String(ep.youtubeTitle || `${topic} - الحلقة ${idx + 1} #Shorts`).trim(),
          youtubeDescription: String(ep.youtubeDescription || '').trim(),
          youtubePinnedComment: String(ep.youtubePinnedComment || '').trim(),
          slides: (Array.isArray(ep.slides) ? ep.slides : []).slice(0, qPerEp).map((s, sIdx) => ({
            id: `series-apk-${idx + 1}-${sIdx + 1}-${Date.now()}`,
            slideType: 'multiple' as const,
            category: preset.category,
            badgeText: String(s.badgeText || `الحلقة ${idx + 1} · سؤال ${sIdx + 1}`),
            question: String(s.question || ''),
            options: [
              String(s.options?.[0] || ''),
              String(s.options?.[1] || ''),
              String(s.options?.[2] || ''),
              String(s.options?.[3] || ''),
            ] as [string, string, string, string],
            correctIndex: Math.max(0, Math.min(3, Number(s.correctIndex) || 0)) as 0 | 1 | 2 | 3,
            explanationText: String(s.explanationText || ''),
            explanationSource: String(s.explanationSource || '').trim() || undefined,
            episodeCliffhanger:
              params.includeCliffhanger !== false && sIdx === qPerEp - 1
                ? String(ep.cliffhangerText || '').trim() || undefined
                : undefined,
          })),
        }))
        .filter((ep) => ep.slides.length > 0);
      if (episodes.length === 0) {
        throw new AiApiError('لم يتمكن الذكاء من إنشاء حلقات صالحة للسلسلة.', 502);
      }
      recordRecentAiQuestions(episodes.flatMap((e) => e.slides.map((s) => s.question)));
      return {
        seriesTitle: String(parsed?.seriesTitle || preset.label).trim(),
        episodes,
      };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/generate-series', {
    presetId: params.presetId,
    seriesTitle: preset.label,
    customTopic: topic,
    episodeCount: params.episodeCount,
    questionsPerEpisode: params.questionsPerEpisode,
    difficulty: params.difficulty ?? 'متوسط',
    category: preset.category,
    categoryHint: `${categoryMeta.label} (${categoryMeta.promptHint})`,
    includeCliffhanger: params.includeCliffhanger !== false,
    avoidQuestions: mergedAvoid,
  });
  const data = await parseJsonSafe<Partial<GeneratedSeriesResult> & { error?: string; quotaExhausted?: boolean }>(
    res
  );
  if (!res.ok || !Array.isArray(data.episodes) || data.episodes.length === 0) {
    throw new AiApiError(
      data.error || 'تعذر توليد السلسلة المتكاملة من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }
  recordRecentAiQuestions(data.episodes.flatMap((e) => e.slides.map((s) => s.question)));
  return {
    seriesTitle: data.seriesTitle || preset.label,
    episodes: data.episodes,
  };
}

export async function alignReminderAudioWords(params: {
  audioDataUrl: string;
  expectedText: string;
  durationSec: number;
}): Promise<Array<{ word: string; startSec: number; endSec: number }>> {
  const res = await fetchAi('/api/ai/align-reminder-audio', params);
  const data = await parseJsonSafe<{
    timings?: Array<{ word: string; startSec: number; endSec: number }>;
    error?: string;
    quotaExhausted?: boolean;
  }>(res);
  if (!res.ok || !Array.isArray(data.timings)) {
    throw new AiApiError(
      data.error || 'تعذر مزامنة كلمات الدعاء مع الصوت.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }
  return data.timings;
}

export interface ComposeStudioBriefParams {
  brief: string;
  attachedText?: string;
  aspectRatioPref?: DirectorAspectRatioPref;
  imagePref?: DirectorTogglePref;
  revealImagePref?: DirectorTogglePref;
  voicePref?: DirectorTogglePref;
  avoidQuestions?: string[];
}

/**
 * AI Studio Director: turns any free-form creative prompt and/or attached raw questions
 * into a complete Studio blueprint (aspect ratio, theme preset, hook, mixed slides,
 * reveal proof prompts, voice choice, timing profile, and mid-roll config).
 */
export async function composeStudioFromBrief(
  params: ComposeStudioBriefParams
): Promise<{ plan: AiStudioDirectorPlan; provider?: string; model?: string }> {
  const cleanBrief = (params.brief || '').trim();
  const cleanAttached = (params.attachedText || '').trim().slice(0, 18000);
  if (!cleanBrief && !cleanAttached) {
    throw new AiApiError('يرجى كتابة طلبك للمخرج الذكي أو إرفاق نص/أسئلة للتحويل.', 400);
  }

  const savedProjects = await getAllSavedProjectQuestions().catch(() => []);
  const avoidList = Array.from(
    new Set([
      ...(params.avoidQuestions ?? []),
      ...getRecentAiQuestions(),
      ...savedProjects.map((p) => p.question),
    ])
  ).slice(-60);

  if (hasAnyEmbeddedTextAiKeys() && !BUILD_API_BASE) {
    try {
      const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
      const sys = `أنت "المخرج الذكي الشامل" في استوديو إنتاج فيديوهات مسابقات وألغاز عربية احترافية (9:16 و 16:9 و 1:1).
تقوم بتحويل طلب المستخدم (وأي أسئلة مرفقة) إلى خطة مشروع متكاملة بصيغة JSON.
الأنواع المتاحة للشرائح (slideType): clues, multiple, multiple3, trueFalse, oddOneOut, wordCipher, memoryFlash, emojiPuzzle, connectionLink, versus, wouldYouRather, stroopTest, storyScene, quoteCard, dialogue, stickmanScene.
الثيمات المتاحة (presetId): marathonGrandArena, neonCyber, goldenQuizShow, luxuryGold, natureEmerald, emerald, islamicAndalusian, documentaryNoir, podcastStudio, atlasGeography, futureObservatory, mysteryVault, ancientHistory, cosmicSpace, modernStudio, channelMath, ramadanLantern, crimsonArena, quizProSignature, darkCinematic.
الأصوات (preferredAiVoice): Kore, Puck, Charon, Fenrir, Zephyr, Aoede, Leda, Orus, Callirrhoe, Autonoe, Enceladus, Iapetus, Umbriel, Algieba, Despina, Erinome, Algenib, Rasalgethi, Laomedeia, Achernar, Alnilam, Schedar, Gacrux, Pulcherrima, Achird, Zubenelgenubi, Vindemiatrix, Sadachbia, Sadaltager, Sulafat.
- للـ clues: options=[تلميح1, تلميح2, تلميح3, الحل], correctIndex=3, explanationText=كشف اللغز.
- للـ oddOneOut: options=[الرمز المتكرر, الرمز المختلف, تلميح, ''], correctIndex=1.
- للـ wordCipher: options=[الكلمة السرية, التلميح, 'N حروف', ''], correctIndex=0, cipherVisualMode='opticalGrid'.
- إذا طلب صور أو كشف لغز بالصور: shouldGenerateImages=true / shouldGenerateRevealImages=true مع visualPromptHint و revealVisualHint.`;

      const prompt = `طلب المستخدم:
"${cleanBrief || 'صمّم وحوّل الأسئلة المرفقة إلى فيديو مسابقات احترافي مع كشف اللغز.'}"

${cleanAttached ? `النص / الأسئلة المرفقة:\n${cleanAttached}\n` : ''}
التفضيلات:
- نسبة الأبعاد: ${params.aspectRatioPref || 'auto'}
- صور الأسئلة: ${params.imagePref || 'auto'}
- صور كشف اللغز: ${params.revealImagePref || 'auto'}
- الصوت: ${params.voicePref || 'auto'}
${avoidList.length > 0 ? `تجنب تكرار: ${avoidList.slice(0, 20).join(' | ')}` : ''}`;

      let rawParsed: Record<string, unknown> = {};
      if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
        const res = await runApkGeminiWithRotation(async (apiKey) => {
          const ai = new GoogleGenAI({ apiKey });
          return ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: sys,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  projectTitle: { type: Type.STRING },
                  directorSummary: { type: Type.STRING },
                  aspectRatio: { type: Type.STRING },
                  presetId: { type: Type.STRING },
                  wideLayoutMode: { type: Type.STRING },
                  preferredAiVoice: { type: Type.STRING },
                  timingProfile: { type: Type.STRING },
                  introHookText: { type: Type.STRING },
                  introBumperSubtitle: { type: Type.STRING },
                  endCardText: { type: Type.STRING },
                  endCtaStyle: { type: Type.STRING },
                  insertMidRollEvery: { type: Type.INTEGER },
                  shouldGenerateImages: { type: Type.BOOLEAN },
                  shouldGenerateRevealImages: { type: Type.BOOLEAN },
                  shouldGenerateVoice: { type: Type.BOOLEAN },
                  slides: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        slideType: { type: Type.STRING },
                        category: { type: Type.STRING },
                        difficulty: { type: Type.STRING },
                        badgeText: { type: Type.STRING },
                        question: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        correctIndex: { type: Type.INTEGER },
                        explanationText: { type: Type.STRING },
                        cipherVisualMode: { type: Type.STRING },
                        engagementCtaText: { type: Type.STRING },
                        commentBaitCliffhanger: { type: Type.BOOLEAN },
                        visualPromptHint: { type: Type.STRING },
                        revealVisualHint: { type: Type.STRING },
                      },
                    },
                  },
                },
              },
            },
          });
        });
        rawParsed = (extractClientJsonPayload(res.text ?? '{}') ?? {}) as Record<string, unknown>;
      } else {
        rawParsed = ((await runApkExternalJsonFallback(sys, prompt)) ?? {}) as Record<string, unknown>;
      }

      const plan = normalizeDirectorPlan(
        {
          ...rawParsed,
          ...(params.aspectRatioPref && params.aspectRatioPref !== 'auto'
            ? { aspectRatio: params.aspectRatioPref }
            : {}),
          ...(params.imagePref === 'always'
            ? { shouldGenerateImages: true }
            : params.imagePref === 'none'
              ? { shouldGenerateImages: false }
              : {}),
          ...(params.revealImagePref === 'always'
            ? { shouldGenerateRevealImages: true }
            : params.revealImagePref === 'none'
              ? { shouldGenerateRevealImages: false }
              : {}),
          ...(params.voicePref === 'always'
            ? { shouldGenerateVoice: true }
            : params.voicePref === 'none'
              ? { shouldGenerateVoice: false }
              : {}),
        },
        cleanBrief
      );
      if (plan.slides.length === 0) {
        throw new AiApiError('لم يتمكن المخرج الذكي من بناء شرائح صالحة، حاول توضيح طلبك أكثر.', 502);
      }
      recordRecentAiQuestions(plan.slides.map((s) => s.question));
      return { plan, provider: 'apk-direct', model: 'gemini-3.5-flash-lite' };
    } catch (err) {
      if (err instanceof AiApiError) throw err;
      throw formatGeminiClientError(err);
    }
  }

  const res = await fetchAi('/api/ai/compose-studio-brief', {
    brief: cleanBrief,
    attachedText: cleanAttached || undefined,
    aspectRatioPref: params.aspectRatioPref ?? 'auto',
    imagePref: params.imagePref ?? 'auto',
    revealImagePref: params.revealImagePref ?? 'auto',
    voicePref: params.voicePref ?? 'auto',
    avoidQuestions: avoidList,
  });

  const data = await parseJsonSafe<{
    plan?: Record<string, unknown>;
    provider?: string;
    model?: string;
    error?: string;
    quotaExhausted?: boolean;
  }>(res);

  if (!res.ok || !data.plan) {
    throw new AiApiError(
      data.error || 'تعذر تنفيذ خطة المخرج الذكي من الخادم.',
      res.status,
      Boolean(data.quotaExhausted)
    );
  }

  const plan = normalizeDirectorPlan(data.plan, cleanBrief);
  if (plan.slides.length === 0) {
    throw new AiApiError('لم يتمكن المخرج الذكي من بناء شرائح صالحة.', 502);
  }
  recordRecentAiQuestions(plan.slides.map((s) => s.question));
  return { plan, provider: data.provider, model: data.model };
}

export async function runClientAiJsonPrompt<T>(params: {
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  parseAndValidate: (payload: unknown) => T;
}): Promise<T> {
  if (!hasAnyEmbeddedTextAiKeys()) {
    throw new AiApiError(
      'لتوليد السلاسل داخل التطبيق (APK)، أضف GEMINI_API_KEY أو GROQ_API_KEY في GitHub Secrets ثم أعد البناء، أو اربط رابط خادم ويب فعال.',
      0,
      false
    );
  }

  let lastErr: unknown = null;

  if (EMBEDDED_CLIENT_GEMINI_KEYS.length > 0) {
    try {
      const { GoogleGenAI, ThinkingLevel } = await import('@google/genai');
      const rawText = await runApkGeminiWithRotation(async (apiKey) => {
        const ai = new GoogleGenAI({ apiKey });
        const temperature = params.temperature ?? 0.75;
        try {
          const resp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: params.userPrompt,
            config: {
              temperature,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: params.systemInstruction,
              responseMimeType: 'application/json',
            },
          });
          return resp.text ?? '{}';
        } catch {
          const resp = await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: params.userPrompt,
            config: {
              temperature,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              systemInstruction: params.systemInstruction,
              responseMimeType: 'application/json',
            },
          });
          return resp.text ?? '{}';
        }
      });
      const parsed = extractClientJsonPayload(rawText);
      return params.parseAndValidate(parsed);
    } catch (err) {
      lastErr = err;
    }
  }

  if (EMBEDDED_CLIENT_GROQ_KEYS.length > 0 || EMBEDDED_CLIENT_OPENROUTER_KEYS.length > 0) {
    try {
      const parsed = await runApkExternalJsonFallback(params.systemInstruction, params.userPrompt);
      return params.parseAndValidate(parsed);
    } catch (err) {
      lastErr = err;
    }
  }

  if (lastErr instanceof AiApiError) throw lastErr;
  throw formatGeminiClientError(lastErr ?? new Error('تعذر إتمام التوليد بالذكاء الاصطناعي.'));
}


