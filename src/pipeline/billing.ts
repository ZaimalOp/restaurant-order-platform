import 'server-only';
import { writeAudit } from '@/core/audit';
import { db, withTx, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { openSecret } from '@/core/auth/totp';
import { env } from '@/core/env';
import { log } from '@/core/logging';
import { emit } from '@/core/outbox';
import { signal } from '@/core/realtime';
import type { BranchContext } from '@/core/tenant';
import { addAdjustment, addLoyaltyReward, applyPaid, draftBill, getBill, liveBillOfVisit, lockBill, moveBill, removeAdjustment, setExternalRef, setTaxBasis, type BillRow, type FullBill } from '@/modules/billing';
import { getConfig, getConfigVersion, getPaymentMethod, type BranchConfig, type MethodType, type MethodDetails } from '@/modules/config';
import { calendarToday, codeProblem, giveBackCode, giveBackReward, memberOfVisit, rewardCost, signupByCode, spendReward, useCode } from '@/modules/loyalty';
import { rateLimit } from '@/core/ratelimit';
import { activeOrderCount, allocateBillNumber } from '@/modules/ordering';
import { attemptsOfBill, cancelOpenAttempts, createAttempt, findByProviderRef, finishWebhook, getAttempt, insertRefund, moveAttempt, paymentProvider, paymentProviders, recordWebhook, refundsOfBill, type AttemptRow, type MerchantAccount, type ProviderEvent } from '@/modules/payments';
import { completeTaskTx } from '@/modules/service';
import { lockVisit, moveVisitStatus, setPayMethod } from '@/modules/session';
import { backgroundContext } from './context';

async function configOfVisit(tx: Tx, ctx: BranchContext, visitId: string): Promise<BranchConfig> {
  const visit = await lockVisit(tx, ctx, visitId);
  return (await getConfigVersion(ctx, visit.configVersion, tx)).config;
}

/** Make or refresh the draft. Anyone allowed to issue can look before issuing. */
export async function prepareBill(ctx: BranchContext, visitId: string, method: MethodType | null): Promise<FullBill> {
  return withTx(async (tx) => {
    const config = await configOfVisit(tx, ctx, visitId);
    const bill = await draftBill(tx, ctx, { visitId, config, method, allocate: () => allocateBillNumber(tx, ctx) });
    await signal(tx, ctx, 'bills', 'bill', bill.id);
    return bill;
  });
}

/** Two cashiers at once: the visit lock and the one-live-bill index leave exactly one bill. */
export async function issueBill(ctx: BranchContext, visitId: string, method: MethodType | null): Promise<FullBill> {
  return withTx(async (tx) => {
    const visit = await lockVisit(tx, ctx, visitId);
    const { config } = await getConfigVersion(ctx, visit.configVersion, tx);
    if ((await activeOrderCount(ctx, visitId, tx)) > 0) {
      // Food still on its way may go on the bill, but nothing may be waiting for approval.
      if (visit.status === 'PENDING_APPROVAL') throw new AppError('ACTIVE_ORDERS', 'Approve the order first');
    }
    const existing = await liveBillOfVisit(ctx, visitId, tx);
    if (existing && existing.status !== 'DRAFT') return existing; // the other cashier issued it
    const draft = await draftBill(tx, ctx, { visitId, config, method, allocate: () => allocateBillNumber(tx, ctx) });
    const issued = await moveBill(tx, ctx, draft, 'ISSUED');
    const open = await moveVisitStatus(tx, ctx, visit, 'BILL_OPEN');
    if (issued.totalPaisa === 0) {
      await moveBill(tx, ctx, issued, 'PAID');
      await moveVisitStatus(tx, ctx, open, 'PAID');
    }
    await writeAudit(tx, ctx, { action: 'bill.issue', entityType: 'bill', entityId: draft.id, after: { total: issued.totalPaisa, number: issued.billNumber } });
    await emit(tx, ctx, 'bill.issued', { billId: draft.id, visitId });
    await signal(tx, ctx, ['bills', 'tables'], 'bill', draft.id);
    return getBill(ctx, draft.id, tx);
  });
}

export async function discountBill(ctx: BranchContext, billId: string, i: { type: 'discount_percent' | 'discount_amount' | 'comp'; value: number; reason: string }): Promise<FullBill> {
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    const out = await addAdjustment(tx, ctx, bill, await configOfVisit(tx, ctx, bill.sessionId), i);
    await signal(tx, ctx, 'bills', 'bill', billId);
    return out;
  });
}

