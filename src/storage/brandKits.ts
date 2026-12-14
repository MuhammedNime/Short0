import {
  AmbientSoundId,
  AudioSettings,
  BuiltInBgMusicId,
  DEFAULT_AUDIO,
  ProjectWorkspaceType,
  QuizProject,
  TemplateSettings,
  TimingSettings,
} from '../types/quiz';
import { idbGet, idbSet } from './projectStore';

const BRAND_KITS_LOCAL_KEY = 'quizpro_brand_kits_v1';
const BRAND_KITS_IDB_KEY = 'quizpro_channel_brand_kits_v1';
const WORKSPACE_BRAND_MAP_KEY = 'quizpro_workspace_brand_map_v1';

export interface ChannelBrandKit {
  id: string;
  name: string;
  description?: string;
  isBuiltIn?: boolean;
  recommendedWorkspaces?: ProjectWorkspaceType[];
  createdAt: number;
  updatedAt: number;
  brandLogoDataUrl?: string;
  brandLogoName?: string;
  brandHandleText: string;
  brandChannelName?: string;
  showChannelName?: boolean;
  brandAccentColor?: string;
  brandLogoPosition: TemplateSettings['brandLogoPosition'];
  brandLogoX?: number;
  brandLogoY?: number;
  brandLogoSize: number;
  brandLogoAnim: TemplateSettings['brandLogoAnim'];
  brandOpacity: number;
  showProgressCounter: boolean;
  presetId: TemplateSettings['presetId'];
  backgroundType: TemplateSettings['backgroundType'];
  solidBgColor: string;
  fontFamily: TemplateSettings['fontFamily'];
  boxStyle: TemplateSettings['boxStyle'];
  borderStyle: TemplateSettings['borderStyle'];
  questionBoxColor: string;
  questionTextColor: string;
  questionBorderColor: string;
  optionBoxColor: string;
  optionTextColor: string;
  optionBorderColor: string;
  optionLabelBgColor: string;
  optionLabelTextColor: string;
  correctColor: string;
  wrongColor: string;
  timerBgColor: string;
  timerColor: string;
  timerStyle: TemplateSettings['timerStyle'];
  showEndSubscribeCta?: boolean;
  endCardText: string;
  endCtaText?: string;
  thinkingDuration?: number;
  ambientPreset?: AmbientSoundId;
  ambientVolume?: number;
  bgMusicPreset?: BuiltInBgMusicId;
  bgMusicVolume?: number;
  autoDuckMusic?: boolean;
}

