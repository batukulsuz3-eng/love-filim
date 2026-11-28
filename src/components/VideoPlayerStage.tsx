import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  Film,
  Heart,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Star,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CurrentMedia, RoomParticipant, WatchRoom } from '../types/lovesync';
import { computeDriftCorrection } from '../utils/syncEngine';
import { formatDuration } from '../utils/mediaUtils';
import { reportGuardianIncident } from '../services/guardianClient';
import { CameraCardsOverlay } from './CameraCardsOverlay';
import { RomanticOverlay, type FloatingRomanticItem } from './RomanticOverlay';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number; target: YTPlayer }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prevCallback) prevCallback();
      resolve();
    };
    const existing = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

interface VideoPlayerStageProps {
  room: WatchRoom;
  canControl: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localParticipant: RoomParticipant;
  partnerParticipant: RoomParticipant | null;
  speakerEnabled: boolean;
  callVolume: number;
  subtitleUrl: string | null;
  subtitleFontSize: 'sm' | 'md' | 'lg';
  isFavorite: boolean;
  romanticItems: FloatingRomanticItem[];
  onFlipCamera: () => void;
  onSyncPlayback: (patch: {
    isPlaying?: boolean;
    currentTime?: number;
    playbackRate?: number;
    volume?: number;
  }) => Promise<void>;
  onOpenMediaPicker: () => void;
  onOpenSubtitlePicker: () => void;
  onToggleFavorite: (media: CurrentMedia) => void;
  onSendRomantic: (kind: 'heart' | 'hug' | 'kiss') => void;
}

