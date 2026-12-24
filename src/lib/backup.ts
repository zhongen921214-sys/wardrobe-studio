import {
  SLOT_KEYS,
  VALID_CATEGORY_SET,
  VALID_COLOR_SET,
  VALID_SEASON_SET,
} from '../constants/wardrobe';
import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  OutfitLayerTransform,
  OutfitLayout,
  OutfitSlots,
  SavedOutfit,
  Season,
  WardrobeBackup,
} from '../types/wardrobe';

export const BACKUP_SCHEMA_VERSION = 1;
const REVOKE_URL_DELAY_MS = 30_000;
const CHUNK_YIELD_INTERVAL = 25;

export interface BackupPreview {
  schemaVersion: number;
  exportedAt: string;
  itemCount: number;
  outfitCount: number;
  sizeBytes: number;
}

export interface ParseBackupOptions {
  /** 是否清除指向不存在衣物 ID 的穿搭欄位（replace 模式建議 true，merge 模式建議 false） */
  stripDanglingSlots?: boolean;
}

function formatLocalDateForFilename(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_URL_DELAY_MS);
}

/** 精簡無縮排序列化（大幅減少記憶體峰值與字串建立時間） */
export function serializeBackupCompact(
  items: ClothingItem[],
  outfits: SavedOutfit[]
): string {
  const payload: WardrobeBackup = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    items,
    outfits,
  };
  return JSON.stringify(payload);
}

function buildCompactChunksSync(
  items: ClothingItem[],
  outfits: SavedOutfit[]
): string[] {
  const chunks: string[] = [
    `{"schemaVersion":${BACKUP_SCHEMA_VERSION},"exportedAt":${JSON.stringify(
      new Date().toISOString()
    )},"items":[`,
  ];

  for (let i = 0; i < items.length; i++) {
    if (i > 0) chunks.push(',');
    chunks.push(JSON.stringify(items[i]));
  }

  chunks.push('],"outfits":[');
  for (let i = 0; i < outfits.length; i++) {
    if (i > 0) chunks.push(',');
    chunks.push(JSON.stringify(outfits[i]));
  }
  chunks.push(']}');
  return chunks;
}

export function exportBackup(items: ClothingItem[], outfits: SavedOutfit[]): string {
  const chunks = buildCompactChunksSync(items, outfits);
  const blob = new Blob(chunks, { type: 'application/json;charset=utf-8' });
  const filename = `wardrobe-backup-${formatLocalDateForFilename(new Date())}.json`;
  triggerBlobDownload(blob, filename);
  return filename;
}

