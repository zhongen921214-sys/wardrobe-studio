import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Droplets,
  Lock,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
  Unlock,
  User,
  List,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABEL_MAP,
  COLORS,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
} from '../constants/wardrobe';
import type { SaveOutfitInput } from '../hooks/useWardrobe';
import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  OutfitSlots,
  SavedOutfit,
} from '../types/wardrobe';

export interface OutfitStudioViewProps {
  items: ClothingItem[];
  outfits: SavedOutfit[];
  onSaveOutfit: (input: SaveOutfitInput) => Promise<SavedOutfit>;
  onDeleteOutfit: (id: string) => Promise<void>;
  onGoToCloset: () => void;
  onLoadDemo?: () => Promise<unknown>;
}

const LAYER_ORDER: ClothingCategory[] = [
  'outerwear',
  'top',
  'bottom',
  'shoes',
  'accessory',
];

const SLOT_KEY_MAP: Record<ClothingCategory, keyof OutfitSlots> = {
  outerwear: 'outerwearId',
  top: 'topId',
  bottom: 'bottomId',
  shoes: 'shoesId',
  accessory: 'accessoryId',
};

type StudioViewMode = 'mannequin' | 'carousel';

const DEFAULT_LAYER_SCALE: Record<ClothingCategory, number> = {
  outerwear: 100,
  top: 100,
  bottom: 100,
  shoes: 100,
  accessory: 100,
};

const INITIAL_ACTIVE_LAYERS: Record<ClothingCategory, boolean> = {
  outerwear: false,
  top: true,
  bottom: true,
  shoes: false,
  accessory: false,
};

const INITIAL_LOCKED_LAYERS: Record<ClothingCategory, boolean> = {
  outerwear: false,
  top: false,
  bottom: false,
  shoes: false,
  accessory: false,
};

const COLOR_BORDER_MAP: Record<ClothingColor, string> = COLORS.reduce(
  (acc, c) => {
    acc[c.value] = c.borderHex ?? 'rgba(36, 36, 34, 0.14)';
    return acc;
  },
  {} as Record<ClothingColor, string>
);

interface StatusNotice {
  type: 'info' | 'success' | 'warning';
  text: string;
}

interface LayerCarouselCardProps {
  category: ClothingCategory;
  item: ClothingItem | null;
  currentIndex: number;
  totalCount: number;
  totalInCategory: number;
  excludeWash: boolean;
  isLocked: boolean;
  isWardrobeEmpty: boolean;
  isLoadingDemo: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleLock: () => void;
  onDisableWashFilter: () => void;
  onGoToCloset: () => void;
  onLoadDemo?: () => void;
}

