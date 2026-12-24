import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SLOT_KEYS } from '../constants/wardrobe';
import {
  exportBackup,
  exportBackupAsync,
  parseBackupFile,
  previewBackupFile,
} from '../lib/backup';
import type { BackupPreview } from '../lib/backup';
import {
  checkStoragePersistence,
  clearDemoAndUpdateOutfitsAtomic,
  deleteItemAndUpdateOutfitsAtomic,
  deleteOutfit as dbDeleteOutfit,
  getAllItemImagesMap,
  getAllItems,
  getAllOutfits,
  getItemImage,
  getStorageEstimate,
  putAllDataAtomic,
  putItem,
  putItemsBatch,
  putItemWithImageAtomic,
  putOutfit,
  replaceAllDataAtomic,
} from '../lib/db';
import type { StorageEstimate, StoredItemImage } from '../lib/db';
import { createDemoItems, createDemoOutfits } from '../lib/demoData';
import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  OutfitLayout,
  OutfitSlots,
  SavedOutfit,
  Season,
} from '../types/wardrobe';

export interface NewClothingItemInput {
  name: string;
  category: ClothingCategory;
  color: ClothingColor;
  seasons: Season[];
  imageDataUrl: string;
  thumbnailDataUrl?: string;
  needsWash?: boolean;
  wearCount?: number;
  note?: string;
}

export type UpdateClothingItemPatch = Partial<
  Pick<
    ClothingItem,
    | 'name'
    | 'category'
    | 'color'
    | 'seasons'
    | 'imageDataUrl'
    | 'thumbnailDataUrl'
    | 'needsWash'
    | 'wearCount'
    | 'lastWornAt'
    | 'note'
  >
>;

export interface SaveOutfitInput {
  name: string;
  slots: OutfitSlots;
  layout?: OutfitLayout;
}

export interface UpdateOutfitPatch {
  name?: string;
  slots?: OutfitSlots;
  layout?: OutfitLayout;
}

export interface ClearDemoResult {
  removedItems: number;
  removedOutfits: number;
  affectedUserOutfits: number;
}

export interface LoadDemoResult {
  addedItems: number;
  addedOutfits: number;
}

export type ImportBackupMode = 'merge' | 'replace';

export interface ImportBackupResult {
  importedItems: number;
  importedOutfits: number;
  mode: ImportBackupMode;
}

export interface UseWardrobeReturn {
  items: ClothingItem[];
  outfits: SavedOutfit[];
  itemById: ReadonlyMap<string, ClothingItem>;
  outfitById: ReadonlyMap<string, SavedOutfit>;
  itemsByCategory: Record<ClothingCategory, ClothingItem[]>;
  isLoading: boolean;
  error: string | null;
  hasDemoData: boolean;
  userItemCount: number;
  demoItemCount: number;
  needsWashCount: number;
  totalWearCount: number;
  storagePersisted: boolean;
  storageEstimate: StorageEstimate | null;
  clearError: () => void;
  addItem: (input: NewClothingItemInput) => Promise<ClothingItem>;
  updateItem: (id: string, patch: UpdateClothingItemPatch) => Promise<ClothingItem | null>;
  duplicateItem: (id: string) => Promise<ClothingItem | null>;
  deleteItem: (id: string) => Promise<void>;
  toggleWash: (id: string) => Promise<void>;
  incrementWear: (id: string) => Promise<void>;
  decrementWear: (id: string) => Promise<void>;
  logOutfitWorn: (itemIds: string[]) => Promise<void>;
  getItemFullImage: (id: string) => Promise<string | null>;
  saveOutfit: (input: SaveOutfitInput) => Promise<SavedOutfit>;
  updateOutfit: (id: string, patch: UpdateOutfitPatch) => Promise<SavedOutfit | null>;
  deleteOutfit: (id: string) => Promise<void>;
  loadDemoData: () => Promise<LoadDemoResult>;
  clearDemoData: () => Promise<ClearDemoResult>;
  exportJson: () => string;
  exportJsonAsync: (onProgress?: (pct: number) => void) => Promise<string>;
  previewBackup: (file: File) => Promise<BackupPreview>;
  importJson: (
    file: File,
    mode?: ImportBackupMode,
    onProgress?: (pct: number) => void
  ) => Promise<ImportBackupResult>;
}

