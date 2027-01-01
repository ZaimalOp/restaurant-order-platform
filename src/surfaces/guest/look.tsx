'use client';

import { Globe, MessageCircle, Phone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode, SVGProps } from 'react';

import { cn } from '@/components/ui';
import { LINK_KINDS, linkHref, type Design, type GuestDesign, type LinkKind } from '@/modules/config/client';

/** Shared by the guest app and the Design page's small pictures (D-92). */
export const PATTERN: Record<Design['banner']['pattern'], string> = {
  stars: 'star-lattice',
  dots: 'pattern-dots',
  checks: 'pattern-checks',
  waves: 'pattern-waves',
  none: '',
};

const LOGO: Record<Design['header']['logo'], string> = {
  square: 'size-10 rounded-xl object-cover',
  circle: 'size-10 rounded-full object-cover',
  wide: 'h-10 w-auto max-w-36 object-contain',
};

export function Logo({ src, shape, className }: { src: string; shape: Design['header']['logo']; className?: string }) {
  return <img src={src} alt="" className={cn('shrink-0', LOGO[shape], className)} />;
}

const Glyph = (p: SVGProps<SVGSVGElement>) => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p} />;
const ICONS: Record<LinkKind, (p: { className: string }) => ReactNode> = {
  website: (p) => <Globe aria-hidden {...p} />,
  instagram: (p) => (
    <Glyph fill="none" stroke="currentColor" strokeWidth={2} {...p}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
    </Glyph>
  ),
  facebook: (p) => (
    <Glyph {...p}>
      <path d="M14 8.5V6.8c0-.8.5-1.3 1.4-1.3H17V2.2C16.5 2.1 15.7 2 14.8 2 12.1 2 10.4 3.6 10.4 6.4v2.1H7.5V12h2.9v10H14V12h2.8l.5-3.5z" />
    </Glyph>
  ),
  tiktok: (p) => (
    <Glyph {...p}>
      <path d="M16.5 2h-3.4v13.6a2.7 2.7 0 1 1-2.7-2.7c.3 0 .5 0 .8.1V9.5a6.2 6.2 0 1 0 5.3 6.1V8.7a7.6 7.6 0 0 0 4.5 1.4V6.7a4.6 4.6 0 0 1-4.5-4.7z" />
    </Glyph>
  ),
  whatsapp: (p) => <MessageCircle aria-hidden {...p} />,
  phone: (p) => <Phone aria-hidden {...p} />,
};
export const LinkIcon = ({ kind, className }: { kind: LinkKind; className: string }) => ICONS[kind]({ className });

/** The restaurant's own links at the end of its menu and under its receipts. */
export function RestaurantLinks({ links, className }: { links: GuestDesign['links']; className?: string }) {
  const t = useTranslations('guest.links');
  const locale = useLocale();
  const on = LINK_KINDS.filter((k) => links[k]);
  if (!on.length) return null;
  return (
    <nav aria-label={t('title')} className={cn('flex flex-wrap justify-center gap-2 px-4', className)}>
      {on.map((k) => (
        <a key={k} href={linkHref(k, links[k])} {...(k === 'phone' ? {} : { target: '_blank', rel: 'noopener noreferrer' })} className="press flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-card px-4 text-sm font-semibold text-ink">
          <LinkIcon kind={k} className="size-5 text-brand-strong" />
          <span dir={k === 'phone' && locale === 'ur' ? 'ltr' : undefined}>{k === 'phone' ? links.phone : t(k)}</span>
        </a>
      ))}
    </nav>
  );
}
