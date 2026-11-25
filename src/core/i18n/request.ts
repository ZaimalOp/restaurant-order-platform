import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { isLocale, LOCALE_COOKIE } from './index';
import { loadMessages } from './messages';

/** App, guest and staff pages follow the locale cookie. Marketing pages pass their locale explicitly. */
export default getRequestConfig(async () => {
  const v = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(v) ? v : 'en';
  return { locale, messages: await loadMessages(locale), timeZone: 'Asia/Karachi' };
});
