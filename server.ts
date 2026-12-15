import 'dotenv/config';
import express from 'express';
import { execFile } from 'node:child_process';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import zlib from 'node:zlib';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createRateLimitMiddleware } from './server/rateLimiter';
import {
  SeriesTextRunner,
  enqueueAppendEpisodesJob,
  enqueueCreateSeriesJob,
  enqueueRegenerateEpisode,
  generateMissingEpisodeAssets,
  getJobSnapshot,
  getSeriesSnapshot,
  hydrateOrGetSeries,
  regenerateSingleScene,
} from './server/seriesJobs';
import {
  validateAppendEpisodesInput,
  validateCreateSeriesInput,
  validateRegenerateSceneInput,
  validateSeriesIdParam,
} from './server/seriesValidation';

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const eq = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

const parsedCliPort = Number(resolveCliArg('--port'));
const PORT =
  Number.isFinite(parsedCliPort) && parsedCliPort > 0
    ? parsedCliPort
    : process.env.NODE_ENV === 'production' && Number(process.env.PORT) > 0
      ? Number(process.env.PORT)
      : 3000;
const HOST = resolveCliArg('--host') || '0.0.0.0';

const TTS_FREE_DAILY_LIMIT = 10;
const serverKeyCooldowns = new Map<string, number>();

interface TtsKeyUsageState {
  usedToday: number;
  dailyExhausted: boolean;
  authInvalid: boolean;
  beyondFreeTier: boolean;
  lastUsedAt?: number;
}

let ttsUsageUtcDate = new Date().toISOString().slice(0, 10);
const ttsUsageByKey = new Map<string, TtsKeyUsageState>();

function ensureCurrentUtcDayUsage(): void {
  const todayUtc = new Date().toISOString().slice(0, 10);
  if (todayUtc !== ttsUsageUtcDate) {
    ttsUsageUtcDate = todayUtc;
    ttsUsageByKey.clear();
  }
}

function getOrCreateTtsUsage(apiKey: string): TtsKeyUsageState {
  ensureCurrentUtcDayUsage();
  let state = ttsUsageByKey.get(apiKey);
  if (!state) {
    state = {
      usedToday: 0,
      dailyExhausted: false,
      authInvalid: false,
      beyondFreeTier: false,
    };
    ttsUsageByKey.set(apiKey, state);
  }
  return state;
}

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

function getTtsQuotaSnapshot(): TtsQuotaSnapshot {
  ensureCurrentUtcDayUsage();
  const allKeys = getConfiguredServerKeys();
  const now = Date.now();

  let activeKeys = 0;
  let totalDailyLimit = 0;
  let usedToday = 0;
  let remainingToday = 0;
  let anyBeyondFree = false;

  const keys: TtsKeyQuotaInfo[] = allKeys.map((apiKey, idx) => {
    const state = getOrCreateTtsUsage(apiKey);
    const cooldownUntil = serverKeyCooldowns.get(`${apiKey}:tts`) ?? 0;
    const cooldownRemainingSec =
      cooldownUntil > now ? Math.ceil((cooldownUntil - now) / 1000) : 0;

    if (state.beyondFreeTier) {
      anyBeyondFree = true;
    }

    const effectiveLimit = state.beyondFreeTier
      ? Math.max(TTS_FREE_DAILY_LIMIT, state.usedToday + 10)
      : TTS_FREE_DAILY_LIMIT;
    const used = state.dailyExhausted
      ? effectiveLimit
      : Math.min(effectiveLimit, state.usedToday);
    const remaining =
      state.dailyExhausted || state.authInvalid
        ? 0
        : Math.max(0, effectiveLimit - used);

    let status: TtsKeyQuotaInfo['status'] = 'ready';
    if (state.authInvalid) {
      status = 'invalid';
    } else if (state.dailyExhausted || remaining === 0) {
      status = 'exhausted';
    } else if (cooldownUntil > now) {
      status = 'cooldown';
    }

    if (status === 'ready' || (status === 'cooldown' && remaining > 0 && !state.dailyExhausted)) {
      if (status === 'ready') activeKeys += 1;
    }

    totalDailyLimit += effectiveLimit;
    usedToday += used;
    remainingToday += remaining;

    const tail = apiKey.length > 6 ? `••${apiKey.slice(-4)}` : '••••';
    return {
      index: idx + 1,
      label: `مفتاح ${idx + 1}`,
      tail,
      limit: effectiveLimit,
      used,
      remaining,
      status,
      cooldownRemainingSec,
      beyondFreeTier: state.beyondFreeTier,
    };
  });

  return {
    utcDate: ttsUsageUtcDate,
    perKeyDailyLimit: TTS_FREE_DAILY_LIMIT,
    totalKeys: allKeys.length,
    activeKeys,
    totalDailyLimit,
    usedToday,
    remainingToday,
    allExhausted: allKeys.length > 0 && remainingToday === 0 && activeKeys === 0,
    beyondFreeTier: anyBeyondFree,
    nextResetAtIso: new Date(now + getNextUtcResetMs()).toISOString(),
    updatedAtIso: new Date(now).toISOString(),
    keys,
  };
}

type TextAiProviderId = 'gemini' | 'groq' | 'openrouter' | 'openai' | 'anthropic';

const PLACEHOLDER_KEYS = new Set([
  'MY_GEMINI_API_KEY',
  'MY_GROQ_API_KEY',
  'MY_OPENROUTER_API_KEY',
  'MY_OPENAI_API_KEY',
  'MY_ANTHROPIC_API_KEY',
]);

function collectKeysFromEnvNames(names: string[]): string[] {
  const combined = names.map((name) => process.env[name] || '').join('\n');
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of combined.split(/[\s,;]+/)) {
    const clean = part.trim();
    if (!clean || PLACEHOLDER_KEYS.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    keys.push(clean);
  }
  return keys;
}

function getConfiguredServerKeys(): string[] {
  const numbered = Array.from({ length: 10 }, (_, idx) => `GEMINI_API_KEY_${idx + 1}`);
  return collectKeysFromEnvNames(['GEMINI_API_KEY', 'GEMINI_API_KEYS', ...numbered, 'API_KEY']);
}

function getConfiguredExternalProviderKeys(
  provider: Exclude<TextAiProviderId, 'gemini'>
): string[] {
  const prefixes =
    provider === 'anthropic'
      ? ['ANTHROPIC', 'CLAUDE']
      : provider === 'openai'
        ? ['OPENAI', 'CHATGPT']
        : provider === 'groq'
          ? ['GROQ']
          : ['OPENROUTER'];

  const envNames: string[] = [];
  for (const prefix of prefixes) {
    envNames.push(`${prefix}_API_KEY`, `${prefix}_API_KEYS`);
    for (let i = 1; i <= 10; i++) {
      envNames.push(`${prefix}_API_KEY_${i}`);
    }
  }
  return collectKeysFromEnvNames(envNames);
}

function getConfiguredProvidersSummary(): Record<TextAiProviderId, number> {
  return {
    gemini: getConfiguredServerKeys().length,
    groq: getConfiguredExternalProviderKeys('groq').length,
    openrouter: getConfiguredExternalProviderKeys('openrouter').length,
    openai: getConfiguredExternalProviderKeys('openai').length,
    anthropic: getConfiguredExternalProviderKeys('anthropic').length,
  };
}

function getTextProviderOrder(): TextAiProviderId[] {
  const defaultOrder: TextAiProviderId[] = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic'];
  const rawOrder = (process.env.AI_PROVIDER_ORDER || '').trim().toLowerCase();
  if (!rawOrder) return defaultOrder;
  const parsed: TextAiProviderId[] = [];
  for (const token of rawOrder.split(/[\s,;]+/)) {
    const clean = token.trim() as TextAiProviderId;
    if (defaultOrder.includes(clean) && !parsed.includes(clean)) {
      parsed.push(clean);
    }
  }
  for (const p of defaultOrder) {
    if (!parsed.includes(p)) parsed.push(p);
  }
  return parsed;
}

function createAiClientForKey(apiKey: string, timeoutMs = 45_000): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: Math.max(timeoutMs + 2_000, 15_000),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isTransientServerError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('504') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('DEADLINE_EXCEEDED') ||
    lower.includes('deadline expired') ||
    lower.includes('timed out') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    raw.includes('500') ||
    raw.includes('INTERNAL') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT') ||
    lower.includes('fetch failed')
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`503 UNAVAILABLE: ${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function runServerAiWithRotation<T>(
  bucket: 'text' | 'tts',
  task: (ai: GoogleGenAI, abortSignal: AbortSignal) => Promise<T>,
  options?: { timeoutMs?: number; allowSameKeyRetry?: boolean }
): Promise<T> {
  const allKeys = getConfiguredServerKeys();
  if (allKeys.length === 0) {
    throw new Error('مفتاح GEMINI_API_KEY غير مضبوط في إعدادات البيئة.');
  }

  const timeoutMs = options?.timeoutMs ?? (bucket === 'tts' ? 35_000 : 30_000);
  const now = Date.now();
  const cooldownKey = (apiKey: string) => `${apiKey}:${bucket}`;
  const activeKeys = allKeys.filter((k) => (serverKeyCooldowns.get(cooldownKey(k)) ?? 0) <= now);
  let candidates = activeKeys.length > 0 ? [...activeKeys] : [...allKeys];

  if (bucket === 'tts') {
    ensureCurrentUtcDayUsage();
    candidates.sort((a, b) => {
      const ua = getOrCreateTtsUsage(a);
      const ub = getOrCreateTtsUsage(b);
      const aDead = ua.authInvalid || ua.dailyExhausted ? 1 : 0;
      const bDead = ub.authInvalid || ub.dailyExhausted ? 1 : 0;
      if (aDead !== bDead) return aDead - bDead;
      return ua.usedToday - ub.usedToday;
    });
  }

  let lastErr: unknown;
  for (const apiKey of candidates) {
    const maxAttempts =
      candidates.length === 1 && options?.allowSameKeyRetry !== false ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      try {
        const ai = createAiClientForKey(apiKey, timeoutMs);
        const timeoutHandle = setTimeout(() => {
          controller.abort();
        }, timeoutMs);
        let result: T;
        try {
          result = await withTimeout(
            task(ai, controller.signal),
            timeoutMs,
            'Gemini request'
          );
        } finally {
          clearTimeout(timeoutHandle);
        }
        if (bucket === 'tts') {
          const usage = getOrCreateTtsUsage(apiKey);
          usage.usedToday += 1;
          usage.dailyExhausted = false;
          usage.authInvalid = false;
          usage.lastUsedAt = Date.now();
          if (usage.usedToday > TTS_FREE_DAILY_LIMIT) {
            usage.beyondFreeTier = true;
          }
          serverKeyCooldowns.delete(cooldownKey(apiKey));
        }
        return result;
      } catch (err) {
        controller.abort();
        lastErr = err;
        const raw = err instanceof Error ? err.message : String(err);
        const lower = raw.toLowerCase();
        const isTimedOut =
          lower.includes('timed out') ||
          lower.includes('aborted') ||
          raw.includes('504') ||
          raw.includes('DEADLINE_EXCEEDED') ||
          lower.includes('deadline expired');
        const isDaily =
          raw.includes('PerDay') || raw.includes('per day') || raw.includes('free_tier_requests');
        const isQuotaOrRate = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
        const isAuth =
          raw.includes('403') ||
          raw.includes('PERMISSION_DENIED') ||
          raw.includes('API_KEY_INVALID') ||
          raw.includes('API key not valid');

        const isTransient = isTransientServerError(raw) || isTimedOut;

        if (isDaily) {
          if (bucket === 'tts') {
            const usage = getOrCreateTtsUsage(apiKey);
            usage.dailyExhausted = true;
            usage.usedToday = Math.max(usage.usedToday, TTS_FREE_DAILY_LIMIT);
          }
          serverKeyCooldowns.set(cooldownKey(apiKey), Date.now() + getNextUtcResetMs());
          break;
        }
        if (isQuotaOrRate) {
          serverKeyCooldowns.set(cooldownKey(apiKey), Date.now() + 45_000);
          break;
        }
        if (isAuth) {
          if (bucket === 'tts') {
            const usage = getOrCreateTtsUsage(apiKey);
            usage.authInvalid = true;
          }
          serverKeyCooldowns.set(cooldownKey(apiKey), Date.now() + 24 * 60 * 60_000);
          break;
        }
        if (isTransient) {
          if (!isTimedOut && attempt + 1 < maxAttempts) {
            await sleep(900);
            continue;
          }
          if (candidates.length > 1) {
            serverKeyCooldowns.set(cooldownKey(apiKey), Date.now() + 15_000);
            break;
          }
        }
        throw err;
      }
    }
  }

  throw lastErr;
}

async function runWithModelFallback<T>(
  bucket: 'text' | 'tts',
  models: string[],
  task: (ai: GoogleGenAI, model: string, abortSignal: AbortSignal) => Promise<T>
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const hasNextModel = i < models.length - 1;
    try {
      return await runServerAiWithRotation(
        bucket,
        (ai, signal) => task(ai, model, signal),
        {
          timeoutMs: hasNextModel ? 28_000 : 40_000,
          allowSameKeyRetry: !hasNextModel,
        }
      );
    } catch (err) {
      lastErr = err;
      const raw = err instanceof Error ? err.message : String(err);
      const canFallback =
        hasNextModel &&
        (isTransientServerError(raw) ||
          raw.toLowerCase().includes('aborted') ||
          raw.includes('429') ||
          raw.includes('RESOURCE_EXHAUSTED') ||
          raw.includes('404') ||
          raw.includes('NOT_FOUND'));
      if (canFallback) {
        console.log(`[AI Fallback] ${model} failed (${raw.slice(0, 140)}), switching to ${models[i + 1]}`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function extractJsonPayload(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fallback: locate the first balanced {...} or [...] block in case a model added surrounding text
    const startObj = cleaned.indexOf('{');
    const startArr = cleaned.indexOf('[');
    let start = -1;
    if (startObj !== -1 && startArr !== -1) {
      start = Math.min(startObj, startArr);
    } else {
      start = Math.max(startObj, startArr);
    }
    if (start === -1) {
      throw new Error('لم يُرجع النموذج بيانات JSON صالحة.');
    }

    const openChar = cleaned[start];
    const closeChar = openChar === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openChar) {
        depth++;
      } else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          return JSON.parse(cleaned.slice(start, i + 1));
        }
      }
    }
    throw new Error('تعذر استخراج JSON مكتمل من استجابة النموذج.');
  }
}

async function callOpenAiCompatibleJson(
  provider: 'groq' | 'openrouter' | 'openai',
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  useJsonObjectFormat: boolean
): Promise<string> {
  const endpoint =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = (process.env.APP_URL || '').trim() || 'http://localhost:3000';
    headers['X-Title'] = 'QuizPro Reels Studio';
  }

  const bodyPayload: Record<string, unknown> = {
    model,
    temperature: 0.95,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userPrompt },
    ],
  };
  if (useJsonObjectFormat) {
    bodyPayload.response_format = { type: 'json_object' };
  }

  const res = await withTimeout(
    fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
    }),
    35_000,
    `${provider} (${model})`
  );

  const rawBody = await res.text();
  if (!res.ok) {
    throw new Error(`${provider} HTTP ${res.status}: ${rawBody.slice(0, 320)}`);
  }

  const parsed = JSON.parse(rawBody) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = (parsed.choices?.[0]?.message?.content ?? '').trim();
  if (!content) {
    throw new Error(`${provider} returned empty content`);
  }
  return content;
}

async function callAnthropicJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string
): Promise<string> {
  const res = await withTimeout(
    fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2400,
        temperature: 0.7,
        system: systemInstruction,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    }),
    35_000,
    `anthropic (${model})`
  );

  const rawBody = await res.text();
  if (!res.ok) {
    throw new Error(`anthropic HTTP ${res.status}: ${rawBody.slice(0, 320)}`);
  }

  const parsed = JSON.parse(rawBody) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const content = (parsed.content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text!)
    .join('\n')
    .trim();
  if (!content) {
    throw new Error('anthropic returned empty content');
  }
  return content;
}

function classifyProviderErrorCooldownMs(raw: string): number {
  const lower = raw.toLowerCase();
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('invalid_api_key') ||
    lower.includes('authentication_error') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid')
  ) {
    return 24 * 60 * 60_000;
  }
  if (
    lower.includes('insufficient_quota') ||
    lower.includes('credit balance') ||
    lower.includes('billing') ||
    lower.includes('perday') ||
    lower.includes('per day') ||
    lower.includes('free_tier_requests')
  ) {
    return getNextUtcResetMs();
  }
  if (lower.includes('429') || lower.includes('rate_limit') || lower.includes('resource_exhausted')) {
    return 45_000;
  }
  if (
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('529') ||
    lower.includes('500') ||
    lower.includes('unavailable') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('deadline expired') ||
    lower.includes('overloaded') ||
    lower.includes('timed out')
  ) {
    return 20_000;
  }
  return 10_000;
}

const geminiModelCooldowns = new Map<string, number>();

async function runTextJsonAcrossProviders<T>(params: {
  geminiTask: (ai: GoogleGenAI, model: string, abortSignal: AbortSignal) => Promise<string>;
  externalSystemInstruction: string;
  externalUserPrompt: string;
  parseAndValidate: (payload: unknown) => T;
  timeoutMs?: number;
}): Promise<{ data: T; provider: TextAiProviderId; model: string }> {
  const order = getTextProviderOrder();
  const summary = getConfiguredProvidersSummary();
  const configuredCount = Object.values(summary).reduce((acc, n) => acc + n, 0);

  if (configuredCount === 0) {
    throw new Error(
      'لم يتم العثور على أي مفتاح ذكاء اصطناعي في الخادم. أضف GEMINI_API_KEY أو GROQ_API_KEY (مجاني) أو OPENROUTER_API_KEY أو OPENAI_API_KEY أو ANTHROPIC_API_KEY في Settings > Secrets.'
    );
  }

  let lastErr: unknown;

  for (const provider of order) {
    if (provider === 'gemini') {
      if (summary.gemini === 0) continue;
      const now = Date.now();
      const baseGeminiModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      const readyModels = baseGeminiModels.filter(
        (m) => (geminiModelCooldowns.get(m) ?? 0) <= now
      );
      const cooledModels = baseGeminiModels.filter(
        (m) => (geminiModelCooldowns.get(m) ?? 0) > now
      );
      const geminiModels = [...readyModels, ...cooledModels];

      for (let i = 0; i < geminiModels.length; i++) {
        const model = geminiModels[i];
        const hasMoreModels = i < geminiModels.length - 1;
        try {
          const defaultBudget = hasMoreModels
            ? model === 'gemini-3.5-flash-lite'
              ? 24_000
              : 26_000
            : model === 'gemini-3.5-flash-lite'
              ? 32_000
              : 38_000;
          const modelTimeoutMs = params.timeoutMs
            ? hasMoreModels
              ? Math.min(params.timeoutMs, 35_000)
              : params.timeoutMs
            : defaultBudget;
          const rawText = await runServerAiWithRotation(
            'text',
            (ai, signal) => params.geminiTask(ai, model, signal),
            {
              timeoutMs: modelTimeoutMs,
              allowSameKeyRetry: !hasMoreModels,
            }
          );
          const payload = extractJsonPayload(rawText);
          const data = params.parseAndValidate(payload);
          geminiModelCooldowns.delete(model);
          return { data, provider: 'gemini', model };
        } catch (err) {
          lastErr = err;
          const raw = err instanceof Error ? err.message : String(err);
          if (isTransientServerError(raw)) {
            geminiModelCooldowns.set(model, Date.now() + 90_000);
          }
          console.log(`[AI Multi-Provider] gemini (${model}) failed: ${raw.slice(0, 160)}`);
        }
      }
      continue;
    }

    const keys = getConfiguredExternalProviderKeys(provider);
    if (keys.length === 0) continue;

    const now = Date.now();
    const activeKeys = keys.filter(
      (k) => (serverKeyCooldowns.get(`${provider}:${k}:text`) ?? 0) <= now
    );
    const candidateKeys = activeKeys.length > 0 ? activeKeys : keys;

    const models =
      provider === 'groq'
        ? ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
        : provider === 'openrouter'
          ? (process.env.OPENROUTER_MODELS || '')
              .split(/[\s,;]+/)
              .map((m) => m.trim())
              .filter(Boolean).length > 0
            ? (process.env.OPENROUTER_MODELS || '')
                .split(/[\s,;]+/)
                .map((m) => m.trim())
                .filter(Boolean)
            : [
                'meta-llama/llama-3.3-70b-instruct:free',
                'google/gemma-3-27b-it:free',
                'openrouter/free',
              ]
          : provider === 'openai'
            ? ['gpt-4o-mini', 'gpt-4.1-mini']
            : ['claude-3-5-haiku-latest', 'claude-sonnet-4-20250514'];

    for (const apiKey of candidateKeys) {
      let keyInvalidOrQuota = false;
      for (const model of models) {
        if (keyInvalidOrQuota) break;
        try {
          let rawText = '';
          if (provider === 'anthropic') {
            rawText = await callAnthropicJson(
              apiKey,
              model,
              params.externalSystemInstruction,
              params.externalUserPrompt
            );
          } else {
            const useJsonObject = provider === 'groq' || provider === 'openai';
            try {
              rawText = await callOpenAiCompatibleJson(
                provider,
                apiKey,
                model,
                params.externalSystemInstruction,
                params.externalUserPrompt,
                useJsonObject
              );
            } catch (fmtErr) {
              const fmtMsg = fmtErr instanceof Error ? fmtErr.message : String(fmtErr);
              if (useJsonObject && fmtMsg.includes('HTTP 400') && fmtMsg.toLowerCase().includes('json')) {
                rawText = await callOpenAiCompatibleJson(
                  provider,
                  apiKey,
                  model,
                  params.externalSystemInstruction,
                  params.externalUserPrompt,
                  false
                );
              } else {
                throw fmtErr;
              }
            }
          }

          const payload = extractJsonPayload(rawText);
          const data = params.parseAndValidate(payload);
          serverKeyCooldowns.delete(`${provider}:${apiKey}:text`);
          console.log(`[AI Multi-Provider] Success via ${provider} (${model})`);
          return { data, provider, model };
        } catch (err) {
          lastErr = err;
          const raw = err instanceof Error ? err.message : String(err);
          console.log(`[AI Multi-Provider] ${provider} (${model}) failed: ${raw.slice(0, 160)}`);
          const cd = classifyProviderErrorCooldownMs(raw);
          const lower = raw.toLowerCase();
          if (
            lower.includes('401') ||
            lower.includes('403') ||
            lower.includes('429') ||
            lower.includes('insufficient_quota') ||
            lower.includes('credit balance')
          ) {
            serverKeyCooldowns.set(`${provider}:${apiKey}:text`, Date.now() + cd);
            keyInvalidOrQuota = true;
          }
        }
      }
    }
  }

  throw lastErr ?? new Error('تعذر توليد النتيجة من جميع مزودي الذكاء الاصطناعي المتاحين حالياً.');
}

function formatGeminiError(
  err: unknown,
  kind: 'text' | 'tts' = 'text'
): {
  status: number;
  message: string;
  quotaExhausted?: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const isDailyQuota =
    raw.includes('PerDay') ||
    raw.includes('per day') ||
    raw.includes('free_tier_requests') ||
    raw.toLowerCase().includes('insufficient_quota') ||
    raw.toLowerCase().includes('credit balance');

  if (
    raw.includes('403') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid') ||
    raw.toLowerCase().includes('invalid_api_key') ||
    raw.toLowerCase().includes('authentication_error')
  ) {
    console.warn('[AI API Auth]', raw.slice(0, 200));
    return {
      status: 401,
      message:
        'تعذر التحقق من صلاحية مفتاح الذكاء الاصطناعي. يرجى مراجعة المفاتيح في Settings > Secrets.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.toLowerCase().includes('insufficient_quota')) {
    console.warn(
      `[AI API Quota:${kind}]`,
      isDailyQuota ? `Daily/quota exceeded: ${raw.slice(0, 220)}` : `Rate limited: ${raw.slice(0, 220)}`
    );
    if (isDailyQuota) {
      return {
        status: 429,
        quotaExhausted: true,
        message:
          kind === 'tts'
            ? 'اكتملت الحصة اليومية المجانية لتوليد الصوت (10 طلبات يومياً لكل مفتاح Gemini مجاني). أضف مفاتيح Gemini إضافية في Settings > Secrets لمضاعفة الحصة، أو استخدم الصوت اليدوي.'
            : 'اكتملت الحصة المجانية على جميع المفاتيح والمزودين المضافين حالياً (429). أضف مفتاحاً مجانياً إضافياً (Gemini أو Groq أو OpenRouter) في Settings > Secrets أو استخدم الاستيراد اليدوي.',
      };
    }
    return {
      status: 429,
      quotaExhausted: false,
      message: 'تم تجاوز حد الطلبات مؤقتاً (429). انتظر بضع ثوانٍ ثم أعد المحاولة.',
    };
  }
  if (
    raw.includes('503') ||
    raw.includes('504') ||
    raw.includes('529') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('DEADLINE_EXCEEDED') ||
    raw.toLowerCase().includes('deadline expired') ||
    raw.toLowerCase().includes('timed out') ||
    raw.toLowerCase().includes('aborted') ||
    raw.includes('high demand') ||
    raw.includes('overloaded')
  ) {
    console.warn('[AI API Busy]', raw.slice(0, 200));
    return {
      status: 503,
      quotaExhausted: false,
      message:
        'خوادم الذكاء الاصطناعي مزدحمة مؤقتاً أو انتهت مهلة الطلب (503/504). يمكنك إضافة مفتاح مجاني بديل مثل GROQ_API_KEY أو OPENROUTER_API_KEY في Secrets للتبديل التلقائي، أو المحاولة بعد ثوانٍ.',
    };
  }
  if (
    raw.includes('لم يتم العثور على أي مفتاح') ||
    raw.includes('غير مضبوط في إعدادات البيئة') ||
    raw.includes('غير مضبوطة')
  ) {
    console.warn('[AI API Config]', raw.slice(0, 220));
    return {
      status: 503,
      quotaExhausted: false,
      message: raw,
    };
  }
  console.error('[AI API Error]', raw.slice(0, 300));
  return {
    status: 500,
    message: raw || 'حدث خطأ غير متوقع أثناء الاتصال بخدمة الذكاء الاصطناعي.',
  };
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

async function startServer() {
  const app = express();
  const isTrustedOrigin = (origin: string): boolean => {
    const clean = origin.trim();
    if (!clean) return false;
    if (clean === 'capacitor://localhost' || clean === 'https://localhost' || clean === 'http://localhost') {
      return true;
    }
    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
      try {
        if (new URL(envAppUrl).origin === clean) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') return true;
      if (host.endsWith('.run.app') || host.endsWith('.github.io')) return true;
      return false;
    } catch {
      return false;
    }
  };

  app.use((req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (reqOrigin && isTrustedOrigin(reqOrigin)) {
      res.header('Access-Control-Allow-Origin', reqOrigin);
      res.header('Vary', 'Origin');
    }
    res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    const keys = getConfiguredServerKeys();
    const providers = getConfiguredProvidersSummary();
    res.json({
      ok: true,
      hasGeminiKey: keys.length > 0,
      keyCount: keys.length,
      providers,
      providerOrder: getTextProviderOrder(),
      ttsQuota: getTtsQuotaSnapshot(),
    });
  });

  app.get('/api/ai/tts-quota', (_req, res) => {
    res.json(getTtsQuotaSnapshot());
  });

  const normalizeQuestionForDedup = (text: string): string =>
    text
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const isDuplicateQuestion = (candidate: string, existingNormalized: Set<string>): boolean => {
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
  };

  const CREATIVE_VARIETY_ANGLES = [
    'موقف حياتي شائع يختلف الناس في الحكم عليه',
    'تحدٍّ غير متوقع أو زاوية نفسية واجتماعية عميقة',
    'اختيار صعب بين قيمتين أو خيارين متقاربين',
    'معلومة أو مفارقة نادرة تثير فضول المشاهدين',
    'سؤال يمس التجارب اليومية والشخصية للجمهور',
    'زاوية تاريخية أو مستقبلية أو ثقافية مبتكرة',
    'سؤال ذكي يكسر التوقعات المعتادة ويدفع للتعليق',
    'مقارنة مثيرة بين أسلوبين في الحياة أو التفكير',
  ];

  // Generate Arabic quiz questions for YouTube Shorts
  app.post('/api/ai/generate-quiz', async (req, res) => {
    try {
      const {
        topic,
        count,
        difficulty,
        contentType,
        category,
        categoryHint,
        avoidQuestions,
        reminderMood,
        sceneActorStyle,
      } = req.body as {
        topic?: string;
        count?: number;
        difficulty?: string;
        contentType?:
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
        category?: string;
        categoryHint?: string;
        avoidQuestions?: string[];
        reminderMood?: string;
        sceneActorStyle?: string;
      };

      const cleanTopic = (topic ?? '').trim();
      if (!cleanTopic) {
        res.status(400).json({ error: 'يرجى كتابة موضوع أو فكرة أو سؤال أولاً.' });
        return;
      }

      const safeCategory = (category ?? 'general').trim() || 'general';
      const safeCategoryHint = (categoryHint ?? '').trim();
      const safeCount =
        contentType === 'escalating3'
          ? Math.max(3, Math.min(9, Math.round(Number(count) || 3)))
          : Math.max(1, Math.min(12, Math.round(Number(count) || 3)));
      const requestCount = safeCount <= 3 ? safeCount + 1 : safeCount;
      const cleanAvoidList = Array.isArray(avoidQuestions)
        ? avoidQuestions
            .map((q) => (typeof q === 'string' ? q.trim() : ''))
            .filter(Boolean)
            .slice(-45)
        : [];
      const avoidNormalizedSet = new Set(
        cleanAvoidList.map((q) => normalizeQuestionForDedup(q)).filter(Boolean)
      );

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
          safeCategory === 'math' ||
          /رياضيات|جبر|معادل|كسر|كسور|جذر|جذور|حساب|هندسة|مثلث|مشتق|تكامل/i.test(cleanTopic));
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
        (safeCategory === 'discussion' ||
          /نقاش|جدل|رأي|رأيك|رايك|لو خي|لو خيروك|تفاعل|تعليقات|تفضل|موقف|اجتماعي/i.test(cleanTopic));

      const categoryDirective = safeCategoryHint
        ? `\nالمجال / التصنيف المطلوب الالتزام به بدقة: ${safeCategoryHint}.`
        : '';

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
        CREATIVE_VARIETY_ANGLES[Math.floor(Math.random() * CREATIVE_VARIETY_ANGLES.length)];
      const varietySeed = Math.floor(10000 + Math.random() * 90000);
      const avoidBlock =
        cleanAvoidList.length > 0
          ? `\n\nتنبيه صارم — ممنوع تكرار أو إعادة صياغة أي من الأسئلة التالية التي طُرحت سابقاً:\n${cleanAvoidList
              .map((q, i) => `${i + 1}. ${q}`)
              .join('\n')}\nابتكر أسئلة جديدة ومختلفة كلياً عن القائمة أعلاه.`
          : '';
      const diversityDirective = `${categoryDirective}\nزاوية التنويع المطلوبة لهذا الطلب (#${varietySeed}): ${angleHint}.${avoidBlock}`;

      const promptText = isDialogue
        ? `الموضوع أو القضية للحوار البودكاستي: "${cleanTopic}"
عدد المشاهد الحوارية المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً حوارياً متسلسلاً بنمط «بودكاست ثنائي بين مقدم ومحلل» (Dual-Host Podcast Debate) باللغة العربية الفصيحة القريبة المشوقة لفيديوهات يوتيوب الطويلة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان الفقرة (مثال: الفقرة 1 · الصدمة أو نقطة التحول)
- question: الفكرة الرئيسية أو السؤال المحوري لهذه الفقرة (6 إلى 14 كلمة)
- speakerNames: مصفوفة من اسمين للمتحاورين مثل ["المقدم", "المحلل"] أو اسمين مناسبين للموضوع
- options: مصفوفة من 4 جمل حوارية متبادلة بالترتيب:
  * [0]: جملة قصيرة وذكية يقولها المتحاور الأول
  * [1]: رد أو مداخلة مشوقة من المتحاور الثاني
  * [2]: تعقيب أو مثال مدهش من المتحاور الأول
  * [3]: خلاصة قوية أو مفاجأة من المتحاور الثاني
- correctIndex: 0
- explanationText: خلاصة سريعة أو سؤال للجمهور في التعليقات (أقل من 12 كلمة)`
        : isStoryScene
          ? `موضوع الفيلم الوثائقي أو القصة: "${cleanTopic}"
عدد المشاهد المتسلسلة المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً وثائقياً متسلسلاً (Documentary Storyboard) يحكي قصة متكاملة من البداية إلى الذروة ثم الخاتمة بالعربية الفصيحة المشوقة.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: اسم الفصل والمشهد (مثال: الفصل 1 · البداية الخفية)
- question: جملة السرد الرئيسية التي تروي المشهد بأسلوب وثائقي جذاب (10 إلى 20 كلمة)
- options: مصفوفة من 2 إلى 3 نقاط بصرية مختصرة جداً تظهر على الشاشة (كل نقطة أقل من 7 كلمات)
- correctIndex: 0
- explanationText: حقيقة تاريخية/علمية سريعة أو تعليق ختامي للمشهد (أقل من 12 كلمة)
- sceneCameraMotion: اختر حركة الكاميرا المناسبة للمشهد من: "zoomIn" أو "zoomOut" أو "panLeft" أو "shake"`
          : isZoomMystery
            ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الألغاز البصرية المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} تحدياً بصرياً بنمط «تحدي الصورة المموّهة / الزوم العكسي» (Zoom-Out Mystery Challenge) لعناصر معروفة بصرياً يمكن رسمها بأشكال هندسية واضحة (حيوانات، معالم مشهورة، فواكه، كواكب، أدوات، أعلام، اختراعات).
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: شارة التحدي (مثال: تحدي الزوم 🔎 · جولة 1)
- question: سؤال التخمين البصري القصير (مثال: ما هذا الشيء الظاهر أمامك قبل انكشاف الصورة؟)
- options: مصفوفة من 4 خيارات قصيرة وواضحة ومحددة
- correctIndex: رقم الخيار الصحيح (0..3)
- explanationText: معلومة سريعة ممتعة عن العنصر الصحيح (أقل من 12 كلمة)`
            : isSpotDiff
              ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد تحديات الملاحظة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} تحدياً لقوة الملاحظة بنمط «أوجد الفرق أو الخطأ البصري في المشهد» (Spot the Difference / Error) باللغة العربية.
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: شارة التحدي (مثال: قوة الملاحظة 🆚 · تحدي 1)
- question: سؤال واضح يصف المشهد ويطلب اكتشاف الفرق أو الخطأ الغريب فيه (مثال: ما الشيء المختلف أو الخطأ في مشهد الحديقة؟)
- options: مصفوفة من 4 تفاصيل بصرية محددة وواضحة للمشهد (واحد فقط هو الفرق/الخطأ الحقيقي المرسوم في المشهد)
- correctIndex: رقم الخيار الصحيح (0..3)
- explanationText: توضيح دقيق للمكان أو التفصيل المختلف في الرسم (أقل من 12 كلمة)`
              : isSilhouetteGuess
                ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد ألغاز الظل المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} لغزاً بصرياً بنمط «خمّن من الظل المظلم / خيال الشكل» (Silhouette Mystery Guess) لعناصر ذات شكل خارجي شهير يسهل تمييزه من ظله (حيوان شهير، معلم سياحي عالمي، فاكهة، آلة موسيقية، مركبة، أداة معروفة، أو رياضة).
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: شارة التحدي (مثال: خمّن من الظل 🕶️ · جولة 1)
- question: سؤال التخمين السريع (مثال: ما هذا الشيء المختبئ خلف الظل؟ 👀)
- options: مصفوفة من عنصرين بالضبط بهذا الترتيب:
  * [0]: الإجابة السرية الدقيقة (كلمة إلى 3 كلمات، مثل "برج إيفل" أو "الأسد" أو "جيتار")
  * [1]: تلميح ذكي قصير لا يذكر الاسم (مثل "أطول معلم حديدي في باريس" أو "ملك الغابة")