const FULL_IMAGE_CACHE_LIMIT = 30;

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeWearCount(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function stripDeletedIdsFromSlots(
  slots: OutfitSlots,
  removedIds: ReadonlySet<string>
): { nextSlots: OutfitSlots; changed: boolean } {
  let changed = false;
  const nextSlots: OutfitSlots = { ...slots };

  for (const key of SLOT_KEYS) {
    const val = nextSlots[key];
    if (val && removedIds.has(val)) {
      nextSlots[key] = null;
      changed = true;
    }
  }

  return { nextSlots, changed };
}

function sanitizeOutfitSlots(
  slots: OutfitSlots,
  validItems: ReadonlyMap<string, ClothingItem>
): OutfitSlots {
  const nextSlots: OutfitSlots = {};
  for (const key of SLOT_KEYS) {
    const id = slots[key];
    nextSlots[key] = id && validItems.has(id) ? id : null;
  }
  return nextSlots;
}

function createEmptyCategoryBuckets(): Record<ClothingCategory, ClothingItem[]> {
  return {
    top: [],
    bottom: [],
    outerwear: [],
    shoes: [],
    accessory: [],
  };
}

function lruGet(cache: Map<string, string>, key: string): string | undefined {
  const val = cache.get(key);
  if (val === undefined) return undefined;
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function lruSet(cache: Map<string, string>, key: string, value: string): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= FULL_IMAGE_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

export function useWardrobe(): UseWardrobeReturn {
  const [items, setItems] = useState<ClothingItem[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfit[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean>(false);
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimate | null>(null);

  // Refs 同步保存最新資料，確保所有 mutation callback 身分固定不變（[]）且無過期閉包競爭問題
  const itemsRef = useRef<ClothingItem[]>([]);
  const outfitsRef = useRef<SavedOutfit[]>([]);
  const itemMapRef = useRef<Map<string, ClothingItem>>(new Map());
  const outfitMapRef = useRef<Map<string, SavedOutfit>>(new Map());
  const fullImageCacheRef = useRef<Map<string, string>>(new Map());
  const itemMutationVerRef = useRef<Map<string, number>>(new Map());

  const commitItems = useCallback((next: ClothingItem[]) => {
    itemsRef.current = next;
    const map = new Map<string, ClothingItem>();
    for (const item of next) map.set(item.id, item);
    itemMapRef.current = map;
    setItems(next);
  }, []);

  const commitOutfits = useCallback((next: SavedOutfit[]) => {
    outfitsRef.current = next;
    const map = new Map<string, SavedOutfit>();
    for (const outfit of next) map.set(outfit.id, outfit);
    outfitMapRef.current = map;
    setOutfits(next);
  }, []);

  const refreshStorageEstimate = useCallback(() => {
    getStorageEstimate()
      .then((est) => {
        if (est) setStorageEstimate(est);
      })
      .catch(() => undefined);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const [loadedItems, loadedOutfits, persisted, estimate] = await Promise.all([
          getAllItems(),
          getAllOutfits(),
          checkStoragePersistence(),
          getStorageEstimate(),
        ]);

        if (!active) return;

        loadedItems.sort((a, b) => b.createdAt - a.createdAt);
        loadedOutfits.sort((a, b) => b.createdAt - a.createdAt);

        commitItems(loadedItems);
        commitOutfits(loadedOutfits);
        setStoragePersisted(persisted);
        setStorageEstimate(estimate);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : '無法讀取衣櫥資料，請重新整理頁面試試看。'
        );
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [commitItems, commitOutfits]);

  // 單次走訪計算所有衍生索引與統計數據
  const derived = useMemo(() => {
    const itemById = new Map<string, ClothingItem>();
    const itemsByCategory = createEmptyCategoryBuckets();
    let demoItemCount = 0;
    let userItemCount = 0;
    let needsWashCount = 0;
    let totalWearCount = 0;

    for (const item of items) {
      itemById.set(item.id, item);
      itemsByCategory[item.category].push(item);
      if (item.isDemo) demoItemCount++;
      else userItemCount++;
      if (item.needsWash) needsWashCount++;
      totalWearCount += item.wearCount;
    }

    const outfitById = new Map<string, SavedOutfit>();
    let hasDemoOutfit = false;
    for (const outfit of outfits) {
      outfitById.set(outfit.id, outfit);
      if (outfit.isDemo) hasDemoOutfit = true;
    }

    return {
      itemById,
      outfitById,
      itemsByCategory,
      demoItemCount,
      userItemCount,
      needsWashCount,
      totalWearCount,
      hasDemoData: demoItemCount > 0 || hasDemoOutfit,
    };
  }, [items, outfits]);

  const getItemFullImage = useCallback(async (id: string): Promise<string | null> => {
    const cached = lruGet(fullImageCacheRef.current, id);
    if (cached) return cached;

    try {
      const fromDb = await getItemImage(id);
      if (fromDb) {
        lruSet(fullImageCacheRef.current, id, fromDb);
        return fromDb;
      }
    } catch {
      // 若讀取原圖失敗，退回清單縮圖顯示
    }

    const fallback = itemMapRef.current.get(id)?.imageDataUrl ?? null;
    return fallback;
  }, []);

  const addItem = useCallback(
    async (input: NewClothingItemInput): Promise<ClothingItem> => {
      const cleanName = input.name.trim();
      if (!cleanName) {
        throw new Error('請輸入衣物名稱。');
      }
      if (!input.imageDataUrl) {
        throw new Error('請先上傳衣物照片。');
      }

      const now = Date.now();
      const fullImage = input.imageDataUrl;
      const thumbImage = input.thumbnailDataUrl || fullImage;
      const newItem: ClothingItem = {
        id: createId('item'),
        name: cleanName,
        category: input.category,
        color: input.color,
        seasons: [...input.seasons],
        imageDataUrl: thumbImage,
        thumbnailDataUrl: thumbImage,
        hasFullImage: true,
        needsWash: Boolean(input.needsWash),
        wearCount: normalizeWearCount(input.wearCount, 0),
        note: input.note?.trim() ? input.note.trim() : undefined,
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await putItemWithImageAtomic(newItem, fullImage);
        lruSet(fullImageCacheRef.current, newItem.id, fullImage);
        commitItems([newItem, ...itemsRef.current]);
        setError(null);
        refreshStorageEstimate();
        return newItem;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '新增衣物失敗，請稍後再試。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems, refreshStorageEstimate]
  );

  const updateItem = useCallback(
    async (
      id: string,
      patch: UpdateClothingItemPatch
    ): Promise<ClothingItem | null> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return null;

      if (patch.name !== undefined && !patch.name.trim()) {
        throw new Error('衣物名稱不能為空。');
      }

      const hasNewImage = patch.imageDataUrl !== undefined;
      const nextFullImage = hasNewImage ? patch.imageDataUrl! : undefined;
      const nextThumb = hasNewImage
        ? patch.thumbnailDataUrl || nextFullImage!
        : patch.thumbnailDataUrl ?? existing.thumbnailDataUrl ?? existing.imageDataUrl;

      const updated: ClothingItem = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        imageDataUrl: nextThumb,
        thumbnailDataUrl: nextThumb,
        hasFullImage: hasNewImage ? true : existing.hasFullImage,
        seasons: patch.seasons ? [...patch.seasons] : existing.seasons,
        wearCount:
          patch.wearCount !== undefined
            ? normalizeWearCount(patch.wearCount, existing.wearCount)
            : existing.wearCount,
        note:
          patch.note !== undefined
            ? patch.note.trim()
              ? patch.note.trim()
              : undefined
            : existing.note,
        updatedAt: Date.now(),
      };

      const nextVer = (itemMutationVerRef.current.get(id) ?? 0) + 1;
      itemMutationVerRef.current.set(id, nextVer);

      // 樂觀更新 UI（0ms 體感延遲）
      commitItems(itemsRef.current.map((it) => (it.id === id ? updated : it)));

      try {
        if (hasNewImage && nextFullImage) {
          await putItemWithImageAtomic(updated, nextFullImage);
          lruSet(fullImageCacheRef.current, id, nextFullImage);
          refreshStorageEstimate();
        } else {
          // 僅更新中繼資料，絕對不重寫 item_images 原圖
          await putItem(updated);
        }
        setError(null);
        return updated;
      } catch (err) {
        // 僅在沒有更新的樂觀修改時回滾，避免覆蓋較新的成功狀態
        if (itemMutationVerRef.current.get(id) === nextVer) {
          commitItems(itemsRef.current.map((it) => (it.id === id ? existing : it)));
        }
        const msg = err instanceof Error ? err.message : '更新衣物資料失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems, refreshStorageEstimate]
  );

  const duplicateItem = useCallback(
    async (id: string): Promise<ClothingItem | null> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return null;

      const fullImage = (await getItemFullImage(id)) ?? existing.imageDataUrl;
      const thumb = existing.thumbnailDataUrl ?? existing.imageDataUrl;
      const now = Date.now();
      const copy: ClothingItem = {
        ...existing,
        id: createId('item'),
        name: `${existing.name}（副本）`,
        seasons: [...existing.seasons],
        imageDataUrl: thumb,
        thumbnailDataUrl: thumb,
        hasFullImage: true,
        needsWash: false,
        wearCount: 0,
        lastWornAt: undefined,
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await putItemWithImageAtomic(copy, fullImage);
        lruSet(fullImageCacheRef.current, copy.id, fullImage);
        commitItems([copy, ...itemsRef.current]);
        setError(null);
        refreshStorageEstimate();
        return copy;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '複製衣物失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems, getItemFullImage, refreshStorageEstimate]
  );

  const deleteItem = useCallback(
    async (id: string): Promise<void> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return;

      const prevItems = itemsRef.current;
      const prevOutfits = outfitsRef.current;
      const removedIds = new Set([id]);
      const affectedOutfits: SavedOutfit[] = [];

      for (const outfit of prevOutfits) {
        const { nextSlots, changed } = stripDeletedIdsFromSlots(
          outfit.slots,
          removedIds
        );
        if (changed) {
          affectedOutfits.push({ ...outfit, slots: nextSlots, updatedAt: Date.now() });
        }
      }

      const affectedMap = new Map(affectedOutfits.map((o) => [o.id, o]));
      commitItems(prevItems.filter((it) => it.id !== id));
      if (affectedOutfits.length > 0) {
        commitOutfits(prevOutfits.map((o) => affectedMap.get(o.id) ?? o));
      }

      try {
        await deleteItemAndUpdateOutfitsAtomic(id, affectedOutfits);
        fullImageCacheRef.current.delete(id);
        setError(null);
        refreshStorageEstimate();
      } catch (err) {
        commitItems(prevItems);
        commitOutfits(prevOutfits);
        const msg = err instanceof Error ? err.message : '刪除衣物失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems, commitOutfits, refreshStorageEstimate]
  );

  const toggleWash = useCallback(
    async (id: string): Promise<void> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return;
      await updateItem(id, { needsWash: !existing.needsWash });
    },
    [updateItem]
  );

  const incrementWear = useCallback(
    async (id: string): Promise<void> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return;
      await updateItem(id, {
        wearCount: existing.wearCount + 1,
        lastWornAt: Date.now(),
      });
    },
    [updateItem]
  );

  const decrementWear = useCallback(
    async (id: string): Promise<void> => {
      const existing = itemMapRef.current.get(id);
      if (!existing) return;
      await updateItem(id, { wearCount: Math.max(0, existing.wearCount - 1) });
    },
    [updateItem]
  );

  const logOutfitWorn = useCallback(
    async (itemIds: string[]): Promise<void> => {
      const uniqueIds = Array.from(new Set(itemIds));
      const now = Date.now();
      const updatedBatch: ClothingItem[] = [];
      const rollbackMap = new Map<string, ClothingItem>();
      const versionMap = new Map<string, number>();

      for (const id of uniqueIds) {
        const existing = itemMapRef.current.get(id);
        if (!existing) continue;
        const nextVer = (itemMutationVerRef.current.get(id) ?? 0) + 1;
        itemMutationVerRef.current.set(id, nextVer);
        versionMap.set(id, nextVer);
        rollbackMap.set(id, existing);
        updatedBatch.push({
          ...existing,
          wearCount: existing.wearCount + 1,
          lastWornAt: now,
          updatedAt: now,
        });
      }

      if (updatedBatch.length === 0) return;

      const updatedMap = new Map(updatedBatch.map((it) => [it.id, it]));
      commitItems(itemsRef.current.map((it) => updatedMap.get(it.id) ?? it));

      try {
        // 單一交易批次僅寫入中繼資料
        await putItemsBatch(updatedBatch);
        setError(null);
      } catch (err) {
        commitItems(
          itemsRef.current.map((it) => {
            const ver = versionMap.get(it.id);
            if (ver !== undefined && itemMutationVerRef.current.get(it.id) === ver) {
              return rollbackMap.get(it.id) ?? it;
            }
            return it;
          })
        );
        const msg = err instanceof Error ? err.message : '記錄穿搭次數失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems]
  );

  const saveOutfit = useCallback(
    async (input: SaveOutfitInput): Promise<SavedOutfit> => {
      const cleanName = input.name.trim();
      if (!cleanName) {
        throw new Error('請輸入穿搭名稱。');
      }

      const now = Date.now();
      const newOutfit: SavedOutfit = {
        id: createId('outfit'),
        name: cleanName,
        slots: sanitizeOutfitSlots(input.slots, itemMapRef.current),
        ...(input.layout ? { layout: { ...input.layout } } : {}),
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await putOutfit(newOutfit);
        commitOutfits([newOutfit, ...outfitsRef.current]);
        setError(null);
        return newOutfit;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '儲存穿搭失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitOutfits]
  );

  const updateOutfit = useCallback(
    async (id: string, patch: UpdateOutfitPatch): Promise<SavedOutfit | null> => {
      const existing = outfitMapRef.current.get(id);
      if (!existing) return null;

      if (patch.name !== undefined && !patch.name.trim()) {
        throw new Error('穿搭名稱不能為空。');
      }

      const updated: SavedOutfit = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.slots !== undefined
          ? { slots: sanitizeOutfitSlots(patch.slots, itemMapRef.current) }
          : {}),
        ...(patch.layout !== undefined ? { layout: { ...patch.layout } } : {}),
        updatedAt: Date.now(),
      };

      const prevOutfits = outfitsRef.current;
      commitOutfits(prevOutfits.map((o) => (o.id === id ? updated : o)));

      try {
        await putOutfit(updated);
        setError(null);
        return updated;
      } catch (err) {
        commitOutfits(prevOutfits);
        const msg = err instanceof Error ? err.message : '更新穿搭失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitOutfits]
  );

  const deleteOutfit = useCallback(
    async (id: string): Promise<void> => {
      const prevOutfits = outfitsRef.current;
      if (!outfitMapRef.current.has(id)) return;

      commitOutfits(prevOutfits.filter((o) => o.id !== id));
      try {
        await dbDeleteOutfit(id);
        setError(null);
      } catch (err) {
        commitOutfits(prevOutfits);
        const msg = err instanceof Error ? err.message : '刪除穿搭失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitOutfits]
  );

  const loadDemoData = useCallback(async (): Promise<LoadDemoResult> => {
    const demoItems = createDemoItems();
    const demoOutfits = createDemoOutfits();

    // 僅補入尚未存在的示範項目，不覆蓋使用者對既有示範衣物的修改（例如穿著次數/待洗狀態）
    const missingItems = demoItems.filter((it) => !itemMapRef.current.has(it.id));
    const missingOutfits = demoOutfits.filter(
      (o) => !outfitMapRef.current.has(o.id)
    );

    if (missingItems.length === 0 && missingOutfits.length === 0) {
      return { addedItems: 0, addedOutfits: 0 };
    }

    const missingImages: StoredItemImage[] = missingItems.map((it) => ({
      id: it.id,
      imageDataUrl: it.imageDataUrl,
      updatedAt: it.updatedAt,
    }));

    try {
      await putAllDataAtomic(missingItems, missingImages, missingOutfits);

      if (missingItems.length > 0) {
        commitItems(
          [...itemsRef.current, ...missingItems].sort(
            (a, b) => b.createdAt - a.createdAt
          )
        );
      }
      if (missingOutfits.length > 0) {
        commitOutfits(
          [...outfitsRef.current, ...missingOutfits].sort(
            (a, b) => b.createdAt - a.createdAt
          )
        );
      }

      setError(null);
      refreshStorageEstimate();
      return {
        addedItems: missingItems.length,
        addedOutfits: missingOutfits.length,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '載入示範資料失敗。';
      setError(msg);
      throw new Error(msg);
    }
  }, [commitItems, commitOutfits, refreshStorageEstimate]);

  const clearDemoData = useCallback(async (): Promise<ClearDemoResult> => {
    const currentItems = itemsRef.current;
    const currentOutfits = outfitsRef.current;

    const demoItemIds: string[] = [];
    for (const it of currentItems) {
      if (it.isDemo) demoItemIds.push(it.id);
    }
    const demoOutfitIds: string[] = [];
    for (const o of currentOutfits) {
      if (o.isDemo) demoOutfitIds.push(o.id);
    }

    const removedDemoItemIdSet = new Set(demoItemIds);
    const updatedUserOutfits: SavedOutfit[] = [];
    for (const outfit of currentOutfits) {
      if (outfit.isDemo) continue;
      const { nextSlots, changed } = stripDeletedIdsFromSlots(
        outfit.slots,
        removedDemoItemIdSet
      );
      if (changed) {
        updatedUserOutfits.push({
          ...outfit,
          slots: nextSlots,
          updatedAt: Date.now(),
        });
      }
    }

    try {
      await clearDemoAndUpdateOutfitsAtomic(
        demoItemIds,
        demoOutfitIds,
        updatedUserOutfits
      );

      for (const id of demoItemIds) {
        fullImageCacheRef.current.delete(id);
      }

      const updatedMap = new Map(updatedUserOutfits.map((o) => [o.id, o]));
      commitItems(currentItems.filter((it) => !it.isDemo));
      commitOutfits(
        currentOutfits
          .filter((o) => !o.isDemo)
          .map((o) => updatedMap.get(o.id) ?? o)
      );

      setError(null);
      refreshStorageEstimate();
      return {
        removedItems: demoItemIds.length,
        removedOutfits: demoOutfitIds.length,
        affectedUserOutfits: updatedUserOutfits.length,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '清除示範資料失敗。';
      setError(msg);
      throw new Error(msg);
    }
  }, [commitItems, commitOutfits, refreshStorageEstimate]);

  const exportJson = useCallback((): string => {
    return exportBackup(itemsRef.current, outfitsRef.current);
  }, []);

  const exportJsonAsync = useCallback(
    async (onProgress?: (pct: number) => void): Promise<string> => {
      onProgress?.(5);
      const currentItems = itemsRef.current;
      const currentOutfits = outfitsRef.current;
      const fullImagesMap = await getAllItemImagesMap();
      onProgress?.(35);

      const hydratedItems: ClothingItem[] = currentItems.map((it) => {
        const fullImg = fullImagesMap.get(it.id);
        return fullImg ? { ...it, imageDataUrl: fullImg } : it;
      });

      return exportBackupAsync(hydratedItems, currentOutfits, (pct) => {
        onProgress?.(35 + Math.round(pct * 0.65));
      });
    },
    []
  );

  const previewBackup = useCallback(async (file: File): Promise<BackupPreview> => {
    return previewBackupFile(file);
  }, []);

  const importJson = useCallback(
    async (
      file: File,
      mode: ImportBackupMode = 'merge',
      onProgress?: (pct: number) => void
    ): Promise<ImportBackupResult> => {
      const parsed = await parseBackupFile(
        file,
        (pct) => onProgress?.(Math.round(pct * 0.7)),
        { stripDanglingSlots: mode === 'replace' }
      );

      const metaItems: ClothingItem[] = [];
      const fullImages: StoredItemImage[] = [];

      for (const item of parsed.items) {
        const fullImage = item.imageDataUrl;
        const thumb = item.thumbnailDataUrl || fullImage;
        fullImages.push({
          id: item.id,
          imageDataUrl: fullImage,
          updatedAt: item.updatedAt,
        });
        metaItems.push({
          ...item,
          imageDataUrl: thumb,
          thumbnailDataUrl: thumb,
          hasFullImage: true,
        });
      }

      try {
        onProgress?.(80);
        if (mode === 'replace') {
          // 單一交易原子覆蓋：若寫入失敗或空間不足會自動回滾，絕不清空原衣櫥
          await replaceAllDataAtomic(metaItems, fullImages, parsed.outfits);
          fullImageCacheRef.current.clear();
          commitItems([...metaItems].sort((a, b) => b.createdAt - a.createdAt));
          commitOutfits([...parsed.outfits].sort((a, b) => b.createdAt - a.createdAt));
        } else {
          await putAllDataAtomic(metaItems, fullImages, parsed.outfits);
          for (const img of fullImages) {
            fullImageCacheRef.current.delete(img.id);
          }

          const mergedItems = new Map<string, ClothingItem>();
          for (const it of itemsRef.current) mergedItems.set(it.id, it);
          for (const it of metaItems) mergedItems.set(it.id, it);
          commitItems(
            Array.from(mergedItems.values()).sort((a, b) => b.createdAt - a.createdAt)
          );

          const mergedOutfits = new Map<string, SavedOutfit>();
          for (const o of outfitsRef.current) mergedOutfits.set(o.id, o);
          for (const o of parsed.outfits) mergedOutfits.set(o.id, o);
          commitOutfits(
            Array.from(mergedOutfits.values()).sort((a, b) => b.createdAt - a.createdAt)
          );
        }

        onProgress?.(100);
        setError(null);
        refreshStorageEstimate();
        return {
          importedItems: metaItems.length,
          importedOutfits: parsed.outfits.length,
          mode,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '匯入備份檔失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [commitItems, commitOutfits, refreshStorageEstimate]
  );

  return {
    items,
    outfits,
    itemById: derived.itemById,
    outfitById: derived.outfitById,
    itemsByCategory: derived.itemsByCategory,
    isLoading,
    error,
    hasDemoData: derived.hasDemoData,
    userItemCount: derived.userItemCount,
    demoItemCount: derived.demoItemCount,
    needsWashCount: derived.needsWashCount,
    totalWearCount: derived.totalWearCount,
    storagePersisted,
    storageEstimate,
    clearError,
    addItem,
    updateItem,
    duplicateItem,
    deleteItem,
    toggleWash,
    incrementWear,
    decrementWear,
    logOutfitWorn,
    getItemFullImage,
    saveOutfit,
    updateOutfit,
    deleteOutfit,
    loadDemoData,
    clearDemoData,
    exportJson,
    exportJsonAsync,
    previewBackup,
    importJson,
  };
}
