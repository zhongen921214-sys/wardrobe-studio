import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Download,
  FolderArchive,
  HardDrive,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SLOT_KEYS } from '../constants/wardrobe';
import type {
  ClearDemoResult,
  ImportBackupMode,
  ImportBackupResult,
  LoadDemoResult,
} from '../hooks/useWardrobe';
import type { BackupPreview } from '../lib/backup';
import { detectInAppBrowser } from '../lib/inAppBrowser';
import {
  clearLightingProfile,
  describeLightingTint,
  loadLightingProfile,
  subscribeLightingProfile,
  type LightingProfile,
} from '../lib/lightingProfile';
import type { ClothingItem, SavedOutfit } from '../types/wardrobe';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: ClothingItem[];
  outfits: SavedOutfit[];
  userItemCount: number;
  demoItemCount: number;
  hasDemoData: boolean;
  storagePersisted: boolean;
  storageEstimate?: { usage: number; quota: number } | null;
  onLoadDemoData: () => Promise<LoadDemoResult>;
  onClearDemoData: () => Promise<ClearDemoResult>;
  onExportJson: (onProgress?: (pct: number) => void) => Promise<string> | string;
  onImportJson: (
    file: File,
    mode?: ImportBackupMode,
    onProgress?: (pct: number) => void
  ) => Promise<ImportBackupResult>;
  onPreviewBackup?: (file: File) => Promise<BackupPreview>;
  onOpenOnboarding?: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

function formatExportedAt(raw: string): string {
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return raw;
  return formatDateTime(ts);
}

/**
 * 關閉時不掛載內部元件：確保 App 常駐掛載時 0 閒置運算與 0 監聽開銷。
 */
export function SettingsModal(props: SettingsModalProps) {
  if (!props.isOpen) return null;
  return <SettingsModalContent {...props} />;
}

