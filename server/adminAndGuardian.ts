import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import {
  computeErrorFingerprint,
  redactSensitiveData,
  shouldAllowAutoRepairAttempt,
} from '../src/utils/guardianSanitizer';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = process.cwd();
const DATA_DIR = path.resolve(PROJECT_ROOT, '.lovesync-guardian-data');
const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
const INCIDENTS_FILE = path.join(DATA_DIR, 'incidents.json');
const SECURITY_FILE = path.join(DATA_DIR, 'security-state.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'system-settings.json');

const SESSION_SIGNING_KEY =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.length >= 16
    ? process.env.ADMIN_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const DEFAULT_BOOTSTRAPPED_ADMINS = ['yusufaslan1413@gmail.com'];
const KVKK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const ADMIN_SESSION_TTL_MS = 30 * 60 * 1000;

function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  ensureDataDirs();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(
      path.resolve(PROJECT_ROOT, 'firebase-applet-config.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId || '';
  } catch {
    return '';
  }
}

function getFirebaseTokenVerifier() {
  const projectId = loadFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase projectId yapılandırması bulunamadı.');
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({
        projectId,
      });
  return getAdminAuth(app);
}

export function getAllowedAdminEmails(): string[] {
  const envEmails = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_BOOTSTRAPPED_ADMINS, ...envEmails]));
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim()
      : Array.isArray(forwarded)
      ? forwarded[0]
      : req.socket.remoteAddress || '0.0.0.0';
  return (raw || '0.0.0.0').replace(/^::ffff:/, '').slice(0, 64);
}

export function maskIp(ip: string): string {
  if (!ip) return '0.0.0.*';
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
  }
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return `${parts.slice(0, 3).join(':')}::*`;
  }
  return '***';
}

// ---------------------------------------------------------------------------
// 2FA Passcode Hashing (scrypt) & Signed Admin Session Tokens
// ---------------------------------------------------------------------------
interface StoredAdminAuth {
  passcodeHash?: string;
  passcodeSalt?: string;
  updatedAtMs?: number;
  updatedByEmail?: string;
}

function hashPasscode(passcode: string, saltHex?: string): { hashHex: string; saltHex: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { hashHex: derived, saltHex: salt };
}

function verifyPasscodeMatch(passcode: string, expectedHashHex: string, saltHex: string): boolean {
  const derived = crypto.scryptSync(passcode, saltHex, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hasPasscodeConfigured(): { configured: boolean; source: 'env' | 'bootstrap' | 'none' } {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPasscode.length >= 4) {
    return { configured: true, source: 'env' };
  }
  const stored = readJsonFile<StoredAdminAuth>(ADMIN_AUTH_FILE, {});
  if (stored.passcodeHash && stored.passcodeSalt) {
    return { configured: true, source: 'bootstrap' };
  }
  return { configured: false, source: 'none' };
}

function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPasscode.length >= 4) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPasscode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const stored = readJsonFile<StoredAdminAuth>(ADMIN_AUTH_FILE, {});
  if (stored.passcodeHash && stored.passcodeSalt) {
    return verifyPasscodeMatch(passcode, stored.passcodeHash, stored.passcodeSalt);
  }
  return false;
}

function signAdminSession(uid: string, email: string): { token: string; expiresAtMs: number } {
  const expiresAtMs = Date.now() + ADMIN_SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ uid, email: email.toLowerCase(), exp: expiresAtMs, nonce: crypto.randomBytes(8).toString('hex') })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAtMs };
}

function verifySignedAdminSession(
  token: string,
  expectedUid: string
): { valid: boolean; expiresAtMs?: number } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || parsed.uid !== expectedUid || !parsed.exp || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, expiresAtMs: parsed.exp };
  } catch {
    return { valid: false };
  }
}

export interface VerifiedAdminContext {
  uid: string;
  email: string;
}

async function verifyFirebaseAdminBearer(req: Request): Promise<VerifiedAdminContext | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  try {
    const decoded = await getFirebaseTokenVerifier().verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    if (!decoded.uid || !decoded.email_verified || !getAllowedAdminEmails().includes(email)) {
      return null;
    }
    return { uid: decoded.uid, email };
  } catch {
    return null;
  }
}

