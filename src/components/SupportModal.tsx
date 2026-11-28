import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  LifeBuoy,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  createSupportTicket,
  replySupportTicket,
  subscribeTicketReplies,
  subscribeUserTickets,
} from '../services/adminFirestoreService';
import type { SupportReply, SupportTicket } from '../types/lovesync';

interface SupportModalProps {
  uid: string;
  userName: string;
  onClose: () => void;
}

export const SupportModal: React.FC<SupportModalProps> = ({ uid, userName, onClose }) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replies, setReplies] = useState<SupportReply[]>([]);
  const [creating, setCreating] = useState(false);

  const [subject, setSubject] = useState('');
  const [firstMessage, setFirstMessage] = useState('');
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeUserTickets(uid, (list) => {
      setTickets(list);
      if (!selectedId && list.length > 0 && !creating) {
        setSelectedId(list[0].id);
      }
    });
    return () => unsub();
  }, [uid, selectedId, creating]);

  const activeTicket = tickets.find((t) => t.id === selectedId) || null;

  useEffect(() => {
    if (!activeTicket) {
      setReplies([]);
      return;
    }
    const unsub = subscribeTicketReplies(activeTicket.id, uid, false, setReplies);
    return () => unsub();
  }, [activeTicket?.id, uid]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!subject.trim() || !firstMessage.trim()) {
      setError('Lütfen konu ve mesaj alanlarını doldurun.');
      return;
    }
    setBusy(true);
    try {
      const id = await createSupportTicket({
        userId: uid,
        userName,
        subject,
        firstMessage,
        createdByRole: 'user',
        senderId: uid,
        senderName: userName,
      });
      setSubject('');
      setFirstMessage('');
      setCreating(false);
      setSelectedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Talep oluşturulamadı.');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim() || activeTicket.status === 'resolved') return;
    setError(null);
    setBusy(true);
    try {
      await replySupportTicket({
        ticketId: activeTicket.id,
        ticketOwnerId: uid,
        senderId: uid,
        senderName: userName,
        senderRole: 'user',
        text: replyText,
      });
      setReplyText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Yanıt gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Destek ve Yönetici İletişim Merkezi"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="glass-panel max-w-3xl w-full rounded-3xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300">
              <LifeBuoy className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                Destek & Yönetici Mesajları
              </h2>
              <p className="text-[11px] text-sky-200/75">
                Yöneticiye mesaj gönderin veya gelen bilgilendirmeleri yanıtlayın
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCreating(true);
                setSelectedId(null);
              }}
              className="min-h-[38px] px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Yeni Talep
            </button>
            <button
              type="button"
              aria-label="Kapat"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 md:grid-cols-[240px_1fr] min-h-0 overflow-hidden">
          {/* Ticket List */}
          <aside className="border-b md:border-b-0 md:border-r border-sky-400/15 p-3 space-y-2 overflow-y-auto custom-scrollbar max-h-44 md:max-h-none">
            {tickets.length === 0 ? (
              <p className="text-xs text-slate-400 p-2">
                Henüz bir destek talebiniz veya yönetici mesajınız yok.
              </p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setSelectedId(t.id);
                  }}
                  className={`w-full text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                    selectedId === t.id && !creating
                      ? 'bg-sky-500/20 border-sky-300/45'
                      : 'bg-sky-950/35 border-sky-400/15 hover:border-sky-400/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">
                      {t.subject}
                    </span>
                    <span
                      className={`text-[10px] font-semibold shrink-0 ${
                        t.status === 'resolved'
                          ? 'text-emerald-300'
                          : t.status === 'replied'
                          ? 'text-sky-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {t.status === 'resolved'
                        ? 'Çözüldü'
                        : t.status === 'replied'
                        ? 'Yanıtlandı'
                        : 'Açık'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 truncate mt-1">{t.lastMessage}</p>
                </button>
              ))
            )}
          </aside>

          {/* Conversation / New Form */}
          <div className="flex flex-col min-h-0 p-4 overflow-y-auto custom-scrollbar">
            {error && (
              <p className="mb-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-400/35 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            {creating || !activeTicket ? (
              <form onSubmit={handleCreate} className="space-y-3 my-auto">
                <div className="flex items-center gap-2 text-xs text-sky-200">
                  <MessageSquare className="w-4 h-4 text-sky-300" />
                  <span>Yeni Destek Talebi Oluştur</span>
                </div>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Konu (örn. iOS ses senkronizasyonu veya geri bildirim)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
                <textarea
                  rows={4}
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                  placeholder="Mesajınızı buraya yazın..."
                  className="w-full p-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white resize-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] px-5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-60 text-slate-950 font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {busy ? 'Gönderiliyor...' : 'Yöneticiye Gönder'}
                </button>
              </form>
            ) : (
              <div className="flex flex-col h-full min-h-[260px]">
                <div className="pb-3 border-b border-sky-400/15 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-white">
                      {activeTicket.subject}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Talep Kodu: <span className="font-mono-tabular">{activeTicket.id}</span>
                    </p>
                  </div>
                  {activeTicket.status === 'resolved' && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      Çözüldü
                    </span>
                  )}
                </div>

                <div className="flex-1 py-3 space-y-2.5 overflow-y-auto custom-scrollbar">
                  {replies.map((rep) => {
                    const isAdminReply = rep.senderRole === 'admin';
                    return (
                      <div
                        key={rep.id}
                        className={`p-3 rounded-2xl text-xs sm:text-sm max-w-[88%] ${
                          isAdminReply
                            ? 'bg-sky-500/20 border border-sky-400/35 text-sky-50 mr-auto'
                            : 'bg-slate-800/75 border border-slate-600/35 text-slate-100 ml-auto'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold mb-1 text-sky-300">
                          {isAdminReply && <ShieldCheck className="w-3.5 h-3.5" />}
                          <span>{isAdminReply ? 'LOVE SYNC Yönetici' : rep.senderName}</span>
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap break-words">{rep.text}</p>
                      </div>
                    );
                  })}
                </div>

                {activeTicket.status !== 'resolved' && (
                  <form onSubmit={handleReply} className="pt-2 border-t border-sky-400/15 flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Yanıt yazın..."
                      className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-xs sm:text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy || !replyText.trim()}
                      className="min-h-[42px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Gönder
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