function SettingsModalContent({
  onClose,
  items,
  outfits,
  userItemCount,
  demoItemCount,
  hasDemoData,
  storagePersisted,
  storageEstimate,
  onLoadDemoData,
  onClearDemoData,
  onExportJson,
  onImportJson,
  onPreviewBackup,
  onOpenOnboarding,
}: SettingsModalProps) {
  const [browserInfo] = useState(() => detectInAppBrowser());
  const [busyAction, setBusyAction] = useState<
    'loadDemo' | 'clearDemo' | 'export' | 'import' | 'preview' | null
  >(null);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [importMode, setImportMode] = useState<ImportBackupMode>('merge');
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);
  const [replacePreview, setReplacePreview] = useState<BackupPreview | null>(null);
  const [replacePreviewError, setReplacePreviewError] = useState<string | null>(null);
  const [lightingProfile, setLightingProfile] = useState<LightingProfile | null>(() =>
    loadLightingProfile()
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busyAction !== null;

  // 鎖定背景捲動並於關閉時回復焦點
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, []);

  // 即時同步房間燈光校正（與 ItemFormModal / OutfitStudioView / 其他分頁連動）
  useEffect(() => {
    setLightingProfile(loadLightingProfile());
    return subscribeLightingProfile((next) => {
      setLightingProfile(next);
    });
  }, []);

  // Escape 關閉（忙碌中禁止關閉以免中斷回饋）
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (busyRef.current) {
          setFeedback({
            type: 'error',
            text: '目前正在處理資料中，請等待完成後再關閉視窗。',
          });
          return;
        }
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // 僅在視窗開啟時執行單趟計算
  const { affectedUserOutfitCount, userOutfitCount } = useMemo(() => {
    const demoIds = new Set<string>();
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].isDemo) demoIds.add(items[i].id);
    }

    let userOutfits = 0;
    let affected = 0;
    const hasDemo = demoIds.size > 0;

    for (let i = 0; i < outfits.length; i += 1) {
      const outfit = outfits[i];
      if (outfit.isDemo) continue;
      userOutfits += 1;
      if (hasDemo) {
        const slots = outfit.slots;
        for (let k = 0; k < SLOT_KEYS.length; k += 1) {
          const val = slots[SLOT_KEYS[k]];
          if (val && demoIds.has(val)) {
            affected += 1;
            break;
          }
        }
      }
    }

    return { affectedUserOutfitCount: affected, userOutfitCount: userOutfits };
  }, [items, outfits]);

  const storagePercent = useMemo(() => {
    if (!storageEstimate || storageEstimate.quota <= 0) return null;
    return Math.min(100, Math.round((storageEstimate.usage / storageEstimate.quota) * 100));
  }, [storageEstimate]);

  function resetFileInput() {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleSafeClose() {
    if (busyRef.current) {
      setFeedback({
        type: 'error',
        text: '目前正在處理資料中，請等待完成後再關閉視窗。',
      });
      return;
    }
    onClose();
  }

  function handleSwitchImportMode(nextMode: ImportBackupMode) {
    if (busyAction !== null) return;
    setImportMode(nextMode);
    if (nextMode === 'merge') {
      setPendingReplaceFile(null);
      setReplacePreview(null);
      setReplacePreviewError(null);
      resetFileInput();
    }
  }

  async function handleLoadDemo() {
    setBusyAction('loadDemo');
    setProgressPct(null);
    setFeedback(null);
    try {
      const res = await onLoadDemoData();
      setFeedback({
        type: 'success',
        text:
          res.addedItems > 0 || res.addedOutfits > 0
            ? `已載入 ${res.addedItems} 件示範衣物與 ${res.addedOutfits} 套示範穿搭，你的原有衣物完全保留。`
            : '預設示範衣櫃皆已存在，你的原有衣物與編輯紀錄完全保留。',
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
    setProgressPct(null);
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

  async function handleExport() {
    setBusyAction('export');
    setProgressPct(0);
    setFeedback(null);
    try {
      const filename = await Promise.resolve(
        onExportJson((pct) => {
          setProgressPct(Math.max(0, Math.min(100, Math.round(pct))));
        })
      );
      setProgressPct(100);
      setFeedback({
        type: 'success',
        text: `已匯出完整備份檔（${filename}），請妥善保存。`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '匯出備份檔失敗。',
      });
    } finally {
      setBusyAction(null);
      setProgressPct(null);
    }
  }

  async function runImport(file: File, mode: ImportBackupMode) {
    setBusyAction('import');
    setProgressPct(0);
    setFeedback(null);
    try {
      const res = await onImportJson(file, mode, (pct) => {
        setProgressPct(Math.max(0, Math.min(100, Math.round(pct))));
      });
      setProgressPct(100);
      setPendingReplaceFile(null);
      setReplacePreview(null);
      setReplacePreviewError(null);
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
      setProgressPct(null);
      resetFileInput();
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (importMode === 'replace') {
      setPendingReplaceFile(file);
      setReplacePreview(null);
      setReplacePreviewError(null);
      setFeedback(null);

      if (onPreviewBackup) {
        setBusyAction('preview');
        try {
          const preview = await onPreviewBackup(file);
          setReplacePreview(preview);
        } catch (err) {
          setReplacePreviewError(
            err instanceof Error ? err.message : '備份檔格式無效，無法進行覆蓋還原。'
          );
        } finally {
          setBusyAction(null);
        }
      }
      return;
    }

    void runImport(file, 'merge');
  }

  const isBusy = busyAction !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={handleSafeClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E5E2DC] bg-[#F8F7F4] px-5 py-4">
          <div className="min-w-0 pr-3">
            <h2 id="settings-modal-title" className="text-base font-semibold text-[#242422]">
              衣櫃設定與備份
            </h2>
            <p className="text-xs text-[#6E6D68]">所有照片與資料僅保存在你的裝置本機</p>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={isBusy}
            aria-label="關閉設定視窗"
            className="shrink-0 rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-[#EFEDE8] hover:text-[#242422] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="pb-safe min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {/* Feedback Banner */}
          {feedback && (
            <div
              role="status"
              aria-live="polite"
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
              <div className="min-w-0 rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{userItemCount}</div>
                <div className="text-[11px] text-[#6E6D68]">我的衣物</div>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{demoItemCount}</div>
                <div className="text-[11px] text-[#6E6D68]">示範衣物</div>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F8F7F4] px-2 py-2.5">
                <div className="text-lg font-semibold text-[#242422]">{userOutfitCount}</div>
                <div className="text-[11px] text-[#6E6D68]">自訂穿搭</div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-[#F8F7F4] px-3 py-2 text-xs">
              <span className="text-[#6E6D68]">本機儲存保護</span>
              <span
                className={`text-right font-medium ${
                  storagePersisted ? 'text-[#2D4A3E]' : 'text-[#8C6242]'
                }`}
              >
                {storagePersisted ? '已啟用永久保存' : '一般瀏覽器儲存（建議定期備份）'}
              </span>
            </div>

            {storageEstimate && storageEstimate.quota > 0 && storagePercent !== null && (
              <div className="mt-2.5 rounded-xl bg-[#F8F7F4] px-3 py-2.5 text-xs">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-[#6E6D68]">
                    <HardDrive className="h-3.5 w-3.5 text-[#2D4A3E]" />
                    本機空間使用量
                  </span>
                  <span
                    className={`font-medium ${
                      storagePercent >= 80 ? 'text-[#B44C3F]' : 'text-[#242422]'
                    }`}
                  >
                    {formatBytes(storageEstimate.usage)} / {formatBytes(storageEstimate.quota)}（
                    {storagePercent}%）
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E2DC]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      storagePercent >= 80 ? 'bg-[#B44C3F]' : 'bg-[#2D4A3E]'
                    }`}
                    style={{ width: `${Math.max(2, storagePercent)}%` }}
                  />
                </div>
              </div>
            )}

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
              <div className="mt-2 space-y-2 rounded-xl bg-[#F8F7F4] px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border border-[#CFCAC0]"
                      style={{ backgroundColor: lightingProfile.sampledHex }}
                    />
                    <span className="text-[#242422]">
                      {describeLightingTint(lightingProfile)}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      clearLightingProfile();
                      setLightingProfile(null);
                      setFeedback({
                        type: 'success',
                        text: '已清除房間燈光校正紀錄，並同步更新拍照與穿搭室預覽。',
                      });
                    }}
                    className="shrink-0 rounded-lg border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#A6443E] transition-colors hover:bg-[#FDF5F4] disabled:opacity-50"
                  >
                    清除重設
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-6 text-[11px] text-[#6E6D68]">
                  <span>校正時間：{formatDateTime(lightingProfile.calibratedAt)}</span>
                  {typeof lightingProfile.estimatedKelvin === 'number' && (
                    <span>約 {Math.round(lightingProfile.estimatedKelvin)}K</span>
                  )}
                </div>
                {lightingProfile.warning && (
                  <p className="pl-6 text-[11px] text-[#9A5E22]">{lightingProfile.warning}</p>
                )}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#6E6D68]">
                尚未記憶房間燈光。新增衣物時在旁邊放一張白紙並點「點白紙校正燈光」，以後拍新衣服與穿搭室預覽就會同步套用自然白平衡。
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
              你可以隨時載入預設示範衣櫃來試玩穿搭；重新載入不會覆蓋你已調整過的示範項目，清空時也只會移除示範資料，個人照片與衣物會完整保留。
            </p>

            {confirmClearDemo && (
              <div className="mb-3 rounded-xl border border-[#E6C5C1] bg-[#FDF6F5] p-3 text-xs leading-relaxed text-[#6D2E27]">
                <p className="font-semibold">
                  提醒：你有 {affectedUserOutfitCount} 套自己儲存的穿搭裡包含了示範衣物
                </p>
                <p className="mt-1">
                  清空示範資料後，系統會保留你的自訂穿搭名稱，僅將裡面的示範衣物欄位清空，方便你之後補上自己的單品。確定要清空嗎？
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void executeClearDemo()}
                    className="rounded-lg bg-[#B44C3F] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#993E33] disabled:opacity-50"
                  >
                    {busyAction === 'clearDemo' ? '清空中...' : '確定清空示範資料'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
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
                disabled={isBusy}
                onClick={() => void handleLoadDemo()}
                className="inline-flex min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2D4A3E] bg-white px-3.5 py-2.5 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#F2F6F4] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{busyAction === 'loadDemo' ? '載入中...' : '載入示範衣櫃'}</span>
              </button>

              <button
                type="button"
                disabled={!hasDemoData || isBusy}
                onClick={handleClearDemoClick}
                className="inline-flex min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#B44C3F] transition-colors hover:border-[#E6C5C1] hover:bg-[#F9ECEA] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>{busyAction === 'clearDemo' ? '清空中...' : '清空示範資料'}</span>
              </button>
            </div>

            {onOpenOnboarding && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onOpenOnboarding}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:opacity-50"
              >
                <CircleHelp className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
                <span>重新觀看新手互動教學</span>
              </button>
            )}
          </section>

          {/* 4. 備份與還原 */}
          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[#242422]">
              <FolderArchive className="h-4 w-4 text-[#2D4A3E]" />
              <span>備份與還原</span>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-[#6E6D68]">
              換手機或清除瀏覽器快取前，建議先匯出 JSON 備份檔，將衣物完整照片與穿搭紀錄打包帶走。
            </p>

            {/* 匯入模式選擇 */}
            <div className="mb-3 rounded-xl bg-[#F8F7F4] p-3">
              <div className="mb-2 text-xs font-medium text-[#242422]">匯入備份檔時的處理方式</div>
              <div
                role="radiogroup"
                aria-label="匯入備份檔模式"
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={importMode === 'merge'}
                  disabled={isBusy}
                  onClick={() => handleSwitchImportMode('merge')}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-50 ${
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
                  role="radio"
                  aria-checked={importMode === 'replace'}
                  disabled={isBusy}
                  onClick={() => handleSwitchImportMode('replace')}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-50 ${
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
                <p className="mt-1 break-all">
                  檔案：{pendingReplaceFile.name}（{formatBytes(pendingReplaceFile.size)}）
                </p>

                {busyAction === 'preview' && (
                  <p className="mt-1.5 text-[11px] text-[#8E352B]">正在驗證並讀取備份內容...</p>
                )}

                {replacePreview && (
                  <div className="mt-2 rounded-lg border border-[#E6C5C1]/80 bg-white/80 px-2.5 py-2 text-[11px] text-[#242422]">
                    <div>
                      內含 <span className="font-semibold">{replacePreview.itemCount}</span> 件衣物、
                      <span className="font-semibold">{replacePreview.outfitCount}</span> 套穿搭
                    </div>
                    <div className="mt-0.5 text-[#6E6D68]">
                      格式版本 v{replacePreview.schemaVersion} · 匯出於{' '}
                      {formatExportedAt(replacePreview.exportedAt)}
                    </div>
                  </div>
                )}

                {replacePreviewError && (
                  <div className="mt-2 rounded-lg border border-[#B44C3F]/30 bg-white/90 px-2.5 py-2 text-[11px] font-medium text-[#A6443E]">
                    {replacePreviewError}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy || Boolean(replacePreviewError)}
                    onClick={() => void runImport(pendingReplaceFile, 'replace')}
                    className="rounded-lg bg-[#B44C3F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#993E33] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyAction === 'import' ? '還原中...' : '確定覆蓋還原'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setPendingReplaceFile(null);
                      setReplacePreview(null);
                      setReplacePreviewError(null);
                      resetFileInput();
                    }}
                    className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#242422] hover:bg-[#EFEDE8] disabled:opacity-50"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {(busyAction === 'export' || busyAction === 'import') && progressPct !== null && (
              <div className="mb-3 rounded-xl border border-[#C9D7CF] bg-[#EEF4F0] px-3 py-2.5 text-xs text-[#233B31]">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {busyAction === 'export' ? '正在打包完整備份檔...' : '正在驗證並還原備份檔...'}
                  </span>
                  <span className="font-semibold">{progressPct}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-[#C9D7CF]"
                >
                  <div
                    className="h-full rounded-full bg-[#2D4A3E] transition-all duration-150"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleFileSelected(e)}
            />

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleExport()}
                className="inline-flex min-w-[156px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{busyAction === 'export' ? '匯出中...' : '匯出完整備份 (JSON)'}</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-w-[156px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EFEDE8] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span>{busyAction === 'import' ? '匯入中...' : '匯入備份檔 (JSON)'}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
