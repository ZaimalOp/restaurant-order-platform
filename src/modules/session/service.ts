import 'server-only';
import { randomInt } from 'node:crypto';

import { and, asc, count, desc, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';

import { changed, db, isUniqueViolation, one, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { actorId, requireBranch, staffId, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { visitMachine, type VisitActor, type VisitStatus } from './domain/visit';
import { guestFeedback, sessionEvents, sessionGuests, tableSessions } from './schema';

export type VisitRow = typeof tableSessions.$inferSelect;
export type GuestRow = typeof sessionGuests.$inferSelect;

const CLOSED: VisitStatus[] = ['CLOSED', 'CANCELLED'];
/** A waiting visit is one phone's request; it does not hold the table (D-90). */
const NOT_SEATED: VisitStatus[] = ['PENDING_APPROVAL', ...CLOSED];
const BLOCK_HOURS = 12;
/** Why a waiting visit ended when its phone joined the open one: nothing was refused, so the guest never sees it. */
export const JOINED = 'joined the open visit';
const scope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(tableSessions.orgId, b.orgId), eq(tableSessions.branchId, b.branchId));
};

// ── Queries ─────────────────────────────────────────────────────────────────
export async function getVisit(ctx: TenantContext, id: string, conn: Conn = db()): Promise<VisitRow> {
  return one(
    await conn
      .select()
      .from(tableSessions)
      .where(and(scope(ctx), eq(tableSessions.id, id))),
    'Visit not found',
  );
}

export async function lockVisit(tx: Tx, ctx: TenantContext, id: string): Promise<VisitRow> {
  return one(
    await tx
      .select()
      .from(tableSessions)
      .where(and(scope(ctx), eq(tableSessions.id, id)))
      .for('update'),
    'Visit not found',
  );
}

/**
 * The dine-in visit holding this table. Phones still waiting for a yes do not hold it (D-90), and a takeaway
 * point never has one: each guest's visit is their own (D-60).
 */
export async function liveVisitAtTable(ctx: TenantContext, tableId: string, conn: Conn = db()): Promise<VisitRow | null> {
  const [row] = await conn
    .select()
    .from(tableSessions)
    .where(and(scope(ctx), eq(tableSessions.tableId, tableId), eq(tableSessions.kind, 'dine_in'), notInArray(tableSessions.status, NOT_SEATED)));
  return row ?? null;
}

/**
 * The dine-in visit a phone takes part in at this table (D-90): the open one it was let into, else its own
 * waiting one, else the open one when the branch lets every phone in. Null: a phone nobody knows here yet.
 */
export async function visitForPhone(ctx: TenantContext, i: { tableId: string; seated: VisitRow | null; deviceHash: string | null; anyPhone: boolean }, conn: Conn = db()): Promise<VisitRow | null> {
  if (i.seated && i.deviceHash && (await guestOf(ctx, i.seated.id, i.deviceHash, conn))) return i.seated;
  if (i.deviceHash) {
    const [own] = await conn
      .select({ visit: tableSessions })
      .from(sessionGuests)
      .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
      .where(and(scope(ctx), eq(tableSessions.tableId, i.tableId), eq(tableSessions.kind, 'dine_in'), eq(tableSessions.status, 'PENDING_APPROVAL'), eq(sessionGuests.deviceTokenHash, i.deviceHash)))
      .orderBy(desc(tableSessions.createdAt))
      .limit(1);
    if (own) return own.visit;
  }
  return i.anyPhone ? i.seated : null;
}

/** How many phones wait for a yes at this table. */
export async function waitingAtTable(ctx: TenantContext, tableId: string, conn: Conn = db()): Promise<number> {
  const [row] = await conn
    .select({ n: count() })
    .from(tableSessions)
    .where(and(scope(ctx), eq(tableSessions.tableId, tableId), eq(tableSessions.status, 'PENDING_APPROVAL')));
  return Number(row?.n ?? 0);
}

/** This device's live takeaway visit at this counter, if any. */
export async function takeawayVisitOfDevice(ctx: TenantContext, tableId: string, deviceHash: string, conn: Conn = db()): Promise<VisitRow | null> {
  const [row] = await conn
    .select({ visit: tableSessions })
    .from(sessionGuests)
    .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
    .where(and(scope(ctx), eq(tableSessions.tableId, tableId), eq(tableSessions.kind, 'takeaway'), eq(sessionGuests.deviceTokenHash, deviceHash), notInArray(tableSessions.status, CLOSED)))
    .orderBy(desc(tableSessions.createdAt))
    .limit(1);
  return row?.visit ?? null;
}

export async function liveVisits(ctx: TenantContext, conn: Conn = db()): Promise<VisitRow[]> {
  return conn
    .select()
    .from(tableSessions)
    .where(and(scope(ctx), notInArray(tableSessions.status, CLOSED)))
    .orderBy(asc(tableSessions.createdAt));
}

export async function visitsByIds(ctx: TenantContext, ids: string[], conn: Conn = db()): Promise<Map<string, VisitRow>> {
  if (!ids.length) return new Map();
  const rows = await conn
    .select()
    .from(tableSessions)
    .where(and(scope(ctx), inArray(tableSessions.id, [...new Set(ids)])));
  return new Map(rows.map((r) => [r.id, r]));
}

/** The live visit this device already belongs to, wherever its table moved (D-36). */
export async function visitOfDevice(ctx: TenantContext, deviceHash: string, conn: Conn = db()): Promise<{ visit: VisitRow; guest: GuestRow } | null> {
  const [row] = await conn
    .select({ visit: tableSessions, guest: sessionGuests })
    .from(sessionGuests)
    .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
    .where(and(scope(ctx), eq(sessionGuests.deviceTokenHash, deviceHash), notInArray(tableSessions.status, CLOSED)))
    .orderBy(desc(sessionGuests.lastSeenAt))
    .limit(1);
  return row ?? null;
}

/** The device's most recent visit at this table, even if closed or refused: lets a guest see the receipt after paying, or why an order was turned down. */
export async function lastVisitOfDevice(ctx: TenantContext, tableId: string, deviceHash: string): Promise<VisitRow | null> {
  const [row] = await db()
    .select({ visit: tableSessions })
    .from(sessionGuests)
    .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
    .where(and(scope(ctx), eq(tableSessions.tableId, tableId), eq(sessionGuests.deviceTokenHash, deviceHash), sql`${tableSessions.closeReason} is distinct from ${JOINED}`))
    .orderBy(desc(tableSessions.createdAt))
    .limit(1);
  return row?.visit ?? null;
}

export async function guestOf(ctx: TenantContext, visitId: string, deviceHash: string, conn: Conn = db()): Promise<GuestRow | null> {
  const [row] = await conn
    .select()
    .from(sessionGuests)
    .where(and(eq(sessionGuests.orgId, ctx.orgId), eq(sessionGuests.sessionId, visitId), eq(sessionGuests.deviceTokenHash, deviceHash)));
  return row ?? null;
}

export async function guestsOfVisit(ctx: TenantContext, visitId: string): Promise<{ id: string; firstSeenAt: Date; lastSeenAt: Date; blocked: boolean }[]> {
  await getVisit(ctx, visitId);
  return db()
    .select({ id: sessionGuests.id, firstSeenAt: sessionGuests.firstSeenAt, lastSeenAt: sessionGuests.lastSeenAt, blocked: sessionGuests.blocked })
    .from(sessionGuests)
    .where(and(eq(sessionGuests.orgId, ctx.orgId), eq(sessionGuests.sessionId, visitId)))
    .orderBy(asc(sessionGuests.firstSeenAt));
}

// ── Commands (called by the pipeline, inside its transaction) ───────────────
async function record(tx: Tx, ctx: TenantContext, visitId: string, from: string | null, to: string, reason?: string | null): Promise<void> {
  const a = ctx.actor;
  await tx.insert(sessionEvents).values({ orgId: ctx.orgId, sessionId: visitId, fromStatus: from, toStatus: to, actorType: a.type, actorId: actorId(ctx), reason: reason ?? null, createdAt: clock.now() });
}

export async function openVisitTx(
  tx: Tx,
  ctx: TenantContext,
  i: { tableId: string; status: 'PENDING_APPROVAL' | 'OPEN'; via: 'guest' | 'staff'; configVersion: number; guestCount?: number | null; notes?: string | null; takeaway?: { name: string | null; at: Date | null } },
): Promise<VisitRow> {
  const b = requireBranch(ctx);
  const now = clock.now();
  try {
    const [row] = await tx
      .insert(tableSessions)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        tableId: i.tableId,
        status: i.status,
        openedVia: i.via,
        openedByUserId: i.via === 'staff' ? staffId(ctx) : null,
        approvedBy: i.via === 'staff' ? staffId(ctx) : null,
        approvedAt: i.via === 'staff' ? now : null,
        configVersion: i.configVersion,
        guestCount: i.guestCount ?? null,
        notes: i.notes ?? null,
        kind: i.takeaway ? 'takeaway' : 'dine_in',
        pickupName: i.takeaway?.name ?? null,
        pickupAt: i.takeaway?.at ?? null,
        joinCode: i.takeaway ? null : String(randomInt(10_000)).padStart(4, '0'),
        createdAt: now,
        lastActivityAt: now,
      })
      .returning();
    await record(tx, ctx, row.id, null, i.status);
    return row;
  } catch (e) {
    if (isUniqueViolation(e, 'table_sessions_one_open_per_table')) throw new AppError('CONFLICT', 'This table already has an open visit');
    throw e;
  }
}

