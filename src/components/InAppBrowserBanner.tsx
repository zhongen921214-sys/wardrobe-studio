import { useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { detectInAppBrowser } from '../lib/inAppBrowser';

export function InAppBrowserBanner() {
  const [info] = useState(() => detectInAppBrowser());
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!info.isInApp || dismissed) {
    return null;
  }

  const browserHint = info.isIOS ? 'Safari' : 'Chrome';
  const appLabel = info.appName ?? '社群 App';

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
      window.setTimeout(() => setCopied(false), 2500);
    }
  }

  return (
    <div
      role="region"
      aria-label="瀏覽器提醒"
      className="border-b border-[#D8CBB8] bg-[#F3ECE1] px-4 py-3 text-[#242422]"
    >
      <div className="mx-auto flex max-w-4xl items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[#242422]">
            <ExternalLink className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
            <span>建議改用 {browserHint} 開啟電子衣櫥</span>
          </div>
          <p className="text-xs leading-relaxed text-[#57544E]">
            你目前正在使用 {appLabel} 內建瀏覽器，關閉畫面後剛拍的衣物照片與穿搭紀錄可能會被系統清除。請複製網址並貼到 {browserHint} 開啟，才能安心保存資料。
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={handleCopyUrl}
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
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="暫時關閉提醒"
          className="rounded-lg p-1.5 text-[#6E6D68] transition-colors hover:bg-black/5 hover:text-[#242422]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
