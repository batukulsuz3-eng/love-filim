import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoomCode,
  extractRoomCodeFromInput,
  buildInviteUrl,
  buildWhatsAppShareUrl,
} from './roomUtils';
import {
  parseYouTubeInput,
  detectDirectMediaUrl,
  validateUploadFile,
  formatDuration,
  convertSrtToVtt,
} from './mediaUtils';
import {
  computeDriftCorrection,
  canControlPlayback,
  shouldApplyRemoteAction,
} from './syncEngine';
import { designerProfile, isValidDesignerHref } from '../config/designerProfile';
import { stripUndefinedDeep } from './firestoreUtils';
import {
  detectBrowserEnvironment,
  safeGetSessionValue,
  safeRemoveSessionValue,
  safeSetSessionValue,
} from './storageSupport';
import {
  computeErrorFingerprint,
  isCookieOrStorageAuthError,
  redactSensitiveData,
  shouldAllowAutoRepairAttempt,
} from './guardianSanitizer';

test('generateRoomCode produces valid high-entropy room code', () => {
  const code = generateRoomCode();
  assert.match(code, /^LS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

test('extractRoomCodeFromInput parses raw code and invite URLs', () => {
  assert.equal(extractRoomCodeFromInput('ls-7k9p-2m4q'), 'LS-7K9P-2M4Q');
  assert.equal(
    extractRoomCodeFromInput('https://lovesync.app/?room=ls-ab12-cd34'),
    'LS-AB12-CD34'
  );
  assert.equal(extractRoomCodeFromInput('   '), null);
});

test('buildInviteUrl and WhatsApp share URL contain room code', () => {
  const url = buildInviteUrl('LS-AB12-CD34', 'https://lovesync.example');
  assert.equal(url, 'https://lovesync.example/?room=LS-AB12-CD34');
  const wa = buildWhatsAppShareUrl('LS-AB12-CD34', url, '+382 67 933 598');
  assert.ok(wa.startsWith('https://wa.me/38267933598?text='));
  assert.ok(decodeURIComponent(wa).includes('LS-AB12-CD34'));
});

test('parseYouTubeInput supports watch, youtu.be, shorts, embed, and raw ID', () => {
  const watch = parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(watch?.videoId, 'dQw4w9WgXcQ');
  assert.equal(watch?.isShorts, false);

  const shortLink = parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ?t=42');
  assert.equal(shortLink?.videoId, 'dQw4w9WgXcQ');

  const shorts = parseYouTubeInput('https://www.youtube.com/shorts/dQw4w9WgXcQ');
  assert.equal(shorts?.videoId, 'dQw4w9WgXcQ');
  assert.equal(shorts?.isShorts, true);

  const rawId = parseYouTubeInput('dQw4w9WgXcQ');
  assert.equal(rawId?.videoId, 'dQw4w9WgXcQ');

  assert.equal(parseYouTubeInput('https://example.com/video.mp4'), null);
});

test('detectDirectMediaUrl validates HTTPS/HLS URLs', () => {
  const mp4 = detectDirectMediaUrl('https://cdn.example.com/movie.mp4');
  assert.equal(mp4.valid, true);
  assert.equal(mp4.isHls, false);

  const hls = detectDirectMediaUrl('https://cdn.example.com/stream/master.m3u8');
  assert.equal(hls.valid, true);
  assert.equal(hls.isHls, true);

  const bad = detectDirectMediaUrl('javascript:alert(1)');
  assert.equal(bad.valid, false);
});

test('validateUploadFile enforces format and size bounds', () => {
  const ok = validateUploadFile({ name: 'film.mp4', type: 'video/mp4', size: 1024 * 1024 }, 250);
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedExtension, 'mp4');

  const tooBig = validateUploadFile({ name: 'huge.mp4', type: 'video/mp4', size: 300 * 1024 * 1024 }, 250);
  assert.equal(tooBig.valid, false);

  const wrongType = validateUploadFile({ name: 'doc.pdf', type: 'application/pdf', size: 1000 }, 250);
  assert.equal(wrongType.valid, false);
});

test('formatDuration and convertSrtToVtt format cleanly', () => {
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3665), '1:01:05');
  const vtt = convertSrtToVtt('1\n00:00:01,500 --> 00:00:03,200\nSeni seviyorum');
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.500 --> 00:00:03.200'));
});

test('computeDriftCorrection avoids micro-jitter under threshold and corrects large drift', () => {
  const minor = computeDriftCorrection({
    localTime: 100.8,
    remoteTime: 100,
    isPlaying: true,
    lastUpdatedMs: 1000,
    nowMs: 1500,
    playbackRate: 1,
    driftThresholdSec: 1.5,
  });
  assert.equal(minor.shouldSeek, false);

  const major = computeDriftCorrection({
    localTime: 100,
    remoteTime: 112,
    isPlaying: true,
    lastUpdatedMs: 1000,
    nowMs: 2000,
    playbackRate: 1,
    driftThresholdSec: 1.5,
  });
  assert.equal(major.shouldSeek, true);
  assert.equal(Math.round(major.expectedRemoteTime), 113);
});

