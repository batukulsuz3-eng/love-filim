import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Globe,
  ListVideo,
  Pause,
  Play,
  Trash2,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';
import { CURATED_MOVIES } from '../data/movieCatalog';
import {
  startResumableVideoUpload,
  type UploadTask,
} from '../services/roomService';
import type { CurrentMedia, RoomMediaItem, SavedMediaEntry } from '../types/lovesync';
import {
  detectDirectMediaUrl,
  parseYouTubeInput,
  validateUploadFile,
} from '../utils/mediaUtils';

interface MediaSourceModalProps {
  roomId: string;
  userId: string;
  isDemoMode: boolean;
  playlist: RoomMediaItem[];
  favorites: SavedMediaEntry[];
  onSelectMedia: (media: CurrentMedia, addToPlaylist?: boolean) => Promise<void>;
  onRemovePlaylistItem: (mediaId: string) => Promise<void>;
  onClose: () => void;
}

const UPLOAD_RESUME_KEY = 'lovesync_pending_upload';

export const MediaSourceModal: React.FC<MediaSourceModalProps> = ({
  roomId,
  userId,
  isDemoMode,
  playlist,
  favorites,
  onSelectMedia,
  onRemovePlaylistItem,
  onClose,
}) => {
  const [tab, setTab] = useState<'youtube' | 'upload' | 'url' | 'library'>('youtube');

  // YouTube state
  const [ytInput, setYtInput] = useState('');
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  // Direct URL state
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [urlProbing, setUrlProbing] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  // Upload state
  const maxUploadMb = Number(import.meta.env.VITE_MAX_UPLOAD_MB || 250);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStats, setUploadStats] = useState({ transferred: 0, total: 0 });
  const [uploading, setUploading] = useState(false);
  const [uploadPaused, setUploadPaused] = useState(false);
  const [uploadTask, setUploadTask] = useState<UploadTask | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [interruptedHint, setInterruptedHint] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(UPLOAD_RESUME_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { fileName?: string; roomId?: string };
        if (parsed.roomId === roomId && parsed.fileName) {
          setInterruptedHint(
            `Önceki "${parsed.fileName}" yüklemesi sayfa kapandığı için yarıda kalmıştı. Aynı dosyayı seçerek yeniden başlatabilirsiniz.`
          );
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, [roomId]);

  const handleYouTubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setYtError(null);
    const parsed = parseYouTubeInput(ytInput);
    if (!parsed) {
      setYtError(
        'Geçerli bir YouTube bağlantısı (watch, youtu.be, Shorts) veya 11 haneli video ID girin.'
      );
      return;
    }

    setYtLoading(true);
    try {
      let title = `YouTube Video (${parsed.videoId})`;
      try {
        const res = await fetch('/api/youtube/oembed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: parsed.canonicalUrl }),
        });
        if (res.ok) {
          const data = (await res.json()) as { title?: string };
          if (data.title) title = data.title;
        }
      } catch {
        // Fallback title is fine
      }

      await onSelectMedia(
        {
          url: parsed.canonicalUrl,
          title,
          type: 'youtube',
          videoId: parsed.videoId,
        },
        true
      );
      onClose();
    } finally {
      setYtLoading(false);
    }
  };

  const handleDirectUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    const detected = detectDirectMediaUrl(urlInput);
    if (!detected.valid) {
      setUrlError(detected.error || 'Geçersiz video adresi.');
      return;
    }

    setUrlProbing(true);
    try {
      const probeRes = await fetch('/api/media/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const probe = (await probeRes.json()) as { ok: boolean; error?: string; contentType?: string };
      if (!probe.ok) {
        setUrlError(
          probe.error || 'Video bağlantısı doğrulanamadı (CORS veya erişim engeli olabilir).'
        );
        return;
      }

      await onSelectMedia(
        {
          url: urlInput.trim(),
          title: urlTitle.trim() || (detected.isHls ? 'Canlı HLS Yayın' : 'Doğrudan Video'),
          type: 'html5',
        },
        true
      );
      onClose();
    } catch {
      setUrlError('Bağlantı testi sırasında sunucuya ulaşılamadı.');
    } finally {
      setUrlProbing(false);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setUploadError(null);
    if (!file) return;
    const validation = validateUploadFile(file, maxUploadMb);
    if (!validation.valid) {
      setUploadError(validation.error || 'Geçersiz dosya.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleStartUpload = async () => {
    if (!selectedFile) return;
    if (!rightsConfirmed) {
      setUploadError('Lütfen videoyu paylaşma hakkına sahip olduğunuzu onaylayın.');
      return;
    }
    setUploadError(null);

    if (isDemoMode) {
      const localUrl = URL.createObjectURL(selectedFile);
      await onSelectMedia(
        {
          url: localUrl,
          title: selectedFile.name,
          type: 'upload',
        },
        true
      );
      onClose();
      return;
    }

    setUploading(true);
    setUploadPaused(false);
    try {
      sessionStorage.setItem(
        UPLOAD_RESUME_KEY,
        JSON.stringify({ fileName: selectedFile.name, roomId })
      );
    } catch {
      // Ignore
    }

    const handle = startResumableVideoUpload({
      roomId,
      uid: userId,
      file: selectedFile,
      onProgress: (percent, transferred, total) => {
        setUploadProgress(percent);
        setUploadStats({ transferred, total });
      },
      onError: (msg) => {
        setUploading(false);
        setUploadError(msg);
      },
      onComplete: async (downloadUrl) => {
        try {
          sessionStorage.removeItem(UPLOAD_RESUME_KEY);
        } catch {
          // Ignore
        }
        setUploading(false);
        await onSelectMedia(
          {
            url: downloadUrl,
            title: selectedFile.name,
            type: 'upload',
          },
          true
        );
        onClose();
      },
    });
    setUploadTask(handle.task);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Video veya Film Seç"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-2xl w-full rounded-3xl p-5 sm:p-6 space-y-5 max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">Film / Video Seç</h2>
          </div>
          <button
            type="button"
            aria-label="Kapat"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Source Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#030b20]/80 border border-sky-400/20">
          <button
            type="button"
            onClick={() => setTab('youtube')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'youtube' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <Youtube className="w-4 h-4" />
            YouTube
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'upload' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <UploadCloud className="w-4 h-4" />
            Telefondan Yükle
          </button>
          <button
            type="button"
            onClick={() => setTab('url')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'url' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <Globe className="w-4 h-4" />
            MP4 / HLS URL
          </button>
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'library' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <ListVideo className="w-4 h-4" />
            Liste & Arşiv
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
          {tab === 'youtube' && (
            <form onSubmit={handleYouTubeSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="yt-url-input" className="block text-xs font-medium text-sky-200">
                  YouTube Video Bağlantısı veya Video ID
                </label>
                <input
                  id="yt-url-input"
                  type="text"
                  value={ytInput}
                  onChange={(e) => {
                    setYtInput(e.target.value);
                    setYtError(null);
                  }}
                  placeholder="https://www.youtube.com/watch?v=... veya youtu.be/..."
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/30 focus:border-sky-300 focus:outline-none text-sm text-white placeholder:text-slate-400"
                />
                <p className="text-[11px] text-slate-400">
                  Normal YouTube, youtu.be, Shorts bağlantıları ve doğrudan 11 haneli video ID desteklenir.
                </p>
              </div>

              {ytError && (
                <div className="rounded-xl bg-rose-950/70 border border-rose-400/40 p-3 text-xs text-rose-100 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
                  <span>{ytError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={ytLoading}
                className="w-full min-h-[46px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {ytLoading ? 'Video Hazırlanıyor...' : 'Odaya Yükle ve Senkronize Et'}
              </button>
            </form>
          )}

          {tab === 'upload' && (
            <div className="space-y-4">
              {interruptedHint && (
                <div className="rounded-xl bg-amber-950/60 border border-amber-400/35 p-3 text-xs text-amber-100">
                  {interruptedHint}
                </div>
              )}

              <label className="block border-2 border-dashed border-sky-400/35 hover:border-sky-300/70 rounded-2xl p-6 text-center cursor-pointer bg-sky-950/35 transition-colors">
                <UploadCloud className="w-9 h-9 text-sky-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-white">
                  {selectedFile ? selectedFile.name : 'Telefonundan veya Bilgisayarından Video Seç'}
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  MP4, WebM veya MOV · Maksimum {maxUploadMb} MB · Parçalı (Resumable) Yükleme
                </p>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                  onChange={handleFilePick}
                  className="hidden"
                />
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  className="mt-0.5 accent-sky-400 w-4 h-4"
                />
                <span>
                  Bu videonun kişisel çekimim olduğunu veya paylaşma hakkına sahip olduğumu onaylıyorum.
                </span>
              </label>

              {uploading && (
                <div className="glass-panel-soft rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-sky-100 font-mono-tabular">
                    <span>Yükleniyor: %{uploadProgress}</span>
                    <span>
                      {uploadStats.transferred} / {uploadStats.total} MB
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (!uploadTask) return;
                        if (uploadPaused) {
                          uploadTask.resume();
                          setUploadPaused(false);
                        } else {
                          uploadTask.pause();
                          setUploadPaused(true);
                        }
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {uploadPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      {uploadPaused ? 'Devam Et' : 'Duraklat'}
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadTask?.cancel()}
                      className="min-h-[38px] px-3 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs font-semibold text-rose-100 cursor-pointer"
                    >
                      İptal Et
                    </button>
                  </div>
                </div>
              )}

              {uploadError && (
                <div className="rounded-xl bg-rose-950/70 border border-rose-400/40 p-3 text-xs text-rose-100 flex items-center justify-between gap-2">
                  <span>{uploadError}</span>
                  {selectedFile && !uploading && (
                    <button
                      type="button"
                      onClick={handleStartUpload}
                      className="px-2.5 py-1 rounded-lg bg-rose-400 text-slate-950 font-bold shrink-0 cursor-pointer"
                    >
                      Tekrar Dene
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={!selectedFile || uploading}
                onClick={handleStartUpload}
                className="w-full min-h-[46px] rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {uploading ? 'Buluta Yükleniyor...' : 'Videoyu Yükle ve Birlikte İzle'}
              </button>
            </div>
          )}

          {tab === 'url' && (
            <form onSubmit={handleDirectUrlSubmit} className="space-y-4">
              <div>
                <label htmlFor="direct-url-input" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Doğrudan Video Bağlantısı (MP4, WebM, MOV, HLS .m3u8)
                </label>
                <input
                  id="direct-url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setUrlError(null);
                  }}
                  placeholder="https://.../film.mp4 veya https://.../stream.m3u8"
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/30 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="direct-url-title" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Film Başlığı (İsteğe Bağlı)
                </label>
                <input
                  id="direct-url-title"
                  type="text"
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                  placeholder="Örn: Bizim Filmimiz"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>

              {urlError && (
                <div className="rounded-xl bg-rose-950/70 border border-rose-400/40 p-3 text-xs text-rose-100 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <span>{urlError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={urlProbing}
                className="w-full min-h-[46px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {urlProbing ? 'Bağlantı Doğrulanıyor...' : 'Bağlantıyı Kontrol Et ve Aç'}
              </button>
            </form>
          )}

          {tab === 'library' && (
            <div className="space-y-5">
              {playlist.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-sky-200 uppercase tracking-wider">
                    Oda Çalma Listesi ({playlist.length})
                  </h3>
                  {playlist.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                        <p className="text-xs text-slate-400 uppercase">{item.mediaType}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          aria-label={`${item.title} oynat`}
                          onClick={async () => {
                            await onSelectMedia(
                              {
                                url: item.url,
                                title: item.title,
                                type: item.mediaType,
                                videoId: item.videoId,
                                duration: item.duration,
                              },
                              false
                            );
                            onClose();
                          }}
                          className="min-h-[38px] px-3.5 rounded-xl bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          Oynat
                        </button>
                        <button
                          type="button"
                          aria-label={`${item.title} öğesini listeden kaldır`}
                          onClick={() => onRemovePlaylistItem(item.id)}
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-sky-200 uppercase tracking-wider">
                  Hazır Sinema Seçkisi (Anında Senkron Test)
                </h3>
                {CURATED_MOVIES.map((movie) => (
                  <div
                    key={movie.id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-white truncate">{movie.title}</p>
                      <p className="text-xs text-sky-200/75">
                        {movie.genre} · {movie.durationLabel}
                      </p>
                      <p className="text-[11px] text-slate-400 line-clamp-1">{movie.description}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`${movie.title} izle`}
                      onClick={async () => {
                        await onSelectMedia(
                          {
                            url: movie.url,
                            title: movie.title,
                            type: movie.mediaType,
                            videoId: movie.videoId,
                            duration: movie.duration,
                          },
                          true
                        );
                        onClose();
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold shrink-0 cursor-pointer"
                    >
                      İzle
                    </button>
                  </div>
                ))}
              </div>

              {favorites.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-sky-200 uppercase tracking-wider">
                    Favori Filmlerin
                  </h3>
                  {favorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                        <span className="text-sm text-white truncate">{fav.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await onSelectMedia(
                            {
                              url: fav.url,
                              title: fav.title,
                              type: fav.mediaType,
                              videoId: fav.videoId,
                            },
                            true
                          );
                          onClose();
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-sky-500/25 text-sky-100 text-xs font-semibold cursor-pointer"
                      >
                        Aç
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
