import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Eraser,
  ImagePlus,
  Loader2,
  Pipette,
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
  compressImageFile,
  processImageDataUrl,
  sampleWhitePointFromDataUrl,
} from '../lib/imageUtils';
import {
  clearLightingProfile,
  describeLightingTint,
  loadLightingProfile,
  saveLightingProfile,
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

export function ItemFormModal({
  isOpen,
  onClose,
  initialItem,
  defaultCategory = 'top',
  onSubmitAdd,
  onSubmitEdit,
}: ItemFormModalProps) {
  const isEditMode = Boolean(initialItem);

  const [rawImageDataUrl, setRawImageDataUrl] = useState<string>('');
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [category, setCategory] = useState<ClothingCategory>(defaultCategory);
  const [color, setColor] = useState<ClothingColor>('white');
  const [name, setName] = useState<string>('');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [note, setNote] = useState<string>('');

  const [lightingProfile, setLightingProfile] = useState<LightingProfile | null>(null);
  const [applyLighting, setApplyLighting] = useState<boolean>(false);
  const [isPickingWhite, setIsPickingWhite] = useState<boolean>(false);
  const [removeBg, setRemoveBg] = useState<boolean>(false);
  const [bgTolerance, setBgTolerance] = useState<number>(32);

  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [compressionInfo, setCompressionInfo] = useState<CompressionInfo | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const savedProfile = loadLightingProfile();
    setLightingProfile(savedProfile);
    setApplyLighting(Boolean(savedProfile) && !initialItem);
    setIsPickingWhite(false);
    setRemoveBg(false);
    setBgTolerance(32);
    setStatusNote(null);

    if (initialItem) {
      setRawImageDataUrl(initialItem.imageDataUrl);
      setImageDataUrl(initialItem.imageDataUrl);
      setCategory(initialItem.category);
      setColor(initialItem.color);
      setName(initialItem.name);
      setSeasons(initialItem.seasons);
      setNote(initialItem.note ?? '');
    } else {
      setRawImageDataUrl('');
      setImageDataUrl('');
      setCategory(defaultCategory);
      setColor('white');
      setName('');
      setSeasons([]);
      setNote('');
    }

    setCompressionInfo(null);
    setIsCompressing(false);
    setIsProcessing(false);
    setIsSubmitting(false);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [isOpen, initialItem, defaultCategory]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const isSvg = imageDataUrl.startsWith('data:image/svg+xml');
  const autoNamePreview = `${COLOR_LABEL_MAP[color]}${CATEGORY_LABEL_MAP[category]}`;
  const isBusy = isCompressing || isProcessing || isSubmitting;
  const isSaveDisabled = isBusy || !imageDataUrl;

  async function runPostProcess(
    source: string,
    opts: {
      useLighting: boolean;
      profile: LightingProfile | null;
      useRemoveBg: boolean;
      tolerance: number;
    }
  ) {
    if (!source || source.startsWith('data:image/svg+xml')) return;

    if (!opts.useLighting && !opts.useRemoveBg) {
      setImageDataUrl(source);
      return;
    }

    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await processImageDataUrl(source, {
        lightingProfile: opts.useLighting ? opts.profile : null,
        removeBackground: opts.useRemoveBg,
        bgTolerance: opts.tolerance,
      });
      setImageDataUrl(result.dataUrl);
      setCompressionInfo({
        sizeKB: result.sizeKB,
        format: result.format,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '圖片處理失敗，請稍後再試。');
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    setIsPickingWhite(false);
    setErrorMsg(null);
    setStatusNote(null);
    setCompressionInfo(null);

    try {
      const result = await compressImageFile(file);
      setRawImageDataUrl(result.dataUrl);
      setCompressionInfo({
        sizeKB: result.sizeKB,
        format: result.format,
      });

      const savedProfile = loadLightingProfile();
      setLightingProfile(savedProfile);
      const shouldApplyLight = Boolean(savedProfile);
      setApplyLighting(shouldApplyLight);

      if (shouldApplyLight || removeBg) {
        const processed = await processImageDataUrl(result.dataUrl, {
          lightingProfile: shouldApplyLight ? savedProfile : null,
          removeBackground: removeBg,
          bgTolerance,
        });
        setImageDataUrl(processed.dataUrl);
        setCompressionInfo({
          sizeKB: processed.sizeKB,
          format: processed.format,
        });
        if (shouldApplyLight) {
          setStatusNote('已自動套用你記住的房間燈光校正');
        }
      } else {
        setImageDataUrl(result.dataUrl);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '無法處理這張照片，請改選其他 JPG、PNG 或 WebP 圖片。'
      );
    } finally {
      setIsCompressing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handlePickWhitePoint(e: React.MouseEvent<HTMLImageElement>) {
    if (!isPickingWhite || !rawImageDataUrl || isSvg) return;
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

    setIsPickingWhite(false);
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const profile = await sampleWhitePointFromDataUrl(rawImageDataUrl, normX, normY);
      saveLightingProfile(profile);
      setLightingProfile(profile);
      setApplyLighting(true);
      await runPostProcess(rawImageDataUrl, {
        useLighting: true,
        profile,
        useRemoveBg: removeBg,
        tolerance: bgTolerance,
      });
      setStatusNote(describeLightingTint(profile));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '色彩校正失敗，請再點一次白紙區域。');
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleToggleLighting() {
    if (!lightingProfile || !rawImageDataUrl) return;
    const next = !applyLighting;
    setApplyLighting(next);
    setStatusNote(next ? '已開啟房間燈光校正' : '已關閉燈光校正，顯示原色');
    await runPostProcess(rawImageDataUrl, {
      useLighting: next,
      profile: lightingProfile,
      useRemoveBg: removeBg,
      tolerance: bgTolerance,
    });
  }

  async function handleToggleRemoveBg() {
    if (!rawImageDataUrl || isSvg) return;
    const next = !removeBg;
    setRemoveBg(next);
    setStatusNote(next ? '已去除純色背景，可微調強度' : '已還原背景');
    await runPostProcess(rawImageDataUrl, {
      useLighting: applyLighting,
      profile: lightingProfile,
      useRemoveBg: next,
      tolerance: bgTolerance,
    });
  }

  async function handleToleranceChange(val: number) {
    setBgTolerance(val);
    if (!removeBg || !rawImageDataUrl || isSvg) return;
    await runPostProcess(rawImageDataUrl, {
      useLighting: applyLighting,
      profile: lightingProfile,
      useRemoveBg: true,
      tolerance: val,
    });
  }

  async function handleResetPhotoTools() {
    setIsPickingWhite(false);
    setApplyLighting(false);
    setRemoveBg(false);
    setStatusNote('已還原成未處理的原始照片');
    if (rawImageDataUrl) {
      setImageDataUrl(rawImageDataUrl);
    }
  }

  function handleClearLightingProfile() {
    clearLightingProfile();
    setLightingProfile(null);
    setApplyLighting(false);
    setStatusNote('已清除舊的房間燈光紀錄');
    if (rawImageDataUrl) {
      void runPostProcess(rawImageDataUrl, {
        useLighting: false,
        profile: null,
        useRemoveBg: removeBg,
        tolerance: bgTolerance,
      });
    }
  }

  function toggleSeason(target: Season) {
    setSeasons((prev) =>
      prev.includes(target) ? prev.filter((s) => s !== target) : [...prev, target]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSaveDisabled) return;

    const finalName = name.trim() || autoNamePreview;
    const trimmedNote = note.trim();

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isEditMode && initialItem && onSubmitEdit) {
        await onSubmitEdit(initialItem.id, {
          name: finalName,
          category,
          color,
          seasons,
          imageDataUrl,
          note: trimmedNote,
        });
      } else {
        await onSubmitAdd({
          name: finalName,
          category,
          color,
          seasons,
          imageDataUrl,
          note: trimmedNote || undefined,
        });
      }
      onClose();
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-form-modal-title"
    >
      <div
        className="pb-safe max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E8E5DE] bg-[#F8F7F4]/95 px-5 py-4 backdrop-blur-sm">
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
            onClick={onClose}
            aria-label="關閉表單"
            className="rounded-lg p-1.5 text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs leading-relaxed text-[#A6443E]">
              {errorMsg}
            </div>
          )}

          {/* 1. Photo Input */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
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
                    isPickingWhite
                      ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/25'
                      : 'border-[#E8E5DE]'
                  }`}
                >
                  <div
                    className={`flex aspect-[4/3] w-full items-center justify-center ${
                      removeBg
                        ? 'bg-[radial-gradient(#E2DFD7_1px,transparent_1px)] [background-size:12px_12px] bg-[#F8F7F4]'
                        : 'bg-[#F8F7F4]'
                    }`}
                  >
                    <img
                      ref={previewImgRef}
                      src={imageDataUrl}
                      alt="衣物預覽"
                      onClick={(e) => void handlePickWhitePoint(e)}
                      className={`h-full w-full object-contain ${
                        isSvg ? 'p-4' : isPickingWhite ? 'cursor-crosshair' : ''
                      }`}
                    />
                  </div>

                  {isPickingWhite && (
                    <div className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-[#2D4A3E]/90 px-3 py-2 text-center text-xs font-medium text-white shadow-sm">
                      請直接點一下照片中的「白紙或白牆」來校正房間燈光
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-[#E8E5DE] bg-white/95 px-3 py-1.5 text-xs font-medium text-[#242422] shadow-sm backdrop-blur-sm transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#2D4A3E]" />
                    <span>更換照片</span>
                  </button>
                </div>

                {/* Quick Photo Tools: Room Lighting Calibration & Simple Bg Removal */}
                {!isSvg && (
                  <div className="rounded-2xl border border-[#E8E5DE] bg-white p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleRemoveBg()}
                        aria-pressed={removeBg}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          removeBg
                            ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                            : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] hover:bg-[#EAE6DF]'
                        }`}
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        <span>{removeBg ? '已去背' : '純色去背'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setIsPickingWhite((prev) => !prev);
                          setStatusNote(null);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          isPickingWhite
                            ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                            : 'border-[#E8E5DE] bg-[#F8F7F4] text-[#242422] hover:bg-[#EAE6DF]'
                        }`}
                      >
                        <Pipette className="h-3.5 w-3.5 text-[#2D4A3E]" />
                        <span>{isPickingWhite ? '取消選取' : '點白紙校正燈光'}</span>
                      </button>

                      {(applyLighting || removeBg) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResetPhotoTools()}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[#75726A] hover:bg-[#EAE6DF] hover:text-[#242422]"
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
                          disabled={isBusy}
                          onClick={() => void handleToggleLighting()}
                          className="inline-flex items-center gap-1.5 text-left font-medium text-[#242422]"
                        >
                          <Sun
                            className={`h-3.5 w-3.5 ${
                              applyLighting ? 'text-[#2D4A3E]' : 'text-[#75726A]'
                            }`}
                          />
                          <span>{applyLighting ? '已套用房間燈光校正' : '點擊套用房間燈光校正'}</span>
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

                    {/* Remove BG Tolerance Presets */}
                    {removeBg && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#75726A]">去背強度：</span>
                        <div className="flex items-center gap-1.5">
                          {TOLERANCE_PRESETS.map((preset) => (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToleranceChange(preset.value)}
                              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                bgTolerance === preset.value
                                  ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                                  : 'border-[#E8E5DE] bg-white text-[#75726A] hover:bg-[#EAE6DF]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {statusNote && (
                      <p className="text-[11px] text-[#2D4A3E]">{statusNote}</p>
                    )}

                    {!lightingProfile && !removeBg && !statusNote && (
                      <p className="text-[11px] leading-relaxed text-[#75726A]">
                        小撇步：鋪在淺色床單或白牆拍，點「純色去背」效果最好；第一次拍照在旁放張白紙並點「點白紙校正燈光」，之後就會自動記住你的房間光線！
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
                className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#CFCAC0] bg-white px-4 text-center transition-colors hover:border-[#2D4A3E] hover:bg-[#FAF9F6] disabled:opacity-60"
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
                    {isCompressing ? '照片處理中…' : '點擊拍照或從相簿選擇照片'}
                  </div>
                  <p className="mt-1 text-xs text-[#75726A]">
                    支援純色去背與房間燈光白平衡校正，照片壓縮後存在本機
                  </p>
                </div>
              </button>
            )}
          </div>

          {/* 2. Fast Category Pills */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#242422]">分類</label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => {
                const selected = category === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategory(cat.value)}
                    className={`rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                        : 'border-[#E8E5DE] bg-white text-[#242422] hover:bg-[#EAE6DF]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Color Swatches */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#242422]">主要色系</label>
              <span className="text-xs text-[#75726A]">已選：{COLOR_LABEL_MAP[color]}</span>
            </div>
            <div className="grid grid-cols-7 gap-2 rounded-2xl border border-[#E8E5DE] bg-white p-3">
              {COLORS.map((c) => {
                const selected = color === c.value;
                const isLight = c.value === 'white' || c.value === 'beige' || c.value === 'yellow';
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setColor(c.value)}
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

          {/* 4. Optional Name */}
          <div>
            <label htmlFor="clothing-name-input" className="mb-1.5 block text-xs font-semibold text-[#242422]">
              單品名稱 <span className="font-normal text-[#75726A]">（選填）</span>
            </label>
            <input
              id="clothing-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              placeholder={`不填將自動命名（如：${autoNamePreview}）`}
              className="w-full rounded-xl border border-[#E8E5DE] bg-white px-3.5 py-2.5 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
            />
          </div>

          {/* 5. Optional Season Multi-Select */}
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
                    className={`rounded-xl border py-2 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                        : 'border-[#E8E5DE] bg-white text-[#75726A] hover:bg-[#EAE6DF]'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6. Optional Note */}
          <div>
            <label htmlFor="clothing-note-input" className="mb-1.5 block text-xs font-semibold text-[#242422]">
              備註 <span className="font-normal text-[#75726A]">（選填）</span>
            </label>
            <textarea
              id="clothing-note-input"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="例如：材質、洗滌注意事項或常搭單品…"
              className="w-full resize-none rounded-xl border border-[#E8E5DE] bg-white px-3.5 py-2.5 text-sm text-[#242422] placeholder:text-[#75726A]/70 focus:border-[#2D4A3E] focus:outline-none"
            />
          </div>

          {/* Submit */}
          <div className="pt-1">
            <button
              type="submit"
              disabled={isSaveDisabled}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[#243C32] disabled:cursor-not-allowed disabled:bg-[#EAE6DF] disabled:text-[#75726A]"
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
            {!imageDataUrl && !isCompressing && (
              <p className="mt-2 text-center text-[11px] text-[#75726A]">
                請先拍攝或選擇一張衣物照片即可儲存
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
