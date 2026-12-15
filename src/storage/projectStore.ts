import {
  AMBIENT_SOUND_PRESETS,
  AmbientSoundId,
  AudioSlotId,
  BackgroundFilterId,
  BackgroundMotion,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  DEFAULT_AUDIO,
  ExplanationCardStyle,
  OptionAppearEffect,
  ProjectWorkspaceType,
  QuestionSlide,
  QuizProject,
  SlideType,
  StoryCharacterProfile,
  StoryCinemaSettings,
  StoryDialogueLine,
  StoryScene,
  StudioMode,
  TemplateSettings,
  VideoAspectRatio,
  applyCustomTemplateSettings,
  applyThemeBackgroundOnly,
  createDefaultProject,
  createUniqueId,
  inferProjectWorkspaceType,
  isValidStudioFontFamily,
} from '../types/quiz';
import {
  DEFAULT_STORY_CINEMA_SETTINGS,
  createDefaultStoryCharacters,
  createDefaultStoryScenes,
} from '../data/storyAssets';

const DB_NAME = 'quizpro_reels_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_PROJECT_KEY = 'quizpro_active_project_v1';
const LIBRARY_INDEX_KEY = 'quizpro_projects_library_index_v1';
const ACTIVE_PROJECT_ID_KEY = 'quizpro_active_project_id_v1';
const ACTIVE_PROJECT_BY_WORKSPACE_KEY = 'quizpro_active_project_by_workspace_v1';
const PROJECT_ITEM_PREFIX = 'project_item_';
const PROJECT_SLIDE_PREFIX = 'project_slide_';
const AI_MEDIA_PREFIX = 'ai_presenter_blob_';
const CURRENT_SCHEMA_VERSION = 9;
const AUDIO_SLOT_KEYS: AudioSlotId[] = [
  'questionEnter',
  'optionEnter',
  'countdownTick',
  'suspense',
  'correctReveal',
  'slideTransition',
  'narrativeBeat',
  'explanationReveal',
  'endCardEnter',
  'bgMusic',
];
const VALID_AMBIENT_IDS = new Set<AmbientSoundId>([
  'none',
  ...AMBIENT_SOUND_PRESETS.map((p) => p.id),
]);

let storeOpChain: Promise<unknown> = Promise.resolve();

function enqueueStoreOp<T>(task: () => Promise<T>): Promise<T> {
  const next = storeOpChain.then(task, task);
  storeOpChain = next.catch(() => undefined);
  return next;
}

export function deepCloneValue<T>(value: T): T {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(value);
    }
  } catch {
    // fallback to JSON deep copy
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function deepCloneSlide(slide: QuestionSlide, withFreshId = false): QuestionSlide {
  const cloned = deepCloneValue(slide);
  if (withFreshId) {
    cloned.id = createUniqueId('slide');
  }
  return cloned;
}

export function deepCloneProject(
  project: QuizProject,
  options?: { newId?: string; newName?: string; freshSlideIds?: boolean }
): QuizProject {
  const cloned = deepCloneValue(project);
  if (options?.newId) {
    cloned.id = options.newId;
  }
  if (options?.newName !== undefined) {
    cloned.name = options.newName;
  }
  if (options?.freshSlideIds && Array.isArray(cloned.slides)) {
    cloned.slides = cloned.slides.map((s, idx) => ({
      ...s,
      id: createUniqueId(`slide-${idx + 1}`),
    }));
  }
  cloned.updatedAt = Date.now();
  return cloned;
}

export interface ProjectSummary {
  id: string;
  name: string;
  studioMode?: StudioMode;
  workspaceType?: ProjectWorkspaceType;
  primarySlideType?: SlideType;
  slideCount: number;
  aspectRatio: VideoAspectRatio;
  updatedAt: number;
}

const ASSET_BLOB_PREFIX = 'asset_blob_';
const ASSET_POINTER_PREFIX = 'idb-asset://';
const OFFLOAD_THRESHOLD_CHARS = 24_576;

let sharedDbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (sharedDbPromise) return sharedDbPromise;
  sharedDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      sharedDbPromise = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sharedDbPromise = null;
        reject(new Error('IndexedDB open timeout'));
      }
    }, 2000);

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        clearTimeout(timer);
        db.onclose = () => {
          sharedDbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          sharedDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          sharedDbPromise = null;
          reject(request.error);
        }
      };
      request.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          sharedDbPromise = null;
          reject(new Error('IndexedDB blocked'));
        }
      };
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        sharedDbPromise = null;
        reject(err);
      }
    }
  });
  return sharedDbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(undefined);
    }, 2000);

    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        clearTimeout(timer);
        resolve(req.result as T | undefined);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve(undefined);
      };
    } catch {
      clearTimeout(timer);
      sharedDbPromise = null;
      resolve(undefined);
    }
  });
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => {
        resolve();
      };
      req.onerror = () => {
        reject(req.error);
      };
    } catch (err) {
      sharedDbPromise = null;
      reject(err);
    }
  });
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => {
        resolve();
      };
      req.onerror = () => {
        resolve();
      };
    } catch {
      sharedDbPromise = null;
      resolve();
    }
  });
}

async function idbGetAllKeys(): Promise<string[]> {
  const db = await openDatabase();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve([]);
    }, 3000);
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      if (typeof store.getAllKeys === 'function') {
        const req = store.getAllKeys();
        req.onsuccess = () => {
          clearTimeout(timer);
          const keys = Array.isArray(req.result) ? req.result.map((k) => String(k)) : [];
          resolve(keys);
        };
        req.onerror = () => {
          clearTimeout(timer);
          resolve([]);
        };
      } else {
        const keys: string[] = [];
        const req = store.openKeyCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            keys.push(String(cursor.key));
            cursor.continue();
          } else {
            clearTimeout(timer);
            resolve(keys);
          }
        };
        req.onerror = () => {
          clearTimeout(timer);
          resolve(keys);
        };
      }
    } catch {
      clearTimeout(timer);
      sharedDbPromise = null;
      resolve([]);
    }
  });
}

