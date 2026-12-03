import 'server-only';
import { cookies } from 'next/headers';

import { env } from '../env';
import { hmac, safeEqual } from '../ids';
import { clock } from '../time';
import { secureCookies } from './provider';

/**
 * Second-factor proof: a signed, user-bound cookie. The founder console's lasts one working day; a restaurant
 * person's (D-83) lasts 30 days on that device, so owners type a code once a month per phone, not every shift.
 */
const KINDS = {
  platform: { name: 'platform_mfa', ttl: 12 * 3600, sameSite: 'strict' as const },
  staff: { name: 'staff_mfa', ttl: 30 * 86_400, sameSite: 'lax' as const },
};
type Kind = keyof typeof KINDS;
const sign = (kind: Kind, userId: string, exp: number) =>
  hmac(env().GUEST_COOKIE_SECRET, kind === 'platform' ? `mfa:${userId}:${exp}` : `staff-mfa:${userId}:${exp}`);

export async function grantMfa(userId: string, kind: Kind = 'platform'): Promise<void> {
  const k = KINDS[kind];
  const exp = Math.floor(clock.now().getTime() / 1000) + k.ttl;
  (await cookies()).set(k.name, `${exp}.${sign(kind, userId, exp)}`, { httpOnly: true, secure: secureCookies(), sameSite: k.sameSite, path: '/', maxAge: k.ttl });
}

export async function hasMfa(userId: string, kind: Kind = 'platform'): Promise<boolean> {
  const [exp, sig] = ((await cookies()).get(KINDS[kind].name)?.value ?? '').split('.');
  return Boolean(exp && sig && Number(exp) > clock.now().getTime() / 1000 && safeEqual(sig, sign(kind, userId, Number(exp))));
}

export async function forgetMfa(kind: Kind): Promise<void> {
  (await cookies()).delete(KINDS[kind].name);
}

/** Production always needs it. A local rehearsal needs it once the founder has set it up. */
export function mfaRequired(user: { totpConfirmedAt: Date | null }): boolean {
  const e = env();
  return Boolean(user.totpConfirmedAt) || (e.NODE_ENV === 'production' && !e.ALLOW_LOCAL_PROVIDERS);
}
