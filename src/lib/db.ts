import type { ClothingItem, SavedOutfit } from '../types/wardrobe';

const DB_NAME = 'wardrobe-studio-db';
const DB_VERSION = 2;
const ITEMS_STORE = 'items';
const ITEM_IMAGES_STORE = 'item_images';
const OUTFITS_STORE = 'outfits';

export interface StoredItemImage {
  id: string;
  imageDataUrl: string;
  updatedAt: number;
}

export interface StorageEstimate {
  usage: number;
  quota: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let persistenceRequested = false;

function formatDbError(err: unknown, fallback: string): Error {
  if (err instanceof DOMException) {
    if (err.name === 'QuotaExceededError') {
      return new Error('本機儲存空間已滿，建議先匯出備份或刪除不需要的衣物照片。');
    }
    if (err.name === 'AbortError') {
      return new Error(err.message || '資料庫操作已取消，資料未受影響。');
    }
  }
  if (err && typeof err === 'object') {
    const maybeErr = err as { name?: string; message?: string };
    if (
      maybeErr.name === 'QuotaExceededError' ||
      maybeErr.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    ) {
      return new Error('本機儲存空間已滿，建議先匯出備份或刪除不需要的衣物照片。');
    }
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      return new Error(maybeErr.message);
    }
  }
  return new Error(fallback);
}

function requestPersistenceOnce(): void {
  if (persistenceRequested) return;
  persistenceRequested = true;
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => false);
  }
}

export async function checkStoragePersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return false;
  }
  try {
    if (navigator.storage.persisted) {
      const alreadyPersisted = await navigator.storage.persisted();
      if (alreadyPersisted) return true;
    }
    if (navigator.storage.persist) {
      return await navigator.storage.persist();
    }
    return false;
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<StorageEstimate | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      usage: typeof estimate.usage === 'number' && Number.isFinite(estimate.usage)
        ? estimate.usage
        : 0,
      quota: typeof estimate.quota === 'number' && Number.isFinite(estimate.quota)
        ? estimate.quota
        : 0,
    };
  } catch {
    return null;
  }
}

function ensureIndexes(
  store: IDBObjectStore,
  indexes: ReadonlyArray<{ name: string; keyPath: string }>
): void {
  for (const idx of indexes) {
    if (!store.indexNames.contains(idx.name)) {
      store.createIndex(idx.name, idx.keyPath, { unique: false });
    }
  }
}

function migrateV1ToV2(tx: IDBTransaction): void {
  const itemsStore = tx.objectStore(ITEMS_STORE);
  const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
  const cursorReq = itemsStore.openCursor();

  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (!cursor) return;

    const record = cursor.value as ClothingItem | undefined;
    if (record && typeof record.id === 'string') {
      const existingFull = record.imageDataUrl;
      const hasImage = typeof existingFull === 'string' && existingFull.length > 0;
      const nextThumb =
        typeof record.thumbnailDataUrl === 'string' && record.thumbnailDataUrl.length > 0
          ? record.thumbnailDataUrl
          : undefined;

      if (hasImage) {
        imagesStore.put({
          id: record.id,
          imageDataUrl: existingFull,
          updatedAt:
            typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
              ? record.updatedAt
              : Date.now(),
        } satisfies StoredItemImage);
      }

      const migratedRecord: ClothingItem = {
        ...record,
        hasFullImage: hasImage || Boolean(record.hasFullImage),
        ...(nextThumb
          ? {
              thumbnailDataUrl: nextThumb,
              imageDataUrl: nextThumb,
            }
          : {}),
      };
      cursor.update(migratedRecord);
    }

    cursor.continue();
  };
}

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  requestPersistenceOnce();

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('目前瀏覽器不支援本機資料庫（IndexedDB）。'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;

      let itemsStore: IDBObjectStore;
      if (!db.objectStoreNames.contains(ITEMS_STORE)) {
        itemsStore = db.createObjectStore(ITEMS_STORE, { keyPath: 'id' });
      } else {
        itemsStore = tx!.objectStore(ITEMS_STORE);
      }
      ensureIndexes(itemsStore, [
        { name: 'category', keyPath: 'category' },
        { name: 'createdAt', keyPath: 'createdAt' },
        { name: 'isDemo', keyPath: 'isDemo' },
      ]);

      if (!db.objectStoreNames.contains(ITEM_IMAGES_STORE)) {
        db.createObjectStore(ITEM_IMAGES_STORE, { keyPath: 'id' });
      }

      let outfitsStore: IDBObjectStore;
      if (!db.objectStoreNames.contains(OUTFITS_STORE)) {
        outfitsStore = db.createObjectStore(OUTFITS_STORE, { keyPath: 'id' });
      } else {
        outfitsStore = tx!.objectStore(OUTFITS_STORE);
      }
      ensureIndexes(outfitsStore, [{ name: 'createdAt', keyPath: 'createdAt' }]);

      // 舊版 v1 -> v2 零資料遺失拆分遷移（完整原圖搬到 item_images）
      if (event.oldVersion > 0 && event.oldVersion < 2 && tx) {
        migrateV1ToV2(tx);
      }
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('資料庫正在升級中，請關閉其他已開啟的電子衣櫥分頁後再試一次。'));
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(formatDbError(request.error, '無法開啟本機衣櫥資料庫。'));
    };
  });

  return dbPromise;
}