export const STARTER_BRAND_KITS: ChannelBrandKit[] = [
  {
    id: 'starter-islamic-calm',
    name: 'هوية القناة الدينية والخشوع',
    description: 'أندلسي دافئ + خط أميري + أجواء روحانية هادئة',
    isBuiltIn: true,
    recommendedWorkspaces: ['reminder', 'narrative'],
    createdAt: 1,
    updatedAt: 1,
    brandHandleText: '@نور_الذكر',
    brandChannelName: 'نور الذكر والقصص',
    showChannelName: true,
    brandAccentColor: '#D4A73A',
    brandLogoPosition: 'topRight',
    brandLogoSize: 104,
    brandLogoAnim: 'pulse',
    brandOpacity: 0.92,
    showProgressCounter: true,
    presetId: 'islamicAndalusian',
    backgroundType: 'preset',
    solidBgColor: '#0E1F1A',
    fontFamily: 'Amiri',
    boxStyle: 'glass',
    borderStyle: 'gradientGold',
    questionBoxColor: '#0D2921',
    questionTextColor: '#FAF3DF',
    questionBorderColor: '#D4A73A',
    optionBoxColor: '#112E25',
    optionTextColor: '#F6EEDF',
    optionBorderColor: '#9C7B32',
    optionLabelBgColor: '#D4A73A',
    optionLabelTextColor: '#111111',
    correctColor: '#00B050',
    wrongColor: '#D94B4B',
    timerBgColor: '#0F251E',
    timerColor: '#EDD6A2',
    timerStyle: 'channelBox',
    showEndSubscribeCta: true,
    endCardText: 'شارك الأجر واكتب إجابتك في التعليقات',
    endCtaText: 'اشترك لمتابعة المزيد',
    thinkingDuration: 5,
    ambientPreset: 'spiritualPad',
    ambientVolume: 0.3,
    bgMusicPreset: 'bgIslamicCalm',
    bgMusicVolume: 0.14,
    autoDuckMusic: true,
  },
  {
    id: 'starter-viral-challenges',
    name: 'هوية قناة الألغاز والتحديات',
    description: 'ألوان حماسية + مؤقت ريلز سريع + أجواء منافسة',
    isBuiltIn: true,
    recommendedWorkspaces: ['viralTrends', 'versus', 'clues'],
    createdAt: 2,
    updatedAt: 2,
    brandHandleText: '@تحدي_الذكاء',
    brandChannelName: 'تحدي الأذكياء',
    showChannelName: true,
    brandAccentColor: '#F59E0B',
    brandLogoPosition: 'topRight',
    brandLogoSize: 108,
    brandLogoAnim: 'float',
    brandOpacity: 0.95,
    showProgressCounter: true,
    presetId: 'crimsonArena',
    backgroundType: 'preset',
    solidBgColor: '#130D1E',
    fontFamily: 'Cairo',
    boxStyle: 'neon',
    borderStyle: 'gradientNeon',
    questionBoxColor: '#1E1433',
    questionTextColor: '#FFFFFF',
    questionBorderColor: '#F59E0B',
    optionBoxColor: '#171128',
    optionTextColor: '#F8FAFC',
    optionBorderColor: '#7C3AED',
    optionLabelBgColor: '#F59E0B',
    optionLabelTextColor: '#111111',
    correctColor: '#00C853',
    wrongColor: '#EF4444',
    timerBgColor: '#1B1130',
    timerColor: '#FBBF24',
    timerStyle: 'neonRing',
    showEndSubscribeCta: true,
    endCardText: 'كم تحدياً حللت قبل انتهاء المؤقت؟',
    endCtaText: 'تحدَّ أصدقاءك في التعليقات!',
    thinkingDuration: 4,
    ambientPreset: 'quizCrowd',
    ambientVolume: 0.24,
    bgMusicPreset: 'bgUpbeatArcade',
    bgMusicVolume: 0.2,
    autoDuckMusic: true,
  },
  {
    id: 'starter-knowledge-pro',
    name: 'هوية قناة المعلومات والثقافة',
    description: 'تصميم أزرق أنيق + خط تجوال + إيقاع مسابقات',
    isBuiltIn: true,
    recommendedWorkspaces: ['quiz4', 'quiz3', 'trueFalse'],
    createdAt: 3,
    updatedAt: 3,
    brandHandleText: '@كويز_المعرفة',
    brandChannelName: 'موسوعة الكويز',
    showChannelName: true,
    brandAccentColor: '#38BDF8',
    brandLogoPosition: 'topRight',
    brandLogoSize: 106,
    brandLogoAnim: 'pulse',
    brandOpacity: 0.92,
    showProgressCounter: true,
    presetId: 'channelNavy',
    backgroundType: 'preset',
    solidBgColor: '#0B162C',
    fontFamily: 'Tajawal',
    boxStyle: 'bevel3d',
    borderStyle: 'solid',
    questionBoxColor: '#0F2142',
    questionTextColor: '#F8FAFC',
    questionBorderColor: '#38BDF8',
    optionBoxColor: '#13274D',
    optionTextColor: '#F1F5F9',
    optionBorderColor: '#2563EB',
    optionLabelBgColor: '#38BDF8',
    optionLabelTextColor: '#0B162C',
    correctColor: '#10B981',
    wrongColor: '#EF4444',
    timerBgColor: '#0F1E3A',
    timerColor: '#38BDF8',
    timerStyle: 'channelBox',
    showEndSubscribeCta: true,
    endCardText: 'اكتب نتيجتك من هذا الاختبار في التعليقات',
    endCtaText: 'تابعنا لاختبار يومي جديد',
    thinkingDuration: 5,
    ambientPreset: 'none',
    ambientVolume: 0.25,
    bgMusicPreset: 'bgQuizPulse',
    bgMusicVolume: 0.18,
    autoDuckMusic: true,
  },
  {
    id: 'starter-math-edu',
    name: 'هوية قناة الرياضيات والتعليم',
    description: 'تباين واضح للمعادلات + مهلة تفكير مريحة + هدوء تركيز',
    isBuiltIn: true,
    recommendedWorkspaces: ['math', 'stickman'],
    createdAt: 4,
    updatedAt: 4,
    brandHandleText: '@عبقري_الأرقام',
    brandChannelName: 'مختبر الرياضيات',
    showChannelName: true,
    brandAccentColor: '#10B981',
    brandLogoPosition: 'topRight',
    brandLogoSize: 102,
    brandLogoAnim: 'none',
    brandOpacity: 0.94,
    showProgressCounter: true,
    presetId: 'channelMath',
    backgroundType: 'preset',
    solidBgColor: '#0B1914',
    fontFamily: 'Cairo',
    boxStyle: 'minimalOutline',
    borderStyle: 'solid',
    questionBoxColor: '#10241D',
    questionTextColor: '#ECFDF5',
    questionBorderColor: '#10B981',
    optionBoxColor: '#132C24',
    optionTextColor: '#F0FDF4',
    optionBorderColor: '#059669',
    optionLabelBgColor: '#10B981',
    optionLabelTextColor: '#071712',
    correctColor: '#00C853',
    wrongColor: '#F43F5E',
    timerBgColor: '#0D211A',
    timerColor: '#6EE7B7',
    timerStyle: 'circle',
    showEndSubscribeCta: true,
    endCardText: 'هل حسبتها ذهنياً أم بالورقة والقلم؟',
    endCtaText: 'احفظ الفيديو وشارك التحدي',
    thinkingDuration: 6,
    ambientPreset: 'none',
    ambientVolume: 0.2,
    bgMusicPreset: 'bgLoFiChill',
    bgMusicVolume: 0.16,
    autoDuckMusic: true,
  },
];

