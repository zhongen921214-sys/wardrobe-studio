import type { ClothingCategory, ClothingColor, Season } from '../types/wardrobe';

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

/**
 * 色彩和諧配對表：供「分析與穿搭建議」估算可搭配組合數。
 * 中性色（白、黑、灰、米白、深藍）幾乎可與所有色系搭配；
 * 重點色則以中性色與相近/互補大地色系為主。
 */
export const COLOR_HARMONY_MAP: Record<ClothingColor, ClothingColor[]> = {
  white: [...ALL_COLORS],
  black: [...ALL_COLORS],
  gray: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'yellow', 'other'],
  beige: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'other'],
  brown: ['white', 'black', 'beige', 'brown', 'navy', 'blue', 'olive', 'green', 'yellow', 'other'],
  navy: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'olive', 'red', 'pink', 'yellow', 'other'],
  blue: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'yellow', 'other'],
  green: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'olive', 'other'],
  olive: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'green', 'yellow', 'other'],
  red: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'other'],
  pink: ['white', 'black', 'gray', 'beige', 'navy', 'blue', 'other'],
  yellow: ['white', 'black', 'gray', 'beige', 'brown', 'navy', 'blue', 'olive', 'other'],
  other: ['white', 'black', 'gray', 'beige', 'navy', 'other'],
};