function runTransaction<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(storeNames, mode);
        } catch (err) {
          dbPromise = null;
          reject(formatDbError(err, '無法建立資料庫交易。'));
          return;
        }

        let resultValue: T;
        let hasResult = false;
        let settled = false;

        const safeReject = (err: unknown, fallback: string) => {
          if (settled) return;
          settled = true;
          reject(formatDbError(err, fallback));
        };

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(hasResult ? resultValue : (undefined as T));
        };
        tx.onerror = () => {
          safeReject(tx.error, '資料庫讀寫發生錯誤。');
        };
        tx.onabort = () => {
          safeReject(tx.error, '資料庫操作已取消。');
        };

        let executorOutput: Promise<T> | T;
        try {
          executorOutput = executor(tx);
        } catch (err) {
          try {
            tx.abort();
          } catch {
            // ignore abort error
          }
          safeReject(err, '資料庫操作發生預期外錯誤。');
          return;
        }

        Promise.resolve(executorOutput)
          .then((res) => {
            resultValue = res;
            hasResult = true;
          })
          .catch((err) => {
            try {
              tx.abort();
            } catch {
              // ignore abort error
            }
            safeReject(err, '資料庫讀寫發生錯誤。');
          });
      })
  );
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(formatDbError(req.error, '資料庫請求失敗。'));
  });
}

export async function getAllItems(): Promise<ClothingItem[]> {
  return runTransaction(ITEMS_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(ITEMS_STORE);
    return reqToPromise(store.getAll() as IDBRequest<ClothingItem[]>);
  });
}

export async function getItemById(id: string): Promise<ClothingItem | undefined> {
  return runTransaction(ITEMS_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(ITEMS_STORE);
    return reqToPromise(store.get(id) as IDBRequest<ClothingItem | undefined>);
  });
}

export async function getItemImage(id: string): Promise<string | null> {
  return runTransaction(ITEM_IMAGES_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(ITEM_IMAGES_STORE);
    return reqToPromise(store.get(id) as IDBRequest<StoredItemImage | undefined>).then(
      (record) => record?.imageDataUrl ?? null
    );
  });
}

export async function getItemImagesBatch(ids: string[]): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) return new Map();

  return runTransaction(ITEM_IMAGES_STORE, 'readonly', async (tx) => {
    const store = tx.objectStore(ITEM_IMAGES_STORE);
    const map = new Map<string, string>();
    const results = await Promise.all(
      uniqueIds.map((id) =>
        reqToPromise(store.get(id) as IDBRequest<StoredItemImage | undefined>)
      )
    );
    for (const record of results) {
      if (record && typeof record.imageDataUrl === 'string') {
        map.set(record.id, record.imageDataUrl);
      }
    }
    return map;
  });
}

