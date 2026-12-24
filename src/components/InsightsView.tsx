import { memo, useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Flame,
  Palette,
  Shirt,
  ShoppingBag,
  Sparkles,
  SunSnow,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  COLOR_BORDER_MAP,
  COLOR_HARMONY_SET_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
  COLORS,
  SEASON_LABEL_MAP,
  SEASONS,
  SLOT_KEYS,
} from '../constants/wardrobe';
import type {
  ClosetExternalFilter,
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  SavedOutfit,
  Season,
} from '../types/wardrobe';

export interface InsightsViewProps {
  items: ClothingItem[];
  outfits?: SavedOutfit[];
  itemById?: ReadonlyMap<string, ClothingItem>;
  onGoToCloset: () => void;
  onLoadDemo?: () => Promise<unknown>;
  onFilterCloset?: (filter: ClosetExternalFilter) => void;
  onSelectItemInStudio?: (item: ClothingItem) => void;
}

const COMPLEMENTARY_CATEGORIES: Record<ClothingCategory, [ClothingCategory, ClothingCategory]> = {
  top: ['bottom', 'outerwear'],
  bottom: ['top', 'outerwear'],
  outerwear: ['top', 'bottom'],
  shoes: ['top', 'bottom'],
  accessory: ['top', 'bottom'],
};

const CATEGORY_INDEX: Record<ClothingCategory, number> = {
  top: 0,
  bottom: 1,
  outerwear: 2,
  shoes: 3,
  accessory: 4,
};

const COLOR_INDEX: Record<ClothingColor, number> = {
  white: 0,
  black: 1,
  gray: 2,
  beige: 3,
  brown: 4,
  navy: 5,
  blue: 6,
  green: 7,
  olive: 8,
  red: 9,
  pink: 10,
  yellow: 11,
  other: 12,
};

const SEASON_INDEX: Record<Season, number> = {
  spring: 0,
  summer: 1,
  autumn: 2,
  winter: 3,
};

const CATEGORY_COUNT = 5;
const COLOR_COUNT = 13;
const SEASON_COUNT = 4;
const BUCKET_COUNT = CATEGORY_COUNT * COLOR_COUNT;
const CONCENTRATION_MIN_TOTAL = 6;
const CONCENTRATION_MIN_COUNT = 3;
const CONCENTRATION_RATIO = 0.35;

export interface InsightsKpis {
  totalCount: number;
  wearableCount: number;
  washCount: number;
  userCount: number;
  demoCount: number;
  totalWearCount: number;
  unwornCount: number;
  utilizationPercent: number;
  savedOutfitCount: number;
  itemsUsedInOutfits: number;
}

export interface CategoryStatEntry {
  category: ClothingCategory;
  label: string;
  count: number;
  wearableCount: number;
  percent: number;
}

export interface ColorStatEntry {
  color: ClothingColor;
  label: string;
  hex: string;
  borderHex?: string;
  count: number;
  percent: number;
  isConcentrated: boolean;
}

export interface SeasonStatEntry {
  season: Season;
  label: string;
  count: number;
  topCount: number;
  bottomCount: number;
  hasGap: boolean;
}

export interface InsightsData {
  kpis: InsightsKpis;
  categoryStats: CategoryStatEntry[];
  colorStats: ColorStatEntry[];
  seasonStats: SeasonStatEntry[];
  mostWornItems: ClothingItem[];
  unwornItems: ClothingItem[];
  /** 依 category*13+color 索引的單品分桶，供買前檢查 O(1) 查詢 */
  bucketItems: ClothingItem[][];
  /** 依 category*13+color 索引的「可穿（非待洗）」件數 */
  bucketWearableCounts: Int32Array;
  /** 依 category*13+color 索引的「個人（非示範）」件數 */
  bucketUserCounts: Int32Array;
  /** 依 category*13+color 索引的「個人且可穿」件數 */
  bucketUserWearableCounts: Int32Array;
  /** 依 category*13+color 索引的「個人且待洗」件數 */
  bucketUserWashCounts: Int32Array;
}

/**
 * 最大餘數法（Largest Remainder Method）百分比進位：
 * 確保加總恆等於 100%，避免出現 99% 或 101%。
 */
function toRoundedPercents(counts: readonly number[], total: number): number[] {
  const len = counts.length;
  if (len === 0 || total <= 0) {
    return new Array<number>(len).fill(0);
  }
  const result = new Array<number>(len);
  const remainders = new Array<{ index: number; rem: number }>(len);
  let sum = 0;

  for (let i = 0; i < len; i += 1) {
    const exact = (counts[i] * 100) / total;
    const floored = Math.floor(exact);
    result[i] = floored;
    sum += floored;
    remainders[i] = { index: i, rem: exact - floored };
  }

  let leftover = 100 - sum;
  if (leftover > 0) {
    remainders.sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < len && leftover > 0; i += 1) {
      if (counts[remainders[i].index] > 0) {
        result[remainders[i].index] += 1;
        leftover -= 1;
      }
    }
  }
  return result;
}

/**
 * 單趟 O(N + M) 純函式彙總，供 UI 與基準測試共用。
 * 無 DOM/React 依賴，點擊買前檢查可直接做 O(1) 分桶查詢。
 */
