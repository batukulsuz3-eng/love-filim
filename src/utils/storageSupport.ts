export type SessionPersistenceTier =
  | 'indexeddb'
  | 'localstorage'
  | 'sessionstorage'
  | 'memory';

export interface StorageCapabilities {
  cookiesEnabled: boolean;
  indexedDbSupported: boolean;
  localStorageSupported: boolean;
  sessionStorageSupported: boolean;
  activeTier: SessionPersistenceTier;
  isMemoryOnly: boolean;
}

export interface BrowserEnvironmentInfo {
  isIos: boolean;
  isSafari: boolean;
  isAndroid: boolean;
  isAndroidChrome: boolean;
  isInstagramInApp: boolean;
  isWhatsAppInApp: boolean;
  isInAppBrowser: boolean;
  isPrivatePreviewHost: boolean;
  userAgentSummary: string;
}

const memoryFallbackStore = new Map<string, string>();

export function testWebStorage(kind: 'localStorage' | 'sessionStorage'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const store = window[kind];
    if (!store) return false;
    const probeKey = '__lovesync_storage_probe__';
    store.setItem(probeKey, '1');
    const val = store.getItem(probeKey);
    store.removeItem(probeKey);
    return val === '1';
  } catch {
    return false;
  }
}

export async function testIndexedDbSupport(timeoutMs = 700): Promise<boolean> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return false;
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    try {
      const req = indexedDB.open('__lovesync_idb_probe__', 1);
      req.onerror = () => {
        clearTimeout(timer);
        finish(false);
      };
      req.onblocked = () => {
        clearTimeout(timer);
        finish(false);
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        try {
          req.result.close();
          indexedDB.deleteDatabase('__lovesync_idb_probe__');
        } catch {
          // Ignore cleanup failure
        }
        finish(true);
      };
    } catch {
      clearTimeout(timer);
      finish(false);
    }
  });
}

export async function probeStorageCapabilities(): Promise<StorageCapabilities> {
  const cookiesEnabled =
    typeof navigator !== 'undefined' ? navigator.cookieEnabled !== false : false;
  const localStorageSupported = testWebStorage('localStorage');
  const sessionStorageSupported = testWebStorage('sessionStorage');
  const indexedDbSupported = await testIndexedDbSupport();

  let activeTier: SessionPersistenceTier = 'memory';
  if (indexedDbSupported) {
    activeTier = 'indexeddb';
  } else if (localStorageSupported) {
    activeTier = 'localstorage';
  } else if (sessionStorageSupported) {
    activeTier = 'sessionstorage';
  }

  return {
    cookiesEnabled,
    indexedDbSupported,
    localStorageSupported,
    sessionStorageSupported,
    activeTier,
    isMemoryOnly: activeTier === 'memory',
  };
}

export function detectBrowserEnvironment(
  uaInput?: string,
  hostnameInput?: string
): BrowserEnvironmentInfo {
  const ua =
    uaInput ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const hostname =
    hostnameInput ?? (typeof window !== 'undefined' ? window.location.hostname : '');

  const isIos = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
  const isAndroid = /Android/i.test(ua);
  const isInstagramInApp = /Instagram/i.test(ua);
  const isWhatsAppInApp = /WhatsApp/i.test(ua);
  const isFacebookInApp = /FBAN|FBAV|FB_IAB/i.test(ua);
  const isLineOrTikTok = /Line\/|BytedanceWebview|musical_ly/i.test(ua);
  const isInAppBrowser =
    isInstagramInApp || isWhatsAppInApp || isFacebookInApp || isLineOrTikTok;

  const isCriOS = /CriOS/i.test(ua);
  const isFxiOS = /FxiOS/i.test(ua);
  const isEdgiOS = /EdgiOS/i.test(ua);
  const isSafari =
    isIos &&
    /Safari/i.test(ua) &&
    !isCriOS &&
    !isFxiOS &&
    !isEdgiOS &&
    !isInAppBrowser;

  const isAndroidChrome = isAndroid && /Chrome\//i.test(ua) && !/EdgA/i.test(ua) && !isInAppBrowser;
  const isPrivatePreviewHost = /^ais-dev-/i.test(hostname);

  const summaryParts = [
    isIos ? 'iOS' : isAndroid ? 'Android' : 'Desktop',
    isInstagramInApp
      ? 'Instagram-InApp'
      : isWhatsAppInApp
      ? 'WhatsApp-InApp'
      : isInAppBrowser
      ? 'InApp-WebView'
      : isSafari
      ? 'Safari'
      : isCriOS
      ? 'Chrome-iOS'
      : isAndroidChrome
      ? 'Chrome-Android'
      : 'Web',
  ];

  return {
    isIos,
    isSafari,
    isAndroid,
    isAndroidChrome,
    isInstagramInApp,
    isWhatsAppInApp,
    isInAppBrowser,
    isPrivatePreviewHost,
    userAgentSummary: summaryParts.join(' / '),
  };
}

/**
 * Safe key-value storage wrapper obeying priority:
 * localStorage -> sessionStorage -> in-memory Map.
 * Never throws when Safari ITP / WKWebView restricts storage.
 */
export function safeGetSessionValue(key: string): string | null {
  if (testWebStorage('localStorage')) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      // Fall through
    }
  }
  if (testWebStorage('sessionStorage')) {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      // Fall through
    }
  }
  return memoryFallbackStore.get(key) ?? null;
}

export function safeSetSessionValue(key: string, value: string): SessionPersistenceTier {
  if (testWebStorage('localStorage')) {
    try {
      window.localStorage.setItem(key, value);
      return 'localstorage';
    } catch {
      // Fall through
    }
  }
  if (testWebStorage('sessionStorage')) {
    try {
      window.sessionStorage.setItem(key, value);
      return 'sessionstorage';
    } catch {
      // Fall through
    }
  }
  memoryFallbackStore.set(key, value);
  return 'memory';
}

export function safeRemoveSessionValue(key: string): void {
  try {
    if (testWebStorage('localStorage')) window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
  try {
    if (testWebStorage('sessionStorage')) window.sessionStorage.removeItem(key);
  } catch {
    // Ignore
  }
  memoryFallbackStore.delete(key);
}
