import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AdminAuditLog,
  GlobalAnnouncement,
  GuardianIncident,
  RoomParticipant,
  SecurityAuditLog,
  SupportReply,
  SupportTicket,
  SystemSettings,
  UserBanRecord,
  UserPublicProfile,
  WatchRoom,
} from '../types/lovesync';
import { stripUndefinedDeep } from '../utils/firestoreUtils';
import type { ServerIncidentDTO } from './guardianClient';

function toMillis(ts: unknown): number {
  if (typeof ts === 'number') return ts;
  if (ts && typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

// ---------------------------------------------------------------------------
// User Ban, System Settings & Scheduled Announcements
// ---------------------------------------------------------------------------
export async function checkActiveUserBan(uid: string): Promise<UserBanRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'bannedUsers', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as UserBanRecord;
    if (!data.active) return null;
    if (data.type === 'temporary' && data.expiresAtMs && data.expiresAtMs < Date.now()) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function subscribeGlobalSystemSettings(
  onData: (settings: SystemSettings | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'systemSettings', 'global'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as SystemSettings) : null);
    },
    () => {
      onData(null);
    }
  );
}

export function subscribeActiveAnnouncements(
  uid: string,
  onData: (announcements: GlobalAnnouncement[]) => void
): Unsubscribe {
  let allList: GlobalAnnouncement[] = [];
  let targetedList: GlobalAnnouncement[] = [];

  const emitMerged = () => {
    const now = Date.now();
    const map = new Map<string, GlobalAnnouncement>();
    for (const item of [...allList, ...targetedList]) {
      if (item.active && item.scheduledAtMs <= now) {
        map.set(item.id, item);
      }
    }
    const merged = Array.from(map.values()).sort(
      (a, b) => a.scheduledAtMs - b.scheduledAtMs
    );
    onData(merged);
  };

  const qAll = query(
    collection(db, 'announcements'),
    where('targetType', '==', 'all'),
    limit(20)
  );
  const qTarget = query(
    collection(db, 'announcements'),
    where('targetUids', 'array-contains', uid),
    limit(20)
  );

  const unsub1 = onSnapshot(
    qAll,
    (snap) => {
      allList = snap.docs.map((d) => d.data() as GlobalAnnouncement);
      emitMerged();
    },
    () => {}
  );

  const unsub2 = onSnapshot(
    qTarget,
    (snap) => {
      targetedList = snap.docs.map((d) => d.data() as GlobalAnnouncement);
      emitMerged();
    },
    () => {}
  );

  return () => {
    unsub1();
    unsub2();
  };
}

export async function markAnnouncementSeen(
  uid: string,
  currentSeenIds: string[],
  announcementId: string
): Promise<void> {
  if (currentSeenIds.includes(announcementId)) return;
  const next = [...currentSeenIds, announcementId].slice(-100);
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'profile'), {
      seenAnnouncementIds: next,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

// ---------------------------------------------------------------------------
// Support Tickets & Real-Time Admin-User Messaging
// ---------------------------------------------------------------------------
export async function createSupportTicket(params: {
  userId: string;
  userName: string;
  subject: string;
  firstMessage: string;
  createdByRole: 'user' | 'admin';
  senderId: string;
  senderName: string;
}): Promise<string> {
  const ticketId = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const replyId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const ticketRef = doc(db, 'supportTickets', ticketId);
  const replyRef = doc(db, 'supportTickets', ticketId, 'replies', replyId);

  const cleanSubject = params.subject.trim().slice(0, 160) || 'Destek Talebi';
  const cleanMsg = params.firstMessage.trim().slice(0, 1000);

  try {
    await setDoc(ticketRef, {
      id: ticketId,
      userId: params.userId,
      userName: params.userName.slice(0, 64) || 'Kullanıcı',
      subject: cleanSubject,
      status: params.createdByRole === 'admin' ? 'replied' : 'open',
      lastMessage: cleanMsg,
      createdByRole: params.createdByRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(replyRef, {
      id: replyId,
      ticketId,
      ticketOwnerId: params.userId,
      senderId: params.senderId,
      senderName: params.senderName.slice(0, 64) || 'Kullanıcı',
      senderRole: params.createdByRole,
      text: cleanMsg,
      createdAt: serverTimestamp(),
    });

    return ticketId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `supportTickets/${ticketId}`);
  }
}

export async function replySupportTicket(params: {
  ticketId: string;
  ticketOwnerId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin';
  text: string;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return;
  const replyId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'supportTickets', params.ticketId, 'replies', replyId), {
      id: replyId,
      ticketId: params.ticketId,
      ticketOwnerId: params.ticketOwnerId,
      senderId: params.senderId,
      senderName: params.senderName.slice(0, 64) || 'Kullanıcı',
      senderRole: params.senderRole,
      text: cleanText,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'supportTickets', params.ticketId), {
      status: params.senderRole === 'admin' ? 'replied' : 'open',
      lastMessage: cleanText.slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `supportTickets/${params.ticketId}/replies/${replyId}`
    );
  }
}

export async function updateSupportTicketStatus(
  ticketId: string,
  status: 'open' | 'replied' | 'resolved'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
  }
}

