import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Heart, Send, Smile } from 'lucide-react';
import type { ChatMessage, RoomParticipant } from '../types/lovesync';

const QUICK_EMOJIS = ['💙', '😘', '🤗', '🍿', '🎬', '✨', '😍', '🥺'];

interface ChatPanelProps {
  messages: ChatMessage[];
  currentUid: string;
  partner: RoomParticipant | null;
  onSendMessage: (text: string, kind?: 'text' | 'love') => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  onMarkVisibleRead: (messages: ChatMessage[]) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  currentUid,
  partner,
  onSendMessage,
  onTypingChange,
  onMarkVisibleRead,
}) => {
  const [text, setText] = useState('');
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [sending, setSending] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (messages.length > 0 && threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
    const unreadFromPartner = messages.filter(
      (m) => m.senderId !== currentUid && !m.readBy.includes(currentUid)
    );
    if (unreadFromPartner.length > 0) {
      onMarkVisibleRead(unreadFromPartner);
    }
  }, [messages, currentUid, onMarkVisibleRead]);

  const handleInputChange = (val: string) => {
    setText(val);
    onTypingChange(val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      onTypingChange(false);
    }, 2400);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      setText('');
      onTypingChange(false);
      await onSendMessage(trimmed, 'text');
    } finally {
      setSending(false);
    }
  };

  const formatMsgTime = (msg: ChatMessage) => {
    if (msg.localTimestampMs) {
      return new Date(msg.localTimestampMs).toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    const ts = msg.createdAt as { toDate?: () => Date } | undefined;
    if (ts && typeof ts.toDate === 'function') {
      return ts.toDate().toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return 'Şimdi';
  };

  return (
    <section
      aria-label="Oda Sohbeti"
      className="glass-panel rounded-2xl flex flex-col h-[360px] lg:h-full lg:min-h-[480px] overflow-hidden"
    >
      {/* Chat Header */}
      <div className="px-4 py-3 border-b border-sky-400/20 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-bold text-white">Canlı Sohbet</h2>
          <span className="text-xs text-slate-400 font-mono-tabular">
            ({messages.length})
          </span>
        </div>

        <button
          type="button"
          onClick={() => onSendMessage('Seni seviyorum 💙', 'love')}
          className="min-h-[34px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Heart className="w-3.5 h-3.5 text-sky-300 fill-sky-400/50" />
          Seni Seviyorum
        </button>
      </div>

      {/* Messages Thread */}
      <div
        ref={threadRef}
        className="flex-1 overflow-y-auto custom-scrollbar p-3.5 space-y-3"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 px-4">
            <p>Henüz mesaj yok. Film başlarken sevgiline ilk mesajını gönder 💙</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === currentUid;
            const isReadByPartner = msg.readBy.length >= 2;
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2.5 ${
                  isMine ? 'justify-end' : 'justify-start'
                }`}
              >
                {!isMine && (
                  msg.senderPhoto ? (
                    <img
                      src={msg.senderPhoto}
                      alt={msg.senderName}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover border border-sky-300/35 shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-sky-500/25 border border-sky-400/35 flex items-center justify-center text-xs font-bold text-sky-100 shrink-0">
                      {msg.senderName.slice(0, 1).toUpperCase()}
                    </div>
                  )
                )}

                <div
                  className={`max-w-[78%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    msg.kind === 'love'
                      ? 'bg-gradient-to-r from-sky-500/35 to-blue-600/35 border border-sky-300/45 text-white'
                      : isMine
                      ? 'bg-sky-500/25 border border-sky-400/35 text-white'
                      : 'bg-slate-900/75 border border-sky-300/20 text-slate-100'
                  }`}
                >
                  {!isMine && (
                    <p className="text-[11px] font-semibold text-sky-300 mb-0.5">
                      {msg.senderName}
                    </p>
                  )}
                  <p className="leading-snug break-words">{msg.text}</p>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-sky-200/70 font-mono-tabular">
                    <span>{formatMsgTime(msg)}</span>
                    {isMine && (
                      isReadByPartner ? (
                        <CheckCheck className="w-3.5 h-3.5 text-sky-300" aria-label="Okundu" />
                      ) : (
                        <Check className="w-3.5 h-3.5 text-slate-400" aria-label="Gönderildi" />
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {partner?.isTyping && (
          <div className="flex items-center gap-2 text-xs text-sky-300/90 pl-1">
            <span>{partner.displayName} yazıyor...</span>
          </div>
        )}
      </div>

      {/* Quick Emoji Picker */}
      {showEmojiBar && (
        <div className="px-3 py-2 border-t border-sky-400/15 bg-[#040d26]/90 flex items-center gap-1.5 overflow-x-auto">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleInputChange(`${text}${emoji}`)}
              className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-sky-500/20 text-base flex items-center justify-center cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Keyboard-friendly Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-3 border-t border-sky-400/20 bg-[#030a1e]/85 flex items-center gap-2"
      >
        <button
          type="button"
          aria-label="Emoji ekle"
          onClick={() => setShowEmojiBar((prev) => !prev)}
          className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-sky-500/20 text-sky-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Smile className="w-5 h-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder="Sevgiline bir mesaj yaz..."
          maxLength={1000}
          className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-sky-950/55 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white placeholder:text-slate-400"
        />

        <button
          type="submit"
          aria-label="Mesaj Gönder"
          disabled={!text.trim() || sending}
          className="min-h-[42px] min-w-[42px] px-3.5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-slate-950 font-bold flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
};
