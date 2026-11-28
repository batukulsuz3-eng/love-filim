export function redactSensitiveData(input: string): string {
  if (!input) return '';
  let out = input;
  // Redact Firebase/Google API keys
  out = out.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]');
  // Redact Bearer/JWT tokens
  out = out.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]');
  // Redact email addresses
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  // Redact private Firebase Storage video URLs or signed token params
  out = out.replace(/https:\/\/firebasestorage\.googleapis\.com\/[^\s"']+/gi, '[REDACTED_STORAGE_URL]');
  out = out.replace(/([?&](?:token|key|apiKey|access_token|secret)=)[^&\s"']+/gi, '$1[REDACTED]');
  return out.slice(0, 2000);
}

export function computeErrorFingerprint(moduleName: string, rawMessage: string): string {
  const normalized = redactSensitiveData(rawMessage)
    .toLowerCase()
    .replace(/\b\d+\b/g, '#')
    .replace(/[a-f0-9]{12,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  let hash = 2166136261;
  const source = `${moduleName}:${normalized}`;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `err_${(hash >>> 0).toString(36)}`;
}

export function shouldAllowAutoRepairAttempt(
  attemptCount: number,
  lastAttemptMs: number | undefined,
  nowMs: number,
  maxAttempts = 3,
  cooldownMs = 5 * 60 * 1000
): { allowed: boolean; reason?: string } {
  if (attemptCount >= maxAttempts) {
    return {
      allowed: false,
      reason: `Maksimum otomatik onarım deneme sınırına (${maxAttempts}) ulaşıldı. Yönetici incelemesi gerekli.`,
    };
  }
  if (typeof lastAttemptMs === 'number' && nowMs - lastAttemptMs < cooldownMs) {
    const remainingSec = Math.ceil((cooldownMs - (nowMs - lastAttemptMs)) / 1000);
    return {
      allowed: false,
      reason: `Sonsuz döngü koruması aktif. Yeniden deneme için ${remainingSec} saniye bekleniyor.`,
    };
  }
  return { allowed: true };
}

export function isCookieOrStorageAuthError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    lower.includes('güvenlik çerezi') ||
    lower.includes('security cookie') ||
    lower.includes('web-storage-unsupported') ||
    lower.includes('operation-not-supported-in-this-environment') ||
    lower.includes('missing initial state') ||
    lower.includes('sessionstorage') ||
    lower.includes('third-party') ||
    lower.includes('disallowed_useragent')
  );
}
