import type { MediaType } from '../types/lovesync';

export interface YouTubeParseResult {
  videoId: string;
  isShorts: boolean;
  canonicalUrl: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Parses standard YouTube URLs, youtu.be links, Shorts links, embed/live links, or raw 11-char IDs.
 */
export function parseYouTubeInput(input: string): YouTubeParseResult | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return {
      videoId: trimmed,
      isShorts: false,
      canonicalUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  let url: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    url = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  let videoId: string | null = null;
  let isShorts = false;

  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    if (seg && YOUTUBE_ID_REGEX.test(seg)) {
      videoId = seg;
    }
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = url.searchParams.get('v');
    if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
      videoId = vParam;
    } else {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        if (YOUTUBE_ID_REGEX.test(parts[1])) {
          videoId = parts[1];
          isShorts = parts[0] === 'shorts';
        }
      }
    }
  }

  if (!videoId) return null;

  return {
    videoId,
    isShorts,
    canonicalUrl: isShorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export interface DirectMediaDetection {
  valid: boolean;
  isHls: boolean;
  mediaType: Exclude<MediaType, 'none'>;
  error?: string;
}

export function detectDirectMediaUrl(rawUrl: string): DirectMediaDetection {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, isHls: false, mediaType: 'html5', error: 'Lütfen geçerli bir video bağlantısı girin.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, isHls: false, mediaType: 'html5', error: 'Bağlantı formatı geçersiz. https:// ile başlamalıdır.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, isHls: false, mediaType: 'html5', error: 'Yalnızca HTTP veya HTTPS video bağlantıları desteklenir.' };
  }

  const pathname = parsed.pathname.toLowerCase();
  const isHls = pathname.endsWith('.m3u8') || parsed.search.toLowerCase().includes('m3u8');

  return {
    valid: true,
    isHls,
    mediaType: 'html5',
  };
}

export interface UploadValidationResult {
  valid: boolean;
  error?: string;
  normalizedExtension?: 'mp4' | 'webm' | 'mov';
}

export function validateUploadFile(
  file: { name: string; type: string; size: number },
  maxSizeMb: number = 250
): UploadValidationResult {
  const maxBytes = maxSizeMb * 1024 * 1024;
  if (file.size <= 0) {
    return { valid: false, error: 'Seçilen dosya boş görünüyor.' };
  }
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `Dosya boyutu çok büyük (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maksimum sınır ${maxSizeMb} MB.`,
    };
  }

  const lowerName = file.name.toLowerCase();
  const lowerType = (file.type || '').toLowerCase();

  if (lowerType === 'video/mp4' || lowerType === 'video/x-m4v' || lowerName.endsWith('.mp4') || lowerName.endsWith('.m4v')) {
    return { valid: true, normalizedExtension: 'mp4' };
  }
  if (lowerType === 'video/webm' || lowerName.endsWith('.webm')) {
    return { valid: true, normalizedExtension: 'webm' };
  }
  if (lowerType === 'video/quicktime' || lowerName.endsWith('.mov')) {
    return { valid: true, normalizedExtension: 'mov' };
  }

  return {
    valid: false,
    error: 'Desteklenmeyen dosya türü. Yalnızca MP4, WebM veya MOV videolar yüklenebilir.',
  };
}

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Converts SRT subtitle text into a browser-compatible WebVTT string.
 */
export function convertSrtToVtt(srtText: string): string {
  const cleaned = srtText.replace(/\r\n|\r/g, '\n').trim();
  const converted = cleaned.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}
