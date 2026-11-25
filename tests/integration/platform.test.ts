import { beforeAll, describe, expect, it } from 'vitest';

import { totpAt, verifyTotp, newTotpSecret, openSecret, sealSecret } from '@/core/auth/totp';
import { rawSql } from '@/core/db';
import { newId } from '@/core/ids';
import { assertNotLimited, LIMITS, rateLimit } from '@/core/ratelimit';
import { clock } from '@/core/time';
import { listAudit } from '@/modules/audit';
import { activeSupportSession, startSupportSession } from '@/modules/identity';
import { currentMenu } from '@/modules/menu';
import { expireTrials, findOrg, setOrgStatus, upsertPlatformUser, type PlatformActor } from '@/modules/platform';
import { platformContext, staffContext } from '@/pipeline/context';
import { PRESENTER_TABLES, simulateTick } from '@/pipeline/demo/simulate';
import { DEMO_SLUG, demoId, demoOrg, seedDemo } from '@/pipeline/demo/seed';
import { applyCafeTemplate, deleteOrg, exportOrg } from '@/pipeline/platform';
import { founderBranchContext, goLive, publishMenu } from '@/pipeline/setup';
import { liveVisits } from '@/modules/session';
import { listTables } from '@/modules/floor';
import { line, makeOrg, META, newKey, type TestOrg } from '../fixtures/tenants';
import { placeOrder } from '@/pipeline/orders';

const founder: PlatformActor = { userId: newId(), name: 'founder@test', email: 'founder@test', role: 'platform_admin' };
let a: TestOrg;
let b: TestOrg;

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Record<string, unknown>[]> {
  const text = await new Response(stream).text();
  return text.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
}

beforeAll(async () => {
  [a, b] = [await makeOrg({ oneBranch: true }), await makeOrg({ oneBranch: true })];
  for (const o of [a, b]) await placeOrder(await o.one.ctx('waiter'), { tableId: o.one.tables[0], input: { idempotencyKey: newKey(), lines: [line(o.one, o.one.item.chai)] }, source: 'staff' });
});

describe('export and deletion of one restaurant', () => {
  it('exports everything it owns, nothing of anyone else, and no secrets', async () => {
    const rows = await readAll(await exportOrg(founder, a.id));
    const tables = new Set(rows.slice(1).map((r) => r.table));
    for (const t of ['orders', 'order_items', 'menu_items', 'tables', 'memberships', 'branch_settings']) expect(tables).toContain(t);
    for (const t of ['staff_pins', 'table_qr_tokens', 'session_guests', 'push_subscriptions']) expect(tables).not.toContain(t);
    expect(rows.slice(1).every((r) => (r.row as { org_id: string }).org_id === a.id)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(b.id);
  });

  it('deletes only a cancelled, freshly exported restaurant, confirmed by its code', async () => {
    const gone = await makeOrg({ oneBranch: true });
    await expect(deleteOrg(founder, gone.id, gone.slug)).rejects.toMatchObject({ code: 'VALIDATION' });
    await setOrgStatus(founder, gone.id, 'cancelled', 'Closed for good');
    await expect(deleteOrg(founder, gone.id, gone.slug)).rejects.toMatchObject({ code: 'VALIDATION' });
    await readAll(await exportOrg(founder, gone.id));
    await expect(deleteOrg(founder, gone.id, 'wrong-code')).rejects.toMatchObject({ code: 'VALIDATION' });
    await deleteOrg(founder, gone.id, gone.slug);
    expect(await findOrg(gone.id)).toBeNull();
    expect(await findOrg(a.id)).not.toBeNull();
    const [kept] = await rawSql()`select 1 from audit_logs where action = 'org.delete' and entity_id = ${gone.id}`;
    expect(kept).toBeDefined();
  });
});

describe('trials', () => {
  it('a finished trial is paused; running trials, active and demo restaurants are not', async () => {
    const trial = await makeOrg({ oneBranch: true });
    const running = await makeOrg({ oneBranch: true });
    await rawSql()`update organizations set status = 'trial', trial_ends_at = now() - interval '1 hour' where id = ${trial.id}`;
    await rawSql()`update organizations set status = 'trial', trial_ends_at = now() + interval '1 day' where id = ${running.id}`;
    await expireTrials();
    expect((await findOrg(trial.id))!.status).toBe('suspended');
    expect((await findOrg(running.id))!.status).toBe('trial');
    expect((await findOrg(a.id))!.status).not.toBe('suspended');
    await setOrgStatus(founder, running.id, 'active', 'They signed up');
  });

  it('the café template is a draft until published, then can go live', async () => {
    const t = await makeOrg({ oneBranch: true });
    const ctx = await founderBranchContext(founder, t.id, t.one.id, META);
    const before = (await currentMenu(ctx))?.snapshot.items.length ?? 0;
    const { items } = await applyCafeTemplate(ctx);
    expect(items).toBeGreaterThan(30);
    expect((await currentMenu(ctx))?.snapshot.items.length ?? 0).toBe(before);
    const published = await publishMenu(ctx);
    expect(published.items).toBe(before + items);
    await goLive(ctx);
  });
});

describe('support sessions', () => {
  it('opens a restaurant only while a reasoned session runs, and records everything', async () => {
    const me = newId();
    await rawSql()`insert into auth.users (id, email) values (${me}, ${`${me}@example.local`})`;
    await upsertPlatformUser(me, `${me}@example.local`);
    await expect(staffContext({ userId: me }, a.slug, 'one', META)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(startSupportSession({ userId: me, name: 'me' }, a.id, 'hm')).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await startSupportSession({ userId: me, name: 'me' }, a.id, 'Owner asked for help');
    const ctx = await staffContext({ userId: me }, a.slug, 'one', META);
    expect(ctx.supportSessionId).toBeTruthy();
    // A session for A opens nothing else.
    await expect(staffContext({ userId: me }, b.slug, 'one', META)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    clock.set(new Date(Date.now() + 61 * 60_000));
    expect(await activeSupportSession(me, a.id)).toBeNull();
    await expect(staffContext({ userId: me }, a.slug, 'one', META)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    clock.set(undefined);
    const log = await listAudit(await platformContext(founder, a.id, null, META), { action: 'support' });
    expect(log.some((l) => l.reason === 'Owner asked for help')).toBe(true);
  });
});

describe('second step', () => {
  it('a code works once, is tolerant of one step, and the stored secret is unreadable without the key', () => {
    const secret = newTotpSecret();
    const now = new Date('2026-11-25T10:00:00Z');
    const step = Math.floor(now.getTime() / 30_000);
    expect(verifyTotp(secret, totpAt(secret, step), now, null)).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, step), now, step)).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, step - 1), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, step - 3), now, null)).toBeNull();
    const sealed = sealSecret('master', secret);
    expect(sealed).not.toContain(secret);
    expect(openSecret('master', sealed)).toBe(secret);
    expect(() => openSecret('other', sealed)).toThrow();
  });
});

