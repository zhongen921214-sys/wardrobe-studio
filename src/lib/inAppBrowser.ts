export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
  isIOS: boolean;
  isStandalone: boolean;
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

  const ua = navigator.userAgent || '';
  let appName: string | null = null;

  if (/Line\//i.test(ua)) {
    appName = 'LINE';
  } else if (/Instagram/i.test(ua)) {
    appName = 'Instagram';
  } else if (/FBAN|FBAV/i.test(ua)) {
    appName = 'Facebook';
  }

  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(navWithStandalone.standalone) ||
    window.matchMedia?.('(display-mode: standalone)')?.matches === true;

  return {
    isInApp: appName !== null,
    appName,
    isIOS,
    isStandalone,
  };
}
