import React from 'react';
import {
  Award,
  Bot,
  Captions,
  Clapperboard,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutGrid,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Timer,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import {
  getAiPresenterEffectivePct,
  getSlidePresenterEffectivePct,
} from '../canvas/presenterRenderer';
import {
  STUDIO_LAYERS_CATALOG,
  isLayerHidden,
  isLayerLocked,
  resetSingleLayerTransform,
  toggleLayerLock,
  toggleLayerVisibility,
} from '../layers/studioLayers';
import {
  DynamicCaptionStyle,
  IntroHookStyle,
  QuestionSlide,
  StudioLayerId,
  TemplateSettings,
} from '../types/quiz';
import { triggerHaptic } from '../utils/haptics';

interface LayerManagerPanelProps {
  projectName: string;
  slideIndex: number;
  slide: QuestionSlide | undefined;
  template: TemplateSettings;
  selectedLayerId: StudioLayerId | null;
  onSelectLayer: (layerId: StudioLayerId | null) => void;
  onUpdateTemplate: (next: TemplateSettings, immediate?: boolean) => void;
  onUpdateSlide: (idx: number, next: QuestionSlide) => void;
  onOpenTemplateTab: () => void;
}

function getLayerIcon(id: StudioLayerId): React.FC<{ className?: string }> {
  switch (id) {
    case 'introHook':
      return Clapperboard;
    case 'background':
      return ImageIcon;
    case 'slideMedia':
      return Sparkles;
    case 'badge':
      return Tag;
    case 'question':
      return Type;
    case 'options':
      return LayoutGrid;
    case 'explanation':
      return Info;
    case 'timer':
      return Timer;
    case 'presenter':
      return Bot;
    case 'brand':
      return Award;
    case 'captions':
      return Captions;
    case 'overlays':
      return SlidersHorizontal;
  }
}

export const LayerManagerPanel: React.FC<LayerManagerPanelProps> = ({
  projectName,
  slideIndex,
  slide,
  template,
  selectedLayerId,
  onSelectLayer,
  onUpdateTemplate,
  onUpdateSlide,
  onOpenTemplateTab,
}) => {
  const slideLayers = STUDIO_LAYERS_CATALOG.filter((l) => l.scope === 'slide');
  const projectLayers = STUDIO_LAYERS_CATALOG.filter((l) => l.scope === 'project');

  const renderLayerInspector = (layerId: StudioLayerId) => {
    const locked = isLayerLocked(template, layerId);
    if (locked) {
      return (
        <div className="mt-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 flex items-center justify-between gap-2">
          <span>هذه الطبقة مقفلة لحمايتها من التحريك بالخطأ.</span>
          <button
            type="button"
            onClick={() => onUpdateTemplate(toggleLayerLock(template, layerId), true)}
            className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 font-bold cursor-pointer"
          >
            فتح القفل
          </button>
        </div>
      );
    }

    if (layerId === 'slideMedia' && slide) {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] space-y-2 text-xs">
          <p className="text-[11px] text-[var(--pmuted)]">
            تعديل وسائط <strong>المشهد {slideIndex + 1} فقط</strong> دون التأثير على باقي مشاهد المشروع:
          </p>
          <div className="flex flex-wrap gap-2">
            {slide.imageDataUrl && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSlide(slideIndex, {
                    ...slide,
                    imageDataUrl: undefined,
                    imageName: undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>إزالة صورة هذا المشهد</span>
              </button>
            )}
            {slide.slideBgDataUrl && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSlide(slideIndex, {
                    ...slide,
                    slideBgDataUrl: undefined,
                    slideBgName: undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>إلغاء خلفية هذا المشهد</span>
              </button>
            )}
            {!slide.imageDataUrl && !slide.slideBgDataUrl && (
              <span className="text-[11px] text-[var(--pmuted)]">
                لا توجد صورة أو خلفية مخصصة لهذا المشهد حالياً (يرث الخلفية العامة للمشروع).
              </span>
            )}
          </div>
        </div>
      );
    }

    if (layerId === 'badge') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(template.badgeX ?? 50)}%</span>
            </span>
            <input
              type="range"
              min={5}
              max={95}
              value={template.badgeX ?? 50}
              onChange={(e) => onUpdateTemplate({ ...template, badgeX: Number(e.target.value) })}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(template.badgeY)}%</span>
            </span>
            <input
              type="range"
              min={2}
              max={92}
              value={template.badgeY}
              onChange={(e) => onUpdateTemplate({ ...template, badgeY: Number(e.target.value) })}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="col-span-2 space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>حجم الشارة</span>
              <span className="font-mono-nums">{Math.round((template.badgeScale ?? 1) * 100)}%</span>
            </span>
            <input
              type="range"
              min={60}
              max={180}
              value={Math.round((template.badgeScale ?? 1) * 100)}
              onChange={(e) =>
                onUpdateTemplate({ ...template, badgeScale: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'question') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(template.questionX ?? 50)}%</span>
            </span>
            <input
              type="range"
              min={5}
              max={95}
              value={template.questionX ?? 50}
              onChange={(e) => onUpdateTemplate({ ...template, questionX: Number(e.target.value) })}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(template.questionY)}%</span>
            </span>
            <input
              type="range"
              min={5}
              max={95}
              value={template.questionY}
              onChange={(e) => onUpdateTemplate({ ...template, questionY: Number(e.target.value) })}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>العرض</span>
              <span className="font-mono-nums">{Math.round(template.questionWidth)}%</span>
            </span>
            <input
              type="range"
              min={30}
              max={98}
              value={template.questionWidth}
              onChange={(e) =>
                onUpdateTemplate({ ...template, questionWidth: Number(e.target.value) })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>الشفافية</span>
              <span className="font-mono-nums">
                {Math.round((template.questionBoxOpacity ?? 1) * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((template.questionBoxOpacity ?? 1) * 100)}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  questionBoxOpacity: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'options') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(template.optionsX ?? 50)}%</span>
            </span>
            <input
              type="range"
              min={5}
              max={95}
              value={template.optionsX ?? 50}
              onChange={(e) => onUpdateTemplate({ ...template, optionsX: Number(e.target.value) })}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(template.optionsStartY)}%</span>
            </span>
            <input
              type="range"
              min={8}
              max={92}
              value={template.optionsStartY}
              onChange={(e) =>
                onUpdateTemplate({ ...template, optionsStartY: Number(e.target.value) })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>العرض</span>
              <span className="font-mono-nums">{Math.round(template.optionsWidth)}%</span>
            </span>
            <input
              type="range"
              min={35}
              max={100}
              value={template.optionsWidth}
              onChange={(e) =>
                onUpdateTemplate({ ...template, optionsWidth: Number(e.target.value) })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>الشفافية</span>
              <span className="font-mono-nums">
                {Math.round((template.optionBoxOpacity ?? 1) * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((template.optionBoxOpacity ?? 1) * 100)}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  optionBoxOpacity: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'explanation') {
      const expEnabled = Boolean(
        template.showExplanationOnReveal && !template.hiddenLayers?.explanation
      );
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] space-y-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--ptxt)]">
              {expEnabled ? 'تظهر عند كشف الجواب (اسحبها في التحريك الحر)' : 'المعلومة الإضافية مخفية'}
            </span>
            <button
              type="button"
              onClick={() => onUpdateTemplate(toggleLayerVisibility(template, 'explanation'), true)}
              className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                expEnabled
                  ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
              }`}
            >
              {expEnabled ? 'إخفاء' : 'تفعيل الآن'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="flex justify-between font-bold text-[var(--pmuted)]">
                <span>أفقي X</span>
                <span className="font-mono-nums">
                  {Math.round(template.explanationX ?? template.optionsX ?? 50)}%
                </span>
              </span>
              <input
                type="range"
                min={5}
                max={95}
                value={template.explanationX ?? template.optionsX ?? 50}
                onChange={(e) =>
                  onUpdateTemplate({ ...template, explanationX: Number(e.target.value) })
                }
                className="w-full accent-[#00B050]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between font-bold text-[var(--pmuted)]">
                <span>عمودي Y</span>
                <span className="font-mono-nums">
                  {typeof template.explanationY === 'number'
                    ? `${Math.round(template.explanationY)}%`
                    : 'تلقائي'}
                </span>
              </span>
              <input
                type="range"
                min={5}
                max={95}
                value={template.explanationY ?? 78}
                onChange={(e) =>
                  onUpdateTemplate({
                    ...template,
                    explanationY: Number(e.target.value),
                    explanationOffsetY: 0,
                  })
                }
                className="w-full accent-[#00B050]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between font-bold text-[var(--pmuted)]">
                <span>عرض البطاقة</span>
                <span className="font-mono-nums">
                  {Math.round(template.explanationWidth ?? template.optionsWidth)}%
                </span>
              </span>
              <input
                type="range"
                min={30}
                max={98}
                value={template.explanationWidth ?? template.optionsWidth}
                onChange={(e) =>
                  onUpdateTemplate({ ...template, explanationWidth: Number(e.target.value) })
                }
                className="w-full accent-[#00B050]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between font-bold text-[var(--pmuted)]">
                <span>حجم الخط</span>
                <span className="font-mono-nums">{template.explanationFontSize ?? 30}px</span>
              </span>
              <input
                type="range"
                min={20}
                max={42}
                value={template.explanationFontSize ?? 30}
                onChange={(e) =>
                  onUpdateTemplate({ ...template, explanationFontSize: Number(e.target.value) })
                }
                className="w-full accent-[#00B050]"
              />
            </label>
          </div>
        </div>
      );
    }

    if (layerId === 'timer') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(template.timerX ?? 50)}%</span>
            </span>
            <input
              type="range"
              min={4}
              max={96}
              value={template.timerX ?? 50}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  timerPlacement: 'free',
                  timerX: Number(e.target.value),
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(template.timerY)}%</span>
            </span>
            <input
              type="range"
              min={4}
              max={96}
              value={template.timerY}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  timerPlacement: 'free',
                  timerY: Number(e.target.value),
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>حجم المؤقت</span>
              <span className="font-mono-nums">{Math.round((template.timerScale ?? 1) * 100)}%</span>
            </span>
            <input
              type="range"
              min={50}
              max={180}
              value={Math.round((template.timerScale ?? 1) * 100)}
              onChange={(e) =>
                onUpdateTemplate({ ...template, timerScale: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>الشفافية</span>
              <span className="font-mono-nums">
                {Math.round((template.timerOpacity ?? 1) * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={20}
              max={100}
              value={Math.round((template.timerOpacity ?? 1) * 100)}
              onChange={(e) =>
                onUpdateTemplate({ ...template, timerOpacity: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'brand') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(template.brandLogoX ?? 88)}%</span>
            </span>
            <input
              type="range"
              min={3}
              max={97}
              value={template.brandLogoX ?? 88}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  brandLogoPosition: 'custom',
                  brandLogoX: Number(e.target.value),
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(template.brandLogoY ?? 10)}%</span>
            </span>
            <input
              type="range"
              min={3}
              max={97}
              value={template.brandLogoY ?? 10}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  brandLogoPosition: 'custom',
                  brandLogoY: Number(e.target.value),
                })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>الحجم</span>
              <span className="font-mono-nums">{Math.round(template.brandLogoSize)}px</span>
            </span>
            <input
              type="range"
              min={48}
              max={180}
              value={template.brandLogoSize}
              onChange={(e) =>
                onUpdateTemplate({ ...template, brandLogoSize: Number(e.target.value) })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>الشفافية</span>
              <span className="font-mono-nums">{Math.round(template.brandOpacity * 100)}%</span>
            </span>
            <input
              type="range"
              min={20}
              max={100}
              value={Math.round(template.brandOpacity * 100)}
              onChange={(e) =>
                onUpdateTemplate({ ...template, brandOpacity: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'presenter') {
      const isAi = Boolean(template.aiPresenter?.enabled && template.aiPresenter?.mediaKey);
      const effPct =
        isAi && template.aiPresenter
          ? getAiPresenterEffectivePct(
              template.aiPresenter,
              template.aspectRatio,
              template.wideLayoutMode
            )
          : getSlidePresenterEffectivePct(template);
      const curX = effPct.x;
      const curY = effPct.y;
      const curScale = isAi ? template.aiPresenter?.scale ?? 100 : template.presenterScale ?? 100;
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>أفقي X</span>
              <span className="font-mono-nums">{Math.round(curX)}%</span>
            </span>
            <input
              type="range"
              min={4}
              max={96}
              value={curX}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (isAi && template.aiPresenter) {
                  onUpdateTemplate({
                    ...template,
                    aiPresenter: { ...template.aiPresenter, placement: 'floating', x: val, y: curY },
                  });
                } else {
                  onUpdateTemplate({
                    ...template,
                    presenterPlacement: 'floating',
                    presenterX: val,
                    presenterY: curY,
                  });
                }
              }}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>عمودي Y</span>
              <span className="font-mono-nums">{Math.round(curY)}%</span>
            </span>
            <input
              type="range"
              min={6}
              max={96}
              value={curY}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (isAi && template.aiPresenter) {
                  onUpdateTemplate({
                    ...template,
                    aiPresenter: { ...template.aiPresenter, placement: 'floating', x: curX, y: val },
                  });
                } else {
                  onUpdateTemplate({
                    ...template,
                    presenterPlacement: 'floating',
                    presenterX: curX,
                    presenterY: val,
                  });
                }
              }}
              className="w-full accent-[#00B050]"
            />
          </label>
          <label className="col-span-2 space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>حجم المذيع</span>
              <span className="font-mono-nums">{Math.round(curScale)}%</span>
            </span>
            <input
              type="range"
              min={45}
              max={200}
              value={curScale}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (isAi && template.aiPresenter) {
                  onUpdateTemplate({
                    ...template,
                    aiPresenter: { ...template.aiPresenter, scale: val },
                  });
                } else {
                  onUpdateTemplate({ ...template, presenterScale: val });
                }
              }}
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    if (layerId === 'introHook') {
      const hookEnabled = Boolean(template.showIntroHook && !template.hiddenLayers?.introHook);
      const curStyle: IntroHookStyle = template.introHookStyle || 'card';
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] text-[11px] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--ptxt)]">
              {hookEnabled ? 'مفعّلة كطبقة مستقلة عن السؤال الأول' : 'طبقة الهوك متوقفة حالياً'}
            </span>
            <button
              type="button"
              onClick={() => onUpdateTemplate(toggleLayerVisibility(template, 'introHook'), true)}
              className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                hookEnabled
                  ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
              }`}
            >
              {hookEnabled ? 'إيقاف مؤقت' : 'تفعيل الهوك'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'card', label: 'بطاقة مستقلة 🎯' },
                { id: 'channelBumper', label: 'شاشة قناة 🎬' },
                { id: 'instantViral', label: 'فوق سؤال 1 ⚡' },
              ] as { id: IntroHookStyle; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onUpdateTemplate(
                    {
                      ...template,
                      showIntroHook: true,
                      introHookStyle: opt.id,
                      hiddenLayers: template.hiddenLayers
                        ? { ...template.hiddenLayers, introHook: undefined }
                        : undefined,
                    },
                    true
                  )
                }
                className={`px-1.5 py-1.5 rounded-lg border text-[10px] font-bold cursor-pointer ${
                  curStyle === opt.id
                    ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                    : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={template.introHookText ?? ''}
            onChange={(e) =>
              onUpdateTemplate({ ...template, introHookText: e.target.value })
            }
            placeholder="نص الهوك الافتتاحي..."
            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--pline)] text-[11px] text-[var(--ptxt)] focus:border-[#00B050] focus:outline-none"
          />

          {curStyle !== 'instantViral' && (
            <label className="block space-y-1">
              <span className="flex justify-between font-bold text-[var(--pmuted)]">
                <span>مدة المقدمة قبل السؤال 1</span>
                <span className="font-mono-nums">{(template.introHookDuration ?? 1.8).toFixed(1)} ث</span>
              </span>
              <input
                type="range"
                min={0.6}
                max={5.0}
                step={0.2}
                value={template.introHookDuration ?? 1.8}
                onChange={(e) =>
                  onUpdateTemplate({ ...template, introHookDuration: Number(e.target.value) })
                }
                className="w-full accent-[#00B050]"
              />
            </label>
          )}

          {template.showIntroHook && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                const nextHidden = { ...(template.hiddenLayers ?? {}) };
                delete nextHidden.introHook;
                onUpdateTemplate(
                  {
                    ...template,
                    showIntroHook: false,
                    introHookAudio: undefined,
                    hiddenLayers: Object.keys(nextHidden).length > 0 ? nextHidden : undefined,
                  },
                  true
                );
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer hover:bg-rose-500/20"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف طبقة الهوك والمقدمة فقط (دون حذف السؤال 1)</span>
            </button>
          )}
        </div>
      );
    }

    if (layerId === 'captions') {
      const captionsOn = Boolean(template.showDynamicCaptions && !template.hiddenLayers?.captions);
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] text-[11px] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--ptxt)]">
              {captionsOn ? 'الكابشن السفلي مفعّل' : 'الكابشن السفلي متوقف (افتراضي)'}
            </span>
            <button
              type="button"
              onClick={() => onUpdateTemplate(toggleLayerVisibility(template, 'captions'), true)}
              className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                captionsOn
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-[#00B050]/20 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
              }`}
            >
              {captionsOn ? 'إيقاف الكابشن' : 'تفعيل الكابشن الآن'}
            </button>
          </div>
          {captionsOn && (
            <>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'viralPop', label: 'فيرال سريع ⚡' },
                    { id: 'boldYellow', label: 'أصفر عريض' },
                    { id: 'pillKaraoke', label: 'كاريوكي' },
                    { id: 'cleanGlass', label: 'زجاجي أنيق' },
                  ] as { id: DynamicCaptionStyle; label: string }[]
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() =>
                      onUpdateTemplate({ ...template, dynamicCaptionStyle: st.id }, true)
                    }
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                      (template.dynamicCaptionStyle || 'pillKaraoke') === st.id
                        ? 'bg-[#00B050]/18 border-[#00B050] text-[#00B050] dark:text-[#6ee7b7]'
                        : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <label className="block space-y-1">
                <span className="flex justify-between font-bold text-[var(--pmuted)]">
                  <span>الارتفاع العمودي للترجمة الحية Y</span>
                  <span className="font-mono-nums">{Math.round(template.dynamicCaptionY ?? 85)}%</span>
                </span>
                <input
                  type="range"
                  min={12}
                  max={93}
                  value={template.dynamicCaptionY ?? 85}
                  onChange={(e) =>
                    onUpdateTemplate({ ...template, dynamicCaptionY: Number(e.target.value) })
                  }
                  className="w-full accent-[#00B050]"
                />
              </label>
            </>
          )}
        </div>
      );
    }

    if (layerId === 'background') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--pline)] text-[11px] space-y-2">
          <label className="block space-y-1">
            <span className="flex justify-between font-bold text-[var(--pmuted)]">
              <span>تعتيم الخلفية العامة</span>
              <span className="font-mono-nums">{Math.round(template.bgDimOpacity * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={75}
              value={Math.round(template.bgDimOpacity * 100)}
              onChange={(e) =>
                onUpdateTemplate({ ...template, bgDimOpacity: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#00B050]"
            />
          </label>
        </div>
      );
    }

    return (
      <div className="mt-2 pt-2 border-t border-[var(--pline)] flex items-center justify-between gap-2 text-[11px] text-[var(--pmuted)]">
        <span>لتخصيص خصائص هذه الطبقة بالتفصيل انتقل لقسم القالب.</span>
        <button
          type="button"
          onClick={onOpenTemplateTab}
          className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--pline)] hover:border-[#00B050] font-bold text-[var(--ptxt)] cursor-pointer shrink-0"
        >
          فتح القالب
        </button>
      </div>
    );
  };

  const renderLayerCard = (layer: (typeof STUDIO_LAYERS_CATALOG)[number]) => {
    const Icon = getLayerIcon(layer.id);
    const hidden = isLayerHidden(template, layer.id, slide);
    const locked = isLayerLocked(template, layer.id);
    const selected = selectedLayerId === layer.id;

    return (
      <div
        key={layer.id}
        className={`rounded-xl border p-3 transition-colors ${
          selected
            ? 'border-[#00B050] bg-[#00B050]/[0.07]'
            : 'border-[var(--pline)] bg-[var(--surface)]/70 hover:border-[var(--gold)]/50'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              onSelectLayer(selected ? null : layer.id);
            }}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-right cursor-pointer"
          >
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                selected
                  ? 'bg-[#00B050] text-white border-[#00B050]'
                  : 'bg-[var(--panel)] text-[var(--pmuted)] border-[var(--pline)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p
                  className={`text-xs font-extrabold truncate ${
                    hidden ? 'line-through opacity-55' : 'text-[var(--ptxt)]'
                  }`}
                >
                  {layer.label}
                </p>
                <span
                  className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${
                    layer.scope === 'slide'
                      ? 'bg-[var(--gold)]/15 text-[var(--gold)]'
                      : 'bg-[#00B050]/12 text-[#00B050] dark:text-[#6ee7b7]'
                  }`}
                >
                  {layer.scope === 'slide' ? `مشهد ${slideIndex + 1}` : 'المشروع'}
                </span>
              </div>
              <p className="text-[10.5px] text-[var(--pmuted)] truncate">{layer.subtitle}</p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onUpdateTemplate(toggleLayerVisibility(template, layer.id), true);
              }}
              title={hidden ? 'إظهار الطبقة' : 'إخفاء الطبقة مؤقتاً'}
              aria-label={hidden ? `إظهار ${layer.label}` : `إخفاء ${layer.label}`}
              className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                hidden
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--ptxt)] hover:border-[#00B050]'
              }`}
            >
              {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onUpdateTemplate(toggleLayerLock(template, layer.id), true);
              }}
              title={locked ? 'فتح قفل التحريك' : 'قفل الطبقة لمنع سحبها بالخطأ'}
              aria-label={locked ? `فتح قفل ${layer.label}` : `قفل ${layer.label}`}
              className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                locked
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                  : 'bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)]'
              }`}
            >
              {locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>

            {layer.draggableTarget && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onUpdateTemplate(resetSingleLayerTransform(template, layer.id), true);
                }}
                title="تصفير موضع وحجم هذه الطبقة فقط"
                aria-label={`تصفير ${layer.label}`}
                className="p-1.5 rounded-lg border bg-[var(--panel)] border-[var(--pline)] text-[var(--pmuted)] hover:text-[var(--ptxt)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {selected && renderLayerInspector(layer.id)}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#00B050]/35 bg-[#00B050]/[0.06] p-3.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold flex items-center gap-2 text-[var(--ptxt)]">
            <Layers className="w-4 h-4 text-[#00B050]" />
            <span>إدارة الطبقات المفصولة</span>
          </h2>
          <span className="text-[10.5px] font-bold text-[#00B050] dark:text-[#6ee7b7] truncate max-w-[160px]">
            {projectName}
          </span>
        </div>
        <p className="text-[11px] text-[var(--pmuted)] leading-relaxed">
          كل عنصر في الفيديو يعمل كطبقة مستقلة: اخفِ أو اقفل أي طبقة دون لمس الباقي، وميّز بوضوح بين{' '}
          <strong>وسائط المشهد الحالي</strong> و<strong>طبقات المشروع</strong>.
        </p>
      </div>

      {/* Scope 1: Per-Slide Isolated Layer */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-extrabold text-[var(--gold)]">
            نطاق المشهد الحالي فقط (المشهد {slideIndex + 1})
          </h3>
        </div>
        <div className="space-y-2">{slideLayers.map(renderLayerCard)}</div>
      </div>

      {/* Scope 2: Project Canvas Layers in Z-Order */}
      <div className="space-y-2 pt-2 border-t border-[var(--pline)]">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-extrabold text-[var(--ptxt)]">
            طبقات الشاشة على مستوى المشروع (حسب الترتيب من الأعلى للأسفل)
          </h3>
        </div>
        <div className="space-y-2">{projectLayers.map(renderLayerCard)}</div>
      </div>
    </div>
  );
};
