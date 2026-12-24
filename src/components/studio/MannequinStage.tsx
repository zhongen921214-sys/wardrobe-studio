import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent,
} from 'react';
import { Eye, EyeOff, Move, RotateCcw } from 'lucide-react';
import { CATEGORY_LABEL_MAP } from '../../constants/wardrobe';
import {
  describeLightingTint,
  lightingProfileToCssFilter,
  type LightingProfile,
} from '../../lib/lightingProfile';
import type {
  ClothingCategory,
  ClothingItem,
  OutfitLayerTransform,
} from '../../types/wardrobe';
import {
  MANNEQUIN_SLOT_ANCHORS,
  buildLayerTransformCss,
  buildLayerTransformFallbackCss,
  clampOffsetPct,
  getDisplayImageUrl,
} from './constants';
import type { ResolvedLayerSelection } from './useOutfitStudio';

export interface MannequinStageHandle {
  setLiveScale: (cat: ClothingCategory, scale: number) => void;
}

const MannequinSilhouette = memo(function MannequinSilhouette() {
  return (
    <svg
      viewBox="0 0 240 420"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full text-[#E5E0D6]"
    >
      <circle cx="120" cy="40" r="21" fill="currentColor" />
      <rect x="111" y="59" width="18" height="17" rx="6" fill="currentColor" />
      <path
        d="M72 88 Q120 72 168 88 L186 168 Q188 176 180 178 Q172 180 168 170 L158 122 L152 214 L88 214 L82 122 L72 170 Q68 180 60 178 Q52 176 54 168 Z"
        fill="currentColor"
      />
      <path
        d="M88 212 L152 212 L150 362 Q150 370 140 370 L132 370 Q124 370 124 362 L122 252 L118 252 L116 362 Q116 370 108 370 L100 370 Q90 370 90 362 Z"
        fill="currentColor"
      />
      <ellipse cx="103" cy="382" rx="18" ry="6" fill="currentColor" opacity="0.65" />
      <ellipse cx="137" cy="382" rx="18" ry="6" fill="currentColor" opacity="0.65" />
    </svg>
  );
});

interface MannequinLayerItemProps {
  category: ClothingCategory;
  item: ClothingItem | null;
  fullImageOverride?: string;
  isFocused: boolean;
  isLocked: boolean;
  isFilteredByWash: boolean;
  transform: OutfitLayerTransform;
  stageSize: { width: number; height: number };
  registerElement: (cat: ClothingCategory, el: HTMLDivElement | null) => void;
  onFocus: (cat: ClothingCategory) => void;
  onCommitTransform: (cat: ClothingCategory, patch: Partial<OutfitLayerTransform>) => void;
}

const MannequinLayerItem = memo(function MannequinLayerItem({
  category,
  item,
  fullImageOverride,
  isFocused,
  isLocked,
  isFilteredByWash,
  transform,
  stageSize,
  registerElement,
  onFocus,
  onCommitTransform,
}: MannequinLayerItemProps) {
  const anchor = MANNEQUIN_SLOT_ANCHORS[category];
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const [imgError, setImgError] = useState(false);

  const imgSrc = useMemo(() => {
    if (!item) return '';
    return fullImageOverride || getDisplayImageUrl(item);
  }, [item, fullImageOverride]);

  useEffect(() => {
    setImgError(false);
  }, [imgSrc]);

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      nodeRef.current = el;
      registerElement(category, el);
    },
    [category, registerElement]
  );

  // 拖曳狀態全寫入 ref + rAF 直接改 DOM transform，拖曳過程 0 次 React re-render
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    scale: number;
    stageW: number;
    stageH: number;
    moved: boolean;
    rafId: number | null;
    latestX: number;
    latestY: number;
  } | null>(null);

  const applyTransformDirect = useCallback(
    (el: HTMLDivElement, nextX: number, nextY: number, scale: number, sw: number, sh: number) => {
      if (sw > 0 && sh > 0) {
        el.style.transform = buildLayerTransformCss(
          anchor,
          { x: nextX, y: nextY, scale },
          sw,
          sh
        );
      } else {
        el.style.transform = buildLayerTransformFallbackCss(anchor, {
          x: nextX,
          y: nextY,
          scale,
        });
      }
    },
    [anchor]
  );

  useEffect(() => {
    return () => {
      const d = dragRef.current;
      if (d && d.rafId !== null) {
        window.cancelAnimationFrame(d.rafId);
      }
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const el = nodeRef.current;
      const parent = el?.parentElement;
      if (!el || !parent) return;

      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const rect = parent.getBoundingClientRect();

      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: transform.x,
        originY: transform.y,
        scale: transform.scale,
        stageW: rect.width,
        stageH: rect.height,
        moved: false,
        rafId: null,
        latestX: transform.x,
        latestY: transform.y,
      };
      el.style.willChange = 'transform';
    },
    [transform.x, transform.y, transform.scale]
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      const el = nodeRef.current;
      if (!drag || drag.pointerId !== e.pointerId || !el) return;

      const dxPx = e.clientX - drag.startClientX;
      const dyPx = e.clientY - drag.startClientY;

      if (!drag.moved && Math.hypot(dxPx, dyPx) < 4) return;
      drag.moved = true;
      el.dataset.dragging = 'true';

      const nextX = clampOffsetPct(
        drag.originX + (drag.stageW > 0 ? (dxPx / drag.stageW) * 100 : 0)
      );
      const nextY = clampOffsetPct(
        drag.originY + (drag.stageH > 0 ? (dyPx / drag.stageH) * 100 : 0)
      );
      drag.latestX = nextX;
      drag.latestY = nextY;

      if (drag.rafId === null) {
        drag.rafId = window.requestAnimationFrame(() => {
          drag.rafId = null;
          if (nodeRef.current && dragRef.current) {
            applyTransformDirect(
              nodeRef.current,
              dragRef.current.latestX,
              dragRef.current.latestY,
              dragRef.current.scale,
              dragRef.current.stageW,
              dragRef.current.stageH
            );
          }
        });
      }
    },
    [applyTransformDirect]
  );

  const finishDrag = useCallback(
    (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const drag = dragRef.current;
      const el = nodeRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      if (drag.rafId !== null) {
        window.cancelAnimationFrame(drag.rafId);
      }
      if (el) {
        try {
          if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
          }
        } catch {
          // 忽略已釋放錯誤
        }
        el.style.willChange = 'auto';
        delete el.dataset.dragging;
      }

      const wasMoved = drag.moved;
      const finalX = drag.latestX;
      const finalY = drag.latestY;
      dragRef.current = null;

      onFocus(category);
      if (wasMoved && !cancelled) {
        onCommitTransform(category, { x: finalX, y: finalY });
      }
    },
    [category, onFocus, onCommitTransform]
  );

  const transformCss =
    stageSize.width > 0 && stageSize.height > 0
      ? buildLayerTransformCss(anchor, transform, stageSize.width, stageSize.height)
      : buildLayerTransformFallbackCss(anchor, transform);

  const zIndex = transform.z ?? anchor.defaultZ;
  const label = CATEGORY_LABEL_MAP[category];

  return (
    <div
      ref={setRef}
      role="button"
      tabIndex={0}
      aria-label={`調整${label}（點擊選取，拖曳微調位置）`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onFocus(category);
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      style={{
        left: `${anchor.leftPct}%`,
        top: `${anchor.topPct}%`,
        width: `${anchor.widthPct}%`,
        height: `${anchor.heightPct}%`,
        zIndex,
        transform: transformCss,
        transformOrigin: 'center center',
        touchAction: 'none',
      }}
      className={`group absolute flex cursor-grab select-none items-center justify-center rounded-xl outline-none active:cursor-grabbing ${
        isFocused
          ? 'ring-2 ring-[#2D4A3E]/55 bg-white/35 focus-visible:ring-[#2D4A3E]'
          : 'hover:ring-1 hover:ring-[#2D4A3E]/30 focus-visible:ring-2 focus-visible:ring-[#2D4A3E]'
      }`}
    >
      {item && imgSrc && !imgError ? (
        <img
          src={imgSrc}
          alt={item.name}
          draggable={false}
          decoding="async"
          onError={() => setImgError(true)}
          className="pointer-events-none h-full w-full select-none object-contain"
        />
      ) : (
        <span className="pointer-events-none rounded-lg border border-dashed border-[#CFCAC0] bg-white/85 px-2 py-1 text-center text-[10px] leading-tight text-[#75726A]">
          {isFilteredByWash ? `${label}待洗` : `${label}空`}
        </span>
      )}

      <span
        className={`pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none shadow-2xs transition-opacity ${
          isFocused
            ? 'bg-[#2D4A3E] text-white opacity-100'
            : isLocked
              ? 'border border-[#2D4A3E]/30 bg-white/95 text-[#2D4A3E] opacity-100'
              : 'border border-[#E8E5DE] bg-white/95 text-[#75726A] opacity-85 group-hover:opacity-100'
        }`}
      >
        {label}
        {isLocked ? '・鎖' : ''}
      </span>
    </div>
  );
});

