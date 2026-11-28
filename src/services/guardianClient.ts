import { getAuthSessionDiagnostics, getFreshIdToken } from '../lib/firebase';
import type { SystemSettings } from '../types/lovesync';
import {
  computeErrorFingerprint,
  redactSensitiveData,
} from '../utils/guardianSanitizer';
import { detectBrowserEnvironment, probeStorageCapabilities } from '../utils/storageSupport';

export interface ServerIncidentDTO {
  id: string;
  fingerprint: string;
  module: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  sanitizedMessage: string;
  status:
    | 'detected'
    | 'analyzing'
    | 'patched'
    | 'verified'
    | 'failed'
    | 'rolled_back'
    | 'awaiting_approval';
  attemptCount: number;
  lastAttemptMs?: number;
  affectedFile?: string;
  geminiAnalysis?: string;
  rootCause?: string;
  proposedFix?: string;
  testScenario?: string;
  testResult?: string;
  requiresAdminApproval: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GuardianSnapshotDTO {
  versionId: string;
  label: string;
  createdAtMs: number;
  createdBy: string;
  fileCount: number;
  verifiedBuild: boolean;
  checksum: string;
}

export interface ServerSecurityLogDTO {
  id: string;
  uid: string;
  eventType: string;
  outcome: 'success' | 'blocked' | 'failure';
  ipAddress: string;
  ipMasked: string;
  userAgentSummary: string;
  suspicious: boolean;
  createdAtMs: number;
  retentionExpiresAtMs: number;
}

export interface IpBlockEntryDTO {
  ip: string;
  reason: string;
  type: 'temporary' | 'permanent';
  expiresAtMs?: number;
  createdAtMs: number;
  createdBy: string;
}

export interface PublicSystemStatus extends Omit<SystemSettings, 'updatedAt'> {
  updatedAtMs: number;
  geminiConfigured: boolean;
  turnConfigured: boolean;
}

export interface AdminOverviewPayload {
  admin: { uid: string; email: string };
  geminiConfigured: boolean;
  turnConfigured: boolean;
  settings: PublicSystemStatus;
  guardian: {
    incidents: ServerIncidentDTO[];
    snapshots: GuardianSnapshotDTO[];
    activeVersionId: string;
    previousVersionId: string | null;
    lastAuditResult?: {
      ranAtMs: number;
      typecheckOk: boolean;
      unitTestsOk: boolean;
      rulesLintOk: boolean;
      summary: string;
    };
  };
  securityLogs: ServerSecurityLogDTO[];
  blockedIps: IpBlockEntryDTO[];
  kvkkNotice: string;
}

export interface CompatibilityProbeItem {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'unsupported';
  detail: string;
}

export interface MobileCompatibilityReport {
  ranAtMs: number;
  environmentSummary: string;
  persistenceTier: string;
  probes: CompatibilityProbeItem[];
}

const reportedFingerprints = new Map<string, number>();
let globalListenersAttached = false;

export async function fetchPublicSystemStatus(): Promise<PublicSystemStatus | null> {
  try {
    const res = await fetch('/api/system/status');
    if (!res.ok) return null;
    return (await res.json()) as PublicSystemStatus;
  } catch {
    return null;
  }
}

export async function reportSecurityEvent(
  eventType: string,
  outcome: 'success' | 'blocked' | 'failure',
  userAgentSummary?: string
): Promise<void> {
  try {
    const idToken = await getFreshIdToken(false);
    const env = detectBrowserEnvironment();
    await fetch('/api/security/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        eventType,
        outcome,
        userAgentSummary: userAgentSummary || env.userAgentSummary,
      }),
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function reportGuardianIncident(
  moduleName: string,
  errorOrMessage: unknown,
  options?: {
    severity?: 'low' | 'medium' | 'high' | 'critical';
    title?: string;
    affectedFile?: string;
  }
): Promise<ServerIncidentDTO | null> {
  const raw =
    errorOrMessage instanceof Error
      ? `${errorOrMessage.name}: ${errorOrMessage.message}\n${errorOrMessage.stack || ''}`
      : String(errorOrMessage || '');
  const sanitized = redactSensitiveData(raw);
  if (!sanitized.trim()) return null;

  const fingerprint = computeErrorFingerprint(moduleName, sanitized);
  const now = Date.now();
  const prevMs = reportedFingerprints.get(fingerprint);
  if (prevMs && now - prevMs < 60_000) {
    return null;
  }
  reportedFingerprints.set(fingerprint, now);
  if (reportedFingerprints.size > 100) {
    const firstKey = reportedFingerprints.keys().next().value;
    if (firstKey) reportedFingerprints.delete(firstKey);
  }

  try {
    const res = await fetch('/api/guardian/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: moduleName,
        severity: options?.severity || 'medium',
        title: options?.title ? redactSensitiveData(options.title) : sanitized.slice(0, 110),
        message: sanitized,
        affectedFile: options?.affectedFile,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { incident?: ServerIncidentDTO };
    return data.incident || null;
  } catch {
    return null;
  }
}

export function installGlobalGuardianListeners(): void {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  window.addEventListener('error', (event) => {
    const msg = event.error || event.message || 'Unknown window error';
    reportGuardianIncident('window-runtime', msg, {
      severity: 'high',
      affectedFile: event.filename ? event.filename.split('/').slice(-2).join('/') : undefined,
    }).catch(() => {});
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const text = reason instanceof Error ? reason.message : String(reason || '');
    // Ignore benign autoplay gesture errors or user-closed popups
    if (text.includes('popup-closed-by-user') || text.includes('NotAllowedError')) {
      return;
    }
    reportGuardianIncident('async-promise', reason, {
      severity: 'medium',
    }).catch(() => {});
  });
}

export async function runMobileCompatibilityAudit(): Promise<MobileCompatibilityReport> {
  const capabilities = await probeStorageCapabilities();
  const diagnostics = getAuthSessionDiagnostics();
  const probes: CompatibilityProbeItem[] = [];

  probes.push({
    id: 'storage-cascade',
    label: 'Oturum Kalıcılık Zinciri (Çerezsiz Uyumluluk)',
    status: capabilities.isMemoryOnly ? 'warning' : 'ok',
    detail: `Aktif katman: ${capabilities.activeTier.toUpperCase()} | IndexedDB: ${
      capabilities.indexedDbSupported ? 'Var' : 'Kısıtlı'
    } | localStorage: ${capabilities.localStorageSupported ? 'Var' : 'Kısıtlı'} | Çerezler: ${
      capabilities.cookiesEnabled ? 'Açık' : 'Engelli (Bellek fallback hazır)'
    }`,
  });

  probes.push({
    id: 'browser-env',
    label: 'Tarayıcı & WebView Tespiti',
    status: diagnostics.environment.isInAppBrowser ? 'warning' : 'ok',
    detail: `${diagnostics.environment.userAgentSummary}${
      diagnostics.environment.isInAppBrowser
        ? ' — Uygulama içi tarayıcı kısıtlamalarına karşı güvenli bellek oturumu aktif.'
        : ''
    }`,
  });

  const hasWebRTC = typeof RTCPeerConnection !== 'undefined';
  probes.push({
    id: 'webrtc',
    label: 'WebRTC Canlı Görüntü / Ses Altyapısı',
    status: hasWebRTC ? 'ok' : 'unsupported',
    detail: hasWebRTC
      ? 'RTCPeerConnection destekleniyor (STUN/TURN uyumlu).'
      : 'Bu tarayıcıda WebRTC desteği kısıtlı.',
  });

  const hasMediaDevices = Boolean(
    typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia
  );
  probes.push({
    id: 'mediadevices',
    label: 'Kamera & Mikrofon API (HTTPS / izin)',
    status: hasMediaDevices ? 'ok' : 'warning',
    detail: hasMediaDevices
      ? 'navigator.mediaDevices.getUserMedia erişilebilir.'
      : 'Güvenli bağlam (HTTPS) veya tarayıcı izni gerekiyor.',
  });

  const testVideo =
    typeof document !== 'undefined' ? document.createElement('video') : null;
  const mp4Support = testVideo ? testVideo.canPlayType('video/mp4') : '';
  const hlsNativeSupport = testVideo
    ? testVideo.canPlayType('application/vnd.apple.mpegurl')
    : '';
  probes.push({
    id: 'video-playback',
    label: 'HTML5 Video & iOS Safari Inline / HLS Oynatma',
    status: mp4Support ? 'ok' : 'warning',
    detail: `MP4: ${mp4Support || 'bilinmiyor'} | Native HLS (iOS Safari): ${
      hlsNativeSupport ? 'Destekli' : 'hls.js MSE fallback aktif'
    } | playsInline + webkit-playsinline aktif.`,
  });

  return {
    ranAtMs: Date.now(),
    environmentSummary: diagnostics.environment.userAgentSummary,
    persistenceTier: capabilities.activeTier,
    probes,
  };
}

// ---------------------------------------------------------------------------
// Authenticated Admin Command Center API Helpers
// ---------------------------------------------------------------------------
async function adminApiFetch<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    adminSessionToken?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const idToken = await getFreshIdToken(false);
  if (!idToken) {
    throw new Error('Firebase oturum anahtarı alınamadı. Lütfen tekrar giriş yapın.');
  }
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(options.adminSessionToken ? { 'X-Admin-Session': options.adminSessionToken } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(payload.error || `Sunucu hatası (${res.status})`);
  }
  return payload;
}

export interface AdminAuthStatusResponse {
  isAdmin: boolean;
  uid: string;
  email: string;
  role: string;
  claimsVerified: boolean;
  passcodeConfigured: boolean;
  passcodeSource: 'env' | 'bootstrap' | 'none';
  twoFactorVerified: boolean;
  expiresAtMs: number | null;
}

export function fetchAdminAuthStatus(adminSessionToken?: string | null) {
  return adminApiFetch<AdminAuthStatusResponse>('/api/admin/auth/status', {
    method: 'POST',
    adminSessionToken,
    body: {},
  });
}

export function verifyAdmin2FA(passcode: string) {
  return adminApiFetch<{
    ok: boolean;
    adminSessionToken: string;
    expiresAtMs: number;
    email: string;
    uid: string;
  }>('/api/admin/auth/verify-2fa', {
    method: 'POST',
    body: { passcode },
  });
}

export function fetchAdminOverview(adminSessionToken: string) {
  return adminApiFetch<AdminOverviewPayload>('/api/admin/overview', {
    method: 'GET',
    adminSessionToken,
  });
}

export function updateServerSystemSettings(
  adminSessionToken: string,
  settings: Partial<SystemSettings>
) {
  return adminApiFetch<{ ok: boolean; settings: PublicSystemStatus }>('/api/admin/settings', {
    method: 'POST',
    adminSessionToken,
    body: settings,
  });
}

export function manageIpBlock(
  adminSessionToken: string,
  params: {
    ip: string;
    action: 'block' | 'unblock';
    type?: 'temporary' | 'permanent';
    reason?: string;
  }
) {
  return adminApiFetch<{ ok: boolean; blockedIps: IpBlockEntryDTO[] }>(
    '/api/admin/security/ip-block',
    {
      method: 'POST',
      adminSessionToken,
      body: params,
    }
  );
}

export function triggerGuardianAudit(adminSessionToken: string) {
  return adminApiFetch<{
    ok: boolean;
    audit: AdminOverviewPayload['guardian']['lastAuditResult'];
    activeVersionId: string;
    previousVersionId: string | null;
    snapshots: GuardianSnapshotDTO[];
  }>('/api/guardian/audit', {
    method: 'POST',
    adminSessionToken,
    body: {},
  });
}

export function triggerGuardianAnalyze(adminSessionToken: string, incidentId: string) {
  return adminApiFetch<{ ok: boolean; incident: ServerIncidentDTO }>(
    '/api/guardian/analyze',
    {
      method: 'POST',
      adminSessionToken,
      body: { incidentId },
    }
  );
}

export function triggerGuardianVerifyAndRelease(
  adminSessionToken: string,
  incidentId: string,
  approvedByAdmin: boolean
) {
  return adminApiFetch<{
    ok: boolean;
    rolledBack?: boolean;
    verification: AdminOverviewPayload['guardian']['lastAuditResult'];
    incident?: ServerIncidentDTO;
    activeVersionId?: string;
  }>('/api/guardian/verify-and-release', {
    method: 'POST',
    adminSessionToken,
    body: { incidentId, approvedByAdmin },
  });
}

export function triggerGuardianRollback(adminSessionToken: string, versionId?: string) {
  return adminApiFetch<{
    ok: boolean;
    restoredVersionId: string;
    restoredCount: number;
    restoredBy: string;
  }>('/api/guardian/rollback', {
    method: 'POST',
    adminSessionToken,
    body: versionId ? { versionId } : {},
  });
}