export function computeInsights(
  items: readonly ClothingItem[],
  outfits: readonly SavedOutfit[] = []
): InsightsData {
  const totalCount = items.length;
  let washCount = 0;
  let demoCount = 0;
  let totalWearCount = 0;
  let unwornCount = 0;

  const catCounts = new Int32Array(CATEGORY_COUNT);
  const catWearable = new Int32Array(CATEGORY_COUNT);
  const colCounts = new Int32Array(COLOR_COUNT);
  const seaCounts = new Int32Array(SEASON_COUNT);
  const seaTop = new Int32Array(SEASON_COUNT);
  const seaBottom = new Int32Array(SEASON_COUNT);

  const bucketItems: ClothingItem[][] = new Array<ClothingItem[]>(BUCKET_COUNT);
  const bucketWearableCounts = new Int32Array(BUCKET_COUNT);
  const bucketUserCounts = new Int32Array(BUCKET_COUNT);
  const bucketUserWearableCounts = new Int32Array(BUCKET_COUNT);
  const bucketUserWashCounts = new Int32Array(BUCKET_COUNT);

  // 小陣列維持 top-K（O(N) 取代 O(N log N) 整份排序）
  const mostWornItems: ClothingItem[] = [];
  const unwornUserItems: ClothingItem[] = [];
  const unwornFallbackItems: ClothingItem[] = [];
  const MAX_TOP = 5;
  const MAX_UNWORN = 6;

  for (let i = 0; i < totalCount; i += 1) {
    const item = items[i];
    const catIdx = CATEGORY_INDEX[item.category];
    const colIdx = COLOR_INDEX[item.color];
    const bucketIdx = catIdx * COLOR_COUNT + colIdx;

    let bucket = bucketItems[bucketIdx];
    if (!bucket) {
      bucket = [];
      bucketItems[bucketIdx] = bucket;
    }
    bucket.push(item);

    const isWash = item.needsWash;
    const isDemo = item.isDemo;
    if (isWash) {
      washCount += 1;
    } else {
      catWearable[catIdx] += 1;
      bucketWearableCounts[bucketIdx] += 1;
    }

    if (isDemo) {
      demoCount += 1;
    } else {
      bucketUserCounts[bucketIdx] += 1;
      if (isWash) {
        bucketUserWashCounts[bucketIdx] += 1;
      } else {
        bucketUserWearableCounts[bucketIdx] += 1;
      }
    }

    catCounts[catIdx] += 1;
    colCounts[colIdx] += 1;

    const seasons = item.seasons;
    for (let s = 0; s < seasons.length; s += 1) {
      const sIdx = SEASON_INDEX[seasons[s]];
      if (sIdx !== undefined) {
        seaCounts[sIdx] += 1;
        if (catIdx === 0) seaTop[sIdx] += 1;
        else if (catIdx === 1) seaBottom[sIdx] += 1;
      }
    }

    const wear = item.wearCount > 0 ? item.wearCount : 0;
    totalWearCount += wear;

    if (wear === 0) {
      unwornCount += 1;
      if (!isDemo) {
        // 保留較早加入（createdAt 最小）的未穿單品
        insertOldest(unwornUserItems, item, MAX_UNWORN);
      } else if (unwornUserItems.length < MAX_UNWORN) {
        insertOldest(unwornFallbackItems, item, MAX_UNWORN);
      }
    } else {
      insertMostWorn(mostWornItems, item, MAX_TOP);
    }
  }

  // 彙總已儲存穿搭所引用到的單品數
  const usedIds = new Set<string>();
  const savedOutfitCount = outfits.length;
  for (let i = 0; i < savedOutfitCount; i += 1) {
    const slots = outfits[i].slots;
    for (let k = 0; k < SLOT_KEYS.length; k += 1) {
      const id = slots[SLOT_KEYS[k]];
      if (id) usedIds.add(id);
    }
  }

  const unwornItems =
    unwornUserItems.length >= MAX_UNWORN || unwornFallbackItems.length === 0
      ? unwornUserItems
      : unwornUserItems.concat(unwornFallbackItems.slice(0, MAX_UNWORN - unwornUserItems.length));

  const catCountsArr = Array.from(catCounts);
  const catPercents = toRoundedPercents(catCountsArr, totalCount);
  const categoryStats: CategoryStatEntry[] = CATEGORIES.map((cat, idx) => ({
    category: cat.value,
    label: cat.label,
    count: catCounts[idx],
    wearableCount: catWearable[idx],
    percent: catPercents[idx],
  }));

  const colCountsArr = Array.from(colCounts);
  const colPercents = toRoundedPercents(colCountsArr, totalCount);
  const colorStats: ColorStatEntry[] = [];
  for (let i = 0; i < COLOR_COUNT; i += 1) {
    const count = colCounts[i];
    if (count === 0) continue;
    const meta = COLORS[i];
    const isConcentrated =
      totalCount >= CONCENTRATION_MIN_TOTAL &&
      count >= CONCENTRATION_MIN_COUNT &&
      count / totalCount > CONCENTRATION_RATIO;
    colorStats.push({
      color: meta.value,
      label: meta.label,
      hex: COLOR_HEX_MAP[meta.value],
      borderHex: meta.borderHex,
      count,
      percent: colPercents[i],
      isConcentrated,
    });
  }
  colorStats.sort((a, b) => b.count - a.count);

  const seasonStats: SeasonStatEntry[] = SEASONS.map((meta, idx) => ({
    season: meta.value,
    label: meta.label,
    count: seaCounts[idx],
    topCount: seaTop[idx],
    bottomCount: seaBottom[idx],
    hasGap: totalCount >= 4 && (seaTop[idx] === 0 || seaBottom[idx] === 0),
  }));

  const wornCount = totalCount - unwornCount;
  const utilizationPercent = totalCount > 0 ? Math.round((wornCount / totalCount) * 100) : 0;

  return {
    kpis: {
      totalCount,
      wearableCount: totalCount - washCount,
      washCount,
      userCount: totalCount - demoCount,
      demoCount,
      totalWearCount,
      unwornCount,
      utilizationPercent,
      savedOutfitCount,
      itemsUsedInOutfits: usedIds.size,
    },
    categoryStats,
    colorStats,
    seasonStats,
    mostWornItems,
    unwornItems,
    bucketItems,
    bucketWearableCounts,
    bucketUserCounts,
    bucketUserWearableCounts,
    bucketUserWashCounts,
  };
}

