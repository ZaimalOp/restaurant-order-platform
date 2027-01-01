import { beforeAll, describe, expect, it } from 'vitest';

import { authProvider } from '@/core/auth/provider';
import { completePasswordReset, requestPasswordReset } from '@/core/auth/reset';
import { db, rawSql } from '@/core/db';
import { passwordResets } from '@/core/db/schema';
import { sha256 } from '@/core/ids';
import { clock } from '@/core/time';
import { getConfig } from '@/modules/config';
import { listTables } from '@/modules/floor';
import { findOrgBySlug } from '@/modules/platform';
import { staffContext } from '@/pipeline/context';
import { INVITE_DAYS, inviteState, inviteToTrial, makeInvite } from '@/pipeline/invite';
import { goLive } from '@/pipeline/setup';
import { selfSignup, slugFor } from '@/pipeline/signup';
import { requireBranch } from '@/core/tenant';
import { seedPlans } from '../../scripts/lib-plans';

beforeAll(() => seedPlans());

const meta = { requestId: 'test-signup', ipHash: 'x' };
const unique = () => `owner-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;

/** An invited restaurant starts on its own (D-70, D-88). */
describe('self sign-up', () => {
  it('makes a 14-day trial with its tables, ordering off, and an owner who can log in', async () => {
    const email = unique();
    const made = await selfSignup(meta, {
      restaurant: 'Chai Khana Lahore',
      branch: 'Gulberg',
      ownerName: 'Sana',
      email,
      password: 'a-long-password-1',
      phone: '0300 1234567',
      tables: 6,
      country: 'PK',
      kind: 'cafe_simple',
      invite: makeInvite(email).token,
    });
    expect(made.orgSlug).toMatch(/^chai-khana-lahore-[a-z0-9]{5}$/);
    const org = (await findOrgBySlug(made.orgSlug))!;
    expect(org.status).toBe('trial');
    expect(org.trialEndsAt!.getTime() - clock.now().getTime()).toBeGreaterThan(13 * 86_400_000);
    const user = await authProvider().signIn(email, 'a-long-password-1');
    expect(user?.email).toBe(email);
    const ctx = requireBranch(
      await staffContext({ userId: user!.userId }, made.orgSlug, made.branchSlug, { requestId: 't' }),
    );
    expect(ctx.actor.type === 'staff' && ctx.actor.roleKey).toBe('org_owner');
    expect((await listTables(ctx)).filter((t) => t.kind === 'dine_in')).toHaveLength(6);
    expect((await getConfig(ctx)).config.ordering.qrOrderingEnabled).toBe(false);
    // Go live needs a published menu.
    await expect(goLive(ctx)).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses an email that already has a login, and two restaurants of the same name get different codes', async () => {
    const email = unique();
    await selfSignup(meta, {
      restaurant: 'Same Name',
      branch: 'Main',
      ownerName: 'A',
      email,
      password: 'a-long-password-1',
      phone: '03001234567',
      tables: 1,
      country: 'PK',
      kind: 'cafe_simple',
      invite: makeInvite(email).token,
    });
    await expect(
      selfSignup(meta, {
        restaurant: 'Other',
        branch: 'Main',
        ownerName: 'B',
        email: email.toUpperCase(),
        password: 'another-password',
        phone: '03001234567',
        tables: 1,
        country: 'PK',
        kind: 'cafe_simple',
        invite: makeInvite(email).token,
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE' });
    expect(slugFor('Same Name')).not.toBe(slugFor('Same Name'));
    expect(slugFor('کیفے')).toMatch(/^restaurant-/);
  });
});

/** Trials are by invitation (D-88): the server refuses everyone else, whatever the page shows. */
describe('trial invitations', () => {
  const details = {
    restaurant: 'Invited Cafe',
    branch: 'Main',
    ownerName: 'I',
    password: 'a-long-password-1',
    phone: '+44 20 7946 0000',
    tables: 1,
    country: 'PK' as const,
    kind: 'cafe_simple' as const,
  };
  const orgs = async () => (await rawSql()<{ n: number }[]>`select count(*)::int as n from organizations`)[0].n;

  it('refuses no link, a changed link and a link made for another email, and makes nothing', async () => {
    const email = unique();
    const { token } = makeInvite(email);
    const [end, link, mark] = token.split('.');
    const later = String(Number(end) + 86_400);
    const other = makeInvite(unique()).token;
    const before = await orgs();
    for (const invite of ['', 'x', 'a.b.c', `${end}.${link}.`, `${later}.${link}.${mark}`, `${end}.${link}.${link}`, `${token}.x`, other])
      await expect(selfSignup(meta, { ...details, email, invite }), invite).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    expect(await orgs()).toBe(before);
    expect(await authProvider().findUserByEmail(email)).toBeNull();
  });

  it('works for its own email in any letter case, once, and stops after its last day', async () => {
    const email = unique();
    const { token, until } = makeInvite(email.toUpperCase());
    expect(until.getTime() - clock.now().getTime()).toBeCloseTo(INVITE_DAYS * 86_400_000, -4);
    expect(inviteState(token)).toBe('ok');
    expect(inviteState(undefined)).toBe('none');
    expect(token).not.toContain(email.split('@')[0]);
    await selfSignup(meta, { ...details, email, invite: token });
    await expect(selfSignup(meta, { ...details, email, invite: token })).rejects.toMatchObject({ code: 'DUPLICATE' });

    const late = unique();
    const old = makeInvite(late).token;
    clock.advance((INVITE_DAYS + 1) * 86_400_000);
    try {
      expect(inviteState(old)).toBe('expired');
      await expect(selfSignup(meta, { ...details, email: late, invite: old })).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    } finally {
      clock.set(undefined);
    }
  });

  it('keeps who was invited in the platform log, without the link', async () => {
    const email = unique();
    const made = await inviteToTrial({ userId: '00000000-0000-4000-8000-000000000001', name: 'Founder' } as never, email);
    expect(made.path).toMatch(/^\/app\/signup\?invite=/);
    const [row] = await rawSql()<{ after: { email: string }; all: string }[]>`
      select after, row_to_json(a)::text as all from audit_logs a where action = 'trial.invite' order by created_at desc limit 1`;
    expect(row.after.email).toBe(email);
    expect(row.all).not.toContain(made.path.split('=')[1]);
  });
});

describe('forgot password', () => {
  it('without an email provider it says so and stores nothing; a link works once, for its own person', async () => {
    const email = unique();
    await selfSignup(meta, {
      restaurant: 'Reset Cafe',
      branch: 'Main',
      ownerName: 'R',
      email,
      password: 'old-password-123',
      phone: '03001234567',
      tables: 1,
      country: 'PK',
      kind: 'cafe_simple',
      invite: makeInvite(email).token,
    });
    const before = (await rawSql()<{ n: number }[]>`select count(*)::int as n from password_resets`)[0].n;
    expect(await requestPasswordReset(email, 'QRServing')).toEqual({ delivery: 'unavailable' });
    expect((await rawSql()<{ n: number }[]>`select count(*)::int as n from password_resets`)[0].n).toBe(before);

    const userId = (await authProvider().findUserByEmail(email))!;
    const token = 'x'.repeat(10) + Math.random().toString(36).repeat(3);
    await db()
      .insert(passwordResets)
      .values({ userId, tokenHash: sha256(token), expiresAt: new Date(clock.now().getTime() + 60_000) });
    await expect(completePasswordReset(token, 'short')).rejects.toMatchObject({ code: 'VALIDATION' });
    await completePasswordReset(token, 'brand-new-password-9');
    expect(await authProvider().signIn(email, 'brand-new-password-9')).not.toBeNull();
    expect(await authProvider().signIn(email, 'old-password-123')).toBeNull();
    await expect(completePasswordReset(token, 'another-password-9')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const late = 'y'.repeat(30);
    await db()
      .insert(passwordResets)
      .values({ userId, tokenHash: sha256(late), expiresAt: new Date(clock.now().getTime() - 1000) });
    await expect(completePasswordReset(late, 'brand-new-password-9')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