export function subscribeUserTickets(
  uid: string,
  onData: (tickets: SupportTicket[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'supportTickets'),
    where('userId', '==', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SupportTicket)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(list);
    },
    () => {}
  );
}

export function subscribeAllTickets(
  onData: (tickets: SupportTicket[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'supportTickets'),
    orderBy('updatedAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SupportTicket));
    },
    () => {}
  );
}

export function subscribeTicketReplies(
  ticketId: string,
  ticketOwnerId: string,
  isAdminMode: boolean,
  onData: (replies: SupportReply[]) => void
): Unsubscribe {
  const base = collection(db, 'supportTickets', ticketId, 'replies');
  const q = isAdminMode
    ? query(base, limit(100))
    : query(base, where('ticketOwnerId', '==', ticketOwnerId), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SupportReply)
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(list);
    },
    () => {}
  );
}

// ---------------------------------------------------------------------------
// Admin Audit Trail (Immutable)
// ---------------------------------------------------------------------------
export async function writeAdminAuditLog(params: {
  adminUid: string;
  adminEmail: string;
  actionType: string;
  targetId?: string;
  outcome?: 'success' | 'failure';
  details: string;
}): Promise<void> {
  const logId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(
      doc(db, 'adminAuditLogs', logId),
      stripUndefinedDeep({
        id: logId,
        adminUid: params.adminUid,
        adminEmail: params.adminEmail.slice(0, 256),
        actionType: params.actionType.slice(0, 64),
        ...(params.targetId ? { targetId: params.targetId.slice(0, 128) } : {}),
        outcome: params.outcome || 'success',
        details: params.details.slice(0, 600) || 'İşlem tamamlandı',
        createdAt: serverTimestamp(),
      })
    );
  } catch {
    // Do not block primary flow if audit log write fails
  }
}

export async function listAdminAuditLogs(): Promise<AdminAuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as AdminAuditLog);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Admin Users, Rooms (Metadata Only), Bans, Announcements & Settings
// ---------------------------------------------------------------------------
export async function listAllUsers(): Promise<UserPublicProfile[]> {
  const snap = await getDocs(query(collection(db, 'users'), limit(200)));
  return snap.docs
    .map((d) => d.data() as UserPublicProfile)
    .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
}

export async function listAllBans(): Promise<UserBanRecord[]> {
  const snap = await getDocs(query(collection(db, 'bannedUsers'), limit(200)));
  return snap.docs.map((d) => d.data() as UserBanRecord);
}

export async function listAllRoomsWithMetadata(): Promise<
  Array<{ room: WatchRoom; participants: RoomParticipant[] }>
> {
  const snap = await getDocs(query(collection(db, 'rooms'), limit(150)));
  const rooms = snap.docs
    .map((d) => d.data() as WatchRoom)
    .sort((a, b) => toMillis(b.lastUpdated) - toMillis(a.lastUpdated));

  const enriched = await Promise.all(
    rooms.map(async (room) => {
      try {
        // Strictly reads participant connection metadata only — never messages, media, or signals
        const partSnap = await getDocs(
          collection(db, 'rooms', room.roomId, 'participants')
        );
        return {
          room,
          participants: partSnap.docs.map((d) => d.data() as RoomParticipant),
        };
      } catch {
        return { room, participants: [] };
      }
    })
  );
  return enriched;
}

