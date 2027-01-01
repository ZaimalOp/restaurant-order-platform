/**
 * The restaurant's own links (D-92). An owner may type a name, an @name or paste a whole address; what is kept is one
 * tidy form per kind, and the address on the guest's phone is always built here, so it can only lead where it says.
 */
export const LINK_KINDS = ['website', 'instagram', 'facebook', 'tiktok', 'whatsapp', 'phone'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

const SOCIAL: Record<'instagram' | 'facebook' | 'tiktok', { host: RegExp; name: RegExp; href: (name: string) => string }> = {
  instagram: { host: /^(?:www\.|m\.)?instagram\.com$/, name: /^[\w.]{1,30}$/, href: (n) => `https://www.instagram.com/${n}` },
  facebook: { host: /^(?:www\.|m\.|web\.)?(?:facebook|fb)\.com$/, name: /^[\w.-]{2,80}$/, href: (n) => `https://www.facebook.com/${n}` },
  tiktok: { host: /^(?:www\.|m\.)?tiktok\.com$/, name: /^[\w.]{2,24}$/, href: (n) => `https://www.tiktok.com/@${n}` },
};

function address(text: string): URL | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return (url.protocol === 'https:' || url.protocol === 'http:') && /^[^.\s]+(\.[^.\s]+)+$/.test(url.hostname) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** The tidy form, '' for nothing, or null when it is not a link of this kind. Tidying twice changes nothing. */
export function cleanLink(kind: LinkKind, typed: string): string | null {
  const text = typed.trim();
  if (!text) return '';
  if (kind === 'phone' || kind === 'whatsapp') {
    const wa = kind === 'whatsapp' ? address(text) : null;
    const digits = (wa && /^(?:wa\.me|api\.whatsapp\.com)$/.test(wa.hostname) ? (wa.searchParams.get('phone') ?? wa.pathname) : /[^\d\s()+.-]/.test(text) ? '' : text).replace(/\D/g, '').replace(/^00/, '');
    if (digits.length < (kind === 'whatsapp' ? 9 : 3) || digits.length > 15) return null;
    // WhatsApp only works with the country code, so a number starting with 0 would open nobody.
    if (kind === 'whatsapp') return /^0/.test(digits) ? null : `+${digits}`;
    return /^(?:\+|00)/.test(text) ? `+${digits}` : digits;
  }
  if (kind === 'website') return address(text)?.href ?? null;
  const { host, name } = SOCIAL[kind];
  const url = text.includes('/') ? address(text) : null;
  if (text.includes('/') && (!url || !host.test(url.hostname))) return null;
  const handle = (url ? (url.pathname.split('/').find(Boolean) ?? '') : text).replace(/^@/, '');
  // A Facebook page without a name of its own: facebook.com/profile.php?id=123.
  if (kind === 'facebook' && handle === 'profile.php') {
    const id = url?.searchParams.get('id');
    return id && /^\d{5,20}$/.test(id) ? id : null;
  }
  return name.test(handle) ? handle : null;
}

export function linkHref(kind: LinkKind, clean: string): string {
  if (kind === 'website') return clean;
  if (kind === 'phone') return `tel:${clean}`;
  if (kind === 'whatsapp') return `https://wa.me/${clean.replace(/\D/g, '')}`;
  return SOCIAL[kind].href(clean);
}