describe('login limits', () => {
  it('counts failures only, so a whole shift can log in from one address', async () => {
    const ip = `ip-${newId()}`;
    for (let i = 0; i < 60; i++) await assertNotLimited('loginFailPerIp', ip);
    for (let i = 0; i < LIMITS.loginFailPerIp.limit; i++) await rateLimit('loginFailPerIp', ip);
    await expect(assertNotLimited('loginFailPerIp', ip)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await assertNotLimited('loginFailPerIp', `ip-${newId()}`);
  });
});

describe('demo', () => {
  it('seeds, simulates a busy evening away from the presenter tables, and resets to the same QR codes', async () => {
    await seedDemo({ historyDays: 2 });
    const first = (await demoOrg())!;
    expect(first.slug).toBe(DEMO_SLUG);
    let t = Date.now();
    for (let i = 0; i < 40; i++) {
      t += 8000;
      clock.set(new Date(t));
      await simulateTick(META);
    }
    const ctx = await founderBranchContext(founder, first.id, demoId('branch:gulberg'), META);
    const labels = new Map((await listTables(ctx)).map((x) => [x.id, x.label]));
    const open = await liveVisits(ctx);
    expect(open.every((v) => !PRESENTER_TABLES.has(labels.get(v.tableId)!))).toBe(true);
    const [done] = await rawSql()<{ paid: number; served: number }[]>`
      select (select count(*)::int from bills where org_id = ${first.id} and status = 'PAID' and created_at > ${new Date(Date.now() - 1000)}) as paid,
             (select count(*)::int from orders where org_id = ${first.id} and status = 'SERVED' and served_at > ${new Date(Date.now() - 1000)}) as served`;
    expect(done.served).toBeGreaterThan(0);
    expect(done.paid).toBeGreaterThan(0);
    clock.set(undefined);
    const tokens = await rawSql()<{ token: string }[]>`select token from table_qr_tokens where org_id = ${first.id} order by token`;
    await seedDemo({ history: false });
    const again = await rawSql()<{ token: string }[]>`select token from table_qr_tokens where org_id = ${first.id} order by token`;
    expect(again.map((x) => x.token)).toEqual(tokens.map((x) => x.token));
    expect(await liveVisits(ctx)).toEqual([]);
    expect(await findOrg(a.id)).not.toBeNull();
  }, 120_000);
});