export function extractBrandKitFromTemplate(
  name: string,
  template: TemplateSettings,
  timing?: TimingSettings,
  audio?: AudioSettings
): Omit<ChannelBrandKit, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    name: name.trim() || 'هوية قناة',
    brandLogoDataUrl: template.brandLogoDataUrl,
    brandLogoName: template.brandLogoName,
    brandHandleText: template.brandHandleText || '',
    brandChannelName: template.brandChannelName || '',
    showChannelName: template.showChannelName ?? true,
    brandAccentColor: template.brandAccentColor || '',
    brandLogoPosition: template.brandLogoPosition || 'topRight',
    brandLogoX: template.brandLogoX,
    brandLogoY: template.brandLogoY,
    brandLogoSize: template.brandLogoSize ?? 108,
    brandLogoAnim: template.brandLogoAnim || 'pulse',
    brandOpacity: template.brandOpacity ?? 0.92,
    showProgressCounter: Boolean(template.showProgressCounter),
    presetId: template.presetId,
    backgroundType: template.backgroundType,
    solidBgColor: template.solidBgColor,
    fontFamily: template.fontFamily,
    boxStyle: template.boxStyle,
    borderStyle: template.borderStyle,
    questionBoxColor: template.questionBoxColor,
    questionTextColor: template.questionTextColor,
    questionBorderColor: template.questionBorderColor,
    optionBoxColor: template.optionBoxColor,
    optionTextColor: template.optionTextColor,
    optionBorderColor: template.optionBorderColor,
    optionLabelBgColor: template.optionLabelBgColor,
    optionLabelTextColor: template.optionLabelTextColor,
    correctColor: template.correctColor,
    wrongColor: template.wrongColor,
    timerBgColor: template.timerBgColor,
    timerColor: template.timerColor,
    timerStyle: template.timerStyle,
    showEndSubscribeCta: template.showEndSubscribeCta,
    endCardText: template.endCardText,
    endCtaText: template.endCtaText,
    thinkingDuration: timing?.thinkingDuration,
    ambientPreset: audio?.ambient?.id,
    ambientVolume: audio?.ambient?.volume,
    bgMusicPreset: audio?.bgMusic?.bgPresetId,
    bgMusicVolume: audio?.bgMusic?.volume,
    autoDuckMusic: timing?.autoDuckMusic,
  };
}

