import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  BankFolder,
  BankQuestionItem,
  getModifiedStarterQuestionIds,
  isBundledStarterQuestionId,
  mergeCloudFoldersIntoVault,
  mergeCloudQuestionsIntoBank,
  normalizeBankQuestionText,
} from '../storage/questionBankVault';
import { QUIZ_CATEGORIES, QuizCategory, QuizProject, SlideType } from '../types/quiz';
import {
  idbGet,
  listProjectsFromStore,
  normalizeLoadedProject,
  saveProjectToStore,
  saveProjectsToLibraryBatch,
} from '../storage/projectStore';
import {
  CustomTemplatePreset,
  loadCustomPresetsAsync,
  mergeCustomPresetsVault,
} from '../storage/customPresets';
import { BrandPreset, Episode, GenerationJob, Scene, Series } from '../types/series';
import { migrateBrandPresetSchema, migrateSeriesSchema } from '../series/migrations';
import { isAndroidNativeApp } from '../utils/nativeDownload';

const CLOUD_SYNC_META_KEY = 'quizpro_cloud_sync_meta_v1';

export interface CloudSyncMeta {
  lastSyncedAt: number;
  lastSyncedEmail?: string;
  lastPulled: number;
  lastPushed: number;
}

export function getCloudSyncMeta(): CloudSyncMeta | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudSyncMeta>;
    if (typeof parsed.lastSyncedAt !== 'number') return null;
    return {
      lastSyncedAt: parsed.lastSyncedAt,
      lastSyncedEmail: typeof parsed.lastSyncedEmail === 'string' ? parsed.lastSyncedEmail : undefined,
      lastPulled: Number(parsed.lastPulled) || 0,
      lastPushed: Number(parsed.lastPushed) || 0,
    };
  } catch {
    return null;
  }
}

function saveCloudSyncMeta(meta: CloudSyncMeta): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CLOUD_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
export const firestoreDb = firebaseConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

const inFlightProfileEnsures = new Map<string, Promise<void>>();
const ensuredProfileUids = new Set<string>();

export function subscribeFirebaseUser(listener: (user: User | null) => void): () => void {
  return onAuthStateChanged(firebaseAuth, (user) => {
    if (!user) {
      ensuredProfileUids.clear();
    }
    listener(user);
  });
}

