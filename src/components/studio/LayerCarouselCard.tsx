import { memo, useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Droplets,
  Lock,
  Plus,
  Unlock,
} from 'lucide-react';
import {
  CATEGORY_LABEL_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
} from '../../constants/wardrobe';
import type { ClothingCategory, ClothingItem } from '../../types/wardrobe';
import { LOCAL_COLOR_BORDER_MAP, getDisplayImageUrl } from './constants';

export interface LayerCarouselCardProps {
  category: ClothingCategory;
  item: ClothingItem | null;
  currentIndex: number;
  totalCount: number;
  totalInCategory: number;
  excludeWash: boolean;
  isLocked: boolean;
  isFocused: boolean;
  onFocus: (cat: ClothingCategory) => void;
  onStep: (cat: ClothingCategory, delta: -1 | 1) => void;
  onToggleLock: (cat: ClothingCategory) => void;
  onDisableWashFilter: () => void;
  onGoToCloset: () => void;
}

export const LayerCarouselCard = memo(function LayerCarouselCard({
  category,
  item,
  currentIndex,
  totalCount,
  totalInCategory,
  excludeWash,
  isLocked,
  isFocused,
  onFocus,
  onStep,
  onToggleLock,
  onDisableWashFilter,
  onGoToCloset,
}: LayerCarouselCardProps) {
  const categoryLabel = CATEGORY_LABEL_MAP[category];
  const [imgError, setImgError] = useState(false);

  const imgSrc = item ? getDisplayImageUrl(item) : '';

  useEffect(() => {
    setImgError(false);
  }, [imgSrc]);

  // 統一 Pointer Events 滑動（支援觸控 / 滑鼠 / 觸控筆，含對角線防誤觸與邊緣保護）
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startedAt: number;
  } | null>(null);

  const handlePointerDown = (e: PointerEvent<HTMLElement>) => {
    onFocus(category);
    if (totalCount <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest('button')) return;

    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    if (e.clientX < 24 || e.clientX > vw - 24) {
      swipeRef.current = null;
      return;
    }
    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startedAt: performance.now(),
    };
  };

  const handlePointerUp = (e: PointerEvent<HTMLElement>) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.pointerId !== e.pointerId || totalCount <= 1) return;

    const dx = e.clientX - start.startX;
    const dy = e.clientY - start.startY;
    const elapsed = Math.max(1, performance.now() - start.startedAt);
    const velocity = Math.abs(dx) / elapsed;

    const passedDistance = Math.abs(dx) > 40;
    const passedQuickFlick = Math.abs(dx) > 26 && velocity > 0.35;
    if ((passedDistance || passedQuickFlick) && Math.abs(dx) > Math.abs(dy) * 1.35) {
      onStep(category, dx < 0 ? 1 : -1);
    }
  };

  const handlePointerCancel = () => {
    swipeRef.current = null;
  };

  const hasMultiple = totalCount > 1;
  const allFilteredByWash = totalCount === 0 && totalInCategory > 0 && excludeWash;

  return (
    <section
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      style={{ touchAction: 'pan-y' }}
      className={`rounded-2xl border bg-[#FFFFFF] p-3.5 transition-colors sm:p-4 ${
        isLocked
          ? 'border-[#2D4A3E] ring-1 ring-[#2D4A3E]/15'
          : isFocused
            ? 'border-[#2D4A3E]/45'
            : 'border-[#E8E5DE]'
      }`}
      aria-label={`${categoryLabel}穿搭層級`}
    >
      {/* Header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-md bg-[#EAE6DF] px-2 py-0.5 text-xs font-medium text-[#242422]">
            {categoryLabel}
          </span>
          {isLocked && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#2D4A3E]/10 px-2 py-0.5 text-[11px] font-medium text-[#2D4A3E]">
              <Lock className="h-3 w-3" />
              已鎖定
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-medium tabular-nums text-[#75726A]">
            {totalCount > 0 ? `${currentIndex + 1} / ${totalCount}` : '0 / 0'}
          </span>

          <button
            type="button"
            onClick={() => onToggleLock(category)}
            aria-label={isLocked ? `解鎖${categoryLabel}` : `鎖定${categoryLabel}`}
            aria-pressed={isLocked}
            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              isLocked
                ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white hover:bg-[#233B31]'
                : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
            }`}
          >
            {isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            <span>{isLocked ? '鎖定中' : '鎖定'}</span>
          </button>
        </div>
      </div>

      {/* Stage */}
      {item ? (
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => onStep(category, -1)}
            disabled={!hasMultiple}
            aria-label={`上一件${categoryLabel}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 sm:h-11 sm:w-11"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="mx-auto flex h-36 w-full max-w-[260px] items-center justify-center overflow-hidden rounded-xl border border-[#E8E5DE]/80 bg-[#F8F7F4] p-2 sm:h-40">
              {imgSrc && !imgError ? (
                <img
                  src={imgSrc}
                  alt={item.name}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                  onError={() => setImgError(true)}
                  className="h-full w-full select-none object-contain"
                />
              ) : (
                <span className="text-xs text-[#75726A]">無單品照片</span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: COLOR_HEX_MAP[item.color],
                    borderColor: LOCAL_COLOR_BORDER_MAP[item.color],
                  }}
                  title={COLOR_LABEL_MAP[item.color]}
                />
                <span className="truncate text-sm font-medium text-[#242422]">
                  {item.name}
                </span>
                <span className="shrink-0 text-xs text-[#75726A]">
                  {COLOR_LABEL_MAP[item.color]}
                </span>
              </div>

              {item.needsWash && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#C27D38]/30 bg-[#FDF5EC] px-2 py-0.5 text-[11px] font-medium text-[#C27D38]">
                  <Droplets className="h-3 w-3" />
                  待洗
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onStep(category, 1)}
            disabled={!hasMultiple}
            aria-label={`下一件${categoryLabel}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 sm:h-11 sm:w-11"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E8E5DE] bg-[#F8F7F4] px-4 py-5 text-center">
          <p className="text-sm font-medium text-[#242422]">
            {allFilteredByWash
              ? `「${categoryLabel}」目前皆標記為待洗`
              : `衣櫃裡還沒有「${categoryLabel}」單品`}
          </p>
          <p className="mt-1 text-xs text-[#75726A]">
            {allFilteredByWash
              ? `此分類共有 ${totalInCategory} 件衣物，因開啟「排除待洗」而暫時隱藏。`
              : '新增幾件單品後，就能在這裡左右滑動試穿搭配。'}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {allFilteredByWash && (
              <button
                type="button"
                onClick={onDisableWashFilter}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31]"
              >
                <Droplets className="h-3.5 w-3.5" />
                <span>關閉「排除待洗」</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToCloset}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                allFilteredByWash
                  ? 'border border-[#E8E5DE] bg-[#FFFFFF] text-[#242422] hover:bg-[#EAE6DF]'
                  : 'bg-[#2D4A3E] text-white hover:bg-[#233B31]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>前往衣櫃新增</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
});