function insertMostWorn(arr: ClothingItem[], item: ClothingItem, limit: number): void {
  const wear = item.wearCount;
  if (arr.length === limit && wear <= arr[limit - 1].wearCount) return;
  let pos = arr.length;
  for (let i = 0; i < arr.length; i += 1) {
    if (wear > arr[i].wearCount) {
      pos = i;
      break;
    }
  }
  if (pos < limit) {
    arr.splice(pos, 0, item);
    if (arr.length > limit) arr.pop();
  }
}

function insertOldest(arr: ClothingItem[], item: ClothingItem, limit: number): void {
  const ts = item.createdAt;
  if (arr.length === limit && ts >= arr[limit - 1].createdAt) return;
  let pos = arr.length;
  for (let i = 0; i < arr.length; i += 1) {
    if (ts < arr[i].createdAt) {
      pos = i;
      break;
    }
  }
  if (pos < limit) {
    arr.splice(pos, 0, item);
    if (arr.length > limit) arr.pop();
  }
}

type VerdictTone = 'buy' | 'caution' | 'avoid';

interface PrePurchaseAnalysis {
  riskDuplicates: ClothingItem[];
  washDuplicateCount: number;
  demoDuplicateCount: number;
  primaryCategory: ClothingCategory;
  secondaryCategory: ClothingCategory;
  primaryCount: number;
  secondaryCount: number;
  estimatedCombinations: number;
  harmoniousPreview: ClothingItem[];
  verdictTone: VerdictTone;
  verdictLabel: string;
  verdictDescription: string;
}