export const visitActor = (ctx: TenantContext): VisitActor => (ctx.actor.type === 'guest' ? 'guest' : ctx.actor.type === 'system' ? 'system' : 'staff');

/** Conditional update with version: exactly one caller wins (§3.9). */
export async function moveVisitStatus(tx: Tx, ctx: TenantContext, visit: VisitRow, to: VisitStatus, opts: { reason?: string; actor?: VisitActor } = {}): Promise<VisitRow> {
  visitMachine.transition(visit.status, to, opts.actor ?? visitActor(ctx));
  const now = clock.now();
  const stamp: Partial<VisitRow> = {
    ...(visit.status === 'PENDING_APPROVAL' && to === 'OPEN' ? { approvedAt: now, approvedBy: staffId(ctx) } : {}),
    ...(to === 'BILL_REQUESTED' ? { billRequestedAt: now } : {}),
    ...(to === 'PAID' ? { paidAt: now } : {}),
    ...(to === 'CLOSED' || to === 'CANCELLED' ? { closedAt: now, closedBy: staffId(ctx), closeReason: opts.reason ?? null } : {}),
  };
  const row = changed(
    await tx
      .update(tableSessions)
      .set({ ...stamp, status: to, lastActivityAt: now, version: sql`${tableSessions.version} + 1` })
      .where(and(scope(ctx), eq(tableSessions.id, visit.id), eq(tableSessions.status, visit.status), eq(tableSessions.version, visit.version)))
      .returning(),
  );
  await record(tx, ctx, visit.id, visit.status, to, opts.reason);
  return row;
}

