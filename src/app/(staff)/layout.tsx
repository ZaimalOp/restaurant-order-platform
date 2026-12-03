import '@fontsource-variable/bricolage-grotesque/wght.css';

import type { Metadata, Viewport } from 'next';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

import type { Locale } from '@/core/i18n';
import { Root } from '../_lib/root';

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_PRODUCT_NAME,
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1766d6',
};

export default async function StaffRoot({ children }: { children: ReactNode }) {
  const locale = (await getLocale()) as Locale;
  return (
    <Root
      locale={locale}
      namespaces={[
        'common',
        'errors',
        'staff',
        'kitchen',
        'waiter',
        'cashier',
        'floor',
        'admin',
        'platform',
        'demo',
        'analytics',
        'guest',
        'office',
      ]}
    >
      {children}
    </Root>
  );
}
