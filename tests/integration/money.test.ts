import { beforeEach, describe, expect, it } from 'vitest';

import { rawSql, withTx } from '@/core/db';
import { writeFileSync, mkdirSync } from 'node:fs';
import { liveBillOfVisit } from '@/modules/billing';
import { getAttempt, openClaims, signMock } from '@/modules/payments';
import { savePaymentMethod, saveTaxProfile } from '@/modules/config';
import { ticketsOfOrder } from '@/modules/kitchen';
import { liveTasks } from '@/modules/service';
import { chooseMethod, claimPayment, discountBill, handleProviderWebhook, issueBill, prepareBill, recordPayment, refundPayment, rejectPayment, reopenBill, settleExternally, startProviderPayment, verifyPayment, voidBill } from '@/pipeline/billing';
import { resolveGuest, guestState, receiptView } from '@/pipeline/guest';
import { ticketAction } from '@/pipeline/kitchen';
import { placeOrder, staffCancelOrder } from '@/pipeline/orders';
import { closeVisit, createServiceRequest, markServed, moveVisit, requestBill } from '@/pipeline/visits';
import { approveVisit } from '@/pipeline/orders';
import { drain, line, makeOrg, newKey, setConfig, type TestBranch, type TestOrg } from '../fixtures/tenants';

let org: TestOrg;
let b: TestBranch;
beforeEach(async () => {
  org = await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } });
  b = org.one;
});

const cashier = () => b.ctx('cashier');
const guest = (t = 0) => resolveGuest(b.tokens[t], `d${t}`);
async function place(lines: ReturnType<typeof line>[], t = 0) {
  const s = await guest(t);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
}
async function serve(orderId: string) {
  const k = await b.ctx('kitchen');
  for (const t of await ticketsOfOrder(k, orderId)) for (const a of ['acknowledge', 'start', 'ready'] as const) await ticketAction(k, t.id, a);
  await markServed(await b.ctx('waiter'), orderId);
}
async function staticQr() {
  const ctx = await b.ctx();
  const row = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'static_qr', labelEn: 'Raast', enabled: true, details: { accountTitle: 'Test', qrImagePath: `org/${org.id}/payment-qr/x.png` } }));
  await setConfig(b, { payments: { methods: [{ type: 'cash' }, { type: 'card_counter' }, { type: 'static_qr', configId: row.id }] } });
  return row.id;
}

