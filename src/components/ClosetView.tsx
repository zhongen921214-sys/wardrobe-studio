import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CircleHelp,
  EyeOff,
  Loader2,
  Plus,
  Search,
  ScanSearch,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  WashingMachine,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  COLOR_BORDER_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
  COLORS,
  SEASONS,
  buildItemSearchText,
} from '../constants/wardrobe';
import type { NewClothingItemInput, UpdateClothingItemPatch } from '../hooks/useWardrobe';
import type {
  ClosetExternalFilter,
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  Season,
} from '../types/wardrobe';
import { ItemDetailModal } from './ItemDetailModal';
import { ItemFormModal } from './ItemFormModal';
import { OutfitPhotoImportModal } from './OutfitPhotoImportModal';

export interface ClosetViewProps {
  items: ClothingItem[];
  itemById?: ReadonlyMap<string, ClothingItem>;
  needsWashCount?: number;
  isLoading: boolean;
  hasDemoData: boolean;
  onAddItem: (input: NewClothingItemInput) => Promise<ClothingItem>;
  onUpdateItem: (id: string, patch: UpdateClothingItemPatch) => Promise<ClothingItem | null>;
  onDeleteItem: (id: string) => Promise<void>;
  onToggleWash: (id: string) => Promise<void>;
  onDuplicateItem?: (id: string) => Promise<ClothingItem | null>;
  onWearInStudio?: (item: ClothingItem) => void;
  getItemFullImage?: (id: string) => Promise<string | null>;
  externalFilter?: ClosetExternalFilter | null;
  onConsumeExternalFilter?: () => void;
  onLoadDemo: () => Promise<unknown>;
  pendingAction?: 'add' | 'photo-import' | null;
  onConsumePendingAction?: () => void;
  onOpenOnboarding?: () => void;
}

type CategoryFilter = 'all' | ClothingCategory;
type ColorFilter = 'all' | ClothingColor;
type SeasonFilter = 'all' | Season;
type SortOption = NonNullable<ClosetExternalFilter['sortBy']>;

const INITIAL_RENDER_COUNT = 48;
const LOAD_MORE_STEP = 48;

const COLOR_SORT_ORDER = new Map<ClothingColor, number>(
  COLORS.map((c, idx) => [c.value, idx])
);

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'newest', label: '最新加入' },
  { value: 'oldest', label: '最早加入' },
  { value: 'wear-desc', label: '最常穿' },
  { value: 'wear-asc', label: '最少穿' },
  { value: 'wash-first', label: '待洗優先' },
  { value: 'color', label: '依色系' },
  { value: 'name', label: '依名稱' },
];

export interface ClosetFilterQuery {
  category: CategoryFilter;
  color: ColorFilter;
  season: SeasonFilter;
  search: string;
  hideNeedsWash: boolean;
  onlyNeedsWash: boolean;
  sortBy: SortOption;
}

export interface ClosetFilterResult {
  filteredItems: ClothingItem[];
  categoryCounts: Record<CategoryFilter, number>;
  totalNeedsWash: number;
  hiddenWashInCategory: number;
}

/**
 * 純函式單次掃描計算分類數量與篩選結果（無 DOM 相依，方便效能基準測試）。
 */
