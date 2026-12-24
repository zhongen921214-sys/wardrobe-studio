import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  OutfitSlots,
  Season,
} from '../types/wardrobe';

export interface CategoryMeta {
  value: ClothingCategory;
  label: string;
  shortLabel: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { value: 'top', label: '上衣', shortLabel: '上衣' },
  { value: 'bottom', label: '褲裙', shortLabel: '褲裙' },
  { value: 'outerwear', label: '外套', shortLabel: '外套' },
  { value: 'shoes', label: '鞋履', shortLabel: '鞋履' },
  { value: 'accessory', label: '配件', shortLabel: '配件' },
];

export const CATEGORY_LABEL_MAP: Record<ClothingCategory, string> = {
  top: '上衣',
  bottom: '褲裙',
  outerwear: '外套',
  shoes: '鞋履',
  accessory: '配件',
};

export const SLOT_KEYS: readonly (keyof OutfitSlots)[] = [
  'outerwearId',
  'topId',
  'bottomId',
  'shoesId',
  'accessoryId',
] as const;

export const CATEGORY_TO_SLOT_KEY: Record<ClothingCategory, keyof OutfitSlots> = {
  outerwear: 'outerwearId',
  top: 'topId',
  bottom: 'bottomId',
  shoes: 'shoesId',
  accessory: 'accessoryId',
};

export const SLOT_KEY_TO_CATEGORY: Record<keyof OutfitSlots, ClothingCategory> = {
  outerwearId: 'outerwear',
  topId: 'top',
  bottomId: 'bottom',
  shoesId: 'shoes',
  accessoryId: 'accessory',
};

export interface ColorMeta {
  value: ClothingColor;
  label: string;
  hex: string;
  borderHex?: string;
}

export const COLORS: ColorMeta[] = [
  { value: 'white', label: '白', hex: '#FFFFFF', borderHex: '#D5D2CA' },
  { value: 'black', label: '黑', hex: '#232321' },
  { value: 'gray', label: '灰', hex: '#8E8E8A' },
  { value: 'beige', label: '米白', hex: '#E6DEC8', borderHex: '#CFC6AE' },
  { value: 'brown', label: '棕駝', hex: '#8C6242' },
  { value: 'navy', label: '深藍', hex: '#23354D' },
  { value: 'blue', label: '藍', hex: '#4B7AA8' },
  { value: 'green', label: '綠', hex: '#3B725A' },
  { value: 'olive', label: '軍綠', hex: '#636B46' },
  { value: 'red', label: '紅', hex: '#B4453E' },
  { value: 'pink', label: '粉', hex: '#DBA0A6' },
  { value: 'yellow', label: '黃', hex: '#D9B14C' },
  { value: 'other', label: '其他', hex: '#B5AEA3' },
];

export const COLOR_LABEL_MAP: Record<ClothingColor, string> = {
  white: '白',
  black: '黑',
  gray: '灰',
  beige: '米白',
  brown: '棕駝',
  navy: '深藍',
  blue: '藍',
  green: '綠',
  olive: '軍綠',
  red: '紅',
  pink: '粉',
  yellow: '黃',
  other: '其他',
};

export const COLOR_HEX_MAP: Record<ClothingColor, string> = {
  white: '#FFFFFF',
  black: '#232321',
  gray: '#8E8E8A',
  beige: '#E6DEC8',
  brown: '#8C6242',
  navy: '#23354D',
  blue: '#4B7AA8',
  green: '#3B725A',
  olive: '#636B46',
  red: '#B4453E',
  pink: '#DBA0A6',
  yellow: '#D9B14C',
  other: '#B5AEA3',
};

export const COLOR_BORDER_MAP: Record<ClothingColor, string | undefined> = {
  white: '#D5D2CA',
  black: undefined,
  gray: undefined,
  beige: '#CFC6AE',
  brown: undefined,
  navy: undefined,
  blue: undefined,
  green: undefined,
  olive: undefined,
  red: undefined,
  pink: undefined,
  yellow: undefined,
  other: undefined,
};

