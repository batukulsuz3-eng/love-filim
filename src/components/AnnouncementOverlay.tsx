import React, { useEffect, useState } from 'react';
import { Bell, Sparkles, X } from 'lucide-react';
import type { GlobalAnnouncement } from '../types/lovesync';

interface AnnouncementOverlayProps {
  announcement: GlobalAnnouncement | null;
  onDismiss: (announcementId: string) => void;
}

const THEME_STYLES: Record<
  GlobalAnnouncement['colorTheme'],
  { border: string; glow: string; badge: string; bar: string; particle: string }
> = {
  sapphire: {
    border: 'border-sky-400/55',
    glow: 'shadow-[0_0_45px_rgba(56,189,248,0.42)]',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-300/35',
    bar: 'from-sky-300 via-blue-400 to-cyan-300',
    particle: 'bg-sky-300',
  },
  aurora: {
    border: 'border-indigo-400/55',
    glow: 'shadow-[0_0_45px_rgba(129,140,248,0.42)]',
    badge: 'bg-indigo-500/20 text-indigo-200 border-indigo-300/35',
    bar: 'from-indigo-300 via-sky-400 to-purple-300',
    particle: 'bg-indigo-300',
  },
  emerald: {
    border: 'border-emerald-400/55',
    glow: 'shadow-[0_0_45px_rgba(52,211,153,0.4)]',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-300/35',
    bar: 'from-emerald-300 via-teal-400 to-sky-300',
    particle: 'bg-emerald-300',
  },
  amber: {
    border: 'border-amber-400/55',
    glow: 'shadow-[0_0_45px_rgba(251,191,36,0.38)]',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-300/35',
    bar: 'from-amber-300 via-orange-400 to-yellow-200',
    particle: 'bg-amber-300',
  },
  rose: {
    border: 'border-rose-400/55',
    glow: 'shadow-[0_0_45px_rgba(251,113,133,0.4)]',
    badge: 'bg-rose-500/20 text-rose-200 border-rose-300/35',
    bar: 'from-rose-300 via-pink-400 to-sky-300',
    particle: 'bg-rose-300',
  },
};

const AUTO_DISMISS_MS = 5000;

export const AnnouncementOverlay: React.FC<AnnouncementOverlayProps> = ({
  announcement,
  onDismiss,
}) => {
  const [progress, setProgress] = useState(100);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!announcement) {
      setVisible(false);
      return;
    }

    setProgress(100);
    setVisible(true);
    const start = performance.now();

    const interval = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const pct = Math.max(0, 100 - (elapsed / AUTO_DISMISS_MS) * 100);
      setProgress(pct);
      if (elapsed >= AUTO_DISMISS_MS) {
        window.clearInterval(interval);
        setVisible(false);
        onDismiss(announcement.id);
      }
    }, 50);

    return () => {
      window.clearInterval(interval);
    };
  }, [announcement, onDismiss]);

  if (!announcement || !visible) return null;

  const theme = THEME_STYLES[announcement.colorTheme] || THEME_STYLES.sapphire;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Sistem Duyurusu"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,460px)] pointer-events-none"
    >
      <div
        className={`pointer-events-auto relative overflow-hidden rounded-3xl glass-panel border ${theme.border} ${theme.glow} p-4 sm:p-5 transition-all duration-300 ${
          announcement.animationType === 'pulse'
            ? 'animate-pulse'
            : announcement.animationType === 'slide'
            ? 'translate-y-0 opacity-100'
            : ''
        }`}
      >
        {/* Subtle Blue Light Particle Layer */}
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className={`absolute w-1.5 h-1.5 rounded-full ${theme.particle} opacity-70 blur-[0.5px] animate-ping`}
              style={{
                left: `${10 + idx * 14}%`,
                top: `${18 + ((idx * 23) % 60)}%`,
                animationDuration: `${1.8 + (idx % 3) * 0.6}s`,
                animationDelay: `${idx * 0.15}s`,
              }}
            />
          ))}
          <div className="absolute -inset-x-10 -top-12 h-24 bg-gradient-to-r from-transparent via-sky-400/20 to-transparent blur-xl" />
        </div>

        <div className="relative z-10 flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-2xl border ${theme.badge} flex items-center justify-center text-xl shrink-0 shadow-inner`}
          >
            {announcement.emoji || <Bell className="w-5 h-5" />}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-sky-300 font-semibold">
              <Sparkles className="w-3 h-3" />
              <span>LOVE SYNC Duyurusu</span>
            </div>
            <h3 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
              {announcement.title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed break-words">
              {announcement.message}
            </p>
          </div>

          <button
            type="button"
            aria-label="Duyuruyu kapat"
            onClick={() => {
              setVisible(false);
              onDismiss(announcement.id);
            }}
            className="min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-Second Auto-Dismiss Neon Progress Bar */}
        <div className="relative z-10 mt-3.5 h-1 w-full rounded-full bg-slate-900/80 overflow-hidden">
          <div
            className={`h-full bg-gradient-to-r ${theme.bar} transition-[width] duration-75 ease-linear`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
};