- correctIndex: 0
- explanationText: حقيقة ممتعة وسريعة عن هذا الشيء (أقل من 12 كلمة)`
                : isConnectionLink
                  ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد تحديات الرابط العجيب: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} لغزاً ذكياً بنمط «ما الرابط المشترك بين هذه الكلمات الأربع؟» (Connection Link).
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: شارة التحدي (مثال: ما الرابط؟ 🔗 · تحدي 1)
- question: سؤال قصير (مثال: ما الرابط الخفي الذي يجمع هذه الكلمات الأربع؟ 🤔)
- options: مصفوفة من 4 كلمات أو أشياء تبدو متباعدة ولكن يربطها رابط ذكي مشترك (كل عنصر كلمة أو كلمتين)
- correctIndex: 0
- explanationText: الإجابة الدقيقة للرابط المشترك التي ستظهر في المنتصف عند الكشف (3 إلى 7 كلمات واضحة ومدهشة)`
                  : isTeamBattle
                    ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد جولات المواجهة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} جولة بنمط «مواجهة الفريقين: الأحمر ضد الأزرق» (Team Battle Red vs Blue) بحيث يطرح التحدي إجابتين متنافستين: إجابة يمثلها الفريق الأحمر وإجابة يمثلها الفريق الأزرق، وواحدة فقط منهما صحيحة أو فائزة.
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: شارة المواجهة (مثال: تحدي الفريقين ⚔️ · جولة 1)
- question: سؤال التحدي المباشر (مثال: أيهما الجواب الصحيح لـ...؟ أو من يتفوق في...؟)
- options: مصفوفة من 4 عناصر بهذا الترتيب الدقيق:
  * [0]: إجابة أو بطاقة الفريق الأحمر (قصيرة وواضحة)
  * [1]: إجابة أو بطاقة الفريق الأزرق (قصيرة وواضحة)
  * [2]: اسم الفريق الأحمر (مثل "الفريق الأحمر" أو "صقور الأحمر")
  * [3]: اسم الفريق الأزرق (مثل "الفريق الأزرق" أو "نسور الأزرق")
- correctIndex: 0 إذا فاز الفريق الأحمر، أو 1 إذا فاز الفريق الأزرق (نوّع بالتساوي بين 0 و 1!)
- explanationText: سبب فوز الفريق الفائز باختصار شديد (أقل من 12 كلمة)`
                    : isBlitzRush
                      ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد أسئلة السرعة المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${mathGuidelines}
${diversityDirective}

أنشئ ${requestCount} سؤالاً سريع الإيقاع جداً بنمط «تحدي السرعة الخاطف — 3 ثوانٍ فقط!» (Blitz Rush 3s).
مهم: اجعل صياغة السؤال قصيرة جداً ومباشرة (5 إلى 10 كلمات) والخيارات الأربعة قصيرة من كلمة إلى كلمتين فقط لكي يتمكن المشاهد من قراءتها والإجابة خلال 3 ثوانٍ!
أرجع مصفوفة JSON فقط (JSON Array)، بحيث يحتوي كل عنصر على:
- badgeText: "⚡ خاطف 3 ثوانٍ · سؤال " متبوعاً برقم السؤال
- question: سؤال مباشر فائق السرعة
- options: 4 خيارات فائقة القصر (1 إلى 2 كلمة لكل خيار)
- correctIndex: رقم الإجابة الصحيحة (0..3)
- explanationText: حقيقة خاطفة في أقل من 8 كلمات`
              : isReminderKaraoke
        ? `الموضوع أو الدعاء أو التذكير المطلوب: "${cleanTopic}"
عدد المشاهد المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً إيمانياً مؤثراً بأسلوب فيديوهات «تذكير خام» (Khaam Reminder) للريلز والشورتس باللغة العربية الفصحى المؤثرة.
تنبيه ديني صارم: إن ذكرت آية قرآنية أو حديثاً شريفاً فاكتبه بدقة تامة، وإلا فاكتب دعاءً أو تذكيراً إيمانياً مأثوراً بصيغة عامة دون اختلاق رواية.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة أنيقة في الأعلى (مثال: تذكير خام ✦ أو سكينة قلب أو دعاء مستجاب)
- question: النص الرئيسي المؤثر الذي سيظهر كلمه بكلمة بأسلوب الكاريوكي (من 10 إلى 24 كلمة قوية تلامس القلب)
- options: مصفوفة فارغة أو مصدر مختصر مثل ["دعاء مأثور"]
- correctIndex: 0
- explanationText: جملة ختامية هادئة أو فائدة إيمانية قصيرة جداً (أقل من 10 كلمات)
- explanationSource: المصدر الموثق إن وجد (مثل: سورة الشرح أو صحيح مسلم أو دعاء جامع)، وإلا اتركها نصاً عاماً مثل (تذكير إيماني)
- reminderMood: اختر أنسب جو بصري من القائمة: "dawnMist" أو "starryNight" أو "goldenDesert" أو "rainCalm" أو "emeraldMosque"`
        : isStickmanScene
          ? `الموضوع أو القصة أو الفكرة المطلوبة: "${cleanTopic}"
عدد المشاهد المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} مشهداً قصصياً/توعوياً مترابطاً لفيديو ستيكمان / أنيمي سريع الإيقاع (Viral Storyboard Reels) باللغة العربية السلسة والمشوقة.
كل مشهد يظهر فيه البطل بحركة وتعابير متفاعلة مع جملة خطّافة (Hook/Narration) ونقاط سريعة تظهر تباعاً.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان المشهد القصير (مثال: المشهد 1 · الصدمة أو القاعدة الذهبية)
- question: جملة السرد الرئيسية التي ينطقها الراوي والشخصية في هذا المشهد (8 إلى 18 كلمة مشوقة)
- options: مصفوفة من 2 إلى 3 نقاط بصرية قصيرة جداً (كل نقطة أقل من 7 كلمات) تدعم المشهد وتظهر بالتتابع
- correctIndex: 0
- explanationText: خلاصة سريعة أو عبرة خاطفة للمشهد (أقل من 10 كلمات، أو فارغ)
- sceneAction: حالة حركة الشخصية المناسبة للمشهد من هذه القيم فقط: "explain" أو "think" أو "shock" أو "celebrate" أو "question" أو "pray"`
          : isOddOneOut
            ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الألغاز المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بصرياً بنمط ترند «أوجد الرمز المختلف» (Odd One Out Grid) باللغة العربية لشورتس يوتيوب وتيك توك.
مهم: اختَر إيموجيات أو رموزاً متقاربة الشكل واللون بصرياً لكي يكون التحدي ممتعاً (مثل: 🍏 و 🍐، أو 😀 و 😃، أو 🐱 و 🐯، أو 🌕 و 🌖).
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة مثيرة (مثال: اختبار النظر · مستوى 1)
- question: تحدٍ سريع (مثال: هل تجد الرمز المختلف خلال 5 ثوانٍ؟ 👀)
- options: مصفوفة من 3 عناصر بالضبط بهذا الترتيب:
  * [0]: الرمز المتكرر المماثل (إيموجي واحد فقط مثل "🍏")
  * [1]: الرمز المختلف الواحد الدخيل (إيموجي واحد متشابه بصرياً مثل "🍐")
  * [2]: عبارة تحفيزية قصيرة (مثل: "ركّز في الصفوف جيداً!")
- correctIndex: 0
- explanationText: تعليق سريع عند الكشف (مثال: أحسنت! كم ثانية استغرقت؟)`
            : isEmojiPuzzle
              ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الألغاز المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} لغزاً بنمط ترند «خمّن من الإيموجي» (Guess by Emoji) باللغة العربية للشورتس.
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة (مثال: تحدي الإيموجي · لغز 1)
- question: سؤال قصير جذاب (مثال: خمّن الدولة من هذه الرموز! أو ما هذا الفيلم الشهير؟)
- options: مصفوفة من 3 عناصر بالضبط بهذا الترتيب:
  * [0]: سلسلة من 2 إلى 4 رموز إيموجي مترابطة تفصل بينها مسافة مثل "🗼 🥐 ⚽" أو "👑 🦁 🌍"
  * [1]: تلميح الفئة فقط بدون حرق الحل مثل "دولة أوروبية" أو "فيلم كرتون" أو "أكلة شعبية"
  * [2]: الحل الصحيح النهائي (كلمة إلى 3 كلمات كحد أقصى مثل "فرنسا" أو "الأسد الملك")
- correctIndex: 0
- explanationText: حقيقة ممتعة أو تحدي المتابعين (أقل من 10 كلمات)`
              : isHigherLower
                ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد التحديات المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} تحدياً بنمط ترند «أعلى أم أقل؟» (Higher or Lower) باللغة العربية بأرقام ومقارنات حقيقية مشوقة (أعمار، أسعار، ارتفاعات، أعداد سكان، سرعات، أو متابعين).
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة (مثال: أعلى أم أقل؟ · جولة 1)
- question: سؤال مقارنة قصير (مثال: أيهما أطول / أغلى / أكثر سكاناً؟ هل الثاني أعلى أم أقل؟)
- options: مصفوفة من 4 عناصر بالضبط بهذا الترتيب:
  * [0]: اسم العنصر الأول المعروف (مثل "برج خليفة")
  * [1]: قيمته الرقمية المختصرة الواضحة (مثل "828 م")
  * [2]: اسم العنصر الثاني المتحدى (مثل "برج إيفل")
  * [3]: القيمة الرقمية الحقيقية للعنصر الثاني (مثل "330 م")
- correctIndex: 0 إذا كانت قيمة العنصر الثاني [3] أعلى من الأول [1]، أو 1 إذا كانت قيمة العنصر الثاني أقل من الأول (تأكد رياضياً من المقارنة 100%!)
- explanationText: حقيقة مختصرة تقارن الرقمين بدقة`
                : isTierList
                  ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد القوائم المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} قائمة بنمط ترند «ترتيب القوة S / A / B / C» (Viral Tier List) مثيرة للنقاش والجدل الإيجابي في التعليقات باللغة العربية.
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة (مثال: تصنيف القوة · تير ليست)
- question: عنوان التصنيف الجدلي (مثال: ترتيب أقوى المنتخبات العربية تاريخياً!)
- options: مصفوفة من 4 عناصر بالضبط تمثل الرتب:
  * [0]: العنصر في رتبة S (الأسطوري الأقوى)
  * [1]: العنصر في رتبة A (الممتاز)
  * [2]: العنصر في رتبة B (القوي)
  * [3]: العنصر في رتبة C (العادي / الأقل)
- correctIndex: 0
- explanationText: عبارة تدعو الجمهور للنقاش في التعليقات (مثال: هل تتفق أم تستبدل رتبة S بغيرها؟)`
                  : isElimination
                    ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الأسئلة المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} سؤالاً بنمط ترند «الأبواب / الإقصاء التدريجي» (4 خيارات يُحذف منها 3 خاطئة تدريجياً حتى يتبقى الفائز الواحد).
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: شارة قصيرة (مثال: الإقصاء التدريجي · جولة 1)
- question: سؤال تشويقي قصير (مثال: خيار واحد فقط ينجو! ما هو...؟)
- options: مصفوفة من 4 خيارات قصيرة ومقنعة
- correctIndex: رقم من 0 إلى 3 للخيار الوحيد الصحيح
- explanationText: سبب نجاة وفوز هذا الخيار باختصار شديد`
                    : isFakeText
                      ? `الموضوع أو القصة المطلوبة: "${cleanTopic}"
عدد المحادثات المطلوبة: ${requestCount}
${diversityDirective}

أنشئ ${requestCount} محادثة شات قصيرة (Fake WhatsApp Text Story) مشوقة تنتهي بمفاجأة أو تناقض.
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للمحادثة
- question: سؤال الخطاف في الأعلى (مثال: هل لاحظت التناقض؟ 👀)
- speakerNames: ["اسم الطرف الأول", "اسم الطرف الثاني"]
- options: 4 رسائل متبادلة بالتناوب (0 و 2 للطرف الأول، 1 و 3 للطرف الثاني)
- correctIndex: 0
- explanationText: تعليق تشويقي قصير للنتيجة`
                      : isStroopTest
                        ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                          ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                            ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                              ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                                ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                                  ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                                    ? `الموضوع أو الفكرة: "${cleanTopic}"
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
                      ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الأسئلة المطلوبة: ${safeCount} (يجب الالتزام بتسلسل المستويات التصاعدي: سهل 👍 -> متوسط 🔔 -> عبقري 1% 💬!)
${mathGuidelines}
${diversityDirective}

