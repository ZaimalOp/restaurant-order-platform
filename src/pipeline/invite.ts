import 'server-only';

import { writePlatformAudit } from '@/core/audit';
import { withTx } from '@/core/db';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { hmac, safeEqual } from '@/core/ids';
import { clock } from '@/core/time';
import type { PlatformActor } from '@/modules/platform';

/** How long an invitation link opens the sign-up page. */
export const INVITE_DAYS = 14;

/**
 * Trials are by invitation (D-88). The link carries its end time and a signature over that time and the invited
 * email, so nothing is stored, the link does not show the email, and it works for nobody else. One email signs up
 * only once (`selfSignup` refuses a second time), so a link makes one restaurant at most.
 */
const sign = (what: string, value: string) => hmac(env().GUEST_COOKIE_SECRET, `trial-invite|${what}|${value}`);
const clean = (email: string) => email.trim().toLowerCase();

export function makeInvite(email: string): { token: string; until: Date } {
  const until = new Date(clock.now().getTime() + INVITE_DAYS * 86_400_000);
  const end = String(Math.floor(until.getTime() / 1000));
  return { token: [end, sign('link', end), sign('email', `${end}|${clean(email)}`)].join('.'), until };
}

/** The founder invites one owner; the platform audit log keeps who was invited, never the link. */
export async function inviteToTrial(actor: PlatformActor, email: string): Promise<{ path: string; until: Date }> {
  const { token, until } = makeInvite(email);
  await withTx((tx) => writePlatformAudit(tx, actor, { action: 'trial.invite', entityType: 'invite', after: { email: clean(email), until } }));
  return { path: `/app/signup?invite=${token}`, until };
}

/** What the sign-up page shows, before anyone types an email. */
export function inviteState(token: string | undefined): 'ok' | 'expired' | 'none' {
  const [end, link, email, ...rest] = (token ?? '').split('.');
  if (!end || !link || !email || rest.length || !safeEqual(link, sign('link', end))) return 'none';
  return Number(end) * 1000 > clock.now().getTime() ? 'ok' : 'expired';
}

/** Refuses a sign-up without an invitation for this very email address. */
export function requireInvite(token: string | undefined, email: string): void {
  const [end, , mark] = (token ?? '').split('.');
  if (inviteState(token) !== 'ok' || !safeEqual(mark, sign('email', `${end}|${clean(email)}`)))
    throw new AppError('INVITE_INVALID', 'No valid invitation for this email');
}
