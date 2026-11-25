import type { Metadata } from 'next';

import type { Locale } from '@/core/i18n';
import { marketingText, product } from '@/surfaces/marketing/site';

export const siteUrl = (): string => process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

export async function siteMetadata(locale: Locale): Promise<Metadata> {
  const t = await marketingText(locale);
  const title = `${product()}: ${t('meta.title')}`;
  const path = locale === 'ur' ? '/ur' : '/';
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: title, template: `%s | ${product()}` },
    description: t('meta.description'),
    alternates: { canonical: path, languages: { en: '/', ur: '/ur' } },
    openGraph: { type: 'website', title, description: t('meta.description'), url: path, siteName: product(), locale: locale === 'ur' ? 'ur_PK' : 'en_PK' },
    twitter: { card: 'summary_large_image' },
  };
}