أنشئ سلسلة ألغاز تصاعدية بأسلوب «لغز فقط» من ${safeCount} مستويات حقيقية لتحدي الـ 1% بالعربية الفصحى:
- الشريحة الأولى سهلة جداً (يعرفها 90% من الناس) وتحث على اللايك 👍.
- الشرائح الوسطى متوسطة الصعوبة (يعرفها ~40%) وتشوق للاشتراك 🔔.
- الشريحة الأخيرة عبقرية صعبة لا يعرفها إلا 1% فقط وتشجع على التعليق بالنتيجة 💬.
أرجع مصفوفة JSON فقط (JSON Array) بحيث يحتوي كل عنصر على:
- badgeText: "🟢 المستوى 1 · سهل (90%)" ثم "🟡 المستوى 2 · متوسط (40%)" ثم "🔴 المستوى 3 · عبقري (1% فقط)"
- question: نص اللغز القصير والمشوق
- options: مصفوفة من 4 خيارات قصيرة
- correctIndex: رقم الإجابة الصحيحة (0..3)
- explanationText: معلومة ذكية سريعة عن الإجابة
- engagementCtaText: جملة تفاعل قصيرة مناسبة للمستوى (لايك في الأول، اشتراك في الوسط، كم من 3 في الأخير)`
                      : isTrueFalse
        ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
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
          ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد الألغاز المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${diversityDirective}

أنشئ ${requestCount} لغزاً مختلفاً بنمط (3 تلميحات / من أنا؟) باللغة العربية الفصحى المشوقة والمناسبة لفيديوهات يوتيوب شورتس.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: 3 تلميحات · لغز 1)
- question: سؤال قصير ومشوق (مثال: من أنا؟ أو ما هي هذه الدولة؟ أو من هذا العالم؟ - أقل من 10 كلمات)
- options: مصفوفة من 4 عناصر نصية بالضبط بهذا الترتيب:
  * العنصر [0]: التلميح الأول (غريب أو غير مباشر وقصير، أقل من 10 كلمات)
  * العنصر [1]: التلميح الثاني (أقرب قليلاً للحل وقصير، أقل من 10 كلمات)
  * العنصر [2]: التلميح الثالث (تلميح واضح يكاد يكشف الحل، أقل من 10 كلمات)
  * العنصر [3]: الإجابة الصحيحة النهائية (كلمة أو كلمتان فقط، بدون شرح)
- correctIndex: دائماً الرقم 3
- explanationText: حقيقة سريعة ومدهشة عن الإجابة (أقل من 12 كلمة)`
          : isVersus
            ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
عدد المقارنات المطلوبة: ${requestCount}
مستوى الصعوبة: ${diffLabel}
${discussionGuidelines}
${diversityDirective}

أنشئ ${requestCount} تحدياً مختلفاً بنمط (مقارنة VS بين طرفين) باللغة العربية الفصحى السلسة والمناسبة لفيديوهات الشورتس.
أرجع مصفوفة JSON فقط (JSON Array) بدون أي نص إضافي خارج JSON، بحيث يحتوي كل عنصر على:
- badgeText: عنوان قصير للشارة العلوية (مثال: مقارنة VS · تحدي 1)
- question: سؤال مقارنة قصير ومباشر (مثال: أيهما أكبر مساحة؟ أو أيهما أسرع؟ أو أيهما تفضل؟ - أقل من 12 كلمة)
- options: مصفوفة تحتوي اسمَي الطرفين المتنافسين بالضبط (اسمان قصيران واضحان، مثل ["المشتري", "زحل"])
- correctIndex: 0 إذا كان الطرف الأول هو الصحيح/الأقوى/الأكثر اختياراً، أو 1 إذا كان الطرف الثاني (نوّع بين 0 و 1)
- explanationText: معلومة رقمية أو سبب سريع للفوز أو دعوة للنقاش (أقل من 12 كلمة)`
            : isMultiple3
              ? `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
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
              : `الموضوع أو الفكرة المطلوبة: "${cleanTopic}"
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

      type RawQuizItem = {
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

      const quizSystemInstruction = isDialogue
        ? 'أنت معدّ ومخرج حلقات بودكاست حوارية عربية مشوقة بين متحاورَين بآراء ذكية وتبادل سريع واضح.'
        : isStoryScene
          ? 'أنت مخرج أفلام وثائقية عربية تكتب مشاهد مترابطة بصرياً وسرداً تشويقياً متصاعداً.'
          : isReminderKaraoke
            ? 'أنت معدّ تذكيرات إيمانية مؤثرة بأسلوب فيديوهات «تذكير خام» بالعربية الفصحى الهادئة. التزم بالدقة الدينية التامة عند الاستشهاد بالآيات والأحاديث ووجّه القلوب بالسكينة.'
            : isStickmanScene
              ? 'أنت كاتب سيناريو ومخرج ريلز ستيكمان وأنيمي سريعة الإيقاع بالعربية. اجعل المشاهد متسلسلة وجذابة وواضحة للمشاهد خلال ثوانٍ.'
              : 'أنت خبير في إعداد أسئلة المسابقات والنقاشات التفاعلية والتحديات والرياضيات لفيديوهات يوتيوب باللغة العربية. التزم بالدقة والابتكار وتجنب تكرار الأسئلة المستهلكة والاختصار الواضح.';

      const externalQuizPrompt = `${promptText}

تنسيق الإرجاع المطلوب (JSON Object فقط بدون أي نص أو شرح إضافي):
{
  "slides": [
    {
      "badgeText": "...",
      "question": "...",
      "options": ["..."],
      "correctIndex": 0,
      "explanationText": "..."
    }
  ]
}`;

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

      const { data: normalized, provider: usedProvider, model: usedModel } =
        await runTextJsonAcrossProviders({
          geminiTask: async (ai, model, abortSignal) => {
            const schemaProperties: Record<string, unknown> = {
              badgeText: {
                type: Type.STRING,
                description: 'عنوان قصير للشارة العلوية مثل: تحدي المعلومات · سؤال 1',
              },
              question: {
                type: Type.STRING,
                description: 'نص السؤال باللغة العربية واضح ومختصر',
              },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'مصفوفة الخيارات أو التلميحات أو طرفي المقارنة أو سطور الحوار',
              },
              correctIndex: {
                type: Type.INTEGER,
                description: 'رقم فهرس الإجابة الصحيحة',
              },
              explanationText: {
                type: Type.STRING,
                description: 'توضيح مختصر جداً للإجابة الصحيحة',
              },
            };
            if (isFakeText || isDialogue) {
              schemaProperties.speakerNames = {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'اسما طرفي المحادثة أو البودكاست',
              };
            }
            if (isReminderKaraoke) {
              schemaProperties.explanationSource = {
                type: Type.STRING,
                description: 'المصدر الموثق إن وجد',
              };
              schemaProperties.reminderMood = {
                type: Type.STRING,
                description: 'الجو البصري لمشاهد التذكير',
              };
            }
            if (isStickmanScene) {
              schemaProperties.sceneAction = {
                type: Type.STRING,
                description: 'حركة الشخصية في مشهد الستيكمان أو الأنيمي',
              };
            }
            if (isStoryScene) {
              schemaProperties.sceneCameraMotion = {
                type: Type.STRING,
                description: 'حركة الكاميرا: zoomIn أو zoomOut أو panLeft أو shake',
              };
            }

            const response = await ai.models.generateContent({
              model,
              contents: promptText,
              config: {
                abortSignal,
                ...(model.startsWith('gemini-4-') ? {} : { temperature: isMath ? 0.85 : 1.05 }),
                thinkingConfig: {
                  thinkingLevel:
                    model === 'gemini-3.5-flash-lite'
                      ? ThinkingLevel.MINIMAL
                      : ThinkingLevel.LOW,
                },
                systemInstruction: quizSystemInstruction,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: schemaProperties,
                    required: ['badgeText', 'question', 'options', 'correctIndex', 'explanationText'],
                  },
                },
              },
            });
            return response.text ?? '[]';
          },
          externalSystemInstruction: quizSystemInstruction,
          externalUserPrompt: externalQuizPrompt,
          parseAndValidate: (payload) => {
            const rawArray: RawQuizItem[] = Array.isArray(payload)
              ? (payload as RawQuizItem[])
              : payload && typeof payload === 'object'
                ? ((
                    (payload as { slides?: unknown; questions?: unknown; items?: unknown })
                      .slides ??
                    (payload as { questions?: unknown }).questions ??
                    (payload as { items?: unknown }).items ??
                    []
                  ) as RawQuizItem[])
                : [];

            const validRaw = rawArray.filter(
              (item) =>
                item &&
                item.question &&
                (minOpts === 0 || (Array.isArray(item.options) && item.options.length >= minOpts))
            );

            const seenInBatch = new Set(avoidNormalizedSet);
            const uniqueCandidates: RawQuizItem[] = [];
            const fallbackCandidates: RawQuizItem[] = [];

            for (const item of validRaw) {
              const qText = String(item.question || '').trim();
              if (!isDuplicateQuestion(qText, seenInBatch)) {
                uniqueCandidates.push(item);
                seenInBatch.add(normalizeQuestionForDedup(qText));
              } else {
                fallbackCandidates.push(item);
              }
            }

            const chosenRaw = [...uniqueCandidates, ...fallbackCandidates].slice(0, safeCount);

            const items = chosenRaw.map((item, idx) => {
                if (isDialogue) {
                  const opts = [0, 1, 2, 3].map((k) => String(item.options?.[k] ?? '').trim()) as [
                    string,
                    string,
                    string,
                    string,
                  ];
                  const s0 = String(item.speakerNames?.[0] ?? 'المقدم').trim() || 'المقدم';
                  const s1 = String(item.speakerNames?.[1] ?? 'المحلل').trim() || 'المحلل';
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'dialogue' as const,
                    category: safeCategory,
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
                  const validMotions = ['zoomIn', 'zoomOut', 'panLeft', 'shake', 'static'];
                  const rawMotion = String(item.sceneCameraMotion || '').trim();
                  const fallbackMotions = ['zoomIn', 'panLeft', 'zoomOut', 'zoomIn'];
                  const safeMotion = validMotions.includes(rawMotion)
                    ? rawMotion
                    : fallbackMotions[idx % fallbackMotions.length];
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'storyScene' as const,
                    category: safeCategory,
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
                  const rawMood = String(item.reminderMood || reminderMood || 'dawnMist').trim();
                  const validMoods = ['dawnMist', 'starryNight', 'goldenDesert', 'rainCalm', 'emeraldMosque'];
                  const safeMood = validMoods.includes(rawMood) ? rawMood : 'dawnMist';
                  const src = (item.explanationSource ?? item.options?.[0] ?? '').trim();
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'reminderKaraoke' as const,
                    category: safeCategory === 'general' ? 'islamic' : safeCategory,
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
                  const validActions = ['explain', 'think', 'shock', 'celebrate', 'question', 'pray'];
                  const safeAction = validActions.includes(rawAction) ? rawAction : 'explain';
                  const safeActor = sceneActorStyle === 'animeHero' ? 'animeHero' : 'stickman';
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'stickmanScene' as const,
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    string,
                  ];
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'tierList' as const,
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    string,
                  ];
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'clues' as const,
                    category: safeCategory,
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
                  const cIdx = Math.max(
                    0,
                    Math.min(2, Math.round(Number.isFinite(numIdx) ? numIdx : 0))
                  ) as 0 | 1 | 2;
                  return {
                    id: `ai-slide-${Date.now()}-${idx}`,
                    slideType: 'multiple3' as const,
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                    category: safeCategory,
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
                  string,
                ];
                const numIdx = Number(item.correctIndex);
                const cIdx = Math.max(
                  0,
                  Math.min(3, Math.round(Number.isFinite(numIdx) ? numIdx : 0))
                ) as 0 | 1 | 2 | 3;
                const escDiff = isEscalating3
                  ? idx === chosenRaw.length - 1
                    ? ('hard' as const)
                    : idx >= Math.floor(chosenRaw.length / 2)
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
                const rawTarget = (item as { spotDiffTarget?: { xPct?: unknown; yPct?: unknown; radiusPct?: unknown; label?: unknown } }).spotDiffTarget;
                const parsedSpotTarget =
                  isSpotDiff &&
                  rawTarget &&
                  Number.isFinite(Number(rawTarget.xPct)) &&
                  Number.isFinite(Number(rawTarget.yPct))
                    ? {
                        xPct: Math.max(8, Math.min(92, Number(rawTarget.xPct))),
                        yPct: Math.max(8, Math.min(92, Number(rawTarget.yPct))),
                        radiusPct: Math.max(
                          6,
                          Math.min(28, Number.isFinite(Number(rawTarget.radiusPct)) ? Number(rawTarget.radiusPct) : 11)
                        ),
                        label: typeof rawTarget.label === 'string' ? rawTarget.label.trim().slice(0, 32) : '',
                      }
                    : undefined;
                const rawCta = (item as { engagementCtaText?: unknown }).engagementCtaText;
                const escCtaText =
                  isEscalating3 && typeof rawCta === 'string' && rawCta.trim()
                    ? rawCta.trim()
                    : undefined;
                return {
                  id: `ai-slide-${Date.now()}-${idx}`,
                  slideType: resolvedSlideType,
                  ...(escDiff ? { difficulty: escDiff } : {}),
                  ...(escCtaText ? { engagementCtaText: escCtaText, engagementCtaDuration: 2.0 } : {}),
                  category: safeCategory,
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
                          ...(parsedSpotTarget ? { spotDiffTarget: parsedSpotTarget } : {}),
                        }
                      : {}),
                };
              });

            if (items.length === 0) {
              throw new Error(
                'لم يتمكن الذكاء الاصطناعي من توليد أسئلة صالحة، حاول صياغة الفكرة بشكل أوضح.'
              );
            }
            return items;
          },
        });

      res.json({ slides: normalized, provider: usedProvider, model: usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // AI Studio Director: interpret free-form brief + optional raw attached text/questions into a full mixed-format video blueprint
  app.post('/api/ai/compose-studio-brief', async (req, res) => {
    try {
      const {
        brief,
        attachedText,
        aspectRatioPref = 'auto',
        imagePref = 'auto',
        revealImagePref = 'auto',
        voicePref = 'auto',
        avoidQuestions = [],
      } = req.body as {
        brief?: string;
        attachedText?: string;
        aspectRatioPref?: 'auto' | '9:16' | '16:9' | '1:1';
        imagePref?: 'auto' | 'always' | 'none';
        revealImagePref?: 'auto' | 'always' | 'none';
        voicePref?: 'auto' | 'always' | 'none';
        avoidQuestions?: string[];
      };

      const cleanBrief = String(brief || '').trim();
      const cleanAttached = String(attachedText || '').trim().slice(0, 18000);
      if (!cleanBrief && !cleanAttached) {
        res.status(400).json({ error: 'يرجى كتابة طلبك للمخرج الذكي أو إرفاق نص/أسئلة للتحويل.' });
        return;
      }

      const VALID_PRESETS = new Set([
        'marathonGrandArena',
        'neonCyber',
        'goldenQuizShow',
        'luxuryGold',
        'natureEmerald',
        'emerald',
        'islamicAndalusian',
        'documentaryNoir',
        'podcastStudio',
        'atlasGeography',
        'futureObservatory',
        'mysteryVault',
        'ancientHistory',
        'cosmicSpace',
        'modernStudio',
        'channelMath',
        'ramadanLantern',
        'crimsonArena',
        'quizProSignature',
        'darkCinematic',
        'obsidianRoyal',
        'rubyVelvet',
        'cyberGoldHud',
        'desertCrescent',
        'papyrusScroll',
        'midnightCobalt',
        'emeraldMosque',
        'volcanicMagma',
        'neonSynthWave',
        'forestSage',
        'ivoryEditorial',
        'championsNight',
        'lavenderStudio',
        'candyPop3D',
        'quantumPhysics',
        'noirCinema16x9',
      ]);

      const VALID_TYPES = new Set([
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

      const VALID_CATEGORIES = new Set([
        'general',
        'discussion',
        'sports',
        'geography',
        'science',
        'history',
        'islamic',
        'technology',
        'literature',
        'math',
      ]);

      const VALID_VOICES = new Set([
        'Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr',
        'Aoede', 'Leda', 'Orus', 'Callirrhoe', 'Autonoe',
        'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
        'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
        'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird',
        'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
      ]);

      const avoidNormalized = new Set(
        (Array.isArray(avoidQuestions) ? avoidQuestions : [])
          .slice(-40)
          .map((q) => normalizeQuestionForDedup(String(q || '')))
          .filter(Boolean)
      );

      const directorSystemInstruction = `أنت "المخرج الذكي الشامل" في استوديو إنتاج فيديوهات مسابقات وألغاز عربية احترافية (YouTube Shorts 9:16 و YouTube Long-Form 16:9 و 1:1).
مهمتك قراءة طلب المستخدم بدقة (حتى لو طلب خلطة مكونة من عدة أنواع: مثلاً لغز تحقيق + أوجد المختلف + كلمة مخفية + سؤال 4 خيارات + مشهد قصصي + كشف اللغز وصور توضيحية)، وإذا أرفق المستخدم أسئلة أو نصاً تقوم باستخراجها وإعادة صياغتها وتنسيقها وتكميل الناقص (مثل كشف اللغز والتلميحات وتصنيف كل فقرة للأنسب) ضمن خطة إخراجية واحدة جاهزة للتنفيذ الفوري.

قواعد تنسيق الشرائح الدقيقة (مهم جداً للالتزام ببنية كل نوع):
1) "clues" (لغز / تحقيق / 3 تلميحات):
   options = [تلميح 1, تلميح 2, تلميح 3, الحل الصحيح القصير], correctIndex = 3, explanationText = "كشف اللغز: شرح واضح وممتع لسبب الحل", visualPromptHint = وصف لغز بصري للمشهد, revealVisualHint = وصف مشهد كشف اللغز والدليل القاطع.
2) "multiple" (4 خيارات):
   options = [خيار 0, خيار 1, خيار 2, خيار 3], correctIndex = 0..3, explanationText = توضيح كشف الجواب.
3) "multiple3" (3 خيارات):
   options = [خيار 0, خيار 1, خيار 2, ""], correctIndex = 0..2.
4) "trueFalse" (صح أم خطأ):
   options = ["صحيح", "خطأ", "", ""], correctIndex = 0 (صحيح) أو 1 (خطأ).
5) "oddOneOut" (أوجد المختلف):
   options = [الرمز المتكرر مثل "🍎", الرمز المختلف الدقيق مثل "🍅", تلميح قصير, ""], correctIndex = 1.
6) "wordCipher" (كلمة مخفية / شبكة بصرية):
   options = [الكلمة السرية مثل "القدس", تلميح ذكي, "5 حروف", ""], correctIndex = 0, cipherVisualMode = "opticalGrid".
7) "memoryFlash" (اختبار الذاكرة الخاطفة):
   options = ["⚡ 🔥 💎 🦁 👑 🚀 🎯 🌙 🧩", "💎", "3", ""], correctIndex = 0.
8) "emojiPuzzle" (لغز الإيموجي):
   options = ["🔴 🏜️ 🚀", تلميح بسيط, "المريخ", ""], correctIndex = 2.
9) "connectionLink" (الرابط السري):
   options = [كلمة 1, كلمة 2, كلمة 3, الرابط المشترك], correctIndex = 3.
10) "versus" أو "wouldYouRather":
   options = [الطرف الأول, الطرف الثاني, سؤال المقارنة أو نسبة مثل "68", ""], correctIndex = 0 أو 1.
11) "storyScene" / "quoteCard" / "dialogue" / "stickmanScene":
   استخدمها عند طلب قصة أو حوار أو مشهد تمهيدي أو فاصل أو حكمة؛ options تحتوي على أسطر قصيرة مساندة (حتى 4 أسطر)، explanationText تلخيص الفكرة.

قواعد التصميم والإخراج:
- aspectRatio: اختر "16:9" إذا طلب فيديو طويل/ماراثون/أفقي أو كان عدد الفقرات >= 8، و"9:16" للشورتس/التيك توك/الريلز السريعة، إلا إذا فضّل المستخدم نسبة محددة: (${aspectRatioPref}).
- presetId: اختر من القائمة فقط: marathonGrandArena, neonCyber, goldenQuizShow, luxuryGold, natureEmerald, emerald, islamicAndalusian, documentaryNoir, podcastStudio, atlasGeography, futureObservatory, mysteryVault, ancientHistory, cosmicSpace, modernStudio, channelMath, ramadanLantern, crimsonArena, quizProSignature, darkCinematic, obsidianRoyal, rubyVelvet, cyberGoldHud, desertCrescent, emeraldMosque, midnightCobalt, championsNight, quantumPhysics, noirCinema16x9.
- wideLayoutMode: إذا 16:9 استخدم "tvSidebar" للعرض التلفزيوني، وإلا "centered".
- preferredAiVoice: اختر من: Kore, Puck, Charon, Fenrir, Zephyr, Aoede, Leda, Orus, Callirrhoe, Autonoe, Enceladus, Iapetus, Umbriel, Algieba, Despina, Erinome, Algenib, Rasalgethi, Laomedeia, Achernar, Alnilam, Schedar, Gacrux, Pulcherrima, Achird, Zubenelgenubi, Vindemiatrix, Sadachbia, Sadaltager, Sulafat (Charon/Orus/Algieba للوثائقي والماراثون، Puck/Sadachbia/Laomedeia للشورتس السريع، Aoede/Gacrux للقصص، Achernar للإسلامي).
- engagementCtaText: أضف عبارات تفاعل ذكية متباعدة (لايك على فقرة سهلة، اشتراك بالمنتصف، تعليق في الفقرة الأخيرة أو قبل الأخيرة) دون مبالغة.
- إذا طلب المستخدم صور توضيحية أو ألغاز بصرية/كشف لغز: اجعل shouldGenerateImages=true و/أو shouldGenerateRevealImages=true واكتب visualPromptHint و revealVisualHint عربية دقيقة لكل لغز.
- إذا أرفق المستخدم أسئلة جاهزة في النص المرفق، التزم باستيرادها كاملة بالترتيب وتنسيقها وتحسين التلميحات وكشف اللغز لكل منها (ما لم يطلب الإضافة عليها).`;

      const directorUserPrompt = `طلب المستخدم للمخرج الذكي:
"${cleanBrief || 'صمّم وحوّل الأسئلة المرفقة إلى فيديو مسابقات احترافي متكامل مع كشف اللغز والصور والصوت.'}"

${cleanAttached ? `--- النص / الأسئلة / الملف المرفق للاستيراد أو التحويل ---\n${cleanAttached}\n--- نهاية المرفق ---\n` : ''}
تفضيلات إضافية من الاستوديو:
- نسبة الأبعاد المطلوبة: ${aspectRatioPref}
- صور توضيحية للأسئلة/الألغاز: ${imagePref}
- صور توضيحية لكشف اللغز: ${revealImagePref}
- التعليق الصوتي بالذكاء: ${voicePref}
${avoidNormalized.size > 0 ? `- تجنّب تكرار هذه الأسئلة الموجودة بالمشروع: ${Array.from(avoidNormalized).slice(0, 12).join(' | ')}` : ''}