export async function undoDiscount(ctx: BranchContext, billId: string, adjustmentId: string): Promise<FullBill> {
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    const source = bill.adjustments.find((a) => a.id === adjustmentId)?.source;
    if (source === 'loyalty') await giveBackReward(tx, ctx, billId);
    if (source === 'offer') await giveBackCode(tx, ctx, billId);
    const out = await removeAdjustment(tx, ctx, bill, await configOfVisit(tx, ctx, bill.sessionId), adjustmentId);
    await signal(tx, ctx, 'bills', 'bill', billId);
    return out;
  });
}

/** The cashier spends one reward from the guest's stamp card on this bill (D-59). Never the guest: staff confirm the number. */
export async function redeemLoyalty(ctx: BranchContext, billId: string): Promise<FullBill> {
  const { config } = await getConfig(ctx);
  if (!config.loyalty.enabled) throw new AppError('MODULE_DISABLED');
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    const member = await memberOfVisit(ctx, bill.sessionId, tx);
    if (!member) throw new AppError('NOT_FOUND', 'No stamp card on this visit');
    await spendReward(tx, ctx, { memberId: member.id, billId, stamps: rewardCost(config.loyalty) });
    const out = await addLoyaltyReward(tx, ctx, bill, await configOfVisit(tx, ctx, bill.sessionId), config.loyalty.rewardPaisa);
    await signal(tx, ctx, 'bills', 'bill', billId);
    return out;
  });
}

/**
 * The cashier types a guest's sign-up code (D-79). The terms are the ones the code was made with; it works once,
 * between its dates, at any branch of the restaurant. Wrong codes count against the branch's limit.
 */
export async function redeemOfferCode(ctx: BranchContext, billId: string, code: string): Promise<{ bill: FullBill; name: string; titleEn: string; titleUr: string | null }> {
  const row = await signupByCode(ctx, code);
  const problem = codeProblem(row, calendarToday(ctx));
  if (problem) {
    if (problem === 'unknown') await rateLimit('offerCodePerBranch', ctx.branchId);
    throw new AppError('VALIDATION', 'This code cannot be used', { reason: problem, validFrom: row?.validFrom, validTo: row?.validTo });
  }
  const offer = row!;
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    if (bill.totalPaisa < offer.minBillPaisa) throw new AppError('VALIDATION', 'The bill is under the minimum for this code', { reason: 'min', minBillPaisa: offer.minBillPaisa });
    await useCode(tx, ctx, offer.id, billId);
    const out = await addLoyaltyReward(tx, ctx, bill, await configOfVisit(tx, ctx, bill.sessionId), offer.rewardPaisa, 'offer');
    await signal(tx, ctx, 'bills', 'bill', billId);
    return { bill: out, name: offer.name, titleEn: offer.titleEn, titleUr: offer.titleUr };
  });
}

export async function reopenBill(ctx: BranchContext, billId: string, reason: string): Promise<void> {
  if (reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  await withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    if (bill.paidPaisa > 0) throw new AppError('CONFLICT', 'Something is already paid on this bill');
    await cancelOpenAttempts(tx, ctx, billId, 'bill reopened');
    await moveBill(tx, ctx, bill, 'DRAFT', { reason });
    const visit = await lockVisit(tx, ctx, bill.sessionId);
    if (visit.status === 'BILL_OPEN') await moveVisitStatus(tx, ctx, visit, 'OPEN', { reason });
    await writeAudit(tx, ctx, { action: 'bill.reopen', entityType: 'bill', entityId: billId, reason });
    await signal(tx, ctx, ['bills', 'tables', 'payments'], 'bill', billId);
  });
}

