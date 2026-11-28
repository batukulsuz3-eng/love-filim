import { useCallback, useEffect, useState } from 'react';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AdminCommandCenter } from './components/AdminCommandCenter';
import { AnnouncementOverlay } from './components/AnnouncementOverlay';
import { BanknoteAmbientLayer } from './components/BanknoteAmbientLayer';
import { DesignerFooter } from './components/DesignerFooter';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GeminiConciergeModal } from './components/GeminiConciergeModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProfileModal } from './components/ProfileModal';
import { SupportModal } from './components/SupportModal';
import { WatchRoomView } from './components/WatchRoomView';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  configureBestAuthPersistence,
  getFriendlyFirebaseError,
  logoutFirebase,
  signInWithGoogle,
  subscribeAuth,
  testFirestoreConnection,
} from './lib/firebase';
import {
  checkActiveUserBan,
  markAnnouncementSeen,
  subscribeActiveAnnouncements,
  subscribeGlobalSystemSettings,
} from './services/adminFirestoreService';
import {
  fetchPublicSystemStatus,
  installGlobalGuardianListeners,
  reportGuardianIncident,
  reportSecurityEvent,
} from './services/guardianClient';
import {
  createWatchRoom,
  ensureUserProfiles,
  joinWatchRoom,
  RoomJoinError,
  savePrivateHistoryUpdate,
  updateUserProfileFields,
  type ActiveUserIdentity,
} from './services/roomService';
import type {
  CurrentMedia,
  GlobalAnnouncement,
  RoomHistoryEntry,
  SavedMediaEntry,
  SystemSettings,
  UserPrivateProfile,
  UserPublicProfile,
  WatchRoom,
} from './types/lovesync';
import { extractRoomCodeFromInput, generateRoomCode } from './utils/roomUtils';
import { detectBrowserEnvironment } from './utils/storageSupport';