function hashDataString(input: string): string {
  let h1 = 2166136261;
  let h2 = 3735928559;
  // Hash EVERY character so different assets of similar size never collide
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + (i & 255);
    h2 = Math.imul(h2, 2246822519);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${input.length}`;
}

function dataUrlToBlobSync(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /data:([^;]+)/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const isBase64 = /;base64/i.test(header);
  try {
    if (!isBase64) {
      return new Blob([decodeURIComponent(body)], { type: mime });
    }
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function blobToDataUrlAsync(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function offloadDataUrl(val: string | undefined): Promise<string | undefined> {
  if (!val || typeof val !== 'string') return val;
  if (val.startsWith(ASSET_POINTER_PREFIX) || val.length <= OFFLOAD_THRESHOLD_CHARS) return val;
  if (!val.startsWith('data:')) return val;
  const blob = dataUrlToBlobSync(val);
  if (!blob) return val;
  const hash = hashDataString(val);
  try {
    const existing = await idbGet<Blob>(`${ASSET_BLOB_PREFIX}${hash}`);
    if (!(existing instanceof Blob) || existing.size === 0) {
      await idbSet(`${ASSET_BLOB_PREFIX}${hash}`, blob);
    }
    return `${ASSET_POINTER_PREFIX}${hash}`;
  } catch {
    return val;
  }
}

async function hydrateDataUrl(
  val: string | undefined,
  cache: Map<string, string>
): Promise<string | undefined> {
  if (!val || typeof val !== 'string' || !val.startsWith(ASSET_POINTER_PREFIX)) return val;
  const hash = val.slice(ASSET_POINTER_PREFIX.length);
  const cached = cache.get(hash);
  if (cached) return cached;
  try {
    const blob = await idbGet<Blob>(`${ASSET_BLOB_PREFIX}${hash}`);
    if (blob instanceof Blob && blob.size > 0) {
      const dataUrl = await blobToDataUrlAsync(blob);
      cache.set(hash, dataUrl);
      return dataUrl;
    }
  } catch {
    // ignore missing blob gracefully
  }
  return undefined;
}

export async function resolveIdbAssetArrayBuffer(pointer: string): Promise<ArrayBuffer | null> {
  if (!pointer || typeof pointer !== 'string' || !pointer.startsWith(ASSET_POINTER_PREFIX)) {
    return null;
  }
  const hash = pointer.slice(ASSET_POINTER_PREFIX.length);
  try {
    const blob = await idbGet<Blob>(`${ASSET_BLOB_PREFIX}${hash}`);
    if (blob instanceof Blob && blob.size > 0) {
      return await blob.arrayBuffer();
    }
  } catch {
    // ignore IndexedDB lookup failure
  }
  return null;
}

export async function offloadProjectMediaBlobs(project: QuizProject): Promise<QuizProject> {
  const tpl = { ...project.template };
  tpl.customBgDataUrl = await offloadDataUrl(tpl.customBgDataUrl);
  tpl.customBgVideoDataUrl = await offloadDataUrl(tpl.customBgVideoDataUrl);
  tpl.brandLogoDataUrl = await offloadDataUrl(tpl.brandLogoDataUrl);
  tpl.presenterPhotoDataUrl = await offloadDataUrl(tpl.presenterPhotoDataUrl);
  if (tpl.introHookAudio?.dataUrl) {
    tpl.introHookAudio = {
      ...tpl.introHookAudio,
      dataUrl: (await offloadDataUrl(tpl.introHookAudio.dataUrl)) || tpl.introHookAudio.dataUrl,
    };
  }
  if (tpl.endCardAudio?.dataUrl) {
    tpl.endCardAudio = {
      ...tpl.endCardAudio,
      dataUrl: (await offloadDataUrl(tpl.endCardAudio.dataUrl)) || tpl.endCardAudio.dataUrl,
    };
  }
  if (tpl.midEngagementAudio?.dataUrl) {
    tpl.midEngagementAudio = {
      ...tpl.midEngagementAudio,
      dataUrl:
        (await offloadDataUrl(tpl.midEngagementAudio.dataUrl)) || tpl.midEngagementAudio.dataUrl,
    };
  }
  if (tpl.aiPresenter?.customBgDataUrl) {
    tpl.aiPresenter = {
      ...tpl.aiPresenter,
      customBgDataUrl: await offloadDataUrl(tpl.aiPresenter.customBgDataUrl),
    };
  }

  const audioCopy = { ...project.audio };
  for (const slotKey of AUDIO_SLOT_KEYS) {
    const slot = audioCopy[slotKey];
    if (slot?.customDataUrl) {
      audioCopy[slotKey] = {
        ...slot,
        customDataUrl: await offloadDataUrl(slot.customDataUrl),
      };
    }
  }
  if (audioCopy.ambient?.customDataUrl) {
    audioCopy.ambient = {
      ...audioCopy.ambient,
      customDataUrl: await offloadDataUrl(audioCopy.ambient.customDataUrl),
    };
  }

  const slidesCopy = await Promise.all(
    project.slides.map(async (s) => {
      const next = { ...s };
      if (next.imageDataUrl) {
        next.imageDataUrl = await offloadDataUrl(next.imageDataUrl);
      }
      if (next.revealImageDataUrl) {
        next.revealImageDataUrl = await offloadDataUrl(next.revealImageDataUrl);
      }
      if (next.slideBgDataUrl) {
        next.slideBgDataUrl = await offloadDataUrl(next.slideBgDataUrl);
      }
      if (Array.isArray(next.optionImages)) {
        const imgs = await Promise.all(
          next.optionImages.map(async (img) =>
            img?.dataUrl
              ? { ...img, dataUrl: (await offloadDataUrl(img.dataUrl)) || img.dataUrl }
              : img
          )
        );
        next.optionImages = imgs as QuestionSlide['optionImages'];
      }
      if (next.voiceover) {
        const vo = { ...next.voiceover };
        if (vo.question?.dataUrl) {
          vo.question = {
            ...vo.question,
            dataUrl: (await offloadDataUrl(vo.question.dataUrl)) || vo.question.dataUrl,
          };
        }
        if (Array.isArray(vo.options)) {
          const voOpts = await Promise.all(
            vo.options.map(async (clip) =>
              clip?.dataUrl
                ? { ...clip, dataUrl: (await offloadDataUrl(clip.dataUrl)) || clip.dataUrl }
                : clip
            )
          );
          vo.options = voOpts as NonNullable<QuestionSlide['voiceover']>['options'];
        }
        if (vo.answer?.dataUrl) {
          vo.answer = {
            ...vo.answer,
            dataUrl: (await offloadDataUrl(vo.answer.dataUrl)) || vo.answer.dataUrl,
          };
        }
        if (vo.explanation?.dataUrl) {
          vo.explanation = {
            ...vo.explanation,
            dataUrl: (await offloadDataUrl(vo.explanation.dataUrl)) || vo.explanation.dataUrl,
          };
        }
        if (vo.engagement?.dataUrl) {
          vo.engagement = {
            ...vo.engagement,
            dataUrl: (await offloadDataUrl(vo.engagement.dataUrl)) || vo.engagement.dataUrl,
          };
        }
        next.voiceover = vo;
      }
      return next;
    })
  );

  const storyCharsCopy = Array.isArray(project.storyCharacters)
    ? await Promise.all(
        project.storyCharacters.map(async (c) => ({
          ...c,
          avatarUrl: (await offloadDataUrl(c.avatarUrl)) || c.avatarUrl,
        }))
      )
    : undefined;

  const storyScenesCopy = Array.isArray(project.storyScenes)
    ? await Promise.all(
        project.storyScenes.map(async (sc) => {
          const nextSc = { ...sc };
          if (nextSc.customLocationUrl) {
            nextSc.customLocationUrl = await offloadDataUrl(nextSc.customLocationUrl);
          }
          if (Array.isArray(nextSc.lines)) {
            nextSc.lines = await Promise.all(
              nextSc.lines.map(async (line) =>
                line.voiceClip?.dataUrl
                  ? {
                      ...line,
                      voiceClip: {
                        ...line.voiceClip,
                        dataUrl:
                          (await offloadDataUrl(line.voiceClip.dataUrl)) || line.voiceClip.dataUrl,
                      },
                    }
                  : line
              )
            );
          }
          return nextSc;
        })
      )
    : undefined;

  return {
    ...project,
    template: tpl,
    audio: audioCopy,
    slides: slidesCopy,
    storyCharacters: storyCharsCopy,
    storyScenes: storyScenesCopy,
  };
}

export async function hydrateProjectMedia(project: QuizProject): Promise<QuizProject> {
  const cache = new Map<string, string>();
  const tpl = { ...project.template };
  tpl.customBgDataUrl = await hydrateDataUrl(tpl.customBgDataUrl, cache);
  tpl.customBgVideoDataUrl = await hydrateDataUrl(tpl.customBgVideoDataUrl, cache);
  tpl.brandLogoDataUrl = await hydrateDataUrl(tpl.brandLogoDataUrl, cache);
  tpl.presenterPhotoDataUrl = await hydrateDataUrl(tpl.presenterPhotoDataUrl, cache);
  if (tpl.introHookAudio?.dataUrl) {
    const resolved = await hydrateDataUrl(tpl.introHookAudio.dataUrl, cache);
    tpl.introHookAudio = resolved ? { ...tpl.introHookAudio, dataUrl: resolved } : undefined;
  }
  if (tpl.endCardAudio?.dataUrl) {
    const resolved = await hydrateDataUrl(tpl.endCardAudio.dataUrl, cache);
    tpl.endCardAudio = resolved ? { ...tpl.endCardAudio, dataUrl: resolved } : undefined;
  }
  if (tpl.midEngagementAudio?.dataUrl) {
    const resolved = await hydrateDataUrl(tpl.midEngagementAudio.dataUrl, cache);
    tpl.midEngagementAudio = resolved
      ? { ...tpl.midEngagementAudio, dataUrl: resolved }
      : undefined;
  }
  if (tpl.aiPresenter?.customBgDataUrl) {
    tpl.aiPresenter = {
      ...tpl.aiPresenter,
      customBgDataUrl: await hydrateDataUrl(tpl.aiPresenter.customBgDataUrl, cache),
    };
  }

  const audioCopy = { ...project.audio };
  for (const slotKey of AUDIO_SLOT_KEYS) {
    const slot = audioCopy[slotKey];
    if (slot?.customDataUrl) {
      audioCopy[slotKey] = {
        ...slot,
        customDataUrl: await hydrateDataUrl(slot.customDataUrl, cache),
      };
    }
  }
  if (audioCopy.ambient?.customDataUrl) {
    audioCopy.ambient = {
      ...audioCopy.ambient,
      customDataUrl: await hydrateDataUrl(audioCopy.ambient.customDataUrl, cache),
    };
  }

  const slidesCopy = await Promise.all(
    project.slides.map(async (s) => {
      const next = { ...s };
      if (next.imageDataUrl) {
        next.imageDataUrl = await hydrateDataUrl(next.imageDataUrl, cache);
      }
      if (next.revealImageDataUrl) {
        next.revealImageDataUrl = await hydrateDataUrl(next.revealImageDataUrl, cache);
      }
      if (next.slideBgDataUrl) {
        next.slideBgDataUrl = await hydrateDataUrl(next.slideBgDataUrl, cache);
      }
      if (Array.isArray(next.optionImages)) {
        const imgs = await Promise.all(
          next.optionImages.map(async (img) => {
            if (!img?.dataUrl) return img;
            const resolved = await hydrateDataUrl(img.dataUrl, cache);
            return resolved ? { ...img, dataUrl: resolved } : undefined;
          })
        );
        next.optionImages = imgs as QuestionSlide['optionImages'];
      }
      if (next.voiceover) {
        const vo = { ...next.voiceover };
        if (vo.question?.dataUrl) {
          const resolved = await hydrateDataUrl(vo.question.dataUrl, cache);
          vo.question = resolved ? { ...vo.question, dataUrl: resolved } : undefined;
        }
        if (Array.isArray(vo.options)) {
          const voOpts = await Promise.all(
            vo.options.map(async (clip) => {
              if (!clip?.dataUrl) return clip;
              const resolved = await hydrateDataUrl(clip.dataUrl, cache);
              return resolved ? { ...clip, dataUrl: resolved } : undefined;
            })
          );
          vo.options = voOpts as NonNullable<QuestionSlide['voiceover']>['options'];
        }
        if (vo.answer?.dataUrl) {
          const resolved = await hydrateDataUrl(vo.answer.dataUrl, cache);
          vo.answer = resolved ? { ...vo.answer, dataUrl: resolved } : undefined;
        }
        if (vo.explanation?.dataUrl) {
          const resolved = await hydrateDataUrl(vo.explanation.dataUrl, cache);
          vo.explanation = resolved ? { ...vo.explanation, dataUrl: resolved } : undefined;
        }
        if (vo.engagement?.dataUrl) {
          const resolved = await hydrateDataUrl(vo.engagement.dataUrl, cache);
          vo.engagement = resolved ? { ...vo.engagement, dataUrl: resolved } : undefined;
        }
        next.voiceover = vo;
      }
      return next;
    })
  );

  const storyCharsCopy = Array.isArray(project.storyCharacters)
    ? await Promise.all(
        project.storyCharacters.map(async (c) => ({
          ...c,
          avatarUrl: (await hydrateDataUrl(c.avatarUrl, cache)) || c.avatarUrl,
        }))
      )
    : undefined;

  const storyScenesCopy = Array.isArray(project.storyScenes)
    ? await Promise.all(
        project.storyScenes.map(async (sc) => {
          const nextSc = { ...sc };
          if (nextSc.customLocationUrl) {
            nextSc.customLocationUrl = await hydrateDataUrl(nextSc.customLocationUrl, cache);
          }
          if (Array.isArray(nextSc.lines)) {
            nextSc.lines = await Promise.all(
              nextSc.lines.map(async (line) => {
                if (!line.voiceClip?.dataUrl) return line;
                const resolved = await hydrateDataUrl(line.voiceClip.dataUrl, cache);
                return {
                  ...line,
                  voiceClip: resolved ? { ...line.voiceClip, dataUrl: resolved } : undefined,
                };
              })
            );
          }
          return nextSc;
        })
      )
    : undefined;

  return {
    ...project,
    template: tpl,
    audio: audioCopy,
    slides: slidesCopy,
    storyCharacters: storyCharsCopy,
    storyScenes: storyScenesCopy,
  };
}

export async function saveAiMediaBlob(mediaKey: string, blob: Blob): Promise<void> {
  if (!mediaKey || !blob || blob.size === 0) return;
  try {
    await idbSet(`${AI_MEDIA_PREFIX}${mediaKey}`, blob);
  } catch {
    // ignore storage quota errors
  }
}

export async function loadAiMediaBlob(mediaKey: string): Promise<Blob | undefined> {
  if (!mediaKey) return undefined;
  try {
    const val = await idbGet<Blob>(`${AI_MEDIA_PREFIX}${mediaKey}`);
    return val instanceof Blob && val.size > 0 ? val : undefined;
  } catch {
    return undefined;
  }
}

export async function deleteAiMediaBlob(mediaKey: string): Promise<void> {
  if (!mediaKey) return;
  try {
    await idbDelete(`${AI_MEDIA_PREFIX}${mediaKey}`);
  } catch {
    // ignore
  }
}

function sanitizeSlide(raw: Partial<QuestionSlide> | null | undefined, idx: number): QuestionSlide {
  const slideType =
    raw?.slideType === 'multiple3' ||
    raw?.slideType === 'trueFalse' ||
    raw?.slideType === 'clues' ||
    raw?.slideType === 'versus' ||
    raw?.slideType === 'oddOneOut' ||
    raw?.slideType === 'emojiPuzzle' ||
    raw?.slideType === 'elimination' ||
    raw?.slideType === 'higherLower' ||
    raw?.slideType === 'tierList' ||
    raw?.slideType === 'fakeText' ||
    raw?.slideType === 'stroopTest' ||
    raw?.slideType === 'memoryFlash' ||
    raw?.slideType === 'wouldYouRather' ||
    raw?.slideType === 'bracket' ||
    raw?.slideType === 'wordCipher' ||
    raw?.slideType === 'opticalIllusion' ||
    raw?.slideType === 'barRace' ||
    raw?.slideType === 'storyScene' ||
    raw?.slideType === 'topList' ||
    raw?.slideType === 'quoteCard' ||
    raw?.slideType === 'dialogue' ||
    raw?.slideType === 'reminderKaraoke' ||
    raw?.slideType === 'stickmanScene' ||
    raw?.slideType === 'blitzRush' ||
    raw?.slideType === 'silhouetteGuess' ||
    raw?.slideType === 'connectionLink' ||
    raw?.slideType === 'teamBattle'
      ? raw.slideType
      : 'multiple';
  const rawOpts = Array.isArray(raw?.options) ? raw.options : [];
  const options: [string, string, string, string] = [
    typeof rawOpts[0] === 'string'
      ? rawOpts[0]
      : slideType === 'trueFalse'
        ? 'صح'
        : slideType === 'clues'
          ? 'التلميح الأول'
          : slideType === 'versus'
            ? 'الطرف الأول'
            : slideType === 'oddOneOut'
              ? '🍏'
              : slideType === 'emojiPuzzle'
                ? '👑🦁🌍'
                : slideType === 'higherLower'
                  ? 'جبل إيفرست'
                  : slideType === 'tierList'
                    ? 'الأفضل بلا منازع'
                    : slideType === 'fakeText'
                      ? 'مرحباً، أين أنت الآن؟'
                      : slideType === 'stroopTest'
                        ? 'أحمر'
                        : slideType === 'memoryFlash'
                          ? '🦁 🍎 🚗 ⭐ ⚽ 🔥 👑 🎸 🚀'
                          : slideType === 'wouldYouRather'
                            ? 'قراءة الأفكار 🧠'
                            : slideType === 'wordCipher'
                              ? 'فلسطين'
                              : slideType === 'opticalIllusion'
                                ? 'هل الدائرة تتحرك؟'
                                : slideType === 'barRace'
                                  ? 'برج خليفة | 828'
                                  : 'الخيار الأول',
    typeof rawOpts[1] === 'string'
      ? rawOpts[1]
      : slideType === 'trueFalse'
        ? 'خطأ'
        : slideType === 'clues'
          ? 'التلميح الثاني'
          : slideType === 'versus'
            ? 'الطرف الثاني'
            : slideType === 'oddOneOut'
              ? '🍐'
              : slideType === 'emojiPuzzle'
                ? 'فيلم شهير'
                : slideType === 'higherLower'
                  ? '8,849 م'
                  : slideType === 'tierList'
                    ? 'قوي جداً'
                    : slideType === 'fakeText'
                      ? 'في البيت أرتاح قليلاً'
                      : slideType === 'stroopTest'
                        ? 'أزرق'
                        : slideType === 'memoryFlash'
                          ? '👑'
                          : slideType === 'wouldYouRather'
                            ? 'الاختفاء التام 👻'
                            : slideType === 'wordCipher'
                              ? 'دولة عربية تشتهر بالزيتون'
                              : slideType === 'opticalIllusion'
                                ? 'الحلقات ثابتة والدماغ يتوهم الحركة!'
                                : slideType === 'barRace'
                                  ? 'ميرديكا | 679'
                                  : 'الخيار الثاني',
    typeof rawOpts[2] === 'string'
      ? rawOpts[2]
      : slideType === 'trueFalse' || slideType === 'versus'
        ? ''
        : slideType === 'clues'
          ? 'التلميح الثالث'
          : slideType === 'oddOneOut'
            ? 'ابحث جيداً'
            : slideType === 'emojiPuzzle'
              ? 'الأسد الملك'
              : slideType === 'higherLower'
                ? 'جبل كليمنجارو'
                : slideType === 'tierList'
                  ? 'ممتاز'
                  : slideType === 'fakeText'
                    ? 'كيف وأنا أراك أمامي الآن؟! 😱'
                    : slideType === 'stroopTest'
                      ? 'اللون هو: أزرق 🔵'
                      : slideType === 'memoryFlash'
                        ? '7'
                        : slideType === 'wouldYouRather'
                          ? '64'
                          : slideType === 'wordCipher'
                            ? '6 حروف'
                            : slideType === 'opticalIllusion'
                              ? 'spiral'
                              : slideType === 'barRace'
                                ? 'شنغهاي | 632'
                                : 'الخيار الثالث',
    typeof rawOpts[3] === 'string'
      ? rawOpts[3]
      : slideType === 'trueFalse' ||
          slideType === 'versus' ||
          slideType === 'multiple3' ||
          slideType === 'oddOneOut' ||
          slideType === 'emojiPuzzle' ||
          slideType === 'stroopTest' ||
          slideType === 'memoryFlash' ||
          slideType === 'wouldYouRather' ||
          slideType === 'wordCipher' ||
          slideType === 'opticalIllusion'
        ? ''
        : slideType === 'clues'
          ? 'الإجابة الصحيحة'
          : slideType === 'higherLower'
            ? '5,895 م'
            : slideType === 'tierList'
              ? 'عادي'
              : slideType === 'barRace'
                ? 'برج الساعة | 601'
                : 'الخيار الرابع',
  ];
  const rawIdx = Number(raw?.correctIndex);
  const maxOptIdx =
    slideType === 'trueFalse' ||
    slideType === 'versus' ||
    slideType === 'higherLower' ||
    slideType === 'wouldYouRather' ||
    slideType === 'teamBattle'
      ? 1
      : slideType === 'multiple3'
        ? 2
        : 3;
  const correctIndex =
    slideType === 'clues'
      ? 3
      : slideType === 'oddOneOut' ||
          slideType === 'emojiPuzzle' ||
          slideType === 'tierList' ||
          slideType === 'fakeText' ||
          slideType === 'stroopTest' ||
          slideType === 'memoryFlash' ||
          slideType === 'wordCipher' ||
          slideType === 'opticalIllusion' ||
          slideType === 'silhouetteGuess'
        ? 0
        : (Math.max(0, Math.min(maxOptIdx, Math.round(Number.isFinite(rawIdx) ? rawIdx : 0))) as
            | 0
            | 1
            | 2
            | 3);

  const imageChallengeMode =
    raw?.imageChallengeMode === 'blurToClear' ||
    raw?.imageChallengeMode === 'gradualClear' ||
    raw?.imageChallengeMode === 'zoomOutReveal' ||
    raw?.imageChallengeMode === 'tileGridReveal' ||
    raw?.imageChallengeMode === 'pixelMosaicReveal'
      ? raw.imageChallengeMode
      : 'normal';
  const rawBlur = Number(raw?.imageBlurStrength);
  const imageBlurStrength = Number.isFinite(rawBlur)
    ? Math.max(10, Math.min(50, Math.round(rawBlur)))
    : undefined;

  const imagePlacement =
    raw?.imagePlacement === 'insideBox' ||
    raw?.imagePlacement === 'belowBox' ||
    raw?.imagePlacement === 'slideBackground'
      ? raw.imagePlacement
      : 'aboveBox';
  const imageInsideLayout =
    raw?.imageInsideLayout === 'aboveText' ||
    raw?.imageInsideLayout === 'sideRight' ||
    raw?.imageInsideLayout === 'sideLeft' ||
    raw?.imageInsideLayout === 'backdrop'
      ? raw.imageInsideLayout
      : 'belowText';
  const rawImgScale = Number(raw?.imageScale);
  const imageScale = Number.isFinite(rawImgScale)
    ? Math.max(40, Math.min(180, Math.round(rawImgScale)))
    : undefined;
  const imageFit = raw?.imageFit === 'contain' ? 'contain' : raw?.imageFit === 'cover' ? 'cover' : undefined;
  const rawImgRad = Number(raw?.imageBorderRadius);
  const imageBorderRadius = Number.isFinite(rawImgRad)
    ? Math.max(0, Math.min(48, Math.round(rawImgRad)))
    : undefined;
  const rawImgOffX = Number(raw?.imageOffsetX);
  const imageOffsetX = Number.isFinite(rawImgOffX)
    ? Math.max(-220, Math.min(220, Math.round(rawImgOffX)))
    : undefined;
  const rawImgOffY = Number(raw?.imageOffsetY);
  const imageOffsetY = Number.isFinite(rawImgOffY)
    ? Math.max(-220, Math.min(220, Math.round(rawImgOffY)))
    : undefined;
  const rawSlideBgDim = Number(raw?.slideBgDimOpacity);
  const slideBgDimOpacity = Number.isFinite(rawSlideBgDim)
    ? Math.max(0, Math.min(0.85, Number(rawSlideBgDim.toFixed(2))))
    : undefined;
  const rawSlideBgBlur = Number(raw?.slideBgBlur);
  const slideBgBlur = Number.isFinite(rawSlideBgBlur)
    ? Math.max(0, Math.min(24, Math.round(rawSlideBgBlur)))
    : undefined;
  const slideBgFit =
    raw?.slideBgFit === 'contain' ? 'contain' : raw?.slideBgFit === 'cover' ? 'cover' : undefined;

  const rawOptImgs = Array.isArray(raw?.optionImages) ? raw.optionImages : undefined;
  const sanitizeOptImg = (entry: unknown) => {
    if (!entry || typeof entry !== 'object') return undefined;
    const rec = entry as { dataUrl?: unknown; name?: unknown; scale?: unknown };
    if (typeof rec.dataUrl !== 'string' || !rec.dataUrl) return undefined;
    const sc = Number(rec.scale);
    return {
      dataUrl: rec.dataUrl,
      name: typeof rec.name === 'string' ? rec.name : undefined,
      scale: Number.isFinite(sc) ? Math.max(50, Math.min(160, Math.round(sc))) : undefined,
    };
  };
  const optionImages = rawOptImgs
    ? ([
        sanitizeOptImg(rawOptImgs[0]),
        sanitizeOptImg(rawOptImgs[1]),
        sanitizeOptImg(rawOptImgs[2]),
        sanitizeOptImg(rawOptImgs[3]),
      ] as QuestionSlide['optionImages'])
    : undefined;

  const optionImagePlacement =
    raw?.optionImagePlacement === 'insideLeft' ||
    raw?.optionImagePlacement === 'insideTop' ||
    raw?.optionImagePlacement === 'coverFill' ||
    raw?.optionImagePlacement === 'aboveBox' ||
    raw?.optionImagePlacement === 'belowBox'
      ? raw.optionImagePlacement
      : raw?.optionImagePlacement === 'insideRight'
        ? 'insideRight'
        : undefined;
  const rawOptScale = Number(raw?.optionImageScale);
  const optionImageScale = Number.isFinite(rawOptScale)
    ? Math.max(40, Math.min(180, Math.round(rawOptScale)))
    : undefined;
  const optionImageFit =
    raw?.optionImageFit === 'contain'
      ? 'contain'
      : raw?.optionImageFit === 'cover'
        ? 'cover'
        : undefined;
  const rawOptRad = Number(raw?.optionImageRadius);
  const optionImageRadius = Number.isFinite(rawOptRad)
    ? Math.max(0, Math.min(36, Math.round(rawOptRad)))
    : undefined;
  const rawOptOffX = Number(raw?.optionImageOffsetX);
  const optionImageOffsetX = Number.isFinite(rawOptOffX)
    ? Math.max(-120, Math.min(120, Math.round(rawOptOffX)))
    : undefined;
  const rawOptOffY = Number(raw?.optionImageOffsetY);
  const optionImageOffsetY = Number.isFinite(rawOptOffY)
    ? Math.max(-120, Math.min(120, Math.round(rawOptOffY)))
    : undefined;

  const difficulty =
    raw?.difficulty === 'easy' || raw?.difficulty === 'medium' || raw?.difficulty === 'hard'
      ? raw.difficulty
      : 'none';

  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : createUniqueId(`slide-${idx + 1}`),
    slideType,
    disabled: Boolean(raw?.disabled) ? true : undefined,
    difficulty,
    badgeText: typeof raw?.badgeText === 'string' ? raw.badgeText : `السؤال ${idx + 1}`,
    question: typeof raw?.question === 'string' ? raw.question : 'اكتب نص السؤال هنا',
    imageDataUrl: typeof raw?.imageDataUrl === 'string' ? raw.imageDataUrl : undefined,
    imageName: typeof raw?.imageName === 'string' ? raw.imageName : undefined,
    revealImageDataUrl:
      typeof raw?.revealImageDataUrl === 'string' ? raw.revealImageDataUrl : undefined,
    revealImageName:
      typeof raw?.revealImageName === 'string' ? raw.revealImageName : undefined,
    imageChallengeMode,
    imageBlurStrength,
    imagePlacement,
    imageInsideLayout,
    imageScale,
    imageFit,
    imageBorderRadius,
    imageOffsetX,
    imageOffsetY,
    slideBgDataUrl: typeof raw?.slideBgDataUrl === 'string' ? raw.slideBgDataUrl : undefined,
    slideBgName: typeof raw?.slideBgName === 'string' ? raw.slideBgName : undefined,
    slideBgDimOpacity,
    slideBgBlur,
    slideBgFit,
    options,
    optionImages,
    optionImagePlacement,
    optionImageScale,
    optionImageFit,
    optionImageRadius,
    optionImageOffsetX,
    optionImageOffsetY,
    correctIndex,
    explanationText: typeof raw?.explanationText === 'string' ? raw.explanationText : '',
    explanationSource: typeof raw?.explanationSource === 'string' ? raw.explanationSource : undefined,
    spokenQuestion: typeof raw?.spokenQuestion === 'string' ? raw.spokenQuestion : undefined,
    spokenOptions: Array.isArray(raw?.spokenOptions)
      ? ([
          typeof raw.spokenOptions[0] === 'string' ? raw.spokenOptions[0] : '',
          typeof raw.spokenOptions[1] === 'string' ? raw.spokenOptions[1] : '',
          typeof raw.spokenOptions[2] === 'string' ? raw.spokenOptions[2] : '',
          typeof raw.spokenOptions[3] === 'string' ? raw.spokenOptions[3] : '',
        ] as [string, string, string, string])
      : undefined,
    spokenAnswer: typeof raw?.spokenAnswer === 'string' ? raw.spokenAnswer : undefined,
    episodeCliffhanger:
      typeof raw?.episodeCliffhanger === 'string' ? raw.episodeCliffhanger : undefined,
    commentBaitCliffhanger: Boolean(raw?.commentBaitCliffhanger),
    fakeoutPlotTwist: Boolean(raw?.fakeoutPlotTwist),
    sceneDurationSec:
      Number.isFinite(Number(raw?.sceneDurationSec))
        ? Math.max(2, Math.min(20, Number(raw?.sceneDurationSec)))
        : undefined,
    speakerNames:
      Array.isArray(raw?.speakerNames) && raw.speakerNames.length >= 2
        ? ([String(raw.speakerNames[0] || ''), String(raw.speakerNames[1] || '')] as [
            string,
            string,
          ])
        : undefined,
    reminderMood:
      raw?.reminderMood === 'dawnMist' ||
      raw?.reminderMood === 'starryNight' ||
      raw?.reminderMood === 'goldenDesert' ||
      raw?.reminderMood === 'rainCalm' ||
      raw?.reminderMood === 'emeraldMosque'
        ? raw.reminderMood
        : undefined,
    reminderWordTimings: Array.isArray(raw?.reminderWordTimings) ? raw.reminderWordTimings : undefined,
    sceneAction:
      raw?.sceneAction === 'explain' ||
      raw?.sceneAction === 'think' ||
      raw?.sceneAction === 'shock' ||
      raw?.sceneAction === 'celebrate' ||
      raw?.sceneAction === 'question' ||
      raw?.sceneAction === 'pray'
        ? raw.sceneAction
        : undefined,
    sceneActorStyle:
      raw?.sceneActorStyle === 'stickman' || raw?.sceneActorStyle === 'animeHero'
        ? raw.sceneActorStyle
        : undefined,
    sceneCameraMotion:
      raw?.sceneCameraMotion === 'static' ||
      raw?.sceneCameraMotion === 'zoomIn' ||
      raw?.sceneCameraMotion === 'zoomOut' ||
      raw?.sceneCameraMotion === 'panLeft' ||
      raw?.sceneCameraMotion === 'shake'
        ? raw.sceneCameraMotion
        : undefined,
    voiceover: raw?.voiceover,
    presenterCues: Array.isArray(raw?.presenterCues) ? raw.presenterCues : undefined,
    engagementCtaText:
      typeof raw?.engagementCtaText === 'string' && raw.engagementCtaText.trim()
        ? raw.engagementCtaText
        : undefined,
    engagementCtaDuration: Number.isFinite(Number(raw?.engagementCtaDuration))
      ? Math.max(1.2, Math.min(12, Number(raw?.engagementCtaDuration)))
      : undefined,
    spotDiffTarget:
      raw?.spotDiffTarget &&
      Number.isFinite(Number(raw.spotDiffTarget.xPct)) &&
      Number.isFinite(Number(raw.spotDiffTarget.yPct))
        ? {
            xPct: Math.max(4, Math.min(96, Number(raw.spotDiffTarget.xPct))),
            yPct: Math.max(4, Math.min(96, Number(raw.spotDiffTarget.yPct))),
            radiusPct: Number.isFinite(Number(raw.spotDiffTarget.radiusPct))
              ? Math.max(4, Math.min(28, Number(raw.spotDiffTarget.radiusPct)))
              : undefined,
            label:
              typeof raw.spotDiffTarget.label === 'string'
                ? raw.spotDiffTarget.label
                : undefined,
          }
        : undefined,
    cipherVisualMode:
      raw?.cipherVisualMode === 'opticalGrid' || raw?.cipherVisualMode === 'tiles'
        ? raw.cipherVisualMode
        : undefined,
    secondaryQuestion:
      typeof raw?.secondaryQuestion === 'string' ? raw.secondaryQuestion : undefined,
    secondaryExplanation:
      typeof raw?.secondaryExplanation === 'string' ? raw.secondaryExplanation : undefined,
    thinkingDuration:
      raw?.thinkingDuration !== undefined &&
      raw?.thinkingDuration !== null &&
      Number.isFinite(Number(raw.thinkingDuration)) &&
      Number(raw.thinkingDuration) >= 1
        ? Math.max(1, Math.min(60, Math.round(Number(raw.thinkingDuration) * 10) / 10))
        : undefined,
  };
}

function sanitizeNumber(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeStoryCharacter(
  raw: Partial<StoryCharacterProfile> | null | undefined,
  idx: number
): StoryCharacterProfile {
  const defaults = createDefaultStoryCharacters();
  const fb = defaults[idx % defaults.length];
  const validVoice =
    raw?.voiceName === 'Kore' ||
    raw?.voiceName === 'Puck' ||
    raw?.voiceName === 'Charon' ||
    raw?.voiceName === 'Fenrir' ||
    raw?.voiceName === 'Zephyr'
      ? raw.voiceName
      : fb.voiceName;
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : `char-${Date.now()}-${idx}`,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name : fb.name,
    roleTitle: typeof raw?.roleTitle === 'string' ? raw.roleTitle : fb.roleTitle,
    avatarUrl: typeof raw?.avatarUrl === 'string' && raw.avatarUrl ? raw.avatarUrl : fb.avatarUrl,
    voiceName: validVoice,
    accentColor: typeof raw?.accentColor === 'string' && raw.accentColor ? raw.accentColor : fb.accentColor,
  };
}

function sanitizeStoryLine(
  raw: Partial<StoryDialogueLine> | null | undefined,
  idx: number
): StoryDialogueLine {
  const pos =
    raw?.position === 'left' || raw?.position === 'center' ? raw.position : 'right';
  const expr =
    raw?.expression === 'happy' ||
    raw?.expression === 'serious' ||
    raw?.expression === 'surprised'
      ? raw.expression
      : 'calm';
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : `line-${Date.now()}-${idx}`,
    speakerId: typeof raw?.speakerId === 'string' && raw.speakerId ? raw.speakerId : 'wise_narrator',
    position: pos,
    expression: expr,
    text: typeof raw?.text === 'string' ? raw.text : '',
    durationSec:
      typeof raw?.durationSec === 'number' && Number.isFinite(raw.durationSec)
        ? Math.max(0.8, Math.min(20, raw.durationSec))
        : undefined,
    voiceClip: raw?.voiceClip?.dataUrl ? raw.voiceClip : undefined,
  };
}

function sanitizeStoryScene(
  raw: Partial<StoryScene> | null | undefined,
  idx: number
): StoryScene {
  const cam =
    raw?.cameraMotion === 'zoomOut' ||
    raw?.cameraMotion === 'panLeft' ||
    raw?.cameraMotion === 'panRight' ||
    raw?.cameraMotion === 'breathing'
      ? raw.cameraMotion
      : 'zoomIn';
  const atmo =
    raw?.atmosphere === 'goldenDust' ||
    raw?.atmosphere === 'starlight' ||
    raw?.atmosphere === 'lanternGlow' ||
    raw?.atmosphere === 'rain'
      ? raw.atmosphere
      : 'none';
  const lines =
    Array.isArray(raw?.lines) && raw.lines.length > 0
      ? raw.lines.map((l, li) => sanitizeStoryLine(l, li))
      : [sanitizeStoryLine({ speakerId: 'wise_narrator', text: 'مشهد قصصي جديد...' }, 0)];
  const characterIds = Array.isArray(raw?.characterIds)
    ? raw.characterIds.filter((c): c is string => typeof c === 'string' && Boolean(c)).slice(0, 3)
    : ['honest_merchant', 'elder_scholar'];
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : `scene-${Date.now()}-${idx}`,
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : `المشهد ${idx + 1}`,
    locationId:
      typeof raw?.locationId === 'string' && raw.locationId ? raw.locationId : 'loc_ancient_souq',
    customLocationUrl:
      typeof raw?.customLocationUrl === 'string' ? raw.customLocationUrl : undefined,
    customLocationName:
      typeof raw?.customLocationName === 'string' ? raw.customLocationName : undefined,
    cameraMotion: cam,
    atmosphere: atmo,
    sceneBannerText: typeof raw?.sceneBannerText === 'string' ? raw.sceneBannerText : '',
    characterIds,
    lines,
    transition: raw?.transition || 'fade',
  };
}

export function ensureStoryDataOnProject(project: QuizProject): QuizProject {
  if (
    Array.isArray(project.storyCharacters) &&
    project.storyCharacters.length > 0 &&
    Array.isArray(project.storyScenes) &&
    project.storyScenes.length > 0 &&
    project.storySettings
  ) {
    return project;
  }
  return {
    ...project,
    storyTitle: project.storyTitle || 'ميزان الأمانة · قصة التاجر الصادق',
    storyCharacters:
      Array.isArray(project.storyCharacters) && project.storyCharacters.length > 0
        ? project.storyCharacters
        : createDefaultStoryCharacters(),
    storyScenes:
      Array.isArray(project.storyScenes) && project.storyScenes.length > 0
        ? project.storyScenes
        : createDefaultStoryScenes(),
    storySettings: {
      ...DEFAULT_STORY_CINEMA_SETTINGS,
      ...(project.storySettings ?? {}),
    },
  };
}

export function createDefaultStoryProject(customName?: string): QuizProject {
  const base = ensureStoryDataOnProject(createDefaultProject());
  return {
    ...base,
    id: `story-proj-${Date.now()}`,
    name: customName || 'مشروع قصة وحوار 3D',
    studioMode: 'storyStudio',
    storyTitle: customName || 'ميزان الأمانة · قصة التاجر الصادق',
    updatedAt: Date.now(),
  };
}

export function normalizeLoadedProject(
  result: Partial<QuizProject> | null | undefined
): QuizProject {
  const base = ensureStoryDataOnProject(createDefaultProject());
  if (!result || (!Array.isArray(result.slides) && !Array.isArray(result.storyScenes))) {
    return base;
  }
  const safeRawSlides =
    Array.isArray(result.slides) && result.slides.length > 0 ? result.slides : base.slides;

  let mergedTemplate = {
    ...DEFAULT_TEMPLATE,
    ...(result.template && typeof result.template === 'object' ? result.template : {}),
  };

  if (!result.schemaVersion || result.schemaVersion < 4) {
    if (result.template?.backgroundType === 'custom' && result.template?.customBgDataUrl) {
      mergedTemplate = {
        ...DEFAULT_TEMPLATE,
        ...result.template,
        backgroundType: 'custom',
        customBgDataUrl: result.template.customBgDataUrl,
        customBgName: result.template.customBgName,
      };
    } else {
      mergedTemplate = { ...DEFAULT_TEMPLATE };
    }
  } else if (result.schemaVersion < 5) {
    mergedTemplate = {
      ...mergedTemplate,
      timerMatchBackground: result.template?.timerMatchBackground ?? true,
    };
    if (
      (mergedTemplate.presetId === 'channelNavy' ||
        mergedTemplate.presetId === 'channelEmerald') &&
      mergedTemplate.timerColor?.toLowerCase() === '#000000'
    ) {
      mergedTemplate.timerColor = '#FFFFFF';
      mergedTemplate.timerBgColor =
        mergedTemplate.presetId === 'channelNavy' ? '#131d42' : '#0e3b2f';
    }
  }

  if ((result.schemaVersion ?? 0) < 8) {
    const looksLikeLegacyChannelDefaults =
      Math.abs((mergedTemplate.questionY ?? 36) - 36) < 0.5 &&
      Math.abs((mergedTemplate.timerY ?? 61) - 61) < 0.5 &&
      Math.abs((mergedTemplate.optionsStartY ?? 51.7) - 51.7) < 0.6;
    if (looksLikeLegacyChannelDefaults) {
      mergedTemplate.questionY = DEFAULT_TEMPLATE.questionY;
      mergedTemplate.questionWidth = DEFAULT_TEMPLATE.questionWidth;
      mergedTemplate.questionHeightPct = DEFAULT_TEMPLATE.questionHeightPct;
      mergedTemplate.questionFontSize = DEFAULT_TEMPLATE.questionFontSize;
      mergedTemplate.questionBorderRadius = DEFAULT_TEMPLATE.questionBorderRadius;
      mergedTemplate.timerY = DEFAULT_TEMPLATE.timerY;
      mergedTemplate.optionsStartY = DEFAULT_TEMPLATE.optionsStartY;
      mergedTemplate.optionsWidth = DEFAULT_TEMPLATE.optionsWidth;
      mergedTemplate.optionHeight = DEFAULT_TEMPLATE.optionHeight;
      mergedTemplate.optionFontSize = DEFAULT_TEMPLATE.optionFontSize;
    } else if ((mergedTemplate.timerY ?? 43) >= (mergedTemplate.optionsStartY ?? 51)) {
      // Ensure timer stays cleanly above option boxes
      mergedTemplate.timerY = Math.max(
        20,
        Math.min(DEFAULT_TEMPLATE.timerY, (mergedTemplate.optionsStartY ?? 51) - 8)
      );
    }
  }

  mergedTemplate = {
    ...DEFAULT_TEMPLATE,
    ...mergedTemplate,
    fontFamily: isValidStudioFontFamily(mergedTemplate.fontFamily)
      ? mergedTemplate.fontFamily
      : DEFAULT_TEMPLATE.fontFamily,
    aspectRatio:
      mergedTemplate.aspectRatio === '16:9'
        ? '16:9'
        : mergedTemplate.aspectRatio === '1:1'
          ? '1:1'
          : '9:16',
    timerMatchBackground: mergedTemplate.timerMatchBackground ?? true,
    useTimerVideo: mergedTemplate.useTimerVideo ?? true,
    boxGloss: mergedTemplate.boxGloss ?? true,
    enhanceAppearance: mergedTemplate.enhanceAppearance ?? true,
    wrongColor: mergedTemplate.wrongColor || DEFAULT_TEMPLATE.wrongColor,
    showSafeGuides: Boolean(mergedTemplate.showSafeGuides),
    safeZonePlatform:
      mergedTemplate.safeZonePlatform === 'tiktok' || mergedTemplate.safeZonePlatform === 'reels'
        ? mergedTemplate.safeZonePlatform
        : 'youtube',
    showEndCard: mergedTemplate.showEndCard ?? true,
    endCardText: mergedTemplate.endCardText || DEFAULT_TEMPLATE.endCardText,
    endCtaText: mergedTemplate.endCtaText ?? '',
    seamlessLoopBridgeText:
      typeof mergedTemplate.seamlessLoopBridgeText === 'string'
        ? mergedTemplate.seamlessLoopBridgeText
        : DEFAULT_TEMPLATE.seamlessLoopBridgeText,
    autoFitText: Boolean(mergedTemplate.autoFitText),
    timerColor: mergedTemplate.timerColor || DEFAULT_TEMPLATE.timerColor,
    timerBgColor: mergedTemplate.timerBgColor || DEFAULT_TEMPLATE.timerBgColor,
    brandLogoAnim: mergedTemplate.brandLogoAnim || 'pulse',
    brandLogoSize: sanitizeNumber(mergedTemplate.brandLogoSize, DEFAULT_TEMPLATE.brandLogoSize),
    brandLogoPosition: mergedTemplate.brandLogoPosition || 'topRight',
    brandHandleText: mergedTemplate.brandHandleText ?? '',
    brandChannelName:
      typeof mergedTemplate.brandChannelName === 'string' ? mergedTemplate.brandChannelName : '',
    showChannelName: mergedTemplate.showChannelName ?? true,
    brandAccentColor:
      typeof mergedTemplate.brandAccentColor === 'string' ? mergedTemplate.brandAccentColor : '',
    brandOpacity: sanitizeNumber(mergedTemplate.brandOpacity, DEFAULT_TEMPLATE.brandOpacity),
    showProgressCounter: mergedTemplate.showProgressCounter ?? false,

    boxStyle: mergedTemplate.boxStyle || 'flat',
    borderStyle: mergedTemplate.borderStyle || 'solid',
    freeLayoutMode: Boolean(mergedTemplate.freeLayoutMode),
    themeApplyMode: mergedTemplate.themeApplyMode === 'full' ? 'full' : 'bgOnly',
    hiddenLayers:
      mergedTemplate.hiddenLayers && typeof mergedTemplate.hiddenLayers === 'object'
        ? { ...mergedTemplate.hiddenLayers }
        : undefined,
    lockedLayers:
      mergedTemplate.lockedLayers && typeof mergedTemplate.lockedLayers === 'object'
        ? { ...mergedTemplate.lockedLayers }
        : undefined,
    badgeX: sanitizeNumber(mergedTemplate.badgeX, DEFAULT_TEMPLATE.badgeX ?? 50),
    badgeBorderRadius: sanitizeNumber(mergedTemplate.badgeBorderRadius, DEFAULT_TEMPLATE.badgeBorderRadius ?? 33),
    questionX: sanitizeNumber(mergedTemplate.questionX, DEFAULT_TEMPLATE.questionX ?? 50),
    questionTextAlign: mergedTemplate.questionTextAlign || 'center',
    optionsX: sanitizeNumber(mergedTemplate.optionsX, DEFAULT_TEMPLATE.optionsX ?? 50),
    optionsColGap: sanitizeNumber(mergedTemplate.optionsColGap, 0),
    timerPlacement: mergedTemplate.timerPlacement || 'aboveOptions',
    timerX: sanitizeNumber(mergedTemplate.timerX, 50),
    timerVisibilityMode: mergedTemplate.timerVisibilityMode || 'afterOptionsBeforeAnswer',
    timerUrgentPulse: mergedTemplate.timerUrgentPulse ?? true,
    timerUrgentThreshold: sanitizeNumber(mergedTemplate.timerUrgentThreshold, 3),
    timerUrgentColor: mergedTemplate.timerUrgentColor || '#EF4444',
    timerUrgentRushBanner: Boolean(mergedTemplate.timerUrgentRushBanner),
    timerUrgentRushText:
      typeof mergedTemplate.timerUrgentRushText === 'string' && mergedTemplate.timerUrgentRushText.trim()
        ? mergedTemplate.timerUrgentRushText
        : 'الوقت ينفد! 🔥',
    timerUrgentDoubleBeat: Boolean(mergedTemplate.timerUrgentDoubleBeat),
    timerUnitSuffix: mergedTemplate.timerUnitSuffix ?? '',
    timerOpacity: sanitizeNumber(mergedTemplate.timerOpacity, 1),
    timerBorderColor: mergedTemplate.timerBorderColor ?? '',
    timerBorderWidth: sanitizeNumber(mergedTemplate.timerBorderWidth, -1),
    questionToOptionsGap: sanitizeNumber(mergedTemplate.questionToOptionsGap, 0),
    optionsCenterGap: sanitizeNumber(mergedTemplate.optionsCenterGap, 24),
    explanationBgColor: mergedTemplate.explanationBgColor ?? '',
    explanationTextColor: mergedTemplate.explanationTextColor || '#FFFFFF',
    explanationX:
      typeof mergedTemplate.explanationX === 'number' && Number.isFinite(mergedTemplate.explanationX)
        ? Math.max(5, Math.min(95, mergedTemplate.explanationX))
        : undefined,
    explanationY:
      typeof mergedTemplate.explanationY === 'number' && Number.isFinite(mergedTemplate.explanationY)
        ? Math.max(5, Math.min(95, mergedTemplate.explanationY))
        : undefined,
    explanationWidth:
      typeof mergedTemplate.explanationWidth === 'number' &&
      Number.isFinite(mergedTemplate.explanationWidth)
        ? Math.max(30, Math.min(98, mergedTemplate.explanationWidth))
        : undefined,
    explanationOffsetY: sanitizeNumber(mergedTemplate.explanationOffsetY, 0),
    explanationDuration: Math.max(0, Math.min(12, sanitizeNumber(mergedTemplate.explanationDuration, 0))),
    explanationFontFamily: isValidStudioFontFamily(mergedTemplate.explanationFontFamily)
      ? mergedTemplate.explanationFontFamily
      : 'inherit',
    explanationFontSize: Math.max(20, Math.min(44, sanitizeNumber(mergedTemplate.explanationFontSize, 30))),
    explanationStyle:
      mergedTemplate.explanationStyle === 'pill' || mergedTemplate.explanationStyle === 'minimal'
        ? (mergedTemplate.explanationStyle as ExplanationCardStyle)
        : 'card',
    brandLogoX: sanitizeNumber(mergedTemplate.brandLogoX, 88),
    brandLogoY: sanitizeNumber(mergedTemplate.brandLogoY, 10),
    shadowIntensity: sanitizeNumber(mergedTemplate.shadowIntensity, 1),
    glowIntensity: sanitizeNumber(mergedTemplate.glowIntensity, 0),
    globalScale: sanitizeNumber(mergedTemplate.globalScale, 1),
    timerScale: sanitizeNumber(mergedTemplate.timerScale, 1),
    badgeScale: sanitizeNumber(mergedTemplate.badgeScale, 1),
    bgMotion: ((): BackgroundMotion => {
      const m = mergedTemplate.bgMotion;
      return m === 'slowZoom' ||
        m === 'particles' ||
        m === 'zoomAndParticles' ||
        m === 'bouncingBallLoop' ||
        m === 'neonTunnel' ||
        m === 'auroraWaves' ||
        m === 'ringEscape' ||
        m === 'synthwaveGrid' ||
        m === 'matrixQuiz' ||
        m === 'dynamicTension'
        ? m
        : 'none';
    })(),
    bgFilter: ((): BackgroundFilterId => {
      const f = mergedTemplate.bgFilter;
      return f === 'grayscale' ||
        f === 'warm' ||
        f === 'sepia' ||
        f === 'cool' ||
        f === 'highContrast' ||
        f === 'vintage'
        ? f
        : 'none';
    })(),
    bgFilterIntensity: Math.max(0, Math.min(1, sanitizeNumber(mergedTemplate.bgFilterIntensity, 0.85))),
    bgFilterTarget: mergedTemplate.bgFilterTarget === 'all' ? 'all' : 'background',
    revealConfetti: mergedTemplate.revealConfetti ?? false,
    revealShockwave: mergedTemplate.revealShockwave ?? false,
    highlightSpokenOption: mergedTemplate.highlightSpokenOption ?? true,
    spokenOptionColor:
      typeof mergedTemplate.spokenOptionColor === 'string' ? mergedTemplate.spokenOptionColor : '',
    showIntroHook: mergedTemplate.showIntroHook ?? false,
    introHookStyle:
      mergedTemplate.introHookStyle === 'channelBumper' ||
      mergedTemplate.introHookStyle === 'instantViral'
        ? mergedTemplate.introHookStyle
        : 'card',
    introHookTemplateId: mergedTemplate.introHookTemplateId ?? DEFAULT_TEMPLATE.introHookTemplateId,
    introHookBadge: typeof mergedTemplate.introHookBadge === 'string' ? mergedTemplate.introHookBadge : '',
    introHookAccentColor:
      typeof mergedTemplate.introHookAccentColor === 'string' ? mergedTemplate.introHookAccentColor : '',
    introHookText: mergedTemplate.introHookText ?? DEFAULT_TEMPLATE.introHookText,
    introHookDuration: sanitizeNumber(mergedTemplate.introHookDuration, 1.2),
    introHookAudio: mergedTemplate.introHookAudio?.dataUrl ? mergedTemplate.introHookAudio : undefined,
    introHookSfx: mergedTemplate.introHookSfx || 'whoosh',
    showEndSubscribeCta: mergedTemplate.showEndSubscribeCta ?? false,
    endCtaStyle:
      mergedTemplate.endCtaStyle === 'youtubeBar' ||
      mergedTemplate.endCtaStyle === 'commentChallenge' ||
      mergedTemplate.endCtaStyle === 'seamlessLoop'
        ? mergedTemplate.endCtaStyle
        : 'likeAndSubscribe',
    showPrizeLadder: mergedTemplate.showPrizeLadder ?? false,
    prizeLadderStyle: mergedTemplate.prizeLadderStyle || 'topStrip',
    prizeLadderTitle: mergedTemplate.prizeLadderTitle ?? 'الجائزة',
    prizeLadderAmounts:
      Array.isArray(mergedTemplate.prizeLadderAmounts) && mergedTemplate.prizeLadderAmounts.length > 0
        ? mergedTemplate.prizeLadderAmounts
        : DEFAULT_TEMPLATE.prizeLadderAmounts,
    slideTransition: mergedTemplate.slideTransition || 'fade',
    optionsAppearMode: mergedTemplate.optionsAppearMode || 'stagger',
    optionAppearEffect: ((): OptionAppearEffect => {
      const ef = mergedTemplate.optionAppearEffect;
      return ef === 'shake' ||
        ef === 'zoomPunch' ||
        ef === 'bouncePulse' ||
        ef === 'glowFlash' ||
        ef === 'shakeAndZoom'
        ? ef
        : 'none';
    })(),
    optionAppearEffectIntensity: Math.max(
      0.4,
      Math.min(1.5, sanitizeNumber(mergedTemplate.optionAppearEffectIntensity, 1))
    ),
    optionAppearSfx: mergedTemplate.optionAppearSfx || 'none',
    optionAppearSfxVolume: Math.max(
      0.1,
      Math.min(1, sanitizeNumber(mergedTemplate.optionAppearSfxVolume, 0.45))
    ),
    optionTextAlign: mergedTemplate.optionTextAlign || 'auto',
    optionsRtlColumns: mergedTemplate.optionsRtlColumns ?? true,

    presenterEnabled: Boolean(mergedTemplate.presenterEnabled),
    presenterStyle:
      mergedTemplate.presenterStyle === 'photoMale' ||
      mergedTemplate.presenterStyle === 'photoFemale' ||
      mergedTemplate.presenterStyle === 'stylized3d' ||
      mergedTemplate.presenterStyle === 'clawatar3d' ||
      mergedTemplate.presenterStyle === 'stickman' ||
      mergedTemplate.presenterStyle === 'animeHero' ||
      mergedTemplate.presenterStyle === 'customPhoto'
        ? mergedTemplate.presenterStyle
        : 'stylized3d',
    presenterPhotoDataUrl:
      typeof mergedTemplate.presenterPhotoDataUrl === 'string' && mergedTemplate.presenterPhotoDataUrl
        ? mergedTemplate.presenterPhotoDataUrl
        : undefined,
    presenterPhotoName:
      typeof mergedTemplate.presenterPhotoName === 'string'
        ? mergedTemplate.presenterPhotoName
        : undefined,
    presenterPlacement:
      mergedTemplate.presenterPlacement === 'bottomCenter' ||
      mergedTemplate.presenterPlacement === 'cornerBottomLeft' ||
      mergedTemplate.presenterPlacement === 'cornerBottomRight' ||
      mergedTemplate.presenterPlacement === 'topRight' ||
      mergedTemplate.presenterPlacement === 'topLeft' ||
      mergedTemplate.presenterPlacement === 'sideStage' ||
      mergedTemplate.presenterPlacement === 'floating'
        ? mergedTemplate.presenterPlacement
        : 'bottomCenter',
    presenterScale: Math.max(50, Math.min(180, sanitizeNumber(mergedTemplate.presenterScale, 100))),
    presenterX: Math.max(5, Math.min(95, sanitizeNumber(mergedTemplate.presenterX, 50))),
    presenterY: Math.max(5, Math.min(95, sanitizeNumber(mergedTemplate.presenterY, 80))),
    presenterFrameShape:
      mergedTemplate.presenterFrameShape === 'cutout' ||
      mergedTemplate.presenterFrameShape === 'circleCam'
        ? mergedTemplate.presenterFrameShape
        : 'broadcastCard',
    presenterIntroFullscreen: mergedTemplate.presenterIntroFullscreen ?? true,
    presenterOutroFullscreen: mergedTemplate.presenterOutroFullscreen ?? true,
    presenterStudioMic: mergedTemplate.presenterStudioMic ?? true,
    presenterName:
      typeof mergedTemplate.presenterName === 'string'
        ? mergedTemplate.presenterName
        : DEFAULT_TEMPLATE.presenterName,
    presenterMouthY: Math.max(20, Math.min(48, sanitizeNumber(mergedTemplate.presenterMouthY, 31.2))),
    presenterTalkIntensity: Math.max(
      0,
      Math.min(100, sanitizeNumber(mergedTemplate.presenterTalkIntensity, 70))
    ),
    presenterContinuousTalk: mergedTemplate.presenterContinuousTalk ?? true,
    presenterLipSyncMode:
      mergedTemplate.presenterLipSyncMode === 'audioOnly' ? 'audioOnly' : 'audioAndReading',
    presenterExpressiveness: Math.max(
      20,
      Math.min(150, sanitizeNumber(mergedTemplate.presenterExpressiveness, 100))
    ),
    presenterGender: mergedTemplate.presenterGender === 'female' ? 'female' : 'male',
    presenterSkinTone:
      mergedTemplate.presenterSkinTone === 'fair' ||
      mergedTemplate.presenterSkinTone === 'olive' ||
      mergedTemplate.presenterSkinTone === 'tan' ||
      mergedTemplate.presenterSkinTone === 'deep'
        ? mergedTemplate.presenterSkinTone
        : 'warmWheat',
    presenterHairColor:
      typeof mergedTemplate.presenterHairColor === 'string'
        ? mergedTemplate.presenterHairColor
        : DEFAULT_TEMPLATE.presenterHairColor,
    presenterEyeColor:
      typeof mergedTemplate.presenterEyeColor === 'string'
        ? mergedTemplate.presenterEyeColor
        : DEFAULT_TEMPLATE.presenterEyeColor,
    presenterSuitColor:
      typeof mergedTemplate.presenterSuitColor === 'string'
        ? mergedTemplate.presenterSuitColor
        : DEFAULT_TEMPLATE.presenterSuitColor,
    presenterTieColor:
      typeof mergedTemplate.presenterTieColor === 'string'
        ? mergedTemplate.presenterTieColor
        : DEFAULT_TEMPLATE.presenterTieColor,
    presenterBeard:
      mergedTemplate.presenterBeard === 'none' || mergedTemplate.presenterBeard === 'stubble'
        ? mergedTemplate.presenterBeard
        : 'trimmed',
    presenterGlasses: Boolean(mergedTemplate.presenterGlasses),
    presenterCommands:
      mergedTemplate.presenterCommands && typeof mergedTemplate.presenterCommands === 'object'
        ? mergedTemplate.presenterCommands
        : DEFAULT_TEMPLATE.presenterCommands,

    endCardAudio: mergedTemplate.endCardAudio?.dataUrl ? mergedTemplate.endCardAudio : undefined,
    introFlashTeaser: Boolean(mergedTemplate.introFlashTeaser),
    introFlashHookText:
      typeof mergedTemplate.introFlashHookText === 'string'
        ? mergedTemplate.introFlashHookText
        : DEFAULT_TEMPLATE.introFlashHookText,
    showLiveScoreboard: Boolean(mergedTemplate.showLiveScoreboard),
    scoreBoardLabel:
      typeof mergedTemplate.scoreBoardLabel === 'string'
        ? mergedTemplate.scoreBoardLabel
        : DEFAULT_TEMPLATE.scoreBoardLabel,
    showDynamicCaptions: Boolean(mergedTemplate.showDynamicCaptions),
    dynamicCaptionStyle:
      mergedTemplate.dynamicCaptionStyle === 'boldYellow' ||
      mergedTemplate.dynamicCaptionStyle === 'cleanGlass' ||
      mergedTemplate.dynamicCaptionStyle === 'viralPop'
        ? mergedTemplate.dynamicCaptionStyle
        : 'pillKaraoke',
    dynamicCaptionY: Math.max(
      12,
      Math.min(93, sanitizeNumber(mergedTemplate.dynamicCaptionY, 85))
    ),
    cameraMotionIntensity:
      mergedTemplate.cameraMotionIntensity === 'subtle' ||
      mergedTemplate.cameraMotionIntensity === 'energetic'
        ? mergedTemplate.cameraMotionIntensity
        : 'off',
    splitScreenEnabled: Boolean(mergedTemplate.splitScreenEnabled),
    splitScreenPreset:
      mergedTemplate.splitScreenPreset === 'satisfactionWaves' ||
      mergedTemplate.splitScreenPreset === 'cosmicWarp' ||
      mergedTemplate.splitScreenPreset === 'customVideo'
        ? mergedTemplate.splitScreenPreset
        : 'parkourRunner',
    splitScreenVideoDataUrl:
      typeof mergedTemplate.splitScreenVideoDataUrl === 'string' &&
      mergedTemplate.splitScreenVideoDataUrl.trim()
        ? mergedTemplate.splitScreenVideoDataUrl
        : undefined,
    splitScreenVideoName:
      typeof mergedTemplate.splitScreenVideoName === 'string'
        ? mergedTemplate.splitScreenVideoName
        : undefined,
    showIqMeter: Boolean(mergedTemplate.showIqMeter),
    iqStartValue: Math.max(70, Math.min(130, sanitizeNumber(mergedTemplate.iqStartValue, 90))),
    urgentTensionMode: Boolean(mergedTemplate.urgentTensionMode),
    showLiveChatReactions: Boolean(mergedTemplate.showLiveChatReactions),
    wideLayoutMode:
      mergedTemplate.wideLayoutMode === 'tvSidebar' ? 'tvSidebar' : 'centered',
    midRollEveryN:
      Number.isFinite(Number(mergedTemplate.midRollEveryN)) && Number(mergedTemplate.midRollEveryN) >= 2
        ? Math.max(2, Math.min(20, Math.round(Number(mergedTemplate.midRollEveryN))))
        : undefined,
    midRollPromptText:
      typeof mergedTemplate.midRollPromptText === 'string' && mergedTemplate.midRollPromptText.trim()
        ? mergedTemplate.midRollPromptText
        : undefined,
    midEngagementEveryN:
      Number.isFinite(Number(mergedTemplate.midEngagementEveryN)) &&
      Number(mergedTemplate.midEngagementEveryN) >= 1
        ? Math.max(1, Math.min(15, Math.round(Number(mergedTemplate.midEngagementEveryN))))
        : 0,
    midEngagementText:
      typeof mergedTemplate.midEngagementText === 'string' &&
      mergedTemplate.midEngagementText.trim()
        ? mergedTemplate.midEngagementText
        : DEFAULT_TEMPLATE.midEngagementText,
    midEngagementAudio: mergedTemplate.midEngagementAudio?.dataUrl
      ? mergedTemplate.midEngagementAudio
      : undefined,
    showEndQrCode: Boolean(mergedTemplate.showEndQrCode),
    endQrUrl:
      typeof mergedTemplate.endQrUrl === 'string' ? mergedTemplate.endQrUrl.trim() : '',
    endQrLabel:
      typeof mergedTemplate.endQrLabel === 'string' && mergedTemplate.endQrLabel.trim()
        ? mergedTemplate.endQrLabel
        : DEFAULT_TEMPLATE.endQrLabel,
    customBgVideoDataUrl:
      typeof mergedTemplate.customBgVideoDataUrl === 'string' && mergedTemplate.customBgVideoDataUrl.trim()
        ? mergedTemplate.customBgVideoDataUrl
        : undefined,
    customBgVideoName:
      typeof mergedTemplate.customBgVideoName === 'string'
        ? mergedTemplate.customBgVideoName
        : undefined,
    roundThemeShift: Boolean(mergedTemplate.roundThemeShift),
    roundThemeInterval: Math.max(2, Math.min(15, Math.round(sanitizeNumber(mergedTemplate.roundThemeInterval, 5)))),
    roundDividerBanner: Boolean(mergedTemplate.roundDividerBanner),
    questionKaraokeHighlight: Boolean(mergedTemplate.questionKaraokeHighlight),
    questionKaraokeColor:
      typeof mergedTemplate.questionKaraokeColor === 'string' && mergedTemplate.questionKaraokeColor.trim()
        ? mergedTemplate.questionKaraokeColor
        : '#FACC15',
    imageSmartBackdrop: Boolean(mergedTemplate.imageSmartBackdrop),
    imageCinematicZoom: Boolean(mergedTemplate.imageCinematicZoom),
    correctRevealSheen: Boolean(mergedTemplate.correctRevealSheen),
    aiPresenter:
      mergedTemplate.aiPresenter &&
      typeof mergedTemplate.aiPresenter === 'object' &&
      typeof mergedTemplate.aiPresenter.mediaKey === 'string' &&
      mergedTemplate.aiPresenter.mediaKey
        ? {
            enabled: Boolean(mergedTemplate.aiPresenter.enabled),
            provider: 'tavus',
            videoId: String(mergedTemplate.aiPresenter.videoId || ''),
            replicaId: String(mergedTemplate.aiPresenter.replicaId || ''),
            replicaName: String(mergedTemplate.aiPresenter.replicaName || 'الراوي الذكي'),
            script: String(mergedTemplate.aiPresenter.script || ''),
            voiceSource:
              mergedTemplate.aiPresenter.voiceSource === 'audioUrl' ||
              mergedTemplate.aiPresenter.voiceSource === 'localAudio'
                ? mergedTemplate.aiPresenter.voiceSource
                : 'script',
            transparentRequested: Boolean(mergedTemplate.aiPresenter.transparentRequested),
            fastRequested: Boolean(mergedTemplate.aiPresenter.fastRequested),
            mimeType:
              mergedTemplate.aiPresenter.mimeType === 'video/webm' ? 'video/webm' : 'video/mp4',
            naturalDuration: Math.max(
              0.5,
              sanitizeNumber(mergedTemplate.aiPresenter.naturalDuration, 5)
            ),
            mediaKey: mergedTemplate.aiPresenter.mediaKey,
            scope:
              mergedTemplate.aiPresenter.scope === 'intro' ||
              mergedTemplate.aiPresenter.scope === 'outro' ||
              mergedTemplate.aiPresenter.scope === 'allSlides' ||
              mergedTemplate.aiPresenter.scope === 'slide'
                ? mergedTemplate.aiPresenter.scope
                : 'fullTimeline',
            targetSlideIndex: Math.max(
              0,
              Math.round(sanitizeNumber(mergedTemplate.aiPresenter.targetSlideIndex, 0))
            ),
            placement:
              mergedTemplate.aiPresenter.placement === 'bottomCenter' ||
              mergedTemplate.aiPresenter.placement === 'cornerBottomLeft' ||
              mergedTemplate.aiPresenter.placement === 'cornerBottomRight' ||
              mergedTemplate.aiPresenter.placement === 'topRight' ||
              mergedTemplate.aiPresenter.placement === 'topLeft' ||
              mergedTemplate.aiPresenter.placement === 'sideStage' ||
              mergedTemplate.aiPresenter.placement === 'floating'
                ? mergedTemplate.aiPresenter.placement
                : 'bottomCenter',
            x: Math.max(4, Math.min(96, sanitizeNumber(mergedTemplate.aiPresenter.x, 50))),
            y: Math.max(4, Math.min(96, sanitizeNumber(mergedTemplate.aiPresenter.y, 78))),
            scale: Math.max(40, Math.min(220, sanitizeNumber(mergedTemplate.aiPresenter.scale, 100))),
            frameShape:
              mergedTemplate.aiPresenter.frameShape === 'circleCam' ||
              mergedTemplate.aiPresenter.frameShape === 'broadcastCard'
                ? mergedTemplate.aiPresenter.frameShape
                : 'cutout',
            bgMode:
              mergedTemplate.aiPresenter.bgMode === 'transparent' ||
              mergedTemplate.aiPresenter.bgMode === 'white' ||
              mergedTemplate.aiPresenter.bgMode === 'color' ||
              mergedTemplate.aiPresenter.bgMode === 'customImage'
                ? mergedTemplate.aiPresenter.bgMode
                : 'original',
            bgColor:
              typeof mergedTemplate.aiPresenter.bgColor === 'string'
                ? mergedTemplate.aiPresenter.bgColor
                : '#FFFFFF',
            customBgDataUrl:
              typeof mergedTemplate.aiPresenter.customBgDataUrl === 'string'
                ? mergedTemplate.aiPresenter.customBgDataUrl
                : undefined,
            trimStart: Math.max(0, sanitizeNumber(mergedTemplate.aiPresenter.trimStart, 0)),
            trimEnd: Math.max(
              0.2,
              sanitizeNumber(
                mergedTemplate.aiPresenter.trimEnd,
                sanitizeNumber(mergedTemplate.aiPresenter.naturalDuration, 5)
              )
            ),
            startOffset: Math.max(0, sanitizeNumber(mergedTemplate.aiPresenter.startOffset, 0)),
            displayDuration: Math.max(
              0,
              sanitizeNumber(mergedTemplate.aiPresenter.displayDuration, 0)
            ),
            volume: Math.max(0, Math.min(1.5, sanitizeNumber(mergedTemplate.aiPresenter.volume, 1))),
            showNameBadge: Boolean(mergedTemplate.aiPresenter.showNameBadge),
            displayName:
              typeof mergedTemplate.aiPresenter.displayName === 'string'
                ? mergedTemplate.aiPresenter.displayName
                : undefined,
            fullscreenInIntro: mergedTemplate.aiPresenter.fullscreenInIntro ?? false,
            fullscreenInOutro: mergedTemplate.aiPresenter.fullscreenInOutro ?? false,
            muteOtherVoices: mergedTemplate.aiPresenter.muteOtherVoices ?? true,
          }
        : undefined,
  };

  const seenSlideIds = new Set<string>();
  const sanitizedSlides = safeRawSlides.map((s, i) => {
    const clean = sanitizeSlide(s, i);
    if (seenSlideIds.has(clean.id)) {
      clean.id = createUniqueId(`slide-${i + 1}`);
    }
    seenSlideIds.add(clean.id);
    return clean;
  });
  const rawTiming = result.timing && typeof result.timing === 'object' ? result.timing : undefined;

  const mergedTiming = {
    autoSyncWithAudio: rawTiming?.autoSyncWithAudio ?? DEFAULT_TIMING.autoSyncWithAudio,
    audioEndGap: sanitizeNumber(rawTiming?.audioEndGap, DEFAULT_TIMING.audioEndGap),
    autoDuckMusic: rawTiming?.autoDuckMusic ?? DEFAULT_TIMING.autoDuckMusic,
    bgMusicDuckRatio: sanitizeNumber(rawTiming?.bgMusicDuckRatio, DEFAULT_TIMING.bgMusicDuckRatio),
    introHold: sanitizeNumber(rawTiming?.introHold, DEFAULT_TIMING.introHold),
    questionReadDelay: sanitizeNumber(
      rawTiming?.questionReadDelay,
      DEFAULT_TIMING.questionReadDelay
    ),
    optionStaggerDelay: sanitizeNumber(
      rawTiming?.optionStaggerDelay,
      DEFAULT_TIMING.optionStaggerDelay
    ),
    thinkingDuration: sanitizeNumber(
      rawTiming?.thinkingDuration,
      DEFAULT_TIMING.thinkingDuration
    ),
    suspenseDuration: sanitizeNumber(
      rawTiming?.suspenseDuration,
      DEFAULT_TIMING.suspenseDuration
    ),
    revealHoldDuration: sanitizeNumber(
      rawTiming?.revealHoldDuration,
      DEFAULT_TIMING.revealHoldDuration
    ),
    transitionGap: sanitizeNumber(rawTiming?.transitionGap, DEFAULT_TIMING.transitionGap),
    escalatingSpeed: Boolean(rawTiming?.escalatingSpeed),
    escalatingStepSeconds: Math.max(
      0.25,
      Math.min(3, sanitizeNumber(rawTiming?.escalatingStepSeconds, 0.5))
    ),
    escalatingMinSeconds: Math.max(
      1.0,
      Math.min(10, sanitizeNumber(rawTiming?.escalatingMinSeconds, 2.0))
    ),
    storySceneDuration: Math.max(
      2.0,
      Math.min(20, sanitizeNumber(rawTiming?.storySceneDuration, DEFAULT_TIMING.storySceneDuration ?? 4.5))
    ),
    voiceSpeed: Math.max(
      0.75,
      Math.min(1.35, sanitizeNumber(rawTiming?.voiceSpeed, DEFAULT_TIMING.voiceSpeed ?? 1.0))
    ),
  };

  if (!result.schemaVersion || result.schemaVersion < 4) {
    mergedTiming.thinkingDuration = 5;
  }
  if (!result.schemaVersion || result.schemaVersion < 6) {
    if (Math.abs((mergedTiming.introHold ?? 0.25) - 0.25) < 0.01) {
      mergedTiming.introHold = 0;
    }
  }

  const rawAudio = result.audio && typeof result.audio === 'object' ? result.audio : undefined;
  const rawAmbient = rawAudio?.ambient;
  const defaultAmbient = DEFAULT_AUDIO.ambient ?? {
    id: 'none' as AmbientSoundId,
    sourceType: 'builtin' as const,
    volume: 0.34,
    autoDuck: true,
  };
  const ambientId: AmbientSoundId =
    rawAmbient?.id && VALID_AMBIENT_IDS.has(rawAmbient.id) ? rawAmbient.id : defaultAmbient.id;

  const inferredWorkspace = inferProjectWorkspaceType({
    ...result,
    slides: sanitizedSlides,
    template: mergedTemplate,
  });

  const resolvedPrimaryGameType =
    inferredWorkspace === 'viralTrends'
      ? result.primaryGameType || sanitizedSlides[0]?.slideType
      : undefined;

  const sanitizedStoryChars =
    Array.isArray(result.storyCharacters) && result.storyCharacters.length > 0
      ? result.storyCharacters.map((c, idx) => sanitizeStoryCharacter(c, idx))
      : createDefaultStoryCharacters();
  const sanitizedStoryScenes =
    Array.isArray(result.storyScenes) && result.storyScenes.length > 0
      ? result.storyScenes.map((sc, idx) => sanitizeStoryScene(sc, idx))
      : createDefaultStoryScenes();
  const mergedStorySettings: StoryCinemaSettings = {
    ...DEFAULT_STORY_CINEMA_SETTINGS,
    ...(result.storySettings && typeof result.storySettings === 'object'
      ? result.storySettings
      : {}),
    autoCameraCuts: Boolean(result.storySettings?.autoCameraCuts),
    cinematicLetterbox: Boolean(result.storySettings?.cinematicLetterbox),
  };

  return {
    ...base,
    ...result,
    id: typeof result.id === 'string' && result.id ? result.id : base.id,
    name: typeof result.name === 'string' && result.name ? result.name : base.name,
    workspaceType: inferredWorkspace,
    primaryGameType: resolvedPrimaryGameType,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    studioMode: result.studioMode === 'storyStudio' ? 'storyStudio' : 'quiz',
    preferredAiVoice: result.preferredAiVoice ?? 'Kore',
    slides: sanitizedSlides,
    storyTitle:
      typeof result.storyTitle === 'string' && result.storyTitle.trim()
        ? result.storyTitle
        : base.storyTitle,
    storyCharacters: sanitizedStoryChars,
    storyScenes: sanitizedStoryScenes,
    storySettings: mergedStorySettings,
    template: mergedTemplate,
    timing: mergedTiming,
    audio: {
      questionEnter: {
        ...DEFAULT_AUDIO.questionEnter,
        ...(rawAudio?.questionEnter ?? {}),
      },
      optionEnter: {
        ...DEFAULT_AUDIO.optionEnter,
        ...(rawAudio?.optionEnter ?? {}),
      },
      countdownTick: {
        ...DEFAULT_AUDIO.countdownTick,
        ...(rawAudio?.countdownTick ?? {}),
      },
      suspense: {
        ...DEFAULT_AUDIO.suspense,
        ...(rawAudio?.suspense ?? {}),
      },
      correctReveal: {
        ...DEFAULT_AUDIO.correctReveal,
        ...(rawAudio?.correctReveal ?? {}),
      },
      slideTransition: {
        ...DEFAULT_AUDIO.slideTransition,
        ...(rawAudio?.slideTransition ?? {}),
      },
      narrativeBeat: {
        ...DEFAULT_AUDIO.narrativeBeat,
        ...(rawAudio?.narrativeBeat ?? {}),
      },
      explanationReveal: {
        ...DEFAULT_AUDIO.explanationReveal,
        ...(rawAudio?.explanationReveal ?? {}),
      },
      endCardEnter: {
        ...DEFAULT_AUDIO.endCardEnter,
        ...(rawAudio?.endCardEnter ?? {}),
      },
      bgMusic: {
        ...DEFAULT_AUDIO.bgMusic,
        ...(rawAudio?.bgMusic ?? {}),
      },
      ambient: {
        id: ambientId,
        sourceType: rawAmbient?.sourceType === 'custom' && rawAmbient.customDataUrl ? 'custom' : 'builtin',
        customFileName: typeof rawAmbient?.customFileName === 'string' ? rawAmbient.customFileName : undefined,
        customDataUrl: typeof rawAmbient?.customDataUrl === 'string' ? rawAmbient.customDataUrl : undefined,
        duration: Number.isFinite(Number(rawAmbient?.duration)) ? Number(rawAmbient?.duration) : undefined,
        volume: Math.max(0, Math.min(1, sanitizeNumber(rawAmbient?.volume, defaultAmbient.volume))),
        autoDuck: rawAmbient?.autoDuck ?? true,
      },
    },
    publishKit:
      result.publishKit && typeof result.publishKit === 'object'
        ? {
            title: String(result.publishKit.title || ''),
            description: String(result.publishKit.description || ''),
            hashtags: Array.isArray(result.publishKit.hashtags)
              ? result.publishKit.hashtags.map((h) => String(h))
              : [],
            tags: Array.isArray(result.publishKit.tags)
              ? result.publishKit.tags.map((t) => String(t))
              : [],
            pinnedComment: String(result.publishKit.pinnedComment || ''),
          }
        : undefined,
  };
}

function toSummary(project: QuizProject): ProjectSummary {
  const wsType = inferProjectWorkspaceType(project);
  return {
    id: project.id,
    name: project.name || 'مشروع بدون اسم',
    studioMode: project.studioMode === 'storyStudio' ? 'storyStudio' : 'quiz',
    workspaceType: wsType,
    primarySlideType: project.primaryGameType ?? project.slides?.[0]?.slideType,
    slideCount:
      project.studioMode === 'storyStudio'
        ? (project.storyScenes?.length ?? 1)
        : project.slides.length,
    aspectRatio:
      project.template.aspectRatio === '16:9'
        ? '16:9'
        : project.template.aspectRatio === '1:1'
          ? '1:1'
          : '9:16',
    updatedAt: project.updatedAt || Date.now(),
  };
}

function getWorkspacePointerKey(wsType: ProjectWorkspaceType, gameType?: SlideType): string {
  return wsType === 'viralTrends' && gameType ? `${wsType}:${gameType}` : wsType;
}

async function recordWorkspaceActiveProjectPointer(project: QuizProject): Promise<void> {
  try {
    const wsType = inferProjectWorkspaceType(project);
    const existingMap =
      (await idbGet<Record<string, string>>(ACTIVE_PROJECT_BY_WORKSPACE_KEY)) ?? {};
    const nextMap: Record<string, string> = {
      ...existingMap,
      [wsType]: project.id,
    };
    const gameType = project.primaryGameType ?? project.slides?.[0]?.slideType;
    if (wsType === 'viralTrends' && gameType) {
      nextMap[getWorkspacePointerKey(wsType, gameType)] = project.id;
    }
    await idbSet(ACTIVE_PROJECT_BY_WORKSPACE_KEY, nextMap);
  } catch {
    // ignore storage errors
  }
}

export async function getLastActiveProjectIdForWorkspace(
  workspaceType: ProjectWorkspaceType,
  gameSlideType?: SlideType
): Promise<string | null> {
  try {
    const map = await idbGet<Record<string, string>>(ACTIVE_PROJECT_BY_WORKSPACE_KEY);
    if (!map) return null;
    if (workspaceType === 'viralTrends' && gameSlideType) {
      const exactGameKey = getWorkspacePointerKey(workspaceType, gameSlideType);
      if (map[exactGameKey]) return map[exactGameKey];
      return null;
    }
    return map[workspaceType] ?? null;
  } catch {
    return null;
  }
}

function slideRecordKey(projectId: string, slideId: string): string {
  return `${PROJECT_SLIDE_PREFIX}${projectId}__${slideId}`;
}

async function writeIsolatedProjectRecord(compact: QuizProject): Promise<void> {
  await idbSet(`${PROJECT_ITEM_PREFIX}${compact.id}`, compact);

  // Store every question/slide in its own isolated project-scoped record
  const activeSlideKeys = new Set<string>();
  for (let i = 0; i < compact.slides.length; i++) {
    const sl = compact.slides[i];
    const key = slideRecordKey(compact.id, sl.id);
    activeSlideKeys.add(key);
    await idbSet(key, {
      projectId: compact.id,
      slideIndex: i,
      updatedAt: compact.updatedAt,
      slide: sl,
    });
  }

  // Clean up only stale slide records that belonged to THIS project
  const scopePrefix = `${PROJECT_SLIDE_PREFIX}${compact.id}__`;
  const allKeys = await idbGetAllKeys();
  for (const k of allKeys) {
    if (k.startsWith(scopePrefix) && !activeSlideKeys.has(k)) {
      await idbDelete(k);
    }
  }
}

async function readIsolatedProjectRecord(projectId: string): Promise<Partial<QuizProject> | null> {
  const raw = await idbGet<Partial<QuizProject>>(`${PROJECT_ITEM_PREFIX}${projectId}`);
  if (!raw) return null;

  // Verify or recover individual slides from project-scoped isolated question records
  const scopePrefix = `${PROJECT_SLIDE_PREFIX}${projectId}__`;
  if (!Array.isArray(raw.slides) || raw.slides.length === 0) {
    const allKeys = await idbGetAllKeys();
    const slideKeys = allKeys.filter((k) => k.startsWith(scopePrefix));
    if (slideKeys.length > 0) {
      const recovered: Array<{ slideIndex: number; slide: QuestionSlide }> = [];
      for (const sk of slideKeys) {
        const rec = await idbGet<{ slideIndex?: number; slide?: QuestionSlide }>(sk);
        if (rec?.slide) {
          recovered.push({ slideIndex: rec.slideIndex ?? 0, slide: rec.slide });
        }
      }
      recovered.sort((a, b) => a.slideIndex - b.slideIndex);
      if (recovered.length > 0) {
        return { ...raw, slides: recovered.map((r) => r.slide) };
      }
    }
  }
  return raw;
}

async function rebuildProjectSummariesFromIdb(): Promise<ProjectSummary[]> {
  const allKeys = await idbGetAllKeys();
  const itemKeys = allKeys.filter((k) => k.startsWith(PROJECT_ITEM_PREFIX));
  const indexed = (await idbGet<ProjectSummary[]>(LIBRARY_INDEX_KEY)) ?? [];
  const byId = new Map<string, ProjectSummary>();

  if (itemKeys.length > 0) {
    for (const k of itemKeys) {
      try {
        const proj = await idbGet<Partial<QuizProject>>(k);
        if (!proj || typeof proj.id !== 'string' || !proj.id) continue;
        byId.set(proj.id, {
          id: proj.id,
          name: proj.name || 'مشروع بدون اسم',
          studioMode: proj.studioMode === 'storyStudio' ? 'storyStudio' : 'quiz',
          workspaceType: inferProjectWorkspaceType(proj),
          primarySlideType:
            proj.primaryGameType ?? (Array.isArray(proj.slides) ? proj.slides[0]?.slideType : undefined),
          slideCount:
            proj.studioMode === 'storyStudio'
              ? (Array.isArray(proj.storyScenes) ? proj.storyScenes.length : 1)
              : Array.isArray(proj.slides)
                ? proj.slides.length
                : 0,
          aspectRatio:
            proj.template?.aspectRatio === '16:9'
              ? '16:9'
              : proj.template?.aspectRatio === '1:1'
                ? '1:1'
                : '9:16',
          updatedAt: typeof proj.updatedAt === 'number' ? proj.updatedAt : Date.now(),
        });
      } catch {
        // skip unreadable record
      }
    }
  } else {
    for (const s of indexed) {
      if (s?.id) byId.set(s.id, s);
    }
  }

  const list = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  await idbSet(LIBRARY_INDEX_KEY, list);
  return list;
}

export async function listProjectsFromStore(): Promise<ProjectSummary[]> {
  return enqueueStoreOp(async () => {
    try {
      return await rebuildProjectSummariesFromIdb();
    } catch {
      const index = await idbGet<ProjectSummary[]>(LIBRARY_INDEX_KEY).catch(() => undefined);
      if (Array.isArray(index)) {
        return [...index].sort((a, b) => b.updatedAt - a.updatedAt);
      }
      return [];
    }
  });
}

export async function loadProjectByIdReadOnly(projectId: string): Promise<QuizProject | null> {
  return enqueueStoreOp(async () => {
    try {
      const raw = await readIsolatedProjectRecord(projectId);
      if (!raw) return null;
      const hydrated = await hydrateProjectMedia(normalizeLoadedProject(raw));
      return deepCloneProject(hydrated);
    } catch {
      return null;
    }
  });
}

export async function loadProjectById(projectId: string): Promise<QuizProject | null> {
  return enqueueStoreOp(async () => {
    try {
      const raw = await readIsolatedProjectRecord(projectId);
      if (!raw) return null;
      const hydrated = await hydrateProjectMedia(normalizeLoadedProject(raw));
      await idbSet(ACTIVE_PROJECT_ID_KEY, hydrated.id);
      await recordWorkspaceActiveProjectPointer(hydrated);
      const compact = await offloadProjectMediaBlobs(hydrated);
      await idbSet(ACTIVE_PROJECT_KEY, compact);
      return deepCloneProject(hydrated);
    } catch {
      return null;
    }
  });
}

export async function deleteProjectFromStore(projectId: string): Promise<ProjectSummary[]> {
  return enqueueStoreOp(async () => {
    try {
      await idbDelete(`${PROJECT_ITEM_PREFIX}${projectId}`);
      const scopePrefix = `${PROJECT_SLIDE_PREFIX}${projectId}__`;
      const allKeys = await idbGetAllKeys();
      for (const k of allKeys) {
        if (k.startsWith(scopePrefix)) {
          await idbDelete(k);
        }
      }
      const currentList = await rebuildProjectSummariesFromIdb();
      return currentList;
    } catch {
      return [];
    }
  });
}

export async function loadProjectFromStore(): Promise<QuizProject> {
  return enqueueStoreOp(async () => {
    try {
      const activeId = await idbGet<string>(ACTIVE_PROJECT_ID_KEY);
      if (activeId) {
        const byId = await readIsolatedProjectRecord(activeId);
        if (byId) {
          return deepCloneProject(await hydrateProjectMedia(normalizeLoadedProject(byId)));
        }
      }

      const legacy = await idbGet<Partial<QuizProject>>(ACTIVE_PROJECT_KEY);
      const normalized = await hydrateProjectMedia(normalizeLoadedProject(legacy));
      const stamped: QuizProject = {
        ...normalized,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: Date.now(),
      };
      const compact = await offloadProjectMediaBlobs(stamped);
      await writeIsolatedProjectRecord(compact);
      await idbSet(ACTIVE_PROJECT_ID_KEY, compact.id);
      await idbSet(ACTIVE_PROJECT_KEY, compact);
      await rebuildProjectSummariesFromIdb();
      return deepCloneProject(stamped);
    } catch {
      return createDefaultProject();
    }
  });
}

export async function saveProjectToStore(
  project: QuizProject,
  options?: { setAsActive?: boolean; preserveUpdatedAt?: boolean }
): Promise<void> {
  const setAsActive = options?.setAsActive ?? true;
  const preserveUpdatedAt = options?.preserveUpdatedAt ?? false;
  const snapshot = deepCloneProject(project);
  return enqueueStoreOp(async () => {
    try {
      const stamped: QuizProject = {
        ...snapshot,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: preserveUpdatedAt
          ? typeof project.updatedAt === 'number'
            ? project.updatedAt
            : 0
          : Date.now(),
      };
      const compact = await offloadProjectMediaBlobs(stamped);
      await writeIsolatedProjectRecord(compact);
      if (setAsActive) {
        await idbSet(ACTIVE_PROJECT_ID_KEY, compact.id);
        await recordWorkspaceActiveProjectPointer(compact);
        await idbSet(ACTIVE_PROJECT_KEY, compact);
      }

      const existing = (await idbGet<ProjectSummary[]>(LIBRARY_INDEX_KEY)) ?? [];
      const summary = toSummary(compact);
      const nextIndex = [
        summary,
        ...existing.filter((item) => item.id !== compact.id),
      ].sort((a, b) => b.updatedAt - a.updatedAt);
      await idbSet(LIBRARY_INDEX_KEY, nextIndex);
    } catch {
      // Ignore storage quota or private browsing errors gracefully
    }
  });
}

export async function saveProjectsToLibraryBatch(projects: QuizProject[]): Promise<void> {
  if (!Array.isArray(projects) || projects.length === 0) return;
  const clonedList = projects.map((p) => deepCloneProject(p));
  return enqueueStoreOp(async () => {
    try {
      const existing = (await idbGet<ProjectSummary[]>(LIBRARY_INDEX_KEY)) ?? [];
      const batchSummaries: ProjectSummary[] = [];
      const batchIds = new Set<string>();
      const now = Date.now();

      for (let i = 0; i < clonedList.length; i++) {
        const p = clonedList[i];
        const stamped: QuizProject = {
          ...p,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          updatedAt: now + (clonedList.length - i),
        };
        const compact = await offloadProjectMediaBlobs(stamped);
        await writeIsolatedProjectRecord(compact);
        batchSummaries.push(toSummary(compact));
        batchIds.add(compact.id);
      }

      const nextIndex = [
        ...batchSummaries,
        ...existing.filter((item) => !batchIds.has(item.id)),
      ].sort((a, b) => b.updatedAt - a.updatedAt);
      await idbSet(LIBRARY_INDEX_KEY, nextIndex);
    } catch {
      // Ignore storage errors gracefully
    }
  });
}

export async function applyThemeToLibraryProjectsBatch(
  targetTemplate: Partial<TemplateSettings>,
  scope: 'factoryOnly' | 'allProjects' | 'prefix',
  options?: {
    preserveChannelIdentity?: boolean;
    preserveLayoutPositions?: boolean;
    bgOnly?: boolean;
    seriesPrefix?: string;
    activeProjectId?: string;
  }
): Promise<{ updatedCount: number; updatedIds: string[]; updatedActiveTemplate?: TemplateSettings }> {
  const summaries = await listProjectsFromStore();
  if (summaries.length === 0) {
    return { updatedCount: 0, updatedIds: [] };
  }

  const preserveChannelIdentity = options?.preserveChannelIdentity ?? true;
  const preserveLayoutPositions = options?.preserveLayoutPositions ?? true;
  const normalizedPrefix = (options?.seriesPrefix || '').trim();

  const matching = summaries.filter((s) => {
    if (scope === 'factoryOnly') return s.id.startsWith('factory-');
    if (scope === 'prefix' && normalizedPrefix) {
      return s.name.startsWith(normalizedPrefix);
    }
    return true;
  });

  if (matching.length === 0) {
    return { updatedCount: 0, updatedIds: [] };
  }

  const updatedProjects: QuizProject[] = [];
  const updatedIds: string[] = [];
  let updatedActiveTemplate: TemplateSettings | undefined;
  const activeId = options?.activeProjectId || (await idbGet<string>(ACTIVE_PROJECT_ID_KEY)) || '';

  for (const sum of matching) {
    try {
      const raw = await idbGet<Partial<QuizProject>>(`${PROJECT_ITEM_PREFIX}${sum.id}`);
      if (!raw) continue;
      const hydrated = await hydrateProjectMedia(normalizeLoadedProject(raw));
      const nextTemplate: TemplateSettings =
        options?.bgOnly && targetTemplate.backgroundType === 'preset' && targetTemplate.presetId
          ? applyThemeBackgroundOnly(hydrated.template, targetTemplate.presetId)
          : applyCustomTemplateSettings(hydrated.template, targetTemplate, {
              preserveChannelIdentity,
              preserveLayoutPositions,
            });
      const updatedProj: QuizProject = {
        ...hydrated,
        template: nextTemplate,
        updatedAt: Date.now(),
      };
      updatedProjects.push(updatedProj);
      updatedIds.push(sum.id);
      if (sum.id === activeId) {
        updatedActiveTemplate = nextTemplate;
      }
    } catch {
      // skip individual corrupt item
    }
  }

  if (updatedProjects.length > 0) {
    await saveProjectsToLibraryBatch(updatedProjects);
    if (activeId && updatedActiveTemplate) {
      const activeUpdated = updatedProjects.find((p) => p.id === activeId);
      if (activeUpdated) {
        const compact = await offloadProjectMediaBlobs(activeUpdated);
        await idbSet(ACTIVE_PROJECT_KEY, compact);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quizpro-projects-batch-updated', {
          detail: { updatedIds, updatedActiveTemplate },
        })
      );
    }
  }

  return { updatedCount: updatedProjects.length, updatedIds, updatedActiveTemplate };
}

export async function applyBrandIdentityToLibraryProjectsBatch(
  sourceTemplate: TemplateSettings,
  scope: 'factoryOnly' | 'allProjects' | 'prefix',
  options?: {
    seriesPrefix?: string;
    activeProjectId?: string;
    includeFonts?: boolean;
    includeBrandColors?: boolean;
  }
): Promise<{ updatedCount: number; updatedIds: string[]; updatedActiveTemplate?: TemplateSettings }> {
  const summaries = await listProjectsFromStore();
  if (summaries.length === 0) {
    return { updatedCount: 0, updatedIds: [] };
  }

  const normalizedPrefix = (options?.seriesPrefix || '').trim();
  const matching = summaries.filter((s) => {
    if (scope === 'factoryOnly') return s.id.startsWith('factory-') || s.id.startsWith('series-');
    if (scope === 'prefix' && normalizedPrefix) {
      return s.name.startsWith(normalizedPrefix);
    }
    return true;
  });

  if (matching.length === 0) {
    return { updatedCount: 0, updatedIds: [] };
  }

  const includeFonts = options?.includeFonts ?? true;
  const includeBrandColors = options?.includeBrandColors ?? true;
  const updatedProjects: QuizProject[] = [];
  const updatedIds: string[] = [];
  let updatedActiveTemplate: TemplateSettings | undefined;
  const activeId = options?.activeProjectId || (await idbGet<string>(ACTIVE_PROJECT_ID_KEY)) || '';

  for (const sum of matching) {
    try {
      const raw = await idbGet<Partial<QuizProject>>(`${PROJECT_ITEM_PREFIX}${sum.id}`);
      if (!raw) continue;
      const hydrated = await hydrateProjectMedia(normalizeLoadedProject(raw));
      const nextTemplate: TemplateSettings = {
        ...hydrated.template,
        brandLogoDataUrl: sourceTemplate.brandLogoDataUrl,
        brandLogoName: sourceTemplate.brandLogoName,
        brandChannelName: sourceTemplate.brandChannelName ?? '',
        showChannelName: sourceTemplate.showChannelName ?? true,
        brandHandleText: sourceTemplate.brandHandleText ?? '',
        brandAccentColor: sourceTemplate.brandAccentColor ?? '',
        brandLogoPosition: sourceTemplate.brandLogoPosition,
        brandLogoX: sourceTemplate.brandLogoX,
        brandLogoY: sourceTemplate.brandLogoY,
        brandLogoSize: sourceTemplate.brandLogoSize,
        brandLogoAnim: sourceTemplate.brandLogoAnim,
        brandOpacity: sourceTemplate.brandOpacity,
        ...(includeFonts
          ? {
              fontFamily: sourceTemplate.fontFamily,
              explanationFontFamily: sourceTemplate.explanationFontFamily,
            }
          : {}),
        ...(includeBrandColors
          ? {
              badgeBgColor: sourceTemplate.badgeBgColor,
              badgeTextColor: sourceTemplate.badgeTextColor,
              questionBorderColor: sourceTemplate.questionBorderColor,
              optionBorderColor: sourceTemplate.optionBorderColor,
              optionLabelBgColor: sourceTemplate.optionLabelBgColor,
              optionLabelTextColor: sourceTemplate.optionLabelTextColor,
              videoProgressBarColor: sourceTemplate.videoProgressBarColor,
            }
          : {}),
      };
      const updatedProj: QuizProject = {
        ...hydrated,
        template: nextTemplate,
        updatedAt: Date.now(),
      };
      updatedProjects.push(updatedProj);
      updatedIds.push(sum.id);
      if (sum.id === activeId) {
        updatedActiveTemplate = nextTemplate;
      }
    } catch {
      // skip individual corrupt item
    }
  }

  if (updatedProjects.length > 0) {
    await saveProjectsToLibraryBatch(updatedProjects);
    if (activeId && updatedActiveTemplate) {
      const activeUpdated = updatedProjects.find((p) => p.id === activeId);
      if (activeUpdated) {
        const compact = await offloadProjectMediaBlobs(activeUpdated);
        await idbSet(ACTIVE_PROJECT_KEY, compact);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quizpro-projects-batch-updated', {
          detail: { updatedIds, updatedActiveTemplate },
        })
      );
    }
  }

  return { updatedCount: updatedProjects.length, updatedIds, updatedActiveTemplate };
}

export async function getAllSavedProjectQuestions(excludeProjectId?: string): Promise<
  Array<{
    question: string;
    projectId: string;
    projectName: string;
    slideIndex: number;
  }>
> {
  const summaries = await listProjectsFromStore();
  if (summaries.length === 0) return [];
  const out: Array<{
    question: string;
    projectId: string;
    projectName: string;
    slideIndex: number;
  }> = [];

  for (const sum of summaries) {
    if (excludeProjectId && sum.id === excludeProjectId) continue;
    try {
      const raw = await idbGet<Partial<QuizProject>>(`${PROJECT_ITEM_PREFIX}${sum.id}`);
      if (!raw || !Array.isArray(raw.slides)) continue;
      raw.slides.forEach((sl, slideIndex) => {
        const q = typeof sl?.question === 'string' ? sl.question.trim() : '';
        if (q) {
          out.push({
            question: q,
            projectId: sum.id,
            projectName: raw.name || sum.name || 'حلقة محفوظة',
            slideIndex,
          });
        }
      });
    } catch {
      // ignore individual corrupt record
    }
  }
  return out;
}

export async function clearProjectStore(): Promise<void> {
  try {
    await idbDelete(ACTIVE_PROJECT_KEY);
    await idbDelete(ACTIVE_PROJECT_ID_KEY);
  } catch {
    // ignore
  }
}

function readRawFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  const raw = await readRawFileAsDataUrl(file);
  // Downscale oversized smartphone camera images to protect Android WebView memory
  if (
    typeof document === 'undefined' ||
    !file.type.startsWith('image/') ||
    file.type === 'image/svg+xml' ||
    file.type === 'image/gif' ||
    file.size < 260_000
  ) {
    return raw;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h || (w <= maxDim && h <= maxDim && file.size < 800_000)) {
        resolve(raw);
        return;
      }
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const isAlphaType = file.type === 'image/png' || file.type === 'image/webp';
      const out = isAlphaType
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.88);
      resolve(out.length < raw.length ? out : raw);
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}
