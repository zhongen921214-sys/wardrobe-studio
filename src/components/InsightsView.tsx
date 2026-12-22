import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Palette,
  Shirt,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  COLOR_HARMONY_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
  COLORS,
} from '../constants/wardrobe';
import type { ClothingCategory, ClothingColor, ClothingItem } from '../types/wardrobe';

export interface InsightsViewProps {
  items: ClothingItem[];
  onGoToCloset: () => void;
  onLoadDemo?: () => Promise<unknown>;
}

const COMPLEMENTARY_CATEGORIES: Record<ClothingCategory, [ClothingCategory, ClothingCategory]> = {
  top: ['bottom', 'outerwear'],
  bottom: ['top', 'outerwear'],
  outerwear: ['top', 'bottom'],
  shoes: ['top', 'bottom'],
  accessory: ['top', 'bottom'],
};

type VerdictTone = 'buy' | 'caution' | 'avoid';

interface PrePurchaseAnalysis {
  duplicateItems: ClothingItem[];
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

function interleaveItems(first: ClothingItem[], second: ClothingItem[], limit: number): ClothingItem[] {
  const result: ClothingItem[] = [];
  const maxLen = Math.max(first.length, second.length);
  for (let i = 0; i < maxLen && result.length < limit; i += 1) {
    if (i < first.length) {
      result.push(first[i]);
    }
    if (result.length < limit && i < second.length) {
      result.push(second[i]);
    }
  }
  return result;
}

function analyzePrePurchase(
  items: ClothingItem[],
  selectedCategory: ClothingCategory,
  selectedColor: ClothingColor
): PrePurchaseAnalysis {
  const duplicateItems = items.filter(
    (item) => item.category === selectedCategory && item.color === selectedColor
  );

  const harmoniousSet = new Set<ClothingColor>(COLOR_HARMONY_MAP[selectedColor]);
  const [primaryCategory, secondaryCategory] = COMPLEMENTARY_CATEGORIES[selectedCategory];

  const primaryMatches = items.filter(
    (item) => item.category === primaryCategory && harmoniousSet.has(item.color)
  );
  const secondaryMatches = items.filter(
    (item) => item.category === secondaryCategory && harmoniousSet.has(item.color)
  );

  const primaryCount = primaryMatches.length;
  const secondaryCount = secondaryMatches.length;

  let estimatedCombinations = 0;
  if (selectedCategory === 'top' || selectedCategory === 'bottom') {
    // Outerwear is optional for top/bottom pairing
    estimatedCombinations =
      primaryCount > 0 ? primaryCount * Math.max(1, secondaryCount) : secondaryCount;
  } else {
    estimatedCombinations =
      primaryCount > 0 && secondaryCount > 0
        ? primaryCount * secondaryCount
        : primaryCount + secondaryCount;
  }

  const harmoniousPreview = interleaveItems(primaryMatches, secondaryMatches, 4);
  const categoryLabel = CATEGORY_LABEL_MAP[selectedCategory];
  const colorLabel = COLOR_LABEL_MAP[selectedColor];

  let verdictTone: VerdictTone = 'buy';
  let verdictLabel = '值得入手';
  let verdictDescription = '';

  if (duplicateItems.length >= 2) {
    verdictTone = 'avoid';
    verdictLabel = '建議先緩緩，容易重複';
    verdictDescription = `衣櫃已有 ${duplicateItems.length} 件${colorLabel}色${categoryLabel}，再買容易功能重疊。`;
  } else if (duplicateItems.length === 1) {
    verdictTone = 'caution';
    verdictLabel = '可考慮，但已有類似款';
    verdictDescription = `衣櫃已有 1 件${colorLabel}色${categoryLabel}，建議確認版型或材質有明顯差異再入手。`;
  } else {
    verdictTone = 'buy';
    verdictLabel = '值得入手';
    verdictDescription =
      estimatedCombinations > 0
        ? `衣櫃尚無${colorLabel}色${categoryLabel}，可與現有單品搭出 ${estimatedCombinations} 種組合。`
        : `衣櫃尚無${colorLabel}色${categoryLabel}不會撞衫，但目前可搭配單品較少，建議一併思考下身或上身配色。`;
  }

  return {
    duplicateItems,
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

function getSwatchBorder(color: ClothingColor): string {
  const meta = COLORS.find((c) => c.value === color);
  return meta?.borderHex ?? 'transparent';
}

export function InsightsView({ items, onGoToCloset, onLoadDemo }: InsightsViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<ClothingCategory>('top');
  const [selectedColor, setSelectedColor] = useState<ClothingColor>('navy');
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const kpis = useMemo(() => {
    const totalCount = items.length;
    const washCount = items.filter((item) => item.needsWash).length;
    const wearableCount = totalCount - washCount;

    return {
      totalCount,
      wearableCount,
      washCount,
    };
  }, [items]);

  const prePurchase = useMemo(
    () => analyzePrePurchase(items, selectedCategory, selectedColor),
    [items, selectedCategory, selectedColor]
  );

  const categoryStats = useMemo(() => {
    const counts = new Map<ClothingCategory, number>();
    for (const cat of CATEGORIES) {
      counts.set(cat.value, 0);
    }
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    const total = items.length || 1;
    return CATEGORIES.map((cat) => {
      const count = counts.get(cat.value) ?? 0;
      const percent = Math.round((count / total) * 100);
      return {
        category: cat.value,
        label: cat.label,
        count,
        percent,
      };
    });
  }, [items]);

  const colorStats = useMemo(() => {
    const counts = new Map<ClothingColor, number>();
    for (const item of items) {
      counts.set(item.color, (counts.get(item.color) ?? 0) + 1);
    }
    const total = items.length || 1;

    return COLORS.map((meta, index) => {
      const count = counts.get(meta.value) ?? 0;
      const ratio = count / total;
      return {
        color: meta.value,
        label: meta.label,
        hex: COLOR_HEX_MAP[meta.value],
        borderHex: meta.borderHex,
        count,
        percent: Math.round(ratio * 100),
        isConcentrated: ratio > 0.35,
        order: index,
      };
    })
      .filter((entry) => entry.count > 0)
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.order - b.order));
  }, [items]);

  async function handleLoadDemoClick() {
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
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl py-8 sm:py-12">
        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-6 text-center shadow-xs sm:p-10">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#EAE6DF] text-[#2D4A3E]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-[#242422]">尚無衣櫃分析資料</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#75726A]">
            加入幾件常穿衣物後，這裡會自動分析你的分類與色系比例，並在買新衣服前幫你檢查是否撞衫、好不好搭。
          </p>

          {demoError && (
            <div className="mx-auto mt-4 max-w-md rounded-xl border border-[#A6443E]/25 bg-[#A6443E]/5 px-3.5 py-2.5 text-xs text-[#A6443E]">
              {demoError}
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
                onClick={handleLoadDemoClick}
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

  const verdictStyle =
    prePurchase.verdictTone === 'avoid'
      ? {
          container: 'border-[#A6443E]/25 bg-[#A6443E]/8',
          badge: 'bg-[#A6443E] text-white',
          title: 'text-[#A6443E]',
          icon: <AlertTriangle className="h-4 w-4 text-[#A6443E]" />,
        }
      : prePurchase.verdictTone === 'caution'
        ? {
            container: 'border-[#C27D38]/30 bg-[#C27D38]/10',
            badge: 'bg-[#C27D38] text-white',
            title: 'text-[#9A5E22]',
            icon: <AlertTriangle className="h-4 w-4 text-[#C27D38]" />,
          }
        : {
            container: 'border-[#2D4A3E]/25 bg-[#2D4A3E]/8',
            badge: 'bg-[#2D4A3E] text-white',
            title: 'text-[#2D4A3E]',
            icon: <CheckCircle2 className="h-4 w-4 text-[#2D4A3E]" />,
          };

  const duplicateCount = prePurchase.duplicateItems.length;
  const duplicateBadge =
    duplicateCount === 0
      ? {
          text: '衣櫃新色系，不會撞衫',
          className: 'border-[#2D4A3E]/20 bg-[#2D4A3E]/10 text-[#2D4A3E]',
        }
      : duplicateCount === 1
        ? {
            text: '已有 1 件同色同類單品',
            className: 'border-[#C27D38]/30 bg-[#C27D38]/12 text-[#9A5E22]',
          }
        : {
            text: `高撞衫風險！已有 ${duplicateCount} 件類似款`,
            className: 'border-[#A6443E]/25 bg-[#A6443E]/12 text-[#A6443E]',
          };

  return (
    <div className="mx-auto max-w-5xl space-y-5 py-1 pb-10">
      {/* 1. Summary KPI Strip */}
      <section aria-label="衣櫃概況統計" className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center">
          <p className="text-xs font-medium text-[#75726A]">總衣物</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-[#242422]">
            {kpis.totalCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">件</span>
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center">
          <p className="text-xs font-medium text-[#75726A]">可穿單品</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-[#2D4A3E]">
            {kpis.wearableCount}
            <span className="ml-1 text-xs font-normal text-[#75726A]">件</span>
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3.5 text-center">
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
      </section>

      {/* 2. Interactive Pre-Purchase Checker */}
      <section
        aria-label="買前撞衫與可搭配度預警檢查"
        className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E8E5DE] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EAE6DF] text-[#2D4A3E]">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#242422]">買前撞衫與可搭配度檢查</h2>
              <p className="text-xs text-[#75726A]">
                挑選想買的新單品分類與顏色，先確認會不會重複或不好搭
              </p>
            </div>
          </div>
          <span className="rounded-full bg-[#F8F7F4] px-2.5 py-1 text-[11px] font-medium text-[#75726A] border border-[#E8E5DE]">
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
                    onClick={() => setSelectedCategory(cat.value)}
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
                    onClick={() => setSelectedColor(colorMeta.value)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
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
          <div className="rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#242422]">撞衫提醒</h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${duplicateBadge.className}`}
              >
                {duplicateBadge.text}
              </span>
            </div>

            <p className="mt-2 text-xs text-[#75726A]">
              衣櫃現有相同「{CATEGORY_LABEL_MAP[selectedCategory]} × {COLOR_LABEL_MAP[selectedColor]}」：
              <span className="ml-1 font-semibold text-[#242422]">{duplicateCount} 件</span>
            </p>

            {duplicateCount > 0 ? (
              <div className="no-scrollbar mt-3 flex gap-2.5 overflow-x-auto pb-1">
                {prePurchase.duplicateItems.map((item) => (
                  <div
                    key={item.id}
                    className="w-20 shrink-0 rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1.5"
                  >
                    <div className="aspect-square overflow-hidden rounded-md bg-[#F8F7F4]">
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <p className="mt-1 truncate text-[11px] font-medium text-[#242422]" title={item.name}>
                      {item.name}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-[#E8E5DE] bg-[#FFFFFF]/70 px-3 py-3 text-xs text-[#75726A]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                <span>目前衣櫃沒有同色同類單品，買入可增加變化度。</span>
              </div>
            )}
          </div>

          {/* Pairing Estimate Card */}
          <div className="rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#242422]">可搭配度估算</h3>
              <span className="rounded-full border border-[#2D4A3E]/20 bg-[#2D4A3E]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2D4A3E]">
                預估可搭出 {prePurchase.estimatedCombinations} 種組合
              </span>
            </div>

            <p className="mt-2 text-xs text-[#75726A]">
              配色相容單品：
              <span className="ml-1 font-medium text-[#242422]">
                {prePurchase.primaryCount} 件{CATEGORY_LABEL_MAP[prePurchase.primaryCategory]}
              </span>
              、
              <span className="font-medium text-[#242422]">
                {prePurchase.secondaryCount} 件{CATEGORY_LABEL_MAP[prePurchase.secondaryCategory]}
              </span>
            </p>

            {prePurchase.harmoniousPreview.length > 0 ? (
              <div className="mt-3 grid grid-cols-4 gap-2">
                {prePurchase.harmoniousPreview.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-1.5"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-md bg-[#F8F7F4]">
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-full shadow-xs"
                        style={{
                          backgroundColor: COLOR_HEX_MAP[item.color],
                          border:
                            getSwatchBorder(item.color) !== 'transparent'
                              ? `1px solid ${getSwatchBorder(item.color)}`
                              : '1px solid rgba(255,255,255,0.8)',
                        }}
                      />
                    </div>
                    <p className="mt-1 truncate text-[11px] font-medium text-[#242422]" title={item.name}>
                      {item.name}
                    </p>
                    <p className="truncate text-[10px] text-[#75726A]">
                      {CATEGORY_LABEL_MAP[item.category]}
                    </p>
                  </div>
                ))}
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

      {/* 3. Category & Color Distribution */}
      <section aria-label="衣櫃結構統計" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Category Distribution */}
        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shirt className="h-4 w-4 text-[#2D4A3E]" />
              <h2 className="text-base font-semibold text-[#242422]">分類佔比</h2>
            </div>
            <span className="text-xs text-[#75726A]">共 {items.length} 件</span>
          </div>

          <div className="space-y-3.5">
            {categoryStats.map((entry) => (
              <div key={entry.category}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-[#242422]">{entry.label}</span>
                  <span className="text-[#75726A]">
                    <span className="font-semibold text-[#242422]">{entry.count}</span> 件（
                    {entry.percent}%）
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EAE6DF]">
                  <div
                    className="h-full rounded-full bg-[#2D4A3E] transition-all duration-300"
                    style={{ width: `${entry.percent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Color Distribution */}
        <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-[#2D4A3E]" />
              <h2 className="text-base font-semibold text-[#242422]">色系分佈</h2>
            </div>
            <span className="text-xs text-[#75726A]">涵蓋 {colorStats.length} 種色系</span>
          </div>

          <div className="space-y-3.5">
            {colorStats.map((entry) => (
              <div key={entry.color}>
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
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
                  <span className="shrink-0 text-[#75726A]">
                    <span className="font-semibold text-[#242422]">{entry.count}</span> 件（
                    {entry.percent}%）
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
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
