import 'server-only';
import { cookies } from 'next/headers';

import { env } from '../env';
import { hmac, safeEqual } from '../ids';
import { clock } from '../time';
import { secureCookies } from './provider';

/** Second-factor proof for the founder console: a signed, user-bound cookie that lasts one working day. */
const NAME = 'platform_mfa';
const TTL_SECONDS = 12 * 3600;
const sign = (userId: string, exp: number) => hmac(env().GUEST_COOKIE_SECRET, `mfa:${userId}:${exp}`);

export async function grantMfa(userId: string): Promise<void> {
  const exp = Math.floor(clock.now().getTime() / 1000) + TTL_SECONDS;
  (await cookies()).set(NAME, `${exp}.${sign(userId, exp)}`, { httpOnly: true, secure: secureCookies(), sameSite: 'strict', path: '/', maxAge: TTL_SECONDS });
}

export async function hasMfa(userId: string): Promise<boolean> {
  const [exp, sig] = ((await cookies()).get(NAME)?.value ?? '').split('.');
  return Boolean(exp && sig && Number(exp) > clock.now().getTime() / 1000 && safeEqual(sig, sign(userId, Number(exp))));
}

/** Production always needs it. A local rehearsal needs it once the founder has set it up. */
export function mfaRequired(user: { totpConfirmedAt: Date | null }): boolean {
  const e = env();
  return Boolean(user.totpConfirmedAt) || (e.NODE_ENV === 'production' && !e.ALLOW_LOCAL_PROVIDERS);
}
