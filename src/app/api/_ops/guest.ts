import { z } from 'zod';

import { assertModule, assertOrgWritable } from '@/core/auth/authorize';
import { AppError } from '@/core/errors';
import { isEnabled, type FlagKey } from '@/core/flags';
import { rateLimit } from '@/core/ratelimit';
import { METHOD_TYPES, REQUEST_TYPES } from '@/modules/config';
import { ask, rateAnswer } from '@/modules/ai';
import { liveBillOfVisit } from '@/modules/billing';
import { placeOrderSchema } from '@/modules/ordering';
import { isDeviceBlocked, lastVisitOfDevice, type VisitRow } from '@/modules/session';
import { claimPayment, guestChooseMethod, startProviderPayment } from '@/pipeline/billing';
import { guestMenu, guestState, type GuestScope } from '@/pipeline/guest';
import { joinLoyalty, signUpForOffer } from '@/pipeline/loyalty';
import { guestCancelOrder, joinWithCode, placeOrder } from '@/pipeline/orders';
import { createServiceRequest, leaveFeedback, requestBill } from '@/pipeline/visits';

/**
 * Guest operations. Scope comes from the QR token and the device cookie and nowhere else, so there is
 * no input field with which a guest could name another table's visit or bill.
 */
export interface GuestOp<I extends z.ZodType, O> {
  kind: 'query' | 'command';
  flag?: FlagKey;
  input: I;
  run(scope: GuestScope, input: z.output<I>, locale: 'en' | 'ur'): Promise<O>;
}
const guestOp = <I extends z.ZodType, O>(def: GuestOp<I, O>): GuestOp<I, O> => def;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registry erases per-operation types
export type AnyGuestOp = GuestOp<any, any>;

const none = z.object({}).optional();
const key = z.string().min(8).max(80);

function liveVisit(s: GuestScope): VisitRow {
  if (!s.visit) throw new AppError('VISIT_CLOSED');
  return s.visit;
}
async function notBlocked(s: GuestScope): Promise<void> {
  if (await isDeviceBlocked(s.ctx, s.device)) throw new AppError('GUEST_BLOCKED');
}
async function openBill(s: GuestScope): Promise<string> {
  const bill = await liveBillOfVisit(s.ctx, liveVisit(s).id);
  if (!bill || bill.status === 'DRAFT') throw new AppError('NOT_FOUND', 'No bill yet');
  return bill.id;
}