export interface SeasonMeta {
  value: Season;
  label: string;
}

export const SEASONS: SeasonMeta[] = [
  { value: 'spring', label: '春' },
  { value: 'summer', label: '夏' },
  { value: 'autumn', label: '秋' },
  { value: 'winter', label: '冬' },
];

export const SEASON_LABEL_MAP: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

export const VALID_CATEGORY_SET: ReadonlySet<ClothingCategory> = new Set(
  CATEGORIES.map((c) => c.value)
);

export const VALID_COLOR_SET: ReadonlySet<ClothingColor> = new Set(
  COLORS.map((c) => c.value)
);

export const VALID_SEASON_SET: ReadonlySet<Season> = new Set(
  SEASONS.map((s) => s.value)
);

const ALL_COLORS: ClothingColor[] = [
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
];

const RAW_COLOR_HARMONY: Record<ClothingColor, ClothingColor[]> = {
  white: [...ALL_COLORS],
  black: [...ALL_COLORS],
  gray: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'yellow', 'other'],
  beige: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'other'],
  brown: ['white', 'black', 'beige', 'brown', 'navy', 'blue', 'olive', 'green', 'yellow', 'other'],
  navy: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'yellow', 'other'],
  blue: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'yellow', 'other'],
  green: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'olive', 'other'],
  olive: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'green', 'yellow', 'other'],
  red: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'other'],
  pink: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'other'],
  yellow: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'olive', 'other'],
  other: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'yellow', 'other'],
};

/**
 * 強制對稱化色彩和諧矩陣（確保 A 可搭 B ⇔ B 可搭 A，且修正 beige↔red/pink、gray↔red/pink/yellow、olive↔other）
 */
function buildSymmetricHarmony(): {
  map: Record<ClothingColor, ClothingColor[]>;
  setMap: Record<ClothingColor, ReadonlySet<ClothingColor>>;
} {
  const sets = {} as Record<ClothingColor, Set<ClothingColor>>;
  for (const color of ALL_COLORS) {
    sets[color] = new Set<ClothingColor>([color]);
  }
  for (const a of ALL_COLORS) {
    for (const b of RAW_COLOR_HARMONY[a]) {
      sets[a].add(b);
      sets[b].add(a);
    }
  }

  const map = {} as Record<ClothingColor, ClothingColor[]>;
  const setMap = {} as Record<ClothingColor, ReadonlySet<ClothingColor>>;
  for (const color of ALL_COLORS) {
    map[color] = ALL_COLORS.filter((c) => sets[color].has(c));
    setMap[color] = sets[color];
  }
  return { map, setMap };
}

const { map: SYMMETRIC_HARMONY_MAP, setMap: SYMMETRIC_HARMONY_SET_MAP } =
  buildSymmetricHarmony();

/**
 * 色彩和諧配對表：供「分析與穿搭建議」估算可搭配組合數。
 * 中性色（白、黑、灰、米白、深藍）幾乎可與所有色系搭配；
 * 重點色則以中性色與相近/互補大地色系為主。
 */
export const COLOR_HARMONY_MAP: Record<ClothingColor, ClothingColor[]> =
  SYMMETRIC_HARMONY_MAP;

/** O(1) 查詢用色彩和諧 Set 映射表 */
export const COLOR_HARMONY_SET_MAP: Record<
  ClothingColor,
  ReadonlySet<ClothingColor>
> = SYMMETRIC_HARMONY_SET_MAP;

/**
 * 預先計算單件衣物的搜尋索引字串（名稱、備註、分類、顏色、季節）
 */
export function buildItemSearchText(
  item: Pick<ClothingItem, 'name' | 'note' | 'color' | 'category' | 'seasons'>
): string {
  const parts: string[] = [
    item.name,
    CATEGORY_LABEL_MAP[item.category],
    item.category,
    COLOR_LABEL_MAP[item.color],
    item.color,
  ];
  if (item.note) parts.push(item.note);
  for (const s of item.seasons) {
    parts.push(SEASON_LABEL_MAP[s], s);
  }
  return parts.join(' ').toLowerCase();
}
