import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchAdminAuthStatus,
  reportSecurityEvent,
  verifyAdmin2FA,
  type AdminAuthStatusResponse,
} from '../services/guardianClient';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminAuthModalProps {
  isAuthenticated: boolean;
  authLoading: boolean;
  userEmail?: string;
  existingSessionToken: string | null;
  onGoogleSignIn: () => void;
  onVerified: (payload: {
    sessionToken: string;
    expiresAtMs: number;
    email: string;
    uid: string;
  }) => void;
  onClose: () => void;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  isAuthenticated,
  authLoading,
  userEmail,
  existingSessionToken,
  onGoogleSignIn,
  onVerified,
  onClose,
}) => {
  const [statusLoading, setStatusLoading] = useState(false);
  const [status, setStatus] = useState<AdminAuthStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      setStatus(null);
      return;
    }
    let cancelled = false;
    setStatusLoading(true);
    setError(null);
    fetchAdminAuthStatus(existingSessionToken)
      .then((res) => {
        if (cancelled) return;
        setStatus(res);
        if (res.twoFactorVerified && existingSessionToken && res.expiresAtMs) {
          onVerified({
            sessionToken: existingSessionToken,
            expiresAtMs: res.expiresAtMs,
            email: res.email,
            uid: res.uid,
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Yönetici yetkisi doğrulanamadı.';
        setError(msg);
        reportSecurityEvent('admin_portal_access_denied', 'blocked').catch(() => {});
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, existingSessionToken]);

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (passcode.trim().length < 4) {
      setError('Güvenlik parolası en az 4 karakter olmalıdır.');
      return;
    }
    if (status && !status.passcodeConfigured && passcode.trim() !== confirmPasscode.trim()) {
      setError('Girilen güvenlik parolaları birbiriyle eşleşmiyor.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifyAdmin2FA(passcode.trim());
      onVerified({
        sessionToken: res.adminSessionToken,
        expiresAtMs: res.expiresAtMs,
        email: res.email,
        uid: res.uid,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA doğrulaması başarısız.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LOVE SYNC Yönetici Komuta Merkezi Girişi"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020717]/88 backdrop-blur-md p-4"
    >
      <div className="glass-panel max-w-md w-full rounded-3xl p-6 sm:p-7 space-y-5 border border-sky-400/35 shadow-[0_0_60px_rgba(56,189,248,0.25)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-500/20 border border-sky-400/45 flex items-center justify-center text-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.3)]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                LOVE SYNC Command
              </h2>
              <p className="text-[11px] text-sky-200/75">
                Yetkili Yönetici & AI Guardian Portalı
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Kapat"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-950/75 border border-rose-400/40 p-3.5 text-xs text-rose-100 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!isAuthenticated ? (
          <div className="space-y-4">
            <div className="glass-panel-soft rounded-2xl p-4 text-xs text-slate-300 leading-relaxed">
              Bu alana yalnızca sistemde tanımlı yetkili yönetici hesabı erişebilir. Önce doğrulanmış Google hesabınızla kimlik doğrulaması yapın.
            </div>
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={onGoogleSignIn}
                loading={authLoading}
                label="Yönetici Google Hesabı ile Giriş"
              />
            </div>
          </div>
        ) : statusLoading ? (
          <div className="py-8 text-center text-xs text-sky-200">
            Sunucu tarafı yönetici yetkisi doğrulanıyor...
          </div>
        ) : status?.isAdmin ? (
          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div className="glass-panel-soft rounded-2xl p-3.5 flex items-center gap-3">
              <Lock className="w-4 h-4 text-sky-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] text-sky-200/75">Doğrulanmış Yönetici</p>
                <p className="text-xs font-semibold text-white truncate">{status.email}</p>
              </div>
            </div>

            {!status.passcodeConfigured && (
              <div className="rounded-2xl bg-sky-500/15 border border-sky-400/35 p-3.5 text-xs text-sky-100 leading-relaxed">
                İlk yönetici kurulumu: Komuta merkezini korumak için 2FA güvenlik PIN/parolası belirleyin. Bu parola sunucuda `scrypt` ile şifrelenerek saklanır.
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="admin-2fa-pin" className="block text-xs font-medium text-sky-200">
                {status.passcodeConfigured
                  ? '2FA Yönetici Güvenlik Parolası'
                  : 'Yeni 2FA Güvenlik Parolası Belirle'}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="admin-2fa-pin"
                  type="password"
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="En az 4 karakter güvenlik parolası"
                  className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#030b20]/90 border border-sky-400/30 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>
            </div>

            {!status.passcodeConfigured && (
              <div className="space-y-2">
                <label
                  htmlFor="admin-2fa-pin-confirm"
                  className="block text-xs font-medium text-sky-200"
                >
                  Güvenlik Parolası Tekrar
                </label>
                <input
                  id="admin-2fa-pin-confirm"
                  type="password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Parolayı doğrulayın"
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#030b20]/90 border border-sky-400/30 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 text-slate-950 font-bold text-sm shadow-[0_10px_28px_rgba(56,189,248,0.35)] transition-all cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? 'Doğrulanıyor...'
                : status.passcodeConfigured
                ? 'Komuta Merkezini Aç'
                : '2FA Oluştur ve Giriş Yap'}
            </button>
          </form>
        ) : (
          <div className="glass-panel-soft rounded-2xl p-4 space-y-3 text-center">
            <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
            <p className="text-xs text-slate-200 leading-relaxed">
              Oturum açılan hesap ({userEmail || 'Bilinmeyen'}) yönetici yetkisine sahip değil. Yetkisiz erişim denemesi güvenlik kaydına işlendi.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