export function filterAndCountClosetItems(
  items: ClothingItem[],
  query: ClosetFilterQuery,
  searchIndex?: ReadonlyMap<string, string>
): ClosetFilterResult {
  const categoryCounts: Record<CategoryFilter, number> = {
    all: 0,
    top: 0,
    bottom: 0,
    outerwear: 0,
    shoes: 0,
    accessory: 0,
  };

  const trimmedSearch = query.search.trim().toLowerCase();
  const hasSearch = trimmedSearch.length > 0;
  const searchTokens = hasSearch ? trimmedSearch.split(/\s+/) : null;
  const hasColor = query.color !== 'all';
  const hasSeason = query.season !== 'all';
  const hasCategory = query.category !== 'all';

  let totalNeedsWash = 0;
  let hiddenWashInCategory = 0;
  const filteredItems: ClothingItem[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.needsWash) totalNeedsWash += 1;

    if (hasColor && item.color !== query.color) continue;
    if (hasSeason && !item.seasons.includes(query.season as Season)) continue;

    if (searchTokens !== null) {
      const text = searchIndex?.get(item.id) ?? buildItemSearchText(item);
      let matched = true;
      for (let t = 0; t < searchTokens.length; t++) {
        if (!text.includes(searchTokens[t])) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
    }

    if (query.onlyNeedsWash && !item.needsWash) continue;

    if (query.hideNeedsWash && !query.onlyNeedsWash && item.needsWash) {
      if (!hasCategory || item.category === query.category) {
        hiddenWashInCategory += 1;
      }
      continue;
    }

    categoryCounts.all += 1;
    categoryCounts[item.category] += 1;

    if (!hasCategory || item.category === query.category) {
      filteredItems.push(item);
    }
  }

  if (filteredItems.length > 1) {
    switch (query.sortBy) {
      case 'oldest':
        filteredItems.sort((a, b) => a.createdAt - b.createdAt);
        break;
      case 'wear-desc':
        filteredItems.sort(
          (a, b) => (b.wearCount ?? 0) - (a.wearCount ?? 0) || b.createdAt - a.createdAt
        );
        break;
      case 'wear-asc':
        filteredItems.sort(
          (a, b) => (a.wearCount ?? 0) - (b.wearCount ?? 0) || a.createdAt - b.createdAt
        );
        break;
      case 'wash-first':
        filteredItems.sort(
          (a, b) => Number(b.needsWash) - Number(a.needsWash) || b.createdAt - a.createdAt
        );
        break;
      case 'color':
        filteredItems.sort((a, b) => {
          const oa = COLOR_SORT_ORDER.get(a.color) ?? 99;
          const ob = COLOR_SORT_ORDER.get(b.color) ?? 99;
          return oa - ob || b.createdAt - a.createdAt;
        });
        break;
      case 'name':
        filteredItems.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant-TW'));
        break;
      case 'newest':
      default:
        filteredItems.sort((a, b) => b.createdAt - a.createdAt);
        break;
    }
  }

  return { filteredItems, categoryCounts, totalNeedsWash, hiddenWashInCategory };
}

interface ClosetCardProps {
  item: ClothingItem;
  onSelect: (id: string) => void;
  onQuickToggleWash: (id: string) => void;
}

