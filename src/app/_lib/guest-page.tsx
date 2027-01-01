import 'server-only';
import '@/bootstrap';

import { cookies } from 'next/headers';

import { DeadQrState } from '@/components/state-pages';
import { isAppError } from '@/core/errors';
import { LOCALE_COOKIE } from '@/core/i18n';
import { RegionProvider } from '@/core/region/client';
import { GUEST_COOKIE, guestMenu, guestState, resolveGuest } from '@/pipeline/guest';
import { GuestApp } from '@/surfaces/guest/app';

/** First paint comes from the server with the menu in it, so a slow phone shows something useful at once. */
export async function GuestPage({ token, frame }: { token: string; frame?: boolean }) {
  const device = (await cookies()).get(GUEST_COOKIE)?.value ?? 'not-seen-yet';
  let data;
  try {
    const scope = await resolveGuest(token, device);
    const [state, menu] = await Promise.all([guestState(scope), guestMenu(scope)]);
    data = JSON.parse(JSON.stringify({ state, menu }));
  } catch (e) {
    if (!isAppError(e)) throw e;
    return <DeadQrState />;
  }
  return (
    <RegionProvider region={data.state.restaurant.region}>
      <GuestApp token={token} initialState={data.state} initialMenu={data.menu} product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} frame={frame} />
    </RegionProvider>
  );
}

/** The restaurant's default language applies until the guest chooses. */
export async function guestHasChosenLocale(): Promise<boolean> {
  return Boolean((await cookies()).get(LOCALE_COOKIE));
}