export async function signInWithGoogleForSync(): Promise<User> {
  if (isAndroidNativeApp()) {
    throw new Error(
      'تسجيل الدخول عبر النافذة المنبثقة غير مدعوم داخل تطبيق Android. استخدم خيار «تسجيل الدخول عبر المتصفح» لربط حسابك بأمان.'
    );
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(firebaseAuth, provider);
  await ensureFirestoreUserProfile(result.user);
  return result.user;
}

export async function signInFirebaseWithCredentialTokens(
  idToken?: string | null,
  accessToken?: string | null
): Promise<User | null> {
  if (!idToken && !accessToken) return firebaseAuth.currentUser;
  try {
    const cred = GoogleAuthProvider.credential(idToken || null, accessToken || null);
    const result = await signInWithCredential(firebaseAuth, cred);
    await ensureFirestoreUserProfile(result.user);
    return result.user;
  } catch (err) {
    console.warn('Firebase credential sign-in failed:', err);
    return firebaseAuth.currentUser;
  }
}

export async function signOutFirebaseUser(): Promise<void> {
  ensuredProfileUids.clear();
  await signOut(firebaseAuth);
}

export async function ensureFirestoreUserProfile(user: User): Promise<void> {
  if (ensuredProfileUids.has(user.uid)) {
    return;
  }

  const existingPromise = inFlightProfileEnsures.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const path = `users/${user.uid}`;
    const ref = doc(firestoreDb, 'users', user.uid);
    const safeEmail = (user.email || `${user.uid}@users.local`).slice(0, 320);
    const safeName = (user.displayName || user.email?.split('@')[0] || 'مستخدم الاستوديو').slice(
      0,
      160
    );

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (!snap.exists()) {
      try {
        await setDoc(ref, {
          uid: user.uid,
          email: safeEmail,
          displayName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    } else {
      const existingData = snap.data();
      const hasValidShape =
        existingData?.uid === user.uid &&
        Boolean(existingData?.createdAt) &&
        Boolean(existingData?.updatedAt) &&
        typeof existingData?.email === 'string' &&
        typeof existingData?.displayName === 'string';

      if (!hasValidShape) {
        try {
          await deleteDoc(ref);
          await setDoc(ref, {
            uid: user.uid,
            email: safeEmail,
            displayName: safeName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, path);
        }
      } else if (existingData?.email !== safeEmail || existingData?.displayName !== safeName) {
        try {
          await updateDoc(ref, {
            email: safeEmail,
            displayName: safeName,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      }
    }

    ensuredProfileUids.add(user.uid);
  })();

  inFlightProfileEnsures.set(user.uid, run);
  try {
    await run;
  } finally {
    inFlightProfileEnsures.delete(user.uid);
  }
}

const VALID_CATEGORY_SET = new Set<string>(QUIZ_CATEGORIES.map((c) => c.id));

function sanitizeFirestoreId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

function sanitizeFolderDocForFirestore(
  folder: BankFolder,
  uid: string
): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(folder.id);
  const safeParentId = folder.parentId ? sanitizeFirestoreId(folder.parentId) : '';
  const safeDoc: Record<string, unknown> = {
    id: safeId,
    ownerId: uid,
    name: (folder.name || 'مجلد').trim().slice(0, 80) || 'مجلد',
    parentId: safeParentId,
    createdAt: Math.max(0, Math.floor(Number(folder.createdAt) || Date.now())),
    serverUpdatedAt: serverTimestamp(),
  };
  if (folder.category && VALID_CATEGORY_SET.has(folder.category)) {
    safeDoc.category = folder.category;
  }
  if (folder.emoji && folder.emoji.trim()) {
    safeDoc.emoji = folder.emoji.trim().slice(0, 16);
  }
  return safeDoc;
}

export async function pushBankFoldersToCloud(folders: BankFolder[]): Promise<number> {
  const user = firebaseAuth.currentUser;
  if (!user || folders.length === 0) return 0;

  await ensureFirestoreUserProfile(user);

  const CHUNK = 350;
  let written = 0;
  for (let i = 0; i < folders.length; i += CHUNK) {
    const slice = folders.slice(i, i + CHUNK);
    const batch = writeBatch(firestoreDb);
    for (const folder of slice) {
      const safeId = sanitizeFirestoreId(folder.id);
      const fRef = doc(firestoreDb, 'users', user.uid, 'folders', safeId);
      batch.set(fRef, sanitizeFolderDocForFirestore(folder, user.uid));
    }
    const batchPath = `users/${user.uid}/folders`;
    try {
      await batch.commit();
      written += slice.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchPath);
    }
  }
  return written;
}

export async function renameCloudBankFolder(folder: BankFolder): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(folder.id);
  const path = `users/${user.uid}/folders/${safeId}`;
  const ref = doc(firestoreDb, 'users', user.uid, 'folders', safeId);
  try {
    await ensureFirestoreUserProfile(user);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, sanitizeFolderDocForFirestore(folder, user.uid));
      return;
    }
    await updateDoc(ref, {
      name: (folder.name || 'مجلد').trim().slice(0, 80) || 'مجلد',
      emoji: (folder.emoji || '📁').trim().slice(0, 16),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudBankFolder(folderId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(folderId);
  const path = `users/${user.uid}/folders/${safeId}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', user.uid, 'folders', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeQuestionDocForFirestore(
  item: BankQuestionItem,
  uid: string
): Record<string, unknown> {
  const opts: [string, string, string, string] = [
    String(item.options?.[0] ?? '').slice(0, 200),
    String(item.options?.[1] ?? '').slice(0, 200),
    String(item.options?.[2] ?? '').slice(0, 200),
    String(item.options?.[3] ?? '').slice(0, 200),
  ];
  const safeQuestion = (item.question || '').trim().slice(0, 600);
  const safeNorm = (item.normalizedKey || normalizeBankQuestionText(safeQuestion) || item.id).slice(
    0,
    600
  );
  const safeCategory = VALID_CATEGORY_SET.has(item.category) ? item.category : 'general';
  const safeSlideType: SlideType =
    item.slideType === 'multiple3' ||
    item.slideType === 'trueFalse' ||
    item.slideType === 'clues' ||
    item.slideType === 'versus'
      ? item.slideType
      : 'multiple';
  const isBaseSlideType =
    item.slideType === 'multiple' ||
    item.slideType === 'multiple3' ||
    item.slideType === 'trueFalse' ||
    item.slideType === 'clues' ||
    item.slideType === 'versus';
  const rawTopicTag = (item.topicTag || 'عام').replace(/^#st:[a-zA-Z0-9_]+\|/, '').trim() || 'عام';
  const cloudTopicTag = (
    isBaseSlideType ? rawTopicTag : `#st:${item.slideType}|${rawTopicTag}`
  ).slice(0, 160);
  const maxOptIdx =
    safeSlideType === 'trueFalse' || safeSlideType === 'versus'
      ? 1
      : safeSlideType === 'multiple3'
        ? 2
        : 3;
  const safeDoc: Record<string, unknown> = {
    id: sanitizeFirestoreId(item.id),
    ownerId: uid,
    category: safeCategory,
    slideType: safeSlideType,
    badgeText: (item.badgeText || 'سؤال').slice(0, 120),
    question: safeQuestion || 'سؤال',
    options: opts,
    correctIndex: Math.max(0, Math.min(maxOptIdx, Math.round(Number(item.correctIndex) || 0))),
    explanationText: (item.explanationText || '').slice(0, 400),
    topicTag: cloudTopicTag,
    folderId: item.folderId ? sanitizeFirestoreId(item.folderId) : '',
    folderPath: (item.folderPath || '').slice(0, 300),
    usedInVideo: Boolean(item.usedInVideo),
    createdAt: Math.max(0, Math.floor(Number(item.createdAt) || Date.now())),
    normalizedKey: safeNorm,
    serverUpdatedAt: serverTimestamp(),
  };
  if (typeof item.usedAt === 'number' && Number.isFinite(item.usedAt) && item.usedAt >= 0) {
    safeDoc.usedAt = Math.floor(item.usedAt);
  }
  return safeDoc;
}

export async function pushBankQuestionsToCloud(
  items: BankQuestionItem[],
  onProgress?: (written: number, total: number) => void
): Promise<number> {
  const user = firebaseAuth.currentUser;
  if (!user || items.length === 0) return 0;

  await ensureFirestoreUserProfile(user);

  const CHUNK = 350;
  let written = 0;
  for (let i = 0; i < items.length; i += CHUNK) {
    const slice = items.slice(i, i + CHUNK);
    const batch = writeBatch(firestoreDb);
    for (const item of slice) {
      const safeId = sanitizeFirestoreId(item.id);
      const qRef = doc(firestoreDb, 'users', user.uid, 'questions', safeId);
      batch.set(qRef, sanitizeQuestionDocForFirestore(item, user.uid));
    }
    const batchPath = `users/${user.uid}/questions`;
    try {
      await batch.commit();
      written += slice.length;
      onProgress?.(written, items.length);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchPath);
    }
  }
  return written;
}

export async function updateCloudBankQuestion(item: BankQuestionItem): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(item.id);
  const path = `users/${user.uid}/questions/${safeId}`;
  const ref = doc(firestoreDb, 'users', user.uid, 'questions', safeId);
  try {
    await ensureFirestoreUserProfile(user);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, sanitizeQuestionDocForFirestore(item, user.uid));
      return;
    }
    const sanitized = sanitizeQuestionDocForFirestore(item, user.uid);
    const {
      id: _id,
      ownerId: _ownerId,
      createdAt: _createdAt,
      ...updatableFields
    } = sanitized;
    await updateDoc(ref, updatableFields);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function getExistingCloudQuestionIdSet(uid: string): Promise<Set<string>> {
  const path = `users/${uid}/questions`;
  try {
    const q = query(collection(firestoreDb, 'users', uid, 'questions'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateCloudBankQuestionsFolder(
  ids: string[],
  folderId: string | undefined,
  folderPath: string | undefined,
  fullItems?: BankQuestionItem[]
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || ids.length === 0) return;

  await ensureFirestoreUserProfile(user);

  const safeFolderId = folderId ? sanitizeFirestoreId(folderId) : '';
  const safeFolderPath = (folderPath || '').slice(0, 300);
  const existingCloudIds = await getExistingCloudQuestionIdSet(user.uid);
  const itemById = new Map((fullItems || []).map((it) => [sanitizeFirestoreId(it.id), it]));

  const CHUNK = 350;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    const batch = writeBatch(firestoreDb);
    let ops = 0;
    for (const rawId of slice) {
      const safeId = sanitizeFirestoreId(rawId);
      const ref = doc(firestoreDb, 'users', user.uid, 'questions', safeId);
      if (existingCloudIds.has(safeId)) {
        batch.update(ref, {
          folderId: safeFolderId,
          folderPath: safeFolderPath,
          serverUpdatedAt: serverTimestamp(),
        });
        ops += 1;
      } else {
        const fullItem = itemById.get(safeId);
        if (fullItem) {
          batch.set(
            ref,
            sanitizeQuestionDocForFirestore(
              { ...fullItem, folderId: folderId || undefined, folderPath: folderPath || undefined },
              user.uid
            )
          );
          ops += 1;
        }
      }
    }
    if (ops === 0) continue;
    const batchPath = `users/${user.uid}/questions`;
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchPath);
    }
  }
}

export async function updateCloudBankQuestionsUsedBatch(
  ids: string[],
  used: boolean,
  fullItems?: BankQuestionItem[]
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || ids.length === 0) return;

  await ensureFirestoreUserProfile(user);

  const existingCloudIds = await getExistingCloudQuestionIdSet(user.uid);
  const itemById = new Map((fullItems || []).map((it) => [sanitizeFirestoreId(it.id), it]));
  const now = Math.floor(Date.now());

  const CHUNK = 350;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    const batch = writeBatch(firestoreDb);
    let ops = 0;
    for (const rawId of slice) {
      const safeId = sanitizeFirestoreId(rawId);
      const ref = doc(firestoreDb, 'users', user.uid, 'questions', safeId);
      if (existingCloudIds.has(safeId)) {
        batch.update(ref, {
          usedInVideo: used,
          usedAt: used ? now : 0,
          serverUpdatedAt: serverTimestamp(),
        });
        ops += 1;
      } else if (used) {
        const fullItem = itemById.get(safeId);
        if (fullItem) {
          batch.set(
            ref,
            sanitizeQuestionDocForFirestore(
              { ...fullItem, usedInVideo: true, usedAt: now },
              user.uid
            )
          );
          ops += 1;
        }
      }
    }
    if (ops === 0) continue;
    const batchPath = `users/${user.uid}/questions`;
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchPath);
    }
  }
}