export async function setUserBanStatus(params: {
  adminUid: string;
  adminEmail: string;
  targetUid: string;
  ban: boolean;
  type?: 'temporary' | 'permanent';
  durationHours?: number;
  reason?: string;
}): Promise<void> {
  const banRef = doc(db, 'bannedUsers', params.targetUid);
  const userRef = doc(db, 'users', params.targetUid);

  if (params.ban) {
    const isTemp = params.type === 'temporary';
    const expiresAtMs = isTemp
      ? Date.now() + Math.max(1, params.durationHours || 24) * 60 * 60 * 1000
      : undefined;

    await setDoc(
      banRef,
      stripUndefinedDeep({
        uid: params.targetUid,
        reason: (params.reason || 'Yönetici tarafından erişim kısıtlandı').slice(0, 500),
        type: isTemp ? 'temporary' : 'permanent',
        active: true,
        ...(expiresAtMs ? { expiresAtMs } : {}),
        bannedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await updateDoc(userRef, {
      accountStatus: isTemp ? 'suspended' : 'banned',
      isOnline: false,
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    await writeAdminAuditLog({
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
      actionType: isTemp ? 'user_temp_ban' : 'user_perm_ban',
      targetId: params.targetUid,
      details: `Kullanıcı kısıtlandı: ${params.reason || 'Belirtilmedi'}`,
    });
  } else {
    await deleteDoc(banRef).catch(() => {});
    await updateDoc(userRef, {
      accountStatus: 'active',
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    await writeAdminAuditLog({
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
      actionType: 'user_unban',
      targetId: params.targetUid,
      details: 'Kullanıcı yasağı kaldırıldı.',
    });
  }
}

export async function deleteUserRecords(params: {
  adminUid: string;
  adminEmail: string;
  targetUid: string;
}): Promise<void> {
  await deleteDoc(doc(db, 'users', params.targetUid, 'private', 'profile')).catch(() => {});
  await deleteDoc(doc(db, 'bannedUsers', params.targetUid)).catch(() => {});
  await deleteDoc(doc(db, 'users', params.targetUid));

  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'user_delete',
    targetId: params.targetUid,
    details: 'Kullanıcı profil kayıtları yönetici tarafından silindi.',
  });
}

export async function adminKickUserFromRoom(params: {
  adminUid: string;
  adminEmail: string;
  room: WatchRoom;
  targetUid: string;
}): Promise<void> {
  const nextIds = params.room.participantIds.filter((id) => id !== params.targetUid);
  if (nextIds.length === 0) {
    await adminCloseRoom({
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
      roomId: params.room.roomId,
    });
    return;
  }
  await updateDoc(doc(db, 'rooms', params.room.roomId), {
    participantIds: nextIds,
    lastUpdated: serverTimestamp(),
    lastUpdatedBy: params.adminUid,
    lastActionId: `admin-kick-${Date.now()}`,
  });
  await deleteDoc(doc(db, 'rooms', params.room.roomId, 'participants', params.targetUid)).catch(
    () => {}
  );
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'room_kick_user',
    targetId: `${params.room.roomId}:${params.targetUid}`,
    details: `${params.targetUid} kullanıcısı ${params.room.roomId} odasından çıkarıldı.`,
  });
}

export async function adminSetRoomLocked(params: {
  adminUid: string;
  adminEmail: string;
  roomId: string;
  locked: boolean;
}): Promise<void> {
  await updateDoc(doc(db, 'rooms', params.roomId), {
    locked: params.locked,
    lastUpdated: serverTimestamp(),
    lastUpdatedBy: params.adminUid,
    lastActionId: `admin-lock-${Date.now()}`,
  });
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: params.locked ? 'room_lock' : 'room_unlock',
    targetId: params.roomId,
    details: `Oda ${params.locked ? 'kilitlendi' : 'kilidi açıldı'}.`,
  });
}

export async function adminCloseRoom(params: {
  adminUid: string;
  adminEmail: string;
  roomId: string;
}): Promise<void> {
  await deleteDoc(doc(db, 'rooms', params.roomId));
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'room_close',
    targetId: params.roomId,
    details: `Oda yönetici tarafından kapatıldı: ${params.roomId}`,
  });
}

// ---------------------------------------------------------------------------
// Announcements Management
// ---------------------------------------------------------------------------
export async function listAllAnnouncements(): Promise<GlobalAnnouncement[]> {
  const snap = await getDocs(
    query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(100))
  );
  return snap.docs.map((d) => d.data() as GlobalAnnouncement);
}