export async function touchVisit(tx: Tx, ctx: TenantContext, visitId: string): Promise<void> {
  await tx
    .update(tableSessions)
    .set({ lastActivityAt: clock.now() })
    .where(and(scope(ctx), eq(tableSessions.id, visitId)));
}

export async function setVisitTable(tx: Tx, ctx: TenantContext, visit: VisitRow, tableId: string): Promise<VisitRow> {
  try {
    const row = changed(
      await tx
        .update(tableSessions)
        .set({ tableId, version: sql`${tableSessions.version} + 1` })
        .where(and(scope(ctx), eq(tableSessions.id, visit.id), eq(tableSessions.version, visit.version)))
        .returning(),
    );
    await record(tx, ctx, visit.id, visit.status, visit.status, 'moved table');
    return row;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'The other table already has an open visit');
    throw e;
  }
}

export async function setGuestCount(tx: Tx, ctx: TenantContext, visitId: string, guestCount: number): Promise<void> {
  await tx
    .update(tableSessions)
    .set({ guestCount })
    .where(and(scope(ctx), eq(tableSessions.id, visitId)));
}

export async function joinVisit(tx: Conn, ctx: TenantContext, visitId: string, deviceHash: string, locale: string): Promise<GuestRow> {
  const now = clock.now();
  const [row] = await tx
    .insert(sessionGuests)
    .values({ orgId: ctx.orgId, sessionId: visitId, deviceTokenHash: deviceHash, locale, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoUpdate({ target: [sessionGuests.sessionId, sessionGuests.deviceTokenHash], set: { lastSeenAt: now, locale } })
    .returning();
  return row;
}

/** The phones of a waiting visit take part in the open one from now on. Their ids stay, so their orders still name them. */
export async function moveGuests(tx: Tx, ctx: TenantContext, fromVisitId: string, toVisitId: string): Promise<void> {
  await tx
    .update(sessionGuests)
    .set({ sessionId: toVisitId })
    .where(
      and(
        eq(sessionGuests.orgId, ctx.orgId),
        eq(sessionGuests.sessionId, fromVisitId),
        sql`not exists (select 1 from session_guests there where there.session_id = ${toVisitId} and there.device_token_hash = ${sessionGuests.deviceTokenHash})`,
      ),
    );
}

export async function setGuestBlocked(tx: Tx, ctx: TenantContext, guestId: string, blocked: boolean): Promise<void> {
  const [row] = await tx
    .update(sessionGuests)
    .set({ blocked })
    .where(and(eq(sessionGuests.orgId, ctx.orgId), eq(sessionGuests.id, guestId)))
    .returning();
  const guest = one(row ? [row] : [], 'Guest not found');
  await getVisit(ctx, guest.sessionId, tx); // must belong to this branch
  // A block counts on every table of the branch, so lifting it lifts every one this phone has here.
  if (!blocked) {
    const here = tx.select({ id: tableSessions.id }).from(tableSessions).where(scope(ctx));
    await tx
      .update(sessionGuests)
      .set({ blocked: false })
      .where(and(eq(sessionGuests.orgId, ctx.orgId), eq(sessionGuests.deviceTokenHash, guest.deviceTokenHash), eq(sessionGuests.blocked, true), inArray(sessionGuests.sessionId, here)));
  }
}

/** Every phone of a refused visit (D-90). Returns how many. */
export async function blockGuestsOfVisit(tx: Tx, ctx: TenantContext, visitId: string): Promise<number> {
  const rows = await tx
    .update(sessionGuests)
    .set({ blocked: true })
    .where(and(eq(sessionGuests.orgId, ctx.orgId), eq(sessionGuests.sessionId, visitId)))
    .returning({ id: sessionGuests.id });
  return rows.length;
}

const blockedSince = () => sql`${sessionGuests.lastSeenAt} > ${new Date(clock.now().getTime() - BLOCK_HOURS * 3_600_000).toISOString()}::timestamptz`;

/** Phones blocked in this branch right now, newest first, each once: a manager can lift a mistake. */
export async function blockedPhones(ctx: TenantContext): Promise<{ guestId: string; tableId: string; lastSeenAt: Date }[]> {
  const rows = await db()
    .select({ guestId: sessionGuests.id, device: sessionGuests.deviceTokenHash, tableId: tableSessions.tableId, lastSeenAt: sessionGuests.lastSeenAt })
    .from(sessionGuests)
    .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
    .where(and(scope(ctx), eq(sessionGuests.blocked, true), blockedSince()))
    .orderBy(desc(sessionGuests.lastSeenAt))
    .limit(100);
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.device) && Boolean(seen.add(r.device))).map(({ guestId, tableId, lastSeenAt }) => ({ guestId, tableId, lastSeenAt }));
}