export async function updateCloudBankQuestionUsed(
  id: string,
  used: boolean,
  fullItem?: BankQuestionItem
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(id);
  const path = `users/${user.uid}/questions/${safeId}`;
  const ref = doc(firestoreDb, 'users', user.uid, 'questions', safeId);
  const now = Math.floor(Date.now());
  try {
    await ensureFirestoreUserProfile(user);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      if (used && fullItem) {
        await setDoc(
          ref,
          sanitizeQuestionDocForFirestore(
            { ...fullItem, usedInVideo: true, usedAt: now },
            user.uid
          )
        );
      }
      return;
    }
    await updateDoc(ref, {
      usedInVideo: used,
      usedAt: used ? now : 0,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudBankQuestion(id: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(id);
  const path = `users/${user.uid}/questions/${safeId}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', user.uid, 'questions', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface SyncQuestionBankResult {
  pulled: number;
  pushed: number;
  foldersPulled: number;
  foldersPushed: number;
  skippedStarterCount: number;
}

const inFlightBankSyncs = new Map<string, Promise<SyncQuestionBankResult>>();

export async function syncQuestionBankWithCloud(options?: {
  includeStarterBank?: boolean;
  onProgress?: (label: string) => void;
}): Promise<SyncQuestionBankResult> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب Google أولاً لمزامنة الذاكرة مع السحابة.');
  }

  const syncKey = `${user.uid}:${options?.includeStarterBank ? 'full' : 'smart'}`;
  const existingSync = inFlightBankSyncs.get(syncKey);
  if (existingSync) {
    return existingSync;
  }

  const includeStarterBank = Boolean(options?.includeStarterBank);

  const runSync = (async (): Promise<SyncQuestionBankResult> => {
    options?.onProgress?.('جارٍ التحقق من ملف الحساب السحابي...');
    await ensureFirestoreUserProfile(user);

    // 1. Sync Hierarchical Folders
    options?.onProgress?.('جارٍ مزامنة شجرة المجلدات...');
    const foldersPath = `users/${user.uid}/folders`;
    let cloudFolders: BankFolder[] = [];
    try {
      const fq = query(
        collection(firestoreDb, 'users', user.uid, 'folders'),
        where('ownerId', '==', user.uid)
      );
      const fSnap = await getDocs(fq);
      cloudFolders = fSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          name: String(data.name || 'مجلد'),
          parentId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
          category:
            typeof data.category === 'string' && VALID_CATEGORY_SET.has(data.category)
              ? (data.category as QuizCategory)
              : undefined,
          emoji: typeof data.emoji === 'string' && data.emoji ? data.emoji : undefined,
          createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
        };
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, foldersPath);
    }

    const { insertedFromCloud: foldersPulled, localOnlyFolders } =
      await mergeCloudFoldersIntoVault(cloudFolders);
    const foldersPushed = await pushBankFoldersToCloud(localOnlyFolders);

    // 2. Sync Questions
    options?.onProgress?.('جارٍ استرجاع الأسئلة المحفوظة من السحابة...');
    const listPath = `users/${user.uid}/questions`;
    let cloudItems: BankQuestionItem[] = [];
    try {
      const q = query(
        collection(firestoreDb, 'users', user.uid, 'questions'),
        where('ownerId', '==', user.uid)
      );
      const snap = await getDocs(q);
      const ALL_VALID_SLIDE_TYPES = new Set<SlideType>([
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
      cloudItems = snap.docs.map((d) => {
        const data = d.data();
        const opts = Array.isArray(data.options) ? data.options : ['', '', '', ''];
        const rawTopic = String(data.topicTag || 'عام');
        const stMatch = rawTopic.match(/^#st:([a-zA-Z0-9_]+)\|(.*)$/);
        const decodedSt = stMatch?.[1] as SlideType | undefined;
        const cleanTopic = stMatch ? stMatch[2] || 'عام' : rawTopic;
        const rawType = data.slideType as SlideType;
        const validSlideType: SlideType =
          decodedSt && ALL_VALID_SLIDE_TYPES.has(decodedSt)
            ? decodedSt
            : ALL_VALID_SLIDE_TYPES.has(rawType)
              ? rawType
              : 'multiple';
        return {
          id: String(data.id || d.id),
          category: (data.category || 'general') as QuizCategory,
          slideType: validSlideType,
          badgeText: String(data.badgeText || 'سؤال'),
          question: String(data.question || ''),
          options: [
            String(opts[0] ?? ''),
            String(opts[1] ?? ''),
            String(opts[2] ?? ''),
            String(opts[3] ?? ''),
          ],
          correctIndex: Math.max(0, Math.min(3, Number(data.correctIndex) || 0)) as 0 | 1 | 2 | 3,
          explanationText: String(data.explanationText || ''),
          topicTag: cleanTopic,
          folderId: typeof data.folderId === 'string' && data.folderId ? data.folderId : undefined,
          folderPath:
            typeof data.folderPath === 'string' && data.folderPath ? data.folderPath : undefined,
          usedInVideo: Boolean(data.usedInVideo),
          usedAt: typeof data.usedAt === 'number' && data.usedAt > 0 ? data.usedAt : undefined,
          createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
          normalizedKey: String(
            data.normalizedKey || normalizeBankQuestionText(String(data.question || ''))
          ),
        };
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, listPath);
    }

    const { insertedFromCloud, localOnlyItems } = await mergeCloudQuestionsIntoBank(cloudItems);

    const modifiedStarterIds = getModifiedStarterQuestionIds();
    const itemsToPush = includeStarterBank
      ? localOnlyItems
      : localOnlyItems.filter(
          (item) =>
            !isBundledStarterQuestionId(item.id) ||
            item.usedInVideo ||
            modifiedStarterIds.has(item.id)
        );
    const skippedStarterCount = localOnlyItems.length - itemsToPush.length;

    let pushed = 0;
    if (itemsToPush.length > 0) {
      pushed = await pushBankQuestionsToCloud(itemsToPush, (written, total) => {
        options?.onProgress?.(`جارٍ رفع الأسئلة للسحابة (${written} / ${total})...`);
      });
    }

    saveCloudSyncMeta({
      lastSyncedAt: Date.now(),
      lastSyncedEmail: user.email || undefined,
      lastPulled: insertedFromCloud,
      lastPushed: pushed,
    });

    return {
      pulled: insertedFromCloud,
      pushed,
      foldersPulled,
      foldersPushed,
      skippedStarterCount,
    };
  })();

  inFlightBankSyncs.set(syncKey, runSync);
  try {
    return await runSync;
  } finally {
    inFlightBankSyncs.delete(syncKey);
  }
}

function stripHeavyAsset(val: string | undefined): string | undefined {
  if (!val || typeof val !== 'string') return undefined;
  if (val.startsWith('idb-asset://')) return undefined;
  if (val.startsWith('data:') && val.length > 24_000) return undefined;
  return val;
}

function makeCloudSafeProjectJson(project: QuizProject): {
  safeProject: QuizProject;
  json: string;
} {
  const tpl = { ...project.template };
  tpl.customBgDataUrl = stripHeavyAsset(tpl.customBgDataUrl);
  tpl.customBgVideoDataUrl = stripHeavyAsset(tpl.customBgVideoDataUrl);
  tpl.brandLogoDataUrl = stripHeavyAsset(tpl.brandLogoDataUrl);
  tpl.presenterPhotoDataUrl = stripHeavyAsset(tpl.presenterPhotoDataUrl);
  if (tpl.introHookAudio) {
    const safeUrl = stripHeavyAsset(tpl.introHookAudio.dataUrl);
    tpl.introHookAudio = safeUrl ? { ...tpl.introHookAudio, dataUrl: safeUrl } : undefined;
  }
  if (tpl.endCardAudio) {
    const safeUrl = stripHeavyAsset(tpl.endCardAudio.dataUrl);
    tpl.endCardAudio = safeUrl ? { ...tpl.endCardAudio, dataUrl: safeUrl } : undefined;
  }
  if (tpl.midEngagementAudio) {
    const safeUrl = stripHeavyAsset(tpl.midEngagementAudio.dataUrl);
    tpl.midEngagementAudio = safeUrl
      ? { ...tpl.midEngagementAudio, dataUrl: safeUrl }
      : undefined;
  }
  if (tpl.aiPresenter) {
    tpl.aiPresenter = {
      ...tpl.aiPresenter,
      customBgDataUrl: stripHeavyAsset(tpl.aiPresenter.customBgDataUrl),
    };
  }

  const audioCopy = { ...project.audio };
  const slotKeys: Array<Exclude<keyof typeof audioCopy, 'ambient'>> = [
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
  for (const key of slotKeys) {
    const slot = audioCopy[key];
    if (slot?.customDataUrl) {
      const safeUrl = stripHeavyAsset(slot.customDataUrl);
      audioCopy[key] = safeUrl
        ? { ...slot, customDataUrl: safeUrl }
        : { ...slot, customDataUrl: undefined, sourceType: 'builtin' };
    }
  }
  if (audioCopy.ambient?.customDataUrl) {
    const safeUrl = stripHeavyAsset(audioCopy.ambient.customDataUrl);
    audioCopy.ambient = safeUrl
      ? { ...audioCopy.ambient, customDataUrl: safeUrl }
      : { ...audioCopy.ambient, customDataUrl: undefined, sourceType: 'builtin' };
  }

  const safeSlides = project.slides.slice(0, 50).map((s) => {
    const next = { ...s };
    next.imageDataUrl = stripHeavyAsset(next.imageDataUrl);
    next.slideBgDataUrl = stripHeavyAsset(next.slideBgDataUrl);
    if (Array.isArray(next.optionImages)) {
      next.optionImages = next.optionImages.map((img) => {
        if (!img?.dataUrl) return undefined;
        const safeUrl = stripHeavyAsset(img.dataUrl);
        return safeUrl ? { ...img, dataUrl: safeUrl } : undefined;
      }) as typeof next.optionImages;
    }
    if (next.voiceover) {
      const vo = { ...next.voiceover };
      if (vo.question) {
        const safeUrl = stripHeavyAsset(vo.question.dataUrl);
        vo.question = safeUrl ? { ...vo.question, dataUrl: safeUrl } : undefined;
      }
      if (Array.isArray(vo.options)) {
        vo.options = vo.options.map((clip) => {
          if (!clip?.dataUrl) return undefined;
          const safeUrl = stripHeavyAsset(clip.dataUrl);
          return safeUrl ? { ...clip, dataUrl: safeUrl } : undefined;
        }) as typeof vo.options;
      }
      if (vo.answer) {
        const safeUrl = stripHeavyAsset(vo.answer.dataUrl);
        vo.answer = safeUrl ? { ...vo.answer, dataUrl: safeUrl } : undefined;
      }
      if (vo.explanation) {
        const safeUrl = stripHeavyAsset(vo.explanation.dataUrl);
        vo.explanation = safeUrl ? { ...vo.explanation, dataUrl: safeUrl } : undefined;
      }
      if (vo.engagement) {
        const safeUrl = stripHeavyAsset(vo.engagement.dataUrl);
        vo.engagement = safeUrl ? { ...vo.engagement, dataUrl: safeUrl } : undefined;
      }
      next.voiceover = vo;
    }
    return next;
  });

  const safeProject: QuizProject = {
    ...project,
    slides: safeSlides,
    template: tpl,
    audio: audioCopy,
  };
  let json = JSON.stringify(safeProject);
  if (json.length > 640_000) {
    // Strip all data: URIs defensively if still oversized
    const ultraSlimSlides = safeSlides.map((s) => ({
      ...s,
      imageDataUrl: s.imageDataUrl?.startsWith('data:') ? undefined : s.imageDataUrl,
      slideBgDataUrl: s.slideBgDataUrl?.startsWith('data:') ? undefined : s.slideBgDataUrl,
      optionImages: undefined,
      voiceover: undefined,
    }));
    json = JSON.stringify({
      ...safeProject,
      slides: ultraSlimSlides,
      template: {
        ...tpl,
        customBgDataUrl: undefined,
        customBgVideoDataUrl: undefined,
        brandLogoDataUrl: undefined,
        presenterPhotoDataUrl: undefined,
        introHookAudio: undefined,
        endCardAudio: undefined,
        midEngagementAudio: undefined,
      },
    });
  }
  return { safeProject, json };
}

const ALLOWED_CLOUD_VOICES = new Set([
  'Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr',
  'Aoede', 'Leda', 'Orus', 'Callirrhoe', 'Autonoe',
  'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
  'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
  'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird',
  'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
]);

function isUntouchedDefaultStarterProject(proj: QuizProject): boolean {
  return proj.id === 'default-shorts-project' && (proj.updatedAt || 0) === 0;
}

function buildCloudProjectDocData(project: QuizProject, uid: string): {
  safeId: string;
  data: Record<string, unknown>;
} {
  const safeId = sanitizeFirestoreId(project.id);
  const { safeProject, json } = makeCloudSafeProjectJson(project);
  const rawVoice = String(safeProject.preferredAiVoice || 'Kore');
  const safeVoice = ALLOWED_CLOUD_VOICES.has(rawVoice) ? rawVoice : 'Kore';
  const safeName = (safeProject.name || '').trim().slice(0, 120) || 'مشروع بدون اسم';
  const safeUpdatedAt = Math.max(
    1,
    Math.floor(safeProject.updatedAt && safeProject.updatedAt > 0 ? safeProject.updatedAt : Date.now())
  );

  return {
    safeId,
    data: {
      id: safeId,
      ownerId: uid,
      name: safeName,
      schemaVersion: Math.max(1, Math.min(30, Math.round(safeProject.schemaVersion || 9))),
      preferredAiVoice: safeVoice,
      aspectRatio:
        safeProject.template.aspectRatio === '16:9'
          ? '16:9'
          : safeProject.template.aspectRatio === '1:1'
            ? '1:1'
            : '9:16',
      slideCount: Math.max(1, Math.min(50, safeProject.slides.length)),
      projectJson: json.slice(0, 650_000),
      updatedAt: safeUpdatedAt,
      serverUpdatedAt: serverTimestamp(),
    },
  };
}

function mergeLocalMediaIntoCloudProject(
  cloudProject: QuizProject,
  localProject: QuizProject | undefined
): QuizProject {
  if (!localProject) return cloudProject;
  const localSlideMap = new Map(localProject.slides.map((s) => [s.id, s]));
  const mergedSlides = cloudProject.slides.map((cs) => {
    const ls = localSlideMap.get(cs.id);
    if (!ls) return cs;
    return {
      ...cs,
      imageDataUrl: cs.imageDataUrl || ls.imageDataUrl,
      slideBgDataUrl: cs.slideBgDataUrl || ls.slideBgDataUrl,
      optionImages: cs.optionImages ?? ls.optionImages,
      voiceover: cs.voiceover
        ? {
            ...cs.voiceover,
            question: cs.voiceover.question || ls.voiceover?.question,
            options: cs.voiceover.options || ls.voiceover?.options,
            answer: cs.voiceover.answer || ls.voiceover?.answer,
            explanation: cs.voiceover.explanation || ls.voiceover?.explanation,
            engagement: cs.voiceover.engagement || ls.voiceover?.engagement,
          }
        : ls.voiceover,
    };
  });

  const mergedAudio = { ...cloudProject.audio };
  const audioSlotKeys: Array<Exclude<keyof typeof mergedAudio, 'ambient'>> = [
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
  for (const key of audioSlotKeys) {
    const cSlot = mergedAudio[key];
    const lSlot = localProject.audio?.[key];
    if (cSlot && !cSlot.customDataUrl && lSlot?.customDataUrl) {
      mergedAudio[key] = {
        ...cSlot,
        sourceType: lSlot.sourceType,
        customDataUrl: lSlot.customDataUrl,
        customFileName: lSlot.customFileName || cSlot.customFileName,
        duration: lSlot.duration ?? cSlot.duration,
      };
    }
  }
  if (mergedAudio.ambient && !mergedAudio.ambient.customDataUrl && localProject.audio?.ambient?.customDataUrl) {
    mergedAudio.ambient = {
      ...mergedAudio.ambient,
      sourceType: localProject.audio.ambient.sourceType,
      customDataUrl: localProject.audio.ambient.customDataUrl,
      customFileName: localProject.audio.ambient.customFileName || mergedAudio.ambient.customFileName,
    };
  }

  return {
    ...cloudProject,
    slides: mergedSlides,
    audio: mergedAudio,
    template: {
      ...cloudProject.template,
      customBgDataUrl: cloudProject.template.customBgDataUrl || localProject.template.customBgDataUrl,
      customBgVideoDataUrl:
        cloudProject.template.customBgVideoDataUrl || localProject.template.customBgVideoDataUrl,
      brandLogoDataUrl: cloudProject.template.brandLogoDataUrl || localProject.template.brandLogoDataUrl,
      presenterPhotoDataUrl:
        cloudProject.template.presenterPhotoDataUrl || localProject.template.presenterPhotoDataUrl,
      introHookAudio: cloudProject.template.introHookAudio || localProject.template.introHookAudio,
      endCardAudio: cloudProject.template.endCardAudio || localProject.template.endCardAudio,
      midEngagementAudio:
        cloudProject.template.midEngagementAudio || localProject.template.midEngagementAudio,
      aiPresenter: cloudProject.template.aiPresenter
        ? {
            ...cloudProject.template.aiPresenter,
            customBgDataUrl:
              cloudProject.template.aiPresenter.customBgDataUrl ||
              localProject.template.aiPresenter?.customBgDataUrl,
          }
        : localProject.template.aiPresenter,
    },
  };
}

export async function pushSingleProjectToCloud(project: QuizProject): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (isUntouchedDefaultStarterProject(project)) return false;

  await ensureFirestoreUserProfile(user);
  const { safeId, data } = buildCloudProjectDocData(project, user.uid);
  const pRef = doc(firestoreDb, 'users', user.uid, 'projects', safeId);
  const docPath = `users/${user.uid}/projects/${safeId}`;
  try {
    await setDoc(pRef, data);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudProject(projectId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(projectId);
  const docPath = `users/${user.uid}/projects/${safeId}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', user.uid, 'projects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function pushSinglePresetToCloud(preset: CustomTemplatePreset): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return false;

  await ensureFirestoreUserProfile(user);
  const safeId = sanitizeFirestoreId(preset.id);
  const prRef = doc(firestoreDb, 'users', user.uid, 'presets', safeId);
  const docPath = `users/${user.uid}/presets/${safeId}`;

  const slimTpl = { ...preset.template };
  slimTpl.customBgDataUrl = stripHeavyAsset(slimTpl.customBgDataUrl);
  slimTpl.customBgVideoDataUrl = stripHeavyAsset(slimTpl.customBgVideoDataUrl);
  slimTpl.brandLogoDataUrl = stripHeavyAsset(slimTpl.brandLogoDataUrl);
  slimTpl.presenterPhotoDataUrl = stripHeavyAsset(slimTpl.presenterPhotoDataUrl);
  const slimPreset: CustomTemplatePreset = { ...preset, template: slimTpl };
  const json = JSON.stringify(slimPreset).slice(0, 149_000);
  const localTs = preset.updatedAt || preset.createdAt || Date.now();

  try {
    const existingSnap = await getDoc(prRef);
    const existingCreatedAt =
      existingSnap.exists() && typeof existingSnap.data()?.createdAt === 'number'
        ? (existingSnap.data().createdAt as number)
        : Math.max(0, Math.floor(preset.createdAt || Date.now()));

    await setDoc(prRef, {
      id: safeId,
      ownerId: user.uid,
      name: (preset.name || 'ستايلي الخاص').trim().slice(0, 120) || 'ستايلي الخاص',
      createdAt: existingCreatedAt,
      updatedAt: Math.max(0, Math.floor(localTs)),
      includesMedia: Boolean(preset.includesMedia),
      presetJson: json,
      serverUpdatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudPreset(presetId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreId(presetId);
  const docPath = `users/${user.uid}/presets/${safeId}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', user.uid, 'presets', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export interface SyncProjectsPresetsResult {
  projectsPulled: number;
  projectsPushed: number;
  presetsPulled: number;
  presetsPushed: number;
  updatedActiveProject?: QuizProject;
  newestCloudProject?: QuizProject;
}

export async function syncProjectsAndPresetsWithCloud(
  currentProject: QuizProject,
  onProgress?: (label: string) => void
): Promise<SyncProjectsPresetsResult> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب Google أولاً للمزامنة السحابية.');
  }
  await ensureFirestoreUserProfile(user);
  if (!isUntouchedDefaultStarterProject(currentProject)) {
    await saveProjectToStore(currentProject, { preserveUpdatedAt: true });
  }

  // 1. Load local library projects
  onProgress?.('جارٍ تجهيز المشاريع المحلية...');
  const summaries = await listProjectsFromStore();
  const localProjects = new Map<string, QuizProject>();
  localProjects.set(currentProject.id, normalizeLoadedProject(currentProject));
  for (const sum of summaries) {
    if (localProjects.has(sum.id)) continue;
    const raw = await idbGet<Partial<QuizProject>>(`project_item_${sum.id}`);
    if (raw && Array.isArray(raw.slides) && raw.slides.length > 0) {
      localProjects.set(sum.id, normalizeLoadedProject(raw));
    }
  }

  // 2. Fetch cloud projects
  onProgress?.('جارٍ مزامنة المشاريع مع السحابة...');
  const projectsPath = `users/${user.uid}/projects`;
  const cloudProjectsMap = new Map<string, { project: QuizProject; updatedAt: number }>();
  try {
    const pq = query(
      collection(firestoreDb, 'users', user.uid, 'projects'),
      where('ownerId', '==', user.uid)
    );
    const snap = await getDocs(pq);
    for (const d of snap.docs) {
      const data = d.data();
      if (typeof data.projectJson !== 'string') continue;
      try {
        const parsed = normalizeLoadedProject(JSON.parse(data.projectJson) as Partial<QuizProject>);
        const updatedAt = typeof data.updatedAt === 'number' ? data.updatedAt : parsed.updatedAt;
        cloudProjectsMap.set(sanitizeFirestoreId(parsed.id), {
          project: { ...parsed, updatedAt },
          updatedAt,
        });
      } catch {
        // skip corrupt project JSON
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  let projectsPulled = 0;
  let projectsPushed = 0;
  const projectsToSaveLocally: QuizProject[] = [];
  const projectsToPushCloud: QuizProject[] = [];
  let newestCloudProject: QuizProject | undefined;
  let newestCloudTs = -1;

  for (const [safeId, cloudEntry] of cloudProjectsMap.entries()) {
    const localMatch = Array.from(localProjects.values()).find(
      (p) => sanitizeFirestoreId(p.id) === safeId
    );
    const mergedForTrack = mergeLocalMediaIntoCloudProject(cloudEntry.project, localMatch);
    if (cloudEntry.updatedAt > newestCloudTs) {
      newestCloudTs = cloudEntry.updatedAt;
      newestCloudProject = mergedForTrack;
    }

    const localTs = localMatch?.updatedAt || 0;
    const localIsUntouchedZero = Boolean(localMatch && localTs === 0 && cloudEntry.updatedAt > 0);
    if (!localMatch || localIsUntouchedZero || cloudEntry.updatedAt > localTs + 1500) {
      projectsToSaveLocally.push(mergedForTrack);
      projectsPulled += 1;
    }
  }

  for (const localProj of localProjects.values()) {
    if (isUntouchedDefaultStarterProject(localProj)) {
      continue;
    }
    const safeId = sanitizeFirestoreId(localProj.id);
    const cloudMatch = cloudProjectsMap.get(safeId);
    if (!cloudMatch || (localProj.updatedAt || 0) > cloudMatch.updatedAt + 1500) {
      projectsToPushCloud.push(localProj);
    }
  }

  if (projectsToSaveLocally.length > 0) {
    await saveProjectsToLibraryBatch(projectsToSaveLocally);
  }

  if (projectsToPushCloud.length > 0) {
    for (const proj of projectsToPushCloud) {
      const { safeId, data } = buildCloudProjectDocData(proj, user.uid);
      const pRef = doc(firestoreDb, 'users', user.uid, 'projects', safeId);
      const docPath = `users/${user.uid}/projects/${safeId}`;
      try {
        await setDoc(pRef, data);
        projectsPushed += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    }
  }

  // 3. Sync Custom Style Presets
  onProgress?.('جارٍ مزامنة الستايلات المحفوظة...');
  const presetsPath = `users/${user.uid}/presets`;
  const localPresets = await loadCustomPresetsAsync();
  const cloudPresetsList: CustomTemplatePreset[] = [];
  const cloudPresetUpdated = new Map<string, number>();
  const cloudPresetCreated = new Map<string, number>();

  try {
    const prQ = query(
      collection(firestoreDb, 'users', user.uid, 'presets'),
      where('ownerId', '==', user.uid)
    );
    const snap = await getDocs(prQ);
    for (const d of snap.docs) {
      const data = d.data();
      if (typeof data.presetJson !== 'string') continue;
      try {
        const parsed = JSON.parse(data.presetJson) as CustomTemplatePreset;
        if (parsed && parsed.id && parsed.template) {
          const safePresetId = sanitizeFirestoreId(parsed.id);
          cloudPresetsList.push(parsed);
          cloudPresetUpdated.set(
            safePresetId,
            typeof data.updatedAt === 'number' ? data.updatedAt : parsed.updatedAt || parsed.createdAt
          );
          if (typeof data.createdAt === 'number') {
            cloudPresetCreated.set(safePresetId, data.createdAt);
          }
        }
      } catch {
        // skip invalid preset
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, presetsPath);
  }

  const localPresetIds = new Set(localPresets.map((p) => sanitizeFirestoreId(p.id)));
  const presetsPulled = cloudPresetsList.filter(
    (cp) => !localPresetIds.has(sanitizeFirestoreId(cp.id))
  ).length;
  if (cloudPresetsList.length > 0) {
    await mergeCustomPresetsVault(cloudPresetsList);
  }

  let presetsPushed = 0;
  for (const preset of localPresets) {
    const safeId = sanitizeFirestoreId(preset.id);
    const cloudTs = cloudPresetUpdated.get(safeId) ?? -1;
    const localTs = preset.updatedAt || preset.createdAt || 0;
    if (cloudTs < 0 || localTs > cloudTs + 1500) {
      const slimTpl = { ...preset.template };
      slimTpl.customBgDataUrl = stripHeavyAsset(slimTpl.customBgDataUrl);
      slimTpl.customBgVideoDataUrl = stripHeavyAsset(slimTpl.customBgVideoDataUrl);
      slimTpl.brandLogoDataUrl = stripHeavyAsset(slimTpl.brandLogoDataUrl);
      slimTpl.presenterPhotoDataUrl = stripHeavyAsset(slimTpl.presenterPhotoDataUrl);
      const slimPreset: CustomTemplatePreset = { ...preset, template: slimTpl };
      const json = JSON.stringify(slimPreset).slice(0, 149_000);
      const prRef = doc(firestoreDb, 'users', user.uid, 'presets', safeId);
      const existingCreatedAt = cloudPresetCreated.get(safeId);
      try {
        await setDoc(prRef, {
          id: safeId,
          ownerId: user.uid,
          name: (preset.name || 'ستايلي الخاص').trim().slice(0, 120) || 'ستايلي الخاص',
          createdAt: Math.max(0, Math.floor(existingCreatedAt ?? preset.createdAt ?? Date.now())),
          updatedAt: Math.max(0, Math.floor(localTs || Date.now())),
          includesMedia: Boolean(preset.includesMedia),
          presetJson: json,
          serverUpdatedAt: serverTimestamp(),
        });
        presetsPushed += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/presets/${safeId}`);
      }
    }
  }

  const updatedActiveProject = projectsToSaveLocally.find((p) => p.id === currentProject.id);

  return {
    projectsPulled,
    projectsPushed,
    presetsPulled,
    presetsPushed,
    updatedActiveProject,
    newestCloudProject,
  };
}

export interface FullWorkspaceSyncResult {
  bank: SyncQuestionBankResult;
  workspace: SyncProjectsPresetsResult;
}

const inFlightWorkspaceSyncs = new Map<string, Promise<FullWorkspaceSyncResult>>();

export async function syncFullWorkspaceWithCloud(
  currentProject: QuizProject,
  onProgress?: (label: string) => void
): Promise<FullWorkspaceSyncResult> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب Google أولاً للمزامنة السحابية.');
  }
  const existing = inFlightWorkspaceSyncs.get(user.uid);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<FullWorkspaceSyncResult> => {
    const bank = await syncQuestionBankWithCloud({ onProgress });
    const workspace = await syncProjectsAndPresetsWithCloud(currentProject, onProgress);

    saveCloudSyncMeta({
      lastSyncedAt: Date.now(),
      lastSyncedEmail: user.email || undefined,
      lastPulled: bank.pulled + workspace.projectsPulled + workspace.presetsPulled,
      lastPushed: bank.pushed + workspace.projectsPushed + workspace.presetsPushed,
    });

    return { bank, workspace };
  })();

  inFlightWorkspaceSyncs.set(user.uid, run);
  try {
    return await run;
  } finally {
    inFlightWorkspaceSyncs.delete(user.uid);
  }
}

