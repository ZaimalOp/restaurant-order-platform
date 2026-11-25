import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/noto-naskh-arabic/wght.css';
import '../globals.css';

import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';

import { Toaster } from '@/components/ui/toast';
import { dirOf, type Locale } from '@/core/i18n';
import { pickMessages, type Namespace } from '@/core/i18n/messages';

/** Shared <html> for every app area. Each area has its own root layout so it ships only its own text and code. */
export async function Root({ locale, namespaces, className, children }: { locale: Locale; namespaces: readonly Namespace[]; className?: string; children: ReactNode }) {
  const messages = await pickMessages(locale, namespaces);
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body className={className}>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Karachi">
          {children}
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
