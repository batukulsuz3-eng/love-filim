import React, { useState } from 'react';
import { Check, Copy, Link2, MessageCircle, Users, X } from 'lucide-react';
import { buildInviteUrl, buildWhatsAppShareUrl } from '../utils/roomUtils';

interface InviteModalProps {
  roomId: string;
  onOpenContacts: () => void;
  onClose: () => void;
}

export const InviteModal: React.FC<InviteModalProps> = ({
  roomId,
  onOpenContacts,
  onClose,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const inviteUrl = buildInviteUrl(roomId);
  const whatsAppHref = buildWhatsAppShareUrl(roomId, inviteUrl);

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const input = document.createElement('textarea');
        input.value = text;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
    } catch {
      // Ignore clipboard failure
    }
    if (which === 'code') {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Odaya Sevgilini Davet Et"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-md w-full rounded-3xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link2 className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">Oda Daveti</h2>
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

        <p className="text-xs sm:text-sm text-slate-300">
          Oda kodunu veya davet bağlantısını sevgilinle paylaş. Bağlantı yalnızca oda kodunu içerir, gizli oturum anahtarı taşımaz.
        </p>

        {/* Room Code Box */}
        <div className="glass-panel-soft rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-sky-200/75 uppercase tracking-wider">Oda Kodu</p>
            <p className="font-mono-tabular text-xl font-bold text-white tracking-wider">
              {roomId}
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(roomId, 'code')}
            className="min-h-[42px] px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedCode ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
            {copiedCode ? 'Kopyalandı' : 'Kodu Kopyala'}
          </button>
        </div>

        {/* Shareable Link */}
        <div className="space-y-2">
          <label htmlFor="invite-link-field" className="block text-xs font-medium text-sky-200">
            Paylaşılabilir Davet Bağlantısı
          </label>
          <div className="flex gap-2">
            <input
              id="invite-link-field"
              type="text"
              readOnly
              value={inviteUrl}
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-slate-200 font-mono-tabular"
            />
            <button
              type="button"
              onClick={() => copyText(inviteUrl, 'link')}
              className="min-h-[44px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedLink ? 'Kopyalandı' : 'Kopyala'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-sky-200/75 leading-relaxed rounded-xl bg-sky-950/50 border border-sky-400/20 px-3 py-2">
          iPhone WhatsApp veya Instagram içi tarayıcı Google girişini kısıtlarsa sağ alttaki simgeden <strong>Safari’de Aç</strong> seçilebilir.
        </p>

        {/* Share channels */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <a
            href={whatsAppHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[46px] rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp ile Gönder
          </a>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenContacts();
            }}
            className="min-h-[46px] rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Users className="w-4 h-4" />
            Google Kişiler’den Seç
          </button>
        </div>
      </div>
    </div>
  );
};
