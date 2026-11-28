# LOVE SYNC Security Specification (Payload-First TDD)

## 1. Core Data Invariants
1. **Default Deny First**: All unspecified paths are denied by `match /{document=**} { allow read, write: if false; }`.
2. **Verified Identity & Ban Enforcement**: All mutations require `request.auth != null && request.auth.token.email_verified == true`. Active bans in `/bannedUsers/{uid}` block room creation, room joining, playback sync, chat, events, media, and signaling via `isNotBanned()`.
3. **Admin Isolation**: Admin access is determined strictly via verified email (`yusufaslan1413@gmail.com` with `email_verified == true`) or trusted `/admins/{uid}` documents writable only by existing admins. Users cannot self-promote or modify `accountStatus` on their own profile.
4. **Room Privacy Boundary**: Administrators can view room metadata (`/rooms/{roomId}`) and participant connection status, NEVER private chat messages (`/messages`), WebRTC signaling (`/signals`), or private room media URLs (`/media`).
5. **Immutable Admin Audit Logs**: Documents in `/adminAuditLogs/{logId}` are append-only by admins (`allow update, delete: if false;`).
6. **PII Isolation & KVKK Retention**: User PII (`email`, personal history) lives strictly in `/users/{uid}/private/{docId}` readable only by the owner. Security audit logs (`/securityLogs`) are readable only by admins and carry `retentionExpiresAtMs`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: Non-admin user attempts `setDoc(/admins/{uid}, { role: 'super_admin' })`.
2. **Admin Email Spoof (Unverified)**: Attacker sets token `email: 'yusufaslan1413@gmail.com'` with `email_verified: false`.
3. **Self-Unban**: Banned user attempts `updateDoc(/bannedUsers/{uid}, { active: false })` or `deleteDoc`.
4. **Account Status Tampering**: User attempts `updateDoc(/users/{uid}, { accountStatus: 'active' })`.
5. **Banned Room Creation**: User with `/bannedUsers/{uid}.data.active == true` attempts `setDoc(/rooms/{roomId}, ...)`.
6. **Shadow Field Injection on Support Ticket**: User includes `adminOverride: true` in `/supportTickets/{ticketId}`.
7. **Cross-User Support Snooping**: User A attempts `getDoc(/supportTickets/{ticketOfUserB})` or `list` without matching `userId`.
8. **Admin Reading Private Chat**: Admin (who is not a participant) attempts `getDoc(/rooms/{roomId}/messages/{msgId})`.
9. **Audit Log Erasure**: Admin attempts `deleteDoc(/adminAuditLogs/{logId})` or `updateDoc`.
10. **Settings Tampering by Regular User**: Regular user attempts `updateDoc(/systemSettings/global, { maintenanceMode: false })`.
11. **Room Capacity Overflow (>2)**: User attempts to join a room already containing 2 participants.
12. **Client-Forged Timestamp**: Client submits static timestamp instead of `request.time` on `createdAt`/`updatedAt`.
