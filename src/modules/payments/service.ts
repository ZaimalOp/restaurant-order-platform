import 'server-only';
import { and, asc, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';

import { changed, db, isUniqueViolation, one, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { actorId, requireBranch, staffId, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { paymentMachine, type PaymentActor, type PaymentStatus } from './domain/payment';
import { paymentAttempts, paymentEvents, paymentWebhookEvents, refunds } from './schema';

export type AttemptRow = typeof paymentAttempts.$inferSelect;
export type RefundRow = typeof refunds.$inferSelect;

const scope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(paymentAttempts.orgId, b.orgId), eq(paymentAttempts.branchId, b.branchId));
};

// ── Queries ─────────────────────────────────────────────────────────────────
export async function getAttempt(ctx: TenantContext, id: string, conn: Conn = db()): Promise<AttemptRow> {
  return one(
    await conn
      .select()
      .from(paymentAttempts)
      .where(and(scope(ctx), eq(paymentAttempts.id, id))),
    'Payment not found',
  );
}

/** Of these attempts, the ones still waiting for the cashier's verdict (D-66). */
export async function claimedAmong(ctx: TenantContext, ids: string[], conn: Conn = db()): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await conn
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.orgId, ctx.orgId), inArray(paymentAttempts.id, ids), eq(paymentAttempts.status, 'CLAIMED')));
  return new Set(rows.map((r) => r.id));
}

export async function attemptsOfBill(ctx: TenantContext, billId: string, conn: Conn = db()): Promise<AttemptRow[]> {
  return conn
    .select()
    .from(paymentAttempts)
    .where(and(scope(ctx), eq(paymentAttempts.billId, billId)))
    .orderBy(asc(paymentAttempts.createdAt));
}

export async function attemptsOfBills(ctx: TenantContext, billIds: string[]): Promise<AttemptRow[]> {
  if (!billIds.length) return [];
  return db()
    .select()
    .from(paymentAttempts)
    .where(and(scope(ctx), inArray(paymentAttempts.billId, billIds)))
    .orderBy(desc(paymentAttempts.createdAt));
}

/** Derived from attempts, so the cashier sees claims even when tasks are switched off. */
export async function openClaims(ctx: TenantContext): Promise<AttemptRow[]> {
  return db()
    .select()
    .from(paymentAttempts)
    .where(and(scope(ctx), eq(paymentAttempts.status, 'CLAIMED')))
    .orderBy(asc(paymentAttempts.guestClaimedAt));
}

export async function refundsOfBill(ctx: TenantContext, billId: string, conn: Conn = db()): Promise<RefundRow[]> {
  return conn
    .select()
    .from(refunds)
    .where(and(eq(refunds.orgId, ctx.orgId), eq(refunds.billId, billId)))
    .orderBy(asc(refunds.createdAt));
}

export async function methodTotals(ctx: TenantContext, from: Date, to: Date): Promise<{ method: string; count: number; paisa: number }[]> {
  const rows = await db()
    .select({ method: paymentAttempts.methodType, count: sql<number>`count(*)::int`, paisa: sql<number>`coalesce(sum(${paymentAttempts.amountPaisa}),0)::bigint` })
    .from(paymentAttempts)
    .where(and(scope(ctx), eq(paymentAttempts.status, 'SUCCEEDED'), sql`${paymentAttempts.verifiedAt} >= ${from.toISOString()}::timestamptz and ${paymentAttempts.verifiedAt} < ${to.toISOString()}::timestamptz`))
    .groupBy(paymentAttempts.methodType);
  return rows.map((r) => ({ method: r.method, count: Number(r.count), paisa: Number(r.paisa) }));
}

// ── Commands (called by the pipeline) ───────────────────────────────────────
export interface NewAttempt {
  billId: string;
  methodType: AttemptRow['methodType'];
  methodConfigId?: string | null;
  providerKey?: string | null;
  providerReference?: string | null;
  amountPaisa: number;
  idempotencyKey: string;
  cashTenderedPaisa?: number | null;
  changePaisa?: number | null;
}

/** Idempotent per bill and key: the second call returns the first attempt. */
export async function createAttempt(tx: Tx, ctx: TenantContext, i: NewAttempt): Promise<{ attempt: AttemptRow; created: boolean }> {
  const b = requireBranch(ctx);
  const [existing] = await tx
    .select()
    .from(paymentAttempts)
    .where(and(scope(ctx), eq(paymentAttempts.billId, i.billId), eq(paymentAttempts.idempotencyKey, i.idempotencyKey)));
  if (existing) return { attempt: existing, created: false };
  const [row] = await tx
    .insert(paymentAttempts)
    .values({ ...i, orgId: b.orgId, branchId: b.branchId, currency: b.org.currency, createdAt: clock.now() })
    .returning();
  await record(tx, ctx, row.id, null, 'CREATED');
  return { attempt: row, created: true };
}

async function record(tx: Conn, ctx: TenantContext, attemptId: string, from: string | null, to: string, reason?: string | null): Promise<void> {
  await tx.insert(paymentEvents).values({ orgId: ctx.orgId, attemptId, fromStatus: from, toStatus: to, actorId: actorId(ctx), reason: reason ?? null, createdAt: clock.now() });
}

export interface MoveOptions {
  reason?: string;
  source?: 'staff' | 'provider_webhook' | 'provider_inquiry';
  guestReference?: string | null;
  providerReference?: string;
}

