import React from 'react';
import { Phone, MessageCircle } from 'lucide-react';
import { designerProfile } from '../config/designerProfile';

const InstagramIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4" stroke="currentColor" strokeWidth="1.9">
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

const TikTokIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15.2a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.8a8.18 8.18 0 0 0 4.76 1.52V6.87a4.84 4.84 0 0 1-1-.18Z" />
  </svg>
);

export const DesignerFooter: React.FC = () => {
  const renderIcon = (id: string) => {
    switch (id) {
      case 'instagram':
        return <InstagramIcon />;
      case 'tiktok':
        return <TikTokIcon />;
      case 'phone':
        return <Phone className="w-4 h-4" />;
      case 'whatsapp':
        return <MessageCircle className="w-4 h-4" />;
      default:
        return null;
    }
  };

  return (
    <footer className="relative z-10 w-full mt-auto pt-4 pb-5 px-4">
      <div className="max-w-5xl mx-auto glass-panel-soft rounded-2xl px-5 py-4 sm:px-7 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="text-center md:text-left space-y-1">
          <p className="font-display text-sm sm:text-base font-semibold tracking-wide designer-neon-shimmer">
            {designerProfile.signatureTr}
          </p>
          <p className="text-xs text-sky-200/75 tracking-wider">
            {designerProfile.signatureEn}
          </p>
        </div>

        <nav
          aria-label="Tasarımcı iletişim bağlantıları"
          className="flex flex-wrap items-center justify-center gap-2.5"
        >
          {designerProfile.links.map((link) => (
            <a
              key={link.id}
              href={link.href}
              {...(link.openInNewTab
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
              aria-label={`${link.label}: ${link.handle}`}
              className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-950/55 hover:bg-sky-500/20 active:scale-[0.97] border border-sky-400/25 hover:border-sky-300/60 text-xs font-medium text-sky-100 transition-all duration-200 shadow-[0_0_16px_rgba(56,189,248,0.12)] hover:shadow-[0_0_22px_rgba(56,189,248,0.35)] whitespace-nowrap shrink-0"
            >
              <span className="text-sky-300">{renderIcon(link.id)}</span>
              <span>{link.label}</span>
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
};