export function applyBrandKitToTemplate(
  current: TemplateSettings,
  kit: ChannelBrandKit
): TemplateSettings {
  return {
    ...current,
    brandLogoDataUrl: kit.brandLogoDataUrl ?? current.brandLogoDataUrl,
    brandLogoName: kit.brandLogoName ?? current.brandLogoName,
    brandHandleText: kit.brandHandleText,
    brandChannelName: kit.brandChannelName ?? current.brandChannelName ?? '',
    showChannelName: kit.showChannelName ?? current.showChannelName ?? true,
    brandAccentColor: kit.brandAccentColor ?? current.brandAccentColor ?? '',
    brandLogoPosition: kit.brandLogoPosition,
    brandLogoX: kit.brandLogoX,
    brandLogoY: kit.brandLogoY,
    brandLogoSize: kit.brandLogoSize,
    brandLogoAnim: kit.brandLogoAnim,
    brandOpacity: kit.brandOpacity,
    showProgressCounter: kit.showProgressCounter,
    presetId: kit.presetId,
    backgroundType:
      (kit.backgroundType === 'custom' && !current.customBgDataUrl) ||
      (kit.backgroundType === 'video' && !current.customBgVideoDataUrl)
        ? 'preset'
        : kit.backgroundType,
    solidBgColor: kit.solidBgColor,
    fontFamily: kit.fontFamily,
    boxStyle: kit.boxStyle,
    borderStyle: kit.borderStyle,
    questionBoxColor: kit.questionBoxColor,
    questionTextColor: kit.questionTextColor,
    questionBorderColor: kit.questionBorderColor,
    optionBoxColor: kit.optionBoxColor,
    optionTextColor: kit.optionTextColor,
    optionBorderColor: kit.optionBorderColor,
    optionLabelBgColor: kit.optionLabelBgColor,
    optionLabelTextColor: kit.optionLabelTextColor,
    correctColor: kit.correctColor,
    wrongColor: kit.wrongColor,
    timerBgColor: kit.timerBgColor,
    timerColor: kit.timerColor,
    timerStyle: kit.timerStyle,
    showEndSubscribeCta: kit.showEndSubscribeCta ?? current.showEndSubscribeCta,
    endCardText: kit.endCardText || current.endCardText,
    endCtaText: kit.endCtaText ?? current.endCtaText,
  };
}

export function applyBrandKitToProject(
  project: QuizProject,
  kit: ChannelBrandKit
): QuizProject {
  const nextTemplate = applyBrandKitToTemplate(project.template, kit);
  const nextTiming: TimingSettings = {
    ...project.timing,
    ...(typeof kit.thinkingDuration === 'number' && kit.thinkingDuration > 0
      ? { thinkingDuration: kit.thinkingDuration }
      : {}),
    ...(typeof kit.autoDuckMusic === 'boolean'
      ? { autoDuckMusic: kit.autoDuckMusic }
      : {}),
  };

  const baseAmbient = project.audio.ambient ?? DEFAULT_AUDIO.ambient ?? { id: 'none', volume: 0.3 };
  const nextAudio: AudioSettings = {
    ...project.audio,
    ambient: {
      ...baseAmbient,
      id: kit.ambientPreset ?? baseAmbient.id,
      sourceType: kit.ambientPreset ? ('builtin' as const) : baseAmbient.sourceType,
      volume: kit.ambientPreset
        ? (kit.ambientVolume ?? baseAmbient.volume ?? 0.3)
        : baseAmbient.volume,
    },
    bgMusic: {
      ...project.audio.bgMusic,
      ...(kit.bgMusicPreset
        ? {
            sourceType: 'builtin' as const,
            builtinId: 'none' as const,
            bgPresetId: kit.bgMusicPreset,
            volume: kit.bgMusicVolume ?? project.audio.bgMusic.volume ?? 0.18,
          }
        : {}),
    },
  };

  return {
    ...project,
    template: nextTemplate,
    timing: nextTiming,
    audio: nextAudio,
    updatedAt: Date.now(),
  };
}

