export type ClothingCategory = 'top' | 'bottom' | 'outerwear' | 'shoes' | 'accessory';
export type ClothingColor =
  | 'white' | 'black' | 'gray' | 'beige' | 'brown'
  | 'navy' | 'blue' | 'green' | 'olive' | 'red' | 'pink' | 'yellow' | 'other';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type AppTab = 'closet' | 'studio' | 'insights';

export interface ClothingItem {
  id: string;
  name: string;
  category: ClothingCategory;
  color: ClothingColor;
  seasons: Season[];
  imageDataUrl: string;
  needsWash: boolean;
  wearCount: number;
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
  isDemo: boolean;
  createdAt: number;
}

export interface WardrobeBackup {
  schemaVersion: number;
  exportedAt: string;
  items: ClothingItem[];
  outfits: SavedOutfit[];
}
