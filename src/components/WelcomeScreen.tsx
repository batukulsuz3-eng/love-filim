import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Film,
  Heart,
  HelpCircle,
  Info,
  LifeBuoy,
  LogIn,
  LogOut,
  MessageSquareHeart,
  Plus,
  Shield,
  Sparkles,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';
import type { RoomHistoryEntry, UserPublicProfile } from '../types/lovesync';
import { extractRoomCodeFromInput } from '../utils/roomUtils';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface WelcomeScreenProps {
  isAuthenticated: boolean;
  isDemoMode: boolean;
  authLoading: boolean;
  userProfile: UserPublicProfile | null;
  roomHistory: RoomHistoryEntry[];
  pendingRoomCode: string | null;
  errorMessage: string | null;
  isMemoryOnlySession?: boolean;
  isInAppBrowser?: boolean;
  isPrivatePreviewHost?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  onClearError: () => void;
  onGoogleSignIn: () => void;
  onEnterDemoPreview: () => void;
  onSignOut: () => void;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (roomCode: string) => Promise<void>;
  onOpenProfile: () => void;
  onOpenConcierge: () => void;
  onOpenSupport?: () => void;
  onOpenAdminPortal?: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  isAuthenticated,
  isDemoMode,
  authLoading,
  userProfile,
  roomHistory,
  pendingRoomCode,
  errorMessage,
  isMemoryOnlySession,
  isInAppBrowser,
  isPrivatePreviewHost,
  maintenanceMode,
  maintenanceMessage,
  onClearError,
  onGoogleSignIn,
  onEnterDemoPreview,
  onSignOut,
  onCreateRoom,
  onJoinRoom,
  onOpenProfile,
  onOpenConcierge,
  onOpenSupport,
  onOpenAdminPortal,
}) => {
  const [showJoinBox, setShowJoinBox] = useState(Boolean(pendingRoomCode));
  const [joinInput, setJoinInput] = useState(pendingRoomCode || '');
  const [joinValidationError, setJoinValidationError] = useState<string | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [busyAction, setBusyAction] = useState<'create' | 'join' | null>(null);
  const [copiedCurrentUrl, setCopiedCurrentUrl] = useState(false);

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedCurrentUrl(true);
      setTimeout(() => setCopiedCurrentUrl(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCreateClick = async () => {
    onClearError();
    if (!isAuthenticated && !isDemoMode) {
      onGoogleSignIn();
      return;
    }
    setBusyAction('create');
    try {
      await onCreateRoom();
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onClearError();
    setJoinValidationError(null);

    const parsed = extractRoomCodeFromInput(joinInput);
    if (!parsed) {
      setJoinValidationError('Lütfen geçerli bir oda kodu (örn. LS-7K9P-2M4Q) veya davet bağlantısı girin.');
      return;
    }

    if (!isAuthenticated && !isDemoMode) {
      onGoogleSignIn();
      return;
    }

    setBusyAction('join');
    try {
      await onJoinRoom(parsed);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="relative z-10 min-h-dvh flex flex-col">
      {/* Compact 3-zone top bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shadow-[0_0_20px_rgba(56,189,248,0.28)]">
            <Heart className="w-4 h-4 text-sky-300 fill-sky-300/30" />
          </div>
          <span className="font-display text-lg font-bold tracking-wider text-white">
            LOVE SYNC
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-sky-100/80">
          <button
            type="button"
            onClick={() => setShowHowItWorks(true)}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nasıl Çalışır
          </button>
          <button
            type="button"
            onClick={onOpenConcierge}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Film Asistanı
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          {isAuthenticated || isDemoMode ? (
            <>
              <button
                type="button"
                onClick={onOpenProfile}
                className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl glass-panel-soft hover:border-sky-300/45 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {userProfile?.photoURL ? (
                  <img
                    src={userProfile.photoURL}
                    alt={userProfile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-sky-300/40"
                  />
                ) : (
                  <UserIcon className="w-4 h-4 text-sky-300" />
                )}
                <span className="max-w-[110px] truncate">
                  {userProfile?.displayName || 'Profilim'}
                </span>
              </button>
              <button
                type="button"
                aria-label="Çıkış Yap"
                onClick={onSignOut}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl glass-panel-soft hover:border-rose-400/50 text-slate-300 hover:text-rose-200 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <GoogleSignInButton onClick={onGoogleSignIn} loading={authLoading} label="Giriş Yap" />
          )}

          {onOpenAdminPortal && (
            <button
              type="button"
              aria-label="Yönetici Girişi"
              title="LOVE SYNC Command"
              onClick={onOpenAdminPortal}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-sky-300/40 hover:text-sky-200 hover:bg-sky-500/15 transition-colors cursor-pointer"
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-4 sm:py-6">
        <div className="max-w-2xl w-full glass-panel rounded-3xl p-6 sm:p-8 text-center space-y-5">
          {/* Center Brand Logo */}
          <div className="flex flex-col items-center space-y-3">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-br from-sky-400/25 via-blue-600/30 to-indigo-950/80 border border-sky-300/45 flex items-center justify-center shadow-[0_0_45px_rgba(56,189,248,0.35)]">
              <Heart className="w-9 h-9 sm:w-10 sm:h-10 text-sky-300 fill-sky-400/25" />
              <Film className="w-4 h-4 text-white absolute bottom-2.5 right-2.5" />
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
                LOVE SYNC
              </h1>
              <p className="font-display text-xl sm:text-2xl font-medium text-sky-200 text-balance">
                Uzaklık sadece bir sayı.
              </p>
              <p className="text-sm sm:text-base text-slate-300 max-w-md mx-auto leading-relaxed">
                Birlikte izlemek için aynı yerde olmanız gerekmez.
              </p>
            </div>
          </div>

          {/* Pending invite notice */}
          {pendingRoomCode && (
            <div className="rounded-2xl bg-sky-500/15 border border-sky-400/35 px-4 py-3 text-sm text-sky-100 flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
              <span>
                Davet odası hazır: <strong className="font-mono-tabular">{pendingRoomCode}</strong>
              </span>
            </div>
          )}

          {/* Maintenance Notice */}
          {maintenanceMode && (
            <div
              role="status"
              className="rounded-2xl bg-amber-950/70 border border-amber-400/40 px-4 py-3 text-xs sm:text-sm text-amber-100 text-left flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Planlı Bakım Modu Aktif</p>
                <p className="text-xs text-amber-200/85 mt-0.5">
                  {maintenanceMessage || 'Sistem bakımdadır. Kısa süre içinde tekrar yayındayız.'}
                </p>
              </div>
            </div>
          )}

          {/* Non-blocking In-App Browser or Memory-Only Session Guidance */}
          {(isInAppBrowser || isMemoryOnlySession || isPrivatePreviewHost) && (
            <div className="rounded-2xl bg-sky-950/60 border border-sky-400/30 px-4 py-3 text-xs text-sky-100 text-left space-y-2">
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  {isInAppBrowser && (
                    <p>
                      Instagram veya WhatsApp içi tarayıcıdasınız. Google ile giriş kısıtlanırsa sağ üst/alt menüden <strong>Safari veya Chrome’da Aç</strong> seçin ya da Hızlı Yerel Önizleme kullanın.
                    </p>
                  )}
                  {isMemoryOnlySession && (
                    <p>
                      Tarayıcı çerez veya kalıcı depolaması kısıtlı; oturumunuz güvenli <strong>bellek modunda</strong> sorunsuz çalışacak şekilde ayarlandı.
                    </p>
                  )}
                  {isPrivatePreviewHost && (
                    <p>
                      Geliştirici önizleme bağlantısı yalnızca geliştirici oturumuna açıktır; başka cihazda paylaşım için herkese açık Shared App URL kullanın.
                    </p>
                  )}
                </div>
              </div>
              {isInAppBrowser && (
                <button
                  type="button"
                  onClick={handleCopyCurrentUrl}
                  className="min-h-[34px] px-3 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/35 text-[11px] font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCurrentUrl ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCurrentUrl ? 'Bağlantı Kopyalandı' : 'Safari’de Açmak İçin Bağlantıyı Kopyala'}
                </button>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-950/70 border border-rose-400/40 px-4 py-3 text-sm text-rose-100 flex items-start justify-between gap-3 text-left"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                aria-label="Hatayı kapat"
                onClick={onClearError}
                className="text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Auth CTA when signed out */}
          {!isAuthenticated && !isDemoMode && (
            <div className="glass-panel-soft rounded-2xl p-5 space-y-3">
              <p className="text-xs sm:text-sm text-sky-100/90">
                Gerçek zamanlı senkronizasyon, canlı kamera, sesli konuşma ve özel oda geçmişi için Google hesabınızla bağlanın.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <GoogleSignInButton onClick={onGoogleSignIn} loading={authLoading} />
                <button
                  type="button"
                  onClick={onEnterDemoPreview}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl border border-sky-400/30 hover:bg-sky-500/15 text-xs font-medium text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Hızlı Yerel Önizleme
                </button>
              </div>
            </div>
          )}

          {/* Primary Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={handleCreateClick}
              disabled={busyAction !== null}
              className="min-h-[52px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 active:scale-[0.98] text-slate-950 font-bold text-sm shadow-[0_12px_30px_rgba(56,189,248,0.35)] transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {busyAction === 'create' ? 'Oluşturuluyor...' : 'Yeni Oda Oluştur'}
            </button>

            <button
              type="button"
              onClick={() => setShowJoinBox((prev) => !prev)}
              className="min-h-[52px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-sky-950/70 hover:bg-sky-900/70 border border-sky-400/35 text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-4 h-4 text-sky-300 shrink-0" />
              Odaya Katıl
            </button>

            <button
              type="button"
              onClick={() => setShowHowItWorks(true)}
              className="min-h-[52px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-slate-900/60 hover:bg-slate-800/70 border border-sky-300/20 text-sky-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <HelpCircle className="w-4 h-4 text-sky-300 shrink-0" />
              Nasıl Çalışır?
            </button>
          </div>

          {/* Join by code or invite link */}
          {showJoinBox && (
            <form
              onSubmit={handleJoinSubmit}
              className="glass-panel-soft rounded-2xl p-4 sm:p-5 space-y-3 text-left"
            >
              <label
                htmlFor="join-room-input"
                className="block text-xs font-medium text-sky-200"
              >
                Oda Kodu veya Davet Bağlantısı
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="join-room-input"
                  type="text"
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value);
                    setJoinValidationError(null);
                  }}
                  placeholder="Örn: LS-7K9P-2M4Q veya davet bağlantısı"
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#030b20]/90 border border-sky-400/30 focus:border-sky-300 focus:outline-none text-sm text-white placeholder:text-slate-400 font-mono-tabular"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'join'}
                  className="min-h-[46px] px-5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {busyAction === 'join' ? 'Katılınıyor...' : 'Katıl'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {joinValidationError && (
                <p className="text-xs text-rose-300">{joinValidationError}</p>
              )}
            </form>
          )}

          {/* Quick AI Concierge & Room History */}
          {(isAuthenticated || isDemoMode) && (
            <div className="pt-2 space-y-4">
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onOpenConcierge}
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-semibold text-sky-100 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-sky-300" />
                  Film & Buluşma Asistanı
                </button>
                {isAuthenticated && onOpenSupport && (
                  <button
                    type="button"
                    onClick={onOpenSupport}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-950/60 hover:bg-sky-900/60 border border-sky-400/25 text-xs font-semibold text-sky-100 transition-colors cursor-pointer"
                  >
                    <LifeBuoy className="w-4 h-4 text-sky-300" />
                    Destek & Mesajlar
                  </button>
                )}
              </div>

              {roomHistory.length > 0 && (
                <div className="text-left space-y-2 pt-2 border-t border-sky-300/15">
                  <div className="flex items-center gap-2 text-xs font-medium text-sky-200/80">
                    <Clock className="w-3.5 h-3.5 text-sky-300" />
                    <span>Son Odalarınız</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {roomHistory.slice(0, 4).map((entry) => (
                      <button
                        key={entry.roomId}
                        type="button"
                        onClick={() => onJoinRoom(entry.roomId)}
                        className="min-h-[48px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-sky-950/50 hover:bg-sky-900/60 border border-sky-400/20 text-left transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-mono-tabular text-xs font-semibold text-sky-200 truncate">
                            {entry.roomId}
                          </p>
                          <p className="text-[11px] text-slate-300 truncate">
                            {entry.lastMediaTitle || entry.partnerName || 'Önceki sinema odası'}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-sky-300 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* How It Works Modal */}
      {showHowItWorks && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="LOVE SYNC Nasıl Çalışır?"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="glass-panel max-w-lg w-full rounded-3xl p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">
                LOVE SYNC Nasıl Çalışır?
              </h2>
              <button
                type="button"
                aria-label="Kapat"
                onClick={() => setShowHowItWorks(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-sm text-slate-200">
              <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-sky-950/45 border border-sky-400/20">
                <Plus className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-white">1. Özel Odanı Oluştur</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    Size özel tahmin edilmesi zor bir oda kodu oluşturulur. Bağlantıyı WhatsApp veya Google Kişiler üzerinden sevgiline gönder.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-sky-950/45 border border-sky-400/20">
                <Film className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-white">2. Filmi Gerçek Zamanlı Senkronize Et</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    YouTube bağlantısı yapıştır, doğrudan MP4/HLS linki ekle ya da telefonundan video yükle. Oynat, duraklat ve sarma anında iki ekranda aynı anda gerçekleşir.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-sky-950/45 border border-sky-400/20">
                <Video className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-white">3. Canlı Kamera, Ses ve Sohbet</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    WebRTC ile birbirinizi canlı görün, mikrofonla konuşun, kalp ve sarılma animasyonları gönderin. Film sesi ve görüşme sesini ayrı yönetebilirsiniz.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-sky-950/45 border border-sky-400/20">
                <MessageSquareHeart className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-white">Gizlilik ve Güvenlik</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    Odalar maksimum 2 kişiliktir. Kamera ve mikrofon yalnızca sizin açık izninizle açılır ve istediğiniz an kapatılabilir.
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHowItWorks(false)}
              className="w-full min-h-[46px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
            >
              Harika, Başlayalım
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
