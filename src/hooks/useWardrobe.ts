import { useCallback, useEffect, useMemo, useState } from 'react';
import { exportBackup, parseBackupFile } from '../lib/backup';
import {
  checkStoragePersistence,
  clearAllStores,
  deleteItem as dbDeleteItem,
  deleteItemsByIds,
  deleteOutfit as dbDeleteOutfit,
  deleteOutfitsByIds,
  getAllItems,
  getAllOutfits,
  putItem,
  putItemsBatch,
  putOutfit,
  putOutfitsBatch,
} from '../lib/db';
import { createDemoItems, createDemoOutfits } from '../lib/demoData';
import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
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
  needsWash?: boolean;
  wearCount?: number;
  note?: string;
}

export type UpdateClothingItemPatch = Partial<
  Pick<
    ClothingItem,
    'name' | 'category' | 'color' | 'seasons' | 'imageDataUrl' | 'needsWash' | 'wearCount' | 'note'
  >
>;

export interface SaveOutfitInput {
  name: string;
  slots: OutfitSlots;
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
  isLoading: boolean;
  error: string | null;
  hasDemoData: boolean;
  userItemCount: number;
  demoItemCount: number;
  storagePersisted: boolean;
  addItem: (input: NewClothingItemInput) => Promise<ClothingItem>;
  updateItem: (id: string, patch: UpdateClothingItemPatch) => Promise<ClothingItem | null>;
  deleteItem: (id: string) => Promise<void>;
  toggleWash: (id: string) => Promise<void>;
  incrementWear: (id: string) => Promise<void>;
  decrementWear: (id: string) => Promise<void>;
  saveOutfit: (input: SaveOutfitInput) => Promise<SavedOutfit>;
  deleteOutfit: (id: string) => Promise<void>;
  loadDemoData: () => Promise<LoadDemoResult>;
  clearDemoData: () => Promise<ClearDemoResult>;
  exportJson: () => string;
  importJson: (file: File, mode?: ImportBackupMode) => Promise<ImportBackupResult>;
}

