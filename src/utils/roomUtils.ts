const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an unpredictable, high-entropy room code in the form LS-XXXX-XXXX.
 */
export function generateRoomCode(randomSource?: (bytes: Uint8Array) => void): string {
  const bytes = new Uint8Array(8);
  if (randomSource) {
    randomSource(bytes);
  } else if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    part2 += ROOM_ALPHABET[bytes[i + 4] % ROOM_ALPHABET.length];
  }
  return `LS-${part1}-${part2}`;
}

export function isValidRoomCode(code: string): boolean {
  return /^[a-zA-Z0-9_-]{6,32}$/.test(code);
}

/**
 * Accepts either a raw room code (e.g. LS-7K9P-2M4Q) or a full invite URL (?room=...).
 */
export function extractRoomCodeFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (trimmed.includes('://') || trimmed.includes('room=')) {
    try {
      const normalized = trimmed.startsWith('http') ? trimmed : `https://lovesync.app/${trimmed}`;
      const url = new URL(normalized);
      const roomParam = url.searchParams.get('room');
      if (roomParam) {
        const clean = roomParam.trim().toUpperCase();
        return isValidRoomCode(clean) ? clean : null;
      }
    } catch {
      // Fallback to regex extraction below
    }
  }

  const upper = trimmed.toUpperCase();
  if (isValidRoomCode(upper)) {
    return upper;
  }
  return null;
}

export function buildInviteUrl(roomId: string, origin?: string): string {
  const baseOrigin =
    origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://lovesync.app');
  const url = new URL(baseOrigin);
  url.searchParams.set('room', roomId);
  return url.toString();
}

export function buildWhatsAppShareUrl(
  roomId: string,
  inviteUrl: string,
  phoneDigits?: string
): string {
  const text = `LOVE SYNC sinema odamıza katıl! 💙🎬\nOda Kodu: ${roomId}\nDavet Bağlantısı: ${inviteUrl}`;
  const encoded = encodeURIComponent(text);
  const cleanPhone = phoneDigits ? phoneDigits.replace(/[^0-9]/g, '') : '';
  if (cleanPhone.length >= 7) {
    return `https://wa.me/${cleanPhone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
