import 'server-only';

import { authProvider } from '@/core/auth/provider';
import { AppError } from '@/core/errors';
import type { RequestMeta } from './context';
import { randomToken } from '@/core/ids';
import { log } from '@/core/logging';
import type { CountryCode } from '@/core/region';
import { clock } from '@/core/time';
import type { PresetKey } from '@/modules/config';
import { requireInvite } from './invite';
import { createRestaurant } from './setup';

export const TRIAL_DAYS = 14;
/** Who created a self-sign-up restaurant, in the platform audit log: nobody from the platform (D-70). */
const SELF = { userId: '00000000-0000-0000-0000-000000000000', name: 'Self sign-up' };

export interface SignupInput {
  restaurant: string;
  branch: string;
  ownerName: string;
  email: string;
  password: string;
  phone: string;
  tables: number;
  /** Decides the currency and the choice of time zones (D-89). */
  country: CountryCode;
  timeZone?: string;
  kind: PresetKey;
  /** From the link the founder sent (D-88). */
  invite: string;
}

/** A restaurant code people can type: from the name, with a short random end so two "Cafe Lahore"s never clash. */
export function slugFor(name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'restaurant';
  return `${base}-${randomToken(4)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, 'x')
    .slice(0, 5)}`;
}

/**
 * An invited restaurant starts on its own (D-70, D-88): a 14-day trial with its own tables, the owner signed in,
 * guest ordering off until the owner presses Go live on the Getting started page. An email that already has a login
 * is refused (it would otherwise attach a stranger's account to a new restaurant).
 */
export async function selfSignup(meta: RequestMeta, i: SignupInput): Promise<{ orgSlug: string; branchSlug: string }> {
  requireInvite(i.invite, i.email);
  const email = i.email.trim().toLowerCase();
  if (await authProvider().findUserByEmail(email))
    throw new AppError('DUPLICATE', 'This email already has an account. Log in instead.');
  const { org, branch } = await createRestaurant(SELF, meta, {
    org: {
      slug: slugFor(i.restaurant),
      name: i.restaurant.trim(),
      country: i.country,
      planCode: 'trial',
      status: 'trial',
      trialEndsAt: new Date(clock.now().getTime() + TRIAL_DAYS * 86_400_000),
    },
    branch: {
      slug: 'main',
      name: i.branch.trim(),
      phone: i.phone.trim(),
      preset: i.kind,
      timeZone: i.timeZone,
      configPatch: { ordering: { qrOrderingEnabled: false } },
    },
    owner: { displayName: i.ownerName.trim(), email, password: i.password, phone: i.phone.trim() },
    areas: [{ nameEn: 'Main hall', nameUr: 'مین ہال', prefix: '', from: 1, count: i.tables, seats: 4 }],
  });
  log.info('self sign-up', { org_id: org.id, tables: i.tables });
  return { orgSlug: org.slug, branchSlug: branch.slug };
}
