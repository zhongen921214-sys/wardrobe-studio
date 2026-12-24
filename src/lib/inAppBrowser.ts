export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
  isIOS: boolean;
  isStandalone: boolean;
}

interface CachedStaticInfo {
  isInApp: boolean;
  appName: string | null;
  isIOS: boolean;
}

let cachedStaticInfo: CachedStaticInfo | null = null;

function parseStaticBrowserInfo(): CachedStaticInfo {
  if (cachedStaticInfo) return cachedStaticInfo;

  const ua = navigator.userAgent || '';
  let appName: string | null = null;

  if (/Line\//i.test(ua)) {
    appName = 'LINE';
  } else if (/Instagram/i.test(ua)) {
    appName = 'Instagram';
  } else if (/Barcelona/i.test(ua) || /Threads/i.test(ua)) {
    appName = 'Threads';
  } else if (/FBAN|FBAV/i.test(ua)) {
    appName = 'Facebook';
  } else if (/MicroMessenger/i.test(ua)) {
    appName = 'WeChat';
  } else if (/GSA\//i.test(ua)) {
    appName = 'Google App';
  } else if (/;\s*wv\)/i.test(ua)) {
    appName = '內建瀏覽器';
  }

  const navWithUAData = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = navWithUAData.userAgentData?.platform || navigator.platform || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  cachedStaticInfo = {
    isInApp: appName !== null,
    appName,
    isIOS,
  };
  return cachedStaticInfo;
}

export function detectInAppBrowser(): InAppBrowserInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isInApp: false,
      appName: null,
      isIOS: false,
      isStandalone: false,
    };
  }

  const staticInfo = parseStaticBrowserInfo();
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(navWithStandalone.standalone) ||
    window.matchMedia?.('(display-mode: standalone)')?.matches === true;

  return {
    isInApp: staticInfo.isInApp,
    appName: staticInfo.appName,
    isIOS: staticInfo.isIOS,
    isStandalone,
  };
}