/** 非同步分段建立備份 Blob，降低主執行緒卡頓並回報進度（0..100） */
export async function exportBackupAsync(
  items: ClothingItem[],
  outfits: SavedOutfit[],
  onProgress?: (pct: number) => void
): Promise<string> {
  const total = Math.max(1, items.length + outfits.length);
  const chunks: string[] = [
    `{"schemaVersion":${BACKUP_SCHEMA_VERSION},"exportedAt":${JSON.stringify(
      new Date().toISOString()
    )},"items":[`,
  ];

  for (let i = 0; i < items.length; i++) {
    if (i > 0) chunks.push(',');
    chunks.push(JSON.stringify(items[i]));
    if ((i + 1) % CHUNK_YIELD_INTERVAL === 0) {
      onProgress?.(Math.min(95, Math.round(((i + 1) / total) * 95)));
      await yieldToEventLoop();
    }
  }

  chunks.push('],"outfits":[');
  for (let i = 0; i < outfits.length; i++) {
    if (i > 0) chunks.push(',');
    chunks.push(JSON.stringify(outfits[i]));
    if ((i + 1) % CHUNK_YIELD_INTERVAL === 0) {
      onProgress?.(Math.min(98, Math.round(((items.length + i + 1) / total) * 95)));
      await yieldToEventLoop();
    }
  }
  chunks.push(']}');

  const blob = new Blob(chunks, { type: 'application/json;charset=utf-8' });
  const filename = `wardrobe-backup-${formatLocalDateForFilename(new Date())}.json`;
  triggerBlobDownload(blob, filename);
  onProgress?.(100);
  return filename;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidImageDataUrl(val: unknown): val is string {
  return typeof val === 'string' && val.startsWith('data:image/') && val.length > 16;
}

function normalizeTimestamp(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0
    ? Math.floor(val)
    : fallback;
}

function normalizeLayout(rawLayout: unknown): OutfitLayout | undefined {
  if (!isRecord(rawLayout)) return undefined;
  const layout: OutfitLayout = {};
  let hasAny = false;

  for (const key of Object.keys(rawLayout) as ClothingCategory[]) {
    if (!VALID_CATEGORY_SET.has(key)) continue;
    const rawTransform = rawLayout[key];
    if (!isRecord(rawTransform)) continue;

    const x = typeof rawTransform.x === 'number' && Number.isFinite(rawTransform.x)
      ? Math.max(-100, Math.min(100, rawTransform.x))
      : 0;
    const y = typeof rawTransform.y === 'number' && Number.isFinite(rawTransform.y)
      ? Math.max(-100, Math.min(100, rawTransform.y))
      : 0;
    const scale =
      typeof rawTransform.scale === 'number' && Number.isFinite(rawTransform.scale)
        ? Math.max(0.5, Math.min(1.8, rawTransform.scale))
        : 1;
    const transform: OutfitLayerTransform = { x, y, scale };
    if (typeof rawTransform.z === 'number' && Number.isFinite(rawTransform.z)) {
      transform.z = Math.floor(rawTransform.z);
    }

    layout[key] = transform;
    hasAny = true;
  }

  return hasAny ? layout : undefined;
}

function validateItem(raw: unknown, index: number, now: number): ClothingItem {
  if (!isRecord(raw)) {
    throw new Error(`備份檔第 ${index + 1} 件衣物格式不正確。`);
  }

  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`備份檔第 ${index + 1} 件衣物缺少有效的 ID。`);
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(`備份檔第 ${index + 1} 件衣物缺少名稱。`);
  }
  const id = raw.id.trim();
  const name = raw.name.trim();

  if (!VALID_CATEGORY_SET.has(raw.category as ClothingCategory)) {
    throw new Error(`備份檔衣物「${name}」的分類無法辨識。`);
  }
  if (!VALID_COLORS_CHECK(raw.color)) {
    throw new Error(`備份檔衣物「${name}」的顏色無法辨識。`);
  }
  if (!Array.isArray(raw.seasons)) {
    throw new Error(`備份檔衣物「${name}」的季節資料格式錯誤。`);
  }
  const seasons = Array.from(
    new Set(raw.seasons.filter((s): s is Season => VALID_SEASON_SET.has(s as Season)))
  );
  if (!isValidImageDataUrl(raw.imageDataUrl)) {
    throw new Error(`備份檔衣物「${name}」缺少有效的圖片資料。`);
  }

  const trimmedNote =
    typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined;
  const thumbnailDataUrl = isValidImageDataUrl(raw.thumbnailDataUrl)
    ? raw.thumbnailDataUrl
    : undefined;
  const lastWornAt =
    typeof raw.lastWornAt === 'number' && Number.isFinite(raw.lastWornAt) && raw.lastWornAt >= 0
      ? Math.floor(raw.lastWornAt)
      : undefined;

  return {
    id,
    name,
    category: raw.category as ClothingCategory,
    color: raw.color as ClothingColor,
    seasons,
    imageDataUrl: raw.imageDataUrl,
    ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
    ...(typeof raw.hasFullImage === 'boolean' ? { hasFullImage: raw.hasFullImage } : {}),
    needsWash: Boolean(raw.needsWash),
    wearCount:
      typeof raw.wearCount === 'number' && Number.isFinite(raw.wearCount) && raw.wearCount >= 0
        ? Math.floor(raw.wearCount)
        : 0,
    ...(lastWornAt !== undefined ? { lastWornAt } : {}),
    note: trimmedNote,
    isDemo: Boolean(raw.isDemo),
    createdAt: normalizeTimestamp(raw.createdAt, now),
    updatedAt: normalizeTimestamp(raw.updatedAt, now),
  };
}

