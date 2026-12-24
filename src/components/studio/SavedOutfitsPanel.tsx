import { memo, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_LABEL_MAP } from '../../constants/wardrobe';
import type {
  ClothingCategory,
  ClothingItem,
  SavedOutfit,
} from '../../types/wardrobe';
import { LAYER_ORDER, SLOT_KEY_MAP, getDisplayImageUrl } from './constants';

interface SavedOutfitCardProps {
  outfit: SavedOutfit;
  itemById: ReadonlyMap<string, ClothingItem>;
  isConfirmingDelete: boolean;
  isDeleting: boolean;
  isEditing: boolean;
  isBusy: boolean;
  canUpdate: boolean;
  canLogWear: boolean;
  onApply: (outfit: SavedOutfit) => void;
  onRequestDelete: (id: string | null) => void;
  onConfirmDelete: (id: string) => void;
  onStartEdit: (id: string | null) => void;
  onRename: (id: string, name: string) => void;
  onOverwrite: (outfit: SavedOutfit) => void;
  onLogWear: (outfit: SavedOutfit, itemIds: string[]) => void;
}

const SavedOutfitCard = memo(function SavedOutfitCard({
  outfit,
  itemById,
  isConfirmingDelete,
  isDeleting,
  isEditing,
  isBusy,
  canUpdate,
  canLogWear,
  onApply,
  onRequestDelete,
  onConfirmDelete,
  onStartEdit,
  onRename,
  onOverwrite,
  onLogWear,
}: SavedOutfitCardProps) {
  const [nameDraft, setNameDraft] = useState(outfit.name);

  const slotEntries = useMemo(() => {
    const entries: {
      cat: ClothingCategory;
      id: string;
      item: ClothingItem | null;
    }[] = [];
    for (const cat of LAYER_ORDER) {
      const id = outfit.slots[SLOT_KEY_MAP[cat]];
      if (!id) continue;
      entries.push({ cat, id, item: itemById.get(id) ?? null });
    }
    return entries;
  }, [outfit.slots, itemById]);

  const validItemIds = useMemo(
    () => slotEntries.filter((e) => e.item !== null).map((e) => e.id),
    [slotEntries]
  );

  const hasValidItem = validItemIds.length > 0;

  return (
    <article className="flex flex-col rounded-xl border border-[#E8E5DE] bg-[#F8F7F4]/65 p-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {isEditing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = nameDraft.trim();
              if (!trimmed) return;
              onRename(outfit.id, trimmed);
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5"
          >
            <input
              type="text"
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              maxLength={40}
              aria-label="重新命名穿搭"
              className="min-w-0 flex-1 rounded-lg border border-[#2D4A3E] bg-white px-2 py-1 text-xs text-[#242422] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isBusy || !nameDraft.trim()}
              aria-label="確認改名"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2D4A3E] text-white disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onStartEdit(null)}
              aria-label="取消改名"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E8E5DE] bg-white text-[#75726A]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-medium text-[#242422]">
              {outfit.name}
            </h3>
            {outfit.isDemo && (
              <span className="inline-flex shrink-0 items-center rounded-md bg-[#EAE6DF] px-1.5 py-0.5 text-[10px] font-medium text-[#75726A]">
                示範
              </span>
            )}
            {outfit.layout && Object.keys(outfit.layout).length > 0 && (
              <span className="inline-flex shrink-0 items-center rounded-md bg-[#EEF4F0] px-1.5 py-0.5 text-[10px] font-medium text-[#2D4A3E]">
                含排版
              </span>
            )}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!hasValidItem}
            onClick={() => onApply(outfit)}
            className="rounded-lg bg-[#2D4A3E] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:cursor-not-allowed disabled:opacity-40"
          >
            套用試穿
          </button>

          {canUpdate && !isEditing && (
            <button
              type="button"
              onClick={() => {
                setNameDraft(outfit.name);
                onStartEdit(outfit.id);
              }}
              aria-label={`重新命名「${outfit.name}」`}
              title="改名"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}

          {!isConfirmingDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(outfit.id)}
              aria-label={`刪除穿搭「${outfit.name}」`}
              title="刪除"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] text-[#75726A] transition-colors hover:border-[#A6443E]/40 hover:text-[#A6443E]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mini Thumbnail Grid (all 5 slots fit crisply without horizontal scrollbar) */}
      {slotEntries.length > 0 ? (
        <div className="mt-2.5 grid grid-cols-5 gap-1.5">
          {slotEntries.map(({ cat, id, item }) => (
            <div
              key={`${outfit.id}-${cat}-${id}`}
              className="flex min-w-0 flex-col items-center"
            >
              <div className="relative flex aspect-square w-full max-w-14 items-center justify-center overflow-hidden rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1">
                {item ? (
                  <img
                    src={getDisplayImageUrl(item)}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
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
        <p className="mt-2 text-xs text-[#75726A]">這套穿搭目前沒有包含任何單品。</p>
      )}

      {/* Secondary Quick Actions */}
      {(canUpdate || (canLogWear && hasValidItem)) && !isConfirmingDelete && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#E8E5DE]/80 pt-2">
          {canLogWear && hasValidItem && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onLogWear(outfit, validItemIds)}
              className="inline-flex items-center gap-1 rounded-md border border-[#2D4A3E]/25 bg-[#EEF4F0] px-2 py-1 text-[11px] font-medium text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white disabled:opacity-40"
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>今日穿這套</span>
            </button>
          )}
          {canUpdate && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOverwrite(outfit)}
              title="以目前畫面上的搭配與排版覆蓋這套收藏"
              className="inline-flex items-center gap-1 rounded-md border border-[#E8E5DE] bg-white px-2 py-1 text-[11px] font-medium text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              <span>以目前搭配更新</span>
            </button>
          )}
        </div>
      )}

      {/* Inline Delete Confirmation */}
      {isConfirmingDelete && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#A6443E]/25 bg-[#FDF5F4] px-3 py-2 text-xs">
          <span className="font-medium text-[#A6443E]">
            確定要刪除「{outfit.name}」嗎？
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => onConfirmDelete(outfit.id)}
              className="rounded-md bg-[#A6443E] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#8E3833] disabled:opacity-50"
            >
              {isDeleting ? '刪除中...' : '確定刪除'}
            </button>
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => onRequestDelete(null)}
              className="rounded-md border border-[#E8E5DE] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
            >
              取消
            </button>
          </div>
        </div>
      )}
    </article>
  );
});

