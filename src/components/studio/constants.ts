import { COLORS } from '../../constants/wardrobe';
import type {
  ClothingCategory,
  ClothingColor,
  OutfitLayerTransform,
  OutfitSlots,
  SavedOutfit,
} from '../../types/wardrobe';

export type StudioViewMode = 'mannequin' | 'carousel';

export const LAYER_ORDER: readonly ClothingCategory[] = [
  'outerwear',
  'top',
  'bottom',
  'shoes',
  'accessory',
];

export const SLOT_KEY_MAP: Record<ClothingCategory, keyof OutfitSlots> = {
  outerwear: 'outerwearId',
  top: 'topId',
  bottom: 'bottomId',
  shoes: 'shoesId',
  accessory: 'accessoryId',
};

/**
 * 響應式人台錨點（單位：stage 寬/高百分比）。
 * 外套與配件預設位於左右獨立展示區，避免與中央上衣重疊；
 * 使用者可自由拖曳到身體中央疊穿，座標以百分比儲存，縮放視窗不跑位。
 */
export interface SlotAnchor {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  centerX: boolean;
  defaultZ: number;
}

export const MANNEQUIN_SLOT_ANCHORS: Record<ClothingCategory, SlotAnchor> = {
  top: {
    leftPct: 50,
    topPct: 16.5,
    widthPct: 42,
    heightPct: 26.5,
    centerX: true,
    defaultZ: 20,
  },
  bottom: {
    leftPct: 50,
    topPct: 49.5,
    widthPct: 42,
    heightPct: 29.5,
    centerX: true,
    defaultZ: 10,
  },
  shoes: {
    leftPct: 50,
    topPct: 84,
    widthPct: 36,
    heightPct: 13.5,
    centerX: true,
    defaultZ: 24,
  },
  outerwear: {
    leftPct: 75,
    topPct: 16.5,
    widthPct: 23,
    heightPct: 28,
    centerX: false,
    defaultZ: 30,
  },
  accessory: {
    leftPct: 2,
    topPct: 22,
    widthPct: 22,
    heightPct: 22,
    centerX: false,
    defaultZ: 32,
  },
};

export const MIN_LAYER_SCALE = 0.5;
export const MAX_LAYER_SCALE = 1.8;
export const MAX_UNDO_STEPS = 20;
export const STUDIO_PREFS_STORAGE_KEY = 'wardrobe-studio-prefs-v2';

export const DEFAULT_LAYER_TRANSFORM: OutfitLayerTransform = {
  x: 0,
  y: 0,
  scale: 1,
};

export const INITIAL_LAYER_TRANSFORMS: Record<ClothingCategory, OutfitLayerTransform> = {
  outerwear: { x: 0, y: 0, scale: 1 },
  top: { x: 0, y: 0, scale: 1 },
  bottom: { x: 0, y: 0, scale: 1 },
  shoes: { x: 0, y: 0, scale: 1 },
  accessory: { x: 0, y: 0, scale: 1 },
};

export const INITIAL_ACTIVE_LAYERS: Record<ClothingCategory, boolean> = {
  outerwear: false,
  top: true,
  bottom: true,
  shoes: false,
  accessory: false,
};

export const INITIAL_LOCKED_LAYERS: Record<ClothingCategory, boolean> = {
  outerwear: false,
  top: false,
  bottom: false,
  shoes: false,
  accessory: false,
};

export const FALLBACK_COLOR_BORDER = 'rgba(36, 36, 34, 0.14)';

export const LOCAL_COLOR_BORDER_MAP: Record<ClothingColor, string> = COLORS.reduce(
  (acc, c) => {
    acc[c.value] = c.borderHex ?? FALLBACK_COLOR_BORDER;
    return acc;
  },
  {} as Record<ClothingColor, string>
);

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_LAYER_SCALE, Math.max(MIN_LAYER_SCALE, Number(value.toFixed(2))));
}

export function clampOffsetPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(75, Math.max(-75, Number(value.toFixed(2))));
}

/**
 * 產生單一 GPU 合成 transform 字串，避免與獨立 translate 屬性衝突或觸發重排。
 * x/y 為相對整個人台舞台寬/高的百分比，以像素換算傳入即可精準跟手。
 */
export function buildLayerTransformCss(
  anchor: SlotAnchor,
  transform: OutfitLayerTransform,
  stageWidth: number,
  stageHeight: number
): string {
  const tx = (transform.x / 100) * stageWidth;
  const ty = (transform.y / 100) * stageHeight;
  const baseX = anchor.centerX ? '-50%' : '0px';
  return `translate3d(calc(${baseX} + ${tx.toFixed(1)}px), ${ty.toFixed(1)}px, 0) scale(${transform.scale})`;
}

/**
 * 在無舞台像素寬高時（如 SSR / 初始掛載），以百分比估算 transform。
 */
export function buildLayerTransformFallbackCss(
  anchor: SlotAnchor,
  transform: OutfitLayerTransform
): string {
  const baseX = anchor.centerX ? '-50%' : '0%';
  const xRatio = (transform.x / anchor.widthPct) * 100;
  const yRatio = (transform.y / anchor.heightPct) * 100;
  return `translate3d(calc(${baseX} + ${xRatio.toFixed(2)}%), ${yRatio.toFixed(2)}%, 0) scale(${transform.scale})`;
}

export function isDefaultTransform(
  cat: ClothingCategory,
  t: OutfitLayerTransform | undefined
): boolean {
  if (!t) return true;
  const defaultZ = MANNEQUIN_SLOT_ANCHORS[cat].defaultZ;
  return (
    Math.abs(t.x) < 0.1 &&
    Math.abs(t.y) < 0.1 &&
    Math.abs(t.scale - 1) < 0.005 &&
    (t.z === undefined || t.z === defaultZ)
  );
}

/**
 * 避免刪除舊穿搭後命名重複：找出既有「每日穿搭 #N」最大值並 +1。
 */
export function computeNextOutfitName(outfits: SavedOutfit[]): string {
  let maxNum = 0;
  const pattern = /^每日穿搭 #(\d+)$/;
  for (const outfit of outfits) {
    const match = pattern.exec(outfit.name.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `每日穿搭 #${Math.max(maxNum, outfits.length) + 1}`;
}

export function getDisplayImageUrl(item: {
  thumbnailDataUrl?: string;
  imageDataUrl: string;
}): string {
  return item.thumbnailDataUrl || item.imageDataUrl;
}

export interface StatusNotice {
  type: 'info' | 'success' | 'warning';
  text: string;
}