أخرج خطة الإنتاج الكاملة بصيغة JSON مطابقة للمخطط المطلوب بالكامل.`;

      interface RawDirectorPayload {
        projectTitle?: string;
        directorSummary?: string;
        aspectRatio?: string;
        presetId?: string;
        wideLayoutMode?: string;
        preferredAiVoice?: string;
        timingProfile?: string;
        introHookText?: string;
        introBumperSubtitle?: string;
        endCardText?: string;
        endCtaStyle?: string;
        insertMidRollEvery?: number;
        shouldGenerateImages?: boolean;
        shouldGenerateRevealImages?: boolean;
        shouldGenerateVoice?: boolean;
        slides?: Array<Record<string, unknown>>;
      }

      const { data: plan, provider: usedProvider, model: usedModel } =
        await runTextJsonAcrossProviders<RawDirectorPayload>({
          geminiTask: async (ai, model, abortSignal) => {
            const response = await ai.models.generateContent({
              model,
              contents: directorUserPrompt,
              config: {
                abortSignal,
                ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.9 }),
                thinkingConfig: {
                  thinkingLevel:
                    model === 'gemini-3.5-flash-lite'
                      ? ThinkingLevel.MINIMAL
                      : ThinkingLevel.LOW,
                },
                systemInstruction: directorSystemInstruction,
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
                          options: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          correctIndex: { type: Type.INTEGER },
                          explanationText: { type: Type.STRING },
                          cipherVisualMode: { type: Type.STRING },
                          engagementCtaText: { type: Type.STRING },
                          commentBaitCliffhanger: { type: Type.BOOLEAN },
                          visualPromptHint: { type: Type.STRING },
                          revealVisualHint: { type: Type.STRING },
                          sceneDurationSec: { type: Type.NUMBER },
                          speakerNames: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          sceneAction: { type: Type.STRING },
                          reminderMood: { type: Type.STRING },
                        },
                        required: [
                          'slideType',
                          'badgeText',
                          'question',
                          'options',
                          'correctIndex',
                          'explanationText',
                        ],
                      },
                    },
                  },
                  required: [
                    'projectTitle',
                    'directorSummary',
                    'aspectRatio',
                    'presetId',
                    'introHookText',
                    'endCardText',
                    'slides',
                  ],
                },
              },
            });
            return response.text ?? '{}';
          },
          externalSystemInstruction: directorSystemInstruction,
          externalUserPrompt: `${directorUserPrompt}\n\nأعد JSON Object يحتوي على المفاتيح: projectTitle, directorSummary, aspectRatio, presetId, wideLayoutMode, preferredAiVoice, timingProfile, introHookText, introBumperSubtitle, endCardText, endCtaStyle, insertMidRollEvery, shouldGenerateImages, shouldGenerateRevealImages, shouldGenerateVoice, slides (مصفوفة كل عنصر بها slideType, category, difficulty, badgeText, question, options, correctIndex, explanationText, cipherVisualMode, engagementCtaText, visualPromptHint, revealVisualHint).`,
          parseAndValidate: (payload) => {
            const rawObj = (
              payload && typeof payload === 'object' && !Array.isArray(payload)
                ? payload
                : Array.isArray(payload)
                  ? { slides: payload }
                  : {}
            ) as RawDirectorPayload;

            const rawSlides = Array.isArray(rawObj.slides) ? rawObj.slides : [];
            const normalizedSlides = rawSlides
              .map((raw, idx) => {
                if (!raw || typeof raw !== 'object') return null;
                const q = String(raw.question || '').trim();
                if (!q) return null;
                const st = VALID_TYPES.has(String(raw.slideType || ''))
                  ? String(raw.slideType)
                  : 'multiple';
                const cat = VALID_CATEGORIES.has(String(raw.category || ''))
                  ? String(raw.category)
                  : 'general';
                const diff =
                  raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium';
                const arr = Array.isArray(raw.options)
                  ? raw.options.map((x) => String(x || '').trim())
                  : [];
                const opts: [string, string, string, string] = [
                  arr[0] || '',
                  arr[1] || '',
                  arr[2] || '',
                  arr[3] || '',
                ];
                let cIdx = Math.max(0, Math.min(3, Math.round(Number(raw.correctIndex) || 0)));
                if (st === 'clues') {
                  if (!opts[3]) opts[3] = String(raw.explanationText || 'الحل').trim();
                  cIdx = 3;
                } else if (st === 'trueFalse') {
                  opts[0] = opts[0] || 'صحيح';
                  opts[1] = opts[1] || 'خطأ';
                  opts[2] = '';
                  opts[3] = '';
                  cIdx = cIdx === 1 ? 1 : 0;
                } else if (st === 'multiple3') {
                  opts[0] = opts[0] || 'خيار 1';
                  opts[1] = opts[1] || 'خيار 2';
                  opts[2] = opts[2] || 'خيار 3';
                  opts[3] = '';
                  cIdx = Math.min(2, cIdx);
                } else if (st === 'oddOneOut') {
                  cIdx = 1;
                } else if (st === 'wordCipher') {
                  cIdx = 0;
                } else if (st === 'emojiPuzzle') {
                  cIdx = 2;
                } else if (st === 'connectionLink') {
                  cIdx = 3;
                }

                return {
                  slideType: st,
                  category: cat,
                  difficulty: diff,
                  badgeText: String(raw.badgeText || `فقرة ${idx + 1}`).trim(),
                  question: q,
                  options: opts,
                  correctIndex: cIdx as 0 | 1 | 2 | 3,
                  explanationText: String(raw.explanationText || '').trim(),
                  ...(st === 'wordCipher'
                    ? { cipherVisualMode: raw.cipherVisualMode === 'tiles' ? 'tiles' : 'opticalGrid' }
                    : {}),
                  ...(raw.engagementCtaText
                    ? { engagementCtaText: String(raw.engagementCtaText).trim() }
                    : {}),
                  ...(raw.commentBaitCliffhanger === true ? { commentBaitCliffhanger: true } : {}),
                  ...(raw.visualPromptHint
                    ? { visualPromptHint: String(raw.visualPromptHint).trim() }
                    : {}),
                  ...(raw.revealVisualHint
                    ? { revealVisualHint: String(raw.revealVisualHint).trim() }
                    : {}),
                  ...(typeof raw.sceneDurationSec === 'number' &&
                  Number.isFinite(raw.sceneDurationSec)
                    ? { sceneDurationSec: raw.sceneDurationSec }
                    : {}),
                  ...(Array.isArray(raw.speakerNames) && raw.speakerNames.length >= 2
                    ? {
                        speakerNames: [
                          String(raw.speakerNames[0] || 'المقدم').trim(),
                          String(raw.speakerNames[1] || 'المحلل').trim(),
                        ],
                      }
                    : {}),
                  ...(raw.sceneAction ? { sceneAction: String(raw.sceneAction).trim() } : {}),
                  ...(raw.reminderMood ? { reminderMood: String(raw.reminderMood).trim() } : {}),
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
              .slice(0, 60);

            if (normalizedSlides.length === 0) {
              throw new Error('لم يتمكن المخرج الذكي من بناء شرائح صالحة، حاول توضيح طلبك أكثر.');
            }

            const finalRatio =
              aspectRatioPref !== 'auto'
                ? aspectRatioPref
                : rawObj.aspectRatio === '16:9' || rawObj.aspectRatio === '1:1' || rawObj.aspectRatio === '9:16'
                  ? rawObj.aspectRatio
                  : normalizedSlides.length >= 8
                    ? '16:9'
                    : '9:16';

            const finalPreset = VALID_PRESETS.has(String(rawObj.presetId || ''))
              ? String(rawObj.presetId)
              : finalRatio === '16:9'
                ? 'marathonGrandArena'
                : 'neonCyber';

            const finalVoice = VALID_VOICES.has(String(rawObj.preferredAiVoice || ''))
              ? String(rawObj.preferredAiVoice)
              : finalRatio === '16:9'
                ? 'Charon'
                : 'Puck';

            const wantsImages =
              imagePref === 'always'
                ? true
                : imagePref === 'none'
                  ? false
                  : Boolean(rawObj.shouldGenerateImages);

            const wantsReveal =
              revealImagePref === 'always'
                ? true
                : revealImagePref === 'none'
                  ? false
                  : Boolean(rawObj.shouldGenerateRevealImages);

            const wantsVoice =
              voicePref === 'always'
                ? true
                : voicePref === 'none'
                  ? false
                  : rawObj.shouldGenerateVoice !== false;

            return {
              projectTitle:
                String(rawObj.projectTitle || '').trim() ||
                cleanBrief.slice(0, 48) ||
                `إنتاج المخرج الذكي (${normalizedSlides.length} فقرات)`,
              directorSummary:
                String(rawObj.directorSummary || '').trim() ||
                `تم تصميم ${normalizedSlides.length} فقرات متنوعة جاهزة للنشر.`,
              aspectRatio: finalRatio,
              presetId: finalPreset,
              wideLayoutMode:
                finalRatio === '16:9'
                  ? rawObj.wideLayoutMode === 'centered'
                    ? 'centered'
                    : 'tvSidebar'
                  : 'centered',
              preferredAiVoice: finalVoice,
              timingProfile:
                rawObj.timingProfile === 'fastShorts' ||
                rawObj.timingProfile === 'balanced' ||
                rawObj.timingProfile === 'marathonLong'
                  ? rawObj.timingProfile
                  : finalRatio === '9:16' && normalizedSlides.length <= 5
                    ? 'fastShorts'
                    : normalizedSlides.length >= 10
                      ? 'marathonLong'
                      : 'balanced',
              introHookText:
                String(rawObj.introHookText || '').trim() ||
                'هل تنجح في حل جميع الفقرات حتى النهاية؟ 🔥',
              introBumperSubtitle: String(rawObj.introBumperSubtitle || '').trim() || undefined,
              endCardText:
                String(rawObj.endCardText || '').trim() ||
                `كم نقطة حققت من ${normalizedSlides.length}؟ اكتب نتيجتك بالتعليقات 🏆`,
              endCtaStyle:
                rawObj.endCtaStyle === 'youtubeBar' ||
                rawObj.endCtaStyle === 'likeAndSubscribe' ||
                rawObj.endCtaStyle === 'commentChallenge' ||
                rawObj.endCtaStyle === 'seamlessLoop'
                  ? rawObj.endCtaStyle
                  : 'commentChallenge',
              insertMidRollEvery:
                typeof rawObj.insertMidRollEvery === 'number' &&
                Number.isFinite(rawObj.insertMidRollEvery)
                  ? Math.max(0, Math.min(12, Math.round(rawObj.insertMidRollEvery)))
                  : normalizedSlides.length >= 10
                    ? 5
                    : 0,
              shouldGenerateImages: wantsImages,
              shouldGenerateRevealImages: wantsReveal,
              shouldGenerateVoice: wantsVoice,
              slides: normalizedSlides,
            };
          },
        });

      res.json({ plan, provider: usedProvider, model: usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Consult AI to plan a diverse question bank (e.g., 100 or 200 questions split across subtopics)
  app.post('/api/ai/advise-bank', async (req, res) => {
    try {
      const { categoryLabel, targetCount, userMessage, existingSubtopics } = req.body as {
        categoryLabel?: string;
        targetCount?: number;
        userMessage?: string;
        existingSubtopics?: string[];
      };

      const safeTarget = Math.max(10, Math.min(500, Math.round(Number(targetCount) || 100)));
      const cleanCat = (categoryLabel || 'ثقافة عامة').trim();
      const cleanMsg = (userMessage || '').trim() || `أريد تجهيز ${safeTarget} سؤال متنوع في مجال ${cleanCat}`;
      const prevTopics = Array.isArray(existingSubtopics) ? existingSubtopics.slice(0, 12).join('، ') : '';

      const advisePrompt = `أنت مستشار محتوى لقنوات يوتيوب شورتس العربية.
المستخدم يريد بناء بنك ذاكرة كبير (${safeTarget} سؤال) في مجال: "${cleanCat}".
رسالة المستخدم: "${cleanMsg}"
${prevTopics ? `المحاور المقترحة مسبقاً: ${prevTopics}` : ''}

استشر المستخدم بأسلوب ودي مختصر (3-4 جمل) واقترح عليه خطة عملية تتضمن 6 إلى 8 محاور فرعية متنوعة ومحددة تضمن عدم تكرار الأسئلة عند توليد ${safeTarget} سؤالاً.
أرجع JSON فقط بالشكل التالي:
{
  "reply": "رد استشاري مختصر بالعربية يخاطب المستخدم ويقترح الخطة ويسأله إن كان يوافق أو يحب تعديلها",
  "subtopics": ["محور فرعي 1", "محور فرعي 2", "محور فرعي 3", "محور فرعي 4", "محور فرعي 5", "محور فرعي 6"]
}`;

      const sysInst =
        'أنت مستشار تخطيط محتوى مسابقات عربية على يوتيوب شورتس. ردودك عملية وواضحة ومختصرة.';

      const { data: plan } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: advisePrompt,
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.9 }),
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: sysInst,
        externalUserPrompt: advisePrompt,
        parseAndValidate: (payload) => {
          const obj = (payload && typeof payload === 'object' ? payload : {}) as {
            reply?: unknown;
            subtopics?: unknown;
          };
          const reply =
            typeof obj.reply === 'string' && obj.reply.trim()
              ? obj.reply.trim()
              : `أقترح تقسيم الـ ${safeTarget} سؤالاً في "${cleanCat}" إلى هذه المحاور المتنوعة لضمان عدم التكرار. هل نبدأ التوليد الآن أم تحب تعديل المحاور؟`;
          const subtopics = Array.isArray(obj.subtopics)
            ? obj.subtopics
                .map((s) => (typeof s === 'string' ? s.trim() : ''))
                .filter(Boolean)
                .slice(0, 10)
            : [];
          return { reply, subtopics };
        },
      });

      res.json(plan);
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Generate Animated Multi-Character 3D Story Script & Scenes
  app.post('/api/ai/generate-story', async (req, res) => {
    try {
      const { topic, tone, sceneCount, characters, locations } = req.body as {
        topic?: string;
        tone?: string;
        sceneCount?: number;
        characters?: Array<{ id?: string; name?: string; roleTitle?: string }>;
        locations?: Array<{ id?: string; label?: string; subtitle?: string }>;
      };
      const cleanTopic = (topic ?? '').trim();
      if (!cleanTopic) {
        res.status(400).json({ error: 'يرجى كتابة موضوع القصة أو الحوار أولاً.' });
        return;
      }

      const safeScenesCount = Math.max(2, Math.min(6, Math.round(Number(sceneCount) || 3)));
      const safeTone = (tone ?? '').trim() || 'قصة إسلامية هادفة';

      const defaultChars = [
        { id: 'wise_narrator', name: 'الراوي الحكيم', roleTitle: 'راوي القصة' },
        { id: 'elder_scholar', name: 'الشيخ أبو الفضل', roleTitle: 'عالم وتاجر أمين' },
        { id: 'honest_merchant', name: 'طارق الأمين', roleTitle: 'الشاب التاجر الصادق' },
        { id: 'young_seeker', name: 'زيد المتعلم', roleTitle: 'باحث عن الحكمة' },
      ];
      const safeChars =
        Array.isArray(characters) && characters.length > 0
          ? characters
              .filter((c) => c && typeof c.id === 'string' && c.id.trim())
              .map((c) => ({
                id: String(c.id).trim(),
                name: String(c.name || c.id).trim(),
                roleTitle: String(c.roleTitle || 'شخصية').trim(),
              }))
          : defaultChars;

      const defaultLocs = [
        { id: 'loc_ancient_souq', label: 'سوق المدينة والميزان', subtitle: 'سوق تراثي' },
        { id: 'loc_historic_mosque', label: 'رحاب المسجد التراثي', subtitle: 'صحن مسجد' },
        { id: 'loc_scholar_majlis', label: 'مجلس العلم والمخطوطات', subtitle: 'مكتبة تراثية' },
        { id: 'loc_desert_caravan', label: 'الواحة والقافلة ليلاً', subtitle: 'صحراء مضاءة بالنجوم' },
        { id: 'loc_modern_studio', label: 'استوديو الحوار الحديث', subtitle: 'حوار معاصر' },
      ];
      const safeLocs =
        Array.isArray(locations) && locations.length > 0
          ? locations
              .filter((l) => l && typeof l.id === 'string' && l.id.trim())
              .map((l) => ({
                id: String(l.id).trim(),
                label: String(l.label || l.id).trim(),
                subtitle: String(l.subtitle || '').trim(),
              }))
          : defaultLocs;

      const charIds = safeChars.map((c) => c.id);
      const locIds = safeLocs.map((l) => l.id);

      const promptText = `الموضوع المطلوب تحويله إلى قصة مصورة متحركة متعددة الشخصيات: "${cleanTopic}"
الأسلوب الدرامي المطلوب: ${safeTone}
عدد المشاهد المطلوبة: ${safeScenesCount} مشاهد

الشخصيات المتاحة (استخدم فقط المعرّفات التالية في characterIds و speakerId):
${safeChars.map((c) => `- id: "${c.id}" | الاسم: ${c.name} (${c.roleTitle})`).join('\n')}

الأماكن المتاحة (استخدم فقط المعرّفات التالية في locationId):
${safeLocs.map((l) => `- id: "${l.id}" | المكان: ${l.label}${l.subtitle ? ` (${l.subtitle})` : ''}`).join('\n')}

قواعد التأليف الإلزامية:
1. ممنوع وضع أي أسئلة مسابقات أو خيارات A/B/C/D؛ هذا فيديو سينمائي قصصي حواري بالكامل.
2. قسّم القصة إلى ${safeScenesCount} مشاهد مترابطة (تمهيد -> حوار وتطور -> ذروة وعبرة مؤثرة).
3. في كل مشهد ضع سطرين إلى 3 أسطر حوار قصيرة وقوية باللغة العربية الفصحى المؤثرة (كل سطر بين 8 و 22 كلمة ليناسب الدبلجة الصوتية السريعة والواضحة في الشورتس).
4. اختر لكل مشهد أنسب locationId، وحركة كاميرا (zoomIn | zoomOut | panLeft | panRight | breathing)، وجو مؤثرات (goldenDust | lanternGlow | starlight | rain | none).
5. في كل سطر حوار حدد:
   - speakerId من قائمة الشخصيات أعلاه
   - position: ("right" أو "left" أو "center") بحيث يتوزع المتحاورون بذكاء على الشاشة
   - expression: ("calm" أو "happy" أو "serious" أو "surprised")
6. أرجع JSON Object صالح فقط وفق المخطط المحدد.`;

      const storySysInst =
        'أنت مخرج وكاتب سيناريو محترف لأفلام الشورتس القصصية الإسلامية والتربوية 3D. تكتب حوارات عربية مؤثرة ومركزة تناسب الإلقاء الصوتي المباشر.';

      const validMotions = ['zoomIn', 'zoomOut', 'panLeft', 'panRight', 'breathing'] as const;
      const validAtmospheres = ['none', 'goldenDust', 'starlight', 'lanternGlow', 'rain'] as const;
      const validPositions = ['right', 'left', 'center'] as const;
      const validExpressions = ['calm', 'happy', 'serious', 'surprised'] as const;
      const validTransitions = ['fade', 'zoomFade', 'wipeGold'] as const;

      const { data: storyPayload, provider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: promptText,
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.92 }),
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: storySysInst,
        externalUserPrompt: `${promptText}\n\nأرجع JSON Object يحتوي على storyTitle, endMoralTitle, endMoralSubtitle, scenes.`,
        parseAndValidate: (payload) => {
          const obj = (payload && typeof payload === 'object' ? payload : {}) as {
            storyTitle?: unknown;
            endMoralTitle?: unknown;
            endMoralSubtitle?: unknown;
            scenes?: unknown;
          };
          const rawScenes = Array.isArray(obj.scenes) ? obj.scenes : [];
          if (rawScenes.length === 0) {
            throw new Error('لم يُرجع الذكاء الاصطناعي مشاهد صالحة.');
          }

          const stamp = Date.now();
          const scenes = rawScenes.slice(0, 6).map((scRaw, sIdx) => {
            const sc = (scRaw && typeof scRaw === 'object' ? scRaw : {}) as Record<string, unknown>;
            const rawLoc = typeof sc.locationId === 'string' ? sc.locationId.trim() : '';
            const locationId = locIds.includes(rawLoc)
              ? rawLoc
              : locIds[sIdx % locIds.length];

            const rawCharIds = Array.isArray(sc.characterIds)
              ? sc.characterIds
                  .map((id) => (typeof id === 'string' ? id.trim() : ''))
                  .filter((id) => charIds.includes(id))
              : [];

            const rawLines = Array.isArray(sc.lines) ? sc.lines : [];
            const lines = rawLines
              .map((lnRaw, lIdx) => {
                const ln = (lnRaw && typeof lnRaw === 'object' ? lnRaw : {}) as Record<
                  string,
                  unknown
                >;
                const text = typeof ln.text === 'string' ? ln.text.trim() : '';
                if (!text) return null;
                const spRaw = typeof ln.speakerId === 'string' ? ln.speakerId.trim() : '';
                const speakerId = charIds.includes(spRaw)
                  ? spRaw
                  : rawCharIds[lIdx % Math.max(1, rawCharIds.length)] ?? charIds[0];
                const posRaw = typeof ln.position === 'string' ? ln.position.trim() : '';
                const position = (validPositions as readonly string[]).includes(posRaw)
                  ? (posRaw as 'left' | 'center' | 'right')
                  : (validPositions[lIdx % 3] as 'left' | 'center' | 'right');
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
                text: cleanTopic,
              });
            }

            const castSet = new Set(rawCharIds);
            for (const l of lines) {
              if (castSet.size < 3) castSet.add(l.speakerId);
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
                ? motRaw
                : validMotions[sIdx % validMotions.length],
              atmosphere: (validAtmospheres as readonly string[]).includes(atmRaw)
                ? atmRaw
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
              typeof obj.storyTitle === 'string' && obj.storyTitle.trim()
                ? obj.storyTitle.trim()
                : cleanTopic.slice(0, 60),
            endMoralTitle:
              typeof obj.endMoralTitle === 'string' && obj.endMoralTitle.trim()
                ? obj.endMoralTitle.trim()
                : 'القيمُ الصادقةُ ترفعُ صاحبها في الدنيا والآخرة',
            endMoralSubtitle:
              typeof obj.endMoralSubtitle === 'string' && obj.endMoralSubtitle.trim()
                ? obj.endMoralSubtitle.trim()
                : 'شاركنا رأيك في التعليقات واشترك لمزيد من القصص الهادفة',
            scenes,
          };
        },
      });

      res.json({ ...storyPayload, provider });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Generate Arabic TTS Voiceover WAV via Gemini 3.8 Flash Lite TTS
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const { text, voiceName, style } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
      };

      const rawText = (text ?? '').trim();
      const cleanText = normalizeLatexToSpokenArabic(rawText) || rawText;
      if (!cleanText) {
        res.status(400).json({ error: 'النص المطلوب تحويله إلى صوت فارغ.' });
        return;
      }

      const allowedVoices = [
        'Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr',
        'Aoede', 'Leda', 'Orus', 'Callirrhoe', 'Autonoe',
        'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
        'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
        'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird',
        'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
      ];
      const chosenVoice = allowedVoices.includes(voiceName ?? '') ? voiceName! : 'Kore';

      const response = await runWithModelFallback(
        'tts',
        ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'],
        (ai, model, abortSignal) =>
          ai.models.generateContent({
            model,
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
              abortSignal,
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: chosenVoice,
                  },
                },
              },
            },
          })
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const base64Audio = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!base64Audio) {
        res.status(500).json({ error: 'تعذر توليد الصوت من النموذج حالياً.' });
        return;
      }

      // If model returns raw L16 PCM, wrap it in a standard 24kHz mono 16-bit WAV header
      let finalDataUrl = `data:${mimeType};base64,${base64Audio}`;
      if (mimeType.includes('L16') || mimeType.includes('pcm')) {
        const pcmBuf = Buffer.from(base64Audio, 'base64');
        const rateMatch = mimeType.match(/rate=(\d+)/);
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        const wavHeader = Buffer.alloc(44);
        wavHeader.write('RIFF', 0);
        wavHeader.writeUInt32LE(36 + pcmBuf.length, 4);
        wavHeader.write('WAVE', 8);
        wavHeader.write('fmt ', 12);
        wavHeader.writeUInt32LE(16, 16); // PCM chunk size
        wavHeader.writeUInt16LE(1, 20); // PCM format
        wavHeader.writeUInt16LE(1, 22); // Mono
        wavHeader.writeUInt32LE(sampleRate, 24);
        wavHeader.writeUInt32LE(sampleRate * 2, 28); // Byte rate
        wavHeader.writeUInt16LE(2, 32); // Block align
        wavHeader.writeUInt16LE(16, 34); // Bits per sample
        wavHeader.write('data', 36);
        wavHeader.writeUInt32LE(pcmBuf.length, 40);
        const wavBase64 = Buffer.concat([wavHeader, pcmBuf]).toString('base64');
        finalDataUrl = `data:audio/wav;base64,${wavBase64}`;
      }

      res.json({
        dataUrl: finalDataUrl,
        quota: getTtsQuotaSnapshot(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'tts');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
        quota: getTtsQuotaSnapshot(),
      });
    }
  });

  // Generate AI YouTube Publishing Kit (Title, Description, Hashtags, Tags, Pinned Comment)
  app.post('/api/ai/generate-publish-kit', async (req, res) => {
    try {
      const { questions, aspectRatio, hookText, mode } = req.body as {
        questions?: Array<{
          question?: string;
          options?: string[];
          correctIndex?: number;
          explanationText?: string;
        }>;
        aspectRatio?: '9:16' | '16:9' | '1:1';
        hookText?: string;
        mode?: 'quiz' | 'story';
      };

      const validQuestions = Array.isArray(questions)
        ? questions.filter((q) => (q?.question ?? '').trim().length > 0).slice(0, 15)
        : [];
      if (validQuestions.length === 0) {
        res.status(400).json({ error: 'لا توجد محتويات صالحة لتوليد بيانات النشر.' });
        return;
      }

      const isShorts = aspectRatio !== '16:9';
      const isStoryKit = mode === 'story';
      const summaryLines = validQuestions
        .map((q, i) => {
          const opts = Array.isArray(q.options) ? q.options.filter(Boolean).join(' / ') : '';
          return `${i + 1}) ${String(q.question).trim()}${opts ? ` [${opts}]` : ''}`;
        })
        .join('\n');

      const promptText = isStoryKit
        ? `لدينا فيديو قصة وحوار سينمائي 3D هادف باللغة العربية بصيغة ${isShorts ? 'YouTube Shorts (عمودي 9:16)' : 'YouTube أفقي (16:9)'}.