export interface SavedOutfitsPanelProps {
  outfits: SavedOutfit[];
  itemById: ReadonlyMap<string, ClothingItem>;
  isExpanded: boolean;
  confirmDeleteId: string | null;
  deletingId: string | null;
  editingId: string | null;
  isBusy: boolean;
  canUpdate: boolean;
  canLogWear: boolean;
  onToggleExpanded: () => void;
  onApply: (outfit: SavedOutfit) => void;
  onRequestDelete: (id: string | null) => void;
  onConfirmDelete: (id: string) => void;
  onStartEdit: (id: string | null) => void;
  onRename: (id: string, name: string) => void;
  onOverwrite: (outfit: SavedOutfit) => void;
  onLogWear: (outfit: SavedOutfit, itemIds: string[]) => void;
}

export const SavedOutfitsPanel = memo(function SavedOutfitsPanel({
  outfits,
  itemById,
  isExpanded,
  confirmDeleteId,
  deletingId,
  editingId,
  isBusy,
  canUpdate,
  canLogWear,
  onToggleExpanded,
  onApply,
  onRequestDelete,
  onConfirmDelete,
  onStartEdit,
  onRename,
  onOverwrite,
  onLogWear,
}: SavedOutfitsPanelProps) {
  return (
    <section className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF]">
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={isExpanded}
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
          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {isExpanded && (
        <div className="border-t border-[#E8E5DE] p-3.5 sm:p-4">
          {outfits.length === 0 ? (
            <div className="rounded-xl bg-[#F8F7F4] px-4 py-6 text-center">
              <p className="text-sm font-medium text-[#242422]">還沒有收藏任何穿搭</p>
              <p className="mt-1 text-xs text-[#75726A]">
                搭配出喜歡的組合後，點擊「收藏這套」就能連同人台排版一起保存。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {outfits.map((outfit) => (
                <SavedOutfitCard
                  key={outfit.id}
                  outfit={outfit}
                  itemById={itemById}
                  isConfirmingDelete={confirmDeleteId === outfit.id}
                  isDeleting={deletingId === outfit.id}
                  isEditing={editingId === outfit.id}
                  isBusy={isBusy}
                  canUpdate={canUpdate}
                  canLogWear={canLogWear}
                  onApply={onApply}
                  onRequestDelete={onRequestDelete}
                  onConfirmDelete={onConfirmDelete}
                  onStartEdit={onStartEdit}
                  onRename={onRename}
                  onOverwrite={onOverwrite}
                  onLogWear={onLogWear}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
