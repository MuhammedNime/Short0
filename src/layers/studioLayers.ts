import { DEFAULT_TEMPLATE, QuestionSlide, StudioLayerId, TemplateSettings } from '../types/quiz';

export type LayerScope = 'project' | 'slide';

export type DraggableLayerTarget =
  | 'badge'
  | 'question'
  | 'options'
  | 'explanation'
  | 'timer'
  | 'brand'
  | 'presenter';

export interface StudioLayerMeta {
  id: StudioLayerId;
  label: string;
  subtitle: string;
  scope: LayerScope;
  draggableTarget?: DraggableLayerTarget;
  templateSectionId?: string;
  zOrder: number;
}

export const STUDIO_LAYERS_CATALOG: StudioLayerMeta[] = [
  {
    id: 'introHook',
    label: 'طبقة الهوك والمقدمة (مستقلة قبل سؤال 1)',
    subtitle: 'شريحة المقدمة والهوك — منفصلة تماماً عن السؤال الأول وصوته',
    scope: 'project',
    templateSectionId: 'introEnd',
    zOrder: 12,
  },
  {
    id: 'overlays',
    label: 'طبقة الإضافات والتقدم',
    subtitle: 'شريط التقدم، مقياس الذكاء، لوحة النقاط، التفاعلات',
    scope: 'project',
    templateSectionId: 'timer',
    zOrder: 11,
  },
  {
    id: 'captions',
    label: 'طبقة الترجمة الحية',
    subtitle: 'كلمات النطق المتزامنة أسفل الشاشة',
    scope: 'project',
    templateSectionId: 'question',
    zOrder: 10,
  },
  {
    id: 'brand',
    label: 'طبقة الشعار وهوية القناة',
    subtitle: 'شعار القناة، الاسم، والمعرف (@Handle)',
    scope: 'project',
    draggableTarget: 'brand',
    templateSectionId: 'brand',
    zOrder: 9,
  },
  {
    id: 'presenter',
    label: 'طبقة المذيع والأفاتار',
    subtitle: 'المذيع الكرتوني أو الراوي البشري AI',
    scope: 'project',
    draggableTarget: 'presenter',
    templateSectionId: 'presenter',
    zOrder: 8,
  },
  {
    id: 'explanation',
    label: 'طبقة المعلومة الإضافية',
    subtitle: 'بطاقة الدليل والشرح عند كشف الإجابة (X / Y / العرض)',
    scope: 'project',
    draggableTarget: 'explanation',
    templateSectionId: 'timer',
    zOrder: 7,
  },
  {
    id: 'timer',
    label: 'طبقة المؤقت التنازلي',
    subtitle: 'العداد الدائري أو الشريط الزمني للتفكير',
    scope: 'project',
    draggableTarget: 'timer',
    templateSectionId: 'timer',
    zOrder: 6,
  },
  {
    id: 'badge',
    label: 'طبقة الشارة العلوية',
    subtitle: 'رقم السؤال أو عنوان الفقرة أعلى الكادر',
    scope: 'project',
    draggableTarget: 'badge',
    templateSectionId: 'question',
    zOrder: 5,
  },
  {
    id: 'question',
    label: 'طبقة بطاقة السؤال / النص',
    subtitle: 'صندوق النص الرئيسي وحجم الخط',
    scope: 'project',
    draggableTarget: 'question',
    templateSectionId: 'question',
    zOrder: 4,
  },
  {
    id: 'options',
    label: 'طبقة الخيارات / لوحة اللعبة',
    subtitle: 'بطاقات الاختيارات أو عناصر التحدي',
    scope: 'project',
    draggableTarget: 'options',
    templateSectionId: 'options',
    zOrder: 3,
  },
  {
    id: 'slideMedia',
    label: 'طبقة وسائط المشهد الحالي',
    subtitle: 'صورة السؤال والخلفية الخاصة بهذا المشهد فقط',
    scope: 'slide',
    zOrder: 2,
  },
  {
    id: 'background',
    label: 'طبقة الخلفية العامة للمشروع',
    subtitle: 'الخلفية الثابتة أو المتحركة وفلاتر الإضاءة',
    scope: 'project',
    templateSectionId: 'backdrop',
    zOrder: 1,
  },
];

export function dragTargetToLayerId(target: DraggableLayerTarget): StudioLayerId {
  switch (target) {
    case 'badge':
      return 'badge';
    case 'question':
      return 'question';
    case 'options':
      return 'options';
    case 'explanation':
      return 'explanation';
    case 'timer':
      return 'timer';
    case 'brand':
      return 'brand';
    case 'presenter':
      return 'presenter';
  }
}

export function isLayerHidden(
  template: TemplateSettings,
  layerId: StudioLayerId,
  slide?: QuestionSlide
): boolean {
  if (template.hiddenLayers?.[layerId]) return true;
  switch (layerId) {
    case 'badge':
      return !template.showBadge;
    case 'explanation':
      return !template.showExplanationOnReveal;
    case 'timer':
      return template.timerStyle === 'none';
    case 'presenter':
      return !template.presenterEnabled && !template.aiPresenter?.enabled;
    case 'introHook':
      return !template.showIntroHook;
    case 'captions':
      return !template.showDynamicCaptions;
    case 'slideMedia':
      return !slide?.imageDataUrl && !slide?.slideBgDataUrl;
    default:
      return false;
  }
}

