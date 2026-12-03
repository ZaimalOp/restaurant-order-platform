import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, isUniqueViolation, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import type { BranchContext, TenantContext } from '@/core/tenant';
import { addDays, clock } from '@/core/time';
import { guestSignups } from './schema';

export type SignupRow = typeof guestSignups.$inferSelect;

/** No 0/O, 1/I/L: a code read aloud or typed from a screenshot comes out right. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "K7QM-4XPA": 40 bits of chance, unguessable in the few tries the cashier screen allows. */
export function newOfferCode(): string {
  const bytes = randomBytes(8);
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

/** What a cashier types, in any case and spacing, as stored. */
export function normaliseCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : null;
}

/** Today on the branch's wall calendar. */
export const calendarToday = (ctx: BranchContext) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ctx.branch.timezone }).format(clock.now());

export interface OfferTerms {
  titleEn: string;
  titleUr: string;
  rewardPaisa: number;
  minBillPaisa: number;
  validDays: number;
}

/**
 * Signs a guest up (D-79) and makes their code: it works from tomorrow for `validDays` days, at any branch. One
 * sign-up per mobile number per restaurant, and at most three per phone a month.
 */
export async function signUpGuest(
  ctx: BranchContext,
  i: { name: string; phone: string; email: string; birthday: string; deviceHash: string; terms: OfferTerms },
): Promise<SignupRow> {
  const today = calendarToday(ctx);
  const [{ n }] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(guestSignups)
    .where(
      and(
        eq(guestSignups.orgId, ctx.orgId),
        eq(guestSignups.deviceHash, i.deviceHash),
        gte(guestSignups.createdAt, new Date(clock.now().getTime() - 30 * 86_400_000)),
      ),
    );
  if (n >= 3) throw new AppError('RATE_LIMITED', 'Too many sign-ups from this phone');
  for (let attempt = 0; ; attempt++) {
    try {
      return await withTx(async (tx) => {
        const [row] = await tx
          .insert(guestSignups)
          .values({
            orgId: ctx.orgId,
            branchId: ctx.branchId,
            name: i.name,
            phone: i.phone,
            email: i.email.toLowerCase(),
            birthday: i.birthday,
            consentAt: clock.now(),
            code: newOfferCode(),
            titleEn: i.terms.titleEn,
            titleUr: i.terms.titleUr || null,
            rewardPaisa: i.terms.rewardPaisa,
            minBillPaisa: i.terms.minBillPaisa,
            validFrom: addDays(today, 1),
            validTo: addDays(today, i.terms.validDays),
            deviceHash: i.deviceHash,
          })
          .returning();
        await writeAudit(tx, ctx, { action: 'offer.signup', entityType: 'guest_signup', entityId: row.id });
        return row;
      });
    } catch (e) {
      if (isUniqueViolation(e, 'guest_signups_phone_key')) throw new AppError('DUPLICATE', 'This number has signed up already');
      if (isUniqueViolation(e, 'guest_signups_code_key') && attempt < 3) continue;
      throw e;
    }
  }
}

export async function signupByCode(ctx: TenantContext, code: string, conn: Conn = db()): Promise<SignupRow | null> {
  const c = normaliseCode(code);
  if (!c) return null;
  const [row] = await conn
    .select()
    .from(guestSignups)
    .where(and(eq(guestSignups.orgId, ctx.orgId), eq(guestSignups.code, c)));
  return row ?? null;
}

/** Why a code cannot be used today, or null when it can. */
export function codeProblem(row: SignupRow | null, today: string): 'unknown' | 'used' | 'early' | 'expired' | null {
  if (!row) return 'unknown';
  if (row.redeemedAt) return 'used';
  if (today < row.validFrom) return 'early';
  if (today > row.validTo) return 'expired';
  return null;
}

/** Uses the code on a bill. Conditional, so two tills using it at once give it once. */
export async function useCode(tx: Tx, ctx: BranchContext, id: string, billId: string): Promise<SignupRow> {
  const [row] = await tx
    .update(guestSignups)
    .set({ redeemedAt: clock.now(), redeemedBillId: billId, redeemedBranchId: ctx.branchId })
    .where(and(eq(guestSignups.orgId, ctx.orgId), eq(guestSignups.id, id), isNull(guestSignups.redeemedAt)))
    .returning();
  if (!row) throw new AppError('CONFLICT', 'This code was used already');
  await writeAudit(tx, ctx, { action: 'offer.redeem', entityType: 'guest_signup', entityId: id, after: { billId } });
  return row;
}

/** The cashier took the offer off the bill: the code works again. */
export async function giveBackCode(tx: Tx, ctx: TenantContext, billId: string): Promise<void> {
  await tx
    .update(guestSignups)
    .set({ redeemedAt: null, redeemedBillId: null, redeemedBranchId: null })
    .where(and(eq(guestSignups.orgId, ctx.orgId), eq(guestSignups.redeemedBillId, billId)));
}

/** Everyone who signed up, newest first, for follow-ups (export, WhatsApp, email). */
export async function listSignups(ctx: TenantContext, limit = 2000): Promise<SignupRow[]> {
  return db()
    .select()
    .from(guestSignups)
    .where(eq(guestSignups.orgId, ctx.orgId))
    .orderBy(desc(guestSignups.createdAt))
    .limit(limit);
}

/** A guest asked to be forgotten: their details go, the used/unused record of the code stays without them. */
export async function forgetSignup(ctx: TenantContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    one(
      await tx
        .update(guestSignups)
        .set({ name: 'Removed', phone: `removed:${id}`, email: '', birthday: '1900-01-01', deviceHash: null })
        .where(and(eq(guestSignups.orgId, ctx.orgId), eq(guestSignups.id, id)))
        .returning({ id: guestSignups.id }),
      'Guest not found',
    );
    await writeAudit(tx, ctx, { action: 'offer.forget', entityType: 'guest_signup', entityId: id });
  });
}
