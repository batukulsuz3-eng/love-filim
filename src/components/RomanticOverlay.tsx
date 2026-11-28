import React from 'react';
import { Heart, Sparkles } from 'lucide-react';

export interface FloatingRomanticItem {
  id: string;
  kind: 'heart' | 'hug' | 'kiss' | 'love_note';
  senderName: string;
  note?: string;
  offsetX: number;
}

interface RomanticOverlayProps {
  items: FloatingRomanticItem[];
}

export const RomanticOverlay: React.FC<RomanticOverlayProps> = ({ items }) => {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="absolute inset-0 pointer-events-none overflow-hidden z-20 flex items-end justify-center pb-14"
    >
      {items.map((item) => (
        <div
          key={item.id}
          style={
            {
              left: `${50 + item.offsetX}%`,
              '--drift-x': `${item.offsetX > 0 ? 18 : -18}px`,
            } as React.CSSProperties
          }
          className="absolute bottom-12 -translate-x-1/2 animate-float-reaction flex flex-col items-center gap-1"
        >
          {item.kind === 'heart' && (
            <div className="w-12 h-12 rounded-full bg-sky-500/25 backdrop-blur-md border border-sky-300/50 flex items-center justify-center shadow-[0_0_25px_rgba(56,189,248,0.5)]">
              <Heart className="w-6 h-6 text-sky-300 fill-sky-400" />
            </div>
          )}
          {item.kind === 'hug' && (
            <div className="px-4 py-2 rounded-2xl bg-sky-950/85 backdrop-blur-md border border-sky-300/45 text-sm font-semibold text-sky-100 shadow-lg flex items-center gap-2 whitespace-nowrap">
              <span aria-hidden="true">🤗</span>
              <span>{item.senderName} sımsıkı sarıldı</span>
            </div>
          )}
          {item.kind === 'kiss' && (
            <div className="px-4 py-2 rounded-2xl bg-sky-950/85 backdrop-blur-md border border-sky-300/45 text-sm font-semibold text-sky-100 shadow-lg flex items-center gap-2 whitespace-nowrap">
              <span aria-hidden="true">😘</span>
              <span>{item.senderName} öpücük gönderdi</span>
            </div>
          )}
          {item.kind === 'love_note' && (
            <div className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500/35 to-blue-600/35 backdrop-blur-md border border-sky-200/55 text-sm font-bold text-white shadow-[0_0_28px_rgba(56,189,248,0.4)] flex items-center gap-2 whitespace-nowrap">
              <Sparkles className="w-4 h-4 text-sky-200" />
              <span>{item.note || 'Seni seviyorum 💙'}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
