import 'server-only';
import '@/bootstrap';

import { cookies } from 'next/headers';

import { secureCookies } from '@/core/auth/provider';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { hmac, safeEqual } from '@/core/ids';
import type { Region } from '@/core/region';
import { clock } from '@/core/time';
import { memberWithRole } from '@/modules/identity';
import { findBranchBySlug } from '@/modules/platform';
import { issuePaneToken } from '@/pipeline/demo/pane';
import { demoOrg } from '@/pipeline/demo/seed';

/** The demo console opens with one access code, never with a restaurant login (§20.2). */
const NAME = 'demo_access';
const TTL_SECONDS = 12 * 3600;
const sign = (exp: number) => hmac(env().GUEST_COOKIE_SECRET, `demo-access:${env().DEMO_ACCESS_CODE ?? ''}:${exp}`);

export const demoConfigured = (): boolean => Boolean(env().DEMO_ACCESS_CODE);

export async function unlockDemo(code: string): Promise<boolean> {
  const expected = env().DEMO_ACCESS_CODE;
  if (!expected || !safeEqual(hmac(env().GUEST_COOKIE_SECRET, code.trim()), hmac(env().GUEST_COOKIE_SECRET, expected))) return false;
  const exp = Math.floor(clock.now().getTime() / 1000) + TTL_SECONDS;
  (await cookies()).set(NAME, `${exp}.${sign(exp)}`, { httpOnly: true, secure: secureCookies(), sameSite: 'lax', path: '/', maxAge: TTL_SECONDS });
  return true;
}

export async function demoUnlocked(): Promise<boolean> {
  if (!demoConfigured()) return false;
  const [exp, sig] = ((await cookies()).get(NAME)?.value ?? '').split('.');
  return Boolean(exp && sig && Number(exp) > clock.now().getTime() / 1000 && safeEqual(sig, sign(Number(exp))));
}

export async function assertDemoUnlocked(): Promise<void> {
  if (!(await demoUnlocked())) throw new AppError('UNAUTHENTICATED', 'Enter the demo code');
}

export const PANE_ROLES = { kitchen: 'kitchen_device', waiter: 'waiter', cashier: 'cashier', floor: 'branch_manager' } as const;
export type PaneRole = keyof typeof PANE_ROLES;
export const DEMO_BRANCH = 'gulberg';

/** A pane token names one demo staff member in one demo branch; the server refuses it anywhere else (D-20). */
export async function paneToken(role: PaneRole): Promise<{ org: string; branch: string; region: Region; token: string } | null> {
  const org = await demoOrg();
  const branch = org ? await findBranchBySlug(org.id, DEMO_BRANCH) : null;
  if (!org || !branch) return null;
  const member = await memberWithRole(org.id, branch.id, PANE_ROLES[role]);
  if (!member) return null;
  return { org: org.slug, branch: branch.slug, region: { country: org.country, currency: org.currency, timeZone: branch.timezone }, token: issuePaneToken({ orgId: org.id, branchId: branch.id, userId: member.userId, role: PANE_ROLES[role] }) };
}