export async function createAnnouncement(params: {
  adminUid: string;
  adminEmail: string;
  title: string;
  message: string;
  emoji: string;
  colorTheme: GlobalAnnouncement['colorTheme'];
  animationType: GlobalAnnouncement['animationType'];
  targetType: 'all' | 'users';
  targetUids: string[];
  scheduledAtMs: number;
}): Promise<GlobalAnnouncement> {
  const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const payload: GlobalAnnouncement = {
    id,
    title: params.title.trim().slice(0, 120),
    message: params.message.trim().slice(0, 600),
    emoji: (params.emoji || '💙').slice(0, 16),
    colorTheme: params.colorTheme,
    animationType: params.animationType,
    targetType: params.targetType,
    targetUids: params.targetUids.slice(0, 50),
    scheduledAtMs: params.scheduledAtMs,
    active: true,
    createdBy: params.adminUid,
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'announcements', id), payload);
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'announcement_create',
    targetId: id,
    details: `Duyuru yayınlandı: ${payload.title}`,
  });
  return payload;
}

export async function toggleAnnouncementActive(params: {
  adminUid: string;
  adminEmail: string;
  id: string;
  active: boolean;
}): Promise<void> {
  await updateDoc(doc(db, 'announcements', params.id), { active: params.active });
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'announcement_toggle',
    targetId: params.id,
    details: `Duyuru durumu: ${params.active ? 'Aktif' : 'Pasif'}`,
  });
}

export async function deleteAnnouncement(params: {
  adminUid: string;
  adminEmail: string;
  id: string;
}): Promise<void> {
  await deleteDoc(doc(db, 'announcements', params.id));
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'announcement_delete',
    targetId: params.id,
    details: 'Duyuru silindi.',
  });
}

// ---------------------------------------------------------------------------
// Global System Settings & Security/Guardian Sync
// ---------------------------------------------------------------------------
export async function saveGlobalSystemSettings(params: {
  adminUid: string;
  adminEmail: string;
  settings: Omit<SystemSettings, 'id' | 'updatedBy' | 'updatedAt'>;
}): Promise<void> {
  await setDoc(
    doc(db, 'systemSettings', 'global'),
    stripUndefinedDeep({
      id: 'global',
      ...params.settings,
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    })
  );
  await writeAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    actionType: 'system_settings_update',
    targetId: 'global',
    details: `Sistem ayarları güncellendi (Bakım: ${params.settings.maintenanceMode ? 'Açık' : 'Kapalı'})`,
  });
}

export async function listSecurityLogsFromFirestore(): Promise<SecurityAuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'securityLogs'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as SecurityAuditLog);
  } catch {
    return [];
  }
}

export async function listGuardianIncidentsFromFirestore(): Promise<GuardianIncident[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'guardianIncidents'), orderBy('updatedAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as GuardianIncident);
  } catch {
    return [];
  }
}

export async function syncIncidentToFirestore(
  adminUid: string,
  inc: ServerIncidentDTO
): Promise<void> {
  try {
    const ref = doc(db, 'guardianIncidents', inc.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(
        ref,
        stripUndefinedDeep({
          id: inc.id,
          fingerprint: inc.fingerprint.slice(0, 64),
          module: inc.module.slice(0, 80),
          severity: inc.severity,
          title: inc.title.slice(0, 160),
          sanitizedMessage: inc.sanitizedMessage.slice(0, 2000),
          status: inc.status,
          attemptCount: Math.min(10, inc.attemptCount),
          geminiAnalysis: inc.geminiAnalysis?.slice(0, 4000),
          rootCause: inc.rootCause?.slice(0, 1000),
          proposedFix: inc.proposedFix?.slice(0, 4000),
          testResult: inc.testResult?.slice(0, 1000),
          requiresAdminApproval: inc.requiresAdminApproval,
          createdBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefinedDeep({
          status: inc.status,
          attemptCount: Math.min(10, inc.attemptCount),
          geminiAnalysis: inc.geminiAnalysis?.slice(0, 4000),
          rootCause: inc.rootCause?.slice(0, 1000),
          proposedFix: inc.proposedFix?.slice(0, 4000),
          testResult: inc.testResult?.slice(0, 1000),
          requiresAdminApproval: inc.requiresAdminApproval,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch {
    // Keep server-side incident authoritative if Firestore fails
  }
}