test('canControlPlayback & shouldApplyRemoteAction respect owner lock and action deduplication', () => {
  assert.equal(canControlPlayback({ userId: 'u2', ownerId: 'u1', ownerOnlyControl: false }), true);
  assert.equal(canControlPlayback({ userId: 'u2', ownerId: 'u1', ownerOnlyControl: true }), false);
  assert.equal(canControlPlayback({ userId: 'u1', ownerId: 'u1', ownerOnlyControl: true }), true);

  assert.equal(
    shouldApplyRemoteAction({
      incomingActionId: 'act-1',
      lastLocalActionId: 'act-1',
      incomingUpdatedMs: 5000,
      lastAppliedUpdatedMs: 4000,
    }),
    false
  );
  assert.equal(
    shouldApplyRemoteAction({
      incomingActionId: 'act-2',
      lastLocalActionId: 'act-1',
      incomingUpdatedMs: 5000,
      lastAppliedUpdatedMs: 4000,
    }),
    true
  );
});

test('designerProfile for Batu Kulsuz contains valid links and no empty targets', () => {
  assert.equal(designerProfile.name, 'Batu Kulsuz');
  assert.equal(designerProfile.links.length, 4);
  for (const link of designerProfile.links) {
    assert.equal(isValidDesignerHref(link.href), true);
  }
});

test('stripUndefinedDeep removes undefined keys in nested objects and arrays while keeping sentinels', () => {
  class MockFieldValue {
    readonly kind = 'serverTimestamp';
  }
  const sentinel = new MockFieldValue();

  const cleaned = stripUndefinedDeep({
    uid: 'u1',
    optional: undefined,
    updatedAt: sentinel,
    watchHistory: [
      {
        id: 'h1',
        title: 'Big Buck Bunny',
        url: 'https://example.com/v.m3u8',
        mediaType: 'html5',
        videoId: undefined,
        duration: 596,
      },
    ],
    currentMedia: {
      title: 'Test',
      type: 'html5',
      videoId: undefined,
    },
  });

  assert.equal('optional' in cleaned, false);
  assert.equal(cleaned.updatedAt, sentinel);
  assert.equal('videoId' in cleaned.watchHistory[0], false);
  assert.equal(cleaned.watchHistory[0].duration, 596);
  assert.equal('videoId' in cleaned.currentMedia, false);
});

test('detectBrowserEnvironment detects iOS Safari, Instagram/WhatsApp WebView, Android Chrome, and ais-dev host', () => {
  const iosSafari = detectBrowserEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'ais-pre-demo.run.app'
  );
  assert.equal(iosSafari.isIos, true);
  assert.equal(iosSafari.isSafari, true);
  assert.equal(iosSafari.isInAppBrowser, false);
  assert.equal(iosSafari.isPrivatePreviewHost, false);

  const igInApp = detectBrowserEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0.10',
    'ais-dev-abc.europe-west1.run.app'
  );
  assert.equal(igInApp.isIos, true);
  assert.equal(igInApp.isInstagramInApp, true);
  assert.equal(igInApp.isInAppBrowser, true);
  assert.equal(igInApp.isSafari, false);
  assert.equal(igInApp.isPrivatePreviewHost, true);

  const waInApp = detectBrowserEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 WhatsApp/24.21.81 Mobile/15E148',
    'lovesync.app'
  );
  assert.equal(waInApp.isWhatsAppInApp, true);
  assert.equal(waInApp.isInAppBrowser, true);

  const androidChrome = detectBrowserEnvironment(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    'lovesync.app'
  );
  assert.equal(androidChrome.isAndroidChrome, true);
  assert.equal(androidChrome.isInAppBrowser, false);
});

test('safe session storage helpers fall back cleanly to in-memory Map when browser storage is absent', () => {
  const tier = safeSetSessionValue('test_key', 'val_123');
  assert.equal(tier, 'memory');
  assert.equal(safeGetSessionValue('test_key'), 'val_123');
  safeRemoveSessionValue('test_key');
  assert.equal(safeGetSessionValue('test_key'), null);
});

test('guardianSanitizer redacts secrets, computes stable fingerprints, and guards repair loops', () => {
  const raw =
    'Auth failed for user@example.com with key AIzaSyD1234567890ABCDEFGHIJKLMN Bearer eyJhbGciOi.payload123.sig4567890';
  const redacted = redactSensitiveData(raw);
  assert.equal(redacted.includes('user@example.com'), false);
  assert.equal(redacted.includes('AIzaSy'), false);
  assert.equal(redacted.includes('eyJhbGciOi'), false);
  assert.ok(redacted.includes('[REDACTED_EMAIL]'));
  assert.ok(redacted.includes('[REDACTED_API_KEY]'));

  const fp1 = computeErrorFingerprint('auth', 'Failed 123456 at 001');
  const fp2 = computeErrorFingerprint('auth', 'Failed 999999 at 002');
  assert.equal(fp1, fp2);

  assert.equal(shouldAllowAutoRepairAttempt(0, undefined, 100_000).allowed, true);
  assert.equal(shouldAllowAutoRepairAttempt(1, 95_000, 100_000, 3, 30_000).allowed, false);
  assert.equal(shouldAllowAutoRepairAttempt(3, 10_000, 500_000, 3, 30_000).allowed, false);

  assert.equal(
    isCookieOrStorageAuthError('Tarayıcınızın gerekli bir güvenlik çerezini engellediği anlaşılıyor.'),
    true
  );
  assert.equal(isCookieOrStorageAuthError('auth/web-storage-unsupported'), true);
});

