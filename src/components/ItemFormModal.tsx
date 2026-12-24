import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Eraser,
  Eye,
  ImagePlus,
  Loader2,
  Pipette,
  Plus,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  COLORS,
  COLOR_LABEL_MAP,
  SEASONS,
} from '../constants/wardrobe';
import type { NewClothingItemInput, UpdateClothingItemPatch } from '../hooks/useWardrobe';
import {
  generateThumbnailDataUrl,
  processImageDataUrl,
  processImageFile,
  sampleWhitePointDetailed,
} from '../lib/imageUtils';
import {
  clearLightingProfile,
  describeLightingTint,
  loadLightingProfile,
  saveLightingProfile,
  subscribeLightingProfile,
  type LightingProfile,
} from '../lib/lightingProfile';
import type {
  ClothingCategory,
  ClothingColor,
  ClothingItem,
  Season,
} from '../types/wardrobe';

export interface ItemFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialItem?: ClothingItem | null;
  defaultCategory?: ClothingCategory;
  getItemFullImage?: (id: string) => Promise<string | null>;
  onSubmitAdd: (input: NewClothingItemInput) => Promise<unknown>;
  onSubmitEdit?: (id: string, patch: UpdateClothingItemPatch) => Promise<unknown>;
}

interface CompressionInfo {
  sizeKB: number;
  format: 'webp' | 'jpeg' | 'png';
}

const TOLERANCE_PRESETS = [
  { label: '輕微', value: 20 },
  { label: '標準', value: 32 },
  { label: '強', value: 48 },
] as const;

