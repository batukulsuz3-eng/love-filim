import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

test('firestore.rules includes global default-deny safety net first', () => {
  assert.ok(rulesContent.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
});

test('firestore.rules enforces email verification and strict collection validators', () => {
  const requiredHelpers = [
    'isVerifiedUser()',
    'isAdmin()',
    'isNotBanned()',
    'isValidId(',
    'isRoomParticipant(',
    'isValidPublicUser(',
    'isValidPrivateUser(',
    'isValidRoom(',
    'isValidParticipant(',
    'isValidMessage(',
    'isValidEvent(',
    'isValidMediaItem(',
    'isValidSignal(',
    'isValidAdminRecord(',
    'isValidBanRecord(',
    'isValidSystemSettings(',
    'isValidAnnouncement(',
    'isValidSupportTicket(',
    'isValidSupportReply(',
    'isValidSecurityLog(',
    'isValidAdminAuditLog(',
    'isValidGuardianIncident(',
  ];
  for (const helper of requiredHelpers) {
    assert.ok(rulesContent.includes(helper), `Missing helper ${helper}`);
  }
});

test('firestore.rules isolates private user PII, restricts /users listing to admin, and caps rooms to <= 2', () => {
  assert.ok(rulesContent.includes('allow list: if isAdmin();'));
  assert.ok(rulesContent.includes('data.participantIds.size() <= 2'));
  assert.ok(rulesContent.includes('request.auth.uid in resource.data.participantIds'));
});

test('firestore.rules enforces ownerOnlyControl, ban check, and immutable ownerId/createdAt on room update', () => {
  assert.ok(rulesContent.includes('!existing().ownerOnlyControl || request.auth.uid == existing().ownerId'));
  assert.ok(rulesContent.includes('incoming().ownerId == existing().ownerId'));
  assert.ok(rulesContent.includes('incoming().createdAt == existing().createdAt'));
  assert.ok(rulesContent.includes('isNotBanned()'));
});

test('firestore.rules keeps room chat, media, and WebRTC signaling strictly private from admin snooping', () => {
  const messagesSection = rulesContent.split('match /messages/{messageId}')[1]?.split('match /events/{eventId}')[0] ?? '';
  assert.ok(!messagesSection.includes('isAdmin()'), 'Admin must not read private room messages');
  const mediaSection = rulesContent.split('match /media/{mediaId}')[1]?.split('match /signals/{signalId}')[0] ?? '';
  assert.ok(!mediaSection.includes('isAdmin()'), 'Admin must not read private room media');
  const signalsSection = rulesContent.split('match /signals/{signalId}')[1]?.split('match /admins/{adminUid}')[0] ?? '';
  assert.ok(!signalsSection.includes('isAdmin()'), 'Admin must not read private WebRTC signaling');
});

test('firestore.rules makes adminAuditLogs immutable (no update or delete)', () => {
  const auditSection = rulesContent.split('match /adminAuditLogs/{logId}')[1]?.split('match /guardianIncidents/{incidentId}')[0] ?? '';
  assert.ok(auditSection.includes('allow update, delete: if false;'));
});
