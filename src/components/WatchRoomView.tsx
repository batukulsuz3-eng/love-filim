import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  Headphones,
  HeadphoneOff,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Settings,
  Share2,
  Sparkles,
  User as UserIcon,
  Video,
  VideoOff,
  Wifi,
  X,
} from 'lucide-react';
import {
  addRoomMedia,
  emitRoomEvent,
  getConnectionLabelTr,
  kickParticipant,
  leaveWatchRoom,
  markMessageAsRead,
  removeRoomMedia,
  sendChatMessage,
  subscribeMessages,
  subscribeParticipants,
  subscribeRoom,
  subscribeRoomEvents,
  subscribeRoomMedia,
  syncRoomPlayback,
  updateParticipantState,
  updateRoomOwnerSettings,
  type ActiveUserIdentity,
} from '../services/roomService';
import { CoupleWebRTCManager } from '../services/webrtcService';
import { reportGuardianIncident } from '../services/guardianClient';
import type {
  ChatMessage,
  ConnectionState,
  CurrentMedia,
  RoomEvent,
  RoomMediaItem,
  RoomParticipant,
  SystemSettings,
  UserPrivateProfile,
  WatchRoom,
} from '../types/lovesync';
import { canControlPlayback } from '../utils/syncEngine';
import { ChatPanel } from './ChatPanel';
import { ContactsInviteModal } from './ContactsInviteModal';
import { CoupleHeaderBar } from './CoupleHeaderBar';
import { InviteModal } from './InviteModal';
import { MediaSourceModal } from './MediaSourceModal';
import type { FloatingRomanticItem } from './RomanticOverlay';
import { RoomSettingsModal } from './RoomSettingsModal';
import { VideoPlayerStage } from './VideoPlayerStage';

interface WatchRoomViewProps {
  initialRoom: WatchRoom;
  identity: ActiveUserIdentity;
  privateProfile: UserPrivateProfile | null;
  isDemoMode: boolean;
  dataSaverMode: boolean;
  systemSettings?: SystemSettings | null;
  onToggleDataSaver: (val: boolean) => void;
  onThemeChange: (themeId: string) => void;
  onToggleFavorite: (media: CurrentMedia) => void;
  onRecordWatchHistory: (media: CurrentMedia) => void;
  onOpenProfile: () => void;
  onOpenConcierge: () => void;
  onExitRoom: () => void;
}

