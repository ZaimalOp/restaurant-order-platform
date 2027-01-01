import 'server-only';
import { withTx, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { signal } from '@/core/realtime';
import { COUNTRIES, mobileNumber } from '@/core/region';
import type { BranchContext } from '@/core/tenant';
import { getBill, liveBillOfVisit } from '@/modules/billing';
import { getConfig } from '@/modules/config';
import { signUpGuest, addStamp, cardOf, earnedFor, joinMember, linkVisit, memberOfVisit, rewardCost, type LoyaltyCard } from '@/modules/loyalty';
import type { VisitRow } from '@/modules/session';

/** Cards are keyed on a mobile number of the restaurant's own country, in one spelling. */
function cardNumber(ctx: BranchContext, phone: string): string {
  const e164 = mobileNumber(phone, ctx.org.country);
  if (!e164) throw new AppError('VALIDATION', `Enter a mobile number like ${COUNTRIES[ctx.org.country].example}`, { field: 'phone' });
  return e164;
}

/**
 * A guest (or the cashier for them) gives a mobile number for this visit (D-59). The card is found or made,
 * the visit is linked to it, and a visit that is already paid earns its stamp at once.
 */
export async function joinLoyalty(ctx: BranchContext, i: { visit: VisitRow; phone: string; name?: string | null; consent: boolean }): Promise<LoyaltyCard> {
  const e164 = cardNumber(ctx, i.phone);
  if (!i.consent) throw new AppError('VALIDATION', 'The guest must agree first', { field: 'consent' });
  if (i.visit.status === 'CANCELLED') throw new AppError('VISIT_CLOSED');
  const { config } = await getConfig(ctx);
  return withTx(async (tx) => {
    let member = await joinMember(tx, ctx, { e164, name: i.name });
    await linkVisit(tx, ctx, i.visit.id, member.id);
    const bill = await liveBillOfVisit(ctx, i.visit.id, tx);
    const earned = bill?.status === 'PAID' ? earnedFor(bill.totalPaisa, config.loyalty) : 0;
    if (bill && earned > 0) member = (await addStamp(tx, ctx, { memberId: member.id, billId: bill.id, count: earned })).member;
    await signal(tx, ctx, 'bills', 'visit', i.visit.id);
    return cardOf(member, config.loyalty);
  });
}

/** Outbox step after a payment: a paid bill over the minimum earns one stamp, once. */
export async function earnStamp(tx: Tx, ctx: BranchContext, billId: string): Promise<void> {
  const bill = await getBill(ctx, billId, tx);
  if (bill.status !== 'PAID') return;
  const member = await memberOfVisit(ctx, bill.sessionId, tx);
  if (!member) return;
  const { config } = await getConfig(ctx, tx);
  const earned = earnedFor(bill.totalPaisa, config.loyalty);
  if (!config.loyalty.enabled || earned <= 0) return;
  await addStamp(tx, ctx, { memberId: member.id, billId, count: earned });
}

/** The card on a visit, for the guest and the cashier. */
export async function loyaltyOfVisit(ctx: BranchContext, visitId: string | null): Promise<{ on: boolean; mode: 'stamps' | 'points'; stampsForReward: number; rupeesPerPoint: number; minBillPaisa: number; rewardPaisa: number; card: LoyaltyCard | null }> {
  const { config } = await getConfig(ctx);
  const rules = config.loyalty;
  const member = rules.enabled && visitId ? await memberOfVisit(ctx, visitId) : null;
  return { on: rules.enabled, mode: rules.mode, stampsForReward: rewardCost(rules), rupeesPerPoint: rules.rupeesPerPoint, minBillPaisa: rules.minBillPaisa, rewardPaisa: rules.rewardPaisa, card: member ? cardOf(member, rules) : null };
}

/** A guest signs up for the sign-up offer (D-79) and gets their code. Terms come from the branch's settings. */
export async function signUpForOffer(ctx: BranchContext, i: { name: string; phone: string; email: string; birthday: string; deviceHash: string }) {
  const { config } = await getConfig(ctx);
  const o = config.welcomeOffer;
  if (!o.enabled) throw new AppError('MODULE_DISABLED');
  const e164 = cardNumber(ctx, i.phone);
  const row = await signUpGuest(ctx, { ...i, phone: e164, terms: { titleEn: o.titleEn, titleUr: o.titleUr, rewardPaisa: o.rewardPaisa, minBillPaisa: o.minBillPaisa, validDays: o.validDays } });
  return { code: row.code, validFrom: row.validFrom, validTo: row.validTo, titleEn: row.titleEn, titleUr: row.titleUr, minBillPaisa: row.minBillPaisa };
}
