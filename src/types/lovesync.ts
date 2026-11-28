export type ConnectionState =
  | 'connecting'
  | 'connected'
  | 'weak'
  | 'reconnecting'
  | 'disconnected';

export type MediaType = 'none' | 'youtube' | 'html5' | 'upload';

export type RoomEventType =
  | 'play'
  | 'pause'
  | 'seek'
  | 'media_change'
  | 'rate'
  | 'subtitle'
  | 'heart'
  | 'hug'
  | 'kiss'
  | 'love_note';

export interface CurrentMedia {
  url?: string;
  title?: string;
  type?: MediaType;
  videoId?: string;
  duration?: number;
  subtitleUrl?: string;
  quality?: string;
}

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  shortMessage?: string;
  isOnline: boolean;
  connectionState: ConnectionState;
  accountStatus?: 'active' | 'suspended' | 'banned';
  totalSecondsTogether?: number;
  moviesWatchedCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedMediaEntry {
  id: string;
  title: string;
  url: string;
  mediaType: Exclude<MediaType, 'none'>;
  videoId?: string;
  duration?: number;
  addedAt: number;
}

export interface RoomHistoryEntry {
  roomId: string;
  partnerName?: string;
  lastVisitedAt: number;
  lastMediaTitle?: string;
}

export interface UserPrivateProfile {
  uid: string;
  email?: string;
  favorites: SavedMediaEntry[];
  watchHistory: SavedMediaEntry[];
  roomHistory: RoomHistoryEntry[];
  seenAnnouncementIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WatchRoom {
  roomId: string;
  ownerId: string;
  participantIds: string[];
  ownerOnlyControl: boolean;
  locked?: boolean;
  currentMedia?: CurrentMedia;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  mediaType: MediaType;
  volume?: number;
  themeId?: string;
  moviesWatched?: number;
  totalSecondsTogether?: number;
  lastUpdatedBy?: string;
  lastActionId?: string;
  lastUpdated?: unknown;
  createdAt?: unknown;
}

export interface RoomParticipant {
  uid: string;
  displayName: string;
  photoURL?: string;
  shortMessage?: string;
  isOnline: boolean;
  connectionState: ConnectionState;
  cameraEnabled: boolean;
  micEnabled: boolean;
  speakerEnabled: boolean;
  isTyping: boolean;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  text: string;
  kind: 'text' | 'love' | 'reaction';
  readBy: string[];
  createdAt?: unknown;
  localTimestampMs?: number;
}

export interface RoomEvent {
  id: string;
  roomId: string;
  senderId: string;
  type: RoomEventType;
  payload?: Record<string, string | number | boolean>;
  createdAt?: unknown;
}

export interface RoomMediaItem {
  id: string;
  roomId: string;
  addedBy: string;
  title: string;
  url: string;
  mediaType: Exclude<MediaType, 'none'>;
  videoId?: string;
  duration?: number;
  storagePath?: string;
  fileSize?: number;
  createdAt?: unknown;
}

export interface WebRTCSignal {
  id: string;
  roomId: string;
  senderId: string;
  targetId: string;
  type: 'offer' | 'answer' | 'ice-candidate' | 'hangup';
  sdp?: string;
  sdpType?: string;
  candidate?: {
    candidate?: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
  createdAt?: unknown;
}

export interface RoomTheme {
  id: string;
  name: string;
  subtitle: string;
  overlayGradient: string;
  accentHex: string;
}

export interface ContactPerson {
  resourceName: string;
  name: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
  snippet?: string;
  kind: 'web' | 'maps';
}

// ============================================================================
// Admin Command Center & AI Guardian Types
// ============================================================================

export type AnnouncementColorTheme = 'sapphire' | 'aurora' | 'emerald' | 'amber' | 'rose';
export type AnnouncementAnimationType = 'particles' | 'pulse' | 'slide' | 'glow';

export interface GlobalAnnouncement {
  id: string;
  title: string;
  message: string;
  emoji: string;
  colorTheme: AnnouncementColorTheme;
  animationType: AnnouncementAnimationType;
  targetType: 'all' | 'users';
  targetUids: string[];
  scheduledAtMs: number;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
}

export interface UserBanRecord {
  uid: string;
  reason: string;
  type: 'temporary' | 'permanent';
  active: boolean;
  expiresAtMs?: number;
  bannedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemSettings {
  id: string;
  maintenanceMode: boolean;
  maintenanceMessage?: string;
  allowRegistrations: boolean;
  allowRoomCreation: boolean;
  allowVideoUpload: boolean;
  allowCamera: boolean;
  allowMic: boolean;
  allowAnnouncements: boolean;
  aiGuardianEnabled: boolean;
  maxRoomsPerUser: number;
  maxUploadMb: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  subject: string;
  status: 'open' | 'replied' | 'resolved';
  lastMessage: string;
  createdByRole: 'user' | 'admin';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportReply {
  id: string;
  ticketId: string;
  ticketOwnerId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin';
  text: string;
  createdAt?: unknown;
}

export interface SecurityAuditLog {
  id: string;
  uid: string;
  eventType: string;
  outcome: 'success' | 'blocked' | 'failure';
  userAgentSummary: string;
  networkHint?: string;
  ipMasked?: string;
  suspicious: boolean;
  retentionExpiresAtMs: number;
  createdAt?: unknown;
}

export interface AdminAuditLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  actionType: string;
  targetId?: string;
  outcome: 'success' | 'failure';
  details: string;
  createdAt?: unknown;
}

export type GuardianSeverity = 'low' | 'medium' | 'high' | 'critical';
export type GuardianStatus =
  | 'detected'
  | 'analyzing'
  | 'patched'
  | 'verified'
  | 'failed'
  | 'rolled_back'
  | 'awaiting_approval';

export interface GuardianIncident {
  id: string;
  fingerprint: string;
  module: string;
  severity: GuardianSeverity;
  title: string;
  sanitizedMessage: string;
  status: GuardianStatus;
  attemptCount: number;
  geminiAnalysis?: string;
  rootCause?: string;
  proposedFix?: string;
  testResult?: string;
  requiresAdminApproval: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
