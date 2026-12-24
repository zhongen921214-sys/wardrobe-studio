import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_LABEL_MAP,
  COLOR_HARMONY_SET_MAP,
} from '../../constants/wardrobe';
import { preloadImageUrl } from '../../lib/imageUtils';
import {
  loadLightingProfile,
  subscribeLightingProfile,
  type LightingProfile,
} from '../../lib/lightingProfile';
import type {
  ClothingCategory,
  ClothingItem,
  OutfitLayerTransform,
  OutfitLayout,
  SavedOutfit,
} from '../../types/wardrobe';
import {
  INITIAL_ACTIVE_LAYERS,
  INITIAL_LAYER_TRANSFORMS,
  INITIAL_LOCKED_LAYERS,
  LAYER_ORDER,
  MANNEQUIN_SLOT_ANCHORS,
  MAX_UNDO_STEPS,
  SLOT_KEY_MAP,
  STUDIO_PREFS_STORAGE_KEY,
  clampOffsetPct,
  clampScale,
  getDisplayImageUrl,
  isDefaultTransform,
  type StatusNotice,
  type StudioViewMode,
} from './constants';

interface StudioSnapshot {
  activeLayers: Record<ClothingCategory, boolean>;
  selectedIds: Partial<Record<ClothingCategory, string>>;
  lockedLayers: Record<ClothingCategory, boolean>;
  layerTransforms: Record<ClothingCategory, OutfitLayerTransform>;
}

interface PersistedStudioPrefs {
  viewMode: StudioViewMode;
  excludeWash: boolean;
  smartShuffle: boolean;
  showLightingPreview: boolean;
  layerTransforms: Record<ClothingCategory, OutfitLayerTransform>;
}

const MAX_FULL_IMAGE_CACHE = 32;

function sanitizeTransform(raw: unknown): OutfitLayerTransform {
  if (!raw || typeof raw !== 'object') return { x: 0, y: 0, scale: 1 };
  const obj = raw as Partial<OutfitLayerTransform>;
  return {
    x: clampOffsetPct(typeof obj.x === 'number' ? obj.x : 0),
    y: clampOffsetPct(typeof obj.y === 'number' ? obj.y : 0),
    scale: clampScale(typeof obj.scale === 'number' ? obj.scale : 1),
    z: typeof obj.z === 'number' && Number.isFinite(obj.z) ? obj.z : undefined,
  };
}

function loadStudioPrefs(): PersistedStudioPrefs {
  const fallback: PersistedStudioPrefs = {
    viewMode: 'mannequin',
    excludeWash: true,
    smartShuffle: true,
    showLightingPreview: true,
    layerTransforms: {
      outerwear: { ...INITIAL_LAYER_TRANSFORMS.outerwear },
      top: { ...INITIAL_LAYER_TRANSFORMS.top },
      bottom: { ...INITIAL_LAYER_TRANSFORMS.bottom },
      shoes: { ...INITIAL_LAYER_TRANSFORMS.shoes },
      accessory: { ...INITIAL_LAYER_TRANSFORMS.accessory },
    },
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STUDIO_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedStudioPrefs>;
    const transforms = { ...fallback.layerTransforms };
    if (parsed.layerTransforms && typeof parsed.layerTransforms === 'object') {
      for (const cat of LAYER_ORDER) {
        transforms[cat] = sanitizeTransform(parsed.layerTransforms[cat]);
      }
    }
    return {
      viewMode: parsed.viewMode === 'carousel' ? 'carousel' : 'mannequin',
      excludeWash: typeof parsed.excludeWash === 'boolean' ? parsed.excludeWash : true,
      smartShuffle: typeof parsed.smartShuffle === 'boolean' ? parsed.smartShuffle : true,
      showLightingPreview:
        typeof parsed.showLightingPreview === 'boolean'
          ? parsed.showLightingPreview
          : true,
      layerTransforms: transforms,
    };
  } catch {
    return fallback;
  }
}

