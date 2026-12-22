import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderArchive,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClearDemoResult,
  ImportBackupMode,
  ImportBackupResult,
  LoadDemoResult,
} from '../hooks/useWardrobe';
import { detectInAppBrowser } from '../lib/inAppBrowser';
import {
  clearLightingProfile,
  describeLightingTint,
  loadLightingProfile,
  type LightingProfile,
} from '../lib/lightingProfile';
import type { ClothingItem, OutfitSlots, SavedOutfit } from '../types/wardrobe';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: ClothingItem[];
  outfits: SavedOutfit[];
  userItemCount: number;
  demoItemCount: number;
  hasDemoData: boolean;
  storagePersisted: boolean;
  onLoadDemoData: () => Promise<LoadDemoResult>;
  onClearDemoData: () => Promise<ClearDemoResult>;
  onExportJson: () => string;
  onImportJson: (file: File, mode?: ImportBackupMode) => Promise<ImportBackupResult>;
}

const SLOT_KEYS: (keyof OutfitSlots)[] = [
  'outerwearId',
  'topId',
  'bottomId',
  'shoesId',
  'accessoryId',
];

export function SettingsModal({
  isOpen,
  onClose,
  items,
  outfits,
  userItemCount,
  demoItemCount,
  hasDemoData,
  storagePersisted,
  onLoadDemoData,
  onClearDemoData,
  onExportJson,
  onImportJson,
}: SettingsModalProps) {
  const [browserInfo] = useState(() => detectInAppBrowser());
  const [busyAction, setBusyAction] = useState<'loadDemo' | 'clearDemo' | 'import' | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [importMode, setImportMode] = useState<ImportBackupMode>('merge');
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);
  const [lightingProfile, setLightingProfile] = useState<LightingProfile | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLightingProfile(loadLightingProfile());
    } else {
      setConfirmClearDemo(false);
      setPendingReplaceFile(null);
      setFeedback(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Check if any user-created outfit references a demo item
  const affectedUserOutfitCount = useMemo(() => {
    const demoIds = new Set(items.filter((i) => i.isDemo).map((i) => i.id));
    if (demoIds.size === 0) return 0;

    return outfits.filter((outfit) => {
      if (outfit.isDemo) return false;
      return SLOT_KEYS.some((key) => {
        const val = outfit.slots[key];
        return Boolean(val && demoIds.has(val));
      });
    }).length;
  }, [items, outfits]);

  const userOutfitCount = useMemo(
    () => outfits.filter((o) => !o.isDemo).length,
    [outfits]
  );

  if (!isOpen) return null;

  async function handleLoadDemo() {
    setBusyAction('loadDemo');
    setFeedback(null);
    try {
      const res = await onLoadDemoData();
      setFeedback({
        type: 'success',
        text:
          res.addedItems > 0 || res.addedOutfits > 0
            ? `已載入 ${res.addedItems} 件示範衣物與 ${res.addedOutfits} 套示範穿搭，你的原有衣物完全保留。`
            : '示範衣櫃已還原為預設內容，你的原有衣物完全保留。',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '載入示範資料時發生錯誤。',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function executeClearDemo() {
    setBusyAction('clearDemo');
    setFeedback(null);
    try {
      const res = await onClearDemoData();
      setConfirmClearDemo(false);
      const extra =
        res.affectedUserOutfits > 0
          ? `（已自動清掉 ${res.affectedUserOutfits} 套自訂穿搭中的示範單品位置，穿搭本身已保留）`
          : '';
      setFeedback({
        type: 'success',
        text: `已清空 ${res.removedItems} 件示範衣物與 ${res.removedOutfits} 套示範穿搭，你的個人衣物皆完整保留${extra}。`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '清空示範資料時發生錯誤。',
      });
    } finally {
      setBusyAction(null);
    }
  }

  function handleClearDemoClick() {
    if (affectedUserOutfitCount > 0 && !confirmClearDemo) {
      setConfirmClearDemo(true);
      setFeedback(null);
      return;
    }
    void executeClearDemo();
  }

  function handleExport() {
    setFeedback(null);
    try {
      const filename = onExportJson();
      setFeedback({
        type: 'success',
        text: `已匯出完整備份檔（${filename}），請妥善保存。`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '匯出備份檔失敗。',
      });
    }
  }

  async function runImport(file: File, mode: ImportBackupMode) {
    setBusyAction('import');
    setFeedback(null);
    try {
      const res = await onImportJson(file, mode);
      setPendingReplaceFile(null);
      setFeedback({
        type: 'success',
        text:
          mode === 'replace'
            ? `已覆蓋還原 ${res.importedItems} 件衣物與 ${res.importedOutfits} 套穿搭。`
            : `已合併匯入 ${res.importedItems} 件衣物與 ${res.importedOutfits} 套穿搭。`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '匯入備份檔失敗。',
      });
    } finally {
      setBusyAction(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (importMode === 'replace') {
      setPendingReplaceFile(file);
      setFeedback(null);
      return;
    }

    void runImport(file, 'merge');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="pb-safe max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E5E2DC] bg-[#F8F7F4]/95 px-5 py-4 backdrop-blur-sm">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-[#242422]">
              衣櫃設定與備份
            </h2>
            <p className="text-xs text-[#6E6D68]">所有照片與資料僅保存在你的裝置本機</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉設定視窗"
            className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EFEDE8] hover:text-[#242422]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-relaxed ${
                feedback.type === 'success'
                  ? 'border-[#C9D7CF] bg-[#EEF4F0] text-[#233B31]'
                  : 'border-[#E6C5C1] bg-[#F9ECEA] text-[#8E352B]'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2D4A3E]" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B44C3F]" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* 1. 衣櫃狀態摘要 */}
          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#242422]">
              <ShieldCheck className="h-4 w-4 text-[#2D4A3E]" />
              <span>衣櫃狀態摘要</span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{userItemCount}</div>
                <div className="text-[11px] text-[#6E6D68]">我的衣物</div>
              </div>
              <div className="rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{demoItemCount}</div>
                <div className="text-[11px] text-[#6E6D68]">示範衣物</div>
              </div>
              <div className="rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{userOutfitCount}</div>
                <div className="text-[11px] text-[#6E6D68]">自訂穿搭</div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-[#F8F7F4] px-3 py-2 text-xs">
              <span className="text-[#6E6D68]">本機儲存保護</span>
              <span
                className={`font-medium ${
                  storagePersisted ? 'text-[#2D4A3E]' : 'text-[#8C6242]'
                }`}
              >
                {storagePersisted ? '已啟用永久保存' : '一般瀏覽器儲存（建議定期備份）'}
              </span>
            </div>

            {/* iOS 主畫面提醒 */}
            {browserInfo.isIOS && !browserInfo.isStandalone && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#E6DEC8] bg-[#FAF6ED] p-3 text-xs leading-relaxed text-[#574E3D]">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6242]" />
                <div>
                  <div className="font-semibold text-[#242422]">iPhone / iPad 建議加入主畫面</div>
                  <p className="mt-0.5">
                    在 Safari 點擊下方「分享」按鈕，選擇「加入主畫面」，就能像 App 一樣全螢幕開啟，也能避免系統一段時間沒開網頁時自動清理空間。
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* 2. 房間燈光校正紀錄 */}
          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[#242422]">
              <Sun className="h-4 w-4 text-[#2D4A3E]" />
              <span>房間燈光校正</span>
            </div>
            {lightingProfile ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8F7F4] px-3 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border border-[#CFCAC0]"
                    style={{ backgroundColor: lightingProfile.sampledHex }}
                  />
                  <span className="text-[#242422]">{describeLightingTint(lightingProfile)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearLightingProfile();
                    setLightingProfile(null);
                    setFeedback({
                      type: 'success',
                      text: '已清除房間燈光校正紀錄，下次拍照可重新點白紙校正。',
                    });
                  }}
                  className="shrink-0 rounded-lg border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#A6443E] hover:bg-[#FDF5F4]"
                >
                  清除重設
                </button>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#6E6D68]">
                尚未記憶房間燈光。新增衣物時在旁邊放一張白紙並點「點白紙校正燈光」，以後拍新衣服就會自動拉正色偏。
              </p>
            )}
          </section>

          {/* 3. 示範資料區 */}
          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[#242422]">
              <Sparkles className="h-4 w-4 text-[#2D4A3E]" />
              <span>示範衣櫃管理</span>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-[#6E6D68]">
              你可以隨時載入 10 件預設示範衣物來試玩穿搭；清空示範資料時，系統只會移除示範項目，你的個人照片與衣物會完整保留。
            </p>

            {confirmClearDemo && (
              <div className="mb-3 rounded-xl border border-[#E6C5C1] bg-[#FDF6F5] p-3 text-xs leading-relaxed text-[#6D2E27]">
                <p className="font-semibold">
                  提醒：你有 {affectedUserOutfitCount} 套自己儲存的穿搭裡包含了示範衣物
                </p>
                <p className="mt-1">
                  清空示範資料後，系統會保留你的自訂穿搭名稱，僅將裡面的示範衣物欄位清空，方便你之後補上自己的單品。確定要清空嗎？
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void executeClearDemo()}
                    className="rounded-lg bg-[#B44C3F] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#993E33] disabled:opacity-50"
                  >
                    {busyAction === 'clearDemo' ? '清空中...' : '確定清空示範資料'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmClearDemo(false)}
                    className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#242422] hover:bg-[#EFEDE8]"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleLoadDemo()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2D4A3E] bg-white px-3.5 py-2.5 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#F2F6F4] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{busyAction === 'loadDemo' ? '載入中...' : '載入示範衣櫃'}</span>
              </button>

              <button
                type="button"
                disabled={!hasDemoData || busyAction !== null}
                onClick={handleClearDemoClick}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#B44C3F] transition-colors hover:border-[#E6C5C1] hover:bg-[#F9ECEA] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{busyAction === 'clearDemo' ? '清空中...' : '清空示範資料'}</span>
              </button>
            </div>
          </section>

          {/* 3. 備份與還原 */}
          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[#242422]">
              <FolderArchive className="h-4 w-4 text-[#2D4A3E]" />
              <span>備份與還原</span>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-[#6E6D68]">
              換手機或清除瀏覽器快取前，建議先匯出 JSON 備份檔，將衣物照片與穿搭紀錄打包帶走。
            </p>

            {/* 匯入模式選擇 */}
            <div className="mb-3 rounded-xl bg-[#F8F7F4] p-3">
              <div className="mb-2 text-xs font-medium text-[#242422]">匯入備份檔時的處理方式</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportMode('merge');
                    setPendingReplaceFile(null);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    importMode === 'merge'
                      ? 'border-[#2D4A3E] bg-white font-medium text-[#2D4A3E]'
                      : 'border-transparent bg-transparent text-[#6E6D68] hover:bg-white/60'
                  }`}
                >
                  <div>合併到現有衣櫃</div>
                  <div className="mt-0.5 text-[10px] opacity-80">保留目前資料並補入備份</div>
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    importMode === 'replace'
                      ? 'border-[#B44C3F] bg-white font-medium text-[#B44C3F]'
                      : 'border-transparent bg-transparent text-[#6E6D68] hover:bg-white/60'
                  }`}
                >
                  <div>覆蓋目前全部資料</div>
                  <div className="mt-0.5 text-[10px] opacity-80">清空現有衣櫃後完整還原</div>
                </button>
              </div>
            </div>

            {pendingReplaceFile && (
              <div className="mb-3 rounded-xl border border-[#E6C5C1] bg-[#FDF6F5] p-3 text-xs leading-relaxed text-[#6D2E27]">
                <p className="font-semibold">確定要覆蓋目前所有衣櫃資料嗎？</p>
                <p className="mt-1">
                  這將清除目前裝置上現有的全部衣物與穿搭，並以「{pendingReplaceFile.name}」完全取代。
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void runImport(pendingReplaceFile, 'replace')}
                    className="rounded-lg bg-[#B44C3F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#993E33] disabled:opacity-50"
                  >
                    {busyAction === 'import' ? '還原中...' : '確定覆蓋還原'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setPendingReplaceFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#242422] hover:bg-[#EFEDE8]"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleFileSelected}
            />

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleExport}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>匯出完整備份 (JSON)</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EFEDE8] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{busyAction === 'import' ? '匯入中...' : '匯入備份檔 (JSON)'}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
