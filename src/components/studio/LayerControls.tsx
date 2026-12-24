import { memo, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import {
  CATEGORY_LABEL_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
} from '../../constants/wardrobe';
import type {
  ClothingCategory,
  ClothingItem,
  OutfitLayerTransform,
} from '../../types/wardrobe';
import {
  LOCAL_COLOR_BORDER_MAP,
  MAX_LAYER_SCALE,
  MIN_LAYER_SCALE,
  isDefaultTransform,
} from './constants';
import type { ResolvedLayerSelection } from './useOutfitStudio';

export interface LayerControlsProps {
  orderedActiveLayers: ClothingCategory[];
  focusedLayer: ClothingCategory;
  selection: ResolvedLayerSelection;
  totalInCategory: number;
  excludeWash: boolean;
  isLocked: boolean;
  transform: OutfitLayerTransform;
  activeSelectedCount: number;
  isLoggingWear: boolean;
  onSelectLayer: (cat: ClothingCategory) => void;
  onStep: (cat: ClothingCategory, delta: -1 | 1) => void;
  onToggleLock: (cat: ClothingCategory) => void;
  onCycleZ: (cat: ClothingCategory) => void;
  onLiveScale: (cat: ClothingCategory, scale: number) => void;
  onCommitScale: (cat: ClothingCategory, scale: number) => void;
  onResetTransform: (cat: ClothingCategory) => void;
  onDisableWashFilter: () => void;
  onGoToCloset: () => void;
  onLogWear?: () => void;
}

export const LayerControls = memo(function LayerControls({
  orderedActiveLayers,
  focusedLayer,
  selection,
  totalInCategory,
  excludeWash,
  isLocked,
  transform,
  activeSelectedCount,
  isLoggingWear,
  onSelectLayer,
  onStep,
  onToggleLock,
  onCycleZ,
  onLiveScale,
  onCommitScale,
  onResetTransform,
  onDisableWashFilter,
  onGoToCloset,
  onLogWear,
}: LayerControlsProps) {
  const [draftScalePct, setDraftScalePct] = useState<number>(
    Math.round(transform.scale * 100)
  );
  const rafRef = useRef<number | null>(null);
  const latestScaleRef = useRef<number>(transform.scale);
  const isSlidingRef = useRef(false);

  // 非拖曳期間與外部狀態同步（如套用穿搭 / 重設 / 切換層級）
  useEffect(() => {
    if (!isSlidingRef.current) {
      setDraftScalePct(Math.round(transform.scale * 100));
      latestScaleRef.current = transform.scale;
    }
  }, [transform.scale, focusedLayer]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const allFilteredByWash =
    selection.item === null && totalInCategory > 0 && excludeWash;
  const label = CATEGORY_LABEL_MAP[focusedLayer];
  const hasCustom = !isDefaultTransform(focusedLayer, transform);

  const handleSliderInput = (nextPct: number) => {
    isSlidingRef.current = true;
    const scale = nextPct / 100;
    latestScaleRef.current = scale;
    setDraftScalePct(nextPct);
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        onLiveScale(focusedLayer, latestScaleRef.current);
      });
    }
  };

  const commitSlider = () => {
    if (!isSlidingRef.current) return;
    isSlidingRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    onCommitScale(focusedLayer, latestScaleRef.current);
  };

  return (
    <div className="space-y-2 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-2.5 sm:p-3">
      {/* Layer Switcher & Action Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {orderedActiveLayers.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectLayer(cat)}
              aria-pressed={focusedLayer === cat}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                focusedLayer === cat
                  ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                  : 'border-[#E8E5DE] bg-white text-[#75726A] hover:text-[#242422]'
              }`}
            >
              {CATEGORY_LABEL_MAP[cat]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCycleZ(focusedLayer)}
            title="切換這件衣物的上下圖層順序"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E8E5DE] bg-white px-2 py-1 text-xs font-medium text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
          >
            <Layers className="h-3 w-3" />
            <span>圖層</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleLock(focusedLayer)}
            aria-pressed={isLocked}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
              isLocked
                ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                : 'border-[#E8E5DE] bg-white text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
            }`}
          >
            {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            <span>{isLocked ? '已鎖定' : '鎖定'}</span>
          </button>
        </div>
      </div>

      {/* Prev / Item Info / Next */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={selection.total <= 1}
          onClick={() => onStep(focusedLayer, -1)}
          aria-label={`上一件${label}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-white text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronLeft className="h-4.5 w-4.5" />
        </button>

        <div className="min-w-0 flex-1 text-center">
          {selection.item ? (
            <ItemSummary item={selection.item} index={selection.index} total={selection.total} />
          ) : allFilteredByWash ? (
            <div className="flex flex-col items-center gap-1">
              <span className="text-[11px] text-[#8F5922]">
                「{label}」{totalInCategory} 件目前皆標記待洗
              </span>
              <button
                type="button"
                onClick={onDisableWashFilter}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2D4A3E] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#233B31]"
              >
                <Droplets className="h-3 w-3" />
                <span>關閉排除待洗</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onGoToCloset}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2D4A3E] underline underline-offset-2 hover:opacity-80"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增「{label}」單品</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={selection.total <= 1}
          onClick={() => onStep(focusedLayer, 1)}
          aria-label={`下一件${label}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-white text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronRight className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Smooth rAF Scale Slider + Reset + Quick Log Wear */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#75726A]">
        <div className="flex min-w-[140px] flex-1 items-center gap-2">
          <span className="shrink-0">縮放</span>
          <input
            type="range"
            min={Math.round(MIN_LAYER_SCALE * 100)}
            max={Math.round(MAX_LAYER_SCALE * 100)}
            step={2}
            value={draftScalePct}
            aria-label={`${label}縮放比例`}
            onChange={(e) => handleSliderInput(Number(e.target.value))}
            onPointerUp={commitSlider}
            onPointerCancel={commitSlider}
            onKeyUp={commitSlider}
            onBlur={commitSlider}
            className="w-full accent-[#2D4A3E]"
          />
          <span className="w-10 shrink-0 text-right font-medium tabular-nums">
            {draftScalePct}%
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {hasCustom && (
            <button
              type="button"
              onClick={() => onResetTransform(focusedLayer)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E8E5DE] bg-white px-2 py-1 text-[11px] font-medium text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>還原此層</span>
            </button>
          )}

          {onLogWear && activeSelectedCount > 0 && (
            <button
              type="button"
              disabled={isLoggingWear}
              onClick={onLogWear}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2D4A3E]/30 bg-[#EEF4F0] px-2.5 py-1 text-[11px] font-medium text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white disabled:opacity-50"
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>{isLoggingWear ? '記錄中...' : '今日穿這套'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

const ItemSummary = memo(function ItemSummary({
  item,
  index,
  total,
}: {
  item: ClothingItem;
  index: number;
  total: number;
}) {
  return (
    <>
      <div className="flex items-center justify-center gap-1.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full border"
          style={{
            backgroundColor: COLOR_HEX_MAP[item.color],
            borderColor: LOCAL_COLOR_BORDER_MAP[item.color],
          }}
        />
        <span className="truncate text-xs font-semibold text-[#242422]">{item.name}</span>
        {item.needsWash && (
          <span className="shrink-0 rounded bg-[#FDF5EC] px-1 py-0.5 text-[10px] font-medium text-[#C27D38]">
            待洗
          </span>
        )}
      </div>
      <div className="mt-0.5 text-[11px] tabular-nums text-[#75726A]">
        {index + 1} / {total}・{COLOR_LABEL_MAP[item.color]}
        {item.wearCount > 0 ? `・穿過 ${item.wearCount} 次` : ''}
      </div>
    </>
  );
});