export async function getAllItemImagesMap(): Promise<Map<string, string>> {
  return runTransaction(ITEM_IMAGES_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(ITEM_IMAGES_STORE);
    return reqToPromise(store.getAll() as IDBRequest<StoredItemImage[]>).then((records) => {
      const map = new Map<string, string>();
      for (const record of records) {
        if (record && typeof record.imageDataUrl === 'string') {
          map.set(record.id, record.imageDataUrl);
        }
      }
      return map;
    });
  });
}

/** 僅寫入衣物中繼資料（含輕量縮圖），不會動到 item_images 完整原圖 */
export async function putItem(item: ClothingItem): Promise<void> {
  await runTransaction(ITEMS_STORE, 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).put(item);
  });
}

/** 原子性同時寫入衣物中繼資料與完整原圖 */
export async function putItemWithImageAtomic(
  item: ClothingItem,
  fullImageDataUrl: string
): Promise<void> {
  await runTransaction([ITEMS_STORE, ITEM_IMAGES_STORE], 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).put(item);
    tx.objectStore(ITEM_IMAGES_STORE).put({
      id: item.id,
      imageDataUrl: fullImageDataUrl,
      updatedAt: item.updatedAt,
    } satisfies StoredItemImage);
  });
}

export async function deleteItem(id: string): Promise<void> {
  await runTransaction([ITEMS_STORE, ITEM_IMAGES_STORE], 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).delete(id);
    tx.objectStore(ITEM_IMAGES_STORE).delete(id);
  });
}

/** 原子性刪除衣物、完整原圖，並更新受影響的穿搭欄位 */
export async function deleteItemAndUpdateOutfitsAtomic(
  id: string,
  affectedOutfits: SavedOutfit[]
): Promise<void> {
  await runTransaction(
    [ITEMS_STORE, ITEM_IMAGES_STORE, OUTFITS_STORE],
    'readwrite',
    (tx) => {
      tx.objectStore(ITEMS_STORE).delete(id);
      tx.objectStore(ITEM_IMAGES_STORE).delete(id);
      if (affectedOutfits.length > 0) {
        const outfitsStore = tx.objectStore(OUTFITS_STORE);
        for (const outfit of affectedOutfits) {
          outfitsStore.put(outfit);
        }
      }
    }
  );
}

export async function putItemsBatch(items: ClothingItem[]): Promise<void> {
  if (items.length === 0) return;
  await runTransaction(ITEMS_STORE, 'readwrite', (tx) => {
    const store = tx.objectStore(ITEMS_STORE);
    for (const item of items) {
      store.put(item);
    }
  });
}

export async function putItemsWithImagesBatchAtomic(
  items: ClothingItem[],
  fullImages: StoredItemImage[]
): Promise<void> {
  if (items.length === 0 && fullImages.length === 0) return;
  await runTransaction([ITEMS_STORE, ITEM_IMAGES_STORE], 'readwrite', (tx) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
    for (const item of items) {
      itemsStore.put(item);
    }
    for (const img of fullImages) {
      imagesStore.put(img);
    }
  });
}

export async function deleteItemsByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await runTransaction([ITEMS_STORE, ITEM_IMAGES_STORE], 'readwrite', (tx) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
    for (const id of ids) {
      itemsStore.delete(id);
      imagesStore.delete(id);
    }
  });
}

export async function getAllOutfits(): Promise<SavedOutfit[]> {
  return runTransaction(OUTFITS_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(OUTFITS_STORE);
    return reqToPromise(store.getAll() as IDBRequest<SavedOutfit[]>);
  });
}

export async function putOutfit(outfit: SavedOutfit): Promise<void> {
  await runTransaction(OUTFITS_STORE, 'readwrite', (tx) => {
    tx.objectStore(OUTFITS_STORE).put(outfit);
  });
}

export async function deleteOutfit(id: string): Promise<void> {
  await runTransaction(OUTFITS_STORE, 'readwrite', (tx) => {
    tx.objectStore(OUTFITS_STORE).delete(id);
  });
}