export const guestOps = {
  state: guestOp({ kind: 'query', input: none, run: (s) => guestState(s) }),
  menu: guestOp({ kind: 'query', input: none, run: (s) => guestMenu(s) }),
  order: guestOp({
    kind: 'command',
    input: placeOrderSchema,
    run: async (s, input, locale) => {
      await rateLimit('orderPerDevice', `${s.ctx.orgId}:${s.device}`);
      await rateLimit('orderPerTable', s.table.id);
      const { order, visit, repeated } = await placeOrder(s.ctx, { tableId: s.visit?.tableId ?? s.table.id, input, source: 'guest_qr', device: { hash: s.device, locale }, qrEnabled: s.flags['ordering.qr'] });
      return { orderId: order.id, orderNumber: order.orderNumber, status: order.status, visitId: visit.id, repeated };
    },
  }),
  /** Another phone at an open table types the code from the first one (D-90). */
  join: guestOp({
    kind: 'command',
    input: z.object({ code: z.string().regex(/^\d{4}$/) }),
    run: async (s, i, locale) => {
      assertOrgWritable(s.ctx);
      const r = await joinWithCode(s.ctx, { tableId: s.table.id, deviceHash: s.device, locale, code: i.code });
      return { orders: r.orders };
    },
  }),
  cancelOrder: guestOp({ kind: 'command', input: z.object({ orderId: z.uuid() }), run: (s, i) => guestCancelOrder(s.ctx, liveVisit(s).id, i.orderId) }),
  request: guestOp({
    kind: 'command',
    flag: 'service.requests',
    input: z.object({ type: z.enum(REQUEST_TYPES), note: z.string().trim().max(200).nullish() }),
    run: async (s, i) => {
      assertOrgWritable(s.ctx);
      await notBlocked(s);
      await rateLimit('requestPerTable', s.table.id);
      const visit = s.visit;
      if (i.type === 'bill' && visit && s.flags['billing.enabled']) {
        await requestBill(s.ctx, visit.id, { withRequest: true, guestId: s.ctx.actor.type === 'guest' ? s.ctx.actor.guestId : null, deviceHash: s.device });
        return { ok: true };
      }
      await createServiceRequest(s.ctx, { tableId: visit?.tableId ?? s.table.id, visitId: visit?.id ?? null, type: i.type, note: i.note, guestId: s.ctx.actor.type === 'guest' ? s.ctx.actor.guestId : null, deviceHash: s.device });
      return { ok: true };
    },
  }),
  requestBill: guestOp({
    kind: 'command',
    flag: 'billing.enabled',
    input: z.object({ method: z.enum(METHOD_TYPES).nullish() }).optional(),
    run: async (s, i) => {
      assertOrgWritable(s.ctx);
      await notBlocked(s);
      await requestBill(s.ctx, liveVisit(s).id, { withRequest: await isEnabled(s.ctx, 'service.requests'), deviceHash: s.device, method: i?.method ?? null });
    },
  }),
  chooseMethod: guestOp({
    kind: 'command',
    flag: 'billing.enabled',
    input: z.object({ method: z.enum(METHOD_TYPES) }),
    run: async (s, i) => {
      await notBlocked(s);
      return guestChooseMethod(s.ctx, liveVisit(s).id, i.method);
    },
  }),
  claimPayment: guestOp({
    kind: 'command',
    flag: 'payments.static_qr',
    input: z.object({ methodConfigId: z.uuid(), reference: z.string().trim().max(40).nullish(), idempotencyKey: key }),
    run: async (s, i) => {
      await notBlocked(s);
      await rateLimit('claimPerDevice', `${s.ctx.orgId}:${s.device}`);
      const a = await claimPayment(s.ctx, { ...i, billId: await openBill(s) });
      return { status: a.status };
    },
  }),
  startProvider: guestOp({
    kind: 'command',
    flag: 'payments.provider',
    input: z.object({ methodConfigId: z.uuid(), idempotencyKey: key }),
    run: async (s, i) => {
      await notBlocked(s);
      await rateLimit('claimPerDevice', `${s.ctx.orgId}:${s.device}`);
      const { attempt, display, expiresAt } = await startProviderPayment(s.ctx, { ...i, billId: await openBill(s) });
      return { status: attempt.status, amountPaisa: attempt.amountPaisa, display, expiresAt };
    },
  }),
  ask: guestOp({
    kind: 'command',
    flag: 'ai.assistant',
    input: z.object({ question: z.string().trim().min(1).max(400) }),
    run: async (s, i, locale) => {
      await notBlocked(s);
      await rateLimit('aiPerVisit', `${s.ctx.orgId}:${s.visit?.id ?? s.device}`);
      return ask(s.ctx, { question: i.question, locale, deviceHash: s.device, visitId: s.visit?.id ?? null, guestId: s.ctx.actor.type === 'guest' ? (s.ctx.actor.guestId ?? null) : null });
    },
  }),
  rateAnswer: guestOp({
    kind: 'command',
    flag: 'ai.assistant',
    input: z.object({ messageId: z.uuid(), rating: z.enum(['up', 'down']), reason: z.string().trim().max(200).nullish() }),
    run: (s, i) => rateAnswer(s.ctx, { ...i, deviceHash: s.device }),
  }),
  loyaltyJoin: guestOp({
    kind: 'command',
    flag: 'loyalty.stamps',
    input: z.object({ phone: z.string().trim().min(10).max(24), name: z.string().trim().max(40).nullish(), consent: z.literal(true) }),
    run: async (s, i) => {
      await rateLimit('loyaltyPerDevice', `${s.ctx.orgId}:${s.device}`);
      const visit = s.visit ?? (await lastVisitOfDevice(s.ctx, s.table.id, s.device));
      if (!visit) throw new AppError('VISIT_CLOSED');
      return joinLoyalty(s.ctx, { visit, phone: i.phone, name: i.name, consent: i.consent });
    },
  }),
  /** Sign up for the next-visit offer (D-79): name, mobile, email and birthday, with consent. */
  offerSignup: guestOp({
    kind: 'command',
    input: z.object({
      name: z.string().trim().min(2).max(60),
      phone: z.string().trim().min(10).max(24),
      email: z.email().max(120),
      birthday: z.iso.date().refine((d) => d >= '1900-01-01' && d <= new Date().toISOString().slice(0, 10), 'Birthday'),
      consent: z.literal(true),
    }),
    run: async (s, i) => {
      await notBlocked(s);
      await rateLimit('offerSignupPerDevice', `${s.ctx.orgId}:${s.device}`);
      return signUpForOffer(s.ctx, { name: i.name, phone: i.phone, email: i.email, birthday: i.birthday, deviceHash: s.device });
    },
  }),
  feedback: guestOp({
    kind: 'command',
    flag: 'guest.feedback',
    input: z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(500).nullish() }),
    run: async (s, i) => {
      const visit = s.visit ?? (await lastVisitOfDevice(s.ctx, s.table.id, s.device));
      if (!visit || (visit.status !== 'PAID' && visit.status !== 'CLOSED')) throw new AppError('VALIDATION', 'Feedback opens after payment');
      return leaveFeedback(s.ctx, { visit, rating: i.rating, comment: i.comment });
    },
  }),
};
export type GuestOps = typeof guestOps;

export async function checkGuestFlag(s: GuestScope, op: AnyGuestOp): Promise<void> {
  if (op.flag) await assertModule(s.ctx, { flag: op.flag });
}
