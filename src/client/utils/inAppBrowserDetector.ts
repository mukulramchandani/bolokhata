// src/client/utils/inAppBrowserDetector.ts
// Detects WhatsApp, Instagram, Facebook & Line embedded WebViews where mic/WebOTP/PWA install fail

export interface InAppBrowserInfo {
  isInAppBrowser: boolean;
  hostApp: 'WhatsApp' | 'Instagram' | 'Facebook' | 'Other' | null;
  platform: 'ANDROID' | 'IOS' | 'DESKTOP';
  androidChromeIntentUrl: string;
}

export function detectInAppBrowser(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  currentHref: string = typeof window !== 'undefined' ? window.location.href : 'https://bolokhata.in'
): InAppBrowserInfo {
  const isAndroid = /Android/i.test(userAgent);
  const isIos = /iPhone|iPad|iPod/i.test(userAgent);
  const platform: InAppBrowserInfo['platform'] = isAndroid
    ? 'ANDROID'
    : isIos
      ? 'IOS'
      : 'DESKTOP';

  let hostApp: InAppBrowserInfo['hostApp'] = null;
  if (/WhatsApp/i.test(userAgent)) hostApp = 'WhatsApp';
  else if (/Instagram/i.test(userAgent)) hostApp = 'Instagram';
  else if (/FBAN|FBAV|FB_IAB/i.test(userAgent)) hostApp = 'Facebook';
  else if (/Line\/|Snapchat/i.test(userAgent)) hostApp = 'Other';

  const strippedUrl = currentHref.replace(/^https?:\/\//i, '');
  const androidChromeIntentUrl = `intent://${strippedUrl}#Intent;scheme=https;package=com.android.chrome;end`;

  return {
    isInAppBrowser: hostApp !== null,
    hostApp,
    platform,
    androidChromeIntentUrl,
  };
}