function VALID_COLORS_CHECK(val: unknown): val is ClothingColor {
  return VALID_COLOR_SET.has(val as ClothingColor);
}

function normalizeSlots(
  rawSlots: unknown,
  validItemIds?: ReadonlySet<string>
): OutfitSlots {
  if (!isRecord(rawSlots)) {
    return {};
  }
  const cleanId = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const trimmed = v.trim();
    if (!trimmed) return null;
    if (validItemIds && !validItemIds.has(trimmed)) return null;
    return trimmed;
  };

  const result: OutfitSlots = {};
  for (const key of SLOT_KEYS) {
    result[key] = cleanId(rawSlots[key]);
  }
  return result;
}

function validateOutfit(
  raw: unknown,
  index: number,
  now: number,
  validItemIds?: ReadonlySet<string>
): SavedOutfit {
  if (!isRecord(raw)) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭格式不正確。`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭缺少有效的 ID。`);
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭缺少名稱。`);
  }

  const layout = normalizeLayout(raw.layout);
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt >= 0
      ? Math.floor(raw.updatedAt)
      : undefined;

  return {
    id: raw.id.trim(),
    name: raw.name.trim(),
    slots: normalizeSlots(raw.slots, validItemIds),
    ...(layout ? { layout } : {}),
    isDemo: Boolean(raw.isDemo),
    createdAt: normalizeTimestamp(raw.createdAt, now),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

function validateBackupEnvelope(parsed: unknown): {
  schemaVersion: number;
  exportedAt: string;
  rawItems: unknown[];
  rawOutfits: unknown[];
} {
  if (!isRecord(parsed)) {
    throw new Error('備份檔格式不正確，無法辨識內容。');
  }
  if (typeof parsed.schemaVersion !== 'number' || !Number.isFinite(parsed.schemaVersion) || parsed.schemaVersion < 1) {
    throw new Error('備份檔缺少版本資訊（schemaVersion），可能不是本應用的備份檔。');
  }
  if (parsed.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error('這份備份檔來自較新版本的電子衣櫥，目前版本無法直接匯入。');
  }
  if (!Array.isArray(parsed.items) || !Array.isArray(parsed.outfits)) {
    throw new Error('備份檔缺少衣物（items）或穿搭（outfits）清單。');
  }

  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt:
      typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
        ? parsed.exportedAt
        : new Date().toISOString(),
    rawItems: parsed.items,
    rawOutfits: parsed.outfits,
  };
}

/** 純字串解析備份（無 DOM 依賴，可直接用於 Node 效能基準測試） */
export function parseBackupString(
  text: string,
  options?: ParseBackupOptions
): WardrobeBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('這不是有效的 JSON 檔案，請確認是否選錯檔案。');
  }

  const envelope = validateBackupEnvelope(parsed);
  const now = Date.now();
  const seenItemIds = new Set<string>();
  const items: ClothingItem[] = new Array(envelope.rawItems.length);

  for (let i = 0; i < envelope.rawItems.length; i++) {
    const item = validateItem(envelope.rawItems[i], i, now);
    if (seenItemIds.has(item.id)) {
      throw new Error(`備份檔包含重複的衣物 ID（${item.name}），請確認檔案未損毀。`);
    }
    seenItemIds.add(item.id);
    items[i] = item;
  }

  const shouldStripDangling = options?.stripDanglingSlots ?? true;
  const validItemIds = shouldStripDangling ? seenItemIds : undefined;
  const seenOutfitIds = new Set<string>();
  const outfits: SavedOutfit[] = new Array(envelope.rawOutfits.length);

  for (let i = 0; i < envelope.rawOutfits.length; i++) {
    const outfit = validateOutfit(envelope.rawOutfits[i], i, now, validItemIds);
    if (seenOutfitIds.has(outfit.id)) {
      throw new Error(`備份檔包含重複的穿搭 ID（${outfit.name}），請確認檔案未損毀。`);
    }
    seenOutfitIds.add(outfit.id);
    outfits[i] = outfit;
  }

  return {
    schemaVersion: envelope.schemaVersion,
    exportedAt: envelope.exportedAt,
    items,
    outfits,
  };
}

export async function parseBackupFile(
  file: File,
  onProgress?: (pct: number) => void,
  options?: ParseBackupOptions
): Promise<WardrobeBackup> {
  if (!file) {
    throw new Error('請選擇要匯入的 JSON 備份檔案。');
  }

  onProgress?.(5);
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('無法讀取檔案內容，請確認檔案未損毀。');
  }

  onProgress?.(25);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('這不是有效的 JSON 檔案，請確認是否選錯檔案。');
  }

  const envelope = validateBackupEnvelope(parsed);
  const total = Math.max(1, envelope.rawItems.length + envelope.rawOutfits.length);
  const now = Date.now();
  const seenItemIds = new Set<string>();
  const items: ClothingItem[] = new Array(envelope.rawItems.length);

  for (let i = 0; i < envelope.rawItems.length; i++) {
    const item = validateItem(envelope.rawItems[i], i, now);
    if (seenItemIds.has(item.id)) {
      throw new Error(`備份檔包含重複的衣物 ID（${item.name}），請確認檔案未損毀。`);
    }
    seenItemIds.add(item.id);
    items[i] = item;

    if ((i + 1) % CHUNK_YIELD_INTERVAL === 0) {
      onProgress?.(25 + Math.round(((i + 1) / total) * 65));
      await yieldToEventLoop();
    }
  }

  const shouldStripDangling = options?.stripDanglingSlots ?? true;
  const validItemIds = shouldStripDangling ? seenItemIds : undefined;
  const seenOutfitIds = new Set<string>();
  const outfits: SavedOutfit[] = new Array(envelope.rawOutfits.length);

  for (let i = 0; i < envelope.rawOutfits.length; i++) {
    const outfit = validateOutfit(envelope.rawOutfits[i], i, now, validItemIds);
    if (seenOutfitIds.has(outfit.id)) {
      throw new Error(`備份檔包含重複的穿搭 ID（${outfit.name}），請確認檔案未損毀。`);
    }
    seenOutfitIds.add(outfit.id);
    outfits[i] = outfit;

    if ((i + 1) % CHUNK_YIELD_INTERVAL === 0) {
      onProgress?.(
        25 + Math.round(((envelope.rawItems.length + i + 1) / total) * 65)
      );
      await yieldToEventLoop();
    }
  }

  onProgress?.(100);
  return {
    schemaVersion: envelope.schemaVersion,
    exportedAt: envelope.exportedAt,
    items,
    outfits,
  };
}

/** 覆蓋匯入前快速預覽備份檔摘要資訊（版本、時間、數量、大小） */
export async function previewBackupFile(file: File): Promise<BackupPreview> {
  if (!file) {
    throw new Error('請選擇要預覽的 JSON 備份檔案。');
  }

  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('無法讀取檔案內容，請確認檔案未損毀。');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('這不是有效的 JSON 檔案，請確認是否選錯檔案。');
  }

  const envelope = validateBackupEnvelope(parsed);
  return {
    schemaVersion: envelope.schemaVersion,
    exportedAt: envelope.exportedAt,
    itemCount: envelope.rawItems.length,
    outfitCount: envelope.rawOutfits.length,
    sizeBytes: file.size,
  };
}