export async function requireAdminSession(
  req: Request,
  res: Response
): Promise<VerifiedAdminContext | null> {
  const adminUser = await verifyFirebaseAdminBearer(req);
  if (!adminUser) {
    res.status(403).json({
      error: 'Yetkisiz erişim. Doğrulanmış yönetici Firebase kimliği gerekli.',
    });
    return null;
  }
  const sessionHeader =
    typeof req.headers['x-admin-session'] === 'string' ? req.headers['x-admin-session'] : '';
  const sessionCheck = verifySignedAdminSession(sessionHeader, adminUser.uid);
  if (!sessionCheck.valid) {
    res.status(401).json({
      error: 'Yönetici 2FA oturumu geçersiz veya süresi dolmuş. Lütfen tekrar doğrulayın.',
    });
    return null;
  }
  return adminUser;
}

// ---------------------------------------------------------------------------
// Security & IP Abuse Store (KVKK 30-day retention, no auto permanent IP ban)
// ---------------------------------------------------------------------------
export interface ServerSecurityLog {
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

export interface IpBlockEntry {
  ip: string;
  reason: string;
  type: 'temporary' | 'permanent';
  expiresAtMs?: number;
  createdAtMs: number;
  createdBy: string;
}

interface SecurityState {
  logs: ServerSecurityLog[];
  blockedIps: IpBlockEntry[];
  failedCounters: Record<string, { count: number; windowStartMs: number }>;
}

function getSecurityState(): SecurityState {
  const state = readJsonFile<SecurityState>(SECURITY_FILE, {
    logs: [],
    blockedIps: [],
    failedCounters: {},
  });
  const now = Date.now();
  state.logs = state.logs.filter((l) => l.retentionExpiresAtMs > now).slice(-400);
  state.blockedIps = state.blockedIps.filter(
    (b) => b.type === 'permanent' || !b.expiresAtMs || b.expiresAtMs > now
  );
  return state;
}

function saveSecurityState(state: SecurityState): void {
  writeJsonFile(SECURITY_FILE, state);
}

export function ipBlockMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Never lock out local loopback testing or health checks
  const ip = getClientIp(req);
  if (ip === '127.0.0.1' || ip === '::1' || req.path === '/api/health') {
    next();
    return;
  }
  const state = getSecurityState();
  const block = state.blockedIps.find(
    (b) => b.ip === ip && (b.type === 'permanent' || !b.expiresAtMs || b.expiresAtMs > Date.now())
  );
  if (block) {
    res.status(403).json({
      error: `Erişim güvenlik nedeniyle geçici veya kalıcı olarak kısıtlandı: ${block.reason}`,
    });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// System Settings Store (Shared with public /api/system/status)
// ---------------------------------------------------------------------------
export interface ServerSystemSettings {
  id: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowRegistrations: boolean;
  allowRoomCreation: boolean;
  allowVideoUpload: boolean;
  allowCamera: boolean;
  allowMic: boolean;
  allowAnnouncements: boolean;
  aiGuardianEnabled: boolean;
  maxRoomsPerUser: number;
  maxUploadMb: number;
  updatedBy: string;
  updatedAtMs: number;
}

function getSystemSettings(): ServerSystemSettings {
  const parsedMaxUploadMb = Number(process.env.VITE_MAX_UPLOAD_MB);
  const safeMaxUploadMb =
    Number.isFinite(parsedMaxUploadMb) && parsedMaxUploadMb >= 10
      ? Math.min(2048, Math.round(parsedMaxUploadMb))
      : 250;

  const loaded = readJsonFile<ServerSystemSettings>(SETTINGS_FILE, {
    id: 'global',
    maintenanceMode: false,
    maintenanceMessage: 'Planlı bakım çalışması yapılıyor. Kısa süre içinde tekrar yayındayız.',
    allowRegistrations: true,
    allowRoomCreation: true,
    allowVideoUpload: true,
    allowCamera: true,
    allowMic: true,
    allowAnnouncements: true,
    aiGuardianEnabled: true,
    maxRoomsPerUser: 10,
    maxUploadMb: safeMaxUploadMb,
    updatedBy: 'system',
    updatedAtMs: Date.now(),
  });
  return {
    ...loaded,
    maxUploadMb:
      typeof loaded.maxUploadMb === 'number' && Number.isFinite(loaded.maxUploadMb)
        ? loaded.maxUploadMb
        : safeMaxUploadMb,
  };
}

// ---------------------------------------------------------------------------
// AI Guardian Incidents & Verified Snapshots
// ---------------------------------------------------------------------------
export interface ServerGuardianIncident {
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

export interface GuardianSnapshotMeta {
  versionId: string;
  label: string;
  createdAtMs: number;
  createdBy: string;
  fileCount: number;
  verifiedBuild: boolean;
  checksum: string;
}

interface GuardianStore {
  incidents: ServerGuardianIncident[];
  snapshots: GuardianSnapshotMeta[];
  activeVersionId: string;
  previousVersionId: string | null;
  lastAuditResult?: {
    ranAtMs: number;
    typecheckOk: boolean;
    unitTestsOk: boolean;
    rulesLintOk: boolean;
    summary: string;
  };
}

function getGuardianStore(): GuardianStore {
  return readJsonFile<GuardianStore>(INCIDENTS_FILE, {
    incidents: [],
    snapshots: [],
    activeVersionId: 'v-initial',
    previousVersionId: null,
  });
}

function saveGuardianStore(store: GuardianStore): void {
  store.incidents = store.incidents.slice(0, 100);
  store.snapshots = store.snapshots.slice(0, 12);
  writeJsonFile(INCIDENTS_FILE, store);
}

const SNAPSHOT_REL_FILES = [
  'server.ts',
  'firestore.rules',
  'firebase-blueprint.json',
  'package.json',
];

function collectProjectSourceFiles(dirRel: string): string[] {
  const full = path.resolve(PROJECT_ROOT, dirRel);
  if (!fs.existsSync(full)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      results.push(...collectProjectSourceFiles(rel));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      results.push(rel);
    }
  }
  return results;
}

function createWorkspaceSnapshot(label: string, createdBy: string, verifiedBuild: boolean): GuardianSnapshotMeta {
  ensureDataDirs();
  const versionId = `v-${Date.now()}`;
  const targetRoot = path.join(SNAPSHOTS_DIR, versionId);
  const files = [...SNAPSHOT_REL_FILES, ...collectProjectSourceFiles('src'), ...collectProjectSourceFiles('server')];
  const uniqueFiles = Array.from(new Set(files)).filter((rel) =>
    fs.existsSync(path.resolve(PROJECT_ROOT, rel))
  );

  const hash = crypto.createHash('sha256');
  for (const rel of uniqueFiles) {
    const srcPath = path.resolve(PROJECT_ROOT, rel);
    const destPath = path.resolve(targetRoot, rel);
    if (!destPath.startsWith(targetRoot + path.sep)) continue;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const content = fs.readFileSync(srcPath);
    fs.writeFileSync(destPath, content);
    hash.update(rel).update(content);
  }

  return {
    versionId,
    label,
    createdAtMs: Date.now(),
    createdBy,
    fileCount: uniqueFiles.length,
    verifiedBuild,
    checksum: hash.digest('hex').slice(0, 16),
  };
}

function restoreWorkspaceSnapshot(versionId: string): { ok: boolean; restoredCount: number; error?: string } {
  const snapRoot = path.resolve(SNAPSHOTS_DIR, path.basename(versionId));
  if (!snapRoot.startsWith(SNAPSHOTS_DIR + path.sep) || !fs.existsSync(snapRoot)) {
    return { ok: false, restoredCount: 0, error: 'Seçilen yedek sürümü bulunamadı.' };
  }
  const files = collectSnapshotFilesRecursive(snapRoot);
  let restoredCount = 0;
  for (const absSnapFile of files) {
    const rel = path.relative(snapRoot, absSnapFile);
    const dest = path.resolve(PROJECT_ROOT, rel);
    if (!dest.startsWith(PROJECT_ROOT + path.sep)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(absSnapFile, dest);
    restoredCount++;
  }
  return { ok: true, restoredCount };
}

function collectSnapshotFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSnapshotFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function safeReadSourceSnippet(relPath: string): { path: string; snippet: string } | null {
  if (!relPath) return null;
  const cleanRel = relPath.replace(/^\/+/, '');
  if (
    cleanRel.includes('.env') ||
    cleanRel.includes('node_modules') ||
    cleanRel.includes('.lovesync-guardian-data')
  ) {
    return null;
  }
  const resolved = path.resolve(PROJECT_ROOT, cleanRel);
  if (!resolved.startsWith(PROJECT_ROOT + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  if (!/\.(ts|tsx|rules|json|css)$/.test(resolved)) {
    return null;
  }
  const content = fs.readFileSync(resolved, 'utf8');
  return {
    path: cleanRel,
    snippet: redactSensitiveData(content.slice(0, 6000)),
  };
}

async function runVerificationSuite(): Promise<{
  typecheckOk: boolean;
  unitTestsOk: boolean;
  rulesLintOk: boolean;
  summary: string;
}> {
  const tscBin = path.resolve(PROJECT_ROOT, 'node_modules/.bin/tsc');
  const tsxBin = path.resolve(PROJECT_ROOT, 'node_modules/.bin/tsx');
  const eslintBin = path.resolve(PROJECT_ROOT, 'node_modules/.bin/eslint');

  let typecheckOk = false;
  let unitTestsOk = false;
  let rulesLintOk = false;
  const notes: string[] = [];

  try {
    await execFileAsync(tscBin, ['--noEmit'], { cwd: PROJECT_ROOT, timeout: 45000 });
    typecheckOk = true;
    notes.push('TypeScript: OK');
  } catch (err) {
    notes.push(`TypeScript: FAIL (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`);
  }

  try {
    await execFileAsync(
      tsxBin,
      ['--test', 'src/utils/loveSync.test.ts', 'firestore.rules.test.ts'],
      { cwd: PROJECT_ROOT, timeout: 45000 }
    );
    unitTestsOk = true;
    notes.push('Unit & Rules Tests: OK');
  } catch (err) {
    notes.push(`Unit Tests: FAIL (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`);
  }

  try {
    await execFileAsync(eslintBin, ['firestore.rules'], { cwd: PROJECT_ROOT, timeout: 30000 });
    rulesLintOk = true;
    notes.push('Firestore Rules ESLint: OK');
  } catch (err) {
    notes.push(`Rules ESLint: FAIL (${err instanceof Error ? err.message.slice(0, 120) : 'error'})`);
  }

  return {
    typecheckOk,
    unitTestsOk,
    rulesLintOk,
    summary: notes.join(' | '),
  };
}

export function registerAdminAndGuardianRoutes(
  app: import('express').Express,
  getGeminiClient: () => GoogleGenAI | null
): void {
  // Public non-PII system status & maintenance gate
  app.get('/api/system/status', (_req, res) => {
    const settings = getSystemSettings();
    const geminiConfigured = Boolean(getGeminiClient());
    res.json({
      ...settings,
      geminiConfigured,
      turnConfigured: Boolean(process.env.VITE_TURN_URL),
    });
  });

  // Security event reporter (captures real client IP server-side for admin audit + abuse guard)
  app.post('/api/security/event', async (req, res) => {
    const ip = getClientIp(req);
    const eventType =
      typeof req.body?.eventType === 'string' ? req.body.eventType.slice(0, 64) : 'auth_attempt';
    const outcome =
      req.body?.outcome === 'blocked' || req.body?.outcome === 'failure'
        ? req.body.outcome
        : 'success';
    const userAgentSummary =
      typeof req.body?.userAgentSummary === 'string'
        ? req.body.userAgentSummary.slice(0, 160)
        : 'Web';

    let uid = 'anonymous';
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await getFirebaseTokenVerifier().verifyIdToken(
          authHeader.slice('Bearer '.length).trim()
        );
        uid = decoded.uid || 'anonymous';
      } catch {
        uid = 'unverified';
      }
    }

    const state = getSecurityState();
    const now = Date.now();
    let suspicious = outcome === 'blocked';

    // Track repeated failures per IP (15-min window) -> temporary block only (shared/VPN safe)
    if (outcome === 'failure' || outcome === 'blocked') {
      const counter = state.failedCounters[ip] || { count: 0, windowStartMs: now };
      if (now - counter.windowStartMs > 15 * 60 * 1000) {
        counter.count = 1;
        counter.windowStartMs = now;
      } else {
        counter.count += 1;
      }
      state.failedCounters[ip] = counter;
      if (counter.count >= 8) {
        suspicious = true;
        if (ip !== '127.0.0.1' && ip !== '::1') {
          state.blockedIps.push({
            ip,
            reason: 'Çok sayıda başarısız kimlik doğrulama denemesi (15 dk geçici koruma)',
            type: 'temporary',
            expiresAtMs: now + 15 * 60 * 1000,
            createdAtMs: now,
            createdBy: 'auto-security-guard',
          });
        }
      }
    }

    state.logs.push({
      id: `sec_${now}_${crypto.randomBytes(3).toString('hex')}`,
      uid,
      eventType,
      outcome,
      ipAddress: ip,
      ipMasked: maskIp(ip),
      userAgentSummary,
      suspicious,
      createdAtMs: now,
      retentionExpiresAtMs: now + KVKK_RETENTION_MS,
    });
    saveSecurityState(state);

    res.json({ ok: true, ipMasked: maskIp(ip), suspicious });
  });

  // Public sanitized AI Guardian incident intake (redacts PII/tokens & deduplicates)
  app.post('/api/guardian/report', async (req, res) => {
    const settings = getSystemSettings();
    if (!settings.aiGuardianEnabled) {
      res.json({ ok: true, recorded: false, reason: 'AI Guardian devre dışı' });
      return;
    }

    const moduleName =
      typeof req.body?.module === 'string' && req.body.module.trim()
        ? req.body.module.trim().slice(0, 80)
        : 'frontend';
    const rawMessage =
      typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      res.status(400).json({ error: 'Hata mesajı boş olamaz.' });
      return;
    }

    const sanitizedMessage = redactSensitiveData(rawMessage);
    const title = redactSensitiveData(
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 160)
        : sanitizedMessage.slice(0, 120)
    );
    const severity =
      req.body?.severity === 'critical' ||
      req.body?.severity === 'high' ||
      req.body?.severity === 'low'
        ? req.body.severity
        : 'medium';
    const affectedFile =
      typeof req.body?.affectedFile === 'string'
        ? req.body.affectedFile.slice(0, 160)
        : undefined;

    const fingerprint = computeErrorFingerprint(moduleName, sanitizedMessage);
    const store = getGuardianStore();
    const now = Date.now();
    const existing = store.incidents.find((i) => i.fingerprint === fingerprint);

    if (existing) {
      existing.updatedAtMs = now;
      existing.sanitizedMessage = sanitizedMessage;
      saveGuardianStore(store);
      res.json({ ok: true, deduplicated: true, incident: existing });
      return;
    }

    const incident: ServerGuardianIncident = {
      id: `inc_${now}_${crypto.randomBytes(3).toString('hex')}`,
      fingerprint,
      module: moduleName,
      severity,
      title,
      sanitizedMessage,
      status: 'detected',
      attemptCount: 0,
      affectedFile,
      requiresAdminApproval:
        moduleName.includes('auth') ||
        moduleName.includes('rules') ||
        moduleName.includes('security'),
      createdAtMs: now,
      updatedAtMs: now,
    };

    store.incidents.unshift(incident);
    saveGuardianStore(store);
    res.json({ ok: true, deduplicated: false, incident });
  });

  // -------------------------------------------------------------------------
  // Admin Auth & 2FA Verification Routes
  // -------------------------------------------------------------------------
  app.post('/api/admin/auth/status', async (req, res) => {
    const adminUser = await verifyFirebaseAdminBearer(req);
    if (!adminUser) {
      res.status(403).json({
        isAdmin: false,
        error: 'Bu hesap yönetici listesinde değil veya e-posta doğrulanmamış.',
      });
      return;
    }
    const passInfo = hasPasscodeConfigured();
    const sessionHeader =
      typeof req.headers['x-admin-session'] === 'string' ? req.headers['x-admin-session'] : '';
    const sessionValid = sessionHeader
      ? verifySignedAdminSession(sessionHeader, adminUser.uid)
      : { valid: false };

    res.json({
      isAdmin: true,
      uid: adminUser.uid,
      email: adminUser.email,
      role: 'super_admin',
      claimsVerified: true,
      passcodeConfigured: passInfo.configured,
      passcodeSource: passInfo.source,
      twoFactorVerified: sessionValid.valid,
      expiresAtMs: sessionValid.expiresAtMs || null,
    });
  });

  // First-run 2FA passcode bootstrap OR verification (scrypt hashed on server)
  app.post('/api/admin/auth/verify-2fa', async (req, res) => {
    const adminUser = await verifyFirebaseAdminBearer(req);
    const ip = getClientIp(req);
    if (!adminUser) {
      res.status(403).json({ error: 'Yalnızca yetkili yönetici hesabı doğrulama yapabilir.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      res.status(400).json({ error: 'Yönetici güvenlik PIN/parolası 4-64 karakter olmalıdır.' });
      return;
    }

    const passInfo = hasPasscodeConfigured();
    if (!passInfo.configured) {
      // Atomic first-run bootstrap claim
      const { hashHex, saltHex } = hashPasscode(passcode);
      writeJsonFile(ADMIN_AUTH_FILE, {
        passcodeHash: hashHex,
        passcodeSalt: saltHex,
        updatedAtMs: Date.now(),
        updatedByEmail: adminUser.email,
      } satisfies StoredAdminAuth);
    } else if (!verifyAdminPasscode(passcode)) {
      const state = getSecurityState();
      state.logs.push({
        id: `sec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        uid: adminUser.uid,
        eventType: 'admin_2fa_failed',
        outcome: 'failure',
        ipAddress: ip,
        ipMasked: maskIp(ip),
        userAgentSummary: 'Admin Portal',
        suspicious: true,
        createdAtMs: Date.now(),
        retentionExpiresAtMs: Date.now() + KVKK_RETENTION_MS,
      });
      saveSecurityState(state);
      res.status(401).json({ error: 'Yönetici 2FA güvenlik parolası hatalı.' });
      return;
    }

    const session = signAdminSession(adminUser.uid, adminUser.email);
    const state = getSecurityState();
    state.logs.push({
      id: `sec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      uid: adminUser.uid,
      eventType: 'admin_login_verified',
      outcome: 'success',
      ipAddress: ip,
      ipMasked: maskIp(ip),
      userAgentSummary: 'Admin Command Center',
      suspicious: false,
      createdAtMs: Date.now(),
      retentionExpiresAtMs: Date.now() + KVKK_RETENTION_MS,
    });
    saveSecurityState(state);

    res.json({
      ok: true,
      adminSessionToken: session.token,
      expiresAtMs: session.expiresAtMs,
      email: adminUser.email,
      uid: adminUser.uid,
    });
  });

  // -------------------------------------------------------------------------
  // Admin Protected Operations
  // -------------------------------------------------------------------------
  app.get('/api/admin/overview', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const guardian = getGuardianStore();
    const security = getSecurityState();
    const settings = getSystemSettings();

    res.json({
      admin: adminUser,
      geminiConfigured: Boolean(getGeminiClient()),
      turnConfigured: Boolean(process.env.VITE_TURN_URL),
      settings,
      guardian,
      securityLogs: security.logs.slice().reverse().slice(0, 120),
      blockedIps: security.blockedIps,
      kvkkNotice:
        'IP kayıtları yalnızca güvenlik ve kötüye kullanım önleme amacıyla 30 gün süreyle saklanır; ortak ağ/VPN riski nedeniyle otomatik kalıcı IP yasaklama yapılmaz.',
    });
  });

  app.post('/api/admin/settings', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const current = getSystemSettings();
    const body = req.body || {};
    const updated: ServerSystemSettings = {
      id: 'global',
      maintenanceMode:
        typeof body.maintenanceMode === 'boolean' ? body.maintenanceMode : current.maintenanceMode,
      maintenanceMessage:
        typeof body.maintenanceMessage === 'string'
          ? body.maintenanceMessage.slice(0, 300)
          : current.maintenanceMessage,
      allowRegistrations:
        typeof body.allowRegistrations === 'boolean'
          ? body.allowRegistrations
          : current.allowRegistrations,
      allowRoomCreation:
        typeof body.allowRoomCreation === 'boolean'
          ? body.allowRoomCreation
          : current.allowRoomCreation,
      allowVideoUpload:
        typeof body.allowVideoUpload === 'boolean'
          ? body.allowVideoUpload
          : current.allowVideoUpload,
      allowCamera:
        typeof body.allowCamera === 'boolean' ? body.allowCamera : current.allowCamera,
      allowMic: typeof body.allowMic === 'boolean' ? body.allowMic : current.allowMic,
      allowAnnouncements:
        typeof body.allowAnnouncements === 'boolean'
          ? body.allowAnnouncements
          : current.allowAnnouncements,
      aiGuardianEnabled:
        typeof body.aiGuardianEnabled === 'boolean'
          ? body.aiGuardianEnabled
          : current.aiGuardianEnabled,
      maxRoomsPerUser:
        typeof body.maxRoomsPerUser === 'number'
          ? Math.max(1, Math.min(100, Math.round(body.maxRoomsPerUser)))
          : current.maxRoomsPerUser,
      maxUploadMb:
        typeof body.maxUploadMb === 'number'
          ? Math.max(10, Math.min(2048, Math.round(body.maxUploadMb)))
          : current.maxUploadMb,
      updatedBy: adminUser.email,
      updatedAtMs: Date.now(),
    };

    writeJsonFile(SETTINGS_FILE, updated);
    res.json({ ok: true, settings: updated });
  });

  app.post('/api/admin/security/ip-block', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const ip = typeof req.body?.ip === 'string' ? req.body.ip.trim() : '';
    const action = req.body?.action === 'unblock' ? 'unblock' : 'block';
    const type = req.body?.type === 'permanent' ? 'permanent' : 'temporary';
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'Yönetici güvenlik engeli';

    if (!ip || ip === '127.0.0.1' || ip === '::1') {
      res.status(400).json({ error: 'Geçersiz veya yerel IP adresi engellenemez.' });
      return;
    }

    const state = getSecurityState();
    if (action === 'unblock') {
      state.blockedIps = state.blockedIps.filter((b) => b.ip !== ip);
    } else {
      state.blockedIps = state.blockedIps.filter((b) => b.ip !== ip);
      state.blockedIps.push({
        ip,
        reason,
        type,
        ...(type === 'temporary' ? { expiresAtMs: Date.now() + 24 * 60 * 60 * 1000 } : {}),
        createdAtMs: Date.now(),
        createdBy: adminUser.email,
      });
    }
    saveSecurityState(state);
    res.json({ ok: true, blockedIps: state.blockedIps });
  });

  // -------------------------------------------------------------------------
  // AI Guardian Protected Controls: Real Audit, Gemini Analysis, Snapshot & Rollback
  // -------------------------------------------------------------------------
  app.post('/api/guardian/audit', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const verification = await runVerificationSuite();
    const store = getGuardianStore();
    store.lastAuditResult = {
      ranAtMs: Date.now(),
      ...verification,
    };

    // Create a clean snapshot automatically when all verification suites pass
    if (verification.typecheckOk && verification.unitTestsOk && verification.rulesLintOk) {
      const snap = createWorkspaceSnapshot('Doğrulanmış Sistem Denetimi', adminUser.email, true);
      store.previousVersionId = store.activeVersionId;
      store.activeVersionId = snap.versionId;
      store.snapshots.unshift(snap);
    }

    saveGuardianStore(store);
    res.json({
      ok: true,
      audit: store.lastAuditResult,
      activeVersionId: store.activeVersionId,
      previousVersionId: store.previousVersionId,
      snapshots: store.snapshots,
    });
  });