describe('bills', () => {
  it('excludes cancelled and rejected orders and numbers bills per business day', async () => {
    const { visit, order } = await place([line(b, b.item.burger, 2)]);
    const bad = await place([line(b, b.item.fries)]);
    await staffCancelOrder(await cashier(), bad.order.id, 'Changed mind');
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    expect(bill.totalPaisa).toBe(order.itemsTotalPaisa);
    expect(bill.lines).toHaveLength(1);
    expect(bill.billNumber).toBe(1);
    expect((await guest()).visit?.status).toBe('BILL_OPEN');
    await expect(place([line(b, b.item.chai)])).rejects.toMatchObject({ details: { reason: 'bill_open' } });
  });

  it('two cashiers issuing at once make one bill', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    const results = await Promise.allSettled(Array.from({ length: 6 }, async () => issueBill(await cashier(), visit.id, 'cash')));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(new Set(results.map((r) => (r as PromiseFulfilledResult<{ id: string }>).value.id)).size).toBe(1);
    const [{ n }] = await rawSql()`select count(*)::int as n from bills where session_id = ${visit.id}`;
    expect(n).toBe(1);
  });

  it('discounts need a reason and cashiers are capped', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    const bill = await prepareBill(await cashier(), visit.id, null);
    await expect(discountBill(await cashier(), bill.id, { type: 'discount_percent', value: 500, reason: 'x' })).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await expect(discountBill(await cashier(), bill.id, { type: 'discount_percent', value: 2000, reason: 'Regular guest' })).rejects.toMatchObject({ code: 'DISCOUNT_CAP' });
    await expect(discountBill(await cashier(), bill.id, { type: 'comp', value: 100, reason: 'On the house' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const ok = await discountBill(await cashier(), bill.id, { type: 'discount_percent', value: 1000, reason: 'Regular guest' });
    expect(ok.totalPaisa).toBe(80_100);
    const more = await discountBill(await b.ctx('branch_manager'), bill.id, { type: 'discount_amount', value: 10_000, reason: 'Late food' });
    expect(more.totalPaisa).toBe(70_100);
    const audit = await rawSql()`select reason from audit_logs where org_id = ${org.id} and action = 'bill.discount' order by created_at`;
    expect(audit.map((a) => a.reason)).toEqual(['Regular guest', 'Late food']);
  });

  it('tax can depend on how the guest pays and the difference is reported', async () => {
    const ctx = await b.ctx();
    const tax = await withTx((tx) => saveTaxProfile(tx, ctx, { name: 'Sales tax', rules: { ratesBps: { default: 1600, card_counter: 500 }, inclusive: false, baseIncludesServiceCharge: false } }));
    await setConfig(b, { billing: { taxProfileId: tax.id } });
    const { visit } = await place([line(b, b.item.chai, 4)], 1);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    expect(bill).toMatchObject({ subtotalPaisa: 100_000, taxPaisa: 16_000, totalPaisa: 116_000, taxBasisMethod: 'cash' });
    const { bill: after, differencePaisa } = await chooseMethod(await cashier(), bill.id, 'card_counter');
    expect(after.totalPaisa).toBe(105_000);
    expect(differencePaisa).toBe(-11_000);
    expect(after.calcInput).toMatchObject({ tax: { rateBps: 500 } });
  });

  it('reopen only while unpaid; void needs refunds first; both need a reason', async () => {
    const { visit, order } = await place([line(b, b.item.burger)]);
    await serve(order.id);
    const mgr = await b.ctx('branch_manager');
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await reopenBill(mgr, bill.id, 'Guest wants dessert');
    expect((await place([line(b, b.item.chai)])).order.status).toBe('SUBMITTED');
    const again = await issueBill(await cashier(), visit.id, 'cash');
    expect(again.id).toBe(bill.id);
    expect(again.totalPaisa).toBe(114_000);
    const { attemptId } = await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: 114_000, cashTenderedPaisa: 120_000, idempotencyKey: newKey() });
    await expect(reopenBill(mgr, bill.id, 'Too late now')).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(voidBill(mgr, bill.id, 'Wrong table')).rejects.toMatchObject({ code: 'CONFLICT' });
    const owner = await b.ctx();
    await expect(refundPayment(owner, { attemptId, amountPaisa: 200_000, reason: 'Too much' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await refundPayment(owner, { attemptId, amountPaisa: 114_000, reason: 'Wrong table' });
    await voidBill(mgr, bill.id, 'Wrong table');
    expect((await guest()).visit?.status).toBe('OPEN');
    expect(await liveBillOfVisit(await b.ctx(), visit.id)).toBeNull();
  });

  it('companion mode stores the till invoice number', async () => {
    await setConfig(b, { billing: { mode: 'companion' } });
    const { visit } = await place([line(b, b.item.burger)], 2);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    const done = await settleExternally(await cashier(), { billId: bill.id, invoiceRef: 'TILL-778', method: 'cash', idempotencyKey: newKey() });
    expect(done.status).toBe('PAID');
    expect((await liveBillOfVisit(await b.ctx(), visit.id))?.externalInvoiceRef).toBe('TILL-778');
  });
});

describe('payments', () => {
  it('cash shows change, is idempotent, and cannot exceed what is owed', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await expect(recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: 99_999_00, idempotencyKey: newKey() })).rejects.toMatchObject({ code: 'CONFLICT' });
    const key = newKey();
    const pay = async () => recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: 89_000, cashTenderedPaisa: 100_000, idempotencyKey: key });
    const results = await Promise.all([pay(), pay(), pay()]);
    expect(results.every((r) => r.changePaisa === 11_000)).toBe(true);
    const [{ n, paid }] = await rawSql()`select count(*)::int as n, (select paid_paisa from bills where id = ${bill.id})::int as paid from payment_attempts where bill_id = ${bill.id}`;
    expect({ n, paid }).toEqual({ n: 1, paid: 89_000 });
    expect((await guest()).visit?.status).toBe('PAID');
  });

  it('split payments: partly paid, then paid', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    const a = await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: 40_000, idempotencyKey: newKey() });
    expect(a.bill.status).toBe('PARTIALLY_PAID');
    const c = await recordPayment(await cashier(), { billId: bill.id, method: 'card_counter', amountPaisa: 49_000, reference: '4242', idempotencyKey: newKey() });
    expect(c.bill.status).toBe('PAID');
  });

  it("a guest's claim never pays the bill; the cashier decides", async () => {
    const methodId = await staticQr();
    const { visit } = await place([line(b, b.item.burger)], 1);
    const bill = await issueBill(await cashier(), visit.id, 'static_qr');
    const s = await guest(1);
    const claim = await claimPayment(s.ctx, { billId: bill.id, methodConfigId: methodId, reference: '4411', idempotencyKey: newKey() });
    expect(claim.status).toBe('CLAIMED');
    expect((await liveBillOfVisit(await b.ctx(), visit.id))?.status).toBe('ISSUED');
    const second = await claimPayment(s.ctx, { billId: bill.id, methodConfigId: methodId, idempotencyKey: newKey() });
    expect(second.id).toBe(claim.id);
    expect(await openClaims(await cashier())).toHaveLength(1);
    await drain();
    expect((await liveTasks(await b.ctx())).some((t) => t.type === 'verify_payment')).toBe(true);
    await rejectPayment(await cashier(), claim.id, 'Nothing arrived');
    expect((await guestState(await guest(1))).payment?.claim?.status).toBe('REJECTED');
    const third = await claimPayment((await guest(1)).ctx, { billId: bill.id, methodConfigId: methodId, idempotencyKey: newKey() });
    const results = await Promise.allSettled([verifyPayment(await cashier(), third.id), verifyPayment(await cashier(), third.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await liveBillOfVisit(await b.ctx(), visit.id))?.status).toBe('PAID');
    await drain();
    expect((await liveTasks(await b.ctx())).filter((t) => t.type === 'verify_payment')).toHaveLength(0);
  });

  it('the database refuses a SUCCEEDED payment without a verification', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await expect(
      rawSql()`insert into payment_attempts (org_id, branch_id, bill_id, method_type, amount_paisa, status, idempotency_key) values (${org.id}, ${b.id}, ${bill.id}, 'static_qr', 100, 'SUCCEEDED', 'k')`,
    ).rejects.toThrow(/payment_attempts_verified_check/);
  });

  it('provider webhook: signature, once only, amounts must match', async () => {
    const ctx = await b.ctx();
    const m = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'provider', labelEn: 'Wallet', providerKey: 'mock', enabled: true }));
    await setConfig(b, { payments: { methods: [{ type: 'provider', configId: m.id }] } });
    const { visit } = await place([line(b, b.item.burger)], 3);
    const bill = await issueBill(await cashier(), visit.id, 'provider');
    const { attempt } = await startProviderPayment((await guest(3)).ctx, { billId: bill.id, methodConfigId: m.id, idempotencyKey: newKey() });
    expect(attempt.status).toBe('PENDING');
    const body = (over: object = {}) => JSON.stringify({ eventId: newKey(), providerRef: attempt.providerReference, status: 'SUCCEEDED', amountPaisa: 89_000, currency: 'PKR', reference: `B${bill.billNumber}-${bill.businessDate}`, at: Date.now(), ...over });
    const send = (raw: string, sig = signMock(raw)) => handleProviderWebhook('mock', new Headers({ 'x-mock-signature': sig }), raw);
    await expect(send(body(), 'forged')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(send(body({ at: Date.now() - 3_600_000 }))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await send(body({ amountPaisa: 1 }))).toBe('mismatch');
    expect(await send(body({ reference: 'B999' }))).toBe('mismatch');
    expect(await send(body({ providerRef: 'nope' }))).toBe('unknown');
    const good = body();
    const results = await Promise.all([send(good), send(good), send(good)]);
    expect(results.sort()).toEqual(['duplicate', 'duplicate', 'processed']);
    expect((await getAttempt(ctx, attempt.id)).verificationSource).toBe('provider_webhook');
    const after = await liveBillOfVisit(ctx, visit.id);
    expect(after).toMatchObject({ status: 'PAID', paidPaisa: 89_000 });
    expect(await send(body())).toBe('ignored');
  });

  it('money that arrives after the attempt ended is put in front of a person, not ignored', async () => {
    const ctx = await b.ctx();
    const m = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'provider', labelEn: 'Wallet', providerKey: 'mock', enabled: true }));
    await setConfig(b, { payments: { methods: [{ type: 'provider', configId: m.id }] } });
    const { visit } = await place([line(b, b.item.burger)], 2);
    const bill = await issueBill(await cashier(), visit.id, 'provider');
    const { attempt } = await startProviderPayment((await guest(2)).ctx, { billId: bill.id, methodConfigId: m.id, idempotencyKey: newKey() });
    await rawSql()`update payment_attempts set status = 'EXPIRED' where id = ${attempt.id}`;
    const eventId = newKey();
    const raw = JSON.stringify({ eventId, providerRef: attempt.providerReference, status: 'SUCCEEDED', amountPaisa: 89_000, currency: 'PKR', reference: `B${bill.billNumber}-${bill.businessDate}`, at: Date.now() });
    expect(await handleProviderWebhook('mock', new Headers({ 'x-mock-signature': signMock(raw) }), raw)).toBe('mismatch');
    expect((await liveBillOfVisit(ctx, visit.id))?.status).toBe('ISSUED');
    const [event] = await rawSql()<{ error: string }[]>`select * from payment_webhook_events where provider_event_id = ${eventId}`;
    expect(JSON.stringify(event)).toContain('needs review: paid while EXPIRED');
  });
});

