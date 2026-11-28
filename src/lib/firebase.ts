import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  reauthenticateWithPopup,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type Persistence,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { isCookieOrStorageAuthError } from '../utils/guardianSanitizer';
import {
  detectBrowserEnvironment,
  probeStorageCapabilities,
  testWebStorage,
  type BrowserEnvironmentInfo,
  type SessionPersistenceTier,
  type StorageCapabilities,
} from '../utils/storageSupport';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);

function buildSyncPersistenceList(): Persistence[] {
  const list: Persistence[] = [];
  if (typeof indexedDB !== 'undefined') {
    list.push(indexedDBLocalPersistence);
  }
  if (testWebStorage('localStorage')) {
    list.push(browserLocalPersistence);
  }
  if (testWebStorage('sessionStorage')) {
    list.push(browserSessionPersistence);
  }
  list.push(inMemoryPersistence);
  return list;
}

function createResilientAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: buildSyncPersistenceList(),
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Fallback if already initialized (HMR/SSR) or strict storage restriction
    return getAuth(app);
  }
}

export const auth: Auth = createResilientAuth();

let activePersistenceTier: SessionPersistenceTier = testWebStorage('localStorage')
  ? 'localstorage'
  : testWebStorage('sessionStorage')
  ? 'sessionstorage'
  : 'memory';

let lastStorageCapabilities: StorageCapabilities = {
  cookiesEnabled: typeof navigator !== 'undefined' ? navigator.cookieEnabled !== false : true,
  indexedDbSupported: typeof indexedDB !== 'undefined',
  localStorageSupported: testWebStorage('localStorage'),
  sessionStorageSupported: testWebStorage('sessionStorage'),
  activeTier: activePersistenceTier,
  isMemoryOnly: activePersistenceTier === 'memory',
};

let cachedContactsAccessToken: string | null = null;
let authInitialized = false;
let authReadyResolve: (() => void) | null = null;

export const authReadyPromise: Promise<void> = new Promise((resolve) => {
  authReadyResolve = resolve;
  // Never hang boot on restricted Safari / WebView environments
  setTimeout(() => {
    if (!authInitialized) {
      authInitialized = true;
      resolve();
    }
  }, 1500);
});

const unsubInitialAuth = onAuthStateChanged(auth, () => {
  if (!authInitialized) {
    authInitialized = true;
    authReadyResolve?.();
  }
  unsubInitialAuth();
});

export async function configureBestAuthPersistence(): Promise<{
  capabilities: StorageCapabilities;
  environment: BrowserEnvironmentInfo;
}> {
  const capabilities = await probeStorageCapabilities();
  const environment = detectBrowserEnvironment();
  lastStorageCapabilities = capabilities;

  try {
    if (capabilities.activeTier === 'indexeddb') {
      await setPersistence(auth, indexedDBLocalPersistence);
      activePersistenceTier = 'indexeddb';
    } else if (capabilities.activeTier === 'localstorage') {
      await setPersistence(auth, browserLocalPersistence);
      activePersistenceTier = 'localstorage';
    } else if (capabilities.activeTier === 'sessionstorage') {
      await setPersistence(auth, browserSessionPersistence);
      activePersistenceTier = 'sessionstorage';
    } else {
      await setPersistence(auth, inMemoryPersistence);
      activePersistenceTier = 'memory';
    }
  } catch {
    // Ultimate resilient fallback: in-memory session so app never blocks on cookie/ITP errors
    try {
      await setPersistence(auth, inMemoryPersistence);
    } catch {
      // Ignore if auth already operates in-memory
    }
    activePersistenceTier = 'memory';
    lastStorageCapabilities = {
      ...capabilities,
      activeTier: 'memory',
      isMemoryOnly: true,
    };
  }

  return {
    capabilities: lastStorageCapabilities,
    environment,
  };
}

export function getAuthSessionDiagnostics(): {
  capabilities: StorageCapabilities;
  activePersistenceTier: SessionPersistenceTier;
  environment: BrowserEnvironmentInfo;
} {
  return {
    capabilities: lastStorageCapabilities,
    activePersistenceTier,
    environment: detectBrowserEnvironment(),
  };
}