/** SUCCEEDED always carries who or what verified it; a database CHECK enforces the same. */
export async function moveAttempt(tx: Tx, ctx: TenantContext, a: AttemptRow, to: PaymentStatus, actor: PaymentActor, opts: MoveOptions = {}): Promise<AttemptRow> {
  paymentMachine.transition(a.status, to, actor);
  if (to === 'SUCCEEDED' && !opts.source) throw new AppError('INTERNAL', 'A successful payment needs a verification source');
  const now = clock.now();
  const row = changed(
    await tx
      .update(paymentAttempts)
      .set({
        status: to,
        ...(to === 'CLAIMED' ? { guestClaimedAt: now, guestReferenceText: opts.guestReference ?? null } : {}),
        ...(to === 'SUCCEEDED' ? { verifiedBy: staffId(ctx), verifiedAt: now, verificationSource: opts.source } : {}),
        ...(to === 'REJECTED' || to === 'FAILED' ? { failureReason: opts.reason ?? null, verifiedBy: staffId(ctx) } : {}),
        ...(opts.providerReference ? { providerReference: opts.providerReference } : {}),
        version: sql`${paymentAttempts.version} + 1`,
      })
      .where(and(scope(ctx), eq(paymentAttempts.id, a.id), eq(paymentAttempts.status, a.status), eq(paymentAttempts.version, a.version)))
      .returning(),
    'This payment was just handled by someone else',
  );
  await record(tx, ctx, a.id, a.status, to, opts.reason);
  return row;
}

export async function cancelOpenAttempts(tx: Tx, ctx: TenantContext, billId: string, reason: string): Promise<void> {
  for (const a of await attemptsOfBill(ctx, billId, tx)) {
    if (!paymentMachine.terminal.has(a.status)) await moveAttempt(tx, ctx, a, 'CANCELLED', ctx.actor.type === 'system' ? 'system' : 'staff', { reason });
  }
}

export async function insertRefund(tx: Tx, ctx: TenantContext, i: { billId: string; attemptId: string; amountPaisa: number; reason: string }): Promise<RefundRow> {
  const [row] = await tx
    .insert(refunds)
    .values({ orgId: ctx.orgId, billId: i.billId, paymentAttemptId: i.attemptId, amountPaisa: i.amountPaisa, reason: i.reason, createdBy: staffId(ctx), createdAt: clock.now() })
    .returning();
  return row;
}

// ── Webhooks: resolved by provider reference before a TenantContext exists ──
export async function findByProviderRef(providerKey: string, providerRef: string): Promise<{ id: string; orgId: string; branchId: string; methodConfigId: string | null } | null> {
  const [row] = await db()
    .select({ id: paymentAttempts.id, orgId: paymentAttempts.orgId, branchId: paymentAttempts.branchId, methodConfigId: paymentAttempts.methodConfigId })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.providerKey, providerKey), eq(paymentAttempts.providerReference, providerRef)));
  return row ?? null;
}

/** Provider payments still waiting, across restaurants, oldest first: the status job asks the provider about them (D-61). */
export async function pendingProviderAttempts(olderThan: Date, newerThan: Date, limit = 50): Promise<{ id: string; orgId: string; branchId: string; providerKey: string; providerRef: string; methodConfigId: string | null }[]> {
  const rows = await db()
    .select({ id: paymentAttempts.id, orgId: paymentAttempts.orgId, branchId: paymentAttempts.branchId, providerKey: paymentAttempts.providerKey, providerRef: paymentAttempts.providerReference, methodConfigId: paymentAttempts.methodConfigId })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.status, 'PENDING'), eq(paymentAttempts.methodType, 'provider'), lt(paymentAttempts.createdAt, olderThan), gt(paymentAttempts.createdAt, newerThan)))
    .orderBy(asc(paymentAttempts.createdAt))
    .limit(limit);
  return rows.filter((r): r is typeof r & { providerKey: string; providerRef: string } => Boolean(r.providerKey && r.providerRef));
}

/** False when this provider event was seen before: each is processed once. */
export async function recordWebhook(tx: Conn, i: { providerKey: string; eventId: string; orgId: string | null; payload: unknown; valid: boolean }): Promise<{ fresh: boolean; id: string | null }> {
  try {
    const [row] = await tx
      .insert(paymentWebhookEvents)
      .values({ providerKey: i.providerKey, providerEventId: i.eventId, orgId: i.orgId, payload: i.payload, signatureValid: i.valid, createdAt: clock.now() })
      .onConflictDoNothing()
      .returning({ id: paymentWebhookEvents.id });
    return { fresh: Boolean(row), id: row?.id ?? null };
  } catch (e) {
    if (isUniqueViolation(e)) return { fresh: false, id: null };
    throw e;
  }
}

export async function finishWebhook(tx: Conn, id: string, result: string): Promise<void> {
  await tx.update(paymentWebhookEvents).set({ processedAt: clock.now(), result }).where(eq(paymentWebhookEvents.id, id));
}

/** Provider messages a person must look at: wrong amount, unknown payment, money after expiry (§15.3). */
export async function webhooksToReview() {
  return db()
    .select({ id: paymentWebhookEvents.id, providerKey: paymentWebhookEvents.providerKey, orgId: paymentWebhookEvents.orgId, result: paymentWebhookEvents.result, createdAt: paymentWebhookEvents.createdAt })
    .from(paymentWebhookEvents)
    .where(and(sql`${paymentWebhookEvents.result} ~ '^(mismatch|needs review|unknown)'`, sql`${paymentWebhookEvents.createdAt} > now() - interval '90 days'`))
    .orderBy(desc(paymentWebhookEvents.createdAt))
    .limit(50);
}