export async function voidBill(ctx: BranchContext, billId: string, reason: string): Promise<void> {
  if (reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  await withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    if (bill.paidPaisa > 0) throw new AppError('CONFLICT', 'Refund the payments first');
    await cancelOpenAttempts(tx, ctx, billId, 'bill voided');
    await endClaimTasks(tx, ctx, billId);
    await moveBill(tx, ctx, bill, 'VOIDED', { reason });
    const visit = await lockVisit(tx, ctx, bill.sessionId);
    if (visit.status === 'BILL_OPEN' || visit.status === 'PAID') {
      const back = visit.status === 'PAID' ? await moveVisitStatus(tx, ctx, visit, 'BILL_OPEN', { reason }) : visit;
      await moveVisitStatus(tx, ctx, back, 'OPEN', { reason });
    }
    await writeAudit(tx, ctx, { action: 'bill.void', entityType: 'bill', entityId: billId, reason, before: { status: bill.status, total: bill.totalPaisa } });
    await signal(tx, ctx, ['bills', 'tables', 'payments'], 'bill', billId);
  });
}

/** After a verified payment: bill status, visit PAID when nothing is left, receipt event. */
/**
 * A guest's "I've paid" that ended without the cashier's verdict (the bill was paid another way, voided, or the
 * table closed) must not leave a "check this payment" task behind in the waiter app (D-66).
 */
export async function endClaimTasks(tx: Tx, ctx: BranchContext, billId: string): Promise<void> {
  for (const a of await attemptsOfBill(ctx, billId, tx)) if (a.methodType === 'static_qr' && a.status !== 'CLAIMED') await completeTaskTx(tx, ctx, 'verify_payment', a.id, 'CANCELLED');
}

async function settle(tx: Tx, ctx: BranchContext, attempt: AttemptRow): Promise<BillRow> {
  const bill = await applyPaid(tx, ctx, attempt.billId, attempt.amountPaisa);
  if (bill.status === 'PAID') {
    const visit = await lockVisit(tx, ctx, bill.sessionId);
    if (visit.status === 'BILL_OPEN') await moveVisitStatus(tx, ctx, visit, 'PAID', { actor: ctx.actor.type === 'system' ? 'system' : 'staff' });
    await cancelOpenAttempts(tx, ctx, bill.id, 'bill paid');
    await endClaimTasks(tx, ctx, bill.id);
  }
  await emit(tx, ctx, 'payment.succeeded', { attemptId: attempt.id, billId: bill.id });
  await signal(tx, ctx, ['payments', 'bills', 'tables'], 'payment', attempt.id);
  return bill;
}

export interface CounterPayment {
  billId: string;
  method: 'cash' | 'card_counter';
  amountPaisa: number;
  cashTenderedPaisa?: number | null;
  reference?: string | null;
  idempotencyKey: string;
}

/** Cash or the restaurant's own card machine: the cashier is the verification. Idempotent by key. */
export async function recordPayment(ctx: BranchContext, i: CounterPayment): Promise<{ bill: BillRow; changePaisa: number; attemptId: string }> {
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, i.billId);
    const earlier = (await attemptsOfBill(ctx, i.billId, tx)).find((a) => a.idempotencyKey === i.idempotencyKey);
    if (earlier) return { bill, changePaisa: earlier.changePaisa ?? 0, attemptId: earlier.id };
    if (bill.status !== 'ISSUED' && bill.status !== 'PARTIALLY_PAID') throw new AppError('CONFLICT', 'This bill is not open for payment');
    const config = await configOfVisit(tx, ctx, bill.sessionId);
    if (!config.payments.methods.some((m) => m.type === i.method)) throw new AppError('VALIDATION', 'This payment method is switched off');
    const left = bill.totalPaisa - bill.paidPaisa;
    if (i.amountPaisa <= 0 || i.amountPaisa > left) throw new AppError('CONFLICT', 'The amount does not match what is left to pay', { leftPaisa: left });
    const tendered = i.method === 'cash' ? (i.cashTenderedPaisa ?? i.amountPaisa) : null;
    if (tendered !== null && tendered < i.amountPaisa) throw new AppError('VALIDATION', 'Not enough cash');
    const change = tendered === null ? 0 : tendered - i.amountPaisa;
    const { attempt } = await createAttempt(tx, ctx, { billId: i.billId, methodType: i.method, amountPaisa: i.amountPaisa, idempotencyKey: i.idempotencyKey, cashTenderedPaisa: tendered, changePaisa: tendered === null ? null : change });
    const done = await moveAttempt(tx, ctx, attempt, 'SUCCEEDED', 'staff', { source: 'staff', providerReference: i.reference ?? undefined });
    const after = await settle(tx, ctx, done);
    await writeAudit(tx, ctx, { action: 'payment.record', entityType: 'payment', entityId: attempt.id, after: { method: i.method, amount: i.amountPaisa, billId: i.billId } });
    return { bill: after, changePaisa: change, attemptId: attempt.id };
  });
}