${hookText?.trim() ? `عنوان القصة: ${hookText.trim()}\n` : ''}مشاهد وحوارات القصة:
${summaryLines}

المطلوب إنشاء حزمة نشر يوتيوب احترافية وجذابة باللغة العربية، بصيغة JSON فقط تحتوي الحقول التالية:
- title: عنوان درامي مشوق يثير الفضول للعبرة (أقل من 55 حرفاً${isShorts ? '، مع إضافة #Shorts في نهايته' : ''})
- titleVariants: مصفوفة من 3 عناوين متنافسة بأساليب فيروسية مختلفة (الأول بأسلوب "تشويق"، الثاني بأسلوب "عبرة"، الثالث بأسلوب "حوار مفاجئ")، كل كائن يحتوي { angle, title } وكل عنوان أقل من 55 حرفاً${isShorts ? ' مع #Shorts' : ''}
- description: وصف متكامل يبرز قيمة القصة ويدعو للاشتراك والتعليق، مع الهاشتاغات المناسبة في نهايته
- hashtags: مصفوفة من 5 إلى 8 هاشتاغات عربية وإنجليزية مناسبة مثل #قصص #حكمة #تربية #شورتس
- tags: مصفوفة من 8 إلى 12 كلمة مفتاحية قوية للبحث بدون علامة #
- pinnedComment: تعليق تفاعلي قصير ومؤثر يدعو المشاهد لمشاركة العبرة أو رأيه في القصة`
        : `لدينا فيديو مسابقة أسئلة باللغة العربية بصيغة ${isShorts ? 'YouTube Shorts (عمودي 9:16)' : 'YouTube أفقي (16:9)'}.
${hookText?.trim() ? `عبارة البداية (Hook): ${hookText.trim()}\n` : ''}الأسئلة الموجودة في الفيديو:
${summaryLines}

المطلوب إنشاء حزمة نشر احترافية باللغة العربية تزيد نسبة النقر والتعليقات على يوتيوب، بصيغة JSON فقط تحتوي الحقول التالية:
- title: عنوان جذاب ومشوق (أقل من 55 حرفاً${isShorts ? '، مع إضافة #Shorts في نهايته' : ''})
- titleVariants: مصفوفة من 3 عناوين متنافسة بأساليب فيروسية مختلفة (الأول بأسلوب "تحدي 1%"، الثاني بأسلوب "فضول"، الثالث بأسلوب "اختبار ذكاء/سرعة")، كل كائن يحتوي { angle, title } وكل عنوان أقل من 55 حرفاً${isShorts ? ' مع #Shorts' : ''}
- description: وصف متكامل وجذاب للجمهور يوضح التحدي ويدعو للاشتراك والتفاعل، مع تضمين الهاشتاغات المناسبة في نهايته
- hashtags: مصفوفة من 5 إلى 8 هاشتاغات عربية وإنجليزية مناسبة تبدأ بـ # (مثل #شورتس #أسئلة #تحدي)
- tags: مصفوفة من 8 إلى 12 كلمة مفتاحية قوية للبحث في يوتيوب بدون علامة #
- pinnedComment: تعليق تفاعلي قصير وممتع جاهز للتثبيت تحت الفيديو يدفع المشاهدين لكتابة نتيجتهم في التعليقات`;

      const kitSystemInstruction =
        'أنت خبير سيو يوتيوب وصناعة محتوى شورتس المسابقات باللغة العربية. اكتب عناوين عالية النقر بدون حشو، وأوصافاً طبيعية، وتعليقات تفاعلية ذكية.';

      const { data: kitData, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: promptText,
            config: {
              abortSignal,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: kitSystemInstruction,
        externalUserPrompt: `${promptText}\n\nأرجع JSON Object صالح فقط بالحقول: title, titleVariants, description, hashtags, tags, pinnedComment.`,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            title?: string;
            titleVariants?: Array<{ angle?: string; title?: string }>;
            description?: string;
            hashtags?: string[];
            tags?: string[];
            pinnedComment?: string;
          };
          if (!parsed.title && !parsed.description) {
            throw new Error('استجابة حزمة النشر غير مكتملة.');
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
            title: (parsed.title || 'اختبر ذكاءك في هذا التحدي! #Shorts').trim().slice(0, 100),
            titleVariants,
            description: (parsed.description || '').trim(),
            hashtags,
            tags,
            pinnedComment: (
              parsed.pinnedComment || 'كم إجابة صحيحة جبت؟ اكتب نتيجتك في التعليقات 👇'
            ).trim(),
          };
        },
      });

      res.json({
        ...kitData,
        provider: usedProvider,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Translate an entire quiz video project cleanly into a global target language
  app.post('/api/ai/translate-project', async (req, res) => {
    try {
      const { targetLang, projectName, templateTexts, slides } = req.body as {
        targetLang?: string;
        projectName?: string;
        templateTexts?: {
          introHookText?: string;
          introHookBadge?: string;
          introBumperSubtitle?: string;
          endCardText?: string;
          endCtaText?: string;
          endCommentPollText?: string;
          scoreBoardLabel?: string;
        };
        slides?: Array<{
          badgeText?: string;
          question?: string;
          options?: string[];
          explanationText?: string;
        }>;
      };

      const langMap: Record<string, string> = {
        en: 'English',
        fr: 'French (Français)',
        es: 'Spanish (Español)',
        tr: 'Turkish (Türkçe)',
        de: 'German (Deutsch)',
        ar: 'Arabic (العربية)',
      };
      const targetName = langMap[String(targetLang || '').toLowerCase()] || '';
      if (!targetName) {
        res.status(400).json({ error: 'اللغة المستهدفة غير مدعومة.' });
        return;
      }

      const rawSlides = Array.isArray(slides) ? slides.slice(0, 20) : [];
      if (rawSlides.length === 0) {
        res.status(400).json({ error: 'لا توجد شرائح لترجمتها.' });
        return;
      }

      const payloadToTranslate = {
        projectName: String(projectName || '').slice(0, 120),
        introHookText: String(templateTexts?.introHookText || '').slice(0, 140),
        introHookBadge: String(templateTexts?.introHookBadge || '').slice(0, 80),
        introBumperSubtitle: String(templateTexts?.introBumperSubtitle || '').slice(0, 120),
        endCardText: String(templateTexts?.endCardText || '').slice(0, 120),
        endCtaText: String(templateTexts?.endCtaText || '').slice(0, 100),
        endCommentPollText: String(templateTexts?.endCommentPollText || '').slice(0, 140),
        scoreBoardLabel: String(templateTexts?.scoreBoardLabel || '').slice(0, 80),
        slides: rawSlides.map((s) => ({
          badgeText: String(s?.badgeText || ''),
          question: String(s?.question || ''),
          options: Array.isArray(s?.options) ? s.options.slice(0, 4).map((o) => String(o ?? '')) : ['', '', '', ''],
          explanationText: String(s?.explanationText || ''),
        })),
      };

      const promptText = `You are a native YouTube Shorts quiz localization director.
Translate and naturally adapt the following JSON quiz video payload into fluent, punchy ${targetName} suitable for fast-paced short-form video viewers.
CRITICAL RULES:
1. Keep the exact same number of slides (${rawSlides.length}) and the exact same 4-item options order per slide so correctIndex stays 100% accurate.
2. Keep formulas wrapped in $...$ or LaTeX untouched, and keep numbers/emojis intact.
3. Keep hook/question/options concise so they fit cleanly on a 9:16 mobile video frame without overflow.
4. Translate empty fields as empty strings "".

Input JSON:
${JSON.stringify(payloadToTranslate)}`;

      const sysInst = `Translate quiz video copy into punchy, natural ${targetName}. Return valid JSON only matching the requested schema.`;

      const { data: translated, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: promptText,
            config: {
              abortSignal,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: sysInst,
        externalUserPrompt: `${promptText}\n\nReturn ONLY a valid JSON object matching the input structure.`,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            projectName?: string;
            introHookText?: string;
            introHookBadge?: string;
            introBumperSubtitle?: string;
            endCardText?: string;
            endCtaText?: string;
            endCommentPollText?: string;
            scoreBoardLabel?: string;
            slides?: Array<{
              badgeText?: string;
              question?: string;
              options?: unknown[];
              explanationText?: string;
            }>;
          };
          if (!Array.isArray(parsed.slides) || parsed.slides.length === 0) {
            throw new Error('لم يتم إرجاع شرائح مترجمة صالحة.');
          }
          return {
            projectName: typeof parsed.projectName === 'string' ? parsed.projectName.trim() : undefined,
            introHookText: typeof parsed.introHookText === 'string' ? parsed.introHookText.trim() : undefined,
            introHookBadge: typeof parsed.introHookBadge === 'string' ? parsed.introHookBadge.trim() : undefined,
            introBumperSubtitle:
              typeof parsed.introBumperSubtitle === 'string'
                ? parsed.introBumperSubtitle.trim()
                : undefined,
            endCardText: typeof parsed.endCardText === 'string' ? parsed.endCardText.trim() : undefined,
            endCtaText: typeof parsed.endCtaText === 'string' ? parsed.endCtaText.trim() : undefined,
            endCommentPollText:
              typeof parsed.endCommentPollText === 'string' ? parsed.endCommentPollText.trim() : undefined,
            scoreBoardLabel:
              typeof parsed.scoreBoardLabel === 'string' ? parsed.scoreBoardLabel.trim() : undefined,
            slides: parsed.slides.map((s) => ({
              badgeText: typeof s?.badgeText === 'string' ? s.badgeText.trim() : undefined,
              question: String(s?.question ?? '').trim(),
              options: Array.isArray(s?.options)
                ? s.options.slice(0, 4).map((o) => String(o ?? '').trim())
                : [],
              explanationText:
                typeof s?.explanationText === 'string' ? s.explanationText.trim() : undefined,
            })),
          };
        },
      });

      res.json({
        ...translated,
        provider: usedProvider,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Generate 3 Viral Retention Hooks + 1 Seamless Loop Bridge Line
  app.post('/api/ai/generate-hooks', async (req, res) => {
    try {
      const { questions, topic } = req.body as {
        questions?: Array<{ question?: string }>;
        topic?: string;
      };

      const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 140) : '';
      const validQuestions = Array.isArray(questions)
        ? questions
            .map((q) => String(q?.question ?? '').trim())
            .filter(Boolean)
            .slice(0, 8)
        : [];

      if (validQuestions.length === 0 && !cleanTopic) {
        res.status(400).json({ error: 'أضف سؤالاً واحداً على الأقل أو موضوعاً لتوليد الهوكات.' });
        return;
      }

      const contextLines =
        validQuestions.length > 0
          ? validQuestions.map((q, idx) => `${idx + 1}) ${q}`).join('\n')
          : `الموضوع العام: ${cleanTopic}`;

      const promptText = `لدينا فيديو كويز سريع (Shorts/Reels) باللغة العربية.
${cleanTopic ? `الموضوع: ${cleanTopic}\n` : ''}الأسئلة:
${contextLines}

المطلوب إنشاء JSON يحتوي فقط على:
- hooks: مصفوفة من 3 جمل افتتاحية (Hooks) فيروسية قصيرة جداً (أقل من 9 كلمات لكل جملة) تمنع المشاهد من التمرير في أول ثانية (فضول، تحدي نادر، أو قاعدة 90%).
- loopBridge: جملة قصيرة جداً (أقل من 8 كلمات) تربط نهاية الفيديو ببدايته لإعادة المشاهدة تلقائياً (مثل: "بس لحظة.. عرفت جواب أول سؤال؟").`;

      const sysInst =
        'أنت خبير نمو فيديوهات YouTube Shorts وTikTok باللغة العربية. اكتب هوكات مشوقة ومباشرة أقل من 9 كلمات بدون حشو أو مقدمات.';

      const { data: hooksData, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: promptText,
            config: {
              abortSignal,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction: sysInst,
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: sysInst,
        externalUserPrompt: `${promptText}\n\nأرجع JSON Object صالح فقط بالحقول: hooks (مصفوفة 3 نصوص) و loopBridge (نص).`,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            hooks?: unknown[];
            loopBridge?: string;
          };
          const hooks = Array.isArray(parsed.hooks)
            ? parsed.hooks
                .map((h) => String(h ?? '').trim())
                .filter(Boolean)
                .slice(0, 3)
            : [];
          if (hooks.length === 0) {
            throw new Error('لم يتم إرجاع هوكات صالحة.');
          }
          return {
            hooks,
            loopBridge: (
              String(parsed.loopBridge || '').trim() ||
              'بس لحظة.. لاحظت السر في السؤال الأول؟'
            ).slice(0, 90),
          };
        },
      });

      res.json({
        ...hooksData,
        provider: usedProvider,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  const sanitizeSvgPayload = (rawSvg: string): string => {
    const cleaned = String(rawSvg || '')
      .replace(/<\?xml[\s\S]*?\?>/gi, '')
      .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
      .trim();
    const match = cleaned.match(/<svg[\s\S]*<\/svg>/i);
    return match ? match[0] : '';
  };

  app.post('/api/ai/generate-puzzle-svg', async (req, res) => {
    try {
      const { question, categoryLabel, hint } = req.body as {
        question?: string;
        categoryLabel?: string;
        hint?: string;
      };
      const cleanQuestion = String(question || '').trim();
      if (!cleanQuestion) {
        res.status(400).json({ error: 'يرجى كتابة نص السؤال أولاً لتوليد رسم اللغز.' });
        return;
      }

      const svgSystemInstruction =
        'You are an expert flat-vector geometric illustrator. Output valid JSON with a clean, colorful, recognizable <svg viewBox="0 0 600 450" xmlns="http://www.w3.org/2000/svg"> illustration representing the quiz subject without revealing the answer as written text.';

      const svgUserPrompt = `Quiz Question (Arabic): ${cleanQuestion}