function cloneSnapshot(s: StudioSnapshot): StudioSnapshot {
  return {
    activeLayers: { ...s.activeLayers },
    selectedIds: { ...s.selectedIds },
    lockedLayers: { ...s.lockedLayers },
    layerTransforms: {
      outerwear: { ...s.layerTransforms.outerwear },
      top: { ...s.layerTransforms.top },
      bottom: { ...s.layerTransforms.bottom },
      shoes: { ...s.layerTransforms.shoes },
      accessory: { ...s.layerTransforms.accessory },
    },
  };
}

export interface UseOutfitStudioOptions {
  items: ClothingItem[];
  externalItemById?: ReadonlyMap<string, ClothingItem>;
  getItemFullImage?: (id: string) => Promise<string | null>;
  pendingItemToEquip?: ClothingItem | null;
  onConsumePendingItem?: () => void;
  isActive?: boolean;
}

export interface ResolvedLayerSelection {
  item: ClothingItem | null;
  index: number;
  total: number;
}

export function useOutfitStudio({
  items,
  externalItemById,
  getItemFullImage,
  pendingItemToEquip,
  onConsumePendingItem,
  isActive = true,
}: UseOutfitStudioOptions) {
  const initialPrefs = useMemo(() => loadStudioPrefs(), []);

  const [viewMode, setViewMode] = useState<StudioViewMode>(initialPrefs.viewMode);
  const [excludeWash, setExcludeWash] = useState<boolean>(initialPrefs.excludeWash);
  const [smartShuffle, setSmartShuffle] = useState<boolean>(initialPrefs.smartShuffle);
  const [showLightingPreview, setShowLightingPreview] = useState<boolean>(
    initialPrefs.showLightingPreview
  );
  const [layerTransforms, setLayerTransforms] = useState<
    Record<ClothingCategory, OutfitLayerTransform>
  >(initialPrefs.layerTransforms);

  const [activeLayers, setActiveLayers] = useState<Record<ClothingCategory, boolean>>(
    INITIAL_ACTIVE_LAYERS
  );
  const [lockedLayers, setLockedLayers] = useState<Record<ClothingCategory, boolean>>(
    INITIAL_LOCKED_LAYERS
  );
  const [focusedLayer, setFocusedLayer] = useState<ClothingCategory>('top');
  const [selectedIds, setSelectedIds] = useState<
    Partial<Record<ClothingCategory, string>>
  >({});

  const [undoCount, setUndoCount] = useState<number>(0);
  const undoStackRef = useRef<StudioSnapshot[]>([]);

  const [lightingProfile, setLightingProfile] = useState<LightingProfile | null>(() =>
    loadLightingProfile()
  );
  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);

  // 高解析度圖片 LRU 快取（僅用於人台預覽升級，不塞爆 React state）
  const fullImageCacheRef = useRef<Map<string, string>>(new Map());
  const fullImageInFlightRef = useRef<Set<string>>(new Set());
  const [fullImageOverrides, setFullImageOverrides] = useState<Record<string, string>>({});

  // 即時 ref 供穩定回呼讀取，避免 useCallback 隨狀態頻繁重建
  const stateRef = useRef({
    activeLayers,
    selectedIds,
    lockedLayers,
    layerTransforms,
    focusedLayer,
    excludeWash,
    smartShuffle,
  });
  stateRef.current = {
    activeLayers,
    selectedIds,
    lockedLayers,
    layerTransforms,
    focusedLayer,
    excludeWash,
    smartShuffle,
  };

  // 監聽房間光線校正變更（跨元件 / 跨分頁即時同步）
  useEffect(() => {
    setLightingProfile(loadLightingProfile());
    return subscribeLightingProfile((next) => {
      setLightingProfile(next);
    });
  }, []);

  // 持久化偏好設定（防抖避免連續寫入 localStorage）
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      const payload: PersistedStudioPrefs = {
        viewMode,
        excludeWash,
        smartShuffle,
        showLightingPreview,
        layerTransforms,
      };
      try {
        window.localStorage.setItem(STUDIO_PREFS_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // 忽略容量不足錯誤
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [viewMode, excludeWash, smartShuffle, showLightingPreview, layerTransforms]);

  // 自動清除狀態提示
  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => {
      setStatusNotice(null);
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // 共用 O(1) itemById Map
  const fallbackItemById = useMemo(() => {
    if (externalItemById) return externalItemById;
    const map = new Map<string, ClothingItem>();
    for (let i = 0; i < items.length; i++) {
      map.set(items[i].id, items[i]);
    }
    return map;
  }, [items, externalItemById]);

  const itemById = externalItemById ?? fallbackItemById;

  // 單次掃描分組 + O(1) 索引查詢 Map
  const categoryData = useMemo(() => {
    const all: Record<ClothingCategory, ClothingItem[]> = {
      outerwear: [],
      top: [],
      bottom: [],
      shoes: [],
      accessory: [],
    };
    const available: Record<ClothingCategory, ClothingItem[]> = {
      outerwear: [],
      top: [],
      bottom: [],
      shoes: [],
      accessory: [],
    };
    const availableIndexMaps: Record<ClothingCategory, Map<string, number>> = {
      outerwear: new Map(),
      top: new Map(),
      bottom: new Map(),
      shoes: new Map(),
      accessory: new Map(),
    };

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      all[item.category].push(item);
      if (!excludeWash || !item.needsWash) {
        const pool = available[item.category];
        availableIndexMaps[item.category].set(item.id, pool.length);
        pool.push(item);
      }
    }

    return { all, available, availableIndexMaps };
  }, [items, excludeWash]);

  const orderedActiveLayers = useMemo(
    () => LAYER_ORDER.filter((cat) => activeLayers[cat]),
    [activeLayers]
  );

  const effectiveFocusedLayer = activeLayers[focusedLayer]
    ? focusedLayer
    : (orderedActiveLayers[0] ?? 'top');

  // O(1) 解析每層目前選取單品
  const resolvedSelection = useMemo(() => {
    const result = {} as Record<ClothingCategory, ResolvedLayerSelection>;
    for (const cat of LAYER_ORDER) {
      const pool = categoryData.available[cat];
      if (pool.length === 0) {
        result[cat] = { item: null, index: -1, total: 0 };
        continue;
      }
      const preferredId = selectedIds[cat];
      const foundIdx = preferredId
        ? categoryData.availableIndexMaps[cat].get(preferredId)
        : undefined;
      const idx = foundIdx !== undefined ? foundIdx : 0;
      result[cat] = { item: pool[idx], index: idx, total: pool.length };
    }
    return result;
  }, [categoryData, selectedIds]);

  const resolvedSelectionRef = useRef(resolvedSelection);
  resolvedSelectionRef.current = resolvedSelection;

  const categoryDataRef = useRef(categoryData);
  categoryDataRef.current = categoryData;

  const activeSelectedCount = useMemo(() => {
    let count = 0;
    for (const cat of orderedActiveLayers) {
      if (resolvedSelection[cat].item !== null) count += 1;
    }
    return count;
  }, [orderedActiveLayers, resolvedSelection]);

  const hasCustomLayout = useMemo(
    () => LAYER_ORDER.some((cat) => !isDefaultTransform(cat, layerTransforms[cat])),
    [layerTransforms]
  );

  // 預載目前焦點層級前後 ±1 張圖片，切換零閃爍
  useEffect(() => {
    if (!isActive) return;
    const pool = categoryData.available[effectiveFocusedLayer];
    const currentIdx = resolvedSelection[effectiveFocusedLayer].index;
    if (pool.length <= 1 || currentIdx < 0) return;

    const prevItem = pool[(currentIdx - 1 + pool.length) % pool.length];
    const nextItem = pool[(currentIdx + 1) % pool.length];
    if (prevItem) preloadImageUrl(getDisplayImageUrl(prevItem));
    if (nextItem) preloadImageUrl(getDisplayImageUrl(nextItem));
  }, [isActive, categoryData, effectiveFocusedLayer, resolvedSelection]);

  // 為人台預覽背景升級高解析度圖片（有快取不重抓）
  const requestFullImage = useCallback(
    (item: ClothingItem | null) => {
      if (!item || !getItemFullImage || !item.hasFullImage) return;
      const cache = fullImageCacheRef.current;
      if (cache.has(item.id) || fullImageInFlightRef.current.has(item.id)) return;

      fullImageInFlightRef.current.add(item.id);
      getItemFullImage(item.id)
        .then((url) => {
          fullImageInFlightRef.current.delete(item.id);
          if (!url) return;
          if (cache.size >= MAX_FULL_IMAGE_CACHE) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey !== undefined) cache.delete(oldestKey);
          }
          cache.set(item.id, url);
          setFullImageOverrides((prev) =>
            prev[item.id] === url ? prev : { ...prev, [item.id]: url }
          );
        })
        .catch(() => {
          fullImageInFlightRef.current.delete(item.id);
        });
    },
    [getItemFullImage]
  );

  // 只為目前人台啟用層級升級高解析度圖
  useEffect(() => {
    if (!isActive || viewMode !== 'mannequin' || !getItemFullImage) return;
    for (const cat of orderedActiveLayers) {
      requestFullImage(resolvedSelection[cat].item);
    }
  }, [isActive, viewMode, getItemFullImage, orderedActiveLayers, resolvedSelection, requestFullImage]);

  const pushUndoSnapshot = useCallback(() => {
    const cur = stateRef.current;
    const snap = cloneSnapshot({
      activeLayers: cur.activeLayers,
      selectedIds: cur.selectedIds,
      lockedLayers: cur.lockedLayers,
      layerTransforms: cur.layerTransforms,
    });
    const stack = undoStackRef.current;
    stack.push(snap);
    if (stack.length > MAX_UNDO_STEPS) {
      stack.shift();
    }
    setUndoCount(stack.length);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    const prev = stack.pop();
    if (!prev) return;
    setUndoCount(stack.length);
    setActiveLayers(prev.activeLayers);
    setSelectedIds(prev.selectedIds);
    setLockedLayers(prev.lockedLayers);
    setLayerTransforms(prev.layerTransforms);
    setStatusNotice({ type: 'info', text: '已復原上一步穿搭狀態。' });
  }, []);

  // 處理從衣櫃或分析頁跳轉「用這件搭配」
  useEffect(() => {
    if (!pendingItemToEquip) return;
    const target = pendingItemToEquip;
    const cur = stateRef.current;
    pushUndoSnapshot();

    if (target.needsWash && cur.excludeWash) {
      setExcludeWash(false);
    }

    setActiveLayers((prev) =>
      prev[target.category] ? prev : { ...prev, [target.category]: true }
    );
    setSelectedIds((prev) => ({ ...prev, [target.category]: target.id }));
    setFocusedLayer(target.category);
    setStatusNotice({
      type: 'success',
      text: target.needsWash
        ? `已換上「${target.name}」（此單品待洗，已自動關閉排除待洗）。`
        : `已換上「${target.name}」，可以自由調整搭配！`,
    });
    onConsumePendingItem?.();
  }, [pendingItemToEquip, onConsumePendingItem, pushUndoSnapshot]);

  const handleToggleLayer = useCallback((cat: ClothingCategory) => {
    const cur = stateRef.current;
    const activeCount = LAYER_ORDER.reduce(
      (sum, c) => sum + (cur.activeLayers[c] ? 1 : 0),
      0
    );
    if (cur.activeLayers[cat] && activeCount <= 1) {
      setStatusNotice({
        type: 'info',
        text: '至少需保留一個穿搭層級，才能組合穿搭喔。',
      });
      return;
    }

    const willBeActive = !cur.activeLayers[cat];
    setActiveLayers((prev) => ({ ...prev, [cat]: willBeActive }));
    if (willBeActive) {
      setFocusedLayer(cat);
    } else if (cur.focusedLayer === cat) {
      const nextFocus = LAYER_ORDER.find((c) => c !== cat && cur.activeLayers[c]);
      if (nextFocus) setFocusedLayer(nextFocus);
    }
  }, []);

  const handleStep = useCallback((cat: ClothingCategory, delta: -1 | 1) => {
    const pool = categoryDataRef.current.available[cat];
    if (pool.length <= 1) return;
    const currentIdx = Math.max(0, resolvedSelectionRef.current[cat].index);
    const nextIdx = (currentIdx + delta + pool.length) % pool.length;
    setSelectedIds((prev) => ({ ...prev, [cat]: pool[nextIdx].id }));
  }, []);

  const handleToggleLock = useCallback((cat: ClothingCategory) => {
    setLockedLayers((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }, []);

  const handleDisableWashFilter = useCallback(() => {
    setExcludeWash(false);
    setStatusNotice({ type: 'info', text: '已關閉「排除待洗」，現在可挑選所有單品。' });
  }, []);

  const handleToggleExcludeWash = useCallback(() => {
    setExcludeWash((prev) => !prev);
  }, []);

  const handleToggleSmartShuffle = useCallback(() => {
    setSmartShuffle((prev) => !prev);
  }, []);

  const handleToggleLightingPreview = useCallback(() => {
    setShowLightingPreview((prev) => !prev);
  }, []);

  const handleRandomize = useCallback(() => {
    const cur = stateRef.current;
    const activeOrder = LAYER_ORDER.filter((cat) => cur.activeLayers[cat]);
    const unlockedActive = activeOrder.filter((cat) => !cur.lockedLayers[cat]);

    if (unlockedActive.length === 0) {
      setStatusNotice({
        type: 'info',
        text: '目前啟用的層級都已鎖定，請先解鎖任一層級再抽籤。',
      });
      return;
    }

    const pools = categoryDataRef.current.available;
    const currentSel = resolvedSelectionRef.current;

    // 確認是否有任何解鎖層級擁有 >= 2 件可更換單品
    let hasSwappable = false;
    let hasAnyItem = false;
    for (const cat of unlockedActive) {
      if (pools[cat].length > 0) hasAnyItem = true;
      if (pools[cat].length > 1) hasSwappable = true;
    }

    if (!hasAnyItem) {
      setStatusNotice({
        type: 'warning',
        text: '目前可抽籤的層級還沒有符合條件的單品。',
      });
      return;
    }

    if (!hasSwappable) {
      setStatusNotice({
        type: 'info',
        text: '目前解鎖的層級每層都只有 1 件可選，無法抽換不同單品。',
      });
      return;
    }

    // 決定配色主錨點（優先採用已鎖定的啟用單品色彩）
    let anchorColor = activeOrder
      .filter((cat) => cur.lockedLayers[cat])
      .map((cat) => currentSel[cat].item?.color)
      .find((c): c is NonNullable<typeof c> => c !== undefined);

    const nextIds: Partial<Record<ClothingCategory, string>> = {};
    let changedCount = 0;

    // 隨機排列抽籤順序，讓智慧配色每次都有新鮮主色
    const shuffledCats = cur.smartShuffle
      ? [...unlockedActive].sort(() => Math.random() - 0.5)
      : unlockedActive;

    for (const cat of shuffledCats) {
      const pool = pools[cat];
      if (pool.length === 0) continue;

      if (pool.length === 1) {
        nextIds[cat] = pool[0].id;
        if (!anchorColor) anchorColor = pool[0].color;
        continue;
      }

      const currentId = currentSel[cat].item?.id;
      const nonRepeatPool = currentId ? pool.filter((it) => it.id !== currentId) : pool;
      let candidates = nonRepeatPool;

      if (cur.smartShuffle && anchorColor) {
        const harmonySet = COLOR_HARMONY_SET_MAP[anchorColor];
        if (harmonySet) {
          const harmonious = nonRepeatPool.filter((it) => harmonySet.has(it.color));
          if (harmonious.length > 0) {
            candidates = harmonious;
          }
        }
      }

      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      nextIds[cat] = picked.id;
      if (!anchorColor) anchorColor = picked.color;
      if (picked.id !== currentId) changedCount += 1;
    }

    if (changedCount === 0) {
      setStatusNotice({
        type: 'info',
        text: '這次沒有可更換的不同單品。',
      });
      return;
    }

    pushUndoSnapshot();
    setSelectedIds((prev) => ({ ...prev, ...nextIds }));
    if (cur.smartShuffle && anchorColor) {
      setStatusNotice({
        type: 'success',
        text: `已依配色和諧抽換 ${changedCount} 件單品（可按復原回到上一套）。`,
      });
    }
  }, [pushUndoSnapshot]);

  const handleCommitLayerTransform = useCallback(
    (cat: ClothingCategory, patch: Partial<OutfitLayerTransform>) => {
      setLayerTransforms((prev) => {
        const current = prev[cat];
        const next: OutfitLayerTransform = {
          x: patch.x !== undefined ? clampOffsetPct(patch.x) : current.x,
          y: patch.y !== undefined ? clampOffsetPct(patch.y) : current.y,
          scale: patch.scale !== undefined ? clampScale(patch.scale) : current.scale,
          z: patch.z !== undefined ? patch.z : current.z,
        };
        if (
          next.x === current.x &&
          next.y === current.y &&
          next.scale === current.scale &&
          next.z === current.z
        ) {
          return prev;
        }
        return { ...prev, [cat]: next };
      });
    },
    []
  );

  const handleResetLayerTransform = useCallback((cat: ClothingCategory) => {
    setLayerTransforms((prev) => ({
      ...prev,
      [cat]: { x: 0, y: 0, scale: 1 },
    }));
  }, []);

  const handleResetAllTransforms = useCallback(() => {
    pushUndoSnapshot();
    setLayerTransforms({
      outerwear: { x: 0, y: 0, scale: 1 },
      top: { x: 0, y: 0, scale: 1 },
      bottom: { x: 0, y: 0, scale: 1 },
      shoes: { x: 0, y: 0, scale: 1 },
      accessory: { x: 0, y: 0, scale: 1 },
    });
    setStatusNotice({ type: 'info', text: '已重設所有衣物的縮放與位置。' });
  }, [pushUndoSnapshot]);

  const handleCycleLayerZ = useCallback((cat: ClothingCategory) => {
    const defaultZ = MANNEQUIN_SLOT_ANCHORS[cat].defaultZ;
    setLayerTransforms((prev) => {
      const curZ = prev[cat].z ?? defaultZ;
      const nextZ = curZ >= 38 ? 6 : curZ <= 12 ? defaultZ : 40;
      const label = nextZ >= 38 ? '移至最上層' : nextZ <= 12 ? '移至最底層' : '恢復預設圖層';
      setStatusNotice({
        type: 'info',
        text: `${CATEGORY_LABEL_MAP[cat]}已${label}。`,
      });
      return {
        ...prev,
        [cat]: { ...prev[cat], z: nextZ },
      };
    });
  }, []);

  const buildCurrentOutfitPayload = useCallback((): {
    slots: Record<string, string>;
    layout: OutfitLayout;
    itemIds: string[];
  } => {
    const cur = stateRef.current;
    const currentSel = resolvedSelectionRef.current;
    const slots: Record<string, string> = {};
    const layout: OutfitLayout = {};
    const itemIds: string[] = [];

    for (const cat of LAYER_ORDER) {
      if (!cur.activeLayers[cat]) continue;
      const item = currentSel[cat].item;
      if (!item) continue;
      slots[SLOT_KEY_MAP[cat]] = item.id;
      itemIds.push(item.id);
      const t = cur.layerTransforms[cat];
      if (!isDefaultTransform(cat, t)) {
        layout[cat] = { ...t };
      }
    }

    return { slots, layout, itemIds };
  }, []);

  const handleApplyOutfit = useCallback(
    (outfit: SavedOutfit) => {
      const nextActive: Record<ClothingCategory, boolean> = {
        outerwear: false,
        top: false,
        bottom: false,
        shoes: false,
        accessory: false,
      };
      // 完整取代 selectedIds，避免未啟用層級殘留舊選取
      const nextSelected: Partial<Record<ClothingCategory, string>> = {};
      let validCount = 0;
      let missingCount = 0;
      let hasWashItem = false;
      let firstValidCat: ClothingCategory | null = null;

      for (const cat of LAYER_ORDER) {
        const slotId = outfit.slots[SLOT_KEY_MAP[cat]];
        if (!slotId) continue;

        const found = itemById.get(slotId);
        if (found) {
          nextActive[cat] = true;
          nextSelected[cat] = found.id;
          if (!firstValidCat) firstValidCat = cat;
          validCount += 1;
          if (found.needsWash) hasWashItem = true;
        } else {
          missingCount += 1;
        }
      }

      if (validCount === 0) {
        setStatusNotice({
          type: 'warning',
          text: `「${outfit.name}」的單品都已不在衣櫃中，無法套用。`,
        });
        return;
      }

      pushUndoSnapshot();

      let autoDisabledWash = false;
      if (hasWashItem && stateRef.current.excludeWash) {
        setExcludeWash(false);
        autoDisabledWash = true;
      }

      setActiveLayers(nextActive);
      setLockedLayers(INITIAL_LOCKED_LAYERS);
      setSelectedIds(nextSelected);

      if (firstValidCat && !nextActive[stateRef.current.focusedLayer]) {
        setFocusedLayer(firstValidCat);
      }

      // 若該套穿搭有儲存過人台排版，則一併還原
      if (outfit.layout) {
        setLayerTransforms({
          outerwear: sanitizeTransform(outfit.layout.outerwear),
          top: sanitizeTransform(outfit.layout.top),
          bottom: sanitizeTransform(outfit.layout.bottom),
          shoes: sanitizeTransform(outfit.layout.shoes),
          accessory: sanitizeTransform(outfit.layout.accessory),
        });
      }

      if (autoDisabledWash && missingCount > 0) {
        setStatusNotice({
          type: 'info',
          text: `已套用「${outfit.name}」（含待洗衣物已自動關閉排除待洗，另有 ${missingCount} 件已移除）。`,
        });
      } else if (autoDisabledWash) {
        setStatusNotice({
          type: 'info',
          text: `已套用「${outfit.name}」（含待洗衣物，已自動關閉排除待洗）。`,
        });
      } else if (missingCount > 0) {
        setStatusNotice({
          type: 'info',
          text: `已套用「${outfit.name}」（有 ${missingCount} 件原單品已不在衣櫃中）。`,
        });
      } else {
        setStatusNotice({
          type: 'success',
          text: `已套用「${outfit.name}」。`,
        });
      }
    },
    [itemById, pushUndoSnapshot]
  );

  return {
    viewMode,
    setViewMode,
    excludeWash,
    handleToggleExcludeWash,
    handleDisableWashFilter,
    smartShuffle,
    handleToggleSmartShuffle,
    showLightingPreview,
    handleToggleLightingPreview,
    lightingProfile,
    activeLayers,
    lockedLayers,
    orderedActiveLayers,
    focusedLayer: effectiveFocusedLayer,
    setFocusedLayer,
    layerTransforms,
    hasCustomLayout,
    itemById,
    allItemsByCategory: categoryData.all,
    availableItemsByCategory: categoryData.available,
    resolvedSelection,
    activeSelectedCount,
    fullImageOverrides,
    statusNotice,
    setStatusNotice,
    canUndo: undoCount > 0,
    handleUndo,
    handleToggleLayer,
    handleStep,
    handleToggleLock,
    handleRandomize,
    handleCommitLayerTransform,
    handleResetLayerTransform,
    handleResetAllTransforms,
    handleCycleLayerZ,
    buildCurrentOutfitPayload,
    handleApplyOutfit,
  };
}
