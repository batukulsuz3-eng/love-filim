import React from 'react';
import { Film, Heart, Mic, MicOff, UserPlus, Video, VideoOff, Wifi } from 'lucide-react';
import type { RoomParticipant, UserPublicProfile } from '../types/lovesync';
import { getConnectionLabelTr } from '../services/roomService';
import { formatDuration } from '../utils/mediaUtils';

interface CoupleHeaderBarProps {
  me: RoomParticipant | UserPublicProfile;
  partner: RoomParticipant | null;
  togetherSeconds: number;
  moviesWatched: number;
  isSynced: boolean;
  onInvitePartner: () => void;
}

export const CoupleHeaderBar: React.FC<CoupleHeaderBarProps> = ({
  me,
  partner,
  togetherSeconds,
  moviesWatched,
  isSynced,
  onInvitePartner,
}) => {
  const meCam = 'cameraEnabled' in me ? me.cameraEnabled : false;
  const meMic = 'micEnabled' in me ? me.micEnabled : false;

  return (
    <section
      aria-label="Çift Bağlantı Durumu"
      className="glass-panel rounded-2xl p-3.5 sm:px-6 sm:py-4"
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4">
        {/* Left: Me (Ben) */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            {me.photoURL ? (
              <img
                src={me.photoURL}
                alt={me.displayName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-2xl object-cover border-2 border-sky-400/60 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border-2 border-sky-400/50 flex items-center justify-center font-display text-lg font-bold text-sky-100">
                {me.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <span
              title={me.isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}
              className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#05102b] ${
                me.isOnline ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-sky-300">Ben</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-sm font-bold text-white truncate">{me.displayName}</span>
            </div>
            <p className="text-xs text-slate-300 truncate">
              {me.shortMessage || 'İzlemeye hazır 💙'}
            </p>
            <div className="flex items-center gap-2.5 mt-1 text-[11px] text-sky-200/80">
              <span className="inline-flex items-center gap-1">
                {meCam ? <Video className="w-3 h-3 text-sky-300" /> : <VideoOff className="w-3 h-3 text-slate-400" />}
                {meCam ? 'Kamera Açık' : 'Kamera Kapalı'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                {meMic ? <Mic className="w-3 h-3 text-sky-300" /> : <MicOff className="w-3 h-3 text-slate-400" />}
                {meMic ? 'Mikrofon Açık' : 'Sessiz'}
              </span>
            </div>
          </div>
        </div>

        {/* Center: Animated Heart Beam & Couple Stats */}
        <div className="flex flex-col items-center justify-center px-3 py-1.5 rounded-2xl bg-sky-950/45 border border-sky-400/20">
          <div className="flex items-center gap-2.5">
            <span className="hidden sm:block w-8 h-[1.5px] bg-gradient-to-r from-transparent to-sky-400/80" />
            <div className="w-9 h-9 rounded-full bg-sky-500/20 border border-sky-300/45 flex items-center justify-center shadow-[0_0_20px_rgba(56,189,248,0.4)] animate-heart-beam">
              <Heart className="w-4 h-4 text-sky-300 fill-sky-400/50" />
            </div>
            <span className="hidden sm:block w-8 h-[1.5px] bg-gradient-to-l from-transparent to-sky-400/80" />
          </div>

          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-sky-100/90 font-mono-tabular whitespace-nowrap">
            <span>{formatDuration(togetherSeconds)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-sans">
              <Film className="w-3 h-3 text-sky-300" />
              {moviesWatched} Film
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-sans text-sky-200">
              <Wifi className="w-3 h-3 text-sky-300" />
              {isSynced ? 'Senkronize' : 'Eşitleniyor'}
            </span>
          </div>
        </div>

        {/* Right: Partner (Sevgilim) */}
        <div className="flex items-center justify-start md:justify-end gap-3 min-w-0">
          {partner ? (
            <>
              <div className="min-w-0 flex-1 md:text-right order-2 md:order-1">
                <div className="flex items-center md:justify-end gap-2">
                  <span className="text-sm font-bold text-white truncate">
                    {partner.displayName}
                  </span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-xs font-semibold text-sky-300">Sevgilim</span>
                </div>
                <p className="text-xs text-slate-300 truncate">
                  {partner.shortMessage || 'Seninle izliyor 💙'}
                </p>
                <div className="flex items-center md:justify-end gap-2.5 mt-1 text-[11px] text-sky-200/80">
                  <span>{partner.isOnline ? getConnectionLabelTr(partner.connectionState) : 'Çevrimdışı'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    {partner.cameraEnabled ? <Video className="w-3 h-3 text-sky-300" /> : <VideoOff className="w-3 h-3 text-slate-400" />}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {partner.micEnabled ? <Mic className="w-3 h-3 text-sky-300" /> : <MicOff className="w-3 h-3 text-slate-400" />}
                  </span>
                </div>
              </div>

              <div className="relative shrink-0 order-1 md:order-2">
                {partner.photoURL ? (
                  <img
                    src={partner.photoURL}
                    alt={partner.displayName}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-2xl object-cover border-2 border-sky-300/60 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border-2 border-sky-300/50 flex items-center justify-center font-display text-lg font-bold text-sky-100">
                    {partner.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span
                  title={partner.isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}
                  className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#05102b] ${
                    partner.isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                  }`}
                />
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end">
              <div className="text-left md:text-right">
                <p className="text-xs font-semibold text-sky-200">Sevgilin Bekleniyor</p>
                <p className="text-[11px] text-slate-400">Oda bağlantısını paylaşarak davet et</p>
              </div>
              <button
                type="button"
                onClick={onInvitePartner}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                Davet Et
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