function estimateDataUrlInfo(dataUrl: string): CompressionInfo | null {
  if (!dataUrl || dataUrl.startsWith('data:image/svg+xml')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const b64Len = dataUrl.length - commaIdx - 1;
  const sizeKB = Math.max(1, Math.round((b64Len * 3) / 4 / 1024));
  const format: CompressionInfo['format'] = header.includes('image/webp')
    ? 'webp'
    : header.includes('image/png')
      ? 'png'
      : 'jpeg';
  return { sizeKB, format };
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function lockBodyScroll() {
  const count = Number(document.body.dataset.scrollLocks || '0');
  document.body.dataset.scrollLocks = String(count + 1);
  if (count === 0) {
    document.body.style.overflow = 'hidden';
  }
}

function unlockBodyScroll() {
  const count = Math.max(0, Number(document.body.dataset.scrollLocks || '1') - 1);
  if (count === 0) {
    delete document.body.dataset.scrollLocks;
    document.body.style.overflow = '';
  } else {
    document.body.dataset.scrollLocks = String(count);
  }
}

export function ItemFormModal({
  isOpen,
  onClose,
  initialItem,
  defaultCategory = 'top',
  getItemFullImage,
  onSubmitAdd,
  onSubmitEdit,
}: ItemFormModalProps) {
  const initialItemId = initialItem?.id ?? null;
  const isEditMode = Boolean(initialItemId);

  const [rawImageDataUrl, setRawImageDataUrl] = useState<string>('');
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [thumbDataUrl, setThumbDataUrl] = useState<string | undefined>(undefined);
  const [photoDirty, setPhotoDirty] = useState<boolean>(false);
  const [rawCompressionInfo, setRawCompressionInfo] = useState<CompressionInfo | null>(null);
  const [compressionInfo, setCompressionInfo] = useState<CompressionInfo | null>(null);

  const [category, setCategory] = useState<ClothingCategory>(defaultCategory);
  const [color, setColor] = useState<ClothingColor>('white');
  const [name, setName] = useState<string>('');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [note, setNote] = useState<string>('');

  const [lightingProfile, setLightingProfile] = useState<LightingProfile | null>(() =>
    loadLightingProfile()
  );
  const [applyLighting, setApplyLighting] = useState<boolean>(false);
  const [userDisabledLighting, setUserDisabledLighting] = useState<boolean>(false);
  const [isPickingWhite, setIsPickingWhite] = useState<boolean>(false);
  const [pickedMarker, setPickedMarker] = useState<{ x: number; y: number } | null>(null);
  const [removeBg, setRemoveBg] = useState<boolean>(false);
  const [bgTolerance, setBgTolerance] = useState<number>(32);
  const [compareOriginal, setCompareOriginal] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [warningNote, setWarningNote] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const processReqIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const toleranceTimerRef = useRef<number | null>(null);
  const userReplacedPhotoRef = useRef<boolean>(false);
  const initialItemRef = useRef<ClothingItem | null>(initialItem ?? null);
  initialItemRef.current = initialItem ?? null;
  const dirtyMetaRef = useRef<boolean>(false);

  const cancelInFlightProcess = useCallback(() => {
    processReqIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (toleranceTimerRef.current !== null) {
      window.clearTimeout(toleranceTimerRef.current);
      toleranceTimerRef.current = null;
    }
  }, []);

  // 監聽全域燈光設定同步（與設定彈窗、穿搭實驗室即時一致）
  useEffect(() => {
    return subscribeLightingProfile((nextProfile) => {
      setLightingProfile(nextProfile);
      if (!nextProfile) {
        setApplyLighting(false);
      }
    });
  }, []);

  // 只在開關狀態或目標單品 ID 改變時重設表單，避免父層重繪洗掉使用者輸入
  useEffect(() => {
    if (!isOpen) {
      cancelInFlightProcess();
      return;
    }

    cancelInFlightProcess();
    userReplacedPhotoRef.current = false;
    dirtyMetaRef.current = false;
    setConfirmDiscard(false);

    const savedProfile = loadLightingProfile();
    const target = initialItemRef.current;

    setLightingProfile(savedProfile);
    setApplyLighting(Boolean(savedProfile) && !target);
    setUserDisabledLighting(false);
    setIsPickingWhite(false);
    setPickedMarker(null);
    setRemoveBg(false);
    setBgTolerance(32);
    setCompareOriginal(false);
    setIsDragOver(false);
    setStatusNote(null);
    setWarningNote(null);
    setPhotoDirty(false);

    if (target) {
      const initialUrl = target.thumbnailDataUrl || target.imageDataUrl;
      const info = estimateDataUrlInfo(initialUrl);
      setRawImageDataUrl(initialUrl);
      setImageDataUrl(initialUrl);
      setThumbDataUrl(target.thumbnailDataUrl);
      setRawCompressionInfo(info);
      setCompressionInfo(info);
      setCategory(target.category);
      setColor(target.color);
      setName(target.name);
      setSeasons(target.seasons);
      setNote(target.note ?? '');
    } else {
      setRawImageDataUrl('');
      setImageDataUrl('');
      setThumbDataUrl(undefined);
      setRawCompressionInfo(null);
      setCompressionInfo(null);
      setCategory(defaultCategory);
      setColor('white');
      setName('');
      setSeasons([]);
      setNote('');
    }

    setIsCompressing(false);
    setIsProcessing(false);
    setIsSubmitting(false);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [isOpen, initialItemId, defaultCategory, cancelInFlightProcess]);

  // 編輯模式下非同步取得原解析度照片（避免用縮圖進行影像處理或覆蓋原圖）
  useEffect(() => {
    if (!isOpen || !initialItemId || !getItemFullImage) return;
    const target = initialItemRef.current;
    if (!target || target.hasFullImage === false) return;
    const initialSrc = target.thumbnailDataUrl || target.imageDataUrl;
    if (initialSrc.startsWith('data:image/svg+xml')) return;

    let cancelled = false;
    void getItemFullImage(initialItemId)
      .then((fullUrl) => {
        if (cancelled || !fullUrl || userReplacedPhotoRef.current) return;
        const info = estimateDataUrlInfo(fullUrl);
        setRawImageDataUrl(fullUrl);
        setImageDataUrl(fullUrl);
        setRawCompressionInfo(info);
        setCompressionInfo(info);
      })
      .catch(() => {
        // 載入失敗時維持現有縮圖
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialItemId, getItemFullImage]);

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [isOpen]);

  useEffect(() => () => cancelInFlightProcess(), [cancelInFlightProcess]);

  const hasUnsavedChanges = useCallback(() => {
    if (isEditMode) return dirtyMetaRef.current || photoDirty;
    return Boolean(imageDataUrl || name.trim() || note.trim() || seasons.length > 0);
  }, [isEditMode, photoDirty, imageDataUrl, name, note, seasons.length]);

  const requestClose = useCallback(() => {
    if (isSubmitting) return;
    if (hasUnsavedChanges()) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [isSubmitting, hasUnsavedChanges, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (confirmDiscard) {
          setConfirmDiscard(false);
        } else {
          requestClose();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, confirmDiscard, requestClose]);

  if (!isOpen) return null;

  const isSvg = (rawImageDataUrl || imageDataUrl).startsWith('data:image/svg+xml');
  const autoNamePreview = `${COLOR_LABEL_MAP[color]}${CATEGORY_LABEL_MAP[category]}`;
  const isBusy = isCompressing || isProcessing || isSubmitting;
  const isSaveDisabled = isBusy || !imageDataUrl;
  const previewSrc = compareOriginal && rawImageDataUrl ? rawImageDataUrl : imageDataUrl;

  /**
   * 具備 reqId 與 AbortController 取消機制的後處理函式，回傳是否成功套用。
   */
  async function runPostProcess(
    source: string,
    opts: {
      useLighting: boolean;
      profile: LightingProfile | null;
      useRemoveBg: boolean;
      tolerance: number;
      successMessage?: string;
    }
  ): Promise<boolean> {
    if (!source || source.startsWith('data:image/svg+xml')) return false;

    cancelInFlightProcess();
    const reqId = processReqIdRef.current;

    if (!opts.useLighting && !opts.useRemoveBg) {
      setImageDataUrl(source);
      setCompressionInfo(rawCompressionInfo ?? estimateDataUrlInfo(source));
      setThumbDataUrl(undefined);
      setIsProcessing(false);
      if (opts.successMessage) setStatusNote(opts.successMessage);
      return true;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);
    setErrorMsg(null);

    try {
      const result = await processImageDataUrl(source, {
        lightingProfile: opts.useLighting ? opts.profile : null,
        removeBackground: opts.useRemoveBg,
        bgTolerance: opts.tolerance,
        generateThumb: false,
        signal: controller.signal,
      });

      if (processReqIdRef.current !== reqId) return false;

      setImageDataUrl(result.dataUrl);
      setThumbDataUrl(result.thumbDataUrl);
      setCompressionInfo({
        sizeKB: result.sizeKB,
        format: result.format,
      });
      setPhotoDirty(true);
      if (opts.successMessage) setStatusNote(opts.successMessage);
      return true;
    } catch (err) {
      if (isAbortError(err) || processReqIdRef.current !== reqId) return false;
      setErrorMsg(err instanceof Error ? err.message : '圖片處理失敗，請稍後再試。');
      return false;
    } finally {
      if (processReqIdRef.current === reqId) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  }

  async function processIncomingFile(file: File) {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('請選擇圖片檔案（JPG、PNG、WebP 等格式）。');
      return;
    }

    cancelInFlightProcess();
    const reqId = processReqIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    userReplacedPhotoRef.current = true;

    setIsCompressing(true);
    setIsPickingWhite(false);
    setPickedMarker(null);
    setCompareOriginal(false);
    setErrorMsg(null);
    setStatusNote(null);
    setWarningNote(null);
    setCompressionInfo(null);

    try {
      const savedProfile = loadLightingProfile();
      setLightingProfile(savedProfile);
      // 保留使用者先前是否手動關閉燈光校正的偏好
      const shouldApplyLight = Boolean(savedProfile) && !userDisabledLighting;
      setApplyLighting(shouldApplyLight);

      // 單次解碼 + 壓縮取得乾淨原圖
      const rawResult = await processImageFile(file, {
        generateThumb: !shouldApplyLight && !removeBg,
        signal: controller.signal,
      });

      if (processReqIdRef.current !== reqId) return;

      const rawInfo: CompressionInfo = {
        sizeKB: rawResult.sizeKB,
        format: rawResult.format,
      };
      setRawImageDataUrl(rawResult.dataUrl);
      setRawCompressionInfo(rawInfo);
      setPhotoDirty(true);

      if (shouldApplyLight || removeBg) {
        const processed = await processImageDataUrl(rawResult.dataUrl, {
          lightingProfile: shouldApplyLight ? savedProfile : null,
          removeBackground: removeBg,
          bgTolerance,
          generateThumb: true,
          signal: controller.signal,
        });

        if (processReqIdRef.current !== reqId) return;

        setImageDataUrl(processed.dataUrl);
        setThumbDataUrl(processed.thumbDataUrl);
        setCompressionInfo({
          sizeKB: processed.sizeKB,
          format: processed.format,
        });
        if (shouldApplyLight) {
          setStatusNote('已自動套用你記住的房間燈光校正');
        }
      } else {
        setImageDataUrl(rawResult.dataUrl);
        setThumbDataUrl(rawResult.thumbDataUrl);
        setCompressionInfo(rawInfo);
      }
    } catch (err) {
      if (isAbortError(err) || processReqIdRef.current !== reqId) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '無法處理這張照片，請改選其他 JPG、PNG 或 WebP 圖片。'
      );
    } finally {
      if (processReqIdRef.current === reqId) {
        abortControllerRef.current = null;
        setIsCompressing(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    void processIncomingFile(file);
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void processIncomingFile(file);
  }

  async function handlePickWhitePoint(e: React.MouseEvent<HTMLImageElement>) {
    if (!isPickingWhite || !rawImageDataUrl || isSvg || isProcessing) return;
    const imgEl = previewImgRef.current;
    if (!imgEl) return;

    const rect = imgEl.getBoundingClientRect();
    const naturalRatio = imgEl.naturalWidth / Math.max(1, imgEl.naturalHeight);
    const boxRatio = rect.width / Math.max(1, rect.height);

    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;

    if (naturalRatio > boxRatio) {
      renderH = rect.width / naturalRatio;
      offsetY = (rect.height - renderH) / 2;
    } else {
      renderW = rect.height * naturalRatio;
      offsetX = (rect.width - renderW) / 2;
    }

    const normX = (e.clientX - rect.left - offsetX) / Math.max(1, renderW);
    const normY = (e.clientY - rect.top - offsetY) / Math.max(1, renderH);

    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return;

    setPickedMarker({
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100,
    });
    setIsPickingWhite(false);
    setCompareOriginal(false);
    setWarningNote(null);
    setStatusNote(null);
    setErrorMsg(null);
    setIsProcessing(true);

    cancelInFlightProcess();
    const reqId = processReqIdRef.current;

    try {
      const { profile, warning } = await sampleWhitePointDetailed(rawImageDataUrl, normX, normY);
      if (processReqIdRef.current !== reqId) return;

      saveLightingProfile(profile);
      setLightingProfile(profile);
      setApplyLighting(true);
      setUserDisabledLighting(false);
      setWarningNote(warning ?? null);

      await runPostProcess(rawImageDataUrl, {
        useLighting: true,
        profile,
        useRemoveBg: removeBg,
        tolerance: bgTolerance,
        successMessage: describeLightingTint(profile),
      });
    } catch (err) {
      if (processReqIdRef.current !== reqId) return;
      setIsProcessing(false);
      setErrorMsg(err instanceof Error ? err.message : '色彩校正失敗，請再點一次白紙區域。');
    }
  }

  async function handleToggleLighting() {
    if (!lightingProfile || !rawImageDataUrl || isSvg) return;
    const next = !applyLighting;
    setApplyLighting(next);
    setUserDisabledLighting(!next);
    setCompareOriginal(false);
    setPhotoDirty(true);
    await runPostProcess(rawImageDataUrl, {
      useLighting: next,
      profile: lightingProfile,
      useRemoveBg: removeBg,
      tolerance: bgTolerance,
      successMessage: next ? '已開啟房間燈光校正' : '已關閉燈光校正，顯示原色',
    });
  }

  async function handleToggleRemoveBg() {
    if (!rawImageDataUrl || isSvg) return;
    const next = !removeBg;
    setRemoveBg(next);
    setCompareOriginal(false);
    setPhotoDirty(true);
    await runPostProcess(rawImageDataUrl, {
      useLighting: applyLighting,
      profile: lightingProfile,
      useRemoveBg: next,
      tolerance: bgTolerance,
      successMessage: next ? '已去除純色背景，可微調強度' : '已還原背景',
    });
  }

  function handleToleranceSelect(val: number) {
    setBgTolerance(val);
    if (!removeBg || !rawImageDataUrl || isSvg) return;
    setCompareOriginal(false);
    void runPostProcess(rawImageDataUrl, {
      useLighting: applyLighting,
      profile: lightingProfile,
      useRemoveBg: true,
      tolerance: val,
    });
  }

  function handleToleranceSlider(val: number) {
    setBgTolerance(val);
    if (!removeBg || !rawImageDataUrl || isSvg) return;
    if (toleranceTimerRef.current !== null) {
      window.clearTimeout(toleranceTimerRef.current);
    }
    toleranceTimerRef.current = window.setTimeout(() => {
      toleranceTimerRef.current = null;
      void runPostProcess(rawImageDataUrl, {
        useLighting: applyLighting,
        profile: lightingProfile,
        useRemoveBg: true,
        tolerance: val,
      });
    }, 120);
  }

  function handleResetPhotoTools() {
    cancelInFlightProcess();
    setIsProcessing(false);
    setIsPickingWhite(false);
    setPickedMarker(null);
    setApplyLighting(false);
    setUserDisabledLighting(true);
    setRemoveBg(false);
    setCompareOriginal(false);
    setWarningNote(null);
    setStatusNote('已還原成未處理的原始照片');
    if (rawImageDataUrl) {
      setImageDataUrl(rawImageDataUrl);
      setThumbDataUrl(undefined);
      setCompressionInfo(rawCompressionInfo ?? estimateDataUrlInfo(rawImageDataUrl));
      setPhotoDirty(isEditMode ? userReplacedPhotoRef.current : true);
    }
  }

  function handleClearLightingProfile() {
    clearLightingProfile();
    setLightingProfile(null);
    setApplyLighting(false);
    setPickedMarker(null);
    setWarningNote(null);
    setStatusNote('已清除舊的房間燈光紀錄');
    if (rawImageDataUrl && !isSvg) {
      void runPostProcess(rawImageDataUrl, {
        useLighting: false,
        profile: null,
        useRemoveBg: removeBg,
        tolerance: bgTolerance,
      });
    }
  }

  function toggleSeason(target: Season) {
    dirtyMetaRef.current = true;
    setSeasons((prev) =>
      prev.includes(target) ? prev.filter((s) => s !== target) : [...prev, target]
    );
  }

  async function saveItem(addAnother: boolean) {
    if (isSaveDisabled) return;

    const finalName = name.trim() || autoNamePreview;
    const trimmedNote = note.trim();

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isEditMode && initialItemId && onSubmitEdit) {
        const patch: UpdateClothingItemPatch = {
          name: finalName,
          category,
          color,
          seasons,
          note: trimmedNote,
        };
        // 僅在照片確實變更時才寫入影像與縮圖，避免覆蓋 item_images 原圖
        if (photoDirty) {
          patch.imageDataUrl = imageDataUrl;
          patch.thumbnailDataUrl =
            thumbDataUrl ??
            (isSvg ? imageDataUrl : await generateThumbnailDataUrl(imageDataUrl, 320));
        }
        await onSubmitEdit(initialItemId, patch);
        onClose();
      } else {
        const finalThumb =
          thumbDataUrl ??
          (isSvg ? imageDataUrl : await generateThumbnailDataUrl(imageDataUrl, 320));
        await onSubmitAdd({
          name: finalName,
          category,
          color,
          seasons,
          imageDataUrl,
          thumbnailDataUrl: finalThumb,
          note: trimmedNote || undefined,
        });

        if (addAnother) {
          cancelInFlightProcess();
          userReplacedPhotoRef.current = false;
          dirtyMetaRef.current = false;
          setRawImageDataUrl('');
          setImageDataUrl('');
          setThumbDataUrl(undefined);
          setRawCompressionInfo(null);
          setCompressionInfo(null);
          setPhotoDirty(false);
          setName('');
          setNote('');
          setPickedMarker(null);
          setCompareOriginal(false);
          setIsPickingWhite(false);
          setWarningNote(null);
          setStatusNote(`已收進「${finalName}」，可繼續新增下一件！`);
        } else {
          onClose();
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEditMode
            ? '儲存修改時發生錯誤，請稍後再試。'
            : '新增衣物時發生錯誤，請稍後再試。'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void saveItem(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-form-modal-title"
    >
      <div
        className="pb-safe flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl md:max-w-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E5E2DC] bg-[#F8F7F4] px-5 py-3.5">
          <div>
            <h2 id="item-form-modal-title" className="text-base font-semibold text-[#242422]">
              {isEditMode ? '編輯衣物資訊' : '新增衣物'}
            </h2>
            <p className="text-xs text-[#75726A]">
              {isEditMode ? '更新照片或調整分類、色系與備註' : '拍一張照片、選分類就能快速收進衣櫃'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={requestClose}
            aria-label="關閉表單"
            className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Unsaved Changes Inline Confirm */}
        {confirmDiscard && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E6C5C1] bg-[#F9ECEA] px-5 py-2.5 text-xs text-[#A6443E]">
            <span className="font-medium">有尚未儲存的內容，確定要離開嗎？</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-1 text-xs font-medium text-[#242422]"
              >
                繼續編輯
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
                className="rounded-lg bg-[#A6443E] px-3 py-1 text-xs font-medium text-white"
              >
                捨棄變更
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Form Body */}
        <form
          id="item-form"
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {errorMsg && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs leading-relaxed text-[#A6443E]"
              >
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:items-start">
              {/* Left Column: Photo + Image Tools */}
              <div
                className="space-y-2.5 md:sticky md:top-0"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#242422]">
                    衣物照片 <span className="text-[#A6443E]">*</span>
                  </label>
                  {(isCompressing || isProcessing) && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2D4A3E]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {isCompressing ? '正在壓縮最佳化…' : '套用影像處理中…'}
                    </span>
                  )}
                  {!isCompressing && !isProcessing && compressionInfo && (
                    <span className="rounded-full bg-[#EAE6DF] px-2 py-0.5 text-[11px] font-medium text-[#2D4A3E]">
                      {compressionInfo.sizeKB} KB ({compressionInfo.format.toUpperCase()})
                    </span>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileChange}
                />

                {imageDataUrl ? (
                  <div className="space-y-2.5">
                    <div
                      className={`relative overflow-hidden rounded-2xl border bg-white ${
                        isDragOver
                          ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/30'
                          : isPickingWhite
                            ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/25'
                            : 'border-[#E5E2DC]'
                      }`}
                    >
                      <div
                        className={`relative flex aspect-[4/3] w-full items-center justify-center ${
                          removeBg && !compareOriginal ? 'checkerboard-bg' : 'bg-[#F8F7F4]'
                        }`}
                      >
                        <img
                          ref={previewImgRef}
                          src={previewSrc}
                          alt="衣物預覽"
                          onClick={(e) => void handlePickWhitePoint(e)}
                          className={`h-full w-full object-contain ${
                            isSvg ? 'p-4' : isPickingWhite ? 'cursor-crosshair' : ''
                          }`}
                        />

                        {/* White-point sampled marker */}
                        {pickedMarker && applyLighting && !compareOriginal && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#2D4A3E]/40 shadow"
                            style={{ left: `${pickedMarker.x}%`, top: `${pickedMarker.y}%` }}
                          />
                        )}
                      </div>

                      {isPickingWhite && (
                        <div className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-[#2D4A3E]/95 px-3 py-2 text-center text-xs font-medium text-white shadow-sm">
                          請直接點一下照片中的「白紙或白牆」來校正房間燈光
                        </div>
                      )}

                      {compareOriginal && (
                        <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-[#242422]/80 px-2.5 py-1 text-[11px] font-medium text-white">
                          原圖對比中
                        </div>
                      )}

                      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
                        {(applyLighting || removeBg) && !isSvg && (
                          <button
                            type="button"
                            onPointerDown={() => setCompareOriginal(true)}
                            onPointerUp={() => setCompareOriginal(false)}
                            onPointerLeave={() => setCompareOriginal(false)}
                            onPointerCancel={() => setCompareOriginal(false)}
                            aria-label="按住對比原圖"
                            className="inline-flex items-center gap-1 rounded-full border border-[#E5E2DC] bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-[#242422] shadow-xs hover:bg-[#EAE6DF]"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#6E6D68]" />
                            <span>按住看原圖</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isSubmitting || isCompressing}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white/95 px-3 py-1.5 text-xs font-medium text-[#242422] shadow-xs transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                        >
                          <Camera className="h-3.5 w-3.5 text-[#2D4A3E]" />
                          <span>更換</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Photo Tools */}
                    {!isSvg && (
                      <div className="space-y-2.5 rounded-2xl border border-[#E5E2DC] bg-white p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isCompressing || isSubmitting}
                            onClick={() => void handleToggleRemoveBg()}
                            aria-pressed={removeBg}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                              removeBg
                                ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                                : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#242422] hover:bg-[#EAE6DF]'
                            }`}
                          >
                            <Eraser className="h-3.5 w-3.5" />
                            <span>{removeBg ? '已去背' : '純色去背'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isCompressing || isSubmitting}
                            onClick={() => {
                              setIsPickingWhite((prev) => !prev);
                              setStatusNote(null);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                              isPickingWhite
                                ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                                : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#242422] hover:bg-[#EAE6DF]'
                            }`}
                          >
                            <Pipette className="h-3.5 w-3.5 text-[#2D4A3E]" />
                            <span>{isPickingWhite ? '取消選取' : '點白紙校正燈光'}</span>
                          </button>

                          {(applyLighting || removeBg) && (
                            <button
                              type="button"
                              disabled={isCompressing || isSubmitting}
                              onClick={handleResetPhotoTools}
                              className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[#6E6D68] hover:bg-[#EAE6DF] hover:text-[#242422]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>原圖</span>
                            </button>
                          )}
                        </div>

                        {/* Saved Room Lighting Toggle */}
                        {lightingProfile && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8F7F4] px-3 py-2 text-xs">
                            <button
                              type="button"
                              disabled={isCompressing || isSubmitting}
                              onClick={() => void handleToggleLighting()}
                              className="inline-flex items-center gap-1.5 text-left font-medium text-[#242422]"
                            >
                              <Sun
                                className={`h-3.5 w-3.5 ${
                                  applyLighting ? 'text-[#2D4A3E]' : 'text-[#75726A]'
                                }`}
                              />
                              <span>
                                {applyLighting ? '已套用房間燈光校正' : '點擊套用房間燈光校正'}
                              </span>
                              <span
                                className="h-3 w-3 rounded-full border border-[#CFCAC0]"
                                style={{ backgroundColor: lightingProfile.sampledHex }}
                                title="記錄的白點燈光色"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={handleClearLightingProfile}
                              className="text-[11px] text-[#75726A] underline underline-offset-2 hover:text-[#A6443E]"
                            >
                              清除
                            </button>
                          </div>
                        )}

                        {/* Remove BG Tolerance Presets + Slider */}
                        {removeBg && (
                          <div className="space-y-2 rounded-xl bg-[#F8F7F4] p-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[#6E6D68]">去背強度：{bgTolerance}</span>
                              <div className="flex items-center gap-1.5">
                                {TOLERANCE_PRESETS.map((preset) => (
                                  <button
                                    key={preset.value}
                                    type="button"
                                    disabled={isCompressing || isSubmitting}
                                    onClick={() => handleToleranceSelect(preset.value)}
                                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                      bgTolerance === preset.value
                                        ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                                        : 'border-[#E5E2DC] bg-white text-[#6E6D68] hover:bg-[#EAE6DF]'
                                    }`}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <input
                              type="range"
                              min={12}
                              max={64}
                              step={2}
                              value={bgTolerance}
                              aria-label="調整去背強度"
                              onChange={(e) => handleToleranceSlider(Number(e.target.value))}
                              className="w-full accent-[#2D4A3E]"
                            />
                          </div>
                        )}

                        {warningNote && (
                          <p role="status" className="text-[11px] text-[#C27D38]">
                            提醒：{warningNote}
                          </p>
                        )}

                        {statusNote && (
                          <p role="status" className="text-[11px] text-[#2D4A3E]">
                            {statusNote}
                          </p>
                        )}

                        {!lightingProfile && !removeBg && !statusNote && !warningNote && (
                          <p className="text-[11px] leading-relaxed text-[#75726A]">
                            小撇步：鋪在淺色床單或白牆拍，點「純色去背」效果最好；第一次在旁放張白紙並點「點白紙校正燈光」，之後會自動記住你的房間光線！
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex aspect-[4/3] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed bg-white px-4 text-center transition-colors disabled:opacity-60 ${
                      isDragOver
                        ? 'border-[#2D4A3E] bg-[#EEF3F0]/50'
                        : 'border-[#CFCAC0] hover:border-[#2D4A3E] hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EAE6DF] text-[#2D4A3E]">
                      {isCompressing ? (
                        <Loader2 className="h-6 w-6 animate-spin" />
                      ) : (
                        <ImagePlus className="h-6 w-6" />
                      )}
                    </div>
                    <div>
                      <div className="text-sm font-medium text-[#242422]">
                        {isCompressing ? '照片處理中…' : '點擊拍照、選相簿或拖曳圖片至此'}
                      </div>
                      <p className="mt-1 text-xs text-[#75726A]">
                        支援純色去背與房間燈光校正，自動產生高速縮圖
                      </p>
                    </div>
                  </button>
                )}

                {statusNote && !imageDataUrl && (
                  <p role="status" className="text-xs font-medium text-[#2D4A3E]">
                    {statusNote}
                  </p>
                )}
              </div>

              {/* Right Column: Form Metadata */}
              <div className="space-y-4">
                {/* Category Pills */}
                <div>
                  <label className="mb-2 block text-xs font-semibold text-[#242422]">分類</label>
                  <div className="flex flex-wrap gap-2">
                    {CATEGORIES.map((cat) => {
                      const selected = category === cat.value;
                      return (
                        <button
                          key={cat.value}
                          type="button"
                          onClick={() => {
                            dirtyMetaRef.current = true;
                            setCategory(cat.value);
                          }}
                          aria-pressed={selected}
                          className={`rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                              : 'border-[#E5E2DC] bg-white text-[#242422] hover:bg-[#EAE6DF]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Swatches */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#242422]">主要色系</label>
                    <span className="text-xs text-[#75726A]">已選：{COLOR_LABEL_MAP[color]}</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 rounded-2xl border border-[#E5E2DC] bg-white p-2.5 min-[420px]:grid-cols-7">
                    {COLORS.map((c) => {
                      const selected = color === c.value;
                      const isLight =
                        c.value === 'white' || c.value === 'beige' || c.value === 'yellow';
                      return (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => {
                            dirtyMetaRef.current = true;
                            setColor(c.value);
                          }}
                          aria-label={c.label}
                          aria-pressed={selected}
                          className="flex flex-col items-center gap-1 rounded-lg py-1 transition-transform active:scale-95"
                        >
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all ${
                              selected ? 'ring-2 ring-[#2D4A3E] ring-offset-2' : ''
                            }`}
                            style={{
                              backgroundColor: c.hex,
                              borderColor: c.borderHex ?? 'rgba(0,0,0,0.12)',
                            }}
                          >
                            {selected && (
                              <Check
                                className={`h-3.5 w-3.5 ${isLight ? 'text-[#242422]' : 'text-white'}`}
                                strokeWidth={2.5}
                              />
                            )}
                          </span>
                          <span
                            className={`text-[10px] leading-none ${
                              selected ? 'font-semibold text-[#2D4A3E]' : 'text-[#75726A]'
                            }`}
                          >
                            {c.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Name */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="clothing-name-input"
                      className="text-xs font-semibold text-[#242422]"
                    >
                      單品名稱 <span className="font-normal text-[#75726A]">（選填）</span>
                    </label>
                    <span className="text-[11px] text-[#75726A]">{name.length}/50</span>
                  </div>
                  <input
                    id="clothing-name-input"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      dirtyMetaRef.current = true;
                      setName(e.target.value);
                    }}
                    maxLength={50}
                    placeholder={`不填將自動命名（如：${autoNamePreview}）`}
                    className="w-full rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
                  />
                </div>

                {/* Optional Season Multi-Select */}
                <div>
                  <label className="mb-2 block text-xs font-semibold text-[#242422]">
                    適合季節 <span className="font-normal text-[#75726A]">（選填，可複選）</span>
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {SEASONS.map((s) => {
                      const selected = seasons.includes(s.value);
                      return (
                        <button
                          key={s.value}
                          type="button"
                          onClick={() => toggleSeason(s.value)}
                          aria-pressed={selected}
                          className={`rounded-xl border py-2 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                              : 'border-[#E5E2DC] bg-white text-[#6E6D68] hover:bg-[#EAE6DF]'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Note */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="clothing-note-input"
                      className="text-xs font-semibold text-[#242422]"
                    >
                      備註 <span className="font-normal text-[#75726A]">（選填）</span>
                    </label>
                    <span className="text-[11px] text-[#75726A]">{note.length}/200</span>
                  </div>
                  <textarea
                    id="clothing-note-input"
                    rows={3}
                    value={note}
                    onChange={(e) => {
                      dirtyMetaRef.current = true;
                      setNote(e.target.value);
                    }}
                    maxLength={200}
                    placeholder="例如：材質、洗滌注意事項或常搭單品…"
                    className="w-full resize-none rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Submit Footer */}
          <div className="shrink-0 border-t border-[#E5E2DC] bg-[#F8F7F4] px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {!isEditMode && (
                <button
                  type="button"
                  disabled={isSaveDisabled}
                  onClick={() => void saveItem(true)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2D4A3E] bg-white px-4 py-2.5 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#EEF3F0] disabled:cursor-not-allowed disabled:border-[#E5E2DC] disabled:text-[#75726A] sm:flex-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>儲存並繼續新增</span>
                </button>
              )}

              <button
                type="submit"
                disabled={isSaveDisabled}
                className="flex min-w-[140px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#233B31] disabled:cursor-not-allowed disabled:bg-[#EAE6DF] disabled:text-[#75726A]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>儲存中…</span>
                  </>
                ) : isEditMode ? (
                  <span>儲存變更</span>
                ) : (
                  <span>收進我的衣櫃</span>
                )}
              </button>
            </div>
            {!imageDataUrl && !isCompressing && (
              <p className="mt-1.5 text-center text-[11px] text-[#75726A]">
                請先拍攝或選擇一張衣物照片即可儲存
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
