export interface DesignerSocialLink {
  id: 'instagram' | 'tiktok' | 'phone' | 'whatsapp';
  label: string;
  handle: string;
  href: string;
  openInNewTab: boolean;
}

export interface DesignerProfileConfig {
  name: string;
  signatureTr: string;
  signatureEn: string;
  instagramHandle: string;
  tiktokHandle: string;
  phoneDisplay: string;
  phoneE164: string;
  links: DesignerSocialLink[];
}

const RAW_PHONE_DIGITS = '38267933598';
const E164_PHONE = `+${RAW_PHONE_DIGITS}`;

export function isValidDesignerHref(href: string): boolean {
  if (!href || typeof href !== 'string') return false;
  return (
    href.startsWith('https://') ||
    href.startsWith('tel:+')
  );
}

const RAW_LINKS: DesignerSocialLink[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    handle: '@conibex4',
    href: 'https://www.instagram.com/conibex4/',
    openInNewTab: true,
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    handle: '@1bx07',
    href: 'https://www.tiktok.com/@1bx07',
    openInNewTab: true,
  },
  {
    id: 'phone',
    label: 'Telefon',
    handle: '+382 67 933 598',
    href: `tel:${E164_PHONE}`,
    openInNewTab: false,
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    handle: 'WhatsApp Sohbet',
    href: `https://wa.me/${RAW_PHONE_DIGITS}`,
    openInNewTab: true,
  },
];

export const designerProfile: DesignerProfileConfig = {
  name: 'Batu Kulsuz',
  signatureTr: 'LOVE SYNC, Batu Kulsuz tarafından tasarlanmıştır.',
  signatureEn: 'Designed with love by Batu Kulsuz',
  instagramHandle: 'conibex4',
  tiktokHandle: '1bx07',
  phoneDisplay: '+382 67 933 598',
  phoneE164: E164_PHONE,
  links: RAW_LINKS.filter((item) => isValidDesignerHref(item.href)),
};