${categoryLabel ? `Category: ${String(categoryLabel).trim()}\n` : ''}${hint ? `Visual clue hint: ${String(hint).trim()}\n` : ''}
Create a vivid, high-contrast vector illustration SVG (viewBox="0 0 600 450") for a blurred-image mystery quiz card:
- Start with a rich multi-stop <defs><linearGradient> background covering the 600x450 canvas.
- Draw 6 to 15 clean geometric shapes (<circle>, <rect>, <path>, <polygon>, <ellipse>) with strong distinct colors, shadows, or metallic highlights depicting the main subject of the question cleanly.
- STRICT RULE: NEVER include any <text> or <tspan> or written words/letters/numbers inside the SVG so the viewer isn't spoiled.
- NEVER include <script>, event attributes, or external URLs.
Return JSON object with fields:
- svg: the complete <svg viewBox="0 0 600 450" xmlns="http://www.w3.org/2000/svg">...</svg> string
- title: brief 2-4 word Arabic description of the artwork`;

      const { data: svgResult, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: svgUserPrompt,
            config: {
              abortSignal,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction: svgSystemInstruction,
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: svgSystemInstruction,
        externalUserPrompt: `${svgUserPrompt}\n\nReturn ONLY valid JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            svg?: string;
            title?: string;
          };
          const safeSvg = sanitizeSvgPayload(parsed.svg || '');
          if (!safeSvg) {
            throw new Error('لم يكتمل رسم الشكل التوضيحي.');
          }
          return {
            svg: safeSvg,
            title: String(parsed.title || 'صورة لغز بالذكاء').trim().slice(0, 60),
          };
        },
      });

      res.json({
        svg: svgResult.svg,
        title: svgResult.title,
        provider: usedProvider,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  app.post('/api/ai/generate-scene-svg', async (req, res) => {
    try {
      const { question, mode, categoryLabel, hint } = req.body as {
        question?: string;
        mode?: 'documentary' | 'spotDiff' | 'silhouette';
        categoryLabel?: string;
        hint?: string;
      };
      const cleanQuestion = String(question || '').trim();
      if (!cleanQuestion) {
        res.status(400).json({ error: 'يرجى كتابة نص المشهد أو السؤال أولاً لتوليد الرسم.' });
        return;
      }

      const safeMode: 'documentary' | 'spotDiff' | 'silhouette' =
        mode === 'spotDiff' ? 'spotDiff' : mode === 'silhouette' ? 'silhouette' : 'documentary';
      const svgSystemInstruction =
        safeMode === 'spotDiff'
          ? 'You are a flat-vector puzzle illustrator. Output valid JSON containing a crisp <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> split-scene (left half vs right half separated by a crisp vertical divider at x=480) where one subtle visual element matches the requested error/difference.'
          : safeMode === 'silhouette'
            ? 'You are an iconic flat-vector silhouette illustrator. Output valid JSON containing a centered, crisp colorful vector object <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> on a COMPLETELY TRANSPARENT background (NO full-canvas background rectangle) so the outer contour of the object forms a clear, instantly recognizable silhouette when alpha-masked.'
            : 'You are an editorial documentary storyboard vector illustrator. Output valid JSON containing a cinematic widescreen <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg"> illustration representing the scene without any text spoilers.';

      const svgUserPrompt =
        safeMode === 'spotDiff'
          ? `Spot-the-Difference Challenge (Arabic): ${cleanQuestion}
${categoryLabel ? `Category: ${String(categoryLabel).trim()}\n` : ''}${hint ? `Exact visual difference to clearly depict between the two halves: ${String(hint).trim()}\n` : ''}
Create a widescreen 960x540 SVG illustration with a clear left panel (x: 16..464) and right panel (x: 496..944) showing a recognizable scene with 10-20 crisp colorful geometric shapes (<rect>, <circle>, <ellipse>, <polygon>, <path>), where the right half has the exact subtle difference described above.
- STRICT RULE: NEVER include any <text> or <tspan> or letters/numbers inside the SVG.
- NEVER include <script>, event attributes, or external URLs.
Return JSON: {"svg": "<svg viewBox=\\"0 0 960 540\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>", "title": "..."}`
          : safeMode === 'silhouette'
            ? `Silhouette Mystery Subject: ${cleanQuestion}
${categoryLabel ? `Category: ${String(categoryLabel).trim()}\n` : ''}${hint ? `Extra visual clue: ${String(hint).trim()}\n` : ''}
Create a crisp 960x540 vector SVG illustrating ONLY this single iconic subject centered in the frame (occupying roughly x: 240..720, y: 60..480) with vivid rich colors:
- CRITICAL RULE: Background MUST remain 100% TRANSPARENT! Do NOT draw any full-width background <rect> or backdrop circle behind the subject, because the app alpha-masks the SVG to create a mystery shadow before revealing its full colors!
- Make the outer contour super clear and iconic (distinct ears/wings/towers/wheels/petals/handle) with 8-18 clean shapes.
- STRICT RULE: NEVER include any <text> or <tspan> inside the SVG.
- NEVER include <script>, event attributes, or external URLs.
Return JSON: {"svg": "<svg viewBox=\\"0 0 960 540\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>", "title": "..."}`
            : `Documentary Scene (Arabic): ${cleanQuestion}
${categoryLabel ? `Category: ${String(categoryLabel).trim()}\n` : ''}${hint ? `Scene key detail: ${String(hint).trim()}\n` : ''}
Create a cinematic widescreen editorial vector scene SVG (viewBox="0 0 960 540"):
- Start with a rich dramatic atmospheric <defs><linearGradient> background covering 960x540.
- Draw 10 to 20 layered clean geometric/silhouette shapes (<circle>, <rect>, <path>, <polygon>, <ellipse>) with depth, lighting glow, and strong storytelling composition.
- STRICT RULE: NEVER include any <text> or <tspan> or written words/numbers inside the SVG.
- NEVER include <script>, event attributes, or external URLs.
Return JSON: {"svg": "<svg viewBox=\\"0 0 960 540\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>", "title": "..."}`;

      const { data: svgResult, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: svgUserPrompt,
            config: {
              abortSignal,
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction: svgSystemInstruction,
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: svgSystemInstruction,
        externalUserPrompt: `${svgUserPrompt}\n\nReturn ONLY valid JSON: {"svg": "<svg ...>...</svg>", "title": "..."}`,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            svg?: string;
            title?: string;
          };
          const safeSvg = sanitizeSvgPayload(parsed.svg || '');
          if (!safeSvg) {
            throw new Error('لم يكتمل رسم المشهد التوضيحي.');
          }
          return {
            svg: safeSvg,
            title: String(
              parsed.title ||
                (safeMode === 'spotDiff'
                  ? 'تحدي أوجد الفرق'
                  : safeMode === 'silhouette'
                    ? 'ظل لغز غامض'
                    : 'مشهد وثائقي')
            )
              .trim()
              .slice(0, 60),
          };
        },
      });

      res.json({
        svg: svgResult.svg,
        title: svgResult.title,
        provider: usedProvider,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Prepare Arabic spoken TTS text (preserves exact words & meaning, adds only clarifying diacritics)
  app.post('/api/ai/prepare-tts-text', async (req, res) => {
    try {
      const { question, options, answer } = req.body as {
        question?: string;
        options?: string[];
        answer?: string;
      };

      const cleanQ = typeof question === 'string' ? question.trim().slice(0, 600) : '';
      const cleanOpts = Array.isArray(options)
        ? options.slice(0, 4).map((o) => String(o ?? '').trim().slice(0, 250))
        : [];
      const cleanAns = typeof answer === 'string' ? answer.trim().slice(0, 350) : '';

      if (!cleanQ && cleanOpts.every((o) => !o) && !cleanAns) {
        res.status(400).json({ error: 'أرسل نصاً واحداً على الأقل لتجهيز النطق الصوتي.' });
        return;
      }

      const ttsSysInstruction =
        'أنت مدقق لغوي متخصص في ضبط النطق العربي الفصيح (التشكيل الصوتي الصحيح فقط) لمحركات التحويل الصوتي (TTS). أضف التشكيل اللازم لمنع اللبس في النطق (خاصة الأفعال المبنية للمجهول، الأسماء التاريخية والشرعية، الأعلام، والألفاظ المتشابهة) دون تغيير أي كلمة أو معنى أو إضافة كلمات جديدة. اترك الرموز والأرقام واضحة ومقروءة بالعربية.';

      const ttsPrompt = `اضبط التشكيل الصوتي بدقة للنصوص التالية لتقرأها ناطقة عربية بفصاحة ووضوح دون أي تغيير في الكلمات أو المعنى:
السؤال: ${cleanQ || '(فارغ)'}
الخيارات: ${JSON.stringify(cleanOpts)}
الإجابة: ${cleanAns || '(فارغ)'}

أرجع JSON فقط بالشكل التالي:
{
  "spokenQuestion": "...",
  "spokenOptions": ["...", "...", "...", "..."],
  "spokenAnswer": "..."
}`;

      const { data: result, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: ttsPrompt,
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.15 }),
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction: ttsSysInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  spokenQuestion: { type: Type.STRING },
                  spokenOptions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  spokenAnswer: { type: Type.STRING },
                },
                required: ['spokenQuestion', 'spokenOptions', 'spokenAnswer'],
              },
            },
          });
          return response.text ?? '{}';
        },
        externalSystemInstruction: ttsSysInstruction,
        externalUserPrompt: ttsPrompt,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            spokenQuestion?: string;
            spokenOptions?: string[];
            spokenAnswer?: string;
          };
          const outOpts = [0, 1, 2, 3].map((idx) => {
            const orig = cleanOpts[idx] ?? '';
            if (!orig) return '';
            const candidate = String(parsed.spokenOptions?.[idx] ?? '').trim();
            return candidate || orig;
          });
          return {
            spokenQuestion: cleanQ ? String(parsed.spokenQuestion || cleanQ).trim() : '',
            spokenOptions: outOpts,
            spokenAnswer: cleanAns ? String(parsed.spokenAnswer || cleanAns).trim() : '',
          };
        },
      });

      res.json({ ...result, provider: usedProvider });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Align Arabic reminder/recitation audio words to timestamps using Gemini audio transcription
  app.post('/api/ai/align-reminder-audio', async (req, res) => {
    try {
      const { audioDataUrl, expectedText, durationSec } = req.body as {
        audioDataUrl?: string;
        expectedText?: string;
        durationSec?: number;
      };

      const cleanText = typeof expectedText === 'string' ? expectedText.trim().slice(0, 1500) : '';
      const words = cleanText.split(/\s+/).filter(Boolean);
      if (!audioDataUrl || typeof audioDataUrl !== 'string' || !audioDataUrl.includes(',')) {
        res.status(400).json({ error: 'ارفع أو سجّل ملفاً صوتياً أولاً للمزامنة.' });
        return;
      }
      if (words.length === 0) {
        res.status(400).json({ error: 'اكتب نص الدعاء أو الآية أولاً قبل المزامنة.' });
        return;
      }

      const [header, base64Data] = audioDataUrl.split(',', 2);
      const mimeMatch = header.match(/data:([^;]+);base64/i);
      const mimeType = mimeMatch?.[1] || 'audio/wav';
      const totalDur = typeof durationSec === 'number' && durationSec > 0 ? durationSec : 6;

      const alignPrompt = `استمع جيداً لهذا الملف الصوتي العربي ومدته الإجمالية تقريباً ${totalDur.toFixed(2)} ثانية.
الكلمات المتوقعة بالترتيب (${words.length} كلمة):
${words.map((w, i) => `${i + 1}. ${w}`).join('\n')}

أرجع مصفوفة JSON تحتوي على توقيت بداية ونهاية كل كلمة بالثواني (من 0 إلى ${totalDur.toFixed(2)}) مطابقة تماماً لنفس الكلمات وبنفس الترتيب حتى يتزامن الكاريوكي مع صوت القارئ.`;

      const response = await runWithModelFallback(
        'text',
        ['gemini-3.5-transcribe', 'gemini-4-hydrogen'],
        (ai, model, abortSignal) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Data,
                  },
                },
                { text: alignPrompt },
              ],
            },
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-')
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  timings: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        word: { type: Type.STRING },
                        startSec: { type: Type.NUMBER },
                        endSec: { type: Type.NUMBER },
                      },
                      required: ['word', 'startSec', 'endSec'],
                    },
                  },
                },
                required: ['timings'],
              },
            },
          })
      );

      const rawText = (response.text ?? '{}').trim();
      const parsed = extractJsonPayload(rawText) as {
        timings?: Array<{ word?: string; startSec?: number; endSec?: number }>;
      };
      const rawTimings = Array.isArray(parsed.timings) ? parsed.timings : [];
      if (rawTimings.length === 0) {
        res.status(502).json({ error: 'لم يتمكن النموذج من استخراج توقيت الكلمات من الصوت.' });
        return;
      }

      const normalized = words.map((word, idx) => {
        const src = rawTimings[idx];
        const fallbackStart = (idx / words.length) * totalDur;
        const fallbackEnd = ((idx + 1) / words.length) * totalDur;
        const startSec =
          typeof src?.startSec === 'number' && Number.isFinite(src.startSec)
            ? Math.max(0, Math.min(totalDur, src.startSec))
            : fallbackStart;
        const endSec =
          typeof src?.endSec === 'number' && Number.isFinite(src.endSec)
            ? Math.max(startSec + 0.08, Math.min(totalDur, src.endSec))
            : Math.max(startSec + 0.12, fallbackEnd);
        return { word, startSec, endSec };
      });

      res.json({ timings: normalized });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Generate grounded, non-fabricated Evidence & Fact card for reveal screen
  app.post('/api/ai/generate-evidence', async (req, res) => {
    try {
      const { question, correctAnswer, categoryLabel } = req.body as {
        question?: string;
        correctAnswer?: string;
        categoryLabel?: string;
      };

      const cleanQ = typeof question === 'string' ? question.trim().slice(0, 500) : '';
      const cleanAns = typeof correctAnswer === 'string' ? correctAnswer.trim().slice(0, 250) : '';
      if (!cleanQ || !cleanAns) {
        res.status(400).json({ error: 'السؤال والإجابة الصحيحة مطلوبان لتوليد بطاقة الدليل والمعلومة.' });
        return;
      }

      const evidenceSys = `أنت باحث علمي وتاريخي وشرعي دقيق جداً. مهمتك كتابة بطاقة "دليل ومعلومة" مختصرة تظهر للمشاهد بعد كشف الإجابة الصحيحة.
قواعد صارمة جداً:
1. لا تختلق أبداً أي آية قرآنية أو حديث نبوي أو رقم آية أو اسم كتاب أو تاريخ إذا لم تكن متأكداً منه بنسبة 100%.
2. إذا لم تكن متأكداً من نص المصدر أو المرجع الدقيق، اجعل الحقل source فارغاً تماماً واكتب فقط المعلومة المؤكدة بإيجاز أو اجعل confident: false.
3. اجعل fact مختصرة ومباشرة (أقل من 16 كلمة) ومفيدة للمشاهد في فيديو شورتس.
4. اجعل source اسم مرجع قصير ومؤكد فقط عند اليقين (مثال: "سورة البقرة - آية 255" أو "صحيح البخاري" أو "تاريخ الطبري" أو اتركه فارغاً "").`;

      const evidencePrompt = `التصنيف: ${categoryLabel || 'ثقافة عامة'}
السؤال: ${cleanQ}
الإجابة الصحيحة: ${cleanAns}

أرجع JSON فقط:
{
  "fact": "معلومة موثقة مختصرة (أقل من 16 كلمة)",
  "source": "المصدر المؤكد فقط أو نص فارغ إذا لم يكن هناك مرجع قطعي",
  "confident": true,
  "suggestedDuration": 4
}`;

      const { data: result, provider: usedProvider } = await runTextJsonAcrossProviders({
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: evidencePrompt,
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.25 }),
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction: evidenceSys,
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
          return response.text ?? '{}';
        },
        externalSystemInstruction: evidenceSys,
        externalUserPrompt: evidencePrompt,
        parseAndValidate: (payload) => {
          const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
            fact?: string;
            source?: string;
            confident?: boolean;
            suggestedDuration?: number;
          };
          const confident = parsed.confident !== false;
          const fact = String(parsed.fact || '').trim().slice(0, 220);
          const source = confident ? String(parsed.source || '').trim().slice(0, 90) : '';
          const suggestedDuration = Math.max(
            2,
            Math.min(10, Math.round(Number(parsed.suggestedDuration) || 4))
          );
          if (!fact) {
            return {
              fact: '',
              source: '',
              confident: false,
              suggestedDuration: 4,
            };
          }
          return { fact, source, confident, suggestedDuration };
        },
      });

      res.json({ ...result, provider: usedProvider });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // Generate a complete connected multi-episode Quiz Series in 1 click
  app.post('/api/ai/generate-series', async (req, res) => {
    try {
      const {
        presetId,
        seriesTitle,
        customTopic,
        episodeCount,
        questionsPerEpisode,
        difficulty,
        category,
        categoryHint,
        includeCliffhanger,
        avoidQuestions,
      } = req.body as {
        presetId?: string;
        seriesTitle?: string;
        customTopic?: string;
        episodeCount?: number;
        questionsPerEpisode?: number;
        difficulty?: string;
        category?: string;
        categoryHint?: string;
        includeCliffhanger?: boolean;
        avoidQuestions?: string[];
      };

      const safeEpCount = Math.max(2, Math.min(25, Math.round(Number(episodeCount) || 4)));
      const safeQPerEp = Math.max(1, Math.min(15, Math.round(Number(questionsPerEpisode) || 3)));
      const allowedCategories = new Set([
        'general',
        'discussion',
        'sports',
        'geography',
        'science',
        'history',
        'islamic',
        'technology',
        'literature',
        'math',
      ]);
      const safeCategory = allowedCategories.has(String(category || ''))
        ? String(category)
        : 'general';
      const cleanTopic = (customTopic || seriesTitle || 'سلسلة مسابقات معرفية').trim().slice(0, 200);
      const diffLabel = (difficulty || 'متوسط').trim();
      const useCliffhanger = includeCliffhanger !== false;

      const cleanAvoid = Array.isArray(avoidQuestions)
        ? avoidQuestions.map((q) => String(q ?? '').trim()).filter(Boolean).slice(0, 60)
        : [];
      const avoidNormSet = new Set(cleanAvoid.map((q) => normalizeQuestionForDedup(q)));
      const avoidBlock =
        cleanAvoid.length > 0
          ? `\nممنوع تكرار أو إعادة صياغة أي سؤال من الأسئلة الموجودة مسبقاً التالية:\n${cleanAvoid
              .map((q, idx) => `${idx + 1}. ${q}`)
              .join('\n')}`
          : '';

      const seriesSystem = `أنت كاتب ومنتج سلاسل مسابقات عربية احترافية لقنوات YouTube Shorts.
تلتزم بالدقة التاريخية والشرعية والعلمية 100% ولا تختلق أي معلومة أو آية أو حديث غير مؤكد.
يجب أن تكون الحلقات متصلة ومتدرجة موضوعياً، ولكل حلقة عنوان واضح مرقّم وسلاسة تشويقية.`;

      const seriesPrompt = `المطلوب إنشاء سلسلة مسابقات متكاملة ومترابطة الحلقات.
نوع السلسلة: ${presetId || 'custom'} — الموضوع: "${cleanTopic}"
التصنيف: ${categoryHint || safeCategory}
عدد الحلقات المطلوب: ${safeEpCount} حلقات مرقمة ومرتبطة زمنياً أو موضوعياً.
عدد الأسئلة في كل حلقة: ${safeQPerEp} أسئلة مختلفة كلياً من نمط 4 خيارات.
مستوى الصعوبة: ${diffLabel}
${useCliffhanger ? 'أضف في كل حلقة (ما عدا الأخيرة أو كتشويق عام) جملة episodeCliffhanger قصيرة مشوقة للحلقة القادمة (أقل من 10 كلمات).' : ''}
${avoidBlock}

لكل سؤال:
- badgeText: شارة قصيرة (مثال: الحلقة 1 · سؤال 1)
- question: سؤال واضح ومباشر (أقل من 15 كلمة)
- options: 4 خيارات قصيرة بالضبط
- correctIndex: رقم من 0 إلى 3
- explanationText: معلومة موثقة ومختصرة جداً (أقل من 14 كلمة)
- explanationSource: مصدر قصير وموثق إذا كان مؤكداً 100% وإلا نص فارغ ""

أرجع JSON فقط بالشكل التالي:
{
  "seriesTitle": "عنوان السلسلة",
  "episodes": [
    {
      "episodeNumber": 1,
      "title": "عنوان الحلقة 1",
      "subtitle": "محور الحلقة القصير",
      "cliffhangerText": "جملة تشويق للحلقة التالية",
      "youtubeTitle": "عنوان يوتيوب شورتس جذاب #Shorts",
      "youtubeDescription": "وصف قصير ومرتب للحلقة",
      "youtubePinnedComment": "سؤال تفاعلي للمشاهدين في التعليقات",
      "slides": [
        {
          "badgeText": "...",
          "question": "...",
          "options": ["...", "...", "...", "..."],
          "correctIndex": 0,
          "explanationText": "...",
          "explanationSource": ""
        }
      ]
    }
  ]
}`;

      type RawSeriesSlide = {
        badgeText?: string;
        question?: string;
        options?: string[];
        correctIndex?: number;
        explanationText?: string;
        explanationSource?: string;
      };
      type RawSeriesEp = {
        episodeNumber?: number;
        title?: string;
        subtitle?: string;
        cliffhangerText?: string;
        youtubeTitle?: string;
        youtubeDescription?: string;
        youtubePinnedComment?: string;
        slides?: RawSeriesSlide[];
      };

      const { data: builtSeries, provider: usedProvider, model: usedModel } =
        await runTextJsonAcrossProviders({
          geminiTask: async (ai, model, abortSignal) => {
            const response = await ai.models.generateContent({
              model,
              contents: seriesPrompt,
              config: {
                abortSignal,
                ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.75 }),
                thinkingConfig: {
                  thinkingLevel:
                    model === 'gemini-3.5-flash-lite'
                      ? ThinkingLevel.MINIMAL
                      : ThinkingLevel.LOW,
                },
                systemInstruction: seriesSystem,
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
                              required: ['question', 'options', 'correctIndex'],
                            },
                          },
                        },
                        required: ['episodeNumber', 'title', 'slides'],
                      },
                    },
                  },
                  required: ['seriesTitle', 'episodes'],
                },
              },
            });
            return response.text ?? '{}';
          },
          externalSystemInstruction: seriesSystem,
          externalUserPrompt: seriesPrompt,
          parseAndValidate: (payload) => {
            const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
              seriesTitle?: string;
              episodes?: RawSeriesEp[];
            };
            const rawEpisodes = Array.isArray(parsed.episodes) ? parsed.episodes : [];
            const batchSeen = new Set<string>(avoidNormSet);

            const episodes = rawEpisodes
              .slice(0, safeEpCount)
              .map((ep, epIdx) => {
                const epNum = Math.max(1, Math.round(Number(ep?.episodeNumber) || epIdx + 1));
                const rawSlides = Array.isArray(ep?.slides) ? ep.slides : [];
                const slides = rawSlides
                  .filter(
                    (s) =>
                      s &&
                      typeof s.question === 'string' &&
                      s.question.trim().length > 3 &&
                      Array.isArray(s.options) &&
                      s.options.length >= 4
                  )
                  .filter((s) => {
                    const norm = normalizeQuestionForDedup(s.question!);
                    if (!norm || batchSeen.has(norm)) return false;
                    batchSeen.add(norm);
                    return true;
                  })
                  .slice(0, safeQPerEp)
                  .map((s, sIdx) => {
                    const opts = s.options!.slice(0, 4).map((o) => String(o ?? '').trim()) as [
                      string,
                      string,
                      string,
                      string,
                    ];
                    const numIdx = Number(s.correctIndex);
                    const cIdx = Math.max(
                      0,
                      Math.min(3, Math.round(Number.isFinite(numIdx) ? numIdx : 0))
                    ) as 0 | 1 | 2 | 3;
                    const cliffText =
                      useCliffhanger && sIdx === Math.min(rawSlides.length, safeQPerEp) - 1
                        ? String(ep?.cliffhangerText || '').trim()
                        : undefined;
                    return {
                      id: `series-ep${epNum}-q${sIdx + 1}-${Date.now()}`,
                      slideType: 'multiple' as const,
                      category: safeCategory,
                      badgeText: String(s.badgeText || `الحلقة ${epNum} · سؤال ${sIdx + 1}`).trim(),
                      question: s.question!.trim(),
                      options: opts,
                      correctIndex: cIdx,
                      explanationText: String(s.explanationText || '').trim(),
                      explanationSource: String(s.explanationSource || '').trim() || undefined,
                      episodeCliffhanger: cliffText || undefined,
                    };
                  });

                return {
                  episodeNumber: epNum,
                  title: String(ep?.title || `${cleanTopic} — الحلقة ${epNum}`).trim(),
                  subtitle: String(ep?.subtitle || '').trim(),
                  cliffhangerText: String(ep?.cliffhangerText || '').trim(),
                  youtubeTitle: String(
                    ep?.youtubeTitle || `${cleanTopic} - الحلقة ${epNum} #Shorts`
                  )
                    .trim()
                    .slice(0, 100),
                  youtubeDescription: String(ep?.youtubeDescription || '').trim(),
                  youtubePinnedComment: String(
                    ep?.youtubePinnedComment || 'كم إجابة صحيحة جبت في هذه الحلقة؟ شاركنا 👇'
                  ).trim(),
                  slides,
                };
              })
              .filter((ep) => ep.slides.length > 0);

            if (episodes.length === 0) {
              throw new Error('لم يتمكن الذكاء الاصطناعي من توليد حلقات صالحة للسلسلة.');
            }
            return {
              seriesTitle: String(parsed.seriesTitle || seriesTitle || cleanTopic).trim(),
              episodes,
            };
          },
        });

      res.json({ ...builtSeries, provider: usedProvider, model: usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // ============================================================================
  // AI Video-Series Creation Studio — Queued Background Jobs & Regeneration APIs
  // ============================================================================
  const seriesAiRateLimit = createRateLimitMiddleware({
    windowMs: 10 * 60 * 1000,
    maxRequests: 15,
    bucketName: 'series-ai',
  });

  const seriesAiRunner: SeriesTextRunner = {
    runJson: async ({ systemInstruction, userPrompt, temperature, parseAndValidate }) => {
      const result = await runTextJsonAcrossProviders({
        timeoutMs: 65_000,
        geminiTask: async (ai, model, abortSignal) => {
          const response = await ai.models.generateContent({
            model,
            contents: userPrompt,
            config: {
              abortSignal,
              ...(model.startsWith('gemini-4-') ? {} : { temperature: temperature ?? 0.72 }),
              thinkingConfig: {
                thinkingLevel:
                  model === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              systemInstruction,
              responseMimeType: 'application/json',
            },
          });
          return response.text ?? '{}';
        },
        externalSystemInstruction: systemInstruction,
        externalUserPrompt: userPrompt,
        parseAndValidate,
      });
      return result.data;
    },
  };

  app.post('/api/series', seriesAiRateLimit, (req, res) => {
    const validated = validateCreateSeriesInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const summary = getConfiguredProvidersSummary();
    const configuredCount = Object.values(summary).reduce((acc, n) => acc + n, 0);
    if (configuredCount === 0) {
      res.status(503).json({
        error:
          'مفاتيح الذكاء الاصطناعي غير مضبوطة على الخادم (GEMINI_API_KEY أو GROQ_API_KEY أو OPENROUTER_API_KEY).',
      });
      return;
    }
    const { series, job } = enqueueCreateSeriesJob(validated.value, seriesAiRunner);
    res.status(202).json({ series, job });
  });

  app.get('/api/series/jobs/:jobId', (req, res) => {
    const idCheck = validateSeriesIdParam(req.params.jobId);
    if (!idCheck.ok) {
      res.status(400).json({ error: idCheck.error });
      return;
    }
    const snapshot = getJobSnapshot(idCheck.value);
    if (!snapshot) {
      res.status(404).json({ error: 'لم يتم العثور على مهمة التوليد المطلوبة.' });
      return;
    }
    res.json(snapshot);
  });

  app.get('/api/series/:seriesId', (req, res) => {
    const idCheck = validateSeriesIdParam(req.params.seriesId);
    if (!idCheck.ok) {
      res.status(400).json({ error: idCheck.error });
      return;
    }
    const series = getSeriesSnapshot(idCheck.value);
    if (!series) {
      res.status(404).json({ error: 'السلسلة غير موجودة في ذاكرة الخادم.' });
      return;
    }
    res.json({ series });
  });

  app.post('/api/series/:seriesId/episodes/:episodeId/regenerate', seriesAiRateLimit, (req, res) => {
    const sCheck = validateSeriesIdParam(req.params.seriesId);
    const eCheck = validateSeriesIdParam(req.params.episodeId);
    if (!sCheck.ok || !eCheck.ok) {
      res.status(400).json({ error: 'معرّف السلسلة أو الحلقة غير صالح.' });
      return;
    }
    const series = hydrateOrGetSeries(sCheck.value, req.body?.seriesSnapshot);
    if (!series) {
      res.status(404).json({ error: 'تعذر العثور على السلسلة لإعادة التوليد.' });
      return;
    }
    const queued = enqueueRegenerateEpisode(series, eCheck.value, seriesAiRunner);
    if (!queued) {
      res.status(404).json({ error: 'الحلقة المطلوبة غير موجودة.' });
      return;
    }
    res.status(202).json(queued);
  });

  app.post('/api/series/:seriesId/episodes/append', seriesAiRateLimit, (req, res) => {
    const sCheck = validateSeriesIdParam(req.params.seriesId);
    if (!sCheck.ok) {
      res.status(400).json({ error: sCheck.error });
      return;
    }
    const bodyCheck = validateAppendEpisodesInput(req.body);
    if (!bodyCheck.ok) {
      res.status(400).json({ error: bodyCheck.error });
      return;
    }
    const summary = getConfiguredProvidersSummary();
    const configuredCount = Object.values(summary).reduce((acc, n) => acc + n, 0);
    if (configuredCount === 0) {
      res.status(503).json({
        error:
          'مفاتيح الذكاء الاصطناعي غير مضبوطة على الخادم (GEMINI_API_KEY أو GROQ_API_KEY أو OPENROUTER_API_KEY).',
      });
      return;
    }
    const series = hydrateOrGetSeries(sCheck.value, req.body?.seriesSnapshot);
    if (!series) {
      res.status(404).json({ error: 'تعذر العثور على السلسلة لاستكمال حلقاتها.' });
      return;
    }
    const queued = enqueueAppendEpisodesJob(series, bodyCheck.value, seriesAiRunner);
    res.status(202).json(queued);
  });

  app.post(
    '/api/series/:seriesId/episodes/:episodeId/scenes/:sceneId/regenerate',
    seriesAiRateLimit,
    async (req, res) => {
      const sCheck = validateSeriesIdParam(req.params.seriesId);
      const eCheck = validateSeriesIdParam(req.params.episodeId);
      const scCheck = validateSeriesIdParam(req.params.sceneId);
      const bodyCheck = validateRegenerateSceneInput(req.body);
      if (!sCheck.ok || !eCheck.ok || !scCheck.ok) {
        res.status(400).json({ error: 'معرّفات المشهد غير صالحة.' });
        return;
      }
      if (!bodyCheck.ok) {
        res.status(400).json({ error: bodyCheck.error });
        return;
      }
      const series = hydrateOrGetSeries(sCheck.value, req.body?.seriesSnapshot);
      if (!series) {
        res.status(404).json({ error: 'تعذر العثور على السلسلة.' });
        return;
      }
      try {
        const result = await regenerateSingleScene(
          series,
          eCheck.value,
          scCheck.value,
          bodyCheck.value.instruction,
          seriesAiRunner
        );
        if (!result) {
          res.status(404).json({ error: 'الحلقة أو المشهد غير موجود.' });
          return;
        }
        res.json(result);
      } catch (err) {
        const formatted = formatGeminiError(err, 'text');
        res.status(formatted.status).json({
          error: formatted.message,
          quotaExhausted: formatted.quotaExhausted,
        });
      }
    }
  );

  app.post('/api/series/:seriesId/episodes/:episodeId/assets', seriesAiRateLimit, async (req, res) => {
    const sCheck = validateSeriesIdParam(req.params.seriesId);
    const eCheck = validateSeriesIdParam(req.params.episodeId);
    if (!sCheck.ok || !eCheck.ok) {
      res.status(400).json({ error: 'معرّف السلسلة أو الحلقة غير صالح.' });
      return;
    }
    const series = hydrateOrGetSeries(sCheck.value, req.body?.seriesSnapshot);
    if (!series) {
      res.status(404).json({ error: 'تعذر العثور على السلسلة.' });
      return;
    }
    try {
      const result = await generateMissingEpisodeAssets(series, eCheck.value, seriesAiRunner);
      if (!result) {
        res.status(404).json({ error: 'الحلقة المطلوبة غير موجودة.' });
        return;
      }
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err, 'text');
      res.status(formatted.status).json({
        error: formatted.message,
        quotaExhausted: formatted.quotaExhausted,
      });
    }
  });

  // ============================================================================
  // AI Presenter (Tavus API v2 — Free Developer Plan, Recurring Monthly Quota)
  // ============================================================================
  const getTavusApiKeys = (): string[] =>
    collectKeysFromEnvNames(['TAVUS_API_KEY', 'TAVUS_API_KEYS']).filter(
      (k) => k !== 'MY_TAVUS_API_KEY' && k.length >= 12
    );

  const isPrivateOrLocalHostname = (hostname: string): boolean => {
    const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return true;
    if (
      h === 'localhost' ||
      h.endsWith('.localhost') ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h === '0.0.0.0' ||
      h === '::' ||
      h === '::1' ||
      h.startsWith('fe80:') ||
      h.startsWith('fc') ||
      h.startsWith('fd')
    ) {
      return true;
    }
    const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        a >= 224
      ) {
        return true;
      }
    }
    return false;
  };

  const isAllowedMediaProxyUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      if (isPrivateOrLocalHostname(host)) return null;
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return null;

      const allowedSuffixes = [
        'tavus.io',
        'tavusapi.com',
        'cloudfront.net',
        'amazonaws.com',
        'storage.googleapis.com',
      ];
      const ok = allowedSuffixes.some(
        (suffix) => host === suffix || host.endsWith(`.${suffix}`)
      );
      return ok ? parsed : null;
    } catch {
      return null;
    }
  };

  const isPublicHttpsUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      if (isPrivateOrLocalHostname(host)) return null;
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const getPublicHttpsAppBase = (): string | null => {
    const raw = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    if (!raw || raw === 'MY_APP_URL') return null;
    const parsed = isPublicHttpsUrl(raw);
    return parsed ? parsed.origin : null;
  };

  let appReachableCache: { base: string; reachable: boolean; checkedAt: number } | null = null;
  const checkAppUrlExternallyReachable = async (publicBase: string | null): Promise<boolean> => {
    if (!publicBase) return false;
    const now = Date.now();
    if (
      appReachableCache &&
      appReachableCache.base === publicBase &&
      now - appReachableCache.checkedAt < 60_000
    ) {
      return appReachableCache.reachable;
    }
    let reachable = false;
    try {
      const probe = await withTimeout(
        fetch(`${publicBase}/api/ai-presenter/public-ping`, {
          method: 'GET',
          redirect: 'manual',
        }),
        2500,
        'public-ping probe'
      );
      const ct = (probe.headers.get('content-type') || '').toLowerCase();
      if (probe.status === 200 && ct.includes('application/json')) {
        const j = (await probe.json().catch(() => null)) as { ok?: boolean } | null;
        reachable = Boolean(j?.ok);
      }
    } catch {
      reachable = false;
    }
    appReachableCache = { base: publicBase, reachable, checkedAt: now };
    return reachable;
  };

  const tempAudioStore = new Map<
    string,
    { buffer: Buffer; mimeType: string; expiresAt: number }
  >();
  const purgeExpiredTempAudio = () => {
    const now = Date.now();
    for (const [k, v] of tempAudioStore.entries()) {
      if (v.expiresAt <= now) tempAudioStore.delete(k);
    }
  };

  const formatTavusHttpError = (status: number, bodyText: string): { status: number; error: string; missingKey?: boolean; quotaExhausted?: boolean } => {
    let detail = '';
    try {
      const parsed = JSON.parse(bodyText) as { message?: string; error?: string; detail?: string };
      detail = parsed.message || parsed.error || parsed.detail || '';
    } catch {
      detail = bodyText.slice(0, 220);
    }

    if (status === 401 || status === 403) {
      return {
        status: 401,
        error: `مفتاح TAVUS_API_KEY غير صالح أو غير مفعّل (${status}). تأكد من نسخه بشكل صحيح من platform.tavus.io في Settings > Secrets.`,
      };
    }
    if (status === 402 || status === 429) {
      return {
        status: 429,
        quotaExhausted: true,
        error:
          'تم استهلاك الرصيد المجاني الشهري أو تجاوز حد الطلبات المؤقت في Tavus. يتجدد الرصيد المجاني شهرياً تلقائياً بدون بطاقة.',
      };
    }
    return {
      status: status >= 400 && status < 500 ? status : 502,
      error: detail
        ? `خطأ من خادم Tavus (${status}): ${detail}`
        : `تعذر إتمام الطلب من خادم Tavus (${status}).`,
    };
  };

  const tempBgStore = new Map<
    string,
    { buffer: Buffer; mimeType: string; expiresAt: number }
  >();
  const purgeExpiredTempBg = () => {
    const now = Date.now();
    for (const [k, v] of tempBgStore.entries()) {
      if (v.expiresAt <= now) tempBgStore.delete(k);
    }
  };

  const buildSolidColorPngBuffer = (hexInput: string): Buffer | null => {
    let hex = hexInput.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);

    const width = 64;
    const height = 64;
    const stride = 1 + width * 3;
    const raw = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
      const rowStart = y * stride;
      raw[rowStart] = 0; // filter type None
      for (let x = 0; x < width; x++) {
        const px = rowStart + 1 + x * 3;
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
      }
    }

    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (buf: Buffer): number => {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i++) {
        c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const makeChunk = (type: string, data: Buffer): Buffer => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const typeBuf = Buffer.from(type, 'ascii');
      const crcInput = Buffer.concat([typeBuf, data]);
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(crcInput), 0);
      return Buffer.concat([len, typeBuf, data, crcBuf]);
    };

    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const idat = zlib.deflateSync(raw);
    return Buffer.concat([
      sig,
      makeChunk('IHDR', ihdr),
      makeChunk('IDAT', idat),
      makeChunk('IEND', Buffer.alloc(0)),
    ]);
  };

  app.get('/api/ai-presenter/public-ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, service: 'ai-presenter' });
  });

  app.get('/api/ai-presenter/status', async (_req, res) => {
    const keys = getTavusApiKeys();
    const publicAppUrl = getPublicHttpsAppBase();
    const canHostPublicMedia = await checkAppUrlExternallyReachable(publicAppUrl);
    res.json({
      ok: true,
      provider: 'tavus',
      providerName: 'Tavus Video API v2',
      configured: keys.length > 0,
      keyCount: keys.length,
      canHostTempAudio: canHostPublicMedia,
      canHostTempMedia: canHostPublicMedia,
      freeTierSummary: {
        planName: 'Tavus Free Developer Plan ($0)',
        renews: 'monthly',
        requiresCreditCard: false,
        autoCharge: false,
        monthlyFreeMinutes: 5,
        stockReplicasIncluded: true,
        supportsTransparentWebm: true,
        supportsArabicScript: true,
        supportsExternalAudioUrl: true,
      },
    });
  });

  app.get('/api/ai-presenter/temp-audio/:token', (req, res) => {
    purgeExpiredTempAudio();
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/i.test(token)) {
      res.status(404).end();
      return;
    }
    const item = tempAudioStore.get(token);
    if (!item || item.expiresAt <= Date.now()) {
      tempAudioStore.delete(token);
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Content-Length', String(item.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(item.buffer);
  });

  app.get('/api/ai-presenter/temp-bg/:token', (req, res) => {
    purgeExpiredTempBg();
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/i.test(token)) {
      res.status(404).end();
      return;
    }
    const item = tempBgStore.get(token);
    if (!item || item.expiresAt <= Date.now()) {
      tempBgStore.delete(token);
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Content-Length', String(item.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(item.buffer);
  });

  app.get('/api/ai-presenter/replicas', async (_req, res) => {
    const keys = getTavusApiKeys();
    if (keys.length === 0) {
      res.status(400).json({
        missingKey: true,
        error:
          'مفتاح TAVUS_API_KEY غير مضاف في Secrets بعد. أنشئ حساباً مجانياً بدون بطاقة على platform.tavus.io وأضف المفتاح في Settings > Secrets.',
      });
      return;
    }

    try {
      const apiRes = await withTimeout(
        fetch('https://tavusapi.com/v2/replicas?verbose=true&limit=100', {
          method: 'GET',
          headers: {
            'x-api-key': keys[0],
            'Content-Type': 'application/json',
          },
        }),
        15_000,
        'Tavus replicas'
      );
      const rawText = await apiRes.text();
      if (!apiRes.ok) {
        const formatted = formatTavusHttpError(apiRes.status, rawText);
        res.status(formatted.status).json(formatted);
        return;
      }

      const payload = JSON.parse(rawText) as {
        data?: Array<{
          replica_id?: string;
          replica_name?: string;
          replica_type?: string;
          status?: string;
          thumbnail_video_url?: string;
          created_at?: string;
        }>;
      };

      const replicas = (Array.isArray(payload.data) ? payload.data : [])
        .filter((r) => typeof r.replica_id === 'string' && r.replica_id.trim())
        .map((r) => {
          const thumbUrl = typeof r.thumbnail_video_url === 'string' ? r.thumbnail_video_url.trim() : '';
          const proxiedThumb =
            thumbUrl && isAllowedMediaProxyUrl(thumbUrl)
              ? `/api/ai-presenter/media?url=${encodeURIComponent(thumbUrl)}`
              : undefined;
          return {
            replicaId: r.replica_id!.trim(),
            replicaName: (r.replica_name || r.replica_id || 'مذيع بشري').trim(),
            replicaType: r.replica_type === 'user' ? 'user' : 'system',
            status: (r.status || 'completed').trim(),
            thumbnailVideoUrl: thumbUrl || undefined,
            proxiedThumbnailUrl: proxiedThumb,
            createdAt: r.created_at,
          };
        })
        .filter((r) => !r.status || r.status.toLowerCase() === 'completed' || r.status.toLowerCase() === 'ready');

      res.json({
        provider: 'tavus',
        replicas,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر جلب الشخصيات الحقيقية من Tavus: ${err.message}`
            : 'تعذر جلب الشخصيات من Tavus.',
      });
    }
  });

  app.post('/api/ai-presenter/generate', async (req, res) => {
    const keys = getTavusApiKeys();
    if (keys.length === 0) {
      res.status(400).json({
        missingKey: true,
        error:
          'مفتاح TAVUS_API_KEY غير مضاف في Secrets بعد. أنشئ حساباً مجانياً بدون بطاقة على platform.tavus.io وأضف TAVUS_API_KEY في Settings > Secrets.',
      });
      return;
    }

    try {
      const body = (req.body || {}) as {
        replica_id?: string;
        script?: string;
        audio_url?: string;
        audio_data_url?: string;
        video_name?: string;
        fast?: boolean;
        transparent_background?: boolean;
        background_url?: string;
        background_mode?: string;
        background_color?: string;
        background_data_url?: string;
        background_settings?: {
          mode?: string;
          transparent_background?: boolean;
          bake_into_video?: boolean;
          color?: string;
          background_url?: string;
        };
      };

      const replicaId = String(body.replica_id || '').trim();
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(replicaId)) {
        res.status(400).json({ error: 'معرّف الشخصية الحقيقية (replica_id) غير صالح.' });
        return;
      }

      const script = String(body.script || '').trim();
      const rawAudioUrl = String(body.audio_url || '').trim();
      const rawAudioDataUrl = String(body.audio_data_url || '').trim();

      const publicBase = getPublicHttpsAppBase();
      const canHostPublicMedia = await checkAppUrlExternallyReachable(publicBase);

      let resolvedAudioUrl: string | undefined;
      if (rawAudioUrl) {
        const parsedAudio = isPublicHttpsUrl(rawAudioUrl);
        if (!parsedAudio) {
          res.status(400).json({
            error: 'رابط الصوت الخارجي يجب أن يكون رابط HTTPS عاماً وصالحاً (.mp3 أو .wav).',
          });
          return;
        }
        resolvedAudioUrl = parsedAudio.toString();
      } else if (rawAudioDataUrl) {
        if (!publicBase || !canHostPublicMedia) {
          res.status(400).json({
            error:
              'استضافة ملف الصوت المحلي مباشرة لـ Tavus تتطلب نشراً عاماً بدون تسجيل دخول. استخدم «نطق النص» أو أدخل رابط HTTPS عاماً للصوت.',
          });
          return;
        }
        const match = rawAudioDataUrl.match(
          /^data:(audio\/(?:wav|mpeg|mp3|ogg|webm|mp4));base64,([A-Za-z0-9+/=]+)$/i
        );
        if (!match) {
          res.status(400).json({ error: 'صيغة الملف الصوتي المرفوع غير مدعومة.' });
          return;
        }
        const buf = Buffer.from(match[2], 'base64');
        if (buf.length === 0 || buf.length > 9 * 1024 * 1024) {
          res.status(400).json({ error: 'حجم الملف الصوتي يتجاوز الحد المسموح (9MB).' });
          return;
        }
        purgeExpiredTempAudio();
        const token = randomBytes(18).toString('hex');
        const mimeType = match[1].toLowerCase() === 'audio/mp3' ? 'audio/mpeg' : match[1].toLowerCase();
        tempAudioStore.set(token, {
          buffer: buf,
          mimeType,
          expiresAt: Date.now() + 15 * 60_000,
        });
        resolvedAudioUrl = `${publicBase}/api/ai-presenter/temp-audio/${token}`;
      }

      if (!script && !resolvedAudioUrl) {
        res.status(400).json({ error: 'يرجى كتابة النص العربي/الأجنبي أو تزويد رابط صوتي صالح.' });
        return;
      }

      if (script.length > 3500) {
        res.status(400).json({ error: 'النص طويل جداً؛ الحد الأقصى للطلب الواحد 3500 حرف.' });
        return;
      }

      const tavusPayload: Record<string, unknown> = {
        replica_id: replicaId,
      };
      if (resolvedAudioUrl) {
        tavusPayload.audio_url = resolvedAudioUrl;
      } else {
        tavusPayload.script = script;
      }
      if (body.video_name && String(body.video_name).trim()) {
        tavusPayload.video_name = String(body.video_name).trim().slice(0, 120);
      }
      if (typeof body.fast === 'boolean') {
        tavusPayload.fast = body.fast;
      }

      const requestedBgMode = String(
        body.background_mode || body.background_settings?.mode || ''
      ).trim();
      const requestedBgColor = String(
        body.background_color ||
          body.background_settings?.color ||
          (requestedBgMode === 'white' ? '#FFFFFF' : '')
      ).trim();
      const requestedBgUrl = String(
        body.background_url || body.background_settings?.background_url || ''
      ).trim();
      const requestedBgDataUrl = String(body.background_data_url || '').trim();
      const wantTransparent =
        typeof body.transparent_background === 'boolean'
          ? body.transparent_background
          : typeof body.background_settings?.transparent_background === 'boolean'
            ? body.background_settings.transparent_background
            : requestedBgMode === 'transparent';

      if (wantTransparent) {
        tavusPayload.transparent_background = true;
        // Tavus API v2 requires fast: true whenever transparent_background: true
        tavusPayload.fast = true;
      } else if (requestedBgUrl) {
        const bgUrl = isPublicHttpsUrl(requestedBgUrl);
        if (!bgUrl) {
          res.status(400).json({ error: 'رابط الخلفية المخصصة يجب أن يكون رابط HTTPS عاماً وصالحاً.' });
          return;
        }
        tavusPayload.background_url = bgUrl.toString();
      } else if (requestedBgDataUrl) {
        if (publicBase && canHostPublicMedia) {
          const imgMatch = requestedBgDataUrl.match(
            /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i
          );
          if (!imgMatch) {
            res.status(400).json({ error: 'صيغة صورة الخلفية المخصصة غير مدعومة (PNG / JPG / WebP فقط).' });
            return;
          }
          const imgBuf = Buffer.from(imgMatch[2], 'base64');
          if (imgBuf.length === 0 || imgBuf.length > 8 * 1024 * 1024) {
            res.status(400).json({ error: 'حجم صورة الخلفية يتجاوز الحد المسموح (8MB).' });
            return;
          }
          purgeExpiredTempBg();
          const bgToken = randomBytes(18).toString('hex');
          const imgMime = imgMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : imgMatch[1].toLowerCase();
          tempBgStore.set(bgToken, {
            buffer: imgBuf,
            mimeType: imgMime,
            expiresAt: Date.now() + 15 * 60_000,
          });
          tavusPayload.background_url = `${publicBase}/api/ai-presenter/temp-bg/${bgToken}`;
        } else {
          // Dev preview is behind auth cookie check; fall back cleanly to transparent WebM so editor composites the image without Tavus fetch error
          tavusPayload.transparent_background = true;
          tavusPayload.fast = true;
        }
      } else if (
        (requestedBgMode === 'white' || requestedBgMode === 'color') &&
        requestedBgColor
      ) {
        if (publicBase && canHostPublicMedia) {
          const pngBuf = buildSolidColorPngBuffer(requestedBgColor);
          if (!pngBuf) {
            res.status(400).json({ error: 'صيغة لون الخلفية الثابت غير صالحة (استخدم #RRGGBB).' });
            return;
          }
          purgeExpiredTempBg();
          const bgToken = randomBytes(18).toString('hex');
          tempBgStore.set(bgToken, {
            buffer: pngBuf,
            mimeType: 'image/png',
            expiresAt: Date.now() + 15 * 60_000,
          });
          tavusPayload.background_url = `${publicBase}/api/ai-presenter/temp-bg/${bgToken}`;
        } else {
          // Fallback to alpha transparency so the editor composites the exact solid color cleanly
          tavusPayload.transparent_background = true;
          tavusPayload.fast = true;
        }
      }

      const apiRes = await withTimeout(
        fetch('https://tavusapi.com/v2/videos', {
          method: 'POST',
          headers: {
            'x-api-key': keys[0],
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(tavusPayload),
        }),
        20_000,
        'Tavus create video'
      );

      const rawText = await apiRes.text();
      if (!apiRes.ok) {
        const formatted = formatTavusHttpError(apiRes.status, rawText);
        res.status(formatted.status).json(formatted);
        return;
      }

      const created = JSON.parse(rawText) as {
        video_id?: string;
        video_name?: string;
        status?: string;
        hosted_url?: string;
        created_at?: string;
      };

      if (!created.video_id) {
        res.status(502).json({ error: 'لم تُرجع خدمة Tavus معرّف الفيديو المُنشأ.' });
        return;
      }

      res.json({
        provider: 'tavus',
        videoId: created.video_id,
        videoName: created.video_name || tavusPayload.video_name || 'AI Presenter Video',
        status: created.status || 'queued',
        hostedUrl: created.hosted_url,
        createdAt: created.created_at,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر إرسال طلب توليد الراوي إلى Tavus: ${err.message}`
            : 'تعذر الاتصال بخدمة Tavus.',
      });
    }
  });

  app.get('/api/ai-presenter/videos', async (_req, res) => {
    const keys = getTavusApiKeys();
    if (keys.length === 0) {
      res.status(400).json({
        missingKey: true,
        error: 'مفتاح TAVUS_API_KEY غير مضبوط في Secrets.',
      });
      return;
    }

    try {
      const apiRes = await withTimeout(
        fetch('https://tavusapi.com/v2/videos?limit=15', {
          method: 'GET',
          headers: {
            'x-api-key': keys[0],
          },
        }),
        15_000,
        'Tavus list videos'
      );
      const rawText = await apiRes.text();
      if (!apiRes.ok) {
        const formatted = formatTavusHttpError(apiRes.status, rawText);
        res.status(formatted.status).json(formatted);
        return;
      }

      const payload = JSON.parse(rawText) as {
        data?: Array<{
          video_id?: string;
          video_name?: string;
          status?: string;
          status_details?: string;
          generation_progress?: string;
          download_url?: string;
          stream_url?: string;
          hosted_url?: string;
          created_at?: string;
        }>;
      };

      const videos = (Array.isArray(payload.data) ? payload.data : [])
        .filter((v) => typeof v.video_id === 'string' && v.video_id.trim())
        .map((v) => {
          const downloadUrl = typeof v.download_url === 'string' ? v.download_url.trim() : '';
          const streamUrl = typeof v.stream_url === 'string' ? v.stream_url.trim() : '';
          return {
            provider: 'tavus' as const,
            videoId: v.video_id!.trim(),
            videoName: (v.video_name || v.video_id || 'فيديو راوي').trim(),
            status: (v.status || 'queued').trim(),
            statusDetails: v.status_details || '',
            generationProgress: v.generation_progress || '',
            downloadUrl: downloadUrl || undefined,
            streamUrl: streamUrl || undefined,
            hostedUrl: v.hosted_url || undefined,
            createdAt: v.created_at,
            proxiedDownloadUrl:
              downloadUrl && isAllowedMediaProxyUrl(downloadUrl)
                ? `/api/ai-presenter/media?url=${encodeURIComponent(downloadUrl)}${
                    downloadUrl.toLowerCase().includes('.webm') ? '' : '&optimize=1'
                  }`
                : undefined,
            proxiedStreamUrl:
              streamUrl && isAllowedMediaProxyUrl(streamUrl)
                ? `/api/ai-presenter/media?url=${encodeURIComponent(streamUrl)}`
                : undefined,
          };
        });

      res.json({
        provider: 'tavus',
        videos,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر جلب سجل الفيديوهات من Tavus: ${err.message}`
            : 'تعذر جلب سجل الفيديوهات.',
      });
    }
  });

  app.get('/api/ai-presenter/videos/:videoId', async (req, res) => {
    const keys = getTavusApiKeys();
    if (keys.length === 0) {
      res.status(400).json({
        missingKey: true,
        error: 'مفتاح TAVUS_API_KEY غير مضبوط في Secrets.',
      });
      return;
    }

    const videoId = String(req.params.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(videoId)) {
      res.status(400).json({ error: 'معرّف الفيديو غير صالح.' });
      return;
    }

    try {
      const apiRes = await withTimeout(
        fetch(`https://tavusapi.com/v2/videos/${encodeURIComponent(videoId)}`, {
          method: 'GET',
          headers: {
            'x-api-key': keys[0],
          },
        }),
        15_000,
        'Tavus video status'
      );
      const rawText = await apiRes.text();
      if (!apiRes.ok) {
        const formatted = formatTavusHttpError(apiRes.status, rawText);
        res.status(formatted.status).json(formatted);
        return;
      }

      const data = JSON.parse(rawText) as {
        video_id?: string;
        status?: string;
        status_details?: string;
        generation_progress?: string;
        download_url?: string;
        stream_url?: string;
        hosted_url?: string;
      };

      const downloadUrl = typeof data.download_url === 'string' ? data.download_url.trim() : '';
      const streamUrl = typeof data.stream_url === 'string' ? data.stream_url.trim() : '';

      res.json({
        provider: 'tavus',
        videoId: data.video_id || videoId,
        status: data.status || 'queued',
        statusDetails: data.status_details || '',
        generationProgress: data.generation_progress || '',
        downloadUrl: downloadUrl || undefined,
        streamUrl: streamUrl || undefined,
        hostedUrl: data.hosted_url || undefined,
        proxiedDownloadUrl:
          downloadUrl && isAllowedMediaProxyUrl(downloadUrl)
            ? `/api/ai-presenter/media?url=${encodeURIComponent(downloadUrl)}${
                downloadUrl.toLowerCase().includes('.webm') ? '' : '&optimize=1'
              }`
            : undefined,
        proxiedStreamUrl:
          streamUrl && isAllowedMediaProxyUrl(streamUrl)
            ? `/api/ai-presenter/media?url=${encodeURIComponent(streamUrl)}`
            : undefined,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `تعذر متابعة حالة الفيديو في Tavus: ${err.message}`
            : 'تعذر التحقق من حالة الفيديو.',
      });
    }
  });

  const mediaOptCacheDir = path.join(os.tmpdir(), 'sv0_ai_media_cache');
  const inflightMediaOptimize = new Map<string, Promise<{ filePath: string; mimeType: string } | null>>();

  const execFileAsync = (cmd: string, args: string[], timeoutMs = 45_000): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        resolve(stdout);
      });
    });

  const fetchAllowlistedBuffer = async (startUrl: URL, maxBytes: number): Promise<{ buffer: Buffer; mimeType: string } | null> => {
    let curUrl: URL = startUrl;
    let upstream: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      const candidate = await withTimeout(
        fetch(curUrl.toString(), { method: 'GET', redirect: 'manual' }),
        35_000,
        'Tavus media download'
      );
      if (candidate.status >= 300 && candidate.status < 400) {
        const loc = candidate.headers.get('location');
        if (!loc) break;
        const nextParsed = isAllowedMediaProxyUrl(new URL(loc, curUrl).toString());
        if (!nextParsed) return null;
        curUrl = nextParsed;
        continue;
      }
      upstream = candidate;
      break;
    }
    if (!upstream || !upstream.ok) return null;
    const len = Number(upstream.headers.get('content-length') || 0);
    if (len > maxBytes) return null;
    const arrBuf = await withTimeout(upstream.arrayBuffer(), 45_000, 'Tavus media body');
    if (arrBuf.byteLength === 0 || arrBuf.byteLength > maxBytes) return null;
    const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
    const mimeType =
      rawCt.includes('webm') || curUrl.pathname.toLowerCase().endsWith('.webm')
        ? 'video/webm'
        : 'video/mp4';
    return { buffer: Buffer.from(arrBuf), mimeType };
  };

  const getOrOptimizeAiPresenterMp4 = async (
    targetUrl: URL
  ): Promise<{ filePath: string; mimeType: string } | null> => {
    const key = createHash('sha256').update(targetUrl.toString()).digest('hex').slice(0, 32);
    const cachedMp4 = path.join(mediaOptCacheDir, `${key}_opt.mp4`);
    const cachedWebm = path.join(mediaOptCacheDir, `${key}_raw.webm`);
    try {
      if (fs.existsSync(cachedMp4) && fs.statSync(cachedMp4).size > 2048) {
        return { filePath: cachedMp4, mimeType: 'video/mp4' };
      }
      if (fs.existsSync(cachedWebm) && fs.statSync(cachedWebm).size > 2048) {
        return { filePath: cachedWebm, mimeType: 'video/webm' };
      }
    } catch {
      // ignore stat errors
    }

    const existing = inflightMediaOptimize.get(key);
    if (existing) return existing;

    const job = (async (): Promise<{ filePath: string; mimeType: string } | null> => {
      const rawTmp = path.join(mediaOptCacheDir, `${key}_raw_${Date.now()}.tmp`);
      const optTmp = path.join(mediaOptCacheDir, `${key}_opt_${Date.now()}.mp4`);
      try {
        fs.mkdirSync(mediaOptCacheDir, { recursive: true });
        const downloaded = await fetchAllowlistedBuffer(targetUrl, 90 * 1024 * 1024);
        if (!downloaded) return null;
        if (downloaded.mimeType === 'video/webm') {
          fs.writeFileSync(cachedWebm, downloaded.buffer);
          return { filePath: cachedWebm, mimeType: 'video/webm' };
        }
        fs.writeFileSync(rawTmp, downloaded.buffer);

        let needsTranscode = true;
        try {
          const probeJson = await execFileAsync(
            'ffprobe',
            ['-v', 'quiet', '-print_format', 'json', '-show_streams', rawTmp],
            8000
          );
          const parsed = JSON.parse(probeJson) as {
            streams?: Array<{
              codec_type?: string;
              codec_name?: string;
              pix_fmt?: string;
              width?: number;
              has_b_frames?: number;
            }>;
          };
          const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
          if (
            vStream &&
            vStream.codec_name === 'h264' &&
            (vStream.width ?? 0) <= 960 &&
            (vStream.has_b_frames ?? 1) === 0 &&
            !String(vStream.pix_fmt || '').includes('yuva')
          ) {
            needsTranscode = false;
          }
        } catch {
          needsTranscode = true;
        }

        if (!needsTranscode) {
          fs.renameSync(rawTmp, cachedMp4);
          return { filePath: cachedMp4, mimeType: 'video/mp4' };
        }

        try {
          // Zero B-frames + tight GOP (15 frames = 0.6s) + <=960p width + faststart ensures instant A/V locked seeking across Android & WebCodecs
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-i',
              rawTmp,
              '-vf',
              "scale='min(960,iw)':-2:flags=lanczos",
              '-c:v',
              'libx264',
              '-profile:v',
              'main',
              '-preset',
              'veryfast',
              '-crf',
              '20',
              '-pix_fmt',
              'yuv420p',
              '-bf',
              '0',
              '-g',
              '15',
              '-keyint_min',
              '15',
              '-sc_threshold',
              '0',
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-ac',
              '2',
              '-ar',
              '44100',
              '-movflags',
              '+faststart',
              optTmp,
            ],
            45_000
          );
          if (fs.existsSync(optTmp) && fs.statSync(optTmp).size > 2048) {
            fs.renameSync(optTmp, cachedMp4);
            try {
              fs.unlinkSync(rawTmp);
            } catch {
              // ignore
            }
            return { filePath: cachedMp4, mimeType: 'video/mp4' };
          }
        } catch {
          // Fall back to raw MP4 if ffmpeg transcode fails
        }

        fs.renameSync(rawTmp, cachedMp4);
        return { filePath: cachedMp4, mimeType: 'video/mp4' };
      } catch {
        return null;
      } finally {
        for (const p of [rawTmp, optTmp]) {
          try {
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch {
            // ignore
          }
        }
        inflightMediaOptimize.delete(key);
      }
    })();

    inflightMediaOptimize.set(key, job);
    return job;
  };

  app.get('/api/ai-presenter/media', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    let currentUrl = isAllowedMediaProxyUrl(rawUrl);
    if (!currentUrl) {
      res.status(400).json({ error: 'رابط الوسائط غير مصرح به أو غير صالح.' });
      return;
    }

    if (req.query.optimize === '1' && !currentUrl.pathname.toLowerCase().endsWith('.webm')) {
      const opt = await getOrOptimizeAiPresenterMp4(currentUrl);
      if (opt && fs.existsSync(opt.filePath)) {
        const stat = fs.statSync(opt.filePath);
        const totalSize = stat.size;
        res.setHeader('Content-Type', opt.mimeType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
        const rangeMatch = rangeHeader.match(/^bytes=(\d+)-(\d*)$/i);
        if (rangeMatch) {
          const start = Math.min(totalSize - 1, Math.max(0, parseInt(rangeMatch[1], 10) || 0));
          const end = rangeMatch[2]
            ? Math.min(totalSize - 1, Math.max(start, parseInt(rangeMatch[2], 10) || totalSize - 1))
            : totalSize - 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
          res.setHeader('Content-Length', String(end - start + 1));
          const rs = fs.createReadStream(opt.filePath, { start, end });
          req.on('close', () => rs.destroy());
          rs.pipe(res);
          return;
        }
        res.status(200);
        res.setHeader('Content-Length', String(totalSize));
        const rs = fs.createReadStream(opt.filePath);
        req.on('close', () => rs.destroy());
        rs.pipe(res);
        return;
      }
    }

    try {
      let upstream: Response | null = null;
      const forwardHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
        forwardHeaders.Range = req.headers.range.trim();
      }

      // Follow up to 3 redirects while strictly verifying every hop against the allowlist (SSRF safe)
      for (let hop = 0; hop < 3; hop++) {
        const candidate = await withTimeout(
          fetch(currentUrl.toString(), {
            method: 'GET',
            headers: forwardHeaders,
            redirect: 'manual',
          }),
          30_000,
          'Tavus media proxy'
        );
        if (candidate.status >= 300 && candidate.status < 400) {
          const loc = candidate.headers.get('location');
          if (!loc) break;
          const nextParsed = isAllowedMediaProxyUrl(new URL(loc, currentUrl).toString());
          if (!nextParsed) {
            res.status(403).json({ error: 'تم حظر إعادة التوجيه لنطاق غير موثوق.' });
            return;
          }
          currentUrl = nextParsed;
          continue;
        }
        upstream = candidate;
        break;
      }

      if (!upstream) {
        res.status(502).json({ error: 'تعذر جلب ملف الفيديو من الخادم الوسيط.' });
        return;
      }

      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > 90 * 1024 * 1024) {
        res.status(413).json({ error: 'حجم ملف الفيديو يتجاوز الحد الأقصى (90MB).' });
        return;
      }

      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      const isGenericBinary = !rawCt || rawCt.includes('octet-stream');
      const ct = isGenericBinary
        ? currentUrl.pathname.toLowerCase().endsWith('.webm')
          ? 'video/webm'
          : 'video/mp4'
        : upstream.headers.get('content-type') || 'video/mp4';

      res.status(upstream.status);
      res.setHeader('Content-Type', ct);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLen > 0) res.setHeader('Content-Length', String(contentLen));
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const maxBytes = 90 * 1024 * 1024;
      if (upstream.body) {
        let streamedBytes = 0;
        const limiter = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            streamedBytes += chunk.length;
            if (streamedBytes > maxBytes) {
              cb(new Error('Media exceeded 90MB limit'));
              return;
            }
            cb(null, chunk);
          },
        });
        const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.destroy();
        });
        limiter.on('error', () => {
          nodeStream.destroy();
          if (!res.headersSent) res.status(413).end();
          else res.destroy();
        });
        req.on('close', () => {
          nodeStream.destroy();
          limiter.destroy();
        });
        nodeStream.pipe(limiter).pipe(res);
      } else {
        const arrBuf = await upstream.arrayBuffer();
        if (arrBuf.byteLength > maxBytes) {
          res.status(413).end();
          return;
        }
        res.send(Buffer.from(arrBuf));
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? `فشل تحميل الوسائط: ${err.message}` : 'فشل تحميل الوسائط.',
        });
      }
    }
  });

  // YouTube OAuth helpers (Popup Flow -> postMessage)
  const getYouTubeOAuthCredentials = () => {
    const clientId = (
      process.env.GOOGLE_CLIENT_ID ||
      process.env.YOUTUBE_CLIENT_ID ||
      process.env.VITE_GOOGLE_CLIENT_ID ||
      ''
    ).trim();
    const clientSecret = (
      process.env.GOOGLE_CLIENT_SECRET ||
      process.env.YOUTUBE_CLIENT_SECRET ||
      ''
    ).trim();
    return { clientId, clientSecret };
  };

  const resolveYouTubeCallbackUrl = (req: express.Request): string => {
    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    if (envAppUrl && envAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envAppUrl)) {
      return `${envAppUrl}/auth/youtube/callback`;
    }
    const queryOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim().replace(/\/$/, '') : '';
    if (queryOrigin && /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(queryOrigin)) {
      return `${queryOrigin}/auth/youtube/callback`;
    }
    const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host || `localhost:${PORT}`;
    const proto = protoHeader || (hostHeader.includes('localhost') ? 'http' : 'https');
    return `${proto}://${hostHeader}/auth/youtube/callback`;
  };

  app.get('/api/youtube/status', (req, res) => {
    const { clientId, clientSecret } = getYouTubeOAuthCredentials();
    const callbackUrl = resolveYouTubeCallbackUrl(req);
    res.json({
      configured: Boolean(clientId && clientSecret),
      hasClientId: Boolean(clientId),
      callbackUrl,
    });
  });

  const ephemeralOAuthStateSecret = randomBytes(32).toString('hex');
  const getOAuthStateSigningKey = (): string =>
    (
      process.env.OAUTH_STATE_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      process.env.YOUTUBE_CLIENT_SECRET ||
      ephemeralOAuthStateSecret
    ).trim();

  const signYouTubeOAuthState = (data: {
    redirectUri: string;
    appRedirect?: string;
    openerOrigin?: string;
    ts: number;
  }): string => {
    const encodedData = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
    const sig = createHmac('sha256', getOAuthStateSigningKey())
      .update(encodedData)
      .digest('base64url');
    return `${encodedData}.${sig}`;
  };

  const verifyYouTubeOAuthState = (
    rawState: string
  ): {
    valid: boolean;
    redirectUri?: string;
    appRedirect?: string;
    openerOrigin?: string;
    reason?: string;
  } => {
    const dotIdx = rawState.indexOf('.');
    if (dotIdx <= 0) {
      return { valid: false, reason: 'missing_signature' };
    }
    const encodedData = rawState.slice(0, dotIdx);
    const providedSig = rawState.slice(dotIdx + 1);
    const expectedSig = createHmac('sha256', getOAuthStateSigningKey())
      .update(encodedData)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { valid: false, reason: 'invalid_signature' };
    }
    try {
      const parsed = JSON.parse(Buffer.from(encodedData, 'base64url').toString('utf8')) as {
        redirectUri?: string;
        appRedirect?: string;
        openerOrigin?: string;
        ts?: number;
      };
      const ts = typeof parsed.ts === 'number' ? parsed.ts : 0;
      if (!ts || Date.now() - ts > 15 * 60_000 || Date.now() - ts < -60_000) {
        return { valid: false, reason: 'expired' };
      }
      return {
        valid: true,
        redirectUri: parsed.redirectUri,
        appRedirect: parsed.appRedirect,
        openerOrigin: parsed.openerOrigin,
      };
    } catch {
      return { valid: false, reason: 'malformed_payload' };
    }
  };

  app.get('/api/youtube/auth-url', (req, res) => {
    const { clientId, clientSecret } = getYouTubeOAuthCredentials();
    const redirectUri = resolveYouTubeCallbackUrl(req);
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error:
          'إعدادات ربط يوتيوب (GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET) غير مضافة في Secrets بعد.',
        callbackUrl: redirectUri,
      });
      return;
    }

    const rawAppRedirect =
      typeof req.query.appRedirect === 'string' ? req.query.appRedirect.trim() : '';
    const appRedirect =
      rawAppRedirect.startsWith('com.quizforge.studio5://youtube-auth') ||
      rawAppRedirect.startsWith('com.quizforge.prostudio4://youtube-auth') ||
      rawAppRedirect.startsWith('com.quizpro.shortstudio3://youtube-auth') ||
      rawAppRedirect.startsWith('com.quizpro.shortstudio2://youtube-auth') ||
      rawAppRedirect.startsWith('com.quizpro.reelsstudio1://youtube-auth')
        ? rawAppRedirect
        : '';

    const queryOrigin =
      typeof req.query.origin === 'string' ? req.query.origin.trim().replace(/\/$/, '') : '';
    const headerOrigin =
      typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/$/, '') : '';
    const rawOpenerOrigin = queryOrigin || headerOrigin;
    const openerOrigin =
      rawOpenerOrigin &&
      (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(rawOpenerOrigin) ||
        rawOpenerOrigin === 'capacitor://localhost')
        ? rawOpenerOrigin
        : undefined;

    const statePayload = signYouTubeOAuthState({
      redirectUri,
      appRedirect: appRedirect || undefined,
      openerOrigin,
      ts: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl',
      access_type: 'offline',
      include_granted_scopes: 'true',
      prompt: 'select_account consent',
      state: statePayload,
    });

    res.json({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri,
    });
  });

  const handleYouTubeOAuthCallback = async (req: express.Request, res: express.Response) => {
    let appRedirect = '';
    const stateParam = typeof req.query.state === 'string' ? req.query.state : '';
    let redirectUri = resolveYouTubeCallbackUrl(req);
    let targetOpenerOrigin = '';
    let stateErrorReason: string | null = null;

    if (!stateParam) {
      stateErrorReason = 'missing_state';
    } else {
      const verified = verifyYouTubeOAuthState(stateParam);
      if (!verified.valid) {
        stateErrorReason = verified.reason || 'invalid_state';
      } else {
        if (verified.redirectUri && /^https?:\/\//i.test(verified.redirectUri)) {
          redirectUri = verified.redirectUri;
        }
        if (
          verified.appRedirect &&
          (verified.appRedirect.startsWith('com.quizforge.studio5://youtube-auth') ||
            verified.appRedirect.startsWith('com.quizforge.prostudio4://youtube-auth') ||
            verified.appRedirect.startsWith('com.quizpro.shortstudio3://youtube-auth') ||
            verified.appRedirect.startsWith('com.quizpro.shortstudio2://youtube-auth') ||
            verified.appRedirect.startsWith('com.quizpro.reelsstudio1://youtube-auth'))
        ) {
          appRedirect = verified.appRedirect;
        }
        if (
          verified.openerOrigin &&
          (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(verified.openerOrigin) ||
            verified.openerOrigin === 'capacitor://localhost')
        ) {
          targetOpenerOrigin = verified.openerOrigin;
        }
      }
    }

    const renderPopupResult = (payload: Record<string, unknown>, message: string) => {
      const jsonStr = JSON.stringify(payload).replace(/</g, '\\u003c');
      const deepLinkUrl = appRedirect
        ? `${appRedirect}#payload=${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')}`
        : '';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html lang="ar" dir="rtl">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ربط قناة YouTube</title></head>
  <body style="font-family:system-ui,-apple-system,sans-serif;background:#0c0c0c;color:#f4ead2;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <p style="font-size:16px;font-weight:700;margin-bottom:8px;">${message}</p>
      ${
        deepLinkUrl
          ? `<p style="font-size:12px;color:#b8a684;margin-bottom:16px;">جارٍ إعادتك إلى التطبيق...</p>
             <a href="${deepLinkUrl}" style="display:inline-block;padding:10px 20px;border-radius:10px;background:#00B050;color:#fff;font-weight:700;text-decoration:none;font-size:13px;">العودة إلى التطبيق الآن</a>`
          : `<p style="font-size:12px;color:#b8a684;">يمكنك إغلاق هذه النافذة والعودة للتطبيق.</p>`
      }
    </div>
    <script>
      try {
        if (${JSON.stringify(deepLinkUrl)}) {
          window.location.replace(${JSON.stringify(deepLinkUrl)});
        } else if (window.opener) {
          var postTarget = ${JSON.stringify(targetOpenerOrigin)} || window.location.origin;
          window.opener.postMessage(${jsonStr}, postTarget);
          setTimeout(function() { window.close(); }, 350);
        }
      } catch (e) {}
    </script>
  </body>
</html>`);
    };

    if (stateErrorReason) {
      renderPopupResult(
        {
          type: 'YOUTUBE_OAUTH_ERROR',
          error:
            stateErrorReason === 'expired'
              ? 'انتهت صلاحية جلسة الربط. أعد فتح نافذة ربط YouTube.'
              : 'تعذر التحقق من أمان طلب الربط (Invalid OAuth state).',
        },
        'تعذر التحقق من جلسة الربط.'
      );
      return;
    }

    try {
      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      if (oauthError) {
        renderPopupResult(
          { type: 'YOUTUBE_OAUTH_ERROR', error: `تم إلغاء الربط أو رفضه (${oauthError}).` },
          'لم يكتمل ربط قناة YouTube.'
        );
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      if (!code) {
        renderPopupResult(
          { type: 'YOUTUBE_OAUTH_ERROR', error: 'لم يصل رمز التحقق من Google.' },
          'تعذر إتمام الربط.'
        );
        return;
      }

      const { clientId, clientSecret } = getYouTubeOAuthCredentials();
      if (!clientId || !clientSecret) {
        renderPopupResult(
          {
            type: 'YOUTUBE_OAUTH_ERROR',
            error: 'بيانات GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET غير مضبوطة على الخادم.',
          },
          'إعدادات OAuth غير مكتملة.'
        );
        return;
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        renderPopupResult(
          {
            type: 'YOUTUBE_OAUTH_ERROR',
            error:
              tokenJson.error_description ||
              tokenJson.error ||
              'فشل الحصول على رمز الوصول من Google.',
          },
          'تعذر إكمال تفويض YouTube.'
        );
        return;
      }

      let channel: { id: string; title: string; thumbnailUrl?: string } | null = null;
      try {
        const chRes = await fetch(
          'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
          {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
          }
        );
        if (chRes.ok) {
          const chData = (await chRes.json()) as {
            items?: Array<{
              id?: string;
              snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
            }>;
          };
          const first = chData.items?.[0];
          if (first?.id) {
            channel = {
              id: first.id,
              title: first.snippet?.title || 'قناتي على YouTube',
              thumbnailUrl: first.snippet?.thumbnails?.default?.url,
            };
          }
        }
      } catch {
        // non-fatal
      }

      renderPopupResult(
        {
          type: 'YOUTUBE_OAUTH_SUCCESS',
          accessToken: tokenJson.access_token,
          expiresIn: tokenJson.expires_in ?? 3500,
          channel,
        },
        'تم ربط قناة YouTube بنجاح!'
      );
    } catch (err) {
      renderPopupResult(
        {
          type: 'YOUTUBE_OAUTH_ERROR',
          error: err instanceof Error ? err.message : 'حدث خطأ أثناء تفويض YouTube.',
        },
        'حدث خطأ غير متوقع.'
      );
    }
  };

  app.get(['/auth/youtube/callback', '/auth/youtube/callback/'], (req, res) => {
    void handleYouTubeOAuthCallback(req, res);
  });

  // ── Clawatar 3D VRM Proxy & Animation Catalog ───────────────────────────────
  const clawatarCacheDir = path.join(os.tmpdir(), 'clawatar-vrm-cache');
  const clawatarInflight = new Map<string, Promise<string>>();

  const ALLOWED_CLAWATAR_VRM_BASE =
    'https://huggingface.co/datasets/shuaishuaicdp/VRM/resolve/main/';

  const isAllowedClawatarHost = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      const h = parsed.hostname.toLowerCase();
      if (
        h === 'huggingface.co' ||
        h.endsWith('.huggingface.co') ||
        h === 'hf.co' ||
        h.endsWith('.hf.co')
      ) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  };

  const resolveClawatarRemoteUrl = (req: express.Request): { url: string; cacheKey: string } | null => {
    const fileParam = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    if (
      fileParam &&
      !fileParam.includes('..') &&
      /^[a-zA-Z0-9._-]+\.vrm$/i.test(fileParam)
    ) {
      return {
        url: `${ALLOWED_CLAWATAR_VRM_BASE}release-human-plus-comet-v1/models/${encodeURIComponent(fileParam)}`,
        cacheKey: fileParam,
      };
    }
    const urlParam = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (
      urlParam &&
      !urlParam.includes('..') &&
      urlParam.startsWith(ALLOWED_CLAWATAR_VRM_BASE) &&
      urlParam.toLowerCase().endsWith('.vrm')
    ) {
      const hash = createHash('sha256').update(urlParam).digest('hex').slice(0, 16);
      const baseName = path.basename(new URL(urlParam).pathname).replace(/[^a-zA-Z0-9._-]/g, '_');
      return {
        url: urlParam,
        cacheKey: `${hash}_${baseName}`,
      };
    }
    return null;
  };

  const CLAWATAR_MAX_BYTES = 50 * 1024 * 1024;

  const ensureClawatarVrmCached = async (remoteUrl: string, cacheKey: string): Promise<string> => {
    await fs.promises.mkdir(clawatarCacheDir, { recursive: true });
    const targetPath = path.join(clawatarCacheDir, cacheKey);
    try {
      const st = await fs.promises.stat(targetPath);
      if (st.isFile() && st.size > 1024) {
        return targetPath;
      }
    } catch {
      // cache miss
    }

    const existing = clawatarInflight.get(cacheKey);
    if (existing) return existing;

    const task = (async () => {
      const tmpPath = `${targetPath}.${randomBytes(4).toString('hex')}.tmp`;
      let currentUrl = isAllowedClawatarHost(remoteUrl);
      if (!currentUrl) {
        throw new Error('Disallowed VRM host');
      }

      let upstream: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidate = await withTimeout(
          fetch(currentUrl.toString(), { redirect: 'manual' }),
          30_000,
          'Clawatar VRM fetch'
        );
        if (candidate.status >= 300 && candidate.status < 400) {
          const loc = candidate.headers.get('location');
          if (!loc) break;
          const nextUrl = isAllowedClawatarHost(new URL(loc, currentUrl).toString());
          if (!nextUrl) {
            throw new Error('Blocked untrusted VRM redirect target');
          }
          currentUrl = nextUrl;
          continue;
        }
        upstream = candidate;
        break;
      }

      if (!upstream || !upstream.ok || !upstream.body) {
        throw new Error(`Failed to fetch VRM (${upstream?.status ?? 'no_response'})`);
      }
      const headerLen = Number(upstream.headers.get('content-length') || 0);
      if (headerLen > CLAWATAR_MAX_BYTES) {
        throw new Error('VRM file exceeds 50MB size limit');
      }
      const arrBuf = await upstream.arrayBuffer();
      if (arrBuf.byteLength > CLAWATAR_MAX_BYTES) {
        throw new Error('VRM payload exceeds 50MB size limit');
      }
      await fs.promises.writeFile(tmpPath, Buffer.from(arrBuf));
      await fs.promises.rename(tmpPath, targetPath);
      return targetPath;
    })().finally(() => {
      clawatarInflight.delete(cacheKey);
    });

    clawatarInflight.set(cacheKey, task);
    return task;
  };

  app.get('/api/clawatar/vrm-proxy', async (req, res) => {
    const resolved = resolveClawatarRemoteUrl(req);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid VRM file or URL parameter.' });
      return;
    }
    try {
      const cachedPath = await ensureClawatarVrmCached(resolved.url, resolved.cacheKey);
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(cachedPath);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch VRM model.',
      });
    }
  });

  app.get('/api/clawatar/animations', async (_req, res) => {
    try {
      const animDir = path.resolve(process.cwd(), 'public/animations');
      const catalogPath = path.join(animDir, 'catalog.json');
      const raw = await fs.promises.readFile(catalogPath, 'utf8');
      const parsed = JSON.parse(raw) as { animations?: Array<{ id: string; file: string }> };
      const diskFiles = new Set(await fs.promises.readdir(animDir));
      const valid = (parsed.animations || []).filter((a) => diskFiles.has(a.file));
      res.json({ animations: valid });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load Clawatar animations catalog.',
      });
    }
  });

  const httpServer = http.createServer(app);

  // Mount Vite dev middleware or serve static production build
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    prune() {},
    dispose() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
`);
      });
    }

    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: !hmrDisabled,
          ws: hmrDisabled ? false : { server: httpServer },
        },
        appType: 'spa',
      })
    );
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`QuizPro Reels Studio server running on http://${HOST}:${PORT}`);
  });
}

void startServer();