export interface MannequinStageProps {
  stageHandleRef: MutableRefObject<MannequinStageHandle | null>;
  orderedActiveLayers: ClothingCategory[];
  resolvedSelection: Record<ClothingCategory, ResolvedLayerSelection>;
  allItemsByCategory: Record<ClothingCategory, ClothingItem[]>;
  fullImageOverrides: Record<string, string>;
  focusedLayer: ClothingCategory;
  lockedLayers: Record<ClothingCategory, boolean>;
  layerTransforms: Record<ClothingCategory, OutfitLayerTransform>;
  excludeWash: boolean;
  lightingProfile: LightingProfile | null;
  showLightingPreview: boolean;
  hasCustomLayout: boolean;
  onToggleLightingPreview: () => void;
  onFocusLayer: (cat: ClothingCategory) => void;
  onCommitTransform: (cat: ClothingCategory, patch: Partial<OutfitLayerTransform>) => void;
  onResetAllTransforms: () => void;
}

export const MannequinStage = memo(function MannequinStage({
  stageHandleRef,
  orderedActiveLayers,
  resolvedSelection,
  allItemsByCategory,
  fullImageOverrides,
  focusedLayer,
  lockedLayers,
  layerTransforms,
  excludeWash,
  lightingProfile,
  showLightingPreview,
  hasCustomLayout,
  onToggleLightingPreview,
  onFocusLayer,
  onCommitTransform,
  onResetAllTransforms,
}: MannequinStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const layerElsRef = useRef<Partial<Record<ClothingCategory, HTMLDivElement | null>>>({});
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const sizeRef = useRef(stageSize);
  sizeRef.current = stageSize;

  const transformsRef = useRef(layerTransforms);
  transformsRef.current = layerTransforms;

  // 動態監聽舞台尺寸變化（全螢幕 ↔ 半螢幕即時等比縮放，免重整）
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = (w: number, h: number) => {
      if (w <= 0 || h <= 0) return;
      setStageSize((prev) =>
        Math.abs(prev.width - w) < 0.5 && Math.abs(prev.height - h) < 0.5
          ? prev
          : { width: w, height: h }
      );
    };

    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const registerElement = useCallback(
    (cat: ClothingCategory, el: HTMLDivElement | null) => {
      layerElsRef.current[cat] = el;
    },
    []
  );

  // 暴露給滑桿即時預覽縮放（直接改 DOM transform，0 次全頁 re-render）
  useImperativeHandle(
    stageHandleRef,
    () => ({
      setLiveScale(cat: ClothingCategory, scale: number) {
        const el = layerElsRef.current[cat];
        if (!el) return;
        const anchor = MANNEQUIN_SLOT_ANCHORS[cat];
        const t = transformsRef.current[cat];
        const { width, height } = sizeRef.current;
        if (width > 0 && height > 0) {
          el.style.transform = buildLayerTransformCss(
            anchor,
            { x: t.x, y: t.y, scale },
            width,
            height
          );
        } else {
          el.style.transform = buildLayerTransformFallbackCss(anchor, {
            x: t.x,
            y: t.y,
            scale,
          });
        }
      },
    }),
    []
  );

  const lightingCssFilter = useMemo(() => {
    if (!showLightingPreview || !lightingProfile) return undefined;
    return lightingProfileToCssFilter(lightingProfile);
  }, [showLightingPreview, lightingProfile]);

  return (
    <div className="space-y-2">
      {/* Stage Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#75726A]">
        <span className="inline-flex items-center gap-1">
          <Move className="h-3 w-3 shrink-0" />
          <span>拖曳單品微調疊穿位置，點擊切換</span>
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {lightingProfile && (
            <button
              type="button"
              onClick={onToggleLightingPreview}
              aria-pressed={showLightingPreview}
              title={describeLightingTint(lightingProfile)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                showLightingPreview
                  ? 'border-[#2D4A3E]/35 bg-[#EEF4F0] text-[#2D4A3E]'
                  : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:text-[#242422]'
              }`}
            >
              {showLightingPreview ? (
                <Eye className="h-3 w-3" />
              ) : (
                <EyeOff className="h-3 w-3" />
              )}
              <span>{showLightingPreview ? '白平衡預覽' : '原圖色彩'}</span>
            </button>
          )}

          {hasCustomLayout && (
            <button
              type="button"
              onClick={onResetAllTransforms}
              className="inline-flex items-center gap-1 rounded-full border border-[#E8E5DE] bg-[#F8F7F4] px-2 py-0.5 text-[11px] font-medium text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>重設排版</span>
            </button>
          )}
        </div>
      </div>

      {/* Responsive Aspect-Ratio Mannequin Canvas */}
      <div
        ref={stageRef}
        className="relative mx-auto aspect-[340/420] w-full max-w-[330px] max-h-[52dvh] overflow-hidden rounded-2xl border border-[#E8E5DE] bg-[#F8F7F4] lg:max-h-[420px]"
        style={{ contain: 'layout paint' }}
      >
        {/* Subtle Reference Grid Dots */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage: 'radial-gradient(#D5D0C5 0.8px, transparent 0.8px)',
            backgroundSize: '18px 18px',
          }}
        />

        <MannequinSilhouette />

        {/* Garment Layer Container (optional live CSS white-balance preview) */}
        <div
          className="absolute inset-0"
          style={lightingCssFilter ? { filter: lightingCssFilter } : undefined}
        >
          {orderedActiveLayers.map((cat) => {
            const sel = resolvedSelection[cat];
            const isFilteredByWash =
              sel.item === null && allItemsByCategory[cat].length > 0 && excludeWash;
            return (
              <MannequinLayerItem
                key={cat}
                category={cat}
                item={sel.item}
                fullImageOverride={sel.item ? fullImageOverrides[sel.item.id] : undefined}
                isFocused={focusedLayer === cat}
                isLocked={lockedLayers[cat]}
                isFilteredByWash={isFilteredByWash}
                transform={layerTransforms[cat]}
                stageSize={stageSize}
                registerElement={registerElement}
                onFocus={onFocusLayer}
                onCommitTransform={onCommitTransform}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
});
