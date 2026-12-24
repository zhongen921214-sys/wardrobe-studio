/**
 * 有界 LRU 影像快取與預載入工具。
 * - 原始像素快取：切換燈光／去背／容許度時免去重複解碼，互動預覽加速 15–30x。
 * - ObjectURL 參照計數池：安全回收 Blob URL，避免記憶體洩漏。
 * - 預載入去重集合：避免重複建立 Image 請求。
 */

export interface CachedRawPixels {
  width: number;
  height: number;
  /** 不可直接傳入 Worker transfer（傳遞前須 slice 複製） */
  pixels: Uint8ClampedArray;
  byteLength: number;
}

const MAX_RAW_ENTRIES = 6;
const MAX_RAW_BYTES = 16 * 1024 * 1024; // 16MB 上限，兼顧手機記憶體安全
const MAX_PRELOAD_ENTRIES = 240;

const rawPixelCache = new Map<string, CachedRawPixels>();
let rawCacheBytes = 0;

const preloadedUrls = new Set<string>();

interface ManagedObjectUrl {
  url: string;
  refCount: number;
}
const objectUrlPool = new Map<string, ManagedObjectUrl>();

/**
 * 產生低成本的字串指紋（避免對百 KB base64 全文做雜湊）
 */
export function makeSourceKey(source: string, maxDim: number): string {
  const len = source.length;
  const head = source.slice(0, 64);
  const mid = source.slice(len >> 1, (len >> 1) + 32);
  const tail = source.slice(Math.max(0, len - 64));
  return `${maxDim}|${len}|${head}|${mid}|${tail}`;
}

export function getCachedRawPixels(key: string): CachedRawPixels | null {
  const entry = rawPixelCache.get(key);
  if (!entry) return null;
  // LRU：移動至最新位置
  rawPixelCache.delete(key);
  rawPixelCache.set(key, entry);
  return entry;
}

export function setCachedRawPixels(
  key: string,
  width: number,
  height: number,
  pixels: Uint8ClampedArray
): void {
  const byteLength = pixels.byteLength;
  if (byteLength > MAX_RAW_BYTES) return;

  const existing = rawPixelCache.get(key);
  if (existing) {
    rawCacheBytes -= existing.byteLength;
    rawPixelCache.delete(key);
  }

  while (
    rawPixelCache.size >= MAX_RAW_ENTRIES ||
    rawCacheBytes + byteLength > MAX_RAW_BYTES
  ) {
    const oldestKey = rawPixelCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = rawPixelCache.get(oldestKey);
    if (oldest) rawCacheBytes -= oldest.byteLength;
    rawPixelCache.delete(oldestKey);
  }

  rawPixelCache.set(key, { width, height, pixels, byteLength });
  rawCacheBytes += byteLength;
}

export function acquireObjectUrl(key: string, blob: Blob): string {
  const existing = objectUrlPool.get(key);
  if (existing) {
    existing.refCount += 1;
    return existing.url;
  }
  const url = URL.createObjectURL(blob);
  objectUrlPool.set(key, { url, refCount: 1 });
  return url;
}

export function releaseObjectUrl(key: string): void {
  const existing = objectUrlPool.get(key);
  if (!existing) return;
  existing.refCount -= 1;
  if (existing.refCount <= 0) {
    URL.revokeObjectURL(existing.url);
    objectUrlPool.delete(key);
  }
}

export function preloadImageUrl(src: string): void {
  if (!src || typeof Image === 'undefined' || preloadedUrls.has(src)) return;
  if (preloadedUrls.size >= MAX_PRELOAD_ENTRIES) {
    const first = preloadedUrls.values().next().value;
    if (first !== undefined) preloadedUrls.delete(first);
  }
  preloadedUrls.add(src);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
  } catch {
    // 預載失敗不影響主流程
  }
}

export function clearAllImageCaches(): void {
  rawPixelCache.clear();
  rawCacheBytes = 0;
  preloadedUrls.clear();
  for (const entry of objectUrlPool.values()) {
    URL.revokeObjectURL(entry.url);
  }
  objectUrlPool.clear();
}