function mirrorToLocal(list: ChannelBrandKit[]) {
  try {
    // Strip heavy base64 logo on localStorage fallback if huge; IndexedDB stores full kit
    const lite = list.map((k) => {
      if (k.brandLogoDataUrl && k.brandLogoDataUrl.length > 180_000) {
        return { ...k, brandLogoDataUrl: undefined };
      }
      return k;
    });
    localStorage.setItem(BRAND_KITS_LOCAL_KEY, JSON.stringify(lite));
  } catch {
    // ignore storage quota
  }
}

export function loadBrandKits(): ChannelBrandKit[] {
  try {
    const raw = localStorage.getItem(BRAND_KITS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChannelBrandKit[]) : [];
  } catch {
    return [];
  }
}

export async function loadBrandKitsAsync(): Promise<ChannelBrandKit[]> {
  try {
    const fromIdb = await idbGet<ChannelBrandKit[]>(BRAND_KITS_IDB_KEY);
    if (Array.isArray(fromIdb) && fromIdb.length > 0) {
      mirrorToLocal(fromIdb);
      return fromIdb;
    }
  } catch {
    // fallthrough to local
  }
  return loadBrandKits();
}

export async function loadAllBrandKitsAsync(): Promise<ChannelBrandKit[]> {
  const custom = await loadBrandKitsAsync();
  return [...custom, ...STARTER_BRAND_KITS];
}

export async function saveBrandKitAsync(
  name: string,
  template: TemplateSettings,
  timing?: TimingSettings,
  audio?: AudioSettings
): Promise<{ list: ChannelBrandKit[]; created: ChannelBrandKit }> {
  const existing = await loadBrandKitsAsync();
  const now = Date.now();
  const created: ChannelBrandKit = {
    id: `brand-${now}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    updatedAt: now,
    ...extractBrandKitFromTemplate(name, template, timing, audio),
  };
  const next = [created, ...existing].slice(0, 20);
  await idbSet(BRAND_KITS_IDB_KEY, next);
  mirrorToLocal(next);
  return { list: next, created };
}

export async function deleteBrandKitAsync(id: string): Promise<ChannelBrandKit[]> {
  const existing = await loadBrandKitsAsync();
  const next = existing.filter((k) => k.id !== id);
  await idbSet(BRAND_KITS_IDB_KEY, next);
  mirrorToLocal(next);
  // Clean up any workspace bindings pointing to deleted kit
  const map = getWorkspaceBrandMap();
  let changed = false;
  for (const key of Object.keys(map) as ProjectWorkspaceType[]) {
    if (map[key] === id) {
      delete map[key];
      changed = true;
    }
  }
  if (changed) saveWorkspaceBrandMap(map);
  return next;
}

export function getWorkspaceBrandMap(): Partial<Record<ProjectWorkspaceType, string>> {
  try {
    const raw = localStorage.getItem(WORKSPACE_BRAND_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveWorkspaceBrandMap(map: Partial<Record<ProjectWorkspaceType, string>>): void {
  try {
    localStorage.setItem(WORKSPACE_BRAND_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getBoundBrandKitId(workspaceType: ProjectWorkspaceType): string | null {
  return getWorkspaceBrandMap()[workspaceType] ?? null;
}

export function bindBrandKitToWorkspace(
  workspaceType: ProjectWorkspaceType,
  kitId: string | null
): Partial<Record<ProjectWorkspaceType, string>> {
  const map = getWorkspaceBrandMap();
  if (kitId) {
    map[workspaceType] = kitId;
  } else {
    delete map[workspaceType];
  }
  saveWorkspaceBrandMap(map);
  return map;
}

export async function getBoundBrandKitForWorkspace(
  workspaceType: ProjectWorkspaceType
): Promise<ChannelBrandKit | null> {
  const kitId = getBoundBrandKitId(workspaceType);
  if (!kitId) return null;
  const kits = await loadAllBrandKitsAsync();
  return kits.find((k) => k.id === kitId) ?? null;
}

