import '@fontsource-variable/inter/wght.css';
import './globals.css';

import { cookies } from 'next/headers';

import { dirOf, isLocale, LOCALE_COOKIE } from '@/core/i18n';
import { pickMessages } from '@/core/i18n/messages';

export default async function GlobalNotFound() {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(c) ? c : 'en';
  const m = (await pickMessages(locale, ['common'])).common as Record<string, string>;
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body>
        <main className="grid min-h-dvh place-items-center p-6 text-center">
          <div>
            <h1 className="text-2xl font-bold">{m.notFoundTitle}</h1>
            <p className="mt-2 text-muted">{m.notFoundHint}</p>
          </div>
        </main>
      </body>
    </html>
  );
}