function sanitizeSeriesBrandForFirestore(brand: BrandPreset): Record<string, unknown> {
  return {
    id: sanitizeFirestoreId(brand.id),
    name: (brand.name || 'هوية القناة').slice(0, 120),
    presetId: (brand.presetId || 'quizProSignature').slice(0, 64),
    logo: {
      ...(brand.logo.dataUrl && brand.logo.dataUrl.length <= 24_000
        ? { dataUrl: brand.logo.dataUrl }
        : {}),
      ...(brand.logo.name ? { name: brand.logo.name.slice(0, 80) } : {}),
      position: brand.logo.position || 'topRight',
      size: Math.max(48, Math.min(240, Math.round(brand.logo.size || 108))),
    },
    primaryColors: brand.primaryColors,
    secondaryColors: brand.secondaryColors,
    typography: brand.typography,
    narrator: brand.narrator,
    music: brand.music,
    intro: brand.intro,
    outro: brand.outro,
    subtitleStyle: brand.subtitleStyle,
    lowerThirdStyle: brand.lowerThirdStyle,
  };
}

export async function pushBrandPresetToCloud(preset: BrandPreset): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return false;
  await ensureFirestoreUserProfile(user);
  const safeId = sanitizeFirestoreId(preset.id);
  const docPath = `users/${user.uid}/brandPresets/${safeId}`;
  try {
    await setDoc(doc(firestoreDb, 'users', user.uid, 'brandPresets', safeId), {
      ...sanitizeSeriesBrandForFirestore(preset),
      id: safeId,
      ownerId: user.uid,
      updatedAt: Math.floor(Date.now()),
      serverUpdatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function pushGenerationJobToCloud(job: GenerationJob): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return false;
  await ensureFirestoreUserProfile(user);
  const safeJobId = sanitizeFirestoreId(job.id);
  const safeSeriesId = sanitizeFirestoreId(job.seriesId);
  const docPath = `users/${user.uid}/generationJobs/${safeJobId}`;
  try {
    await setDoc(doc(firestoreDb, 'users', user.uid, 'generationJobs', safeJobId), {
      id: safeJobId,
      seriesId: safeSeriesId,
      ownerId: user.uid,
      type: job.type,
      status: job.status,
      progress: Math.max(0, Math.min(100, Math.round(job.progress))),
      stageLabel: (job.stageLabel || '').slice(0, 240),
      completedEpisodes: Math.max(0, Math.min(500, Math.round(job.completedEpisodes))),
      totalEpisodes: Math.max(1, Math.min(500, Math.round(job.totalEpisodes))),
      failedEpisodeIds: (job.failedEpisodeIds || []).map(sanitizeFirestoreId).slice(0, 100),
      ...(job.error ? { error: job.error.slice(0, 400) } : {}),
      createdAt: Math.max(0, Math.floor(job.createdAt || Date.now())),
      updatedAt: Math.max(0, Math.floor(job.updatedAt || Date.now())),
      serverUpdatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function pushSeriesToCloud(series: Series): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return false;
  await ensureFirestoreUserProfile(user);

  const safeSeriesId = sanitizeFirestoreId(series.id);
  const seriesRef = doc(firestoreDb, 'users', user.uid, 'series', safeSeriesId);
  const seriesPath = `users/${user.uid}/series/${safeSeriesId}`;

  try {
    await setDoc(seriesRef, {
      id: safeSeriesId,
      ownerId: user.uid,
      schemaVersion: Math.max(1, Math.min(20, Math.round(series.schemaVersion || 1))),
      name: (series.name || 'سلسلة فيديو').slice(0, 140),
      topic: (series.topic || 'موضوع عام').slice(0, 400),
      prompt: (series.prompt || '').slice(0, 600),
      language: series.language,
      audience: series.audience,
      status: series.status,
      episodeCount: Math.max(1, Math.min(500, Math.round(series.episodeCount || 1))),
      isOpenEnded: Boolean(series.isOpenEnded),
      scenesPerEpisode: Math.max(0, Math.min(30, Math.round(series.scenesPerEpisode || 0))),
      targetDurationSec: Math.max(15, Math.min(600, Math.round(series.targetDurationSec || 45))),
      stylePreset: series.stylePreset,
      format: series.format,
      brandPreset: sanitizeSeriesBrandForFirestore(series.brandPreset),
      ...(series.activeJobId ? { activeJobId: sanitizeFirestoreId(series.activeJobId) } : {}),
      ...(series.error ? { error: series.error.slice(0, 400) } : {}),
      createdAt: Math.max(0, Math.floor(series.createdAt || Date.now())),
      updatedAt: Math.max(0, Math.floor(series.updatedAt || Date.now())),
      serverUpdatedAt: serverTimestamp(),
    });

    for (const ep of series.episodes.slice(0, 500)) {
      const safeEpId = sanitizeFirestoreId(ep.id);
      const epRef = doc(firestoreDb, 'users', user.uid, 'series', safeSeriesId, 'episodes', safeEpId);
      await setDoc(epRef, {
        id: safeEpId,
        seriesId: safeSeriesId,
        ownerId: user.uid,
        index: Math.max(0, Math.min(500, Math.round(ep.index))),
        title: (ep.title || 'حلقة').slice(0, 160),
        titleOptions: (ep.titleOptions || [ep.title || 'حلقة']).slice(0, 4).map((t) => t.slice(0, 160)),
        hook: (ep.hook || '').slice(0, 400),
        script: (ep.script || '').slice(0, 12000),
        duration: Math.max(5, Math.min(3600, Number(ep.duration) || 35)),
        status: ep.status,
        thumbnail: ep.thumbnail,
        thumbnailConcepts: (ep.thumbnailConcepts || []).slice(0, 4),
        narration: ep.narration,
        music: ep.music,
        captions: (ep.captions || []).slice(0, 120),
        publishKit: {
          title: (ep.publishKit.title || '').slice(0, 140),
          description: (ep.publishKit.description || '').slice(0, 2000),
          hashtags: (ep.publishKit.hashtags || []).slice(0, 12),
          tags: (ep.publishKit.tags || []).slice(0, 20),
          pinnedComment: (ep.publishKit.pinnedComment || '').slice(0, 400),
        },
        exportSettings: ep.exportSettings,
        ...(ep.projectRef ? { projectRef: sanitizeFirestoreId(ep.projectRef) } : {}),
        ...(ep.factReviewSummary ? { factReviewSummary: ep.factReviewSummary } : {}),
        ...(ep.error ? { error: ep.error.slice(0, 400) } : {}),
        updatedAt: Math.max(0, Math.floor(ep.updatedAt || Date.now())),
        serverUpdatedAt: serverTimestamp(),
      });

      const batch = writeBatch(firestoreDb);
      for (const sc of ep.scenes.slice(0, 30)) {
        const safeScId = sanitizeFirestoreId(sc.id);
        const scRef = doc(
          firestoreDb,
          'users',
          user.uid,
          'series',
          safeSeriesId,
          'episodes',
          safeEpId,
          'scenes',
          safeScId
        );
        batch.set(scRef, {
          id: safeScId,
          episodeId: safeEpId,
          seriesId: safeSeriesId,
          ownerId: user.uid,
          index: Math.max(0, Math.min(200, Math.round(sc.index))),
          narration: (sc.narration || '').slice(0, 2000),
          onScreenText: (sc.onScreenText || []).slice(0, 6),
          visualPrompt: (sc.visualPrompt || '').slice(0, 1000),
          ...(sc.visualAssetUrl && sc.visualAssetUrl.length <= 58_000
            ? { visualAssetUrl: sc.visualAssetUrl }
            : {}),
          visualType: sc.visualType,
          duration: Math.max(1, Math.min(300, Number(sc.duration) || 8)),
          transition: (sc.transition || 'fade').slice(0, 32),
          animation: (sc.animation || 'zoomIn').slice(0, 32),
          mood: (sc.mood || 'curious').slice(0, 32),
          ...(sc.factCheck ? { factCheck: sc.factCheck } : {}),
          ...(sc.quizQuestion ? { quizQuestion: sc.quizQuestion } : {}),
          ...(sc.quizOptions ? { quizOptions: sc.quizOptions } : {}),
          ...(typeof sc.quizCorrectIndex === 'number'
            ? { quizCorrectIndex: sc.quizCorrectIndex }
            : {}),
          ...(sc.quizExplanation ? { quizExplanation: sc.quizExplanation } : {}),
          serverUpdatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, seriesPath);
  }
}

export async function listCloudSeries(): Promise<Series[]> {
  const user = firebaseAuth.currentUser;
  if (!user) return [];
  const path = `users/${user.uid}/series`;
  try {
    const sq = query(
      collection(firestoreDb, 'users', user.uid, 'series'),
      where('ownerId', '==', user.uid)
    );
    const snap = await getDocs(sq);
    const out = await Promise.all(
      snap.docs.map(async (sDoc) => {
        const sData = sDoc.data();
        const epsSnap = await getDocs(
          query(
            collection(firestoreDb, 'users', user.uid, 'series', sDoc.id, 'episodes'),
            where('ownerId', '==', user.uid)
          )
        );
        const episodes: Episode[] = await Promise.all(
          epsSnap.docs.map(async (eDoc) => {
            const eData = eDoc.data();
            const scSnap = await getDocs(
              query(
                collection(
                  firestoreDb,
                  'users',
                  user.uid,
                  'series',
                  sDoc.id,
                  'episodes',
                  eDoc.id,
                  'scenes'
                ),
                where('ownerId', '==', user.uid)
              )
            );
            const scenes: Scene[] = scSnap.docs
              .map((sd) => sd.data() as unknown as Scene)
              .sort((a, b) => (a.index || 0) - (b.index || 0));
            return { ...(eData as unknown as Episode), scenes };
          })
        );
        episodes.sort((a, b) => (a.index || 0) - (b.index || 0));
        return migrateSeriesSchema({
          ...sData,
          brandPreset: migrateBrandPresetSchema(sData.brandPreset),
          episodes,
        });
      })
    );
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
