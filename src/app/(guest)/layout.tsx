import '@fontsource-variable/bricolage-grotesque/wght.css';

import type { Metadata, Viewport } from 'next';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

import type { Locale } from '@/core/i18n';
import { Root } from '../_lib/root';

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function GuestRoot({ children }: { children: ReactNode }) {
  const locale = (await getLocale()) as Locale;
  return (
    <Root locale={locale} namespaces={['common', 'errors', 'guest']}>
      {children}
    </Root>
  );
}