function analyzePrePurchaseFast(
  insights: InsightsData,
  selectedCategory: ClothingCategory,
  selectedColor: ClothingColor
): PrePurchaseAnalysis {
  const catIdx = CATEGORY_INDEX[selectedCategory];
  const colIdx = COLOR_INDEX[selectedColor];
  const dupBucket = insights.bucketItems[catIdx * COLOR_COUNT + colIdx];

  const riskDuplicates: ClothingItem[] = [];
  let washDuplicateCount = 0;
  let demoDuplicateCount = 0;

  if (dupBucket) {
    for (let i = 0; i < dupBucket.length; i += 1) {
      const item = dupBucket[i];
      if (item.isDemo) {
        demoDuplicateCount += 1;
      } else if (item.needsWash) {
        washDuplicateCount += 1;
      } else {
        riskDuplicates.push(item);
      }
    }
  }

  const harmoniousSet = COLOR_HARMONY_SET_MAP[selectedColor];
  const [primaryCategory, secondaryCategory] = COMPLEMENTARY_CATEGORIES[selectedCategory];
  const primaryCatIdx = CATEGORY_INDEX[primaryCategory];
  const secondaryCatIdx = CATEGORY_INDEX[secondaryCategory];

  let primaryCount = 0;
  let secondaryCount = 0;
  const primaryPreview: ClothingItem[] = [];
  const secondaryPreview: ClothingItem[] = [];

  for (let c = 0; c < COLOR_COUNT; c += 1) {
    const color = COLORS[c].value;
    if (!harmoniousSet.has(color)) continue;

    const pIdx = primaryCatIdx * COLOR_COUNT + c;
    const sIdx = secondaryCatIdx * COLOR_COUNT + c;
    primaryCount += insights.bucketWearableCounts[pIdx];
    secondaryCount += insights.bucketWearableCounts[sIdx];

    if (primaryPreview.length < 2) {
      const pBucket = insights.bucketItems[pIdx];
      if (pBucket) {
        for (let i = 0; i < pBucket.length && primaryPreview.length < 2; i += 1) {
          if (!pBucket[i].needsWash) primaryPreview.push(pBucket[i]);
        }
      }
    }
    if (secondaryPreview.length < 2) {
      const sBucket = insights.bucketItems[sIdx];
      if (sBucket) {
        for (let i = 0; i < sBucket.length && secondaryPreview.length < 2; i += 1) {
          if (!sBucket[i].needsWash) secondaryPreview.push(sBucket[i]);
        }
      }
    }
  }

  // 修正公式：
  // top/bottom 配褲裙/上衣時，外套為選配 -> primary * (secondary + 1)
  // outerwear/shoes/accessory 則優先計算 top * bottom，缺一邊則退回相加
  let estimatedCombinations = 0;
  if (selectedCategory === 'top' || selectedCategory === 'bottom') {
    estimatedCombinations = primaryCount > 0 ? primaryCount * (secondaryCount + 1) : 0;
  } else {
    estimatedCombinations =
      primaryCount > 0 && secondaryCount > 0
        ? primaryCount * secondaryCount
        : primaryCount + secondaryCount;
  }

  const harmoniousPreview: ClothingItem[] = [];
  const maxLen = Math.max(primaryPreview.length, secondaryPreview.length);
  for (let i = 0; i < maxLen && harmoniousPreview.length < 4; i += 1) {
    if (i < primaryPreview.length) harmoniousPreview.push(primaryPreview[i]);
    if (harmoniousPreview.length < 4 && i < secondaryPreview.length) {
      harmoniousPreview.push(secondaryPreview[i]);
    }
  }

  const categoryLabel = CATEGORY_LABEL_MAP[selectedCategory];
  const colorLabel = COLOR_LABEL_MAP[selectedColor];
  const riskCount = riskDuplicates.length;

  let verdictTone: VerdictTone = 'buy';
  let verdictLabel = '值得入手';
  let verdictDescription = '';

  if (riskCount >= 2) {
    verdictTone = 'avoid';
    verdictLabel = '建議先緩緩，容易重複';
    verdictDescription = `個人可穿衣櫃已有 ${riskCount} 件${colorLabel}色${categoryLabel}，再買容易功能重疊。`;
  } else if (riskCount === 1) {
    verdictTone = 'caution';
    verdictLabel = '可考慮，但已有類似款';
    verdictDescription = `個人可穿衣櫃已有 1 件${colorLabel}色${categoryLabel}，建議確認版型或材質有明顯差異再入手。`;
  } else {
    verdictTone = 'buy';
    verdictLabel = '值得入手';
    verdictDescription =
      estimatedCombinations > 0
        ? `目前沒有可穿的同色${categoryLabel}，可與現有單品搭出 ${estimatedCombinations} 種組合。`
        : `目前沒有同色${categoryLabel}不會撞衫，但可互搭的${CATEGORY_LABEL_MAP[primaryCategory]}偏少，建議一併規劃配色。`;
  }

  return {
    riskDuplicates,
    washDuplicateCount,
    demoDuplicateCount,
    primaryCategory,
    secondaryCategory,
    primaryCount,
    secondaryCount,
    estimatedCombinations,
    harmoniousPreview,
    verdictTone,
    verdictLabel,
    verdictDescription,
  };
}

