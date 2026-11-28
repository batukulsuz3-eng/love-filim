import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Lock,
  Palette,
  Settings,
  ShieldAlert,
  Subtitles,
  UserX,
  Wifi,
  X,
} from 'lucide-react';
import { ROOM_THEMES } from '../data/movieCatalog';
import { testFirestoreConnection } from '../lib/firebase';
import {
  runConnectionDiagnostics,
  type ConnectionDiagnosticsResult,
} from '../services/webrtcService';
import type { RoomParticipant, WatchRoom } from '../types/lovesync';
import { convertSrtToVtt } from '../utils/mediaUtils';

interface RoomSettingsModalProps {
  room: WatchRoom;
  isOwner: boolean;
  partner: RoomParticipant | null;
  dataSaverMode: boolean;
  subtitleUrl: string | null;
  subtitleFontSize: 'sm' | 'md' | 'lg';
  videoQuality: 'auto' | '1080p' | '720p' | '480p';
  onToggleOwnerOnly: (val: boolean) => Promise<void>;
  onSelectTheme: (themeId: string) => Promise<void>;
  onToggleDataSaver: (val: boolean) => void;
  onSetVideoQuality: (q: 'auto' | '1080p' | '720p' | '480p') => void;
  onSetSubtitle: (url: string | null, fontSize: 'sm' | 'md' | 'lg') => void;
  onKickPartner: (uid: string) => Promise<void>;
  onClose: () => void;
}