export function isLayerLocked(template: TemplateSettings, layerId: StudioLayerId): boolean {
  return Boolean(template.lockedLayers?.[layerId]);
}

export function toggleLayerVisibility(
  template: TemplateSettings,
  layerId: StudioLayerId
): TemplateSettings {
  const currentlyHidden =
    layerId === 'badge' ||
    layerId === 'captions' ||
    layerId === 'introHook' ||
    layerId === 'explanation'
      ? isLayerHidden(template, layerId)
      : Boolean(template.hiddenLayers?.[layerId]);
  const nextHidden = !currentlyHidden;
  const nextHiddenMap: Partial<Record<StudioLayerId, boolean>> = {
    ...(template.hiddenLayers ?? {}),
    [layerId]: nextHidden,
  };
  if (!nextHidden) {
    delete nextHiddenMap[layerId];
  }

  const next: TemplateSettings = {
    ...template,
    hiddenLayers: Object.keys(nextHiddenMap).length > 0 ? nextHiddenMap : undefined,
  };

  if (layerId === 'badge') {
    next.showBadge = !nextHidden;
  } else if (layerId === 'explanation') {
    next.showExplanationOnReveal = !nextHidden;
  } else if (layerId === 'captions') {
    next.showDynamicCaptions = !nextHidden;
  } else if (layerId === 'introHook') {
    next.showIntroHook = !nextHidden;
    if (!nextHidden && !next.introHookStyle) {
      next.introHookStyle = 'card';
    }
  }

  return next;
}

export function toggleLayerLock(
  template: TemplateSettings,
  layerId: StudioLayerId
): TemplateSettings {
  const currentlyLocked = Boolean(template.lockedLayers?.[layerId]);
  const nextLockedMap: Partial<Record<StudioLayerId, boolean>> = {
    ...(template.lockedLayers ?? {}),
    [layerId]: !currentlyLocked,
  };
  if (currentlyLocked) {
    delete nextLockedMap[layerId];
  }
  return {
    ...template,
    lockedLayers: Object.keys(nextLockedMap).length > 0 ? nextLockedMap : undefined,
  };
}

export function resetSingleLayerTransform(
  template: TemplateSettings,
  layerId: StudioLayerId
): TemplateSettings {
  switch (layerId) {
    case 'badge':
      return {
        ...template,
        badgeX: DEFAULT_TEMPLATE.badgeX ?? 50,
        badgeY: DEFAULT_TEMPLATE.badgeY,
        badgeScale: DEFAULT_TEMPLATE.badgeScale ?? 1,
      };
    case 'question':
      return {
        ...template,
        questionX: DEFAULT_TEMPLATE.questionX ?? 50,
        questionY: DEFAULT_TEMPLATE.questionY,
        questionWidth: DEFAULT_TEMPLATE.questionWidth,
      };
    case 'options':
      return {
        ...template,
        optionsX: DEFAULT_TEMPLATE.optionsX ?? 50,
        optionsStartY: DEFAULT_TEMPLATE.optionsStartY,
        optionsWidth: DEFAULT_TEMPLATE.optionsWidth,
      };
    case 'explanation':
      return {
        ...template,
        explanationX: undefined,
        explanationY: undefined,
        explanationWidth: undefined,
        explanationOffsetY: DEFAULT_TEMPLATE.explanationOffsetY ?? 0,
      };
    case 'timer':
      return {
        ...template,
        timerPlacement: DEFAULT_TEMPLATE.timerPlacement,
        timerX: DEFAULT_TEMPLATE.timerX ?? 50,
        timerY: DEFAULT_TEMPLATE.timerY,
        timerScale: DEFAULT_TEMPLATE.timerScale ?? 1,
      };
    case 'brand':
      return {
        ...template,
        brandLogoPosition: DEFAULT_TEMPLATE.brandLogoPosition,
        brandLogoX: DEFAULT_TEMPLATE.brandLogoX ?? 88,
        brandLogoY: DEFAULT_TEMPLATE.brandLogoY ?? 10,
        brandLogoSize: DEFAULT_TEMPLATE.brandLogoSize,
        brandOpacity: DEFAULT_TEMPLATE.brandOpacity,
      };
    case 'presenter':
      if (template.aiPresenter?.enabled) {
        return {
          ...template,
          aiPresenter: {
            ...template.aiPresenter,
            placement: 'bottomCenter',
            x: 50,
            y: 80,
            scale: 100,
          },
        };
      }
      return {
        ...template,
        presenterPlacement: DEFAULT_TEMPLATE.presenterPlacement,
        presenterX: DEFAULT_TEMPLATE.presenterX ?? 50,
        presenterY: DEFAULT_TEMPLATE.presenterY ?? 80,
        presenterScale: DEFAULT_TEMPLATE.presenterScale ?? 100,
      };
    case 'captions':
      return {
        ...template,
        dynamicCaptionY: DEFAULT_TEMPLATE.dynamicCaptionY ?? 85,
      };
    case 'background':
      return {
        ...template,
        bgDimOpacity: DEFAULT_TEMPLATE.bgDimOpacity,
      };
    default:
      return template;
  }
}