function LayerCarouselCard({
  category,
  item,
  currentIndex,
  totalCount,
  totalInCategory,
  excludeWash,
  isLocked,
  isWardrobeEmpty,
  isLoadingDemo,
  onPrev,
  onNext,
  onToggleLock,
  onDisableWashFilter,
  onGoToCloset,
  onLoadDemo,
}: LayerCarouselCardProps) {
  const categoryLabel = CATEGORY_LABEL_MAP[category];
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1 || totalCount <= 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 390;
    // Ignore edge touches so iOS Safari edge-back/forward gestures are never hijacked
    if (touch.clientX < 24 || touch.clientX > viewportWidth - 24) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(e: TouchEvent<HTMLDivElement>) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length === 0 || totalCount <= 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        onNext();
      } else {
        onPrev();
      }
    }
  }

  const hasMultiple = totalCount > 1;
  const allFilteredByWash = totalCount === 0 && totalInCategory > 0 && excludeWash;

  return (
    <section
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        touchStartRef.current = null;
      }}
      style={{ touchAction: 'pan-y' }}
      className={`rounded-2xl border bg-[#FFFFFF] p-3.5 transition-colors sm:p-4 ${
        isLocked
          ? 'border-[#2D4A3E] ring-1 ring-[#2D4A3E]/15'
          : 'border-[#E8E5DE]'
      }`}
      aria-label={`${categoryLabel}穿搭層級`}
    >
      {/* Card Header: Category + Lock + Index */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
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
            onClick={onToggleLock}
            aria-label={isLocked ? `解鎖${categoryLabel}` : `鎖定${categoryLabel}`}
            aria-pressed={isLocked}
            title={isLocked ? '點擊解鎖，抽籤時會跟著更換' : '鎖定這件，抽籤時保持不變'}
            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              isLocked
                ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white hover:bg-[#233B31]'
                : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
            }`}
          >
            {isLocked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            <span>{isLocked ? '鎖定中' : '鎖定'}</span>
          </button>
        </div>
      </div>

      {/* Main Carousel Stage */}
      {item ? (
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onPrev}
            disabled={!hasMultiple}
            aria-label={`上一件${categoryLabel}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="mx-auto flex h-40 w-full max-w-[260px] items-center justify-center overflow-hidden rounded-xl border border-[#E8E5DE]/80 bg-[#F8F7F4] p-2 sm:h-44">
              {item.imageDataUrl ? (
                <img
                  src={item.imageDataUrl}
                  alt={item.name}
                  draggable={false}
                  className="h-full w-full select-none object-contain"
                />
              ) : (
                <span className="text-xs text-[#75726A]">無單品照片</span>
              )}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: COLOR_HEX_MAP[item.color],
                    borderColor: COLOR_BORDER_MAP[item.color],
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
            onClick={onNext}
            disabled={!hasMultiple}
            aria-label={`下一件${categoryLabel}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] transition-colors hover:bg-[#EAE6DF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E8E5DE] bg-[#F8F7F4] px-4 py-6 text-center">
          <p className="text-sm font-medium text-[#242422]">
            {allFilteredByWash
              ? `「${categoryLabel}」目前皆標記為待洗`
              : `衣櫃裡還沒有「${categoryLabel}」單品`}
          </p>
          <p className="mt-1 text-xs text-[#75726A]">
            {allFilteredByWash
              ? `此分類共有 ${totalInCategory} 件衣物，因為開啟了「排除待洗」而暫時隱藏。`
              : '新增幾件單品後，就能在這裡左右滑動試穿搭配。'}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            {allFilteredByWash ? (
              <>
                <button
                  type="button"
                  onClick={onDisableWashFilter}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31]"
                >
                  <Droplets className="h-3.5 w-3.5" />
                  <span>關閉「排除待洗」</span>
                </button>
                <button
                  type="button"
                  onClick={onGoToCloset}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>前往衣櫃新增</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onGoToCloset}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>前往衣櫃新增</span>
                </button>
                {isWardrobeEmpty && onLoadDemo && (
                  <button
                    type="button"
                    disabled={isLoadingDemo}
                    onClick={onLoadDemo}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{isLoadingDemo ? '載入中...' : '載入示範衣櫃'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function OutfitStudioView({
  items,
  outfits,
  onSaveOutfit,
  onDeleteOutfit,
  onGoToCloset,
  onLoadDemo,
}: OutfitStudioViewProps) {
  const [viewMode, setViewMode] = useState<StudioViewMode>('mannequin');
  const [focusedLayer, setFocusedLayer] = useState<ClothingCategory>('top');
  const [layerScales, setLayerScales] = useState<Record<ClothingCategory, number>>(
    DEFAULT_LAYER_SCALE
  );

  const [activeLayers, setActiveLayers] = useState<Record<ClothingCategory, boolean>>(
    INITIAL_ACTIVE_LAYERS
  );
  const [lockedLayers, setLockedLayers] = useState<Record<ClothingCategory, boolean>>(
    INITIAL_LOCKED_LAYERS
  );
  const [excludeWash, setExcludeWash] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<Partial<Record<ClothingCategory, string>>>(
    {}
  );

  const [isSavePromptOpen, setIsSavePromptOpen] = useState<boolean>(false);
  const [outfitNameInput, setOutfitNameInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
  const [isSavedExpanded, setIsSavedExpanded] = useState<boolean>(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isLoadingDemo, setIsLoadingDemo] = useState<boolean>(false);

  const studioTopRef = useRef<HTMLDivElement | null>(null);
  const saveInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => {
      setStatusNotice(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    if (isSavePromptOpen) {
      saveInputRef.current?.focus();
    }
  }, [isSavePromptOpen]);

  const itemById = useMemo(() => {
    const map = new Map<string, ClothingItem>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  const allItemsByCategory = useMemo(() => {
    const grouped: Record<ClothingCategory, ClothingItem[]> = {
      outerwear: [],
      top: [],
      bottom: [],
      shoes: [],
      accessory: [],
    };
    for (const item of items) {
      grouped[item.category].push(item);
    }
    return grouped;
  }, [items]);

  const availableItemsByCategory = useMemo(() => {
    const grouped: Record<ClothingCategory, ClothingItem[]> = {
      outerwear: [],
      top: [],
      bottom: [],
      shoes: [],
      accessory: [],
    };
    for (const cat of LAYER_ORDER) {
      const list = allItemsByCategory[cat];
      grouped[cat] = excludeWash ? list.filter((it) => !it.needsWash) : list;
    }
    return grouped;
  }, [allItemsByCategory, excludeWash]);

  const orderedActiveLayers = useMemo(
    () => LAYER_ORDER.filter((cat) => activeLayers[cat]),
    [activeLayers]
  );

  const resolvedSelection = useMemo(() => {
    const result = {} as Record<
      ClothingCategory,
      { item: ClothingItem | null; index: number; total: number }
    >;
    for (const cat of LAYER_ORDER) {
      const pool = availableItemsByCategory[cat];
      if (pool.length === 0) {
        result[cat] = { item: null, index: -1, total: 0 };
        continue;
      }
      const preferredId = selectedIds[cat];
      const foundIdx = preferredId ? pool.findIndex((it) => it.id === preferredId) : -1;
      const idx = foundIdx >= 0 ? foundIdx : 0;
      result[cat] = { item: pool[idx], index: idx, total: pool.length };
    }
    return result;
  }, [availableItemsByCategory, selectedIds]);

  const activeSelectedCount = useMemo(
    () => orderedActiveLayers.filter((cat) => resolvedSelection[cat].item !== null).length,
    [orderedActiveLayers, resolvedSelection]
  );

  function handleToggleLayer(cat: ClothingCategory) {
    if (activeLayers[cat] && orderedActiveLayers.length <= 1) {
      setStatusNotice({
        type: 'info',
        text: '至少需保留一個穿搭層級，才能組合穿搭喔。',
      });
      return;
    }
    const willBeActive = !activeLayers[cat];
    setActiveLayers((prev) => ({
      ...prev,
      [cat]: willBeActive,
    }));
    if (willBeActive) {
      setFocusedLayer(cat);
    } else if (focusedLayer === cat) {
      const remaining = orderedActiveLayers.filter((l) => l !== cat);
      if (remaining.length > 0) setFocusedLayer(remaining[0]);
    }
  }

  function handleStep(cat: ClothingCategory, delta: -1 | 1) {
    const pool = availableItemsByCategory[cat];
    if (pool.length <= 1) return;
    const currentIdx = Math.max(0, resolvedSelection[cat].index);
    const nextIdx = (currentIdx + delta + pool.length) % pool.length;
    setSelectedIds((prev) => ({
      ...prev,
      [cat]: pool[nextIdx].id,
    }));
  }

  function handleToggleLock(cat: ClothingCategory) {
    setLockedLayers((prev) => ({
      ...prev,
      [cat]: !prev[cat],
    }));
  }

  function handleRandomize() {
    const unlockedActive = orderedActiveLayers.filter((cat) => !lockedLayers[cat]);
    if (unlockedActive.length === 0) {
      setStatusNotice({
        type: 'info',
        text: '目前啟用的層級都已鎖定，請先解鎖任一層級再抽籤。',
      });
      return;
    }

    const nextIds: Partial<Record<ClothingCategory, string>> = {};
    let changedAny = false;

    for (const cat of unlockedActive) {
      const pool = availableItemsByCategory[cat];
      if (pool.length === 0) continue;

      if (pool.length === 1) {
        nextIds[cat] = pool[0].id;
        changedAny = true;
        continue;
      }

      const currentId = resolvedSelection[cat].item?.id;
      const candidates = currentId ? pool.filter((it) => it.id !== currentId) : pool;
      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      nextIds[cat] = picked.id;
      changedAny = true;
    }

    if (!changedAny) {
      setStatusNotice({
        type: 'warning',
        text: '目前可抽籤的層級還沒有符合條件的單品。',
      });
      return;
    }

    setSelectedIds((prev) => ({
      ...prev,
      ...nextIds,
    }));
  }

  function handleOpenSavePrompt() {
    if (activeSelectedCount === 0) {
      setStatusNotice({
        type: 'warning',
        text: '目前沒有已選取的單品，請先新增衣物或關閉「排除待洗」。',
      });
      return;
    }
    setSaveError(null);
    setIsSavePromptOpen((prev) => !prev);
  }

  async function handleConfirmSave(e: React.FormEvent) {
    e.preventDefault();
    if (activeSelectedCount === 0 || isSaving) return;

    const slots: OutfitSlots = {};
    for (const cat of orderedActiveLayers) {
      const selectedItem = resolvedSelection[cat].item;
      if (selectedItem) {
        slots[SLOT_KEY_MAP[cat]] = selectedItem.id;
      }
    }

    const defaultName = `每日穿搭 #${outfits.length + 1}`;
    const finalName = outfitNameInput.trim() || defaultName;

    setIsSaving(true);
    setSaveError(null);
    try {
      await onSaveOutfit({ name: finalName, slots });
      setOutfitNameInput('');
      setIsSavePromptOpen(false);
      setIsSavedExpanded(true);
      setStatusNotice({
        type: 'success',
        text: `已收藏「${finalName}」到已收藏穿搭。`,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '儲存穿搭失敗，請稍後再試。');
    } finally {
      setIsSaving(false);
    }
  }

  function handleApplyOutfit(outfit: SavedOutfit) {
    const nextActive: Record<ClothingCategory, boolean> = {
      outerwear: false,
      top: false,
      bottom: false,
      shoes: false,
      accessory: false,
    };
    const nextSelected: Partial<Record<ClothingCategory, string>> = {};

    let validCount = 0;
    let missingCount = 0;
    let hasWashItem = false;

    for (const cat of LAYER_ORDER) {
      const slotId = outfit.slots[SLOT_KEY_MAP[cat]];
      if (!slotId) continue;

      const found = itemById.get(slotId);
      if (found) {
        nextActive[cat] = true;
        nextSelected[cat] = found.id;
        validCount += 1;
        if (found.needsWash) {
          hasWashItem = true;
        }
      } else {
        missingCount += 1;
      }
    }

    if (validCount === 0) {
      setStatusNotice({
        type: 'warning',
        text: `「${outfit.name}」的單品都已不在衣櫃中，無法套用。`,
      });
      return;
    }

    let autoDisabledWash = false;
    if (hasWashItem && excludeWash) {
      setExcludeWash(false);
      autoDisabledWash = true;
    }

    setActiveLayers(nextActive);
    setLockedLayers(INITIAL_LOCKED_LAYERS);
    setSelectedIds((prev) => ({ ...prev, ...nextSelected }));

    if (autoDisabledWash && missingCount > 0) {
      setStatusNotice({
        type: 'info',
        text: `已套用「${outfit.name}」（含待洗衣物已自動關閉「排除待洗」，另有 ${missingCount} 件已不在衣櫃）。`,
      });
    } else if (autoDisabledWash) {
      setStatusNotice({
        type: 'info',
        text: `已套用「${outfit.name}」（此穿搭含待洗衣物，已自動關閉「排除待洗」）。`,
      });
    } else if (missingCount > 0) {
      setStatusNotice({
        type: 'info',
        text: `已套用「${outfit.name}」（有 ${missingCount} 件原單品已不在衣櫃中）。`,
      });
    } else {
      setStatusNotice({
        type: 'success',
        text: `已套用「${outfit.name}」。`,
      });
    }

    studioTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleConfirmDeleteOutfit(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    try {
      await onDeleteOutfit(id);
      setConfirmDeleteId(null);
      setStatusNotice({
        type: 'info',
        text: '已刪除該套收藏穿搭。',
      });
    } catch (err) {
      setStatusNotice({
        type: 'warning',
        text: err instanceof Error ? err.message : '刪除穿搭失敗，請稍後再試。',
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleLoadDemoClick() {
    if (!onLoadDemo || isLoadingDemo) return;
    setIsLoadingDemo(true);
    try {
      await onLoadDemo();
      setStatusNotice({
        type: 'success',
        text: '已載入示範衣櫃，可以開始滑動試穿囉！',
      });
    } catch (err) {
      setStatusNotice({
        type: 'warning',
        text: err instanceof Error ? err.message : '載入示範衣櫃失敗。',
      });
    } finally {
      setIsLoadingDemo(false);
    }
  }

  const defaultOutfitNamePlaceholder = `每日穿搭 #${outfits.length + 1}`;

  return (
    <div ref={studioTopRef} className="mx-auto w-full max-w-2xl space-y-4 pb-6">
      {/* Layer Toggle Chips & Action Toolbar */}
      <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 sm:p-4">
        {/* Layer Controls */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[#75726A]">顯示穿搭層級</span>
            <span className="text-[11px] text-[#75726A]">
              已啟用 {orderedActiveLayers.length} / {LAYER_ORDER.length} 層
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LAYER_ORDER.map((cat) => {
              const isActive = activeLayers[cat];
              const count = availableItemsByCategory[cat].length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleToggleLayer(cat)}
                  aria-pressed={isActive}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                      : 'border-[#E8E5DE] bg-[#EAE6DF]/70 text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
                  }`}
                >
                  <span>{CATEGORY_LABEL_MAP[cat]}</span>
                  <span
                    className={`text-[11px] tabular-nums ${
                      isActive ? 'text-white/80' : 'text-[#75726A]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#E8E5DE] pt-3.5">
          {/* View mode switcher */}
          <div className="inline-flex rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('mannequin')}
              aria-pressed={viewMode === 'mannequin'}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'mannequin'
                  ? 'bg-[#2D4A3E] text-white'
                  : 'text-[#75726A] hover:text-[#242422]'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>人台預覽</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('carousel')}
              aria-pressed={viewMode === 'carousel'}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'carousel'
                  ? 'bg-[#2D4A3E] text-white'
                  : 'text-[#75726A] hover:text-[#242422]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>滑動清單</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setExcludeWash((prev) => !prev)}
            aria-pressed={excludeWash}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
              excludeWash
                ? 'border-[#2D4A3E]/35 bg-[#2D4A3E]/10 text-[#2D4A3E]'
                : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
            }`}
          >
            <Droplets className="h-3.5 w-3.5" />
            <span>排除待洗</span>
            <span
              className={`ml-0.5 rounded px-1 py-0.2 text-[10px] ${
                excludeWash ? 'bg-[#2D4A3E] text-white' : 'bg-[#EAE6DF] text-[#75726A]'
              }`}
            >
              {excludeWash ? '開' : '關'}
            </span>
          </button>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRandomize}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31] active:scale-[0.98]"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>隨機抽籤</span>
            </button>

            <button
              type="button"
              onClick={handleOpenSavePrompt}
              aria-expanded={isSavePromptOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                isSavePromptOpen
                  ? 'border-[#2D4A3E] bg-[#EAE6DF] text-[#2D4A3E]'
                  : 'border-[#E8E5DE] bg-[#FFFFFF] text-[#242422] hover:bg-[#EAE6DF]/70'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>收藏這套</span>
            </button>
          </div>
        </div>

        {/* Inline Save Outfit Prompt */}
        {isSavePromptOpen && (
          <form
            onSubmit={(e) => void handleConfirmSave(e)}
            className="mt-3 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="studio-save-outfit-name"
                className="text-xs font-medium text-[#242422]"
              >
                為這套穿搭取個名字（可留空自動命名）
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsSavePromptOpen(false);
                  setSaveError(null);
                }}
                aria-label="關閉收藏命名欄"
                className="rounded-md p-1 text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                ref={saveInputRef}
                id="studio-save-outfit-name"
                type="text"
                value={outfitNameInput}
                onChange={(e) => setOutfitNameInput(e.target.value)}
                placeholder={defaultOutfitNamePlaceholder}
                maxLength={40}
                className="flex-1 rounded-xl border border-[#E8E5DE] bg-[#FFFFFF] px-3 py-2 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{isSaving ? '儲存中...' : '確認收藏'}</span>
              </button>
            </div>

            {saveError && (
              <p className="mt-2 text-xs text-[#A6443E]" role="alert">
                {saveError}
              </p>
            )}
          </form>
        )}

        {/* Friendly Status / Feedback Notice */}
        {statusNotice && (
          <div
            role="status"
            className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              statusNotice.type === 'success'
                ? 'border-[#2D4A3E]/25 bg-[#EEF4F0] text-[#2D4A3E]'
                : statusNotice.type === 'warning'
                  ? 'border-[#C27D38]/30 bg-[#FDF5EC] text-[#8F5922]'
                  : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#242422]'
            }`}
          >
            <span>{statusNotice.text}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="關閉提示"
              className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Studio Stage: Mannequin Preview vs Carousel List */}
      {viewMode === 'mannequin' ? (
        <section
          aria-label="人台穿搭預覽"
          className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 sm:p-4 space-y-3"
        >
          {/* Minimalist MUJI Mannequin Stage */}
          <div className="relative mx-auto h-[420px] w-full max-w-[340px] overflow-hidden rounded-2xl border border-[#E8E5DE] bg-[#F8F7F4]">
            {/* Subtle Silhouette SVG */}
            <svg
              viewBox="0 0 240 420"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full text-[#E5E0D6]"
            >
              {/* Head */}
              <circle cx="120" cy="40" r="22" fill="currentColor" />
              {/* Neck */}
              <rect x="111" y="60" width="18" height="18" rx="6" fill="currentColor" />
              {/* Torso & Shoulders */}
              <path
                d="M72 90 Q120 74 168 90 L186 168 Q188 176 180 178 Q172 180 168 170 L158 122 L152 214 L88 214 L82 122 L72 170 Q68 180 60 178 Q52 176 54 168 Z"
                fill="currentColor"
              />
              {/* Legs */}
              <path
                d="M88 212 L152 212 L150 362 Q150 370 140 370 L132 370 Q124 370 124 362 L122 252 L118 252 L116 362 Q116 370 108 370 L100 370 Q90 370 90 362 Z"
                fill="currentColor"
              />
              {/* Feet base */}
              <ellipse cx="103" cy="382" rx="18" ry="6" fill="currentColor" opacity="0.65" />
              <ellipse cx="137" cy="382" rx="18" ry="6" fill="currentColor" opacity="0.65" />
            </svg>

            {/* Layered Garment Slots */}
            {orderedActiveLayers.map((cat) => {
              const sel = resolvedSelection[cat];
              const isFocused = focusedLayer === cat;
              const scale = layerScales[cat] / 100;

              let posClass = '';
              if (cat === 'top') {
                posClass = 'left-1/2 top-[72px] w-[166px] h-[150px] -translate-x-1/2 z-20';
              } else if (cat === 'outerwear') {
                posClass = 'right-[12px] top-[76px] w-[124px] h-[142px] z-30';
              } else if (cat === 'bottom') {
                posClass = 'left-1/2 top-[198px] w-[158px] h-[160px] -translate-x-1/2 z-10';
              } else if (cat === 'shoes') {
                posClass = 'left-1/2 bottom-[14px] w-[132px] h-[68px] -translate-x-1/2 z-30';
              } else {
                posClass = 'left-[12px] top-[148px] w-[86px] h-[86px] z-30';
              }

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFocusedLayer(cat)}
                  aria-label={`調整${CATEGORY_LABEL_MAP[cat]}`}
                  style={{ transform: `scale(${scale})` }}
                  className={`absolute flex items-center justify-center rounded-xl transition-all ${posClass} ${
                    isFocused
                      ? 'ring-2 ring-[#2D4A3E]/50 bg-white/45'
                      : 'hover:ring-1 hover:ring-[#2D4A3E]/25'
                  }`}
                >
                  {sel.item ? (
                    <img
                      src={sel.item.imageDataUrl}
                      alt={sel.item.name}
                      draggable={false}
                      className="h-full w-full select-none object-contain drop-shadow-sm"
                    />
                  ) : (
                    <span className="rounded-lg border border-dashed border-[#CFCAC0] bg-white/80 px-2 py-1 text-[10px] text-[#75726A]">
                      {CATEGORY_LABEL_MAP[cat]}空
                    </span>
                  )}
                  <span
                    className={`pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      isFocused
                        ? 'bg-[#2D4A3E] text-white'
                        : 'bg-white/90 text-[#75726A] border border-[#E8E5DE]'
                    }`}
                  >
                    {CATEGORY_LABEL_MAP[cat]}
                    {lockedLayers[cat] ? '・鎖' : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Layer Quick Controls below Mannequin */}
          {(() => {
            const activeCat = activeLayers[focusedLayer]
              ? focusedLayer
              : orderedActiveLayers[0];
            const sel = resolvedSelection[activeCat];
            const isLocked = lockedLayers[activeCat];
            return (
              <div className="rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {orderedActiveLayers.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setFocusedLayer(cat)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          activeCat === cat
                            ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                            : 'border-[#E8E5DE] bg-white text-[#75726A] hover:text-[#242422]'
                        }`}
                      >
                        {CATEGORY_LABEL_MAP[cat]}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleLock(activeCat)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      isLocked
                        ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                        : 'border-[#E8E5DE] bg-white text-[#75726A]'
                    }`}
                  >
                    {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    <span>{isLocked ? '已鎖定' : '鎖定'}</span>
                  </button>
                </div>

                {/* Prev / Name / Next */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sel.total <= 1}
                    onClick={() => handleStep(activeCat, -1)}
                    aria-label={`上一件${CATEGORY_LABEL_MAP[activeCat]}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-white text-[#242422] hover:bg-[#EAE6DF] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>

                  <div className="min-w-0 flex-1 text-center">
                    {sel.item ? (
                      <>
                        <div className="truncate text-xs font-semibold text-[#242422]">
                          {sel.item.name}
                        </div>
                        <div className="text-[11px] text-[#75726A]">
                          {sel.index + 1} / {sel.total}・{COLOR_LABEL_MAP[sel.item.color]}
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={onGoToCloset}
                        className="text-xs font-medium text-[#2D4A3E] underline underline-offset-2"
                      >
                        此分類暫無可穿單品，前往衣櫃新增
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={sel.total <= 1}
                    onClick={() => handleStep(activeCat, 1)}
                    aria-label={`下一件${CATEGORY_LABEL_MAP[activeCat]}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE] bg-white text-[#242422] hover:bg-[#EAE6DF] disabled:opacity-35"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>

                {/* Fine-tune scale slider for matching photo distances */}
                <div className="flex items-center gap-2.5 pt-0.5 text-[11px] text-[#75726A]">
                  <span className="shrink-0">縮放比例</span>
                  <input
                    type="range"
                    min={75}
                    max={125}
                    step={5}
                    value={layerScales[activeCat]}
                    onChange={(e) =>
                      setLayerScales((prev) => ({
                        ...prev,
                        [activeCat]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#2D4A3E]"
                  />
                  <span className="w-9 shrink-0 text-right tabular-nums">
                    {layerScales[activeCat]}%
                  </span>
                </div>
              </div>
            );
          })()}

          {items.length === 0 && onLoadDemo && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={isLoadingDemo}
                onClick={() => void handleLoadDemoClick()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-3.5 py-2 text-xs font-medium text-[#2D4A3E] hover:bg-[#EAE6DF]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isLoadingDemo ? '載入中...' : '載入示範衣櫃試試看'}</span>
              </button>
            </div>
          )}
        </section>
      ) : (
        /* Active Layer Carousels */
        <div className="space-y-3">
          {orderedActiveLayers.map((cat) => {
            const selection = resolvedSelection[cat];
            return (
              <LayerCarouselCard
                key={cat}
                category={cat}
                item={selection.item}
                currentIndex={selection.index}
                totalCount={selection.total}
                totalInCategory={allItemsByCategory[cat].length}
                excludeWash={excludeWash}
                isLocked={lockedLayers[cat]}
                isWardrobeEmpty={items.length === 0}
                isLoadingDemo={isLoadingDemo}
                onPrev={() => handleStep(cat, -1)}
                onNext={() => handleStep(cat, 1)}
                onToggleLock={() => handleToggleLock(cat)}
                onDisableWashFilter={() => setExcludeWash(false)}
                onGoToCloset={onGoToCloset}
                onLoadDemo={onLoadDemo ? () => void handleLoadDemoClick() : undefined}
              />
            );
          })}
        </div>
      )}

      {/* Saved Outfits Section */}
      <section className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF]">
        <button
          type="button"
          onClick={() => setIsSavedExpanded((prev) => !prev)}
          aria-expanded={isSavedExpanded}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left"
        >
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[#2D4A3E]" />
            <h2 className="text-sm font-semibold text-[#242422]">已收藏穿搭</h2>
            <span className="rounded-full bg-[#EAE6DF] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#75726A]">
              {outfits.length}
            </span>
          </div>
          <span className="text-[#75726A]">
            {isSavedExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
        </button>

        {isSavedExpanded && (
          <div className="border-t border-[#E8E5DE] p-3.5 sm:p-4">
            {outfits.length === 0 ? (
              <div className="rounded-xl bg-[#F8F7F4] px-4 py-6 text-center">
                <p className="text-sm font-medium text-[#242422]">還沒有收藏任何穿搭</p>
                <p className="mt-1 text-xs text-[#75726A]">
                  在上方搭配出喜歡的組合後，點擊「收藏這套」就能隨時叫出來試穿。
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {outfits.map((outfit) => {
                  const slotEntries = LAYER_ORDER.map((cat) => {
                    const id = outfit.slots[SLOT_KEY_MAP[cat]];
                    if (!id) return null;
                    return {
                      cat,
                      id,
                      item: itemById.get(id) ?? null,
                    };
                  }).filter(
                    (
                      entry
                    ): entry is { cat: ClothingCategory; id: string; item: ClothingItem | null } =>
                      entry !== null
                  );

                  const isConfirming = confirmDeleteId === outfit.id;
                  const isDeleting = deletingId === outfit.id;
                  const hasValidItem = slotEntries.some((e) => e.item !== null);

                  return (
                    <article
                      key={outfit.id}
                      className="rounded-xl border border-[#E8E5DE] bg-[#F8F7F4]/60 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-medium text-[#242422]">
                            {outfit.name}
                          </h3>
                          {outfit.isDemo && (
                            <span className="inline-flex shrink-0 items-center rounded-md bg-[#EAE6DF] px-1.5 py-0.5 text-[10px] font-medium text-[#75726A]">
                              示範
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!hasValidItem}
                            onClick={() => handleApplyOutfit(outfit)}
                            className="rounded-lg bg-[#2D4A3E] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            套用試穿
                          </button>

                          {!isConfirming && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(outfit.id)}
                              aria-label={`刪除穿搭「${outfit.name}」`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] text-[#75726A] transition-colors hover:border-[#A6443E]/40 hover:text-[#A6443E]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Mini Thumbnail Strip */}
                      {slotEntries.length > 0 ? (
                        <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                          {slotEntries.map(({ cat, id, item }) => (
                            <div
                              key={`${outfit.id}-${cat}-${id}`}
                              className="flex w-14 shrink-0 flex-col items-center"
                            >
                              <div className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1">
                                {item?.imageDataUrl ? (
                                  <img
                                    src={item.imageDataUrl}
                                    alt={item.name}
                                    className="h-full w-full object-contain"
                                  />
                                ) : (
                                  <span className="text-[10px] text-[#75726A]">已移除</span>
                                )}
                                {item?.needsWash && (
                                  <span
                                    title="待洗"
                                    className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#C27D38]"
                                  />
                                )}
                              </div>
                              <span className="mt-1 max-w-full truncate text-[10px] text-[#75726A]">
                                {item ? CATEGORY_LABEL_MAP[cat] : '缺單品'}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-[#75726A]">
                          這套穿搭目前沒有包含任何單品。
                        </p>
                      )}

                      {/* Inline Delete Confirmation */}
                      {isConfirming && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#A6443E]/25 bg-[#FDF5F4] px-3 py-2 text-xs">
                          <span className="font-medium text-[#A6443E]">
                            確定要刪除「{outfit.name}」嗎？
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleConfirmDeleteOutfit(outfit.id)}
                              className="rounded-md bg-[#A6443E] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#8E3833] disabled:opacity-50"
                            >
                              {isDeleting ? '刪除中...' : '確定刪除'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-[#E8E5DE] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
