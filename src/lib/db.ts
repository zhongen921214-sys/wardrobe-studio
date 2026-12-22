import type { ClothingItem, SavedOutfit } from '../types/wardrobe';

const DB_NAME = 'wardrobe-studio-db';
const DB_VERSION = 1;
const ITEMS_STORE = 'items';
const OUTFITS_STORE = 'outfits';

let dbPromise: Promise<IDBDatabase> | null = null;
let persistenceRequested = false;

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

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  requestPersistenceOnce();

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('目前瀏覽器不支援本機資料庫（IndexedDB）。'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ITEMS_STORE)) {
        db.createObjectStore(ITEMS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(OUTFITS_STORE)) {
        db.createObjectStore(OUTFITS_STORE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('無法開啟本機衣櫥資料庫。'));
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
        const tx = db.transaction(storeNames, mode);
        let resultValue: T;
        let hasResult = false;

        tx.oncomplete = () => {
          resolve(hasResult ? resultValue : (undefined as T));
        };
        tx.onerror = () => {
          reject(tx.error ?? new Error('資料庫讀寫發生錯誤。'));
        };
        tx.onabort = () => {
          reject(tx.error ?? new Error('資料庫操作已取消。'));
        };

        Promise.resolve(executor(tx))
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
            reject(err);
          });
      })
  );
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('資料庫請求失敗。'));
  });
}

export async function getAllItems(): Promise<ClothingItem[]> {
  return runTransaction(ITEMS_STORE, 'readonly', (tx) => {
    const store = tx.objectStore(ITEMS_STORE);
    return reqToPromise(store.getAll() as IDBRequest<ClothingItem[]>);
  });
}

export async function putItem(item: ClothingItem): Promise<void> {
  await runTransaction(ITEMS_STORE, 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).put(item);
  });
}

export async function deleteItem(id: string): Promise<void> {
  await runTransaction(ITEMS_STORE, 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).delete(id);
  });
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

export async function deleteItemsByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await runTransaction(ITEMS_STORE, 'readwrite', (tx) => {
    const store = tx.objectStore(ITEMS_STORE);
    for (const id of ids) {
      store.delete(id);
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

export async function clearAllStores(): Promise<void> {
  await runTransaction([ITEMS_STORE, OUTFITS_STORE], 'readwrite', (tx) => {
    tx.objectStore(ITEMS_STORE).clear();
    tx.objectStore(OUTFITS_STORE).clear();
  });
}
