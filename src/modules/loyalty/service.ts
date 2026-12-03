import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';

import { db, one, type Conn, type Tx } from '@/core/db';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { hmac } from '@/core/ids';
import { actorId, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { loyaltyEvents, loyaltyLinks, loyaltyMembers } from './schema';

export type MemberRow = typeof loyaltyMembers.$inferSelect;

/** Keyed per restaurant: the same number gives a different key in every org, and nothing reversible is kept. */
export const phoneKey = (orgId: string, e164: string): string => hmac(env().GUEST_COOKIE_SECRET, `loyalty|${orgId}|${e164}`);

// ── Queries ─────────────────────────────────────────────────────────────────
export async function memberOfVisit(ctx: TenantContext, visitId: string, conn: Conn = db()): Promise<MemberRow | null> {
  const b = requireBranch(ctx);
  const [row] = await conn
    .select({ m: loyaltyMembers })
    .from(loyaltyLinks)
    .innerJoin(loyaltyMembers, and(eq(loyaltyMembers.orgId, loyaltyLinks.orgId), eq(loyaltyMembers.id, loyaltyLinks.memberId)))
    .where(and(eq(loyaltyLinks.orgId, b.orgId), eq(loyaltyLinks.branchId, b.branchId), eq(loyaltyLinks.sessionId, visitId)));
  return row?.m ?? null;
}

export async function memberByPhone(ctx: TenantContext, e164: string, conn: Conn = db()): Promise<MemberRow | null> {
  const [row] = await conn
    .select()
    .from(loyaltyMembers)
    .where(and(eq(loyaltyMembers.orgId, ctx.orgId), eq(loyaltyMembers.phoneHash, phoneKey(ctx.orgId, e164))));
  return row ?? null;
}

/** A reward used on this bill and not undone. */
export async function liveRewardOnBill(conn: Conn, ctx: TenantContext, billId: string): Promise<{ memberId: string; stamps: number } | null> {
  const rows = await conn
    .select({ memberId: loyaltyEvents.memberId, type: loyaltyEvents.type, stamps: loyaltyEvents.stamps })
    .from(loyaltyEvents)
    .where(and(eq(loyaltyEvents.orgId, ctx.orgId), eq(loyaltyEvents.billId, billId), sql`${loyaltyEvents.type} in ('reward','reward_undone')`))
    .orderBy(desc(loyaltyEvents.createdAt), desc(loyaltyEvents.id));
  const last = rows[0];
  return last && last.type === 'reward' ? { memberId: last.memberId, stamps: -last.stamps } : null;
}

// ── Commands ────────────────────────────────────────────────────────────────
/** Creates the card, or finds it; a name given now replaces the old one. */
export async function joinMember(tx: Tx, ctx: TenantContext, i: { e164: string; name?: string | null }): Promise<MemberRow> {
  const now = clock.now();
  const name = i.name?.trim() || null;
  const [row] = await tx
    .insert(loyaltyMembers)
    .values({ orgId: ctx.orgId, phoneHash: phoneKey(ctx.orgId, i.e164), phoneLast4: i.e164.slice(-4), name, consentAt: now, createdAt: now })
    .onConflictDoUpdate({ target: [loyaltyMembers.orgId, loyaltyMembers.phoneHash], set: { name: sql`coalesce(${name}, ${loyaltyMembers.name})`, updatedAt: now } })
    .returning();
  return row;
}

export async function linkVisit(tx: Tx, ctx: TenantContext, visitId: string, memberId: string): Promise<void> {
  const b = requireBranch(ctx);
  await tx
    .insert(loyaltyLinks)
    .values({ orgId: b.orgId, branchId: b.branchId, sessionId: visitId, memberId, createdAt: clock.now() })
    .onConflictDoUpdate({ target: [loyaltyLinks.branchId, loyaltyLinks.sessionId], set: { memberId } });
}

/** One earning per paid bill (a stamp, or the bill's points), however often this is called. Returns the card after. */
export async function addStamp(tx: Tx, ctx: TenantContext, i: { memberId: string; billId: string; count?: number }): Promise<{ added: boolean; member: MemberRow }> {
  const count = i.count ?? 1;
  const b = requireBranch(ctx);
  const [event] = await tx
    .insert(loyaltyEvents)
    .values({ orgId: b.orgId, branchId: b.branchId, memberId: i.memberId, type: 'stamp', stamps: count, billId: i.billId, actorId: actorId(ctx), createdAt: clock.now() })
    .onConflictDoNothing()
    .returning({ id: loyaltyEvents.id });
  if (!event) return { added: false, member: one(await tx.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.orgId, b.orgId), eq(loyaltyMembers.id, i.memberId))), 'Card not found') };
  const member = one(
    await tx
      .update(loyaltyMembers)
      .set({ stamps: sql`${loyaltyMembers.stamps} + ${count}`, visits: sql`${loyaltyMembers.visits} + 1`, lastVisitAt: clock.now(), version: sql`${loyaltyMembers.version} + 1` })
      .where(and(eq(loyaltyMembers.orgId, b.orgId), eq(loyaltyMembers.id, i.memberId)))
      .returning(),
    'Card not found',
  );
  return { added: true, member };
}

/** Spends the stamps of one reward on a bill. The caller puts the discount on the bill in the same transaction. */
export async function spendReward(tx: Tx, ctx: TenantContext, i: { memberId: string; billId: string; stamps: number }): Promise<MemberRow> {
  const b = requireBranch(ctx);
  if (await liveRewardOnBill(tx, ctx, i.billId)) throw new AppError('CONFLICT', 'A reward is already on this bill');
  const member = one(await tx.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.orgId, b.orgId), eq(loyaltyMembers.id, i.memberId))).for('update'), 'Card not found');
  if (member.stamps < i.stamps) throw new AppError('VALIDATION', 'Not enough stamps yet', { stamps: member.stamps, needed: i.stamps });
  await tx.insert(loyaltyEvents).values({ orgId: b.orgId, branchId: b.branchId, memberId: member.id, type: 'reward', stamps: -i.stamps, billId: i.billId, actorId: actorId(ctx), createdAt: clock.now() });
  return one(
    await tx
      .update(loyaltyMembers)
      .set({ stamps: sql`${loyaltyMembers.stamps} - ${i.stamps}`, rewardsUsed: sql`${loyaltyMembers.rewardsUsed} + 1`, version: sql`${loyaltyMembers.version} + 1` })
      .where(and(eq(loyaltyMembers.orgId, b.orgId), eq(loyaltyMembers.id, member.id)))
      .returning(),
    'Card not found',
  );
}

/** The cashier took the reward off the bill: the stamps go back on the card. */
export async function giveBackReward(tx: Tx, ctx: TenantContext, billId: string): Promise<void> {
  const b = requireBranch(ctx);
  const live = await liveRewardOnBill(tx, ctx, billId);
  if (!live) return;
  await tx.insert(loyaltyEvents).values({ orgId: b.orgId, branchId: b.branchId, memberId: live.memberId, type: 'reward_undone', stamps: live.stamps, billId, actorId: actorId(ctx), createdAt: clock.now() });
  await tx
    .update(loyaltyMembers)
    .set({ stamps: sql`${loyaltyMembers.stamps} + ${live.stamps}`, rewardsUsed: sql`greatest(${loyaltyMembers.rewardsUsed} - 1, 0)`, version: sql`${loyaltyMembers.version} + 1` })
    .where(and(eq(loyaltyMembers.orgId, b.orgId), eq(loyaltyMembers.id, live.memberId)));
}
