import React, { useState } from 'react';
import { Check, Copy, Search, Send, Users, X, AlertCircle } from 'lucide-react';
import { fetchGoogleContacts } from '../services/contactsService';
import type { ContactPerson } from '../types/lovesync';
import { buildInviteUrl, buildWhatsAppShareUrl } from '../utils/roomUtils';

interface ContactsInviteModalProps {
  roomId: string;
  onClose: () => void;
}

export const ContactsInviteModal: React.FC<ContactsInviteModalProps> = ({
  roomId,
  onClose,
}) => {
  const [contacts, setContacts] = useState<ContactPerson[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const inviteUrl = buildInviteUrl(roomId);

  const handleLoadContacts = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchGoogleContacts();
      setContacts(list);
      setLoadedOnce(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google Kişiler listesi alınamadı.'
      );
    } finally {
      setLoading(false);
    }
  };

  const filtered = contacts.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.email && c.email.toLowerCase().includes(q)) ||
      (c.phone && c.phone.toLowerCase().includes(q))
    );
  });

  const handleCopyInvite = async (id: string) => {
    await navigator.clipboard.writeText(
      `LOVE SYNC sinema odamıza katıl! Oda Kodu: ${roomId} — ${inviteUrl}`
    );
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Google Kişiler ile Davet Et"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-lg w-full rounded-3xl p-6 space-y-4 max-h-[85dvh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">
              Google Kişiler’den Davet Et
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

        {!loadedOnce && (
          <div className="glass-panel-soft rounded-2xl p-5 text-center space-y-3">
            <p className="text-sm text-slate-200">
              Google Kişiler listenizden sevgilinizi seçip tek dokunuşla WhatsApp üzerinden oda daveti gönderebilirsiniz.
            </p>
            <button
              type="button"
              onClick={handleLoadContacts}
              disabled={loading}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Kişiler Yükleniyor...' : 'Google Kişiler’i Bağla'}
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-rose-950/70 border border-rose-400/40 p-3.5 text-xs text-rose-100 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loadedOnce && (
          <>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="İsim, telefon veya e-posta ara..."
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white placeholder:text-slate-400"
              />
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2 pr-1">
              {filtered.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  Eşleşen kişi bulunamadı.
                </p>
              ) : (
                filtered.map((person) => (
                  <div
                    key={person.resourceName}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {person.photoUrl ? (
                        <img
                          src={person.photoUrl}
                          alt={person.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-sky-300/35 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sm font-bold text-sky-200 shrink-0">
                          {person.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {person.name}
                        </p>
                        <p className="text-xs text-slate-300 truncate">
                          {person.phone || person.email || 'İletişim bilgisi yok'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {person.phone && (
                        <a
                          href={buildWhatsAppShareUrl(roomId, inviteUrl, person.phone)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(person.resourceName)}
                        aria-label={`${person.name} için davet linkini kopyala`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-100 cursor-pointer"
                      >
                        {copiedId === person.resourceName ? (
                          <Check className="w-4 h-4 text-emerald-300" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