export const WatchRoomView: React.FC<WatchRoomViewProps> = ({
  initialRoom,
  identity,
  privateProfile,
  isDemoMode,
  dataSaverMode,
  systemSettings,
  onToggleDataSaver,
  onThemeChange,
  onToggleFavorite,
  onRecordWatchHistory,
  onOpenProfile,
  onOpenConcierge,
  onExitRoom,
}) => {
  const [room, setRoom] = useState<WatchRoom>(initialRoom);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [playlist, setPlaylist] = useState<RoomMediaItem[]>([]);
  const [romanticItems, setRomanticItems] = useState<FloatingRomanticItem[]>([]);
  const [togetherSeconds, setTogetherSeconds] = useState(
    initialRoom.totalSecondsTogether || 0
  );

  // Media & WebRTC Call state
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [camEnabled, setCamEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [callVolume, setCallVolume] = useState(90);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [webrtcState, setWebrtcState] = useState<ConnectionState>('connecting');
  const [roomError, setRoomError] = useState<string | null>(null);

  // Modals & UI drawers
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  // Local player preferences
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [subtitleFontSize, setSubtitleFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [videoQuality, setVideoQuality] = useState<'auto' | '1080p' | '720p' | '480p'>('auto');

  const webrtcRef = useRef<CoupleWebRTCManager | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const participantsRef = useRef<RoomParticipant[]>([]);
  const seenEventIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  const isOwner = room.ownerId === identity.uid;
  const canControl = canControlPlayback({
    userId: identity.uid,
    ownerId: room.ownerId,
    ownerOnlyControl: room.ownerOnlyControl,
  });

  const meParticipant: RoomParticipant = useMemo(() => {
    const found = participants.find((p) => p.uid === identity.uid);
    if (found) return found;
    return {
      uid: identity.uid,
      displayName: identity.displayName,
      photoURL: identity.photoURL,
      shortMessage: identity.shortMessage,
      isOnline: true,
      connectionState: 'connected',
      cameraEnabled: camEnabled,
      micEnabled,
      speakerEnabled,
      isTyping: false,
    };
  }, [participants, identity, camEnabled, micEnabled, speakerEnabled]);

  const partnerParticipant = useMemo(
    () => participants.find((p) => p.uid !== identity.uid) || null,
    [participants, identity.uid]
  );

  // Sync theme to parent ambient background
  useEffect(() => {
    if (room.themeId) {
      onThemeChange(room.themeId);
    }
  }, [room.themeId, onThemeChange]);

  // Together timer when partner is present
  useEffect(() => {
    const interval = setInterval(() => {
      if (partnerParticipant?.isOnline || isDemoMode) {
        setTogetherSeconds((s) => s + 1);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [partnerParticipant?.isOnline, isDemoMode]);

  const spawnRomanticAnimation = useCallback(
    (kind: 'heart' | 'hug' | 'kiss' | 'love_note', senderName: string, note?: string) => {
      const id = `rom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const offsetX = Math.round((Math.random() - 0.5) * 44);
      setRomanticItems((prev) => [...prev.slice(-10), { id, kind, senderName, note, offsetX }]);
      setTimeout(() => {
        setRomanticItems((prev) => prev.filter((item) => item.id !== id));
      }, 3300);
    },
    []
  );

  // Firestore real-time room listeners
  useEffect(() => {
    if (isDemoMode) {
      setParticipants([
        {
          uid: identity.uid,
          displayName: identity.displayName,
          photoURL: identity.photoURL,
          shortMessage: identity.shortMessage || 'Önizleme Modu 💙',
          isOnline: true,
          connectionState: 'connected',
          cameraEnabled: camEnabled,
          micEnabled,
          speakerEnabled,
          isTyping: false,
        },
      ]);
      setWebrtcState('connected');
      return;
    }

    const unsubRoom = subscribeRoom(
      room.roomId,
      (updated) => {
        if (!updated) {
          setRoomError('Bu oda oda sahibi tarafından kapatıldı.');
          return;
        }
        if (!updated.participantIds.includes(identity.uid)) {
          setRoomError('Odadan çıkarıldınız veya erişim süreniz sona erdi.');
          return;
        }
        setRoom(updated);
      },
      () => {
        setRoomError('Oda senkronizasyon bağlantısı kesildi. Yeniden bağlanılıyor...');
      }
    );

    const unsubParts = subscribeParticipants(
      room.roomId,
      (list) => setParticipants(list),
      () => {}
    );

    const unsubMsgs = subscribeMessages(
      room.roomId,
      (msgs) => setMessages(msgs),
      () => {}
    );

    const unsubMedia = subscribeRoomMedia(
      room.roomId,
      (items) => setPlaylist(items),
      () => {}
    );

    const unsubEvents = subscribeRoomEvents(
      room.roomId,
      (events: RoomEvent[]) => {
        for (const evt of events) {
          if (seenEventIdsRef.current.has(evt.id)) continue;
          seenEventIdsRef.current.add(evt.id);
          if (seenEventIdsRef.current.size > 200) {
            const first = seenEventIdsRef.current.values().next().value;
            if (first) seenEventIdsRef.current.delete(first);
          }
          if (evt.type === 'heart' || evt.type === 'hug' || evt.type === 'kiss' || evt.type === 'love_note') {
            const sender =
              (evt.payload?.senderName as string) ||
              participantsRef.current.find((p) => p.uid === evt.senderId)?.displayName ||
              'Sevgilin';
            spawnRomanticAnimation(evt.type, sender, evt.payload?.note as string | undefined);
          }
        }
      },
      () => {}
    );

    return () => {
      unsubRoom();
      unsubParts();
      unsubMsgs();
      unsubMedia();
      unsubEvents();
    };
  }, [room.roomId, identity.uid, isDemoMode]);

  // WebRTC Peer Connection Lifecycle when partner joins
  useEffect(() => {
    if (isDemoMode || !partnerParticipant) {
      if (webrtcRef.current) {
        webrtcRef.current.destroy();
        webrtcRef.current = null;
      }
      setWebrtcState(partnerParticipant ? 'connected' : 'connecting');
      return;
    }

    const manager = new CoupleWebRTCManager(
      room.roomId,
      identity.uid,
      partnerParticipant.uid,
      {
        onRemoteStream: (stream) => setRemoteStream(stream),
        onConnectionStateChange: (state) => {
          setWebrtcState(state);
          updateParticipantState(room.roomId, identity.uid, {
            connectionState: state,
          }).catch(() => {});
        },
        onError: (msg) => {
          setRoomError(msg);
          reportGuardianIncident('webrtc', msg, {
            severity: 'medium',
            affectedFile: 'src/services/webrtcService.ts',
          }).catch(() => {});
        },
      }
    );

    webrtcRef.current = manager;
    manager.start();

    if (localStreamRef.current) {
      manager.attachLocalStream(localStreamRef.current).catch(() => {});
    }

    return () => {
      manager.destroy();
      webrtcRef.current = null;
    };
  }, [room.roomId, identity.uid, partnerParticipant?.uid, isDemoMode]);

  // Cleanup local camera/mic tracks on unmount
  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
    };
  }, []);

  const ensureMediaTracks = async (wantVideo: boolean, wantAudio: boolean, mode = facingMode) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tarayıcınız kamera/mikrofon erişimini desteklemiyor.');
    }

    const current = localStreamRef.current;
    let stream = current || new MediaStream();

    if (wantVideo && stream.getVideoTracks().length === 0) {
      try {
        const videoOnly = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 640 }, height: { ideal: 480 } },
        });
        videoOnly.getVideoTracks().forEach((t) => stream.addTrack(t));
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw new Error('Kamera izni reddedildi. Tarayıcı adres çubuğundan kamera izni verebilirsiniz.');
        }
        throw new Error('Kamera cihazına erişilemedi veya başka bir uygulama kullanıyor.');
      }
    }

    if (wantAudio && stream.getAudioTracks().length === 0) {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        audioOnly.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw new Error('Mikrofon izni reddedildi. Sesli konuşma için mikrofon izni verin.');
        }
        throw new Error('Mikrofon cihazına erişilemedi.');
      }
    }

    localStreamRef.current = stream;
    setLocalStream(new MediaStream(stream.getTracks()));
    if (webrtcRef.current) {
      await webrtcRef.current.attachLocalStream(stream);
    }
    return stream;
  };

  const handleToggleCamera = async () => {
    setRoomError(null);
    if (systemSettings && systemSettings.allowCamera === false && !camEnabled) {
      setRoomError('Kamera özelliği sistem yöneticisi tarafından geçici olarak devre dışı bırakıldı.');
      return;
    }
    const next = !camEnabled;
    if (next) {
      try {
        const stream = await ensureMediaTracks(true, micEnabled);
        stream.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });
        setCamEnabled(true);
        if (!isDemoMode) {
          await updateParticipantState(room.roomId, identity.uid, { cameraEnabled: true });
        }
      } catch (err) {
        setRoomError(err instanceof Error ? err.message : 'Kamera açılamadı.');
      }
    } else {
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      setCamEnabled(false);
      if (!isDemoMode) {
        await updateParticipantState(room.roomId, identity.uid, { cameraEnabled: false });
      }
    }
  };

  const handleFlipCamera = async () => {
    if (!camEnabled || !navigator.mediaDevices?.getUserMedia) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    try {
      const fresh = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
      });
      const newTrack = fresh.getVideoTracks()[0];
      if (!newTrack) return;
      const stream = localStreamRef.current;
      if (stream) {
        stream.getVideoTracks().forEach((old) => {
          old.stop();
          stream.removeTrack(old);
        });
        stream.addTrack(newTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
      }
      if (webrtcRef.current) {
        await webrtcRef.current.replaceVideoTrack(newTrack);
      }
    } catch {
      setRoomError('Ön / arka kamera değiştirilemedi.');
    }
  };

  const handleToggleMic = async () => {
    setRoomError(null);
    if (systemSettings && systemSettings.allowMic === false && !micEnabled) {
      setRoomError('Mikrofon özelliği sistem yöneticisi tarafından geçici olarak devre dışı bırakıldı.');
      return;
    }
    const next = !micEnabled;
    if (next) {
      try {
        const stream = await ensureMediaTracks(camEnabled, true);
        stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        setMicEnabled(true);
        if (!isDemoMode) {
          await updateParticipantState(room.roomId, identity.uid, { micEnabled: true });
        }
      } catch (err) {
        setRoomError(err instanceof Error ? err.message : 'Mikrofon açılamadı.');
      }
    } else {
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      setMicEnabled(false);
      if (!isDemoMode) {
        await updateParticipantState(room.roomId, identity.uid, { micEnabled: false });
      }
    }
  };

  const handleToggleSpeaker = async () => {
    const next = !speakerEnabled;
    setSpeakerEnabled(next);
    if (!isDemoMode) {
      await updateParticipantState(room.roomId, identity.uid, { speakerEnabled: next });
    }
  };

  const handleSyncPlayback = async (patch: {
    isPlaying?: boolean;
    currentTime?: number;
    playbackRate?: number;
    volume?: number;
  }) => {
    if (!canControl) return;
    const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setRoom((prev) => ({
      ...prev,
      ...patch,
      lastActionId: actionId,
      lastUpdatedBy: identity.uid,
    }));
    if (!isDemoMode) {
      await syncRoomPlayback(room.roomId, identity.uid, actionId, patch);
    }
  };

  const handleSelectMedia = async (media: CurrentMedia, addToList = true) => {
    if (!canControl) return;
    const nextCount = (room.moviesWatched || 0) + 1;
    const actionId = `media_${Date.now()}`;
    setRoom((prev) => ({
      ...prev,
      currentMedia: media,
      mediaType: media.type || 'none',
      currentTime: 0,
      isPlaying: true,
      moviesWatched: nextCount,
      lastActionId: actionId,
    }));
    onRecordWatchHistory(media);

    if (isDemoMode) {
      if (addToList && media.url && media.type && media.type !== 'none') {
        setPlaylist((prev) => [
          {
            id: `demo_${Date.now()}`,
            roomId: room.roomId,
            addedBy: identity.uid,
            title: media.title || 'Film',
            url: media.url!,
            mediaType: media.type as Exclude<CurrentMedia['type'], 'none' | undefined>,
            videoId: media.videoId,
          },
          ...prev,
        ]);
      }
      return;
    }

    await syncRoomPlayback(room.roomId, identity.uid, actionId, {
      currentMedia: media,
      mediaType: media.type || 'none',
      currentTime: 0,
      isPlaying: true,
      moviesWatched: nextCount,
    });
    if (addToList && media.url && media.type && media.type !== 'none') {
      await addRoomMedia(room.roomId, identity.uid, {
        title: media.title || 'Video',
        url: media.url,
        mediaType: media.type as 'youtube' | 'html5' | 'upload',
        videoId: media.videoId,
        duration: media.duration,
      });
    }
  };

  const handleSendMessage = async (text: string, kind: 'text' | 'love' = 'text') => {
    if (kind === 'love') {
      spawnRomanticAnimation('love_note', identity.displayName, text);
      if (!isDemoMode) {
        emitRoomEvent(room.roomId, identity.uid, 'love_note', {
          senderName: identity.displayName,
          note: text,
        }).catch(() => {});
      }
    }

    if (isDemoMode) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg_${Date.now()}`,
          roomId: room.roomId,
          senderId: identity.uid,
          senderName: identity.displayName,
          senderPhoto: identity.photoURL,
          text,
          kind,
          readBy: [identity.uid],
          localTimestampMs: Date.now(),
        },
      ]);
      return;
    }

    await sendChatMessage(room.roomId, identity, text, kind);
  };

  const handleSendRomantic = async (kind: 'heart' | 'hug' | 'kiss') => {
    spawnRomanticAnimation(kind, identity.displayName);
    if (!isDemoMode) {
      await emitRoomEvent(room.roomId, identity.uid, kind, {
        senderName: identity.displayName,
      });
    }
  };

  const handleTypingChange = (isTyping: boolean) => {
    if (isDemoMode) return;
    updateParticipantState(room.roomId, identity.uid, { isTyping }).catch(() => {});
  };

  const handleMarkRead = useCallback(
    (unread: ChatMessage[]) => {
      if (isDemoMode) return;
      for (const m of unread) {
        markMessageAsRead(room.roomId, m, identity.uid).catch(() => {});
      }
    },
    [room.roomId, identity.uid, isDemoMode]
  );

  const handleExit = async () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (!isDemoMode) {
      await leaveWatchRoom(room, identity.uid).catch(() => {});
    }
    onExitRoom();
  };

  const isCurrentFavorite = Boolean(
    room.currentMedia?.url &&
      privateProfile?.favorites.some((f) => f.url === room.currentMedia?.url)
  );

  return (
    <div className="relative z-10 min-h-dvh flex flex-col">
      {/* Top Cinema Navigation Bar */}
      <header className="w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="font-display text-base sm:text-lg font-extrabold tracking-wider text-white whitespace-nowrap">
            LOVE SYNC
          </span>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(room.roomId);
              setCopiedCode(true);
              setTimeout(() => setCopiedCode(false), 1800);
            }}
            className="min-h-[38px] px-3 rounded-xl glass-panel-soft hover:border-sky-300/45 text-xs font-mono-tabular text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>{room.roomId}</span>
            <Copy className="w-3.5 h-3.5 text-sky-300" />
            {copiedCode && <span className="text-emerald-300 font-sans">Kopyalandı</span>}
          </button>

          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-sky-200/85">
            <Wifi className="w-3.5 h-3.5 text-sky-300" />
            <span>{getConnectionLabelTr(webrtcState)}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="min-h-[40px] px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Odayı Paylaş</span>
          </button>

          <button
            type="button"
            aria-label="Film ve Buluşma Asistanı"
            onClick={onOpenConcierge}
            className="min-h-[40px] px-3 rounded-xl glass-panel-soft hover:border-sky-300/45 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden md:inline">Asistan</span>
          </button>

          <button
            type="button"
            aria-label="Profil"
            onClick={onOpenProfile}
            className="min-h-[40px] min-w-[40px] rounded-xl glass-panel-soft hover:border-sky-300/45 text-sky-100 flex items-center justify-center cursor-pointer"
          >
            <UserIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label="Oda Ayarları"
            onClick={() => setShowSettingsModal(true)}
            className="min-h-[40px] min-w-[40px] rounded-xl glass-panel-soft hover:border-sky-300/45 text-sky-100 flex items-center justify-center cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleExit}
            className="min-h-[40px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-xs font-semibold text-rose-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Çıkış</span>
          </button>
        </div>
      </header>

      {/* Main Cinema Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-2 space-y-3.5">
        {roomError && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-950/75 border border-rose-400/45 px-4 py-3 text-xs sm:text-sm text-rose-100 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
              <span>{roomError}</span>
            </div>
            <button
              type="button"
              aria-label="Uyarıyı kapat"
              onClick={() => setRoomError(null)}
              className="text-rose-200 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Couple Bar */}
        <CoupleHeaderBar
          me={meParticipant}
          partner={partnerParticipant}
          togetherSeconds={togetherSeconds}
          moviesWatched={room.moviesWatched || 0}
          isSynced={Boolean(partnerParticipant) || isDemoMode}
          onInvitePartner={() => setShowInviteModal(true)}
        />

        {/* Cinema Split: Player + Call Controls + Chat */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 items-stretch">
          <div className="space-y-3 min-w-0">
            <VideoPlayerStage
              room={room}
              canControl={canControl}
              localStream={localStream}
              remoteStream={remoteStream}
              localParticipant={meParticipant}
              partnerParticipant={partnerParticipant}
              speakerEnabled={speakerEnabled}
              callVolume={callVolume}
              subtitleUrl={subtitleUrl}
              subtitleFontSize={subtitleFontSize}
              isFavorite={isCurrentFavorite}
              romanticItems={romanticItems}
              onFlipCamera={handleFlipCamera}
              onSyncPlayback={handleSyncPlayback}
              onOpenMediaPicker={() => setShowMediaModal(true)}
              onOpenSubtitlePicker={() => setShowSettingsModal(true)}
              onToggleFavorite={onToggleFavorite}
              onSendRomantic={handleSendRomantic}
            />

            {/* Voice & Camera Call Control Dock */}
            <section
              aria-label="Kamera ve Sesli Görüşme Kontrolleri"
              className="glass-panel rounded-2xl p-3 sm:px-5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleCamera}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    camEnabled
                      ? 'bg-sky-400 text-slate-950 border-sky-300 font-bold'
                      : 'bg-sky-950/60 hover:bg-sky-900/70 border-sky-400/30 text-sky-100'
                  }`}
                >
                  {camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span>{camEnabled ? 'Kamerayı Kapat' : 'Kamerayı Aç'}</span>
                </button>

                {camEnabled && (
                  <button
                    type="button"
                    aria-label="Kamera Değiştir"
                    onClick={handleFlipCamera}
                    className="min-h-[44px] px-3 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 border border-sky-400/30 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
                    <span className="hidden sm:inline">Kamera Değiştir</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleMic}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    micEnabled
                      ? 'bg-sky-400 text-slate-950 border-sky-300 font-bold'
                      : 'bg-sky-950/60 hover:bg-sky-900/70 border-sky-400/30 text-sky-100'
                  }`}
                >
                  {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{micEnabled ? 'Mikrofonu Kapat' : 'Mikrofonu Aç'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleSpeaker}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    speakerEnabled
                      ? 'bg-sky-500/20 border-sky-400/40 text-sky-100'
                      : 'bg-rose-500/20 border-rose-400/40 text-rose-100'
                  }`}
                >
                  {speakerEnabled ? (
                    <Headphones className="w-4 h-4 text-sky-300" />
                  ) : (
                    <HeadphoneOff className="w-4 h-4 text-rose-300" />
                  )}
                  <span>{speakerEnabled ? 'Hoparlör Açık' : 'Hoparlör Kapalı'}</span>
                </button>
              </div>

              {/* Independent Call Volume Slider */}
              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="call-volume-slider"
                  className="text-xs text-sky-200/90 whitespace-nowrap"
                >
                  Görüşme Sesi
                </label>
                <input
                  id="call-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={speakerEnabled ? callVolume : 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setCallVolume(v);
                    if (v > 0 && !speakerEnabled) setSpeakerEnabled(true);
                  }}
                  className="w-24 sm:w-28 accent-sky-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setMobileChatOpen((prev) => !prev)}
                  className="lg:hidden min-h-[42px] px-3 rounded-xl bg-sky-500/20 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  Sohbet
                </button>
              </div>
            </section>
          </div>

          {/* Chat Column */}
          <div className={`${mobileChatOpen ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'} min-h-0`}>
            <ChatPanel
              messages={messages}
              currentUid={identity.uid}
              partner={partnerParticipant}
              onSendMessage={handleSendMessage}
              onTypingChange={handleTypingChange}
              onMarkVisibleRead={handleMarkRead}
            />
          </div>
        </div>
      </main>

      {/* Modals */}
      {showInviteModal && (
        <InviteModal
          roomId={room.roomId}
          onOpenContacts={() => setShowContactsModal(true)}
          onClose={() => setShowInviteModal(false)}
        />
      )}

      {showContactsModal && (
        <ContactsInviteModal
          roomId={room.roomId}
          onClose={() => setShowContactsModal(false)}
        />
      )}

      {showMediaModal && (
        <MediaSourceModal
          roomId={room.roomId}
          userId={identity.uid}
          isDemoMode={isDemoMode}
          playlist={playlist}
          favorites={privateProfile?.favorites ?? []}
          onSelectMedia={handleSelectMedia}
          onRemovePlaylistItem={async (id) => {
            if (isDemoMode) {
              setPlaylist((prev) => prev.filter((item) => item.id !== id));
              return;
            }
            await removeRoomMedia(room.roomId, id);
          }}
          onClose={() => setShowMediaModal(false)}
        />
      )}

      {showSettingsModal && (
        <RoomSettingsModal
          room={room}
          isOwner={isOwner}
          partner={partnerParticipant}
          dataSaverMode={dataSaverMode}
          subtitleUrl={subtitleUrl}
          subtitleFontSize={subtitleFontSize}
          videoQuality={videoQuality}
          onToggleOwnerOnly={async (val) => {
            setRoom((prev) => ({ ...prev, ownerOnlyControl: val }));
            if (!isDemoMode) {
              await updateRoomOwnerSettings(room.roomId, identity.uid, {
                ownerOnlyControl: val,
              });
            }
          }}
          onSelectTheme={async (themeId) => {
            setRoom((prev) => ({ ...prev, themeId }));
            onThemeChange(themeId);
            if (!isDemoMode) {
              await updateRoomOwnerSettings(room.roomId, identity.uid, { themeId });
            }
          }}
          onToggleDataSaver={onToggleDataSaver}
          onSetVideoQuality={setVideoQuality}
          onSetSubtitle={(url, size) => {
            setSubtitleUrl(url);
            setSubtitleFontSize(size);
          }}
          onKickPartner={async (uid) => {
            if (!isDemoMode) {
              await kickParticipant(room, uid, identity.uid);
            }
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </div>
  );
};