describe('closing', () => {
  it('needs a paid bill and no active orders, or a manager override with a reason', async () => {
    const { visit, order } = await place([line(b, b.item.burger)]);
    const c = await cashier();
    await expect(closeVisit(c, visit.id, { override: false, billingEnabled: true })).rejects.toMatchObject({ code: 'ACTIVE_ORDERS' });
    await serve(order.id);
    await expect(closeVisit(c, visit.id, { override: false, billingEnabled: true })).rejects.toMatchObject({ code: 'BILL_UNPAID' });
    await expect(closeVisit(c, visit.id, { override: true, billingEnabled: true })).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    const bill = await issueBill(c, visit.id, 'cash');
    await recordPayment(c, { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    await closeVisit(c, visit.id, { override: false, billingEnabled: true });
    expect((await guest()).visit).toBeNull();
  });

  it('with billing off, a finished visit simply closes', async () => {
    await setConfig(b, { billing: { enabled: false } });
    const { visit, order } = await place([line(b, b.item.burger)], 1);
    await serve(order.id);
    await closeVisit(await cashier(), visit.id, { override: false, billingEnabled: false });
    expect((await guest(1)).visit).toBeNull();
  });

  it('moving a visit keeps the guest on their own visit and frees the old table', async () => {
    const { visit } = await place([line(b, b.item.burger)]);
    await moveVisit(await cashier(), visit.id, b.tables[3]);
    const moved = await guest();
    expect(moved.visit?.id).toBe(visit.id);
    expect((await guestState(moved)).table).toBe('4');
    const stranger = await resolveGuest(b.tokens[0], 'someone-else');
    expect(stranger.visit).toBeNull();
    await place([line(b, b.item.chai)], 2);
    await expect(moveVisit(await cashier(), visit.id, b.tables[2])).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('golden path (service level)', () => {
  it('scan → order → approve → cook → serve → call → more → bill → claim → verify → close', async () => {
    await setConfig(b, { session: { opening: 'guest_with_staff_approval' } });
    const methodId = await staticQr();
    mkdirSync('.data/test-storage/private/org', { recursive: true });
    writeFileSync('.data/test-storage/private/org/.keep', '');
    const waiter = await b.ctx('waiter');
    const first = await place([line(b, b.item.chai, 2), line(b, b.item.burger)]);
    expect((await guestState(await guest())).orders[0].status).toBe('PENDING_APPROVAL');
    await approveVisit(waiter, first.visit.id);
    await serve(first.order.id);
    const s = await guest();
    const call = await createServiceRequest(s.ctx, { tableId: s.table.id, visitId: first.visit.id, type: 'call_waiter', deviceHash: s.device });
    await drain();
    const { acceptTask, completeRequestTask } = await import('@/modules/service');
    const task = (await liveTasks(waiter)).find((t) => t.refId === call.id)!;
    await acceptTask(waiter, task.id);
    expect((await guestState(await guest())).service.requests[0].status).toBe('acknowledged');
    await completeRequestTask(waiter, task.id);
    const more = await place([line(b, b.item.fries)]);
    expect(more.order.status).toBe('SUBMITTED');
    await serve(more.order.id);
    await requestBill((await guest()).ctx, first.visit.id, { withRequest: true });
    const bill = await issueBill(await cashier(), first.visit.id, 'static_qr');
    expect(bill.totalPaisa).toBe(2 * 25_000 + 89_000 + 35_000);
    const view = await guestState(await guest());
    expect(view.bill).toMatchObject({ totalPaisa: 174_000, status: 'ISSUED' });
    const claim = await claimPayment((await guest()).ctx, { billId: bill.id, methodConfigId: methodId, idempotencyKey: newKey() });
    await verifyPayment(await cashier(), claim.id);
    const receipt = await receiptView(org.id, b.id, bill.id);
    expect(receipt.bill.status).toBe('PAID');
    await closeVisit(await cashier(), first.visit.id, { override: false, billingEnabled: true });
    const closed = await rawSql()`select type from outbox_events where org_id = ${org.id} and type = 'visit.closed'`;
    expect(closed).toHaveLength(1);
    expect((await guest()).visit).toBeNull();
    // The same device can still see its receipt for a while.
    expect((await guestState(await guest())).bill?.status).toBe('PAID');
    await drain();
    const dead = await rawSql()`select * from outbox_events where org_id = ${org.id} and status <> 'done'`;
    expect(dead).toHaveLength(0);
  });
});
