import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Droplets,
  List,
  Palette,
  Shuffle,
  Sparkles,
  Undo2,
  User,
  X,
} from 'lucide-react';
import { CATEGORY_LABEL_MAP } from '../constants/wardrobe';
import type { SaveOutfitInput } from '../hooks/useWardrobe';
import type {
  ClothingCategory,
  ClothingItem,
  OutfitLayout,
  OutfitSlots,
  SavedOutfit,
} from '../types/wardrobe';
import { LAYER_ORDER, computeNextOutfitName } from './studio/constants';
import { LayerCarouselCard } from './studio/LayerCarouselCard';
import { LayerControls } from './studio/LayerControls';
import { MannequinStage, type MannequinStageHandle } from './studio/MannequinStage';
import { SavedOutfitsPanel } from './studio/SavedOutfitsPanel';
import { useOutfitStudio } from './studio/useOutfitStudio';

export interface OutfitStudioViewProps {
  items: ClothingItem[];
  outfits: SavedOutfit[];
  onSaveOutfit: (input: SaveOutfitInput) => Promise<SavedOutfit>;
  onDeleteOutfit: (id: string) => Promise<void>;
  onGoToCloset: () => void;
  onLoadDemo?: () => Promise<unknown>;
  itemById?: ReadonlyMap<string, ClothingItem>;
  onUpdateOutfit?: (
    id: string,
    patch: { name?: string; slots?: OutfitSlots; layout?: OutfitLayout }
  ) => Promise<SavedOutfit | null>;
  onLogOutfitWear?: (itemIds: string[]) => Promise<void>;
  getItemFullImage?: (id: string) => Promise<string | null>;
  pendingItemToEquip?: ClothingItem | null;
  onConsumePendingItem?: () => void;
  isActive?: boolean;
}