const SLOT_KEYS: (keyof OutfitSlots)[] = [
  'outerwearId',
  'topId',
  'bottomId',
  'shoesId',
  'accessoryId',
];

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function stripDeletedIdsFromSlots(
  slots: OutfitSlots,
  removedIds: Set<string>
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

export function useWardrobe(): UseWardrobeReturn {
  const [items, setItems] = useState<ClothingItem[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfit[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean>(false);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const [loadedItems, loadedOutfits, persisted] = await Promise.all([
          getAllItems(),
          getAllOutfits(),
          checkStoragePersistence(),
        ]);

        if (!active) return;

        loadedItems.sort((a, b) => b.createdAt - a.createdAt);
        loadedOutfits.sort((a, b) => b.createdAt - a.createdAt);

        setItems(loadedItems);
        setOutfits(loadedOutfits);
        setStoragePersisted(persisted);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : '無法讀取衣櫥資料，請重新整理頁面試試看。');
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
  }, []);

  const demoItemCount = useMemo(
    () => items.filter((item) => item.isDemo).length,
    [items]
  );

  const userItemCount = useMemo(
    () => items.filter((item) => !item.isDemo).length,
    [items]
  );

  const hasDemoData = useMemo(
    () => demoItemCount > 0 || outfits.some((outfit) => outfit.isDemo),
    [demoItemCount, outfits]
  );

  const addItem = useCallback(async (input: NewClothingItemInput): Promise<ClothingItem> => {
    const now = Date.now();
    const newItem: ClothingItem = {
      id: createId('item'),
      name: input.name.trim(),
      category: input.category,
      color: input.color,
      seasons: input.seasons,
      imageDataUrl: input.imageDataUrl,
      needsWash: input.needsWash ?? false,
      wearCount: input.wearCount ?? 0,
      note: input.note?.trim() ? input.note.trim() : undefined,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await putItem(newItem);
      setItems((prev) => [newItem, ...prev]);
      setError(null);
      return newItem;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '新增衣物失敗，請稍後再試。';
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const updateItem = useCallback(
    async (id: string, patch: UpdateClothingItemPatch): Promise<ClothingItem | null> => {
      const existing = items.find((it) => it.id === id);
      if (!existing) return null;

      const updated: ClothingItem = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        note:
          patch.note !== undefined
            ? patch.note.trim()
              ? patch.note.trim()
              : undefined
            : existing.note,
        updatedAt: Date.now(),
      };

      try {
        await putItem(updated);
        setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
        setError(null);
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '更新衣物資料失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [items]
  );

  const deleteItem = useCallback(
    async (id: string): Promise<void> => {
      const removedIds = new Set([id]);
      const affectedOutfits: SavedOutfit[] = [];

      for (const outfit of outfits) {
        const { nextSlots, changed } = stripDeletedIdsFromSlots(outfit.slots, removedIds);
        if (changed) {
          affectedOutfits.push({ ...outfit, slots: nextSlots });
        }
      }

      try {
        await dbDeleteItem(id);
        if (affectedOutfits.length > 0) {
          await putOutfitsBatch(affectedOutfits);
        }

        const affectedMap = new Map(affectedOutfits.map((o) => [o.id, o]));
        setItems((prev) => prev.filter((it) => it.id !== id));
        if (affectedOutfits.length > 0) {
          setOutfits((prev) => prev.map((o) => affectedMap.get(o.id) ?? o));
        }
        setError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '刪除衣物失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    [outfits]
  );

  const toggleWash = useCallback(
    async (id: string): Promise<void> => {
      const existing = items.find((it) => it.id === id);
      if (!existing) return;
      await updateItem(id, { needsWash: !existing.needsWash });
    },
    [items, updateItem]
  );

  const incrementWear = useCallback(
    async (id: string): Promise<void> => {
      const existing = items.find((it) => it.id === id);
      if (!existing) return;
      await updateItem(id, { wearCount: existing.wearCount + 1 });
    },
    [items, updateItem]
  );

  const decrementWear = useCallback(
    async (id: string): Promise<void> => {
      const existing = items.find((it) => it.id === id);
      if (!existing) return;
      await updateItem(id, { wearCount: Math.max(0, existing.wearCount - 1) });
    },
    [items, updateItem]
  );

  const saveOutfit = useCallback(async (input: SaveOutfitInput): Promise<SavedOutfit> => {
    const newOutfit: SavedOutfit = {
      id: createId('outfit'),
      name: input.name.trim(),
      slots: { ...input.slots },
      isDemo: false,
      createdAt: Date.now(),
    };

    try {
      await putOutfit(newOutfit);
      setOutfits((prev) => [newOutfit, ...prev]);
      setError(null);
      return newOutfit;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '儲存穿搭失敗。';
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const deleteOutfit = useCallback(async (id: string): Promise<void> => {
    try {
      await dbDeleteOutfit(id);
      setOutfits((prev) => prev.filter((o) => o.id !== id));
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '刪除穿搭失敗。';
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const loadDemoData = useCallback(async (): Promise<LoadDemoResult> => {
    const demoItems = createDemoItems();
    const demoOutfits = createDemoOutfits();

    const existingItemIds = new Set(items.map((it) => it.id));
    const existingOutfitIds = new Set(outfits.map((o) => o.id));

    const addedItems = demoItems.filter((it) => !existingItemIds.has(it.id)).length;
    const addedOutfits = demoOutfits.filter((o) => !existingOutfitIds.has(o.id)).length;

    try {
      await Promise.all([putItemsBatch(demoItems), putOutfitsBatch(demoOutfits)]);

      setItems((prev) => {
        const demoIds = new Set(demoItems.map((d) => d.id));
        const kept = prev.filter((it) => !demoIds.has(it.id));
        return [...kept, ...demoItems].sort((a, b) => b.createdAt - a.createdAt);
      });

      setOutfits((prev) => {
        const demoIds = new Set(demoOutfits.map((d) => d.id));
        const kept = prev.filter((o) => !demoIds.has(o.id));
        return [...kept, ...demoOutfits].sort((a, b) => b.createdAt - a.createdAt);
      });

      setError(null);
      return { addedItems, addedOutfits };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '載入示範資料失敗。';
      setError(msg);
      throw new Error(msg);
    }
  }, [items, outfits]);

  const clearDemoData = useCallback(async (): Promise<ClearDemoResult> => {
    const demoItems = items.filter((it) => it.isDemo);
    const demoOutfits = outfits.filter((o) => o.isDemo);

    const demoItemIds = demoItems.map((it) => it.id);
    const demoOutfitIds = demoOutfits.map((o) => o.id);
    const removedDemoItemIdSet = new Set(demoItemIds);

    // Preserve user-created outfits, stripping ONLY slots that pointed to deleted demo items
    const updatedUserOutfits: SavedOutfit[] = [];
    for (const outfit of outfits) {
      if (outfit.isDemo) continue;
      const { nextSlots, changed } = stripDeletedIdsFromSlots(
        outfit.slots,
        removedDemoItemIdSet
      );
      if (changed) {
        updatedUserOutfits.push({ ...outfit, slots: nextSlots });
      }
    }

    try {
      await Promise.all([
        deleteItemsByIds(demoItemIds),
        deleteOutfitsByIds(demoOutfitIds),
        putOutfitsBatch(updatedUserOutfits),
      ]);

      const updatedMap = new Map(updatedUserOutfits.map((o) => [o.id, o]));
      setItems((prev) => prev.filter((it) => !it.isDemo));
      setOutfits((prev) =>
        prev
          .filter((o) => !o.isDemo)
          .map((o) => updatedMap.get(o.id) ?? o)
      );

      setError(null);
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
  }, [items, outfits]);

  const exportJson = useCallback((): string => {
    return exportBackup(items, outfits);
  }, [items, outfits]);

  const importJson = useCallback(
    async (file: File, mode: ImportBackupMode = 'merge'): Promise<ImportBackupResult> => {
      const parsed = await parseBackupFile(file);

      try {
        if (mode === 'replace') {
          await clearAllStores();
          await Promise.all([
            putItemsBatch(parsed.items),
            putOutfitsBatch(parsed.outfits),
          ]);

          setItems([...parsed.items].sort((a, b) => b.createdAt - a.createdAt));
          setOutfits([...parsed.outfits].sort((a, b) => b.createdAt - a.createdAt));
        } else {
          await Promise.all([
            putItemsBatch(parsed.items),
            putOutfitsBatch(parsed.outfits),
          ]);

          setItems((prev) => {
            const map = new Map<string, ClothingItem>();
            for (const it of prev) map.set(it.id, it);
            for (const it of parsed.items) map.set(it.id, it);
            return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
          });

          setOutfits((prev) => {
            const map = new Map<string, SavedOutfit>();
            for (const o of prev) map.set(o.id, o);
            for (const o of parsed.outfits) map.set(o.id, o);
            return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
          });
        }

        setError(null);
        return {
          importedItems: parsed.items.length,
          importedOutfits: parsed.outfits.length,
          mode,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '匯入備份檔失敗。';
        setError(msg);
        throw new Error(msg);
      }
    },
    []
  );

  return {
    items,
    outfits,
    isLoading,
    error,
    hasDemoData,
    userItemCount,
    demoItemCount,
    storagePersisted,
    addItem,
    updateItem,
    deleteItem,
    toggleWash,
    incrementWear,
    decrementWear,
    saveOutfit,
    deleteOutfit,
    loadDemoData,
    clearDemoData,
    exportJson,
    importJson,
  };
}
