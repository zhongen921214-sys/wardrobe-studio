export type ClothingCategory = 'top' | 'bottom' | 'outerwear' | 'shoes' | 'accessory';
export type ClothingColor =
  | 'white' | 'black' | 'gray' | 'beige' | 'brown'
  | 'navy' | 'blue' | 'green' | 'olive' | 'red' | 'pink' | 'yellow' | 'other';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type AppTab = 'closet' | 'studio' | 'insights';

export interface OutfitLayerTransform {
  x: number;
  y: number;
  scale: number;
  z?: number;
}

export type OutfitLayout = Partial<Record<ClothingCategory, OutfitLayerTransform>>;

export type ClosetSortBy =
  | 'newest'
  | 'oldest'
  | 'wear-desc'
  | 'wear-asc'
  | 'name'
  | 'color'
  | 'wash-first';

export interface ClosetExternalFilter {
  category?: ClothingCategory | 'all';
  color?: ClothingColor | 'all';
  season?: Season | 'all';
  search?: string;
  onlyNeedsWash?: boolean;
  sortBy?: ClosetSortBy;
}

export interface ClothingItem {
  id: string;
  name: string;
  category: ClothingCategory;
  color: ClothingColor;
  seasons: Season[];
  /** 清單與卡片預設顯示用（DB v2 啟動時會優先填入輕量縮圖，完整原圖存在 item_images） */
  imageDataUrl: string;
  thumbnailDataUrl?: string;
  hasFullImage?: boolean;
  needsWash: boolean;
  wearCount: number;
  lastWornAt?: number;
  note?: string;
  isDemo: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface OutfitSlots {
  outerwearId?: string | null;
  topId?: string | null;
  bottomId?: string | null;
  shoesId?: string | null;
  accessoryId?: string | null;
}

export interface SavedOutfit {
  id: string;
  name: string;
  slots: OutfitSlots;
  layout?: OutfitLayout;
  isDemo: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface WardrobeBackup {
  schemaVersion: number;
  exportedAt: string;
  items: ClothingItem[];
  outfits: SavedOutfit[];
}
