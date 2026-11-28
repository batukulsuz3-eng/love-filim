import type { RoomTheme, SavedMediaEntry } from '../types/lovesync';

export const ROOM_THEMES: RoomTheme[] = [
  {
    id: 'banknote-sapphire',
    name: 'Mavi Banknot (Orijinal)',
    subtitle: 'Safir neon ve gümüş parıltılı ana atmosfer',
    overlayGradient: 'from-[#03091a]/38 via-[#061438]/30 to-[#020714]/48',
    accentHex: '#38bdf8',
  },
  {
    id: 'midnight-velvet',
    name: 'Gece Kadifesi',
    subtitle: 'Derin lacivert ve yumuşak yıldız ışığı',
    overlayGradient: 'from-[#020512]/74 via-[#05102d]/68 to-[#01030b]/82',
    accentHex: '#60a5fa',
  },
  {
    id: 'silver-aurora',
    name: 'Gümüş Kuzey Işığı',
    subtitle: 'Buz mavisi ve gümüş sinema salonu dokusu',
    overlayGradient: 'from-[#041432]/58 via-[#082452]/50 to-[#020b1f]/70',
    accentHex: '#bae6fd',
  },
  {
    id: 'deep-ocean',
    name: 'Derin Okyanus',
    subtitle: 'Sakin, odaklanmış sinema karanlığı',
    overlayGradient: 'from-[#010614]/78 via-[#03122c]/72 to-[#01040e]/86',
    accentHex: '#22d3ee',
  },
];

export interface CatalogMovie extends SavedMediaEntry {
  description: string;
  genre: string;
  durationLabel: string;
}

export const CURATED_MOVIES: CatalogMovie[] = [
  {
    id: 'cat-big-buck-bunny-hls',
    title: 'Big Buck Bunny (HLS Uyarlanabilir Yayın)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    mediaType: 'html5',
    duration: 596,
    durationLabel: '09:56',
    genre: 'Animasyon · Komedi',
    description: 'Uyarlanabilir HLS (.m3u8) akışı ile iki cihazda akıcı ve senkron test için ideal kısa film.',
    addedAt: 1700000000000,
  },
  {
    id: 'cat-sintel',
    title: 'Sintel — Ejderha Yolculuğu (HD)',
    url: 'https://media.w3.org/2010/05/sintel/trailer.mp4',
    mediaType: 'html5',
    duration: 52,
    durationLabel: '00:52',
    genre: 'Fantastik · Macera',
    description: 'Duygusal ve görsel olarak zengin Blender açık kaynak sinema fragmanı.',
    addedAt: 1700000000001,
  },
  {
    id: 'cat-bunny-trailer',
    title: 'Big Buck Bunny Fragman (MP4)',
    url: 'https://media.w3.org/2010/05/bunny/trailer.mp4',
    mediaType: 'html5',
    duration: 33,
    durationLabel: '00:33',
    genre: 'Animasyon · HD',
    description: 'Hızlı başlangıç ve yüksek netlik sunan MP4 kısa film.',
    addedAt: 1700000000002,
  },
  {
    id: 'cat-yt-lofi',
    title: 'Gece Yarısı Yağmur & Lo-Fi Sinema Atmosferi',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    mediaType: 'youtube',
    videoId: 'jfKfPfyJRdk',
    duration: 0,
    durationLabel: 'Canlı / YouTube',
    genre: 'Ambiyans · Sohbet',
    description: 'Birlikte sohbet ederken arka planda çalabileceğiniz sakin canlı yayın.',
    addedAt: 1700000000003,
  },
];
