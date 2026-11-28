import React, { useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Image as ImageIcon,
  MapPin,
  Send,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { GroundingSource } from '../types/lovesync';

interface GeminiConciergeModalProps {
  onClose: () => void;
}

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
  model?: string;
  sources?: GroundingSource[];
}

const ASPECT_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'] as const;

export const GeminiConciergeModal: React.FC<GeminiConciergeModalProps> = ({ onClose }) => {
  const [tab, setTab] = useState<'chat' | 'places' | 'poster'>('chat');

  // Chat state
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'model',
      text: 'Merhaba 💙 Bu akşam sevgilinle hangi ruh halinde bir film izlemek istersiniz? Güncel film önerileri, fragmanlar veya çift sohbet soruları için bana yazabilirsin.',
    },
  ]);
  const [input, setInput] = useState('');
  const [fastMode, setFastMode] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  // Maps Grounding state
  const [placeQuery, setPlaceQuery] = useState('İstanbul romantik açık hava sineması ve kahve mekanları');
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeAnswer, setPlaceAnswer] = useState('');
  const [places, setPlaces] = useState<GroundingSource[]>([]);
  const [placeError, setPlaceError] = useState<string | null>(null);

  // Poster Studio state
  const [posterMood, setPosterMood] = useState('Mavi ay ışığında birlikte sinema gecesi');
  const [aspectRatio, setAspectRatio] = useState<(typeof ASPECT_RATIOS)[number]>('16:9');
  const [posterLoading, setPosterLoading] = useState(false);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const [posterMeta, setPosterMeta] = useState<{ title: string; subtitle: string } | null>(null);
  const [posterError, setPosterError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || chatLoading) return;

    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setChatLoading(true);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          fastMode,
          useSearch: !fastMode,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await res.json()) as {
        text?: string;
        model?: string;
        sources?: GroundingSource[];
        error?: string;
      };
      if (!res.ok) {
        setMessages([
          ...nextHistory,
          { role: 'model', text: data.error || 'Yanıt alınamadı.' },
        ]);
      } else {
        setMessages([
          ...nextHistory,
          {
            role: 'model',
            text: data.text || '',
            model: data.model,
            sources: data.sources,
          },
        ]);
      }
    } catch {
      setMessages([
        ...nextHistory,
        { role: 'model', text: 'Sunucuyla iletişim kurulamadı.' },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleFindPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeQuery.trim() || placeLoading) return;
    setPlaceLoading(true);
    setPlaceError(null);

    let lat: number | undefined;
    let lng: number | undefined;

    if (navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            lat = pos.coords.latitude;
            lng = pos.coords.longitude;
            resolve();
          },
          () => resolve(),
          { timeout: 2500 }
        );
      });
    }

    try {
      const res = await fetch('/api/gemini/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: placeQuery.trim(), lat, lng }),
      });
      const data = (await res.json()) as {
        text?: string;
        places?: GroundingSource[];
        error?: string;
      };
      if (!res.ok) {
        setPlaceError(data.error || 'Mekan önerisi alınamadı.');
      } else {
        setPlaceAnswer(data.text || '');
        setPlaces(data.places || []);
      }
    } catch {
      setPlaceError('Harita servisine bağlanılamadı.');
    } finally {
      setPlaceLoading(false);
    }
  };

  const handleGeneratePoster = async (e: React.FormEvent) => {
    e.preventDefault();
    setPosterLoading(true);
    setPosterError(null);
    try {
      let concept = {
        title: 'LOVE SYNC GECESİ',
        subtitle: posterMood,
        primaryHex: '#071b48',
        secondaryHex: '#38bdf8',
        accentHex: '#e0f2fe',
        motif: 'stars',
      };

      const res = await fetch('/api/gemini/poster-concept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood: posterMood, aspectRatio }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.title) concept = data;
      } else {
        const errData = (await res.json()) as { error?: string };
        if (errData.error && !errData.error.includes('GEMINI_API_KEY')) {
          setPosterError(errData.error);
        }
      }

      const [rw, rh] = aspectRatio.split(':').map(Number);
      const baseW = 960;
      const w = baseW;
      const h = Math.round((baseW * rh) / rw);
      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#020817');
        grad.addColorStop(0.5, concept.primaryHex || '#0a2259');
        grad.addColorStop(1, '#04102b');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Ambient glow circle
        const radial = ctx.createRadialGradient(w * 0.5, h * 0.42, 10, w * 0.5, h * 0.42, Math.min(w, h) * 0.48);
        radial.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
        radial.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = radial;
        ctx.fillRect(0, 0, w, h);

        // Starlight particles
        for (let i = 0; i < 45; i++) {
          ctx.fillStyle = i % 3 === 0 ? '#e0f2fe' : '#38bdf8';
          ctx.globalAlpha = 0.3 + (i % 5) * 0.14;
          ctx.beginPath();
          ctx.arc(
            ((i * 197) % 100) * (w / 100),
            ((i * 313) % 100) * (h / 100),
            (i % 3) + 1.2,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Frame border
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
        ctx.lineWidth = 4;
        ctx.strokeRect(28, 28, w - 56, h - 56);

        // Typography
        ctx.textAlign = 'center';
        ctx.fillStyle = concept.accentHex || '#e0f2fe';
        ctx.font = `700 ${Math.max(28, Math.round(Math.min(w, h) * 0.065))}px Outfit, sans-serif`;
        ctx.fillText(concept.title.toUpperCase(), w / 2, h * 0.47, w - 120);

        ctx.fillStyle = '#bae6fd';
        ctx.font = `400 ${Math.max(16, Math.round(Math.min(w, h) * 0.032))}px Plus Jakarta Sans, sans-serif`;
        ctx.fillText(concept.subtitle, w / 2, h * 0.57, w - 140);

        ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
        ctx.font = '600 16px JetBrains Mono, monospace';
        ctx.fillText(`LOVE SYNC · ${aspectRatio}`, w / 2, h - 56);

        setPosterMeta({ title: concept.title, subtitle: concept.subtitle });
        setPosterDataUrl(canvas.toDataURL('image/png'));
      }
    } finally {
      setPosterLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LOVE SYNC Akıllı Film ve Buluşma Asistanı"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-2xl w-full rounded-3xl p-5 sm:p-6 space-y-4 max-h-[88dvh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">
              Film & Buluşma Asistanı
            </h2>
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

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#030b20]/80 border border-sky-400/20">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'chat' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            Film Asistanı
          </button>
          <button
            type="button"
            onClick={() => setTab('places')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'places' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            Buluşma Yerleri
          </button>
          <button
            type="button"
            onClick={() => setTab('poster')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'poster' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Afiş Stüdyosu
          </button>
        </div>

        {tab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0 space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs text-slate-300">
                {fastMode
                  ? 'Hızlı Yanıt Modu (Düşük Gecikme)'
                  : 'Google Arama Destekli Sinema Uzmanı'}
              </span>
              <button
                type="button"
                onClick={() => setFastMode((f) => !f)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                  fastMode
                    ? 'bg-sky-400/25 border-sky-300 text-sky-100'
                    : 'bg-sky-950/50 border-sky-400/25 text-slate-300'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-sky-300" />
                {fastMode ? 'Hızlı Mod Açık' : 'Hızlı Mod'}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3 pr-1 min-h-[220px]">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm space-y-2 ${
                      m.role === 'user'
                        ? 'bg-sky-500/25 border border-sky-400/35 text-white'
                        : 'bg-slate-900/75 border border-sky-300/20 text-slate-100'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                    {m.sources && m.sources.length > 0 && (
                      <div className="pt-1.5 border-t border-sky-400/15 flex flex-wrap gap-2">
                        {m.sources.slice(0, 4).map((src, sIdx) => (
                          <a
                            key={sIdx}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 underline"
                          >
                            <span>{src.title}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <p className="text-xs text-sky-300 px-2">Düşünülüyor...</p>
              )}
            </div>

            <form onSubmit={handleSendChat} className="flex gap-2 pt-1">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Örn: Bu gece izleyebileceğimiz 3 romantik bilim kurgu filmi öner..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
              />
              <button
                type="submit"
                disabled={!input.trim() || chatLoading}
                className="min-h-[44px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-slate-950 font-bold flex items-center justify-center cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {tab === 'places' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
            <form onSubmit={handleFindPlaces} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="Şehir veya semt + mekan türü..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-sm text-white"
              />
              <button
                type="submit"
                disabled={placeLoading}
                className="min-h-[44px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
              >
                {placeLoading ? 'Aranıyor...' : 'Haritada Bul'}
              </button>
            </form>

            {placeError && (
              <p className="text-xs text-rose-300">{placeError}</p>
            )}

            {placeAnswer && (
              <div className="glass-panel-soft rounded-2xl p-4 text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                {placeAnswer}
              </div>
            )}

            {places.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-sky-200 uppercase tracking-wider">
                  Google Maps Mekan Bağlantıları
                </h3>
                {places.map((p, idx) => (
                  <a
                    key={idx}
                    href={p.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-3.5 rounded-2xl bg-sky-950/50 hover:bg-sky-900/60 border border-sky-400/25 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{p.title}</span>
                      <ExternalLink className="w-4 h-4 text-sky-300 shrink-0" />
                    </div>
                    {p.snippet && (
                      <p className="text-xs text-slate-300 mt-1">{p.snippet}</p>
                    )}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'poster' && (
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
            <form onSubmit={handleGeneratePoster} className="space-y-3">
              <div>
                <label htmlFor="poster-mood" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Film Gecesi Teması
                </label>
                <input
                  id="poster-mood"
                  type="text"
                  value={posterMood}
                  onChange={(e) => setPosterMood(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-sm text-white"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-sky-200">
                  En-Boy Oranı Seçimi
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ASPECT_RATIOS.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`min-h-[36px] px-3 rounded-lg font-mono-tabular text-xs font-semibold cursor-pointer ${
                        aspectRatio === ratio
                          ? 'bg-sky-400 text-slate-950'
                          : 'bg-sky-950/60 text-sky-200 border border-sky-400/20'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              {posterError && <p className="text-xs text-rose-300">{posterError}</p>}

              <button
                type="submit"
                disabled={posterLoading}
                className="w-full min-h-[44px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm cursor-pointer"
              >
                {posterLoading ? 'Tasarlanıyor...' : 'Özel Film Gecesi Afişi Oluştur'}
              </button>
            </form>

            <canvas ref={canvasRef} className="hidden" />

            {posterDataUrl && (
              <div className="space-y-3 text-center">
                <img
                  src={posterDataUrl}
                  alt={posterMeta?.title || 'Film Gecesi Afişi'}
                  className="max-h-64 mx-auto rounded-2xl border border-sky-400/35 shadow-xl object-contain"
                />
                <a
                  href={posterDataUrl}
                  download={`lovesync-afis-${aspectRatio.replace(':', 'x')}.png`}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Afişi İndir ({aspectRatio})
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