export default function App() {
  const [authLoading, setAuthLoading] = useState(false);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);
  const [userProfile, setUserProfile] = useState<UserPublicProfile | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivateProfile | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const [activeRoom, setActiveRoom] = useState<WatchRoom | null>(null);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [themeId, setThemeId] = useState('banknote-sapphire');
  const [dataSaverMode, setDataSaverMode] = useState(false);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showConciergeModal, setShowConciergeModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);

  // iOS Safari & Cookie-Independent Session Diagnostics
  const [isMemoryOnlySession, setIsMemoryOnlySession] = useState(false);
  const [browserEnv, setBrowserEnv] = useState(() => detectBrowserEnvironment());

  // System Settings & Announcements
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);
  const [activeAnnouncements, setActiveAnnouncements] = useState<GlobalAnnouncement[]>([]);
  const [previewAnnouncement, setPreviewAnnouncement] = useState<GlobalAnnouncement | null>(null);

  // Admin Command Center State
  const [showAdminAuth, setShowAdminAuth] = useState(false);
  const [adminSession, setAdminSession] = useState<{
    sessionToken: string;
    expiresAtMs: number;
    email: string;
    uid: string;
  } | null>(null);

  const enterDemoRoom = useCallback((customRoomCode?: string) => {
    const demoUid = 'demo-local-user';
    const roomId = customRoomCode || generateRoomCode();
    setIsDemoMode(true);
    setUserProfile({
      uid: demoUid,
      displayName: 'Sen (Önizleme)',
      shortMessage: 'LOVE SYNC sinema odası 💙',
      isOnline: true,
      connectionState: 'connected',
    });
    setPrivateProfile({
      uid: demoUid,
      favorites: [],
      watchHistory: [],
      roomHistory: [],
      seenAnnouncementIds: [],
    });
    setActiveRoom({
      roomId,
      ownerId: demoUid,
      participantIds: [demoUid],
      ownerOnlyControl: false,
      currentMedia: {
        title: 'Henüz film seçilmedi',
        type: 'none',
      },
      currentTime: 0,
      isPlaying: false,
      playbackRate: 1,
      mediaType: 'none',
      volume: 85,
      themeId: 'banknote-sapphire',
      moviesWatched: 0,
      totalSecondsTogether: 0,
    });
  }, []);

  // Boot resilience: persistence cascade + global Guardian listeners + URL params + system status
  useEffect(() => {
    installGlobalGuardianListeners();

    configureBestAuthPersistence()
      .then(({ capabilities, environment }) => {
        setIsMemoryOnlySession(capabilities.isMemoryOnly);
        setBrowserEnv(environment);
      })
      .catch(() => {});

    fetchPublicSystemStatus()
      .then((status) => {
        if (status) {
          setSystemSettings(status);
        }
      })
      .catch(() => {});

    testFirestoreConnection().then((status) => {
      if (status.offline) {
        setErrorMessage(
          'Firebase sunucusuna şu anda ulaşılamıyor. İnternet bağlantınızı kontrol edin.'
        );
      }
    });

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      const code = extractRoomCodeFromInput(roomParam);
      if (code) setPendingRoomCode(code);
    }

    if (
      params.get('portal') === 'ls-command' ||
      window.location.pathname.endsWith('/ls-command')
    ) {
      setShowAdminAuth(true);
    }

    if (params.get('autostart') === '1') {
      enterDemoRoom(roomParam ? extractRoomCodeFromInput(roomParam) || undefined : undefined);
      setAuthLoading(false);
    }
  }, [enterDemoRoom]);

  // Listen to Firebase Auth state (non-blocking boot)
  useEffect(() => {
    let unsubSettings: (() => void) | null = null;
    let unsubAnnouncements: (() => void) | null = null;

    const unsub = subscribeAuth(async (user) => {
      if (unsubSettings) {
        unsubSettings();
        unsubSettings = null;
      }
      if (unsubAnnouncements) {
        unsubAnnouncements();
        unsubAnnouncements = null;
      }

      if (!user) {
        setFirebaseUid(null);
        setUserEmail(undefined);
        setActiveAnnouncements([]);
        setAuthLoading(false);
        return;
      }

      setFirebaseUid(user.uid);
      setUserEmail(user.email || undefined);
      setIsDemoMode(false);

      try {
        // Check ban status first
        const ban = await checkActiveUserBan(user.uid);
        if (ban) {
          const expiry =
            ban.type === 'temporary' && ban.expiresAtMs
              ? ` (Bitiş: ${new Date(ban.expiresAtMs).toLocaleString('tr-TR')})`
              : ' (Kalıcı)';
          setErrorMessage(`Hesabınıza erişim kısıtlandı${expiry}: ${ban.reason}`);
          reportSecurityEvent('banned_user_login_blocked', 'blocked').catch(() => {});
          await logoutFirebase().catch(() => {});
          setFirebaseUid(null);
          setUserProfile(null);
          setPrivateProfile(null);
          setAuthLoading(false);
          return;
        }

        const { publicProfile, privateProfile: priv } = await ensureUserProfiles({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Sevgili',
          photoURL: user.photoURL || undefined,
          email: user.email || undefined,
        });
        setUserProfile(publicProfile);
        setPrivateProfile(priv);
        reportSecurityEvent('auth_login', 'success').catch(() => {});

        unsubSettings = subscribeGlobalSystemSettings((settings) => {
          if (settings) setSystemSettings(settings);
        });
        unsubAnnouncements = subscribeActiveAnnouncements(user.uid, (list) => {
          setActiveAnnouncements(list);
        });
      } catch (err) {
        const friendly = getFriendlyFirebaseError(err);
        setErrorMessage(friendly);
        reportGuardianIncident('firebase-auth-profile', err, {
          severity: 'high',
          affectedFile: 'src/App.tsx',
        }).catch(() => {});
      } finally {
        setAuthLoading(false);
      }
    });

    return () => {
      unsub();
      if (unsubSettings) unsubSettings();
      if (unsubAnnouncements) unsubAnnouncements();
    };
  }, []);

  const currentIdentity: ActiveUserIdentity | null = userProfile
    ? {
        uid: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        email: privateProfile?.email,
        shortMessage: userProfile.shortMessage,
      }
    : null;

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      const diag = await configureBestAuthPersistence();
      setIsMemoryOnlySession(diag.capabilities.isMemoryOnly);
    } catch (err) {
      setErrorMessage(getFriendlyFirebaseError(err));
      reportSecurityEvent('auth_login', 'failure').catch(() => {});
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setActiveRoom(null);
    setIsDemoMode(false);
    setUserProfile(null);
    setPrivateProfile(null);
    setAdminSession(null);
    await logoutFirebase().catch(() => {});
  };

  const recordRoomVisit = async (roomId: string) => {
    if (!privateProfile || isDemoMode || !firebaseUid) return;
    const nextEntry: RoomHistoryEntry = {
      roomId,
      lastVisitedAt: Date.now(),
    };
    const nextHistory = [
      nextEntry,
      ...privateProfile.roomHistory.filter((r) => r.roomId !== roomId),
    ].slice(0, 20);
    setPrivateProfile({ ...privateProfile, roomHistory: nextHistory });
    await savePrivateHistoryUpdate(firebaseUid, { roomHistory: nextHistory }).catch(() => {});
  };

  const handleCreateRoom = async () => {
    if (!currentIdentity) return;
    setErrorMessage(null);
    if (systemSettings?.maintenanceMode && !adminSession) {
      setErrorMessage(
        systemSettings.maintenanceMessage || 'Bakım modu aktifken yeni oda oluşturulamaz.'
      );
      return;
    }
    if (systemSettings && systemSettings.allowRoomCreation === false && !adminSession) {
      setErrorMessage('Yeni oda oluşturma yönetici tarafından geçici olarak kapatıldı.');
      return;
    }
    if (isDemoMode) {
      enterDemoRoom();
      return;
    }
    try {
      const roomId = await createWatchRoom(currentIdentity);
      const created = await joinWatchRoom(roomId, currentIdentity);
      setActiveRoom(created);
      await recordRoomVisit(roomId);
    } catch (err) {
      setErrorMessage(getFriendlyFirebaseError(err));
    }
  };

  const handleJoinRoom = async (roomCode: string) => {
    if (!currentIdentity) return;
    setErrorMessage(null);
    if (systemSettings?.maintenanceMode && !adminSession) {
      setErrorMessage(
        systemSettings.maintenanceMessage || 'Bakım modu aktifken odalara katılım durduruldu.'
      );
      return;
    }
    if (isDemoMode) {
      enterDemoRoom(roomCode);
      return;
    }
    try {
      const joined = await joinWatchRoom(roomCode, currentIdentity);
      setActiveRoom(joined);
      setPendingRoomCode(null);
      await recordRoomVisit(roomCode);
    } catch (err) {
      if (err instanceof RoomJoinError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(getFriendlyFirebaseError(err));
      }
    }
  };

  const handleToggleFavorite = async (media: CurrentMedia) => {
    if (!media.url || !media.type || media.type === 'none' || !privateProfile) return;
    const exists = privateProfile.favorites.some((f) => f.url === media.url);
    const nextFavorites: SavedMediaEntry[] = exists
      ? privateProfile.favorites.filter((f) => f.url !== media.url)
      : [
          {
            id: `fav_${Date.now()}`,
            title: media.title || 'Film',
            url: media.url,
            mediaType: media.type as 'youtube' | 'html5' | 'upload',
            ...(media.videoId ? { videoId: media.videoId } : {}),
            ...(typeof media.duration === 'number' ? { duration: media.duration } : {}),
            addedAt: Date.now(),
          },
          ...privateProfile.favorites,
        ].slice(0, 50);

    setPrivateProfile({ ...privateProfile, favorites: nextFavorites });
    if (!isDemoMode && firebaseUid) {
      await savePrivateHistoryUpdate(firebaseUid, { favorites: nextFavorites }).catch(() => {});
    }
  };

  const handleRecordWatchHistory = async (media: CurrentMedia) => {
    if (!media.url || !media.type || media.type === 'none' || !privateProfile) return;
    const entry: SavedMediaEntry = {
      id: `hist_${Date.now()}`,
      title: media.title || 'Film',
      url: media.url,
      mediaType: media.type as 'youtube' | 'html5' | 'upload',
      ...(media.videoId ? { videoId: media.videoId } : {}),
      ...(typeof media.duration === 'number' ? { duration: media.duration } : {}),
      addedAt: Date.now(),
    };
    const nextHistory = [
      entry,
      ...privateProfile.watchHistory.filter((h) => h.url !== media.url),
    ].slice(0, 50);

    setPrivateProfile({ ...privateProfile, watchHistory: nextHistory });
    if (!isDemoMode && firebaseUid) {
      await savePrivateHistoryUpdate(firebaseUid, { watchHistory: nextHistory }).catch(() => {});
    }
  };

  // Pick next unread active announcement
  const seenIds = privateProfile?.seenAnnouncementIds ?? [];
  const nextQueuedAnnouncement =
    previewAnnouncement ||
    (systemSettings?.allowAnnouncements !== false
      ? activeAnnouncements.find((a) => !seenIds.includes(a.id)) || null
      : null);

  const handleDismissAnnouncement = useCallback(
    (announcementId: string) => {
      if (previewAnnouncement && previewAnnouncement.id === announcementId) {
        setPreviewAnnouncement(null);
        return;
      }
      setPrivateProfile((prev) => {
        if (!prev) return prev;
        if (prev.seenAnnouncementIds?.includes(announcementId)) return prev;
        return {
          ...prev,
          seenAnnouncementIds: [...(prev.seenAnnouncementIds || []), announcementId].slice(-100),
        };
      });
      if (firebaseUid && !isDemoMode) {
        markAnnouncementSeen(firebaseUid, seenIds, announcementId).catch(() => {});
      }
    },
    [previewAnnouncement, firebaseUid, isDemoMode, seenIds]
  );

  return (
    <ErrorBoundary>
      <div className="relative min-h-dvh flex flex-col">
        {/* Persistent Uploaded Blue Banknote Background + Animated Particles/Stars */}
        <BanknoteAmbientLayer themeId={themeId} dataSaverMode={dataSaverMode} />

        {/* Non-blocking Animated Announcement Overlay (never pauses video) */}
        <AnnouncementOverlay
          announcement={nextQueuedAnnouncement}
          onDismiss={handleDismissAnnouncement}
        />

        {activeRoom && currentIdentity ? (
          <WatchRoomView
            initialRoom={activeRoom}
            identity={currentIdentity}
            privateProfile={privateProfile}
            isDemoMode={isDemoMode}
            dataSaverMode={dataSaverMode}
            systemSettings={systemSettings}
            onToggleDataSaver={setDataSaverMode}
            onThemeChange={setThemeId}
            onToggleFavorite={handleToggleFavorite}
            onRecordWatchHistory={handleRecordWatchHistory}
            onOpenProfile={() => setShowProfileModal(true)}
            onOpenConcierge={() => setShowConciergeModal(true)}
            onExitRoom={() => {
              setActiveRoom(null);
              setThemeId('banknote-sapphire');
            }}
          />
        ) : (
          <WelcomeScreen
            isAuthenticated={Boolean(firebaseUid)}
            isDemoMode={isDemoMode}
            authLoading={authLoading}
            userProfile={userProfile}
            roomHistory={privateProfile?.roomHistory ?? []}
            pendingRoomCode={pendingRoomCode}
            errorMessage={errorMessage}
            isMemoryOnlySession={isMemoryOnlySession}
            isInAppBrowser={browserEnv.isInAppBrowser}
            isPrivatePreviewHost={browserEnv.isPrivatePreviewHost}
            maintenanceMode={Boolean(systemSettings?.maintenanceMode)}
            maintenanceMessage={systemSettings?.maintenanceMessage}
            onClearError={() => setErrorMessage(null)}
            onGoogleSignIn={handleGoogleSignIn}
            onEnterDemoPreview={() => enterDemoRoom(pendingRoomCode || undefined)}
            onSignOut={handleSignOut}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onOpenProfile={() => setShowProfileModal(true)}
            onOpenConcierge={() => setShowConciergeModal(true)}
            onOpenSupport={() => setShowSupportModal(true)}
            onOpenAdminPortal={() => setShowAdminAuth(true)}
          />
        )}

        {/* Persistent Batu Kulsuz Designer Signature Footer on ALL pages */}
        <DesignerFooter />

        <OfflineIndicator />

        {showProfileModal && userProfile && (
          <ProfileModal
            profile={userProfile}
            privateProfile={privateProfile}
            isDemoMode={isDemoMode}
            onSaveProfile={async (patch) => {
              setUserProfile({ ...userProfile, ...patch });
              if (!isDemoMode && firebaseUid) {
                await updateUserProfileFields(firebaseUid, patch);
              }
            }}
            onClose={() => setShowProfileModal(false)}
          />
        )}

        {showConciergeModal && (
          <GeminiConciergeModal onClose={() => setShowConciergeModal(false)} />
        )}

        {showSupportModal && firebaseUid && userProfile && (
          <SupportModal
            uid={firebaseUid}
            userName={userProfile.displayName}
            onClose={() => setShowSupportModal(false)}
          />
        )}

        {showAdminAuth && !adminSession && (
          <AdminAuthModal
            isAuthenticated={Boolean(firebaseUid)}
            authLoading={authLoading}
            userEmail={userEmail}
            existingSessionToken={null}
            onGoogleSignIn={handleGoogleSignIn}
            onVerified={(session) => {
              setAdminSession(session);
              setShowAdminAuth(false);
            }}
            onClose={() => setShowAdminAuth(false)}
          />
        )}

        {adminSession && (
          <AdminCommandCenter
            adminUid={adminSession.uid}
            adminEmail={adminSession.email}
            adminSessionToken={adminSession.sessionToken}
            expiresAtMs={adminSession.expiresAtMs}
            onPreviewAnnouncement={(ann) => setPreviewAnnouncement(ann)}
            onSessionExpired={() => {
              setAdminSession(null);
              setShowAdminAuth(true);
            }}
            onClose={() => setAdminSession(null)}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
