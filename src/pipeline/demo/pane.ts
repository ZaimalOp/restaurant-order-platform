import 'server-only';
import { z } from 'zod';

import { env } from '@/core/env';
import { hmac, safeEqual } from '@/core/ids';
import { clock } from '@/core/time';

/**
 * Demo-console pane tokens (§20.2, D-20). One browser holds one staff login, so each pane sends a
 * short-lived signed token naming one demo staff member. The server accepts it only for the demo
 * restaurant it names, and only while that restaurant has is_demo = true (checked in staffContext).
 */
const claims = z.object({ orgId: z.string(), branchId: z.string(), userId: z.string(), role: z.string(), exp: z.number() });
export type PaneClaims = z.infer<typeof claims>;

const PREFIX = 'pane1.';
const sign = (body: string) => hmac(env().GUEST_COOKIE_SECRET, `pane:${body}`);

export function issuePaneToken(c: Omit<PaneClaims, 'exp'>, ttlSeconds = 12 * 3600): string {
  const body = Buffer.from(JSON.stringify({ ...c, exp: Math.floor(clock.now().getTime() / 1000) + ttlSeconds })).toString('base64url');
  return `${PREFIX}${body}.${sign(body)}`;
}

export function readPaneToken(token: string | null | undefined): PaneClaims | null {
  if (!token?.startsWith(PREFIX)) return null;
  const [body, sig] = token.slice(PREFIX.length).split('.');
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  try {
    const c = claims.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    return c.exp > clock.now().getTime() / 1000 ? c : null;
  } catch {
    return null;
  }
}
