import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { totpAt } from '@/core/auth/totp';
import { clock } from '@/core/time';
import { checkTwoStep, listStaff, resetTwoStep, startTwoStep, turnOffTwoStep, twoStepOn } from '@/modules/identity';
import { makeOrg, type TestBranch } from '../fixtures/tenants';

/** Two-step login for restaurant staff (D-83). */
let b: TestBranch;
beforeEach(async () => {
  b = (await makeOrg({ oneBranch: true })).one;
});
afterEach(() => clock.set(undefined));

const step = () => Math.floor(clock.now().getTime() / 30_000);

describe('two-step login (D-83)', () => {
  it('is on only after a code confirms it; each code works once; the person turns it off with a code', async () => {
    const owner = await b.ctx();
    const userId = await b.user('org_owner');
    clock.set(new Date('2026-12-01T10:00:00Z'));
    const secret = await startTwoStep(userId);
    expect(await twoStepOn(userId)).toBe(false);
    expect(await checkTwoStep(userId, '000000')).toBe(false);
    const code = totpAt(secret, step());
    expect(await checkTwoStep(userId, code)).toBe(true);
    expect(await twoStepOn(userId)).toBe(true);
    expect(await checkTwoStep(userId, code)).toBe(false); // replayed
    await expect(startTwoStep(userId)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await listStaff(owner)).find((p) => p.userId === userId)?.twoStep).toBe(true);

    await expect(turnOffTwoStep(owner, '123456')).rejects.toMatchObject({ code: 'WRONG_PIN' });
    clock.set(new Date('2026-12-01T10:01:00Z'));
    await turnOffTwoStep(owner, totpAt(secret, step()));
    expect(await twoStepOn(userId)).toBe(false);
  });

  it('an owner resets it for someone who lost their phone; a waiter cannot reset an owner', async () => {
    const owner = await b.ctx();
    const waiter = await b.ctx('waiter');
    const waiterId = await b.user('waiter');
    clock.set(new Date('2026-12-01T10:00:00Z'));
    const secret = await startTwoStep(waiterId);
    await checkTwoStep(waiterId, totpAt(secret, step()));
    const staff = await listStaff(owner);
    const w = staff.find((p) => p.userId === waiterId)!;
    const o = staff.find((p) => p.roleKey === 'org_owner')!;
    await expect(resetTwoStep(waiter, o.membershipId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await resetTwoStep(owner, w.membershipId);
    expect(await twoStepOn(waiterId)).toBe(false);
  });
});
