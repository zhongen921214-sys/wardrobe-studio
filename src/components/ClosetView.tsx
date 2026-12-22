import { useMemo, useState } from 'react';
import {
  EyeOff,
  Loader2,
  Plus,
  ScanSearch,
  Shirt,
  Sparkles,
  WashingMachine,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
} from '../constants/wardrobe';
import type { NewClothingItemInput, UpdateClothingItemPatch } from '../hooks/useWardrobe';
import type { ClothingCategory, ClothingItem } from '../types/wardrobe';
import { ItemDetailModal } from './ItemDetailModal';
import { ItemFormModal } from './ItemFormModal';
import { OutfitPhotoImportModal } from './OutfitPhotoImportModal';

export interface ClosetViewProps {
  items: ClothingItem[];
  isLoading: boolean;
  hasDemoData: boolean;
  onAddItem: (input: NewClothingItemInput) => Promise<ClothingItem>;
  onUpdateItem: (id: string, patch: UpdateClothingItemPatch) => Promise<ClothingItem | null>;
  onDeleteItem: (id: string) => Promise<void>;
  onToggleWash: (id: string) => Promise<void>;
  onLoadDemo: () => Promise<unknown>;
}

type CategoryFilter = 'all' | ClothingCategory;

export function ClosetView({
  items,
  isLoading,
  hasDemoData,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onToggleWash,
  onLoadDemo,
}: ClosetViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [hideNeedsWash, setHideNeedsWash] = useState<boolean>(false);

  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [isPhotoImportOpen, setIsPhotoImportOpen] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<ClothingItem | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [loadingDemo, setLoadingDemo] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const needsWashCount = useMemo(
    () => items.filter((item) => item.needsWash).length,
    [items]
  );

  const baseItems = useMemo(
    () => (hideNeedsWash ? items.filter((item) => !item.needsWash) : items),
    [items, hideNeedsWash]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: baseItems.length,
      top: 0,
      bottom: 0,
      outerwear: 0,
      shoes: 0,
      accessory: 0,
    };
    for (const item of baseItems) {
      counts[item.category] += 1;
    }
    return counts;
  }, [baseItems]);

  const filteredItems = useMemo(() => {
    if (selectedCategory === 'all') return baseItems;
    return baseItems.filter((item) => item.category === selectedCategory);
  }, [baseItems, selectedCategory]);

  const selectedItem = useMemo(
    () => (selectedItemId ? items.find((item) => item.id === selectedItemId) ?? null : null),
    [items, selectedItemId]
  );

  function openAddModal() {
    setEditingItem(null);
    setIsFormOpen(true);
  }

  function openEditModal(item: ClothingItem) {
    setEditingItem(item);
    setIsFormOpen(true);
  }

  function closeFormModal() {
    setIsFormOpen(false);
    setEditingItem(null);
  }

  async function handleLoadDemoClick() {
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
  }

  const filterTabs: { value: CategoryFilter; label: string }[] = [
    { value: 'all', label: '全部' },
    ...CATEGORIES.map((cat) => ({ value: cat.value, label: cat.label })),
  ];

  const defaultAddCategory: ClothingCategory =
    selectedCategory === 'all' ? 'top' : selectedCategory;

  return (
    <div className="space-y-4 pb-16">
      {/* Top Category Filter Bar + Hide Laundry Toggle */}
      <div className="space-y-2.5">
        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-0.5">
          {filterTabs.map((tab) => {
            const active = selectedCategory === tab.value;
            const count = categoryCounts[tab.value];
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setSelectedCategory(tab.value)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                    : 'border-[#E8E5DE] bg-white text-[#242422] hover:bg-[#EAE6DF]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#EAE6DF] text-[#75726A]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-[#75726A]">
            {items.length > 0 ? (
              <span>
                共 <strong className="font-semibold text-[#242422]">{filteredItems.length}</strong> 件單品
                {hideNeedsWash && needsWashCount > 0 && `（已隱藏 ${needsWashCount} 件待洗）`}
              </span>
            ) : (
              <span>尚未建立衣櫃單品</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHideNeedsWash((prev) => !prev)}
            aria-pressed={hideNeedsWash}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              hideNeedsWash
                ? 'border-[#C27D38] bg-[#FDF5EC] text-[#C27D38]'
                : 'border-[#E8E5DE] bg-white text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>隱藏待洗</span>
            {needsWashCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                  hideNeedsWash
                    ? 'bg-[#C27D38] text-white'
                    : 'bg-[#EAE6DF] text-[#75726A]'
                }`}
              >
                {needsWashCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Inline Action Error */}
      {actionError && (
        <div className="rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs text-[#A6443E]">
          {actionError}
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && items.length === 0 ? (
        <div className="grid grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white p-2.5 animate-pulse"
            >
              <div className="aspect-[4/5] w-full rounded-xl bg-[#EAE6DF]" />
              <div className="mt-2.5 h-3.5 w-2/3 rounded bg-[#EAE6DF]" />
              <div className="mt-2 h-6 w-full rounded-lg bg-[#F8F7F4]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        /* Empty State: 0 items total */
        <div className="rounded-2xl border border-[#E8E5DE] bg-white px-6 py-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EAE6DF] text-[#2D4A3E]">
            <Shirt className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#242422]">
            你的電子衣櫃還是空的
          </h2>
          <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-[#75726A]">
            拍下每天常穿的上衣、褲裙或外套，就能直接搭配穿搭、記錄洗衣狀態，買新衣服前也能先檢查是否撞衫。
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:mx-auto sm:max-w-xs">
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[#243C32]"
            >
              <Plus className="h-4 w-4" />
              <span>＋ 拍下第一件衣物</span>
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
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-4 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
              >
                {loadingDemo ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2D4A3E]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#2D4A3E]" />
                )}
                <span>{loadingDemo ? '正在載入示範衣櫃…' : '載入示範衣櫃先試玩'}</span>
              </button>
            )}
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        /* Empty State: 0 items matching active filter */
        <div className="rounded-2xl border border-[#E8E5DE] bg-white px-5 py-9 text-center">
          <p className="text-sm font-medium text-[#242422]">
            {hideNeedsWash
              ? `目前沒有可穿的${selectedCategory === 'all' ? '衣物' : CATEGORY_LABEL_MAP[selectedCategory]}`
              : `「${selectedCategory === 'all' ? '全部' : CATEGORY_LABEL_MAP[selectedCategory]}」分類還沒有衣物`}
          </p>
          <p className="mt-1 text-xs text-[#75726A]">
            {hideNeedsWash
              ? '部分衣物可能正在待洗中，你可以取消隱藏待洗或新增單品。'
              : '點擊下方按鈕新增這類單品，或切換回全部衣櫃查看。'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {hideNeedsWash && (
              <button
                type="button"
                onClick={() => setHideNeedsWash(false)}
                className="rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-3.5 py-2 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
              >
                顯示待洗衣物
              </button>
            )}
            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="rounded-xl border border-[#E8E5DE] bg-white px-3.5 py-2 text-xs font-medium text-[#75726A] hover:bg-[#EAE6DF]"
              >
                查看全部
              </button>
            )}
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#243C32]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增衣物</span>
            </button>
          </div>
        </div>
      ) : (
        /* 2-Column Mobile Grid */
        <div className="grid grid-cols-2 gap-3">
          {filteredItems.map((item) => {
            const isSvg = item.imageDataUrl.startsWith('data:image/svg+xml');
            const swatchHex = COLOR_HEX_MAP[item.color];
            const isLightSwatch = item.color === 'white' || item.color === 'beige';

            return (
              <article
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white transition-colors hover:border-[#CFCAC0]"
              >
                {/* Tappable Card Body -> Opens Detail Modal */}
                <button
                  type="button"
                  onClick={() => setSelectedItemId(item.id)}
                  className="flex flex-1 flex-col text-left focus:outline-none"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#F8F7F4]">
                    <img
                      src={item.imageDataUrl}
                      alt={item.name}
                      loading="lazy"
                      className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.02] ${
                        isSvg ? 'object-contain p-3' : 'object-cover'
                      }`}
                    />

                    {/* Laundry Badge */}
                    {item.needsWash && (
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#C27D38] px-2 py-0.5 text-[10px] font-medium text-white shadow-sm">
                        <WashingMachine className="h-2.5 w-2.5" />
                        待洗
                      </span>
                    )}

                    {/* Demo Subtle Tag */}
                    {item.isDemo && (
                      <span className="absolute right-2 top-2 rounded-full bg-[#EAE6DF]/90 px-2 py-0.5 text-[10px] font-medium text-[#75726A] backdrop-blur-[2px]">
                        示範
                      </span>
                    )}
                  </div>

                  <div className="px-2.5 pt-2.5 pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        title={COLOR_LABEL_MAP[item.color]}
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: swatchHex,
                          border: isLightSwatch
                            ? '1px solid #D5D2CA'
                            : '1px solid rgba(0,0,0,0.08)',
                        }}
                      />
                      <h3 className="truncate text-xs font-medium text-[#242422]">
                        {item.name}
                      </h3>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#75726A]">
                      <span>{CATEGORY_LABEL_MAP[item.category]}</span>
                      <span>{COLOR_LABEL_MAP[item.color]}</span>
                    </div>
                  </div>
                </button>
              </article>
            );
          })}
        </div>
      )}

      {/* Floating Add CTA positioned cleanly above bottom nav bar */}
      {items.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 mx-auto flex max-w-[480px] justify-end gap-2 px-4">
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
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white shadow-lg transition-all hover:bg-[#243C32] active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>新增衣物</span>
          </button>
        </div>
      )}

      {/* Detail Modal (hidden temporarily while Edit Form Modal is open to avoid stacked backdrops) */}
      <ItemDetailModal
        item={isFormOpen && editingItem ? null : selectedItem}
        onClose={() => setSelectedItemId(null)}
        onEdit={openEditModal}
        onDelete={onDeleteItem}
        onToggleWash={onToggleWash}
      />

      {/* Add / Edit Form Modal */}
      <ItemFormModal
        isOpen={isFormOpen}
        onClose={closeFormModal}
        initialItem={editingItem}
        defaultCategory={defaultAddCategory}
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