/** Guest taps "I've paid". Creates a claim and nothing more: the bill stays unpaid (hard rule 7). */
export async function claimPayment(ctx: BranchContext, i: { billId: string; methodConfigId: string; reference?: string | null; idempotencyKey: string }): Promise<AttemptRow> {
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, i.billId);
    if (bill.status !== 'ISSUED' && bill.status !== 'PARTIALLY_PAID') throw new AppError('CONFLICT', 'This bill is not open for payment');
    const method = await getPaymentMethod(ctx, i.methodConfigId, tx);
    if (method.methodType !== 'static_qr' || !method.enabled) throw new AppError('VALIDATION', 'This payment method is switched off');
    const open = (await attemptsOfBill(ctx, i.billId, tx)).find((a) => a.status === 'CLAIMED');
    if (open) return open; // one claim at a time; a second phone sees the same one
    const { attempt, created } = await createAttempt(tx, ctx, { billId: i.billId, methodType: 'static_qr', methodConfigId: method.id, amountPaisa: bill.totalPaisa - bill.paidPaisa, idempotencyKey: i.idempotencyKey });
    if (!created) return attempt;
    const claimed = await moveAttempt(tx, ctx, attempt, 'CLAIMED', 'guest', { guestReference: i.reference ?? null });
    const visit = await lockVisit(tx, ctx, bill.sessionId);
    await emit(tx, ctx, 'payment.claimed', { attemptId: attempt.id, billId: bill.id, tableId: visit.tableId });
    await signal(tx, ctx, ['payments', 'service'], 'payment', attempt.id);
    return claimed;
  });
}

export async function verifyPayment(ctx: BranchContext, attemptId: string): Promise<BillRow> {
  return withTx(async (tx) => {
    const first = await getAttempt(ctx, attemptId, tx);
    await lockBill(tx, ctx, first.billId); // bill before attempt, everywhere
    const attempt = await getAttempt(ctx, attemptId, tx);
    if (attempt.methodType !== 'static_qr') throw new AppError('VALIDATION', 'Only restaurant QR claims are verified by hand');
    const done = await moveAttempt(tx, ctx, attempt, 'SUCCEEDED', 'staff', { source: 'staff' });
    const bill = await settle(tx, ctx, done);
    await completeTaskTx(tx, ctx, 'verify_payment', attemptId);
    await writeAudit(tx, ctx, { action: 'payment.verify', entityType: 'payment', entityId: attemptId, after: { amount: attempt.amountPaisa } });
    return bill;
  });
}

export async function rejectPayment(ctx: BranchContext, attemptId: string, reason: string): Promise<void> {
  await withTx(async (tx) => {
    const attempt = await getAttempt(ctx, attemptId, tx);
    await moveAttempt(tx, ctx, attempt, 'REJECTED', 'staff', { reason: reason || 'not received' });
    await completeTaskTx(tx, ctx, 'verify_payment', attemptId);
    await writeAudit(tx, ctx, { action: 'payment.reject', entityType: 'payment', entityId: attemptId, reason });
    await signal(tx, ctx, ['payments', 'bills'], 'payment', attemptId);
  });
}

// ── Provider payments ───────────────────────────────────────────────────────
const appUrl = () => env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '');

/** Opens the restaurant's sealed merchant credentials for one payment method (D-61). */
function accountOfMethod(method: { details: MethodDetails }): MerchantAccount | null {
  const sealed = method.details.sealedCredentials;
  if (!sealed) return null;
  return { creds: JSON.parse(openSecret(env().GUEST_COOKIE_SECRET, sealed)) as Record<string, string>, sandbox: method.details.sandbox ?? true };
}