export const VideoPlayerStage: React.FC<VideoPlayerStageProps> = ({
  room,
  canControl,
  localStream,
  remoteStream,
  localParticipant,
  partnerParticipant,
  speakerEnabled,
  callVolume,
  subtitleUrl,
  subtitleFontSize,
  isFavorite,
  romanticItems,
  onFlipCamera,
  onSyncPlayback,
  onOpenMediaPicker,
  onOpenSubtitlePicker,
  onToggleFavorite,
  onSendRomantic,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const htmlVideoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const applyingRemoteRef = useRef(false);
  const lastAppliedRoomUpdatedRef = useRef<number>(0);

  const [localTime, setLocalTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [movieVolume, setMovieVolume] = useState(room.volume ?? 85);
  const [movieMuted, setMovieMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [needsGesturePlay, setNeedsGesturePlay] = useState(false);
  const [subtitlesOn, setSubtitlesOn] = useState(true);

  const media = room.currentMedia;
  const mediaType = room.mediaType || media?.type || 'none';
  const mediaUrl = media?.url || '';
  const ytVideoId = media?.videoId || '';

  // Track browser fullscreen state
  useEffect(() => {
    const handler = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Initialize HTML5 / HLS video source
  useEffect(() => {
    setPlayerError(null);
    if (mediaType !== 'html5' && mediaType !== 'upload') {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const video = htmlVideoRef.current;
    if (!video || !mediaUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = mediaUrl.toLowerCase().includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(mediaUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setPlayerError(
            'HLS yayını yüklenemedi. CORS erişim engeli veya geçersiz yayın adresi olabilir.'
          );
          reportGuardianIncident('video-player', `HLS fatal error: ${data.type} ${data.details}`, {
            severity: 'medium',
            affectedFile: 'src/components/VideoPlayerStage.tsx',
          }).catch(() => {});
        }
      });
    } else {
      video.src = mediaUrl;
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [mediaType, mediaUrl]);

  // Initialize YouTube IFrame Player API
  useEffect(() => {
    if (mediaType !== 'youtube' || !ytVideoId) {
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setPlayerError(null);

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }

      ytContainerRef.current.innerHTML = '';
      const mountEl = document.createElement('div');
      ytContainerRef.current.appendChild(mountEl);

      ytPlayerRef.current = new window.YT.Player(mountEl, {
        videoId: ytVideoId,
        playerVars: {
          autoplay: room.isPlaying ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            const p = e.target;
            setDuration(p.getDuration() || 0);
            p.setVolume(movieMuted ? 0 : movieVolume);
            p.setPlaybackRate(room.playbackRate || 1);
            if (room.currentTime > 1) {
              p.seekTo(room.currentTime, true);
            }
            if (room.isPlaying) {
              p.playVideo();
            }
          },
          onStateChange: (e) => {
            if (applyingRemoteRef.current || !canControl) return;
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;
            const current = e.target.getCurrentTime();
            if (e.data === YTState.PLAYING && !room.isPlaying) {
              onSyncPlayback({ isPlaying: true, currentTime: current });
            } else if (e.data === YTState.PAUSED && room.isPlaying) {
              onSyncPlayback({ isPlaying: false, currentTime: current });
            }
          },
          onError: (e) => {
            const code = e.data;
            if (code === 101 || code === 150) {
              setPlayerError(
                'Bu YouTube videosunun sahibi harici oynatmayı (embed) kısıtlamış. Başka bir video deneyebilirsiniz.'
              );
            } else if (code === 100) {
              setPlayerError('Bu YouTube videosu bulunamadı veya silinmiş.');
            } else {
              setPlayerError('YouTube videosu oynatılamadı. Bağlantıyı kontrol edin.');
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
    };
  }, [mediaType, ytVideoId]);

  // Apply remote room playback state & run periodic 2-second drift check
  useEffect(() => {
    const applyState = () => {
      const ts = room.lastUpdated as { toMillis?: () => number } | number | undefined;
      const lastUpdatedMs =
        typeof ts === 'number'
          ? ts
          : ts && typeof ts.toMillis === 'function'
          ? ts.toMillis()
          : Date.now();

      if (mediaType === 'youtube' && ytPlayerRef.current) {
        const p = ytPlayerRef.current;
        try {
          const cur = p.getCurrentTime();
          const dur = p.getDuration();
          if (dur > 0) setDuration(dur);
          setLocalTime(cur);

          const drift = computeDriftCorrection({
            localTime: cur,
            remoteTime: room.currentTime,
            isPlaying: room.isPlaying,
            lastUpdatedMs,
            nowMs: Date.now(),
            playbackRate: room.playbackRate || 1,
            driftThresholdSec: 1.8,
          });

          applyingRemoteRef.current = true;
          if (drift.shouldSeek) {
            p.seekTo(drift.expectedRemoteTime, true);
          }
          const state = p.getPlayerState();
          const YTState = window.YT?.PlayerState;
          if (YTState) {
            if (room.isPlaying && state !== YTState.PLAYING && state !== YTState.BUFFERING) {
              p.playVideo();
            } else if (!room.isPlaying && state === YTState.PLAYING) {
              p.pauseVideo();
            }
          }
          p.setPlaybackRate(room.playbackRate || 1);
          setTimeout(() => {
            applyingRemoteRef.current = false;
          }, 350);
        } catch {
          applyingRemoteRef.current = false;
        }
      } else if ((mediaType === 'html5' || mediaType === 'upload') && htmlVideoRef.current) {
        const v = htmlVideoRef.current;
        const cur = v.currentTime || 0;
        if (v.duration && Number.isFinite(v.duration)) setDuration(v.duration);
        setLocalTime(cur);

        const drift = computeDriftCorrection({
          localTime: cur,
          remoteTime: room.currentTime,
          isPlaying: room.isPlaying,
          lastUpdatedMs,
          nowMs: Date.now(),
          playbackRate: room.playbackRate || 1,
          driftThresholdSec: 1.5,
        });

        applyingRemoteRef.current = true;
        if (drift.shouldSeek && Number.isFinite(drift.expectedRemoteTime)) {
          v.currentTime = drift.expectedRemoteTime;
        }
        v.playbackRate = room.playbackRate || 1;
        if (room.isPlaying && v.paused) {
          v.play()
            .then(() => {
              setNeedsGesturePlay(false);
            })
            .catch((err) => {
              const name = err instanceof Error ? err.name : '';
              if (name === 'NotAllowedError') {
                setNeedsGesturePlay(true);
              }
            });
        } else if (!room.isPlaying && !v.paused) {
          v.pause();
          setNeedsGesturePlay(false);
        } else if (!room.isPlaying) {
          setNeedsGesturePlay(false);
        }
        setTimeout(() => {
          applyingRemoteRef.current = false;
        }, 250);
      }

      lastAppliedRoomUpdatedRef.current = lastUpdatedMs;
    };

    applyState();
    const timer = setInterval(applyState, 2000);
    return () => clearInterval(timer);
  }, [room, mediaType]);

  // Apply local movie volume
  useEffect(() => {
    const vol = movieMuted ? 0 : movieVolume;
    if (htmlVideoRef.current) {
      htmlVideoRef.current.volume = Math.max(0, Math.min(1, vol / 100));
      htmlVideoRef.current.muted = movieMuted;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(vol);
      } catch {
        // Ignore before ready
      }
    }
  }, [movieVolume, movieMuted]);

  const getCurrentPlayerTime = (): number => {
    if (mediaType === 'youtube' && ytPlayerRef.current) {
      try {
        return ytPlayerRef.current.getCurrentTime();
      } catch {
        return localTime;
      }
    }
    if (htmlVideoRef.current) {
      return htmlVideoRef.current.currentTime || 0;
    }
    return localTime;
  };

  const handleTogglePlay = async () => {
    if (!canControl || mediaType === 'none') return;
    const t = getCurrentPlayerTime();
    await onSyncPlayback({ isPlaying: !room.isPlaying, currentTime: t });
  };

  const handleSeekRelative = async (deltaSec: number) => {
    if (!canControl || mediaType === 'none') return;
    const target = Math.max(0, getCurrentPlayerTime() + deltaSec);
    setLocalTime(target);
    if (mediaType === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(target, true);
    } else if (htmlVideoRef.current) {
      htmlVideoRef.current.currentTime = target;
    }
    await onSyncPlayback({ currentTime: target });
  };

  const handleSeekBar = async (newTime: number) => {
    if (!canControl || mediaType === 'none') return;
    setLocalTime(newTime);
    if (mediaType === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(newTime, true);
    } else if (htmlVideoRef.current) {
      htmlVideoRef.current.currentTime = newTime;
    }
    await onSyncPlayback({ currentTime: newTime });
  };

  const handleToggleFullscreen = async () => {
    const el = stageRef.current;
    const videoEl = htmlVideoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (!el) return;

    if (!document.fullscreenElement) {
      if (typeof el.requestFullscreen === 'function') {
        try {
          await el.requestFullscreen();
          return;
        } catch {
          // Fall through to iOS Safari native video fullscreen
        }
      }
      if (videoEl && typeof videoEl.webkitEnterFullscreen === 'function') {
        try {
          videoEl.webkitEnterFullscreen();
        } catch {
          // Ignore if iOS blocks without active video
        }
      }
    } else {
      await document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <section
      ref={stageRef}
      aria-label="Film Oynatma Ekranı"
      className="glass-panel rounded-3xl overflow-hidden flex flex-col"
    >
      {/* Video Viewport */}
      <div
        className={`relative w-full bg-[#020715] overflow-hidden ${
          mediaType === 'none' ? 'min-h-[290px] sm:min-h-0 sm:aspect-video' : 'aspect-video'
        }`}
      >
        {mediaType === 'none' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-20 pb-5 px-5 sm:p-6 text-center space-y-3 sm:space-y-4 bg-gradient-to-b from-sky-950/35 to-[#020817]/90">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl sm:rounded-3xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shadow-[0_0_32px_rgba(56,189,248,0.25)]">
              <Film className="w-6 h-6 sm:w-8 sm:h-8" />
            </div>
            <div className="space-y-1 max-w-md">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-white">
                Birlikte İzlemeye Hazır
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                YouTube bağlantısı yapıştırın, telefonunuzdan video yükleyin veya örnek film arşivinden seçin.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenMediaPicker}
              disabled={!canControl}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {canControl ? 'Film veya Video Seç' : 'Oda Sahibi Film Seçiyor'}
            </button>
          </div>
        )}

        {mediaType === 'youtube' && (
          <div ref={ytContainerRef} className="w-full h-full" />
        )}

        {(mediaType === 'html5' || mediaType === 'upload') && (
          <video
            ref={htmlVideoRef}
            playsInline
            {...({ 'webkit-playsinline': 'true' } as Record<string, string>)}
            crossOrigin={
              subtitleUrl &&
              subtitlesOn &&
              subtitleUrl.startsWith('http')
                ? 'anonymous'
                : undefined
            }
            onTimeUpdate={(e) => setLocalTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
            onPlay={() => {
              setNeedsGesturePlay(false);
              if (!applyingRemoteRef.current && canControl && !room.isPlaying) {
                onSyncPlayback({
                  isPlaying: true,
                  currentTime: htmlVideoRef.current?.currentTime || 0,
                });
              }
            }}
            onPause={() => {
              if (!applyingRemoteRef.current && canControl && room.isPlaying) {
                onSyncPlayback({
                  isPlaying: false,
                  currentTime: htmlVideoRef.current?.currentTime || 0,
                });
              }
            }}
            onError={() => {
              setPlayerError(
                'Video açılamadı. Bağlantı CORS/DRM engelli, süresi dolmuş veya tarayıcınız bu formatı desteklemiyor olabilir.'
              );
              reportGuardianIncident('video-player', 'HTML5 video playback error event', {
                severity: 'low',
                affectedFile: 'src/components/VideoPlayerStage.tsx',
              }).catch(() => {});
            }}
            className="w-full h-full object-contain bg-black"
          >
            {subtitleUrl && subtitlesOn && (
              <track
                kind="subtitles"
                src={subtitleUrl}
                srcLang="tr"
                label="Altyazı"
                default
              />
            )}
          </video>
        )}

        {/* iOS Safari Gesture Tap-to-Play Overlay */}
        {needsGesturePlay && !playerError && (mediaType === 'html5' || mediaType === 'upload') && (
          <div className="absolute inset-0 z-25 bg-slate-950/65 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center">
            <button
              type="button"
              onClick={() => {
                const v = htmlVideoRef.current;
                if (!v) return;
                v.play()
                  .then(() => setNeedsGesturePlay(false))
                  .catch(() => {});
              }}
              className="min-h-[52px] px-6 py-3 rounded-2xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm inline-flex items-center gap-2.5 shadow-[0_0_28px_rgba(56,189,248,0.45)] cursor-pointer whitespace-nowrap"
            >
              <Play className="w-5 h-5 fill-slate-950" />
              Dokun ve Oynat (Sesli)
            </button>
            <p className="mt-2 text-[11px] text-sky-100/85">
              iOS/Safari otomatik oynatma politikası nedeniyle tek dokunuş gerekir.
            </p>
          </div>
        )}

        {/* Player Error Overlay */}
        {playerError && (
          <div className="absolute inset-0 z-30 bg-slate-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-amber-300" />
            <div className="space-y-1.5 max-w-md">
              <h3 className="font-display text-lg font-bold text-white">Video Oynatılamadı</h3>
              <p className="text-xs sm:text-sm text-slate-300">{playerError}</p>
            </div>
            <button
              type="button"
              onClick={onOpenMediaPicker}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Başka Video Seç
            </button>
          </div>
        )}

        {/* Floating WebRTC Camera Cards */}
        <div className="absolute top-2.5 right-2.5 z-20 pointer-events-none">
          <CameraCardsOverlay
            localStream={localStream}
            remoteStream={remoteStream}
            localParticipant={localParticipant}
            partnerParticipant={partnerParticipant}
            speakerEnabled={speakerEnabled}
            callVolume={callVolume}
            onFlipCamera={onFlipCamera}
          />
        </div>

        {/* Non-blocking Romantic Animations */}
        <RomanticOverlay items={romanticItems} />

        {/* Subtle subtitle font hint CSS */}
        {subtitleUrl && subtitlesOn && subtitleFontSize === 'lg' && (
          <span className="sr-only">Büyük altyazı etkin</span>
        )}
      </div>

      {/* Media Title + Timeline Scrubber + Controls */}
      <div className="p-3.5 sm:p-4 space-y-3 bg-[#040c24]/80 border-t border-sky-400/20">
        {/* Title & Metadata Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {media?.title || 'Film Seçilmedi'}
              </h2>
              {!canControl && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-200 shrink-0">
                  <Lock className="w-3 h-3" />
                  Sadece Oda Sahibi
                </span>
              )}
            </div>
            <p className="text-xs text-sky-200/75 font-mono-tabular mt-0.5">
              {formatDuration(localTime)} / {formatDuration(duration || media?.duration || 0)}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {media && mediaType !== 'none' && (
              <button
                type="button"
                aria-label={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                onClick={() => onToggleFavorite(media)}
                className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  isFavorite
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    : 'bg-sky-950/50 border-sky-400/25 text-slate-300 hover:text-white'
                }`}
              >
                <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-300' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenMediaPicker}
              disabled={!canControl}
              className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-45 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Film className="w-3.5 h-3.5 text-sky-300" />
              Film Değiştir
            </button>
          </div>
        </div>

        {/* Scrubber */}
        {mediaType !== 'none' && (
          <input
            type="range"
            aria-label="Video zaman çubuğu"
            min={0}
            max={Math.max(duration || media?.duration || 100, 1)}
            value={Math.min(localTime, Math.max(duration || media?.duration || 100, 1))}
            disabled={!canControl}
            onChange={(e) => handleSeekBar(Number(e.target.value))}
            className="w-full h-2 accent-sky-400 cursor-pointer disabled:opacity-50"
          />
        )}

        {/* Primary Playback + Romantic + Audio Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              aria-label="10 saniye geri sar"
              disabled={!canControl || mediaType === 'none'}
              onClick={() => handleSeekRelative(-10)}
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 disabled:opacity-40 border border-sky-400/25 text-sky-100 inline-flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>10s</span>
            </button>

            <button
              type="button"
              aria-label={room.isPlaying ? 'Duraklat' : 'Oynat'}
              disabled={!canControl || mediaType === 'none'}
              onClick={handleTogglePlay}
              className="min-h-[44px] min-w-[52px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer shadow-[0_0_18px_rgba(56,189,248,0.3)]"
            >
              {room.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span className="hidden sm:inline">{room.isPlaying ? 'Duraklat' : 'Oynat'}</span>
            </button>

            <button
              type="button"
              aria-label="10 saniye ileri sar"
              disabled={!canControl || mediaType === 'none'}
              onClick={() => handleSeekRelative(10)}
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 disabled:opacity-40 border border-sky-400/25 text-sky-100 inline-flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer"
            >
              <span>10s</span>
              <RotateCw className="w-4 h-4" />
            </button>

            {/* Movie Volume */}
            <div className="hidden sm:flex items-center gap-2 ml-2 px-2.5 py-1.5 rounded-xl bg-sky-950/45 border border-sky-400/20">
              <button
                type="button"
                aria-label={movieMuted ? 'Film sesini aç' : 'Film sesini kapat'}
                onClick={() => setMovieMuted((m) => !m)}
                className="text-sky-200 hover:text-white cursor-pointer"
              >
                {movieMuted || movieVolume === 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-300" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Film ses seviyesi"
                min={0}
                max={100}
                value={movieMuted ? 0 : movieVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMovieVolume(v);
                  setMovieMuted(v === 0);
                }}
                className="w-20 accent-sky-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Right side: Romantic quick triggers + Subtitles + Fullscreen */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              aria-label="Kalp gönder"
              onClick={() => onSendRomantic('heart')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Heart className="w-4 h-4 fill-sky-400/50" />
            </button>
            <button
              type="button"
              aria-label="Sarılma gönder"
              onClick={() => onSendRomantic('hug')}
              className="min-h-[44px] px-2.5 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 border border-sky-400/25 text-xs font-semibold text-sky-100 cursor-pointer"
            >
              🤗
            </button>
            <button
              type="button"
              aria-label="Öpücük gönder"
              onClick={() => onSendRomantic('kiss')}
              className="min-h-[44px] px-2.5 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 border border-sky-400/25 text-xs font-semibold text-sky-100 cursor-pointer"
            >
              😘
            </button>

            <button
              type="button"
              aria-label="Altyazı ayarları"
              onClick={() => {
                if (subtitleUrl) {
                  setSubtitlesOn((prev) => !prev);
                } else {
                  onOpenSubtitlePicker();
                }
              }}
              className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                subtitleUrl && subtitlesOn
                  ? 'bg-sky-400/25 border-sky-300/50 text-sky-100'
                  : 'bg-sky-950/60 border-sky-400/25 text-slate-300 hover:text-white'
              }`}
            >
              <Subtitles className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran sinema modu'}
              onClick={handleToggleFullscreen}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-sky-950/60 hover:bg-sky-900/70 border border-sky-400/25 text-sky-100 flex items-center justify-center cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