/** A device blocked on its latest visit stays blocked for 12 hours, on any table of the branch. */
export async function isDeviceBlocked(ctx: TenantContext, deviceHash: string, conn: Conn = db()): Promise<boolean> {
  const [row] = await conn
    .select({ id: sessionGuests.id })
    .from(sessionGuests)
    .innerJoin(tableSessions, and(eq(tableSessions.orgId, sessionGuests.orgId), eq(tableSessions.id, sessionGuests.sessionId)))
    .where(and(scope(ctx), eq(sessionGuests.deviceTokenHash, deviceHash), eq(sessionGuests.blocked, true), blockedSince()))
    .limit(1);
  return Boolean(row);
}

/** Candidates for expiry, across all restaurants; the pipeline closes each in its own transaction. */
export async function pendingVisitsOlderThan(before: Date): Promise<{ id: string; orgId: string; branchId: string; createdAt: Date; configVersion: number }[]> {
  return db()
    .select({ id: tableSessions.id, orgId: tableSessions.orgId, branchId: tableSessions.branchId, createdAt: tableSessions.createdAt, configVersion: tableSessions.configVersion })
    .from(tableSessions)
    .where(and(eq(tableSessions.status, 'PENDING_APPROVAL'), lt(tableSessions.createdAt, before)))
    .limit(200);
}

/** The payment method the guest chose (D-67). */
export async function setPayMethod(tx: Tx, ctx: TenantContext, visitId: string, method: string): Promise<void> {
  const b = requireBranch(ctx);
  await tx.update(tableSessions).set({ payMethod: method }).where(and(eq(tableSessions.orgId, b.orgId), eq(tableSessions.branchId, b.branchId), eq(tableSessions.id, visitId)));
}

/** Once per visit. Returns the new row, or null when this visit was rated already. */
export async function addFeedback(tx: Tx, ctx: TenantContext, i: { visitId: string; rating: number; comment?: string | null }): Promise<{ id: string } | null> {
  const b = requireBranch(ctx);
  const [row] = await tx
    .insert(guestFeedback)
    .values({ orgId: b.orgId, branchId: b.branchId, sessionId: i.visitId, rating: i.rating, comment: i.comment || null, createdAt: clock.now() })
    .onConflictDoNothing()
    .returning({ id: guestFeedback.id });
  return row ?? null;
}

export async function feedbackByIds(ctx: TenantContext, ids: string[], conn: Conn = db()): Promise<Map<string, { rating: number; comment: string | null }>> {
  if (!ids.length) return new Map();
  const b = requireBranch(ctx);
  const rows = await conn
    .select({ id: guestFeedback.id, rating: guestFeedback.rating, comment: guestFeedback.comment })
    .from(guestFeedback)
    .where(and(eq(guestFeedback.orgId, b.orgId), eq(guestFeedback.branchId, b.branchId), inArray(guestFeedback.id, ids)));
  return new Map(rows.map((r) => [r.id, { rating: r.rating, comment: r.comment }]));
}

export async function hasFeedback(ctx: TenantContext, visitId: string): Promise<boolean> {
  const rows = await db()
    .select({ id: guestFeedback.id })
    .from(guestFeedback)
    .where(and(eq(guestFeedback.orgId, ctx.orgId), eq(guestFeedback.sessionId, visitId)));
  return rows.length > 0;
}