/** The merchant account behind a provider reference: a notification is checked with that restaurant's keys only. */
async function accountForRef(providerKey: string, providerRef: string): Promise<MerchantAccount | null> {
  const found = await findByProviderRef(providerKey, providerRef);
  if (!found?.methodConfigId) return null;
  const ctx = (await backgroundContext(found.orgId, found.branchId, `pay:${providerKey}`)) as BranchContext | null;
  return ctx ? accountOfMethod(await getPaymentMethod(ctx, found.methodConfigId)) : null;
}

export async function startProviderPayment(ctx: BranchContext, i: { billId: string; methodConfigId: string; idempotencyKey: string }): Promise<{ attempt: AttemptRow; display: unknown; expiresAt?: Date }> {
  const method = await getPaymentMethod(ctx, i.methodConfigId);
  const provider = method.providerKey ? paymentProvider(method.providerKey) : undefined;
  if (method.methodType !== 'provider' || !method.enabled || !provider || !paymentProviders(ctx.org.country).includes(provider)) throw new AppError('VALIDATION', 'This payment method is switched off');
  const account = accountOfMethod(method);
  if (provider.fields.length && !account) throw new AppError('VALIDATION', 'This payment method is not set up yet');
  const bill = await getBill(ctx, i.billId);
  if (bill.status !== 'ISSUED' && bill.status !== 'PARTIALLY_PAID') throw new AppError('CONFLICT', 'This bill is not open for payment');
  const amountPaisa = bill.totalPaisa - bill.paidPaisa;
  const made = await provider.createPayment(
    ctx,
    { billId: bill.id, amountPaisa, currency: bill.currency, reference: `B${bill.billNumber}-${bill.businessDate}`, returnUrl: `${appUrl()}/api/pay/return/${provider.key}`, notifyUrl: `${appUrl()}/api/webhooks/${provider.key}` },
    account,
  );
  const attempt = await withTx(async (tx) => {
    const { attempt, created } = await createAttempt(tx, ctx, { billId: bill.id, methodType: 'provider', methodConfigId: method.id, providerKey: provider.key, providerReference: made.providerRef, amountPaisa, idempotencyKey: i.idempotencyKey });
    return created ? moveAttempt(tx, ctx, attempt, 'PENDING', 'system') : attempt;
  });
  return { attempt, display: made.display, expiresAt: made.expiresAt };
}

export type WebhookResult = 'processed' | 'duplicate' | 'mismatch' | 'unknown' | 'ignored';

/** Signature first, then once-only, then amount + currency + reference must match the attempt (§15.3). */
export async function handleProviderWebhook(providerKey: string, headers: Headers, rawBody: string): Promise<WebhookResult> {
  const provider = paymentProvider(providerKey);
  if (!provider) throw new AppError('NOT_FOUND', 'Unknown provider');
  const { valid, event } = await provider.verifyWebhook(headers, rawBody, (ref) => accountForRef(providerKey, ref));
  if (!valid || !event) throw new AppError('UNAUTHENTICATED', 'Bad webhook signature');
  return applyProviderEvent(providerKey, event, 'provider_webhook');
}

/**
 * Asks the provider about one waiting payment, server to server (D-61). Only an explicit success counts,
 * and it goes through the same checks as a signed notification. Used by the status job and the return page.
 */
export async function pollProviderAttempt(a: { providerKey: string; providerRef: string }): Promise<WebhookResult | 'pending'> {
  const provider = paymentProvider(a.providerKey);
  if (!provider?.getStatus || !provider.capabilities.statusInquiry) return 'pending';
  const found = await findByProviderRef(a.providerKey, a.providerRef);
  if (!found) return 'unknown';
  const r = await provider.getStatus(a.providerRef, await accountForRef(a.providerKey, a.providerRef));
  if (r.status !== 'SUCCEEDED') return 'pending';
  const ctx = (await backgroundContext(found.orgId, found.branchId, `inquiry:${a.providerKey}`)) as BranchContext | null;
  if (!ctx) return 'unknown';
  const attempt = await getAttempt(ctx, found.id);
  // The providers that answer an inquiry (JazzCash, Easypaisa) deal in rupees only.
  return applyProviderEvent(a.providerKey, { eventId: `inquiry:${a.providerRef}`, providerRef: a.providerRef, status: 'SUCCEEDED', amountPaisa: r.amountPaisa ?? attempt.amountPaisa, currency: 'PKR', reference: '' }, 'provider_inquiry');
}

const refKey = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);

