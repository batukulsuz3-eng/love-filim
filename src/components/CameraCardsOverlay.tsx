import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RefreshCw, Video, VideoOff, MicOff } from 'lucide-react';
import type { RoomParticipant } from '../types/lovesync';

interface CameraCardsOverlayProps {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localParticipant: RoomParticipant;
  partnerParticipant: RoomParticipant | null;
  speakerEnabled: boolean;
  callVolume: number;
  onFlipCamera: () => void;
}

export const CameraCardsOverlay: React.FC<CameraCardsOverlayProps> = ({
  localStream,
  remoteStream,
  localParticipant,
  partnerParticipant,
  speakerEnabled,
  callVolume,
  onFlipCamera,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [expandedCard, setExpandedCard] = useState<'local' | 'remote' | null>(null);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, localParticipant.cameraEnabled, expandedCard]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      remoteAudioRef.current.muted = !speakerEnabled;
      remoteAudioRef.current.volume = Math.max(0, Math.min(1, callVolume / 100));
    }
  }, [remoteStream, speakerEnabled, callVolume, partnerParticipant?.cameraEnabled, expandedCard]);

  const cardSizeClass = (which: 'local' | 'remote') =>
    expandedCard === which
      ? 'w-48 h-32 sm:w-72 sm:h-48'
      : 'w-24 h-16 sm:w-40 sm:h-28';

  const hasRemoteVideo =
    Boolean(remoteStream) &&
    Boolean(partnerParticipant?.cameraEnabled) &&
    (remoteStream?.getVideoTracks().length ?? 0) > 0;

  const hasLocalVideo =
    Boolean(localStream) &&
    localParticipant.cameraEnabled &&
    (localStream?.getVideoTracks().length ?? 0) > 0;

  return (
    <>
      {/* Dedicated audio element so voice calls stay active even when camera is off */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className="flex flex-row sm:flex-col items-end gap-2.5 pointer-events-auto">
        {/* Partner Video Card */}
        {partnerParticipant && (
          <div
            className={`relative ${cardSizeClass(
              'remote'
            )} rounded-2xl overflow-hidden bg-[#040e28]/90 border-2 border-sky-400/55 shadow-[0_0_24px_rgba(56,189,248,0.28)] transition-all duration-200`}
          >
            {hasRemoteVideo ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-center bg-gradient-to-br from-sky-950/80 to-slate-950/90">
                {partnerParticipant.photoURL ? (
                  <img
                    src={partnerParticipant.photoURL}
                    alt={partnerParticipant.displayName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover border border-sky-300/40"
                  />
                ) : (
                  <VideoOff className="w-5 h-5 text-sky-300/70" />
                )}
                <span className="text-[10px] text-sky-200/80 truncate max-w-full px-1">
                  Kamera Kapalı
                </span>
              </div>
            )}

            {/* Top status strip */}
            <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
              <span className="px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[10px] font-semibold text-white truncate max-w-[72%]">
                {partnerParticipant.displayName}
              </span>
              <button
                type="button"
                aria-label={expandedCard === 'remote' ? 'Partner görüntüsünü küçült' : 'Partner görüntüsünü büyüt'}
                onClick={() =>
                  setExpandedCard((prev) => (prev === 'remote' ? null : 'remote'))
                }
                className="w-6 h-6 rounded-lg bg-black/60 hover:bg-sky-500/40 text-white flex items-center justify-center cursor-pointer"
              >
                {expandedCard === 'remote' ? (
                  <Minimize2 className="w-3 h-3" />
                ) : (
                  <Maximize2 className="w-3 h-3" />
                )}
              </button>
            </div>

            {/* Bottom indicators */}
            <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-[10px] text-sky-200 inline-flex items-center gap-1">
                {partnerParticipant.cameraEnabled ? (
                  <Video className="w-2.5 h-2.5 text-emerald-300" />
                ) : (
                  <VideoOff className="w-2.5 h-2.5 text-slate-400" />
                )}
              </span>
              {!partnerParticipant.micEnabled && (
                <span className="px-1.5 py-0.5 rounded-md bg-rose-950/80 text-rose-200">
                  <MicOff className="w-2.5 h-2.5" />
                </span>
              )}
            </div>
          </div>
        )}

        {/* Local Video Card */}
        <div
          className={`relative ${cardSizeClass(
            'local'
          )} rounded-2xl overflow-hidden bg-[#040e28]/90 border-2 border-sky-300/45 shadow-[0_0_20px_rgba(56,189,248,0.22)] transition-all duration-200`}
        >
          {hasLocalVideo ? (
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center bg-gradient-to-br from-sky-950/75 to-slate-950/90">
              <VideoOff className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300/70" />
              <span className="text-[10px] text-sky-200/80">Kameran Kapalı</span>
            </div>
          )}

          <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
            <span className="px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-[10px] font-semibold text-sky-100">
              Ben
            </span>
            <div className="flex items-center gap-1">
              {hasLocalVideo && (
                <button
                  type="button"
                  aria-label="Ön ve arka kamerayı değiştir"
                  onClick={onFlipCamera}
                  className="w-6 h-6 rounded-lg bg-black/60 hover:bg-sky-500/40 text-white flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                aria-label={expandedCard === 'local' ? 'Kameramı küçült' : 'Kameramı büyüt'}
                onClick={() =>
                  setExpandedCard((prev) => (prev === 'local' ? null : 'local'))
                }
                className="w-6 h-6 rounded-lg bg-black/60 hover:bg-sky-500/40 text-white flex items-center justify-center cursor-pointer"
              >
                {expandedCard === 'local' ? (
                  <Minimize2 className="w-3 h-3" />
                ) : (
                  <Maximize2 className="w-3 h-3" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