export const RoomSettingsModal: React.FC<RoomSettingsModalProps> = ({
  room,
  isOwner,
  partner,
  dataSaverMode,
  subtitleUrl,
  subtitleFontSize,
  videoQuality,
  onToggleOwnerOnly,
  onSelectTheme,
  onToggleDataSaver,
  onSetVideoQuality,
  onSetSubtitle,
  onKickPartner,
  onClose,
}) => {
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResult, setDiagResult] = useState<{
    firestoreLatencyMs: number;
    firestoreOk: boolean;
    webrtc: ConnectionDiagnosticsResult;
  } | null>(null);
  const [subUrlInput, setSubUrlInput] = useState(subtitleUrl || '');

  const handleRunDiagnostics = async () => {
    setDiagLoading(true);
    try {
      const [fs, webrtc] = await Promise.all([
        testFirestoreConnection(),
        runConnectionDiagnostics(),
      ]);
      setDiagResult({
        firestoreLatencyMs: fs.latencyMs,
        firestoreOk: fs.ok,
        webrtc,
      });
    } finally {
      setDiagLoading(false);
    }
  };

  const handleLocalSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const vttText = file.name.toLowerCase().endsWith('.srt')
      ? convertSrtToVtt(raw)
      : raw;
    const blob = new Blob([vttText], { type: 'text/vtt' });
    const blobUrl = URL.createObjectURL(blob);
    setSubUrlInput(blobUrl);
    onSetSubtitle(blobUrl, subtitleFontSize);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Oda Ayarları"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-xl w-full rounded-3xl p-6 space-y-5 max-h-[88dvh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">Sinema Odası Ayarları</h2>
          </div>
          <button
            type="button"
            aria-label="Kapat"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar space-y-5 pr-1">
          {/* Owner-only control toggle */}
          <div className="glass-panel-soft rounded-2xl p-4 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Lock className="w-4 h-4 text-sky-300" />
                <span>Sadece oda sahibi kontrol edebilir</span>
              </div>
              <p className="text-xs text-slate-300">
                Kapalıyken iki sevgili de filmi başlatıp durdurabilir ve ileri sarabilir.
              </p>
            </div>
            <input
              type="checkbox"
              aria-label="Sadece oda sahibi kontrol edebilir"
              checked={room.ownerOnlyControl}
              disabled={!isOwner}
              onChange={(e) => onToggleOwnerOnly(e.target.checked)}
              className="w-5 h-5 accent-sky-400 cursor-pointer disabled:opacity-45"
            />
          </div>

          {/* Room Background Themes */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200 uppercase tracking-wider">
              <Palette className="w-4 h-4 text-sky-300" />
              <span>Özel Oda Arka Planları</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ROOM_THEMES.map((theme) => {
                const active = (room.themeId || 'banknote-sapphire') === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onSelectTheme(theme.id)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-sky-500/25 border-sky-300 text-white'
                        : 'bg-sky-950/45 border-sky-400/20 text-slate-200 hover:border-sky-300/45'
                    }`}
                  >
                    <p className="text-xs font-bold">{theme.name}</p>
                    <p className="text-[11px] text-slate-300 mt-0.5">{theme.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subtitles */}
          <div className="glass-panel-soft rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Subtitles className="w-4 h-4 text-sky-300" />
              <span>Altyazı Ayarları (SRT / VTT)</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={subUrlInput}
                onChange={(e) => setSubUrlInput(e.target.value)}
                placeholder="https://.../altyazi.vtt"
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => onSetSubtitle(subUrlInput.trim() || null, subtitleFontSize)}
                className="min-h-[42px] px-4 rounded-xl bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Uygula
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 border border-sky-400/30 text-xs font-semibold text-sky-100 inline-flex items-center cursor-pointer">
                Cihazdan .SRT / .VTT Yükle
                <input
                  type="file"
                  accept=".srt,.vtt,text/vtt"
                  onChange={handleLocalSubtitleFile}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-300">Boyut:</span>
                {(['sm', 'md', 'lg'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onSetSubtitle(subtitleUrl, sz)}
                    className={`px-2.5 py-1 rounded-lg uppercase cursor-pointer ${
                      subtitleFontSize === sz
                        ? 'bg-sky-400 text-slate-950 font-bold'
                        : 'bg-sky-950/60 text-sky-200'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Quality & Mobile Data Saver */}
          <div className="glass-panel-soft rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">Mobil Veri Tasarrufu</p>
                <p className="text-xs text-slate-300">
                  Arka plan parçacık animasyonlarını azaltır ve akışı optimize eder.
                </p>
              </div>
              <input
                type="checkbox"
                aria-label="Mobil veri tasarrufu"
                checked={dataSaverMode}
                onChange={(e) => onToggleDataSaver(e.target.checked)}
                className="w-5 h-5 accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-sky-400/15">
              <span className="text-xs font-medium text-sky-200">Tercih Edilen Video Kalitesi</span>
              <select
                aria-label="Video kalite seçimi"
                value={videoQuality}
                onChange={(e) =>
                  onSetVideoQuality(e.target.value as 'auto' | '1080p' | '720p' | '480p')
                }
                className="min-h-[38px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/30 text-xs text-white"
              >
                <option value="auto">Otomatik</option>
                <option value="1080p">1080p HD</option>
                <option value="720p">720p Dengeli</option>
                <option value="480p">480p Veri Tasarrufu</option>
              </select>
            </div>
          </div>

          {/* Connection Diagnostics */}
          <div className="glass-panel-soft rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Activity className="w-4 h-4 text-sky-300" />
                <span>Bağlantı Testi (STUN / TURN / Firestore)</span>
              </div>
              <button
                type="button"
                onClick={handleRunDiagnostics}
                disabled={diagLoading}
                className="min-h-[38px] px-3.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {diagLoading ? 'Test Ediliyor...' : 'Testi Başlat'}
              </button>
            </div>

            {diagResult && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
                <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-400/20 flex items-center gap-2">
                  <Wifi className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>
                    Firestore: {diagResult.firestoreOk ? 'Aktif' : 'Çevrimdışı'} (
                    {diagResult.firestoreLatencyMs} ms)
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-400/20 flex items-center gap-2">
                  {diagResult.webrtc.srflxFound ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                  )}
                  <span>
                    STUN NAT: {diagResult.webrtc.srflxFound ? 'Başarılı' : 'Kısıtlı Ağ'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-400/20 sm:col-span-2">
                  TURN Sunucusu:{' '}
                  {diagResult.webrtc.turnConfigured
                    ? diagResult.webrtc.relayFound
                      ? 'Yapılandırılmış ve Relay Aktif'
                      : 'Yapılandırılmış (ICE Relay bekleniyor)'
                    : 'Yapılandırılmamış (VITE_TURN_URL eklenerek mobil/kurumsal ağlarda güvenilirlik artırılabilir)'}
                </div>
              </div>
            )}
          </div>

          {/* Owner kick participant */}
          {isOwner && partner && (
            <div className="rounded-2xl bg-rose-950/35 border border-rose-400/30 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-rose-100">
                  Katılımcı Yönetimi: {partner.displayName}
                </p>
                <p className="text-xs text-rose-200/75">
                  Oda sahibi olarak bu kullanıcıyı odadan çıkarabilirsiniz.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onKickPartner(partner.uid)}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/40 text-xs font-bold text-rose-100 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <UserX className="w-4 h-4" />
                Çıkar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