async function applyProviderEvent(providerKey: string, event: ProviderEvent, source: 'provider_webhook' | 'provider_inquiry'): Promise<WebhookResult> {
  const found = await findByProviderRef(providerKey, event.providerRef);
  const ctx = found ? ((await backgroundContext(found.orgId, found.branchId, `webhook:${providerKey}`)) as BranchContext | null) : null;
  return withTx(async (tx) => {
    const seen = await recordWebhook(tx, { providerKey, eventId: event.eventId, orgId: found?.orgId ?? null, payload: event, valid: true });
    if (!seen.fresh || !seen.id) return 'duplicate';
    if (!found || !ctx) {
      await finishWebhook(tx, seen.id, 'unknown payment');
      return 'unknown';
    }
    const first = await getAttempt(ctx, found.id, tx);
    const bill = await lockBill(tx, ctx, first.billId);
    const attempt = await getAttempt(ctx, found.id, tx);
    const expected = `B${bill.billNumber}-${bill.businessDate}`;
    // Providers may strip punctuation from the reference; the provider reference itself is ours and unique.
    const referenceOk = !event.reference || event.reference === expected || refKey(event.reference) === refKey(expected);
    if (event.amountPaisa !== attempt.amountPaisa || event.currency !== attempt.currency.trim() || !referenceOk) {
      await finishWebhook(tx, seen.id, 'mismatch: needs review');
      log.error('payment webhook does not match the attempt', { org_id: ctx.orgId, branch_id: ctx.branchId, attempt_id: attempt.id });
      return 'mismatch';
    }
    if (attempt.status !== 'PENDING' && attempt.status !== 'SUCCEEDED' && event.status === 'SUCCEEDED') {
      // The guest paid after the attempt expired or was cancelled. A person must decide: accept or refund.
      await finishWebhook(tx, seen.id, `needs review: paid while ${attempt.status}`);
      log.error('payment arrived for a finished attempt', { org_id: ctx.orgId, branch_id: ctx.branchId, attempt_id: attempt.id });
      return 'mismatch';
    }
    if (attempt.status !== 'PENDING') {
      await finishWebhook(tx, seen.id, `ignored: attempt is ${attempt.status}`);
      return 'ignored';
    }
    const moved = await moveAttempt(tx, ctx, attempt, event.status, 'provider', { source, reason: event.status === 'FAILED' ? 'provider reported failure' : undefined });
    if (event.status === 'SUCCEEDED') await settle(tx, ctx, moved);
    else await signal(tx, ctx, ['payments', 'bills'], 'payment', attempt.id);
    await finishWebhook(tx, seen.id, 'processed');
    return 'processed';
  });
}

/** Companion mode: the restaurant's till made the official invoice (§11.4). */
export async function settleExternally(ctx: BranchContext, i: { billId: string; invoiceRef: string; method: 'cash' | 'card_counter'; idempotencyKey: string }): Promise<BillRow> {
  const bill = await getBill(ctx, i.billId);
  if (bill.mode !== 'companion') throw new AppError('VALIDATION', 'Companion mode is off');
  const ref = i.invoiceRef.trim();
  if (!ref) throw new AppError('REASON_REQUIRED', 'Till invoice number needed');
  await withTx((tx) => setExternalRef(tx, ctx, i.billId, ref));
  const { bill: after } = await recordPayment(ctx, { billId: i.billId, method: i.method, amountPaisa: bill.totalPaisa - bill.paidPaisa, reference: ref, idempotencyKey: i.idempotencyKey });
  return after;
}