export function OutfitStudioView({
  items,
  outfits,
  onSaveOutfit,
  onDeleteOutfit,
  onGoToCloset,
  onLoadDemo,
  itemById: externalItemById,
  onUpdateOutfit,
  onLogOutfitWear,
  getItemFullImage,
  pendingItemToEquip,
  onConsumePendingItem,
  isActive = true,
}: OutfitStudioViewProps) {
  const studio = useOutfitStudio({
    items,
    externalItemById,
    getItemFullImage,
    pendingItemToEquip,
    onConsumePendingItem,
    isActive,
  });

  const [isSavePromptOpen, setIsSavePromptOpen] = useState(false);
  const [outfitNameInput, setOutfitNameInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [isSavedExpanded, setIsSavedExpanded] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingOutfitId, setEditingOutfitId] = useState<string | null>(null);
  const [isUpdatingOutfit, setIsUpdatingOutfit] = useState(false);
  const [isLoggingWear, setIsLoggingWear] = useState(false);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);

  const stageHandleRef = useRef<MannequinStageHandle | null>(null);
  const saveInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isSavePromptOpen) {
      saveInputRef.current?.focus();
    }
  }, [isSavePromptOpen]);

  // 鍵盤快捷鍵：←/→ 切換單品、Ctrl/Cmd+Z 復原、Esc 關閉內嵌表單
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (isSavePromptOpen) {
          setIsSavePromptOpen(false);
          setSaveError(null);
        } else if (editingOutfitId) {
          setEditingOutfitId(null);
        } else if (confirmDeleteId) {
          setConfirmDeleteId(null);
        }
        return;
      }

      if (isFormField) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (studio.canUndo) {
          e.preventDefault();
          studio.handleUndo();
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        studio.handleStep(studio.focusedLayer, -1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        studio.handleStep(studio.focusedLayer, 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isActive,
    isSavePromptOpen,
    editingOutfitId,
    confirmDeleteId,
    studio.canUndo,
    studio.focusedLayer,
    studio.handleUndo,
    studio.handleStep,
  ]);

  const defaultOutfitNamePlaceholder = useMemo(
    () => computeNextOutfitName(outfits),
    [outfits]
  );

  const handleLiveScale = useCallback((cat: ClothingCategory, scale: number) => {
    stageHandleRef.current?.setLiveScale(cat, scale);
  }, []);

  const handleCommitScale = useCallback(
    (cat: ClothingCategory, scale: number) => {
      studio.handleCommitLayerTransform(cat, { scale });
    },
    [studio.handleCommitLayerTransform]
  );

  const handleOpenSavePrompt = useCallback(() => {
    if (studio.activeSelectedCount === 0) {
      studio.setStatusNotice({
        type: 'warning',
        text: '目前沒有已選取的單品，請先新增衣物或關閉「排除待洗」。',
      });
      return;
    }
    setSaveError(null);
    setIsSavePromptOpen((prev) => !prev);
  }, [studio.activeSelectedCount, studio.setStatusNotice]);

  const handleConfirmSave = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (studio.activeSelectedCount === 0 || isSaving) return;

      const { slots, layout } = studio.buildCurrentOutfitPayload();
      const finalName = outfitNameInput.trim() || defaultOutfitNamePlaceholder;

      setIsSaving(true);
      setSaveError(null);
      try {
        await onSaveOutfit({
          name: finalName,
          slots,
          layout: Object.keys(layout).length > 0 ? layout : undefined,
        });
        setOutfitNameInput('');
        setIsSavePromptOpen(false);
        setIsSavedExpanded(true);
        studio.setStatusNotice({
          type: 'success',
          text: `已收藏「${finalName}」到已收藏穿搭。`,
        });
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : '儲存穿搭失敗，請稍後再試。');
      } finally {
        setIsSaving(false);
      }
    },
    [
      studio.activeSelectedCount,
      studio.buildCurrentOutfitPayload,
      studio.setStatusNotice,
      isSaving,
      outfitNameInput,
      defaultOutfitNamePlaceholder,
      onSaveOutfit,
    ]
  );

  const handleConfirmDeleteOutfit = useCallback(
    async (id: string) => {
      if (deletingId) return;
      setDeletingId(id);
      try {
        await onDeleteOutfit(id);
        setConfirmDeleteId(null);
        studio.setStatusNotice({
          type: 'info',
          text: '已刪除該套收藏穿搭。',
        });
      } catch (err) {
        studio.setStatusNotice({
          type: 'warning',
          text: err instanceof Error ? err.message : '刪除穿搭失敗，請稍後再試。',
        });
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId, onDeleteOutfit, studio.setStatusNotice]
  );

  const handleRenameOutfit = useCallback(
    async (id: string, nextName: string) => {
      if (!onUpdateOutfit || isUpdatingOutfit) return;
      setIsUpdatingOutfit(true);
      try {
        await onUpdateOutfit(id, { name: nextName });
        setEditingOutfitId(null);
        studio.setStatusNotice({
          type: 'success',
          text: `已重新命名為「${nextName}」。`,
        });
      } catch (err) {
        studio.setStatusNotice({
          type: 'warning',
          text: err instanceof Error ? err.message : '改名失敗，請稍後再試。',
        });
      } finally {
        setIsUpdatingOutfit(false);
      }
    },
    [onUpdateOutfit, isUpdatingOutfit, studio.setStatusNotice]
  );

  const handleOverwriteOutfit = useCallback(
    async (outfit: SavedOutfit) => {
      if (!onUpdateOutfit || isUpdatingOutfit) return;
      const { slots, layout, itemIds } = studio.buildCurrentOutfitPayload();
      if (itemIds.length === 0) {
        studio.setStatusNotice({
          type: 'warning',
          text: '目前沒有已選取的單品，無法覆蓋收藏。',
        });
        return;
      }

      setIsUpdatingOutfit(true);
      try {
        await onUpdateOutfit(outfit.id, {
          slots,
          layout: Object.keys(layout).length > 0 ? layout : undefined,
        });
        studio.setStatusNotice({
          type: 'success',
          text: `已用目前搭配更新「${outfit.name}」。`,
        });
      } catch (err) {
        studio.setStatusNotice({
          type: 'warning',
          text: err instanceof Error ? err.message : '更新穿搭失敗，請稍後再試。',
        });
      } finally {
        setIsUpdatingOutfit(false);
      }
    },
    [onUpdateOutfit, isUpdatingOutfit, studio.buildCurrentOutfitPayload, studio.setStatusNotice]
  );

  const handleLogWearIds = useCallback(
    async (itemIds: string[], label: string) => {
      if (!onLogOutfitWear || isLoggingWear || itemIds.length === 0) return;
      setIsLoggingWear(true);
      try {
        await onLogOutfitWear(itemIds);
        studio.setStatusNotice({
          type: 'success',
          text: `已記錄「${label}」，共 ${itemIds.length} 件單品穿著次數 +1！`,
        });
      } catch (err) {
        studio.setStatusNotice({
          type: 'warning',
          text: err instanceof Error ? err.message : '記錄穿著失敗，請稍後再試。',
        });
      } finally {
        setIsLoggingWear(false);
      }
    },
    [onLogOutfitWear, isLoggingWear, studio.setStatusNotice]
  );

  const handleLogCurrentOutfit = useCallback(() => {
    const { itemIds } = studio.buildCurrentOutfitPayload();
    void handleLogWearIds(itemIds, '今日穿搭');
  }, [studio.buildCurrentOutfitPayload, handleLogWearIds]);

  const handleLogSavedOutfit = useCallback(
    (outfit: SavedOutfit, itemIds: string[]) => {
      void handleLogWearIds(itemIds, outfit.name);
    },
    [handleLogWearIds]
  );

  const handleLoadDemoClick = useCallback(async () => {
    if (!onLoadDemo || isLoadingDemo) return;
    setIsLoadingDemo(true);
    try {
      await onLoadDemo();
      studio.setStatusNotice({
        type: 'success',
        text: '已載入示範衣櫃，可以開始搭配試穿囉！',
      });
    } catch (err) {
      studio.setStatusNotice({
        type: 'warning',
        text: err instanceof Error ? err.message : '載入示範衣櫃失敗。',
      });
    } finally {
      setIsLoadingDemo(false);
    }
  }, [onLoadDemo, isLoadingDemo, studio.setStatusNotice]);

  const toggleSavedExpanded = useCallback(() => {
    setIsSavedExpanded((prev) => !prev);
  }, []);

  const handleConfirmDeleteCb = useCallback(
    (id: string) => {
      void handleConfirmDeleteOutfit(id);
    },
    [handleConfirmDeleteOutfit]
  );

  const handleRenameCb = useCallback(
    (id: string, name: string) => {
      void handleRenameOutfit(id, name);
    },
    [handleRenameOutfit]
  );

  const handleOverwriteCb = useCallback(
    (outfit: SavedOutfit) => {
      void handleOverwriteOutfit(outfit);
    },
    [handleOverwriteOutfit]
  );

  const focusedSelection = studio.resolvedSelection[studio.focusedLayer];

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-3 pb-8">
      {/* Unified Responsive Toolbar */}
      <div className="rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3 sm:px-4 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#75726A]">顯示穿搭層級</span>
          <span className="text-[11px] tabular-nums text-[#75726A]">
            已啟用 {studio.orderedActiveLayers.length} / {LAYER_ORDER.length} 層
          </span>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {LAYER_ORDER.map((cat) => {
            const isActiveLayer = studio.activeLayers[cat];
            const count = studio.availableItemsByCategory[cat].length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => studio.handleToggleLayer(cat)}
                aria-pressed={isActiveLayer}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActiveLayer
                    ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                    : 'border-[#E8E5DE] bg-[#EAE6DF]/70 text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
                }`}
              >
                <span>{CATEGORY_LABEL_MAP[cat]}</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    isActiveLayer ? 'text-white/80' : 'text-[#75726A]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Action Toolbar — balanced flex-wrap, no orphan ml-auto gaps at 640-960px */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8E5DE] pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-0.5">
              <button
                type="button"
                onClick={() => studio.setViewMode('mannequin')}
                aria-pressed={studio.viewMode === 'mannequin'}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  studio.viewMode === 'mannequin'
                    ? 'bg-[#2D4A3E] text-white'
                    : 'text-[#75726A] hover:text-[#242422]'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>人台預覽</span>
              </button>
              <button
                type="button"
                onClick={() => studio.setViewMode('carousel')}
                aria-pressed={studio.viewMode === 'carousel'}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  studio.viewMode === 'carousel'
                    ? 'bg-[#2D4A3E] text-white'
                    : 'text-[#75726A] hover:text-[#242422]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>滑動清單</span>
              </button>
            </div>

            <button
              type="button"
              onClick={studio.handleToggleExcludeWash}
              aria-pressed={studio.excludeWash}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                studio.excludeWash
                  ? 'border-[#2D4A3E]/35 bg-[#2D4A3E]/10 text-[#2D4A3E]'
                  : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
              }`}
            >
              <Droplets className="h-3.5 w-3.5" />
              <span>排除待洗</span>
              <span
                className={`rounded px-1 text-[10px] ${
                  studio.excludeWash ? 'bg-[#2D4A3E] text-white' : 'bg-[#EAE6DF] text-[#75726A]'
                }`}
              >
                {studio.excludeWash ? '開' : '關'}
              </span>
            </button>

            <button
              type="button"
              onClick={studio.handleToggleSmartShuffle}
              aria-pressed={studio.smartShuffle}
              title="開啟後，隨機抽籤會優先挑選色彩和諧的單品"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                studio.smartShuffle
                  ? 'border-[#2D4A3E]/35 bg-[#EEF4F0] text-[#2D4A3E]'
                  : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]'
              }`}
            >
              <Palette className="h-3.5 w-3.5" />
              <span>配色抽籤</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!studio.canUndo}
              onClick={studio.handleUndo}
              title="復原上一步（Ctrl+Z）"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-3 py-2 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>復原</span>
            </button>

            <button
              type="button"
              onClick={studio.handleRandomize}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31] active:scale-[0.98]"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>隨機抽籤</span>
            </button>

            <button
              type="button"
              onClick={handleOpenSavePrompt}
              aria-expanded={isSavePromptOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                isSavePromptOpen
                  ? 'border-[#2D4A3E] bg-[#EAE6DF] text-[#2D4A3E]'
                  : 'border-[#E8E5DE] bg-[#FFFFFF] text-[#242422] hover:bg-[#EAE6DF]/70'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>收藏這套</span>
            </button>
          </div>
        </div>

        {/* Inline Save Form */}
        {isSavePromptOpen && (
          <form
            onSubmit={(e) => void handleConfirmSave(e)}
            className="mt-3 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] p-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <label
                htmlFor="studio-save-outfit-name"
                className="text-xs font-medium text-[#242422]"
              >
                為這套穿搭取個名字（留空自動命名，會一併記住人台排版）
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsSavePromptOpen(false);
                  setSaveError(null);
                }}
                aria-label="關閉收藏命名欄"
                className="rounded-md p-1 text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                ref={saveInputRef}
                id="studio-save-outfit-name"
                type="text"
                value={outfitNameInput}
                onChange={(e) => setOutfitNameInput(e.target.value)}
                placeholder={defaultOutfitNamePlaceholder}
                maxLength={40}
                className="min-w-0 flex-1 rounded-xl border border-[#E8E5DE] bg-[#FFFFFF] px-3 py-2 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{isSaving ? '儲存中...' : '確認收藏'}</span>
              </button>
            </div>

            {saveError && (
              <p className="mt-2 text-xs text-[#A6443E]" role="alert">
                {saveError}
              </p>
            )}
          </form>
        )}

        {/* Friendly Status Notice */}
        {studio.statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              studio.statusNotice.type === 'success'
                ? 'border-[#2D4A3E]/25 bg-[#EEF4F0] text-[#2D4A3E]'
                : studio.statusNotice.type === 'warning'
                  ? 'border-[#C27D38]/30 bg-[#FDF5EC] text-[#8F5922]'
                  : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#242422]'
            }`}
          >
            <span>{studio.statusNotice.text}</span>
            <button
              type="button"
              onClick={() => studio.setStatusNotice(null)}
              aria-label="關閉提示"
              className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Single Empty-Wardrobe Demo Banner (never duplicated across cards) */}
      {items.length === 0 && onLoadDemo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[#CFCAC0] bg-[#FFFFFF] px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#242422]">衣櫃目前是空的</p>
            <p className="mt-0.5 text-xs text-[#75726A]">
              可以先載入示範衣櫃，立即體驗人台拖曳疊穿與配色抽籤！
            </p>
          </div>
          <button
            type="button"
            disabled={isLoadingDemo}
            onClick={() => void handleLoadDemoClick()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isLoadingDemo ? '載入中...' : '載入示範衣櫃'}</span>
          </button>
        </div>
      )}

      {/* Responsive Split-Pane: Sticky Live Stage (Desktop) / Stacked (Half-Screen & Mobile) */}
      <div
        className={`grid grid-cols-1 items-start gap-4 ${
          studio.viewMode === 'carousel'
            ? 'lg:grid-cols-[minmax(380px,500px)_minmax(0,1fr)]'
            : 'lg:grid-cols-[minmax(330px,420px)_minmax(0,1fr)]'
        }`}
      >
        {/* Left: Live Stage */}
        <div className="min-w-0 space-y-3 lg:sticky lg:top-16">
          {studio.viewMode === 'mannequin' ? (
            <section
              aria-label="人台穿搭預覽"
              className="space-y-2.5 rounded-2xl border border-[#E8E5DE] bg-[#FFFFFF] p-3 sm:p-3.5"
            >
              <MannequinStage
                stageHandleRef={stageHandleRef}
                orderedActiveLayers={studio.orderedActiveLayers}
                resolvedSelection={studio.resolvedSelection}
                allItemsByCategory={studio.allItemsByCategory}
                fullImageOverrides={studio.fullImageOverrides}
                focusedLayer={studio.focusedLayer}
                lockedLayers={studio.lockedLayers}
                layerTransforms={studio.layerTransforms}
                excludeWash={studio.excludeWash}
                lightingProfile={studio.lightingProfile}
                showLightingPreview={studio.showLightingPreview}
                hasCustomLayout={studio.hasCustomLayout}
                onToggleLightingPreview={studio.handleToggleLightingPreview}
                onFocusLayer={studio.setFocusedLayer}
                onCommitTransform={studio.handleCommitLayerTransform}
                onResetAllTransforms={studio.handleResetAllTransforms}
              />

              <LayerControls
                orderedActiveLayers={studio.orderedActiveLayers}
                focusedLayer={studio.focusedLayer}
                selection={focusedSelection}
                totalInCategory={studio.allItemsByCategory[studio.focusedLayer].length}
                excludeWash={studio.excludeWash}
                isLocked={studio.lockedLayers[studio.focusedLayer]}
                transform={studio.layerTransforms[studio.focusedLayer]}
                activeSelectedCount={studio.activeSelectedCount}
                isLoggingWear={isLoggingWear}
                onSelectLayer={studio.setFocusedLayer}
                onStep={studio.handleStep}
                onToggleLock={studio.handleToggleLock}
                onCycleZ={studio.handleCycleLayerZ}
                onLiveScale={handleLiveScale}
                onCommitScale={handleCommitScale}
                onResetTransform={studio.handleResetLayerTransform}
                onDisableWashFilter={studio.handleDisableWashFilter}
                onGoToCloset={onGoToCloset}
                onLogWear={onLogOutfitWear ? handleLogCurrentOutfit : undefined}
              />
            </section>
          ) : (
            <div className="space-y-3">
              {studio.orderedActiveLayers.map((cat) => {
                const selection = studio.resolvedSelection[cat];
                return (
                  <LayerCarouselCard
                    key={cat}
                    category={cat}
                    item={selection.item}
                    currentIndex={selection.index}
                    totalCount={selection.total}
                    totalInCategory={studio.allItemsByCategory[cat].length}
                    excludeWash={studio.excludeWash}
                    isLocked={studio.lockedLayers[cat]}
                    isFocused={studio.focusedLayer === cat}
                    onFocus={studio.setFocusedLayer}
                    onStep={studio.handleStep}
                    onToggleLock={studio.handleToggleLock}
                    onDisableWashFilter={studio.handleDisableWashFilter}
                    onGoToCloset={onGoToCloset}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Saved Outfits Panel */}
        <div className="min-w-0">
          <SavedOutfitsPanel
            outfits={outfits}
            itemById={studio.itemById}
            isExpanded={isSavedExpanded}
            confirmDeleteId={confirmDeleteId}
            deletingId={deletingId}
            editingId={editingOutfitId}
            isBusy={isUpdatingOutfit || isLoggingWear}
            canUpdate={Boolean(onUpdateOutfit)}
            canLogWear={Boolean(onLogOutfitWear)}
            onToggleExpanded={toggleSavedExpanded}
            onApply={studio.handleApplyOutfit}
            onRequestDelete={setConfirmDeleteId}
            onConfirmDelete={handleConfirmDeleteCb}
            onStartEdit={setEditingOutfitId}
            onRename={handleRenameCb}
            onOverwrite={handleOverwriteCb}
            onLogWear={handleLogSavedOutfit}
          />
        </div>
      </div>
    </div>
  );
}