const ClosetCard = memo(function ClosetCard({
  item,
  onSelect,
  onQuickToggleWash,
}: ClosetCardProps) {
  const [imgError, setImgError] = useState(false);
  const src = item.thumbnailDataUrl || item.imageDataUrl;
  const isSvg = src.startsWith('data:image/svg+xml');
  const swatchHex = COLOR_HEX_MAP[item.color];
  const swatchBorder = COLOR_BORDER_MAP[item.color] ?? 'rgba(0,0,0,0.08)';
  const wearCount = item.wearCount ?? 0;

  useEffect(() => {
    setImgError(false);
  }, [src]);

  return (
    <article className="cv-card group relative flex flex-col overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white transition-colors hover:border-[#CFCAC0]">
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#F8F7F4]">
        <button
          type="button"
          onClick={() => onSelect(item.id)}
          aria-label={`查看「${item.name}」詳情`}
          className="block h-full w-full focus-visible:outline-offset-[-2px]"
        >
          {imgError || !src ? (
            <div className="flex h-full w-full items-center justify-center text-[#B8B4AA]">
              <Shirt className="h-10 w-10" strokeWidth={1.5} />
            </div>
          ) : (
            <img
              src={src}
              alt={item.name}
              loading="lazy"
              decoding="async"
              onError={() => setImgError(true)}
              className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.02] ${
                isSvg ? 'object-contain p-3' : 'object-cover'
              }`}
            />
          )}
        </button>

        {/* Laundry Badge */}
        {item.needsWash && (
          <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#C27D38] px-2 py-0.5 text-[10px] font-medium text-white shadow-xs">
            <WashingMachine className="h-2.5 w-2.5" />
            待洗
          </span>
        )}

        {/* Demo Subtle Tag */}
        {item.isDemo && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-[#EAE6DF]/95 px-2 py-0.5 text-[10px] font-medium text-[#6E6D68]">
            示範
          </span>
        )}

        {/* Wear Count Micro Tag */}
        {wearCount > 0 && (
          <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-[#242422]/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
            {wearCount}次
          </span>
        )}

        {/* Quick Wash Toggle Button */}
        <button
          type="button"
          onClick={() => onQuickToggleWash(item.id)}
          title={item.needsWash ? '標記為已洗淨可穿' : '標記為待洗'}
          aria-label={item.needsWash ? `將「${item.name}」標記為已洗淨` : `將「${item.name}」標記為待洗`}
          className={`absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border shadow-xs transition-colors ${
            item.needsWash
              ? 'border-[#C27D38] bg-[#FDF5EC] text-[#C27D38] hover:bg-[#C27D38] hover:text-white'
              : 'border-[#E5E2DC] bg-white/95 text-[#6E6D68] hover:border-[#C27D38] hover:text-[#C27D38]'
          }`}
        >
          <WashingMachine className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onSelect(item.id)}
        className="px-2.5 pt-2.5 pb-2.5 text-left focus-visible:outline-offset-[-2px]"
      >
        <div className="flex items-center gap-1.5">
          <span
            title={COLOR_LABEL_MAP[item.color]}
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{
              backgroundColor: swatchHex,
              border: `1px solid ${swatchBorder}`,
            }}
          />
          <h3 className="truncate text-xs font-medium text-[#242422]">{item.name}</h3>
        </div>
        <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-[#75726A]">
          <span className="truncate">{CATEGORY_LABEL_MAP[item.category]}</span>
          <span className="shrink-0">{COLOR_LABEL_MAP[item.color]}</span>
        </div>
      </button>
    </article>
  );
});

const FILTER_TABS: { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  ...CATEGORIES.map((cat) => ({ value: cat.value, label: cat.label })),
];

export function ClosetView({
  items,
  itemById,
  needsWashCount: needsWashCountProp,
  isLoading,
  hasDemoData,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onToggleWash,
  onDuplicateItem,
  onWearInStudio,
  getItemFullImage,
  externalFilter,
  onConsumeExternalFilter,
  onLoadDemo,
  pendingAction,
  onConsumePendingAction,
  onOpenOnboarding,
}: ClosetViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [selectedColor, setSelectedColor] = useState<ColorFilter>('all');
  const [selectedSeason, setSelectedSeason] = useState<SeasonFilter>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const deferredSearch = useDeferredValue(searchInput);
  const [hideNeedsWash, setHideNeedsWash] = useState<boolean>(false);
  const [onlyNeedsWash, setOnlyNeedsWash] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);

  const [visibleLimit, setVisibleLimit] = useState<number>(INITIAL_RENDER_COUNT);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [isPhotoImportOpen, setIsPhotoImportOpen] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<ClothingItem | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [loadingDemo, setLoadingDemo] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // 套用從新手教學傳入的立即開啟動作（新增衣物或穿搭照自動抓）
  useEffect(() => {
    if (!pendingAction) return;
    if (pendingAction === 'add') {
      setEditingItem(null);
      setIsFormOpen(true);
    } else if (pendingAction === 'photo-import') {
      setIsPhotoImportOpen(true);
    }
    onConsumePendingAction?.();
  }, [pendingAction, onConsumePendingAction]);

  // 套用從其他分頁（例如購物決策）傳入的外部篩選
  useEffect(() => {
    if (!externalFilter) return;
    if (externalFilter.category !== undefined) setSelectedCategory(externalFilter.category);
    if (externalFilter.color !== undefined) {
      setSelectedColor(externalFilter.color);
      if (externalFilter.color !== 'all') setShowAdvancedFilters(true);
    }
    if (externalFilter.season !== undefined) {
      setSelectedSeason(externalFilter.season);
      if (externalFilter.season !== 'all') setShowAdvancedFilters(true);
    }
    if (externalFilter.search !== undefined) setSearchInput(externalFilter.search);
    if (externalFilter.onlyNeedsWash !== undefined) {
      setOnlyNeedsWash(externalFilter.onlyNeedsWash);
      if (externalFilter.onlyNeedsWash) setHideNeedsWash(false);
    }
    if (externalFilter.sortBy !== undefined) {
      setSortBy(externalFilter.sortBy);
      if (externalFilter.sortBy !== 'newest') setShowAdvancedFilters(true);
    }
    onConsumeExternalFilter?.();
  }, [externalFilter, onConsumeExternalFilter]);

  // 篩選條件變化時重設分批渲染數量
  useEffect(() => {
    setVisibleLimit(INITIAL_RENDER_COUNT);
  }, [selectedCategory, selectedColor, selectedSeason, deferredSearch, hideNeedsWash, onlyNeedsWash, sortBy]);

  // 預先建立搜尋索引（僅在 items 陣列變更時計算一次）
  const searchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      map.set(item.id, buildItemSearchText(item));
    }
    return map;
  }, [items]);

  // 單次掃描計算分類數、待洗數與篩選排序清單
  const { filteredItems, categoryCounts, totalNeedsWash, hiddenWashInCategory } = useMemo(
    () =>
      filterAndCountClosetItems(
        items,
        {
          category: selectedCategory,
          color: selectedColor,
          season: selectedSeason,
          search: deferredSearch,
          hideNeedsWash,
          onlyNeedsWash,
          sortBy,
        },
        searchIndex
      ),
    [
      items,
      selectedCategory,
      selectedColor,
      selectedSeason,
      deferredSearch,
      hideNeedsWash,
      onlyNeedsWash,
      sortBy,
      searchIndex,
    ]
  );

  const effectiveNeedsWashCount = needsWashCountProp ?? totalNeedsWash;

  const visibleItems = useMemo(
    () =>
      filteredItems.length > visibleLimit
        ? filteredItems.slice(0, visibleLimit)
        : filteredItems,
    [filteredItems, visibleLimit]
  );

  const hasMoreItems = filteredItems.length > visibleLimit;

  // IntersectionObserver 自動漸進載入更多卡片
  useEffect(() => {
    if (!hasMoreItems) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => prev + LOAD_MORE_STEP);
        }
      },
      { rootMargin: '280px 0px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreItems, filteredItems.length]);

  const selectedItem = useMemo(() => {
    if (!selectedItemId) return null;
    if (itemById) return itemById.get(selectedItemId) ?? null;
    return items.find((item) => item.id === selectedItemId) ?? null;
  }, [itemById, items, selectedItemId]);

  const selectedIndex = useMemo(() => {
    if (!selectedItemId) return -1;
    return filteredItems.findIndex((item) => item.id === selectedItemId);
  }, [filteredItems, selectedItemId]);

  const handleSelectItem = useCallback((id: string) => {
    setSelectedItemId(id);
  }, []);

  const handleQuickToggleWash = useCallback(
    (id: string) => {
      setActionError(null);
      void onToggleWash(id).catch((err) => {
        setActionError(err instanceof Error ? err.message : '更新洗衣狀態失敗，請再試一次。');
      });
    },
    [onToggleWash]
  );

  const handleCloseDetail = useCallback(() => {
    setSelectedItemId(null);
  }, []);

  const handlePrevDetail = useMemo(() => {
    if (selectedIndex <= 0) return undefined;
    const prevId = filteredItems[selectedIndex - 1].id;
    return () => setSelectedItemId(prevId);
  }, [filteredItems, selectedIndex]);

  const handleNextDetail = useMemo(() => {
    if (selectedIndex < 0 || selectedIndex >= filteredItems.length - 1) return undefined;
    const nextId = filteredItems[selectedIndex + 1].id;
    return () => setSelectedItemId(nextId);
  }, [filteredItems, selectedIndex]);

  const openAddModal = useCallback(() => {
    setEditingItem(null);
    setIsFormOpen(true);
  }, []);

  const openEditModal = useCallback((item: ClothingItem) => {
    setEditingItem(item);
    setIsFormOpen(true);
  }, []);

  const closeFormModal = useCallback(() => {
    setIsFormOpen(false);
    setEditingItem(null);
  }, []);

  const handleClearAllFilters = useCallback(() => {
    setSelectedCategory('all');
    setSelectedColor('all');
    setSelectedSeason('all');
    setSearchInput('');
    setHideNeedsWash(false);
    setOnlyNeedsWash(false);
    setSortBy('newest');
  }, []);

  const handleLoadDemoClick = useCallback(async () => {
    if (loadingDemo) return;
    setLoadingDemo(true);
    setActionError(null);
    try {
      await onLoadDemo();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '載入示範衣櫃失敗，請再試一次。');
    } finally {
      setLoadingDemo(false);
    }
  }, [loadingDemo, onLoadDemo]);

  const handleDuplicate = useMemo(() => {
    if (!onDuplicateItem) return undefined;
    return async (id: string) => {
      const cloned = await onDuplicateItem(id);
      if (cloned) setSelectedItemId(cloned.id);
      return cloned;
    };
  }, [onDuplicateItem]);

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedColor !== 'all' ||
    selectedSeason !== 'all' ||
    searchInput.trim().length > 0 ||
    hideNeedsWash ||
    onlyNeedsWash;

  const advancedActiveCount =
    (selectedColor !== 'all' ? 1 : 0) +
    (selectedSeason !== 'all' ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const defaultAddCategory: ClothingCategory =
    selectedCategory === 'all' ? 'top' : selectedCategory;

  return (
    <div className="space-y-4 pb-16 md:pb-8">
      {/* Top Toolbar: Search + Category Filter Pills + Actions */}
      <div className="space-y-2.5">
        {items.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#75726A]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜尋單品名稱、顏色、分類或備註…"
                aria-label="搜尋衣物"
                className="w-full rounded-xl border border-[#E5E2DC] bg-white py-2 pl-9 pr-9 text-xs text-[#242422] placeholder:text-[#75726A]/80 focus:border-[#2D4A3E] focus:outline-none sm:text-sm"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="清除搜尋文字"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                aria-expanded={showAdvancedFilters}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  showAdvancedFilters || advancedActiveCount > 0
                    ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                    : 'border-[#E5E2DC] bg-white text-[#242422] hover:bg-[#EAE6DF]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>篩選與排序</span>
                {advancedActiveCount > 0 && (
                  <span className="rounded-full bg-[#2D4A3E] px-1.5 py-0.5 text-[10px] leading-none text-white">
                    {advancedActiveCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setHideNeedsWash((prev) => !prev);
                  setOnlyNeedsWash(false);
                }}
                aria-pressed={hideNeedsWash}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  hideNeedsWash
                    ? 'border-[#C27D38] bg-[#FDF5EC] text-[#C27D38]'
                    : 'border-[#E5E2DC] bg-white text-[#6E6D68] hover:bg-[#EAE6DF] hover:text-[#242422]'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span>隱藏待洗</span>
                {effectiveNeedsWashCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                      hideNeedsWash
                        ? 'bg-[#C27D38] text-white'
                        : 'bg-[#EAE6DF] text-[#6E6D68]'
                    }`}
                  >
                    {effectiveNeedsWashCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Advanced Filters: Color / Season / Sort */}
        {items.length > 0 && showAdvancedFilters && (
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E5E2DC] bg-white p-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-[#6E6D68]">
              <span>色系篩選</span>
              <select
                value={selectedColor}
                onChange={(e) => setSelectedColor(e.target.value as ColorFilter)}
                className="rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-2 text-xs text-[#242422]"
              >
                <option value="all">全部色系</option>
                {COLORS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-medium text-[#6E6D68]">
              <span>季節篩選</span>
              <select
                value={selectedSeason}
                onChange={(e) => setSelectedSeason(e.target.value as SeasonFilter)}
                className="rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-2 text-xs text-[#242422]"
              >
                <option value="all">全部季節</option>
                {SEASONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-medium text-[#6E6D68]">
              <span>排序方式</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-2 text-xs text-[#242422]"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Category Filter Pills */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
          {FILTER_TABS.map((tab) => {
            const active = selectedCategory === tab.value;
            const count = categoryCounts[tab.value];
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setSelectedCategory(tab.value)}
                aria-pressed={active}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                    : 'border-[#E5E2DC] bg-white text-[#242422] hover:bg-[#EAE6DF]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                    active ? 'bg-white/20 text-white' : 'bg-[#EAE6DF] text-[#6E6D68]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Summary Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#75726A]">
          <div>
            {items.length > 0 ? (
              <span>
                顯示{' '}
                <strong className="font-semibold text-[#242422]">{filteredItems.length}</strong>{' '}
                件單品
                {hideNeedsWash && hiddenWashInCategory > 0 && `（已隱藏 ${hiddenWashInCategory} 件待洗）`}
                {onlyNeedsWash && '（僅顯示待洗）'}
              </span>
            ) : (
              <span>尚未建立衣櫃單品</span>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="inline-flex items-center gap-1 rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#6E6D68] hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <X className="h-3 w-3" />
              <span>清除所有篩選</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Action Error */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs text-[#A6443E]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="關閉錯誤提示"
            className="shrink-0 rounded p-0.5 hover:bg-[#A6443E]/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && items.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white p-2.5 animate-pulse"
            >
              <div className="aspect-[4/5] w-full rounded-xl bg-[#EAE6DF]" />
              <div className="mt-2.5 h-3.5 w-2/3 rounded bg-[#EAE6DF]" />
              <div className="mt-2 h-3 w-full rounded bg-[#F8F7F4]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        /* Empty State: 0 items total */
        <div className="rounded-2xl border border-[#E5E2DC] bg-white px-6 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EAE6DF] text-[#2D4A3E]">
            <Shirt className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#242422]">
            你的電子衣櫃還是空的
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#75726A]">
            拍下每天常穿的上衣、褲裙或外套，就能直接搭配穿搭、記錄洗衣狀態，買新衣服前也能先檢查是否撞衫。
          </p>

          <div className="mx-auto mt-6 flex max-w-xs flex-col gap-2.5">
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[#233B31]"
            >
              <Plus className="h-4 w-4" />
              <span>拍下第一件衣物</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPhotoImportOpen(true)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#2D4A3E] bg-white px-4 py-2.5 text-sm font-medium text-[#2D4A3E] transition-colors hover:bg-[#EEF4F0]"
            >
              <ScanSearch className="h-4 w-4" />
              <span>上傳穿搭照，自動抓出衣服</span>
            </button>

            {!hasDemoData && (
              <button
                type="button"
                disabled={loadingDemo}
                onClick={() => void handleLoadDemoClick()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-4 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
              >
                {loadingDemo ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2D4A3E]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#2D4A3E]" />
                )}
                <span>{loadingDemo ? '正在載入示範衣櫃…' : '載入示範衣櫃先試玩'}</span>
              </button>
            )}

            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#EEF3F0]"
              >
                <CircleHelp className="h-3.5 w-3.5" />
                <span>不知道怎麼用？看 1 分鐘新手教學</span>
              </button>
            )}
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        /* Empty State: 0 items matching active filters/search */
        <div className="rounded-2xl border border-[#E5E2DC] bg-white px-5 py-10 text-center">
          <p className="text-sm font-medium text-[#242422]">
            {searchInput.trim()
              ? `找不到符合「${searchInput.trim()}」的衣物`
              : hideNeedsWash
                ? `目前沒有可穿的${selectedCategory === 'all' ? '衣物' : CATEGORY_LABEL_MAP[selectedCategory]}`
                : '目前的篩選條件沒有符合的衣物'}
          </p>
          <p className="mt-1 text-xs text-[#75726A]">
            {searchInput.trim()
              ? '試試其他關鍵字（如顏色、材質或分類），或清除篩選條件。'
              : hideNeedsWash
                ? '部分衣物可能正在待洗中，你可以顯示待洗衣物或新增單品。'
                : '可以調整色系、季節篩選，或直接新增這類單品。'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
              >
                清除篩選
              </button>
            )}
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#233B31]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增衣物</span>
            </button>
          </div>
        </div>
      ) : (
        /* Responsive Closet Grid (2 cols phone -> 3 sm -> 4 md -> 5 lg -> 6 xl) */
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visibleItems.map((item) => (
              <ClosetCard
                key={item.id}
                item={item}
                onSelect={handleSelectItem}
                onQuickToggleWash={handleQuickToggleWash}
              />
            ))}
          </div>

          {hasMoreItems && (
            <div ref={sentinelRef} className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + LOAD_MORE_STEP)}
                className="rounded-full border border-[#E5E2DC] bg-white px-5 py-2 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF]"
              >
                顯示更多（尚有 {filteredItems.length - visibleLimit} 件）
              </button>
            </div>
          )}
        </>
      )}

      {/* Floating Add CTA */}
      {items.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-20 mx-auto flex max-w-7xl justify-end gap-2 px-4 sm:px-6 md:bottom-6">
          <button
            type="button"
            onClick={() => setIsPhotoImportOpen(true)}
            aria-label="從穿搭照抓衣服"
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#2D4A3E] bg-white px-4 py-3 text-sm font-medium text-[#2D4A3E] shadow-lg transition-all hover:bg-[#EEF4F0] active:scale-95"
          >
            <ScanSearch className="h-4 w-4" />
            <span>穿搭照</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white shadow-lg transition-all hover:bg-[#233B31] active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>新增衣物</span>
          </button>
        </div>
      )}

      {/* Detail Modal */}
      <ItemDetailModal
        item={isFormOpen && editingItem ? null : selectedItem}
        onClose={handleCloseDetail}
        onEdit={openEditModal}
        onDelete={onDeleteItem}
        onToggleWash={onToggleWash}
        getItemFullImage={getItemFullImage}
        onDuplicate={handleDuplicate}
        onWearInStudio={onWearInStudio}
        onPrev={handlePrevDetail}
        onNext={handleNextDetail}
        positionLabel={
          selectedIndex >= 0 ? `${selectedIndex + 1} / ${filteredItems.length}` : undefined
        }
      />

      {/* Add / Edit Form Modal */}
      <ItemFormModal
        isOpen={isFormOpen}
        onClose={closeFormModal}
        initialItem={editingItem}
        defaultCategory={defaultAddCategory}
        getItemFullImage={getItemFullImage}
        onSubmitAdd={onAddItem}
        onSubmitEdit={onUpdateItem}
      />

      {/* Outfit photo -> auto extract garments */}
      <OutfitPhotoImportModal
        isOpen={isPhotoImportOpen}
        onClose={() => setIsPhotoImportOpen(false)}
        items={items}
        onAddItem={onAddItem}
      />
    </div>
  );
}