export async function refundPayment(ctx: BranchContext, i: { attemptId: string; amountPaisa: number; reason: string }): Promise<BillRow> {
  if (i.reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  return withTx(async (tx) => {
    const attempt = await getAttempt(ctx, i.attemptId, tx);
    if (attempt.status !== 'SUCCEEDED') throw new AppError('CONFLICT', 'Only a completed payment can be refunded');
    await lockBill(tx, ctx, attempt.billId);
    const already = (await refundsOfBill(ctx, attempt.billId, tx)).filter((r) => r.paymentAttemptId === attempt.id && r.status !== 'failed').reduce((s, r) => s + r.amountPaisa, 0);
    if (i.amountPaisa <= 0 || already + i.amountPaisa > attempt.amountPaisa) throw new AppError('CONFLICT', 'Refund is larger than the payment');
    await insertRefund(tx, ctx, { billId: attempt.billId, attemptId: attempt.id, amountPaisa: i.amountPaisa, reason: i.reason });
    const bill = await applyPaid(tx, ctx, attempt.billId, -i.amountPaisa);
    const visit = await lockVisit(tx, ctx, bill.sessionId);
    if (visit.status === 'PAID' && bill.status !== 'PAID') await moveVisitStatus(tx, ctx, visit, 'BILL_OPEN', { reason: 'refund' });
    await writeAudit(tx, ctx, { action: 'payment.refund', entityType: 'payment', entityId: attempt.id, after: { amount: i.amountPaisa }, reason: i.reason });
    await signal(tx, ctx, ['payments', 'bills'], 'payment', attempt.id);
    return bill;
  });
}

/** Cashier picks how the guest will pay; tax may change with it (§14.2). */
export async function chooseMethod(ctx: BranchContext, billId: string, method: MethodType): Promise<{ bill: FullBill; differencePaisa: number }> {
  return withTx(async (tx) => {
    const bill = await lockBill(tx, ctx, billId);
    const out = await setTaxBasis(tx, ctx, bill, await configOfVisit(tx, ctx, bill.sessionId), method);
    if (out.differencePaisa !== 0) await signal(tx, ctx, 'bills', 'bill', billId);
    return out;
  });
}

/**
 * The guest changes how they will pay (D-67). An unpaid bill is re-priced for the new method's tax at once; a bill
 * with a payment already made, or a QR/online payment waiting to be confirmed, keeps its method: the guest asks staff.
 */
export async function guestChooseMethod(ctx: BranchContext, visitId: string, method: MethodType): Promise<{ totalPaisa: number | null }> {
  const { config } = await getConfig(ctx);
  if (!config.payments.methods.some((m) => m.type === method)) throw new AppError('VALIDATION', 'This payment method is not offered');
  return withTx(async (tx) => {
    const bill = await liveBillOfVisit(ctx, visitId, tx);
    if (bill) {
      if (bill.paidPaisa > 0 || bill.status === 'PAID') throw new AppError('CONFLICT', 'Part of this bill is already paid');
      if ((await attemptsOfBill(ctx, bill.id, tx)).some((a) => a.status === 'CLAIMED' || a.status === 'PENDING')) throw new AppError('CONFLICT', 'A payment is waiting to be confirmed');
    }
    await setPayMethod(tx, ctx, visitId, method);
    let totalPaisa: number | null = null;
    if (bill && (bill.status === 'DRAFT' || bill.status === 'ISSUED')) {
      const locked = await lockBill(tx, ctx, bill.id);
      totalPaisa = (await setTaxBasis(tx, ctx, locked, await configOfVisit(tx, ctx, bill.sessionId), method)).bill.totalPaisa;
    }
    await signal(tx, ctx, ['bills', 'tables'], 'visit', visitId);
    return { totalPaisa };
  });
}

export async function billFor(ctx: BranchContext, visitId: string): Promise<FullBill | null> {
  return liveBillOfVisit(ctx, visitId, db());
}

/**
 * Where the guest lands after the provider's payment page (D-61). The browser's word is never proof: we ask the
 * provider ourselves (briefly), then show the receipt, which says "paid" only once the payment is confirmed.
 */
export async function paymentReturnPath(providerKey: string, fields: Record<string, string>): Promise<string> {
  const ref = fields.pp_TxnRefNo || fields.orderRefNum || fields.providerRef || '';
  if (!ref || !paymentProvider(providerKey)) return '/';
  const found = await findByProviderRef(providerKey, ref);
  if (!found) return '/';
  await Promise.race([pollProviderAttempt({ providerKey, providerRef: ref }).catch(() => 'pending'), new Promise((r) => setTimeout(r, 8_000))]);
  const ctx = (await backgroundContext(found.orgId, found.branchId, `return:${providerKey}`)) as BranchContext | null;
  if (!ctx) return '/';
  const attempt = await getAttempt(ctx, found.id);
  const bill = await getBill(ctx, attempt.billId);
  return bill.receiptToken ? `/r/${bill.receiptToken}` : '/';
}
