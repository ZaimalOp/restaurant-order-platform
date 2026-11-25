import 'server-only';
import '@/bootstrap';

import { QrCode } from 'lucide-react';
import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';

import { EmptyState } from '@/components/ui';
import { isAppError } from '@/core/errors';
import { LOCALE_COOKIE } from '@/core/i18n';
import { GUEST_COOKIE, guestMenu, guestState, resolveGuest } from '@/pipeline/guest';
import { GuestApp } from '@/surfaces/guest/app';

/** First paint comes from the server with the menu in it, so a slow phone shows something useful at once. */
export async function GuestPage({ token, frame }: { token: string; frame?: boolean }) {
  const t = await getTranslations('guest');
  const device = (await cookies()).get(GUEST_COOKIE)?.value ?? 'not-seen-yet';
  let data;
  try {
    const scope = await resolveGuest(token, device);
    const [state, menu] = await Promise.all([guestState(scope), guestMenu(scope)]);
    data = JSON.parse(JSON.stringify({ state, menu }));
  } catch (e) {
    if (!isAppError(e)) throw e;
    return (
      <main className="grid min-h-dvh place-items-center">
        <EmptyState icon={QrCode} title={t('qrDeadTitle')} hint={t('qrDeadHint')} />
      </main>
    );
  }
  return <GuestApp token={token} initialState={data.state} initialMenu={data.menu} product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} frame={frame} />;
}

/** The restaurant's default language applies until the guest chooses. */
export async function guestHasChosenLocale(): Promise<boolean> {
  return Boolean((await cookies()).get(LOCALE_COOKIE));
}
