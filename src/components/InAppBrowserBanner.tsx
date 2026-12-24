import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, X } from 'lucide-react';
import { detectInAppBrowser } from '../lib/inAppBrowser';

export function InAppBrowserBanner() {
  const [info] = useState(() => detectInAppBrowser());
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!info.isInApp || dismissed) {
    return null;
  }

  const browserHint = info.isIOS ? 'Safari' : 'Chrome';
  const appLabel = info.appName ?? '社群 App';

  function scheduleFeedbackReset() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      setCopyFailed(false);
      timerRef.current = null;
    }, 2800);
  }

  async function handleCopyUrl() {
    const url = window.location.href;
    let success = false;

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        success = true;
      } catch {
        success = false;
      }
    }

    if (!success) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        success = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      setCopyFailed(false);
    } else {
      setCopied(false);
      setCopyFailed(true);
    }
    scheduleFeedbackReset();
  }

  return (
    <div
      role="region"
      aria-label="瀏覽器提醒"
      className="border-b border-[#D8CBB8] bg-[#F3ECE1] px-4 py-3 text-[#242422] sm:px-6"
    >
      <div className="mx-auto flex max-w-7xl items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[#242422]">
            <ExternalLink className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
            <span>建議改用 {browserHint} 開啟電子衣櫥</span>
          </div>
          <p className="text-xs leading-relaxed text-[#57544E]">
            你目前正在使用 {appLabel} 內建瀏覽器，關閉畫面後剛拍的衣物照片與穿搭紀錄可能會被系統清除。請複製網址並貼到 {browserHint} 開啟，才能安心保存資料。
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D4A3E] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] active:scale-[0.99]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>已複製，請改用 {browserHint} 貼上開啟</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>複製網址</span>
                </>
              )}
            </button>
            {copyFailed && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A6443E]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                自動複製失敗，請手動複製網址列
              </span>
            )}
          </div>
          {copyFailed && (
            <input
              type="text"
              readOnly
              value={window.location.href}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="手動複製網址"
              className="mt-1 w-full max-w-md rounded-lg border border-[#D8CBB8] bg-white px-2.5 py-1.5 text-xs text-[#242422]"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="暫時關閉提醒"
          className="shrink-0 rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-black/5 hover:text-[#242422]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