const baseGoogleProvider = new GoogleAuthProvider();
baseGoogleProvider.setCustomParameters({ prompt: 'select_account' });

const contactsGoogleProvider = new GoogleAuthProvider();
contactsGoogleProvider.addScope('https://www.googleapis.com/auth/contacts.readonly');
contactsGoogleProvider.setCustomParameters({ prompt: 'consent' });

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  latencyMs: number;
  offline: boolean;
}> {
  const started = performance.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, latencyMs: Math.round(performance.now() - started), offline: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { ok: false, latencyMs: Math.round(performance.now() - started), offline: true };
    }
    return { ok: true, latencyMs: Math.round(performance.now() - started), offline: false };
  }
}

export function subscribeAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!authInitialized) {
      authInitialized = true;
      authReadyResolve?.();
    }
    if (!user) {
      cachedContactsAccessToken = null;
    }
    callback(user);
  });
}

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  await authReadyPromise;
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function signInWithGoogle(): Promise<User> {
  // Re-evaluate best persistence before sign-in so cookie-blocked browsers drop cleanly to in-memory
  await configureBestAuthPersistence();
  try {
    const result = await signInWithPopup(auth, baseGoogleProvider, browserPopupRedirectResolver);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedContactsAccessToken = credential.accessToken;
    }
    return result.user;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (isCookieOrStorageAuthError(raw)) {
      // Retry once with strict inMemoryPersistence so third-party cookie/storage restrictions don't block login
      await setPersistence(auth, inMemoryPersistence).catch(() => {});
      activePersistenceTier = 'memory';
      const retryResult = await signInWithPopup(
        auth,
        baseGoogleProvider,
        browserPopupRedirectResolver
      );
      return retryResult.user;
    }
    throw err;
  }
}

export async function connectGoogleContactsToken(): Promise<string> {
  if (cachedContactsAccessToken) {
    return cachedContactsAccessToken;
  }
  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, contactsGoogleProvider, browserPopupRedirectResolver)
    : await signInWithPopup(auth, contactsGoogleProvider, browserPopupRedirectResolver);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google Kişiler erişim anahtarı alınamadı.');
  }
  cachedContactsAccessToken = credential.accessToken;
  return cachedContactsAccessToken;
}

export function getCachedContactsToken(): string | null {
  return cachedContactsAccessToken;
}

export function clearCachedContactsToken(): void {
  cachedContactsAccessToken = null;
}

export async function logoutFirebase(): Promise<void> {
  cachedContactsAccessToken = null;
  await signOut(auth);
}

export function getFriendlyFirebaseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const env = detectBrowserEnvironment();

  if (raw.includes('popup-closed-by-user')) {
    return 'Google giriş penceresi kapatıldı. Devam etmek için tekrar deneyin.';
  }
  if (raw.includes('popup-blocked')) {
    return env.isIos
      ? 'iPhone Safari açılır pencereyi engelledi. Ayarlar > Safari içinden açılır pencerelere izin verin veya bağlantıyı Safari’de açın.'
      : 'Tarayıcı açılır pencereyi engelledi. Lütfen açılır pencerelere izin verin.';
  }
  if (isCookieOrStorageAuthError(raw)) {
    if (env.isInAppBrowser) {
      return 'Instagram veya WhatsApp içi tarayıcı Google oturum çerezlerini kısıtlıyor. Bağlantıyı kopyalayıp Safari veya Chrome ile açabilir ya da Hızlı Yerel Önizleme ile devam edebilirsiniz.';
    }
    return 'Tarayıcı çerez veya depolama kısıtlaması algılandı; oturum bellekte geçici moda alındı. Sayfa yenilenirse tekrar giriş gerekebilir.';
  }
  if (raw.includes('network-request-failed') || raw.includes('the client is offline')) {
    return 'İnternet bağlantısı veya Firebase sunucusuna erişim kurulamadı.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'Günlük veritabanı kullanım kotası aşıldı. Kota ertesi gün sıfırlanacaktır.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Bu işlem için oda üyeliği veya yetkiniz doğrulanamadı.';
  }
  return 'Bir bağlantı hatası oluştu. Lütfen tekrar deneyin.';
}