const SafeThumbnail = memo(function SafeThumbnail({
  item,
  className = 'h-full w-full object-cover',
}: {
  item: ClothingItem;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = item.thumbnailDataUrl || item.imageDataUrl;

  if (!src || failedSrc === src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#EFECE5] text-[#9A968D]">
        <Shirt className="h-5 w-5" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={item.name}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
});

const KpiStrip = memo(function KpiStrip({ kpis }: { kpis: InsightsKpis }) {
  return (
    <section aria-label="衣櫃概況統計" className="space-y-2">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center sm:p-4">
          <p className="text-xs font-medium text-[#75726A]">總衣物</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-[#242422]">
            {kpis.totalCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">件</span>
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center sm:p-4">
          <p className="text-xs font-medium text-[#75726A]">可穿單品</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-[#2D4A3E]">
            {kpis.wearableCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">件</span>
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center sm:p-4">
          <p className="text-xs font-medium text-[#75726A]">待洗衣物</p>
          <p
            className={`mt-1 text-2xl font-semibold tracking-tight ${
              kpis.washCount > 0 ? 'text-[#C27D38]' : 'text-[#242422]'
            }`}
          >
            {kpis.washCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">件</span>
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center sm:p-4">
          <p className="text-xs font-medium text-[#75726A]">累積穿著 / 活化率</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-[#242422]">
            {kpis.totalWearCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">
              次（{kpis.utilizationPercent}%）
            </span>
          </p>
        </div>
      </div>

      {(kpis.demoCount > 0 || kpis.savedOutfitCount > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-[#75726A]">
          {kpis.demoCount > 0 && (
            <span>含 {kpis.demoCount} 件示範單品（撞衫警示已自動排除示範與待洗衣物）</span>
          )}
          {kpis.savedOutfitCount > 0 && (
            <span>
              已存 {kpis.savedOutfitCount} 套穿搭，涵蓋 {kpis.itemsUsedInOutfits} 件單品
            </span>
          )}
        </div>
      )}
    </section>
  );
});

const PrePurchaseSection = memo(function PrePurchaseSection({
  insights,
  selectedCategory,
  selectedColor,
  onChangeCategory,
  onChangeColor,
  onSelectItemInStudio,
  onFilterCloset,
}: {
  insights: InsightsData;
  selectedCategory: ClothingCategory;
  selectedColor: ClothingColor;
  onChangeCategory: (cat: ClothingCategory) => void;
  onChangeColor: (color: ClothingColor) => void;
  onSelectItemInStudio?: (item: ClothingItem) => void;
  onFilterCloset?: (filter: ClosetExternalFilter) => void;
}) {
  const prePurchase = useMemo(
    () => analyzePrePurchaseFast(insights, selectedCategory, selectedColor),
    [insights, selectedCategory, selectedColor]
  );

  const verdictStyle =
    prePurchase.verdictTone === 'avoid'
      ? {
          container: 'border-[#A6443E]/25 bg-[#A6443E]/8',
          badge: 'bg-[#A6443E] text-white',
          title: 'text-[#A6443E]',
          icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#A6443E]" />,
        }
      : prePurchase.verdictTone === 'caution'
        ? {
            container: 'border-[#C27D38]/30 bg-[#C27D38]/10',
            badge: 'bg-[#C27D38] text-white',
            title: 'text-[#9A5E22]',
            icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#C27D38]" />,
          }
        : {
            container: 'border-[#2D4A3E]/25 bg-[#2D4A3E]/8',
            badge: 'bg-[#2D4A3E] text-white',
            title: 'text-[#2D4A3E]',
            icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D4A3E]" />,
          };

  const duplicateCount = prePurchase.riskDuplicates.length;
  const duplicateBadge =
    duplicateCount === 0
      ? {
          text: '衣櫃新色系，不會撞衫',
          className: 'border-[#2D4A3E]/20 bg-[#2D4A3E]/10 text-[#2D4A3E]',
        }
      : duplicateCount === 1
        ? {
            text: '已有 1 件可穿類似款',
            className: 'border-[#C27D38]/30 bg-[#C27D38]/12 text-[#9A5E22]',
          }
        : {
            text: `高撞衫風險！已有 ${duplicateCount} 件`,
            className: 'border-[#A6443E]/25 bg-[#A6443E]/12 text-[#A6443E]',
          };

  return (
    <section
      aria-label="買前撞衫與可搭配度預警檢查"
      className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E8E5DE] pb-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAE6DF] text-[#2D4A3E]">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#242422]">買前撞衫與可搭配度檢查</h2>
            <p className="text-xs text-[#75726A]">
              挑選想買的新單品分類與顏色，即時排除示範與待洗衣物試算
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-[#E8E5DE] bg-[#F8F7F4] px-2.5 py-1 text-[11px] font-medium text-[#75726A]">
          即時試算
        </span>
      </div>

      {/* Selectors */}
      <div className="mt-4 space-y-4">
        <div>
          <p className="mb-2 text-xs font-medium text-[#75726A]">1. 想買的分類</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.value;
              return (
                <button
                  key={cat.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onChangeCategory(cat.value)}
                  className={`rounded-xl border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                      : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] hover:bg-[#EAE6DF]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-[#75726A]">
            2. 想買的色系：
            <span className="ml-1 font-semibold text-[#242422]">
              {COLOR_LABEL_MAP[selectedColor]}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((colorMeta) => {
              const isActive = selectedColor === colorMeta.value;
              return (
                <button
                  key={colorMeta.value}
                  type="button"
                  aria-label={`選擇${colorMeta.label}色`}
                  aria-pressed={isActive}
                  onClick={() => onChangeColor(colorMeta.value)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-[#2D4A3E] bg-[#2D4A3E]/8 text-[#242422] ring-1 ring-[#2D4A3E]'
                      : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:border-[#242422]/30 hover:text-[#242422]'
                  }`}
                >
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: colorMeta.hex,
                      border: colorMeta.borderHex
                        ? `1px solid ${colorMeta.borderHex}`
                        : '1px solid rgba(36, 36, 34, 0.12)',
                    }}
                  />
                  <span>{colorMeta.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Verdict Banner */}
      <div className={`mt-5 rounded-xl border p-3.5 sm:p-4 ${verdictStyle.container}`}>
        <div className="flex flex-wrap items-center gap-2">
          {verdictStyle.icon}
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${verdictStyle.badge}`}>
            {prePurchase.verdictLabel}
          </span>
          <span className="text-xs font-medium text-[#75726A]">
            目標：{COLOR_LABEL_MAP[selectedColor]}色{CATEGORY_LABEL_MAP[selectedCategory]}
          </span>
        </div>
        <p className={`mt-1.5 text-sm leading-relaxed ${verdictStyle.title}`}>
          {prePurchase.verdictDescription}
        </p>
      </div>

      {/* Duplicate & Harmony Breakdown */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Duplicate Warning Card */}
        <div className="min-w-0 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#242422]">撞衫提醒</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${duplicateBadge.className}`}
            >
              {duplicateBadge.text}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#75726A]">
            個人可穿「{CATEGORY_LABEL_MAP[selectedCategory]} × {COLOR_LABEL_MAP[selectedColor]}」：
            <span className="ml-1 font-semibold text-[#242422]">{duplicateCount} 件</span>
            {(prePurchase.washDuplicateCount > 0 || prePurchase.demoDuplicateCount > 0) && (
              <span className="ml-1.5 text-[11px] text-[#8E8A80]">
                （已排除
                {prePurchase.washDuplicateCount > 0 ? ` ${prePurchase.washDuplicateCount} 件待洗` : ''}
                {prePurchase.washDuplicateCount > 0 && prePurchase.demoDuplicateCount > 0 ? '、' : ''}
                {prePurchase.demoDuplicateCount > 0 ? ` ${prePurchase.demoDuplicateCount} 件示範` : ''}
                ）
              </span>
            )}
          </p>

          {duplicateCount > 0 ? (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
              {prePurchase.riskDuplicates.map((item) => {
                const interactive = Boolean(onSelectItemInStudio);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!interactive}
                    onClick={interactive ? () => onSelectItemInStudio?.(item) : undefined}
                    className={`min-w-0 rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1.5 text-left transition-colors ${
                      interactive ? 'hover:border-[#2D4A3E]/50 cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="aspect-square overflow-hidden rounded-md bg-[#F8F7F4]">
                      <SafeThumbnail item={item} />
                    </div>
                    <p
                      className="mt-1 truncate text-[11px] font-medium text-[#242422]"
                      title={item.name}
                    >
                      {item.name}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#E8E5DE] bg-[#FFFFFF]/70 px-3 py-3 text-xs text-[#75726A]">
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                <span>目前衣櫃沒有可穿的同色同類單品，入手可增加變化度。</span>
              </div>
              {onFilterCloset && (prePurchase.washDuplicateCount > 0 || prePurchase.demoDuplicateCount > 0) && (
                <button
                  type="button"
                  onClick={() =>
                    onFilterCloset({ category: selectedCategory, color: selectedColor })
                  }
                  className="shrink-0 font-medium text-[#2D4A3E] underline-offset-2 hover:underline"
                >
                  查看全部
                </button>
              )}
            </div>
          )}
        </div>

        {/* Pairing Estimate Card */}
        <div className="min-w-0 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#242422]">可搭配度估算</h3>
            <span className="rounded-full border border-[#2D4A3E]/20 bg-[#2D4A3E]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2D4A3E]">
              預估 {prePurchase.estimatedCombinations} 種組合
            </span>
          </div>

          <p className="mt-2 text-xs text-[#75726A]">
            可穿配色相容單品：
            <span className="ml-1 font-medium text-[#242422]">
              {prePurchase.primaryCount} 件{CATEGORY_LABEL_MAP[prePurchase.primaryCategory]}
            </span>
            、
            <span className="font-medium text-[#242422]">
              {prePurchase.secondaryCount} 件{CATEGORY_LABEL_MAP[prePurchase.secondaryCategory]}
            </span>
            {(selectedCategory === 'top' || selectedCategory === 'bottom') &&
              prePurchase.secondaryCount > 0 && (
                <span className="ml-1 text-[11px] text-[#8E8A80]">（含不搭外套）</span>
              )}
          </p>

          {prePurchase.harmoniousPreview.length > 0 ? (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
              {prePurchase.harmoniousPreview.map((item) => {
                const borderHex = COLOR_BORDER_MAP[item.color];
                const interactive = Boolean(onSelectItemInStudio);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!interactive}
                    onClick={interactive ? () => onSelectItemInStudio?.(item) : undefined}
                    className={`min-w-0 rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1.5 text-left transition-colors ${
                      interactive ? 'hover:border-[#2D4A3E]/50 cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="relative aspect-square overflow-hidden rounded-md bg-[#F8F7F4]">
                      <SafeThumbnail item={item} />
                      <span
                        className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-full shadow-xs"
                        style={{
                          backgroundColor: COLOR_HEX_MAP[item.color],
                          border: borderHex
                            ? `1px solid ${borderHex}`
                            : '1px solid rgba(255,255,255,0.85)',
                        }}
                      />
                    </div>
                    <p
                      className="mt-1 truncate text-[11px] font-medium text-[#242422]"
                      title={item.name}
                    >
                      {item.name}
                    </p>
                    <p className="truncate text-[10px] text-[#75726A]">
                      {CATEGORY_LABEL_MAP[item.category]}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-[#E8E5DE] bg-[#FFFFFF]/70 px-3 py-3 text-xs text-[#75726A]">
              <Palette className="h-4 w-4 shrink-0 text-[#75726A]" />
              <span>
                衣櫃中尚無可互搭的{CATEGORY_LABEL_MAP[prePurchase.primaryCategory]}或
                {CATEGORY_LABEL_MAP[prePurchase.secondaryCategory]}，入手前可先規劃整套穿搭。
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
});

const DistributionSection = memo(function DistributionSection({
  insights,
  onFilterCloset,
}: {
  insights: InsightsData;
  onFilterCloset?: (filter: ClosetExternalFilter) => void;
}) {
  return (
    <section aria-label="衣櫃結構統計" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Category Distribution */}
      <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shirt className="h-4 w-4 text-[#2D4A3E]" />
            <h2 className="text-base font-semibold text-[#242422]">分類佔比</h2>
          </div>
          <span className="text-xs text-[#75726A]">
            共 {insights.kpis.totalCount} 件{onFilterCloset ? ' · 點擊可篩選' : ''}
          </span>
        </div>

        <div className="space-y-2">
          {insights.categoryStats.map((entry) => {
            const clickable = Boolean(onFilterCloset && entry.count > 0);
            return (
              <button
                key={entry.category}
                type="button"
                disabled={!clickable}
                onClick={
                  clickable
                    ? () => onFilterCloset?.({ category: entry.category })
                    : undefined
                }
                className={`block w-full rounded-xl px-2 py-1.5 text-left transition-colors ${
                  clickable ? 'hover:bg-[#F8F7F4] cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-xs">
                  <span className="font-medium text-[#242422]">{entry.label}</span>
                  <span className="inline-flex items-center gap-1 text-[#75726A]">
                    <span>
                      <span className="font-semibold text-[#242422]">{entry.count}</span> 件（
                      {entry.percent}%）
                    </span>
                    {clickable && <ChevronRight className="h-3.5 w-3.5 text-[#9A968D]" />}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EAE6DF]">
                  <div
                    className="h-full rounded-full bg-[#2D4A3E] transition-all duration-300"
                    style={{ width: `${entry.percent}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Color Distribution */}
      <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[#2D4A3E]" />
            <h2 className="text-base font-semibold text-[#242422]">色系分佈</h2>
          </div>
          <span className="text-xs text-[#75726A]">涵蓋 {insights.colorStats.length} 種色系</span>
        </div>

        <div className="space-y-2">
          {insights.colorStats.map((entry) => {
            const clickable = Boolean(onFilterCloset && entry.count > 0);
            return (
              <button
                key={entry.color}
                type="button"
                disabled={!clickable}
                onClick={
                  clickable ? () => onFilterCloset?.({ color: entry.color }) : undefined
                }
                className={`block w-full rounded-xl px-2 py-1.5 text-left transition-colors ${
                  clickable ? 'hover:bg-[#F8F7F4] cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: entry.hex,
                        border: entry.borderHex
                          ? `1px solid ${entry.borderHex}`
                          : '1px solid rgba(36, 36, 34, 0.14)',
                      }}
                    />
                    <span className="font-medium text-[#242422]">{entry.label}</span>
                    {entry.isConcentrated && (
                      <span className="rounded-full border border-[#C27D38]/30 bg-[#C27D38]/12 px-2 py-0.5 text-[10px] font-medium text-[#9A5E22]">
                        色系偏集中
                      </span>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[#75726A]">
                    <span>
                      <span className="font-semibold text-[#242422]">{entry.count}</span> 件（
                      {entry.percent}%）
                    </span>
                    {clickable && <ChevronRight className="h-3.5 w-3.5 text-[#9A968D]" />}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EAE6DF]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${entry.percent}%`,
                      backgroundColor: entry.color === 'white' ? '#D5D2CA' : entry.hex,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
});

const WearAndSeasonSection = memo(function WearAndSeasonSection({
  insights,
  onSelectItemInStudio,
  onFilterCloset,
}: {
  insights: InsightsData;
  onSelectItemInStudio?: (item: ClothingItem) => void;
  onFilterCloset?: (filter: ClosetExternalFilter) => void;
}) {
  return (
    <section aria-label="穿著頻率與季節覆蓋" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Season Coverage */}
      <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <SunSnow className="h-4 w-4 text-[#2D4A3E]" />
          <h2 className="text-base font-semibold text-[#242422]">季節覆蓋度</h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {insights.seasonStats.map((s) => {
            const clickable = Boolean(onFilterCloset);
            return (
              <button
                key={s.season}
                type="button"
                disabled={!clickable}
                onClick={clickable ? () => onFilterCloset?.({ season: s.season }) : undefined}
                className={`min-w-0 rounded-xl border p-3 text-left transition-colors ${
                  s.hasGap
                    ? 'border-[#C27D38]/35 bg-[#C27D38]/8 hover:bg-[#C27D38]/12'
                    : 'border-[#E8E5DE] bg-[#F8F7F4] hover:bg-[#EFECE5]'
                } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#242422]">
                    {SEASON_LABEL_MAP[s.season]}季
                  </span>
                  <span className="text-sm font-semibold text-[#242422]">{s.count}</span>
                </div>
                <p className="mt-1 text-[11px] text-[#75726A]">
                  上 {s.topCount} · 褲裙 {s.bottomCount}
                </p>
                {s.hasGap && (
                  <p className="mt-1 text-[10px] font-medium text-[#9A5E22]">缺基礎上下身</p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Most Worn */}
      <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#C27D38]" />
            <h2 className="text-base font-semibold text-[#242422]">常穿主力</h2>
          </div>
          {onFilterCloset && insights.mostWornItems.length > 0 && (
            <button
              type="button"
              onClick={() => onFilterCloset({ sortBy: 'wear-desc' })}
              className="text-xs font-medium text-[#2D4A3E] hover:underline"
            >
              排序查看
            </button>
          )}
        </div>

        {insights.mostWornItems.length > 0 ? (
          <div className="space-y-2">
            {insights.mostWornItems.map((item, idx) => {
              const interactive = Boolean(onSelectItemInStudio);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!interactive}
                  onClick={interactive ? () => onSelectItemInStudio?.(item) : undefined}
                  className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-2 text-left transition-colors ${
                    interactive ? 'hover:border-[#2D4A3E]/40 cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <span className="w-4 shrink-0 text-center text-xs font-semibold text-[#75726A]">
                    {idx + 1}
                  </span>
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white">
                    <SafeThumbnail item={item} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[#242422]">{item.name}</p>
                    <p className="truncate text-[11px] text-[#75726A]">
                      {CATEGORY_LABEL_MAP[item.category]} · {COLOR_LABEL_MAP[item.color]}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#2D4A3E]">
                    {item.wearCount} 次
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-[#E8E5DE] bg-[#F8F7F4] px-3 py-4 text-center text-xs text-[#75726A]">
            尚無穿著紀錄，在穿搭室或衣物詳情點擊穿著次數即可追蹤常穿愛將。
          </p>
        )}
      </div>

      {/* Unworn / Cold Palace */}
      <div className="min-w-0 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#2D4A3E]" />
            <h2 className="text-base font-semibold text-[#242422]">待寵幸單品</h2>
          </div>
          <span className="text-xs text-[#75726A]">未穿 {insights.kpis.unwornCount} 件</span>
        </div>

        {insights.unwornItems.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {insights.unwornItems.map((item) => {
              const interactive = Boolean(onSelectItemInStudio);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!interactive}
                  onClick={interactive ? () => onSelectItemInStudio?.(item) : undefined}
                  className={`min-w-0 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-1.5 text-left transition-colors ${
                    interactive ? 'hover:border-[#2D4A3E]/40 cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <div className="aspect-square overflow-hidden rounded-lg bg-white">
                    <SafeThumbnail item={item} />
                  </div>
                  <p
                    className="mt-1 truncate text-[11px] font-medium text-[#242422]"
                    title={item.name}
                  >
                    {item.name}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-[#E8E5DE] bg-[#F8F7F4] px-3 py-4 text-center text-xs text-[#2D4A3E]">
            太棒了！每件單品都至少穿過一次。
          </p>
        )}
      </div>
    </section>
  );
});

export function InsightsView({
  items,
  outfits,
  onGoToCloset,
  onLoadDemo,
  onFilterCloset,
  onSelectItemInStudio,
}: InsightsViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<ClothingCategory>('top');
  const [selectedColor, setSelectedColor] = useState<ClothingColor>('navy');
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  // 單趟彙總：items 或 outfits 未變時完全快取
  const insights = useMemo(() => computeInsights(items, outfits), [items, outfits]);

  const handleLoadDemoClick = useCallback(async () => {
    if (!onLoadDemo || isLoadingDemo) return;
    setIsLoadingDemo(true);
    setDemoError(null);
    try {
      await onLoadDemo();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : '載入示範衣櫃失敗，請稍後再試。');
    } finally {
      setIsLoadingDemo(false);
    }
  }, [onLoadDemo, isLoadingDemo]);

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl py-8 sm:py-12">
        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-6 text-center shadow-xs sm:p-10">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#EAE6DF] text-[#2D4A3E]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-[#242422]">尚無衣櫃分析資料</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#75726A]">
            加入幾件常穿衣物後，這裡會自動分析分類與色系比例、季節覆蓋與穿著頻率，並在買新衣服前幫你檢查是否撞衫、好不好搭。
          </p>

          {demoError && (
            <div
              role="alert"
              className="mx-auto mt-4 flex max-w-md items-center justify-between gap-2 rounded-xl border border-[#A6443E]/25 bg-[#A6443E]/5 px-3.5 py-2.5 text-left text-xs text-[#A6443E]"
            >
              <span>{demoError}</span>
              <button
                type="button"
                aria-label="關閉錯誤提示"
                onClick={() => setDemoError(null)}
                className="shrink-0 rounded p-0.5 hover:bg-[#A6443E]/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onGoToCloset}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#233B31] sm:w-auto"
            >
              <Shirt className="h-4 w-4" />
              前往新增衣物
            </button>
            {onLoadDemo && (
              <button
                type="button"
                onClick={() => void handleLoadDemoClick()}
                disabled={isLoadingDemo}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-5 py-2.5 text-sm font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-60 sm:w-auto"
              >
                <Sparkles className="h-4 w-4 text-[#2D4A3E]" />
                {isLoadingDemo ? '載入示範中...' : '載入示範衣櫃'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 py-1 pb-10">
      <KpiStrip kpis={insights.kpis} />
      <PrePurchaseSection
        insights={insights}
        selectedCategory={selectedCategory}
        selectedColor={selectedColor}
        onChangeCategory={setSelectedCategory}
        onChangeColor={setSelectedColor}
        onSelectItemInStudio={onSelectItemInStudio}
        onFilterCloset={onFilterCloset}
      />
      <DistributionSection insights={insights} onFilterCloset={onFilterCloset} />
      <WearAndSeasonSection
        insights={insights}
        onSelectItemInStudio={onSelectItemInStudio}
        onFilterCloset={onFilterCloset}
      />
    </div>
  );
}
