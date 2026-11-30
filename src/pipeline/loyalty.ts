import 'server-only';
import { withTx, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { signal } from '@/core/realtime';
import type { BranchContext } from '@/core/tenant';
import { getBill, liveBillOfVisit } from '@/modules/billing';
import { getConfig } from '@/modules/config';
import { addStamp, cardOf, joinMember, linkVisit, memberOfVisit, normalisePhone, type LoyaltyCard } from '@/modules/loyalty';
import type { VisitRow } from '@/modules/session';

/**
 * A guest (or the cashier for them) gives a mobile number for this visit (D-59). The card is found or made,
 * the visit is linked to it, and a visit that is already paid earns its stamp at once.
 */
export async function joinLoyalty(ctx: BranchContext, i: { visit: VisitRow; phone: string; name?: string | null; consent: boolean }): Promise<LoyaltyCard> {
  const e164 = normalisePhone(i.phone);
  if (!e164) throw new AppError('VALIDATION', 'Enter a mobile number like 0300 1234567', { field: 'phone' });
  if (!i.consent) throw new AppError('VALIDATION', 'The guest must agree first', { field: 'consent' });
  if (i.visit.status === 'CANCELLED') throw new AppError('VISIT_CLOSED');
  const { config } = await getConfig(ctx);
  return withTx(async (tx) => {
    let member = await joinMember(tx, ctx, { e164, name: i.name });
    await linkVisit(tx, ctx, i.visit.id, member.id);
    const bill = await liveBillOfVisit(ctx, i.visit.id, tx);
    if (bill?.status === 'PAID' && bill.totalPaisa >= config.loyalty.minBillPaisa) member = (await addStamp(tx, ctx, { memberId: member.id, billId: bill.id })).member;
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
  if (!config.loyalty.enabled || bill.totalPaisa < config.loyalty.minBillPaisa) return;
  await addStamp(tx, ctx, { memberId: member.id, billId });
}

/** The card on a visit, for the guest and the cashier. */
export async function loyaltyOfVisit(ctx: BranchContext, visitId: string | null): Promise<{ on: boolean; stampsForReward: number; minBillPaisa: number; rewardPaisa: number; card: LoyaltyCard | null }> {
  const { config } = await getConfig(ctx);
  const rules = config.loyalty;
  const member = rules.enabled && visitId ? await memberOfVisit(ctx, visitId) : null;
  return { on: rules.enabled, stampsForReward: rules.stampsForReward, minBillPaisa: rules.minBillPaisa, rewardPaisa: rules.rewardPaisa, card: member ? cardOf(member, rules) : null };
}
