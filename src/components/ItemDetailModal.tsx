import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Grid,
  Layers,
  Pencil,
  Sparkles,
  Trash2,
  WashingMachine,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABEL_MAP,
  COLOR_BORDER_MAP,
  COLOR_HEX_MAP,
  COLOR_LABEL_MAP,
  SEASON_LABEL_MAP,
} from '../constants/wardrobe';
import type { ClothingItem } from '../types/wardrobe';

export interface ItemDetailModalProps {
  item: ClothingItem | null;
  onClose: () => void;
  onEdit: (item: ClothingItem) => void;
  onDelete: (id: string) => Promise<void>;
  onToggleWash: (id: string) => Promise<void>;
  getItemFullImage?: (id: string) => Promise<string | null>;
  onDuplicate?: (id: string) => Promise<ClothingItem | null>;
  onWearInStudio?: (item: ClothingItem) => void;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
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

function formatDateTW(timestamp?: number): string | null {
  if (!timestamp || !Number.isFinite(timestamp)) return null;
  try {
    return new Intl.DateTimeFormat('zh-TW', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return null;
  }
}

export function ItemDetailModal({
  item,
  onClose,
  onEdit,
  onDelete,
  onToggleWash,
  getItemFullImage,
  onDuplicate,
  onWearInStudio,
  onPrev,
  onNext,
  positionLabel,
}: ItemDetailModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<'wash' | 'delete' | 'duplicate' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkerBg, setCheckerBg] = useState(false);
  const [fullImageUrl, setFullImageUrl] = useState<string | null>(null);

  const isOpen = Boolean(item);
  const itemId = item?.id ?? null;
  const fallbackUrl = item?.thumbnailDataUrl || item?.imageDataUrl || '';
  const displayUrl = fullImageUrl || fallbackUrl;

  useEffect(() => {
    setConfirmDelete(false);
    setBusyAction(null);
    setErrorMsg(null);
    setFullImageUrl(null);
  }, [itemId]);

  // 非同步載入原解析度照片（立即顯示縮圖，載入完無縫切換）
  useEffect(() => {
    if (!item || !getItemFullImage) return;
    if (fallbackUrl.startsWith('data:image/svg+xml')) return;
    if (item.hasFullImage === false) return;

    let cancelled = false;
    void getItemFullImage(item.id)
      .then((url) => {
        if (!cancelled && url) {
          setFullImageUrl(url);
        }
      })
      .catch(() => {
        // 靜默維持縮圖顯示
      });

    return () => {
      cancelled = true;
    };
  }, [item, getItemFullImage, fallbackUrl]);

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && busyAction !== 'delete') {
        onClose();
      } else if (e.key === 'ArrowLeft' && onPrev && busyAction === null) {
        onPrev();
      } else if (e.key === 'ArrowRight' && onNext && busyAction === null) {
        onNext();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, busyAction, onClose, onPrev, onNext]);

  if (!item) return null;

  const isSvg = displayUrl.startsWith('data:image/svg+xml');
  const colorHex = COLOR_HEX_MAP[item.color];
  const colorBorder = COLOR_BORDER_MAP[item.color] ?? 'rgba(0,0,0,0.08)';
  const createdText = formatDateTW(item.createdAt);
  const lastWornText = formatDateTW(item.lastWornAt);

  async function handleToggleWash() {
    if (!item || busyAction) return;
    setBusyAction('wash');
    setErrorMsg(null);
    try {
      await onToggleWash(item.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '更新洗衣狀態失敗，請再試一次。');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDuplicate() {
    if (!item || !onDuplicate || busyAction) return;
    setBusyAction('duplicate');
    setErrorMsg(null);
    try {
      await onDuplicate(item.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '複製衣物失敗，請再試一次。');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDelete() {
    if (!item || busyAction) return;
    setBusyAction('delete');
    setErrorMsg(null);
    try {
      await onDelete(item.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '刪除衣物失敗，請稍後再試。');
      setBusyAction(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
      onClick={() => {
        if (busyAction !== 'delete') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
    >
      <div
        className="pb-safe flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl md:max-w-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E5E2DC] bg-[#F8F7F4] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 id="item-detail-title" className="truncate text-base font-semibold text-[#242422]">
              {item.name}
            </h2>
            {item.isDemo && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EAE6DF] px-2 py-0.5 text-[11px] font-medium text-[#6E6D68]">
                <Sparkles className="h-3 w-3" />
                示範
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(onPrev || onNext) && (
              <div className="mr-1 flex items-center gap-1">
                {positionLabel && (
                  <span className="hidden text-[11px] text-[#75726A] sm:inline">
                    {positionLabel}
                  </span>
                )}
                <button
                  type="button"
                  disabled={!onPrev || busyAction !== null}
                  onClick={onPrev}
                  aria-label="上一件衣物"
                  className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!onNext || busyAction !== null}
                  onClick={onNext}
                  aria-label="下一件衣物"
                  className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={busyAction === 'delete'}
              onClick={onClose}
              aria-label="關閉衣物詳情"
              className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body (2-column split on md+) */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs text-[#A6443E]"
            >
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
            {/* Left: Photo Preview */}
            <div className="relative overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white">
              <div
                className={`flex min-h-[200px] aspect-[4/5] max-h-[55dvh] w-full items-center justify-center md:max-h-[62dvh] ${
                  checkerBg ? 'checkerboard-bg' : 'bg-[#F8F7F4]'
                }`}
              >
                <img
                  src={displayUrl}
                  alt={item.name}
                  decoding="async"
                  className={`h-full w-full object-contain ${isSvg ? 'p-5' : ''}`}
                />
              </div>

              {item.needsWash && (
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#C27D38] px-2.5 py-1 text-xs font-medium text-white shadow-xs">
                  <WashingMachine className="h-3.5 w-3.5" />
                  待洗
                </span>
              )}

              {!isSvg && (
                <button
                  type="button"
                  onClick={() => setCheckerBg((prev) => !prev)}
                  aria-pressed={checkerBg}
                  title="切換透明底棋盤格預覽"
                  className={`absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-xs transition-colors ${
                    checkerBg
                      ? 'border-[#2D4A3E] bg-[#2D4A3E] text-white'
                      : 'border-[#E5E2DC] bg-white/95 text-[#6E6D68] hover:text-[#242422]'
                  }`}
                >
                  <Grid className="h-3 w-3" />
                  <span>{checkerBg ? '棋盤底' : '素色底'}</span>
                </button>
              )}
            </div>

            {/* Right: Metadata & Actions */}
            <div className="space-y-3.5">
              {/* Metadata Tags */}
              <div className="space-y-3 rounded-2xl border border-[#E5E2DC] bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#EAE6DF] px-3 py-1 text-xs font-medium text-[#242422]">
                    {CATEGORY_LABEL_MAP[item.category]}
                  </span>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-1 text-xs font-medium text-[#242422]">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{
                        backgroundColor: colorHex,
                        border: `1px solid ${colorBorder}`,
                      }}
                    />
                    {COLOR_LABEL_MAP[item.color]}
                  </span>

                  {item.seasons.length > 0 ? (
                    item.seasons.map((season) => (
                      <span
                        key={season}
                        className="rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 text-xs text-[#6E6D68]"
                      >
                        {SEASON_LABEL_MAP[season]}
                      </span>
                    ))
                  ) : (
                    <span className="rounded-full border border-dashed border-[#E5E2DC] px-2.5 py-1 text-xs text-[#75726A]">
                      未指定季節
                    </span>
                  )}
                </div>

                {/* Usage Stats */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[#F8F7F4] px-3 py-2">
                    <div className="text-[11px] text-[#75726A]">已穿次數</div>
                    <div className="mt-0.5 font-semibold text-[#242422]">
                      {item.wearCount ?? 0} 次
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F8F7F4] px-3 py-2">
                    <div className="text-[11px] text-[#75726A]">
                      {lastWornText ? '上次穿著' : '加入日期'}
                    </div>
                    <div className="mt-0.5 font-semibold text-[#242422]">
                      {lastWornText ?? createdText ?? '—'}
                    </div>
                  </div>
                </div>

                {item.note && (
                  <div className="rounded-xl bg-[#F8F7F4] px-3.5 py-2.5 text-xs leading-relaxed text-[#242422]">
                    <span className="font-medium text-[#75726A]">備註：</span>
                    {item.note}
                  </div>
                )}
              </div>

              {/* Primary Quick Actions */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-1">
                {onWearInStudio && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      onWearInStudio(item);
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-3.5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
                  >
                    <Layers className="h-4 w-4" />
                    <span>用這件去穿搭實驗室</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleToggleWash()}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    item.needsWash
                      ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E] hover:bg-[#E2ECE6]'
                      : 'border-[#E5E2DC] bg-white text-[#C27D38] hover:bg-[#FDF5EC]'
                  }`}
                >
                  {item.needsWash ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>已洗淨可穿</span>
                    </>
                  ) : (
                    <>
                      <WashingMachine className="h-4 w-4" />
                      <span>標記為待洗</span>
                    </>
                  )}
                </button>
              </div>

              {/* Edit / Duplicate / Delete Actions */}
              <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3">
                {confirmDelete ? (
                  <div className="space-y-2.5 rounded-xl bg-[#FDF5F4] p-3">
                    <p className="text-xs leading-relaxed font-medium text-[#A6443E]">
                      確定刪除「{item.name}」？刪除後無法復原，已收藏穿搭中的此單品位置也會一併清除。
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleConfirmDelete()}
                        className="flex-1 rounded-lg bg-[#A6443E] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#8E3833] disabled:opacity-50"
                      >
                        {busyAction === 'delete' ? '刪除中…' : '確定刪除'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => onEdit(item)}
                      className="flex min-w-[100px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5 text-[#2D4A3E]" />
                      <span>編輯資訊</span>
                    </button>

                    {onDuplicate && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleDuplicate()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                      >
                        <Copy className="h-3.5 w-3.5 text-[#6E6D68]" />
                        <span>{busyAction === 'duplicate' ? '複製中…' : '複製'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3 py-2.5 text-xs font-medium text-[#A6443E] transition-colors hover:border-[#E6C5C1] hover:bg-[#FDF5F4] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>刪除</span>
                    </button>
                  </div>
                )}
              </div>

              {(onPrev || onNext) && (
                <p className="hidden text-center text-[11px] text-[#75726A] md:block">
                  提示：可用鍵盤 ← / → 快速瀏覽前後單品，按 Esc 關閉
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