  app.post('/api/guardian/analyze', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY yapılandırılmamış. Gerçek AI Guardian analizi için Settings > Secrets panelinden GEMINI_API_KEY ekleyin.',
      });
      return;
    }

    const incidentId = typeof req.body?.incidentId === 'string' ? req.body.incidentId : '';
    const store = getGuardianStore();
    const incident = store.incidents.find((i) => i.id === incidentId);
    if (!incident) {
      res.status(404).json({ error: 'Analiz edilecek hata kaydı bulunamadı.' });
      return;
    }

    const loopCheck = shouldAllowAutoRepairAttempt(
      incident.attemptCount,
      incident.lastAttemptMs,
      Date.now(),
      3,
      30_000
    );
    if (!loopCheck.allowed) {
      res.status(429).json({ error: loopCheck.reason });
      return;
    }

    const snippetInfo = incident.affectedFile
      ? safeReadSourceSnippet(incident.affectedFile)
      : null;

    incident.status = 'analyzing';
    incident.attemptCount += 1;
    incident.lastAttemptMs = Date.now();
    saveGuardianStore(store);

    try {
      const prompt = [
        `LOVE SYNC AI GUARDIAN Kök Neden Analizi:`,
        `Modül: ${incident.module}`,
        `Önem: ${incident.severity}`,
        `Başlık: ${incident.title}`,
        `Temizlenmiş Hata Mesajı: ${incident.sanitizedMessage}`,
        snippetInfo
          ? `İlgili Kaynak Dosya (${snippetInfo.path}):\n\`\`\`\n${snippetInfo.snippet}\n\`\`\``
          : 'Kaynak dosya belirtilmedi.',
        `Lütfen kök nedeni, önerilen güvenli kod düzeltmesini, doğrulama test senaryosunu ve güvenlik/kimlik doğrulama/veritabanı kurallarını etkileyip etkilemediğini analiz et.`,
      ].join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Sen kıdemli bir full-stack ve güvenlik mimarısın. LOVE SYNC uygulaması için temizlenmiş hata kayıtlarını analiz edersin. Asla kullanıcı verisini veya API anahtarını ifşa etme. Yanıtı yalnızca geçerli JSON olarak Türkçe ver.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rootCause: { type: Type.STRING },
              affectedFile: { type: Type.STRING },
              proposedFix: { type: Type.STRING },
              testScenario: { type: Type.STRING },
              touchesSecurityOrAuth: { type: Type.BOOLEAN },
            },
            required: [
              'rootCause',
              'affectedFile',
              'proposedFix',
              'testScenario',
              'touchesSecurityOrAuth',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        rootCause?: string;
        affectedFile?: string;
        proposedFix?: string;
        testScenario?: string;
        touchesSecurityOrAuth?: boolean;
      };

      incident.rootCause = parsed.rootCause || 'Kök neden belirlendi.';
      incident.affectedFile = parsed.affectedFile || incident.affectedFile;
      incident.proposedFix = parsed.proposedFix || '';
      incident.testScenario = parsed.testScenario || '';
      incident.geminiAnalysis = `Kök Neden: ${incident.rootCause}\n\nTest Senaryosu: ${incident.testScenario}`;
      incident.requiresAdminApproval = Boolean(parsed.touchesSecurityOrAuth) || incident.requiresAdminApproval;
      incident.status = incident.requiresAdminApproval ? 'awaiting_approval' : 'patched';
      incident.updatedAtMs = Date.now();
      saveGuardianStore(store);

      res.json({ ok: true, incident });
    } catch (err) {
      incident.status = 'failed';
      incident.testResult = err instanceof Error ? err.message : 'Gemini analizi başarısız.';
      incident.updatedAtMs = Date.now();
      saveGuardianStore(store);
      res.status(500).json({ error: incident.testResult, incident });
    }
  });

  app.post('/api/guardian/verify-and-release', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const incidentId = typeof req.body?.incidentId === 'string' ? req.body.incidentId : '';
    const approvedByAdmin = Boolean(req.body?.approvedByAdmin);
    const store = getGuardianStore();
    const incident = store.incidents.find((i) => i.id === incidentId);

    if (incident && incident.requiresAdminApproval && !approvedByAdmin) {
      res.status(409).json({
        error: 'Bu onarım kimlik doğrulama, güvenlik kuralları veya kullanıcı verisini etkilediği için açık yönetici onayı gerektirir.',
      });
      return;
    }

    // Snapshot before running verification
    const preSnap = createWorkspaceSnapshot('Onarım Öncesi Yedek', adminUser.email, false);
    const verification = await runVerificationSuite();

    if (verification.typecheckOk && verification.unitTestsOk && verification.rulesLintOk) {
      const verifiedSnap = createWorkspaceSnapshot(
        incident ? `Onarım Doğrulandı (${incident.module})` : 'Manuel Doğrulama',
        adminUser.email,
        true
      );
      store.previousVersionId = store.activeVersionId;
      store.activeVersionId = verifiedSnap.versionId;
      store.snapshots.unshift(verifiedSnap);
      if (incident) {
        incident.status = 'verified';
        incident.testResult = verification.summary;
        incident.updatedAtMs = Date.now();
      }
      store.lastAuditResult = { ranAtMs: Date.now(), ...verification };
      saveGuardianStore(store);
      res.json({ ok: true, verification, incident, activeVersionId: store.activeVersionId });
      return;
    }

    // Automatic rollback if verification fails
    restoreWorkspaceSnapshot(preSnap.versionId);
    if (incident) {
      incident.status = 'rolled_back';
      incident.testResult = `Test başarısız olduğu için önceki sürüme geri dönüldü: ${verification.summary}`;
      incident.updatedAtMs = Date.now();
    }
    store.lastAuditResult = { ranAtMs: Date.now(), ...verification };
    saveGuardianStore(store);
    res.status(422).json({
      ok: false,
      rolledBack: true,
      verification,
      incident,
    });
  });

  app.post('/api/guardian/rollback', async (req, res) => {
    const adminUser = await requireAdminSession(req, res);
    if (!adminUser) return;

    const store = getGuardianStore();
    const targetVersionId =
      typeof req.body?.versionId === 'string' && req.body.versionId.trim()
        ? req.body.versionId.trim()
        : store.previousVersionId;

    if (!targetVersionId) {
      res.status(400).json({ error: 'Geri dönülecek önceki doğrulanmış sürüm henüz oluşturulmamış.' });
      return;
    }

    const result = restoreWorkspaceSnapshot(targetVersionId);
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }

    store.previousVersionId = store.activeVersionId;
    store.activeVersionId = targetVersionId;
    saveGuardianStore(store);

    res.json({
      ok: true,
      restoredVersionId: targetVersionId,
      restoredCount: result.restoredCount,
      restoredBy: adminUser.email,
    });
  });
}
