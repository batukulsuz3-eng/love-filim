import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
  type UploadTaskSnapshot,
} from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import type {
  ChatMessage,
  ConnectionState,
  CurrentMedia,
  MediaType,
  RoomEvent,
  RoomEventType,
  RoomHistoryEntry,
  RoomMediaItem,
  RoomParticipant,
  SavedMediaEntry,
  UserPrivateProfile,
  UserPublicProfile,
  WatchRoom,
} from '../types/lovesync';
import { generateRoomCode } from '../utils/roomUtils';
import { stripUndefinedDeep } from '../utils/firestoreUtils';

export interface ActiveUserIdentity {
  uid: string;
  displayName: string;
  photoURL?: string;
  email?: string;
  shortMessage?: string;
}

export async function ensureUserProfiles(identity: ActiveUserIdentity): Promise<{
  publicProfile: UserPublicProfile;
  privateProfile: UserPrivateProfile;
}> {
  const pubRef = doc(db, 'users', identity.uid);
  const privRef = doc(db, 'users', identity.uid, 'private', 'profile');

  try {
    const pubSnap = await getDoc(pubRef);
    let publicProfile: UserPublicProfile;
    if (!pubSnap.exists()) {
      publicProfile = {
        uid: identity.uid,
        displayName: identity.displayName.slice(0, 64) || 'Misafir',
        photoURL: (identity.photoURL || '').slice(0, 1024),
        shortMessage: (identity.shortMessage || 'Birlikte film izlemeye hazır').slice(0, 140),
        isOnline: true,
        connectionState: 'connected',
        totalSecondsTogether: 0,
        moviesWatchedCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(pubRef, publicProfile);
    } else {
      const existing = pubSnap.data() as UserPublicProfile;
      await updateDoc(pubRef, {
        isOnline: true,
        connectionState: 'connected',
        updatedAt: serverTimestamp(),
      });
      publicProfile = { ...existing, isOnline: true, connectionState: 'connected' };
    }

    const privSnap = await getDoc(privRef);
    let privateProfile: UserPrivateProfile;
    if (!privSnap.exists()) {
      privateProfile = {
        uid: identity.uid,
        email: (identity.email || '').slice(0, 256),
        favorites: [],
        watchHistory: [],
        roomHistory: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(privRef, privateProfile);
    } else {
      privateProfile = privSnap.data() as UserPrivateProfile;
    }

    return { publicProfile, privateProfile };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${identity.uid}`);
  }
}

export async function updateUserProfileFields(
  uid: string,
  updates: { displayName?: string; photoURL?: string; shortMessage?: string }
): Promise<void> {
  const pubRef = doc(db, 'users', uid);
  try {
    await updateDoc(pubRef, {
      ...(updates.displayName !== undefined
        ? { displayName: updates.displayName.trim().slice(0, 64) || 'Kullanıcı' }
        : {}),
      ...(updates.photoURL !== undefined ? { photoURL: updates.photoURL.trim().slice(0, 1024) } : {}),
      ...(updates.shortMessage !== undefined
        ? { shortMessage: updates.shortMessage.trim().slice(0, 140) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function savePrivateHistoryUpdate(
  uid: string,
  patch: {
    favorites?: SavedMediaEntry[];
    watchHistory?: SavedMediaEntry[];
    roomHistory?: RoomHistoryEntry[];
  }
): Promise<void> {
  const privRef = doc(db, 'users', uid, 'private', 'profile');
  try {
    await updateDoc(
      privRef,
      stripUndefinedDeep({
        ...(patch.favorites ? { favorites: patch.favorites.slice(0, 50) } : {}),
        ...(patch.watchHistory ? { watchHistory: patch.watchHistory.slice(0, 50) } : {}),
        ...(patch.roomHistory ? { roomHistory: patch.roomHistory.slice(0, 20) } : {}),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/profile`);
  }
}

export async function createWatchRoom(identity: ActiveUserIdentity): Promise<string> {
  const roomId = generateRoomCode();
  const roomRef = doc(db, 'rooms', roomId);
  const participantRef = doc(db, 'rooms', roomId, 'participants', identity.uid);

  const roomPayload: WatchRoom = {
    roomId,
    ownerId: identity.uid,
    participantIds: [identity.uid],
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
    lastUpdatedBy: identity.uid,
    lastActionId: `create-${Date.now()}`,
    lastUpdated: serverTimestamp(),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(roomRef, roomPayload);
    const participantPayload: RoomParticipant = {
      uid: identity.uid,
      displayName: identity.displayName.slice(0, 64) || 'Oda Sahibi',
      photoURL: (identity.photoURL || '').slice(0, 1024),
      shortMessage: (identity.shortMessage || 'Seni bekliyorum 💙').slice(0, 140),
      isOnline: true,
      connectionState: 'connected',
      cameraEnabled: false,
      micEnabled: false,
      speakerEnabled: true,
      isTyping: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(participantRef, participantPayload);
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }
}

export class RoomJoinError extends Error {
  code: 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'PERMISSION_DENIED';
  constructor(code: 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'PERMISSION_DENIED', message: string) {
    super(message);
    this.code = code;
  }
}

export async function joinWatchRoom(
  roomId: string,
  identity: ActiveUserIdentity
): Promise<WatchRoom> {
  const cleanId = roomId.trim().toUpperCase();
  const roomRef = doc(db, 'rooms', cleanId);

  let snap;
  try {
    snap = await getDoc(roomRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${cleanId}`);
  }

  if (!snap.exists()) {
    throw new RoomJoinError(
      'ROOM_NOT_FOUND',
      'Bu koda sahip aktif bir oda bulunamadı. Oda kodunu kontrol edip tekrar deneyin.'
    );
  }

  const roomData = snap.data() as WatchRoom;
  const alreadyMember = roomData.participantIds.includes(identity.uid);

  if (!alreadyMember && roomData.participantIds.length >= 2) {
    throw new RoomJoinError(
      'ROOM_FULL',
      'Bu oda şu anda dolu (maksimum 2 kişi katılabilir).'
    );
  }

  if (!alreadyMember) {
    try {
      await updateDoc(roomRef, {
        participantIds: [...roomData.participantIds, identity.uid],
        lastUpdated: serverTimestamp(),
        lastUpdatedBy: identity.uid,
        lastActionId: `join-${Date.now()}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanId}`);
    }
  }

  const participantRef = doc(db, 'rooms', cleanId, 'participants', identity.uid);
  try {
    const partSnap = await getDoc(participantRef);
    if (!partSnap.exists()) {
      await setDoc(participantRef, {
        uid: identity.uid,
        displayName: identity.displayName.slice(0, 64) || 'Sevgilim',
        photoURL: (identity.photoURL || '').slice(0, 1024),
        shortMessage: (identity.shortMessage || 'Odaya katıldı 💙').slice(0, 140),
        isOnline: true,
        connectionState: 'connected',
        cameraEnabled: false,
        micEnabled: false,
        speakerEnabled: true,
        isTyping: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(participantRef, {
        isOnline: true,
        connectionState: 'connected',
        displayName: identity.displayName.slice(0, 64) || 'Kullanıcı',
        photoURL: (identity.photoURL || '').slice(0, 1024),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanId}/participants/${identity.uid}`);
  }

  return roomData;
}

export async function leaveWatchRoom(room: WatchRoom, uid: string): Promise<void> {
  const partRef = doc(db, 'rooms', room.roomId, 'participants', uid);
  try {
    await updateDoc(partRef, {
      isOnline: false,
      connectionState: 'disconnected',
      cameraEnabled: false,
      micEnabled: false,
      isTyping: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if already removed
  }

  if (uid !== room.ownerId && room.participantIds.includes(uid)) {
    const roomRef = doc(db, 'rooms', room.roomId);
    try {
      await updateDoc(roomRef, {
        participantIds: room.participantIds.filter((id) => id !== uid),
        lastUpdated: serverTimestamp(),
        lastUpdatedBy: uid,
        lastActionId: `leave-${Date.now()}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomId}`);
    }
  }
}

export async function kickParticipant(room: WatchRoom, targetUid: string, ownerUid: string): Promise<void> {
  if (room.ownerId !== ownerUid || targetUid === ownerUid) return;
  const roomRef = doc(db, 'rooms', room.roomId);
  try {
    await updateDoc(roomRef, {
      participantIds: room.participantIds.filter((id) => id !== targetUid),
      lastUpdated: serverTimestamp(),
      lastUpdatedBy: ownerUid,
      lastActionId: `kick-${Date.now()}`,
    });
    await deleteDoc(doc(db, 'rooms', room.roomId, 'participants', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomId}`);
  }
}

export async function updateParticipantState(
  roomId: string,
  uid: string,
  patch: Partial<
    Pick<
      RoomParticipant,
      | 'displayName'
      | 'photoURL'
      | 'shortMessage'
      | 'isOnline'
      | 'connectionState'
      | 'cameraEnabled'
      | 'micEnabled'
      | 'speakerEnabled'
      | 'isTyping'
    >
  >
): Promise<void> {
  const partRef = doc(db, 'rooms', roomId, 'participants', uid);
  try {
    await updateDoc(
      partRef,
      stripUndefinedDeep({
        ...patch,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/participants/${uid}`);
  }
}

export async function syncRoomPlayback(
  roomId: string,
  uid: string,
  actionId: string,
  patch: {
    currentMedia?: CurrentMedia;
    currentTime?: number;
    isPlaying?: boolean;
    playbackRate?: number;
    mediaType?: MediaType;
    volume?: number;
    themeId?: string;
    moviesWatched?: number;
    totalSecondsTogether?: number;
  }
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await updateDoc(
      roomRef,
      stripUndefinedDeep({
        ...patch,
        lastUpdated: serverTimestamp(),
        lastUpdatedBy: uid,
        lastActionId: actionId,
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function updateRoomOwnerSettings(
  roomId: string,
  uid: string,
  patch: {
    ownerOnlyControl?: boolean;
    themeId?: string;
    moviesWatched?: number;
    totalSecondsTogether?: number;
  }
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await updateDoc(
      roomRef,
      stripUndefinedDeep({
        ...patch,
        lastUpdated: serverTimestamp(),
        lastUpdatedBy: uid,
        lastActionId: `settings-${Date.now()}`,
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function emitRoomEvent(
  roomId: string,
  senderId: string,
  type: RoomEventType,
  payload?: Record<string, string | number | boolean>
): Promise<void> {
  const eventId = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const eventRef = doc(db, 'rooms', roomId, 'events', eventId);
  try {
    const eventDoc: RoomEvent = {
      id: eventId,
      roomId,
      senderId,
      type,
      ...(payload ? { payload } : {}),
      createdAt: serverTimestamp(),
    };
    await setDoc(eventRef, eventDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/events/${eventId}`);
  }
}

export async function sendChatMessage(
  roomId: string,
  identity: ActiveUserIdentity,
  text: string,
  kind: 'text' | 'love' | 'reaction' = 'text'
): Promise<void> {
  const trimmed = text.trim().slice(0, 1000);
  if (!trimmed) return;
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const msgRef = doc(db, 'rooms', roomId, 'messages', msgId);
  try {
    const payload: ChatMessage = {
      id: msgId,
      roomId,
      senderId: identity.uid,
      senderName: identity.displayName.slice(0, 64) || 'Kullanıcı',
      ...(identity.photoURL ? { senderPhoto: identity.photoURL.slice(0, 1024) } : {}),
      text: trimmed,
      kind,
      readBy: [identity.uid],
      createdAt: serverTimestamp(),
    };
    await setDoc(msgRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/messages/${msgId}`);
  }
}

export async function markMessageAsRead(
  roomId: string,
  message: ChatMessage,
  uid: string
): Promise<void> {
  if (message.readBy.includes(uid) || message.readBy.length >= 2) return;
  const msgRef = doc(db, 'rooms', roomId, 'messages', message.id);
  try {
    await updateDoc(msgRef, {
      readBy: [...message.readBy, uid],
    });
  } catch {
    // Silent non-blocking read receipt
  }
}

export async function addRoomMedia(
  roomId: string,
  uid: string,
  item: {
    title: string;
    url: string;
    mediaType: Exclude<MediaType, 'none'>;
    videoId?: string;
    duration?: number;
    storagePath?: string;
    fileSize?: number;
  }
): Promise<RoomMediaItem> {
  const mediaId = `med_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mediaRef = doc(db, 'rooms', roomId, 'media', mediaId);
  const docPayload: RoomMediaItem = {
    id: mediaId,
    roomId,
    addedBy: uid,
    title: item.title.trim().slice(0, 160) || 'Video',
    url: item.url.slice(0, 2048),
    mediaType: item.mediaType,
    ...(item.videoId ? { videoId: item.videoId.slice(0, 32) } : {}),
    ...(typeof item.duration === 'number' ? { duration: item.duration } : {}),
    ...(item.storagePath ? { storagePath: item.storagePath.slice(0, 512) } : {}),
    ...(typeof item.fileSize === 'number' ? { fileSize: item.fileSize } : {}),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(mediaRef, docPayload);
    return docPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/media/${mediaId}`);
  }
}

export async function removeRoomMedia(roomId: string, mediaId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'media', mediaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/media/${mediaId}`);
  }
}

export function subscribeRoom(
  roomId: string,
  onData: (room: WatchRoom | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const roomRef = doc(db, 'rooms', roomId);
  return onSnapshot(
    roomRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as WatchRoom) : null);
    },
    (err) => {
      onError(err);
    }
  );
}

export function subscribeParticipants(
  roomId: string,
  onData: (participants: RoomParticipant[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = collection(db, 'rooms', roomId, 'participants');
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as RoomParticipant));
    },
    (err) => onError(err)
  );
}

export function subscribeMessages(
  roomId: string,
  onData: (messages: ChatMessage[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms', roomId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ChatMessage));
    },
    (err) => onError(err)
  );
}

export function subscribeRoomEvents(
  roomId: string,
  onData: (events: RoomEvent[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms', roomId, 'events'),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as RoomEvent));
    },
    (err) => onError(err)
  );
}

export function subscribeRoomMedia(
  roomId: string,
  onData: (items: RoomMediaItem[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms', roomId, 'media'),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as RoomMediaItem));
    },
    (err) => onError(err)
  );
}

export interface VideoUploadHandle {
  task: ReturnType<typeof uploadBytesResumable>;
  storagePath: string;
}

export function startResumableVideoUpload(params: {
  roomId: string;
  uid: string;
  file: File;
  onProgress: (percent: number, transferredMb: number, totalMb: number) => void;
  onError: (message: string) => void;
  onComplete: (url: string, storagePath: string) => void;
}): VideoUploadHandle {
  const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `rooms/${params.roomId}/videos/${params.uid}/${Date.now()}_${safeName}`;
  const fileRef = ref(storage, storagePath);

  const task = uploadBytesResumable(fileRef, params.file, {
    contentType: params.file.type || 'video/mp4',
  });

  task.on(
    'state_changed',
    (snapshot: UploadTaskSnapshot) => {
      const percent =
        snapshot.totalBytes > 0
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0;
      params.onProgress(
        percent,
        Number((snapshot.bytesTransferred / (1024 * 1024)).toFixed(1)),
        Number((snapshot.totalBytes / (1024 * 1024)).toFixed(1))
      );
    },
    (err) => {
      const msg = err?.message || '';
      if (msg.includes('storage/canceled')) {
        params.onError('Video yükleme kullanıcı tarafından iptal edildi.');
      } else if (msg.includes('storage/unauthorized')) {
        params.onError('Depolama yükleme izni reddedildi. Lütfen oturumunuzu kontrol edin.');
      } else {
        params.onError('Video yükleme sırasında bağlantı kesildi. Tekrar deneyebilirsiniz.');
      }
    },
    async () => {
      try {
        const downloadUrl = await getDownloadURL(task.snapshot.ref);
        params.onComplete(downloadUrl, storagePath);
      } catch {
        params.onError('Video bağlantısı alınamadı. Lütfen tekrar deneyin.');
      }
    }
  );

  return { task, storagePath };
}

export async function uploadUserAvatar(uid: string, file: File): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
  const avatarRef = ref(storage, `users/${uid}/avatars/${Date.now()}_${safeName}`);
  const task = uploadBytesResumable(avatarRef, file, {
    contentType: file.type || 'image/jpeg',
  });
  await task;
  return getDownloadURL(task.snapshot.ref);
}

export function getConnectionLabelTr(state: ConnectionState): string {
  switch (state) {
    case 'connecting':
      return 'Bağlanıyor';
    case 'connected':
      return 'Bağlandı';
    case 'weak':
      return 'Bağlantı zayıf';
    case 'reconnecting':
      return 'Yeniden bağlanıyor';
    case 'disconnected':
      return 'Bağlantı kesildi';
  }
}

export type { UploadTask };
