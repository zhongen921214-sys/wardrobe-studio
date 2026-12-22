import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Pencil,
  Sparkles,
  Trash2,
  WashingMachine,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABEL_MAP,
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
}

export function ItemDetailModal({
  item,
  onClose,
  onEdit,
  onDelete,
  onToggleWash,
}: ItemDetailModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<'wash' | 'delete' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDelete(false);
    setBusyAction(null);
    setErrorMsg(null);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && busyAction !== 'delete') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, busyAction, onClose]);

  if (!item) return null;

  const isSvg = item.imageDataUrl.startsWith('data:image/svg+xml');
  const colorHex = COLOR_HEX_MAP[item.color];
  const isLightSwatch = item.color === 'white' || item.color === 'beige';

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={() => {
        if (busyAction !== 'delete') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
    >
      <div
        className="pb-safe max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E8E5DE] bg-[#F8F7F4]/95 px-5 py-3.5 backdrop-blur-sm">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="item-detail-title" className="truncate text-base font-semibold text-[#242422]">
              {item.name}
            </h2>
            {item.isDemo && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EAE6DF] px-2 py-0.5 text-[11px] font-medium text-[#75726A]">
                <Sparkles className="h-3 w-3" />
                示範
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={busyAction === 'delete'}
            onClick={onClose}
            aria-label="關閉衣物詳情"
            className="rounded-lg p-1.5 text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs text-[#A6443E]">
              {errorMsg}
            </div>
          )}

          {/* Full Photo Preview */}
          <div className="relative overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white">
            <div className="flex aspect-[4/5] max-h-[44vh] w-full items-center justify-center bg-[#F8F7F4]">
              <img
                src={item.imageDataUrl}
                alt={item.name}
                className={`h-full w-full ${isSvg ? 'object-contain p-5' : 'object-contain'}`}
              />
            </div>

            {item.needsWash && (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#C27D38] px-2.5 py-1 text-xs font-medium text-white shadow-sm">
                <WashingMachine className="h-3.5 w-3.5" />
                待洗
              </span>
            )}
          </div>

          {/* Metadata Tags */}
          <div className="rounded-2xl border border-[#E8E5DE] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#EAE6DF] px-3 py-1 text-xs font-medium text-[#242422]">
                {CATEGORY_LABEL_MAP[item.category]}
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E5DE] bg-[#F8F7F4] px-3 py-1 text-xs font-medium text-[#242422]">
                <span
                  className="h-3 w-3 rounded-full"
                  style={{
                    backgroundColor: colorHex,
                    border: isLightSwatch ? '1px solid #D5D2CA' : '1px solid rgba(0,0,0,0.08)',
                  }}
                />
                {COLOR_LABEL_MAP[item.color]}
              </span>

              {item.seasons.length > 0 ? (
                item.seasons.map((season) => (
                  <span
                    key={season}
                    className="rounded-full border border-[#E8E5DE] bg-white px-2.5 py-1 text-xs text-[#75726A]"
                  >
                    {SEASON_LABEL_MAP[season]}
                  </span>
                ))
              ) : (
                <span className="rounded-full border border-dashed border-[#E8E5DE] px-2.5 py-1 text-xs text-[#75726A]">
                  未指定季節
                </span>
              )}
            </div>

            {item.note && (
              <div className="rounded-xl bg-[#F8F7F4] px-3.5 py-2.5 text-xs leading-relaxed text-[#242422]">
                <span className="font-medium text-[#75726A]">備註：</span>
                {item.note}
              </div>
            )}
          </div>

          {/* Quick Action: Toggle Wash */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleToggleWash()}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-xs font-medium transition-colors disabled:opacity-50 ${
              item.needsWash
                ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E] hover:bg-[#E2ECE6]'
                : 'border-[#E8E5DE] bg-white text-[#C27D38] hover:bg-[#FDF6EE]'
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

          {/* Edit & Delete Actions */}
          <div className="rounded-2xl border border-[#E8E5DE] bg-white p-3">
            {confirmDelete ? (
              <div className="space-y-2.5 rounded-xl bg-[#FDF5F4] p-3">
                <p className="text-xs font-medium text-[#A6443E]">
                  確定刪除「{item.name}」？刪除後無法復原，已收藏穿搭中的此單品位置也會一併清除。
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleConfirmDelete()}
                    className="flex-1 rounded-lg bg-[#A6443E] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#8E3833] disabled:opacity-50"
                  >
                    {busyAction === 'delete' ? '刪除中…' : '確定刪除？'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg border border-[#E8E5DE] bg-white px-4 py-2 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onEdit(item)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#2D4A3E]" />
                  <span>編輯資訊</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-white px-3.5 py-2.5 text-xs font-medium text-[#A6443E] transition-colors hover:border-[#E6C5C1] hover:bg-[#FDF5F4] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>刪除衣物</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