export async function putOutfitsBatch(outfits: SavedOutfit[]): Promise<void> {
  if (outfits.length === 0) return;
  await runTransaction(OUTFITS_STORE, 'readwrite', (tx) => {
    const store = tx.objectStore(OUTFITS_STORE);
    for (const outfit of outfits) {
      store.put(outfit);
    }
  });
}

export async function deleteOutfitsByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await runTransaction(OUTFITS_STORE, 'readwrite', (tx) => {
    const store = tx.objectStore(OUTFITS_STORE);
    for (const id of ids) {
      store.delete(id);
    }
  });
}

/** 原子性清除示範資料並修補使用者自建穿搭中指向示範衣物的欄位 */
export async function clearDemoAndUpdateOutfitsAtomic(
  demoItemIds: string[],
  demoOutfitIds: string[],
  updatedUserOutfits: SavedOutfit[]
): Promise<void> {
  if (
    demoItemIds.length === 0 &&
    demoOutfitIds.length === 0 &&
    updatedUserOutfits.length === 0
  ) {
    return;
  }

  await runTransaction(
    [ITEMS_STORE, ITEM_IMAGES_STORE, OUTFITS_STORE],
    'readwrite',
    (tx) => {
      const itemsStore = tx.objectStore(ITEMS_STORE);
      const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
      const outfitsStore = tx.objectStore(OUTFITS_STORE);

      for (const id of demoItemIds) {
        itemsStore.delete(id);
        imagesStore.delete(id);
      }
      for (const id of demoOutfitIds) {
        outfitsStore.delete(id);
      }
      for (const outfit of updatedUserOutfits) {
        outfitsStore.put(outfit);
      }
    }
  );
}

/** 原子性批次寫入衣物中繼資料、原圖與穿搭 */
export async function putAllDataAtomic(
  items: ClothingItem[],
  fullImages: StoredItemImage[],
  outfits: SavedOutfit[]
): Promise<void> {
  if (items.length === 0 && fullImages.length === 0 && outfits.length === 0) return;
  await runTransaction(
    [ITEMS_STORE, ITEM_IMAGES_STORE, OUTFITS_STORE],
    'readwrite',
    (tx) => {
      const itemsStore = tx.objectStore(ITEMS_STORE);
      const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
      const outfitsStore = tx.objectStore(OUTFITS_STORE);

      for (const item of items) itemsStore.put(item);
      for (const img of fullImages) imagesStore.put(img);
      for (const outfit of outfits) outfitsStore.put(outfit);
    }
  );
}

/** 原子性完整覆蓋（單一交易內先清空再寫入；若失敗或空間不足會自動回滾，不會清空使用者原資料） */
export async function replaceAllDataAtomic(
  items: ClothingItem[],
  fullImages: StoredItemImage[],
  outfits: SavedOutfit[]
): Promise<void> {
  await runTransaction(
    [ITEMS_STORE, ITEM_IMAGES_STORE, OUTFITS_STORE],
    'readwrite',
    (tx) => {
      const itemsStore = tx.objectStore(ITEMS_STORE);
      const imagesStore = tx.objectStore(ITEM_IMAGES_STORE);
      const outfitsStore = tx.objectStore(OUTFITS_STORE);

      itemsStore.clear();
      imagesStore.clear();
      outfitsStore.clear();

      for (const item of items) itemsStore.put(item);
      for (const img of fullImages) imagesStore.put(img);
      for (const outfit of outfits) outfitsStore.put(outfit);
    }
  );
}

export async function clearAllStores(): Promise<void> {
  await runTransaction(
    [ITEMS_STORE, ITEM_IMAGES_STORE, OUTFITS_STORE],
    'readwrite',
    (tx) => {
      tx.objectStore(ITEMS_STORE).clear();
      tx.objectStore(ITEM_IMAGES_STORE).clear();
      tx.objectStore(OUTFITS_STORE).clear();
    }
  );
}
