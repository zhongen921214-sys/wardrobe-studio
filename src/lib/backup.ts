import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  OutfitSlots,
  SavedOutfit,
  Season,
  WardrobeBackup,
} from '../types/wardrobe';

export const BACKUP_SCHEMA_VERSION = 1;

const VALID_CATEGORIES = new Set<ClothingCategory>([
  'top',
  'bottom',
  'outerwear',
  'shoes',
  'accessory',
]);

const VALID_COLORS = new Set<ClothingColor>([
  'white',
  'black',
  'gray',
  'beige',
  'brown',
  'navy',
  'blue',
  'green',
  'olive',
  'red',
  'pink',
  'yellow',
  'other',
]);

const VALID_SEASONS = new Set<Season>(['spring', 'summer', 'autumn', 'winter']);

function formatLocalDateForFilename(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function exportBackup(items: ClothingItem[], outfits: SavedOutfit[]): string {
  const payload: WardrobeBackup = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    items,
    outfits,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const filename = `wardrobe-backup-${formatLocalDateForFilename(new Date())}.json`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);

  return filename;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateItem(raw: unknown, index: number): ClothingItem {
  if (!isRecord(raw)) {
    throw new Error(`備份檔第 ${index + 1} 件衣物格式不正確。`);
  }

  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`備份檔第 ${index + 1} 件衣物缺少有效的 ID。`);
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(`備份檔第 ${index + 1} 件衣物缺少名稱。`);
  }
  if (!VALID_CATEGORIES.has(raw.category as ClothingCategory)) {
    throw new Error(`備份檔衣物「${raw.name}」的分類無法辨識。`);
  }
  if (!VALID_COLORS.has(raw.color as ClothingColor)) {
    throw new Error(`備份檔衣物「${raw.name}」的顏色無法辨識。`);
  }
  if (!Array.isArray(raw.seasons)) {
    throw new Error(`備份檔衣物「${raw.name}」的季節資料格式錯誤。`);
  }
  const seasons = raw.seasons.filter((s): s is Season =>
    VALID_SEASONS.has(s as Season)
  );
  if (typeof raw.imageDataUrl !== 'string' || !raw.imageDataUrl.startsWith('data:image/')) {
    throw new Error(`備份檔衣物「${raw.name}」缺少有效的圖片資料。`);
  }

  const now = Date.now();
  return {
    id: raw.id,
    name: raw.name.trim(),
    category: raw.category as ClothingCategory,
    color: raw.color as ClothingColor,
    seasons,
    imageDataUrl: raw.imageDataUrl,
    needsWash: Boolean(raw.needsWash),
    wearCount: typeof raw.wearCount === 'number' && Number.isFinite(raw.wearCount) && raw.wearCount >= 0
      ? Math.floor(raw.wearCount)
      : 0,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    isDemo: Boolean(raw.isDemo),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
}

function normalizeSlots(rawSlots: unknown): OutfitSlots {
  if (!isRecord(rawSlots)) {
    return {};
  }
  const cleanId = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v : null;

  return {
    outerwearId: cleanId(rawSlots.outerwearId),
    topId: cleanId(rawSlots.topId),
    bottomId: cleanId(rawSlots.bottomId),
    shoesId: cleanId(rawSlots.shoesId),
    accessoryId: cleanId(rawSlots.accessoryId),
  };
}

function validateOutfit(raw: unknown, index: number): SavedOutfit {
  if (!isRecord(raw)) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭格式不正確。`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭缺少有效的 ID。`);
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(`備份檔第 ${index + 1} 套穿搭缺少名稱。`);
  }

  return {
    id: raw.id,
    name: raw.name.trim(),
    slots: normalizeSlots(raw.slots),
    isDemo: Boolean(raw.isDemo),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

export async function parseBackupFile(file: File): Promise<WardrobeBackup> {
  if (!file) {
    throw new Error('請選擇要匯入的 JSON 備份檔案。');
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

  if (!isRecord(parsed)) {
    throw new Error('備份檔格式不正確，無法辨識內容。');
  }

  if (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion < 1) {
    throw new Error('備份檔缺少版本資訊（schemaVersion），可能不是本應用的備份檔。');
  }

  if (parsed.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error('這份備份檔來自較新版本的電子衣櫥，目前版本無法直接匯入。');
  }

  if (!Array.isArray(parsed.items) || !Array.isArray(parsed.outfits)) {
    throw new Error('備份檔缺少衣物（items）或穿搭（outfits）清單。');
  }

  const items = parsed.items.map((item, idx) => validateItem(item, idx));
  const outfits = parsed.outfits.map((outfit, idx) => validateOutfit(outfit, idx));

  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    items,
    outfits,
  };
}
