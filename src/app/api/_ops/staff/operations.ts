import { z } from 'zod';

import QRCode from 'qrcode';

import { grantMfa } from '@/core/auth/mfa';
import { realtimeToken } from '@/core/auth/provider';
import { totpUri } from '@/core/auth/totp';

import { can } from '@/core/auth/authorize';
import { withTx } from '@/core/db';
import { AppError } from '@/core/errors';
import { env } from '@/core/env';
import { flagsFor, isEnabled } from '@/core/flags';
import { rateLimit } from '@/core/ratelimit';
import { writeAudit } from '@/core/audit';
import { signal } from '@/core/realtime';
import { storage } from '@/core/storage';
import { getConfig, getDesign, METHOD_TYPES, REQUEST_TYPES } from '@/modules/config';
import { accessIn, checkPin, checkTwoStep, hasPin, setOwnPin, startTwoStep, turnOffTwoStep, twoStepOn } from '@/modules/identity';
import { countPrint } from '@/modules/kitchen';
import { currentMenu, setAvailability, soldOutIds } from '@/modules/menu';
import { placeOrderSchema } from '@/modules/ordering';
import { findOrg, listBranches, setQrPaused } from '@/modules/platform';
import { acceptTask, assignTask, completeRequestTask, setPresence, setSections } from '@/modules/service';
import { getVisit, setGuestBlocked } from '@/modules/session';
import { updateTable } from '@/modules/floor';
import { chooseMethod, discountBill, issueBill, prepareBill, recordPayment, redeemLoyalty, refundPayment, rejectPayment, reopenBill, settleExternally, undoDiscount, verifyPayment, voidBill } from '@/pipeline/billing';
import { ticketAction, ticketItemReady } from '@/pipeline/kitchen';
import { joinLoyalty } from '@/pipeline/loyalty';
import { approveVisit, cancelOrderItem, placeOrder, rejectOrder, rejectVisit, staffCancelOrder } from '@/pipeline/orders';
import { availabilityPanel, cashierBoard, dayEnd, floorView, kitchenBoard, visitDetail, waiterHome } from '@/pipeline/views';
import { closeVisit, createServiceRequest, markPickedUp, markServed, moveVisit, openVisit, requestBill, setRequestStatus, updateGuestCount } from '@/pipeline/visits';
import { branchOp, orgOp } from '../../_lib/op';

const id = z.uuid();
const none = z.object({}).optional();
const reason = z.string().trim().min(3).max(300);
const key = z.string().min(8).max(80);
const paisa = z.number().int().nonnegative().max(1_000_000_000_00);
const method = z.enum(METHOD_TYPES);

/** Daily operations: kitchen, waiter, cashier, floor. */
export const operationOps = {
  // ── Who am I here ─────────────────────────────────────────────────────────
  'me.org': orgOp({
    kind: 'query',
    permission: null,
    input: none,
    run: async (ctx) => {
      const mine = ctx.actor.type === 'staff' ? await accessIn(ctx.actor.userId, ctx.orgId) : null;
      const open = (id: string) => !mine || mine.some((a) => a.branchId === null || a.branchId === id);
      return {
      org: { id: ctx.org.id, slug: ctx.org.slug, name: ctx.org.name, status: ctx.org.status, isDemo: ctx.org.isDemo },
      actor: ctx.actor.type === 'staff' ? { name: ctx.actor.name, role: ctx.actor.roleKey } : { name: 'Support', role: 'support' },
      permissions: [...ctx.permissions],
      support: Boolean(ctx.supportSessionId),
      branches: (await listBranches(ctx.orgId)).filter((b) => open(b.id)).map((b) => ({ id: b.id, slug: b.slug, name: b.name, status: b.status })),
      hasPin: await hasPin(ctx),
      };
    },
  }),
  'me.branch': branchOp({
    kind: 'query',
    permission: null,
    input: none,
    run: async (ctx) => {
      const [flags, { config }, org, design] = await Promise.all([flagsFor(ctx), getConfig(ctx), findOrg(ctx.orgId), getDesign(ctx)]);
      return {
        org: { id: ctx.org.id, slug: ctx.org.slug, name: ctx.org.name, status: ctx.org.status, isDemo: ctx.org.isDemo },
        branch: { id: ctx.branch.id, slug: ctx.branch.slug, name: ctx.branch.name, timezone: ctx.branch.timezone, qrOrderingPaused: ctx.branch.qrOrderingPaused },
        actor: ctx.actor.type === 'staff' ? { userId: ctx.actor.userId, name: ctx.actor.name, role: ctx.actor.roleKey } : { userId: '', name: 'Support', role: 'support' },
        permissions: [...ctx.permissions],
        flags,
        support: Boolean(ctx.supportSessionId),
        autoLockMinutes: config.security.autoLockMinutes,
        // The restaurant's colours on staff screens, when it chose that (D-86).
        brand: org?.staffTheme
          ? { scheme: { color: org.brandColor, accent: org.accentColor, surface: org.surface }, look: { font: design.font, urduFont: design.urduFont, corners: design.corners, textSize: design.textSize, cards: design.cards }, logo: org.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null }
          : null,
        // How the kitchen wants its own screen (D-92), whatever the colours are.
        kitchen: design.kitchen,
        // Screens a branch switches on in Settings (D-78).
        features: { safety: config.foodSafety.enabled },
        hasPin: await hasPin(ctx),
      };
    },
  }),
  /** The live-updates connection's access token (security audit 2026-12-03): session cookies are HttpOnly. */
  'me.realtime': branchOp({ kind: 'query', permission: null, input: none, run: async () => ({ access: await realtimeToken() }) }),
  /** Two-step login (D-83): whether it is on for me. */
  'me.twoStep': orgOp({
    kind: 'query',
    permission: null,
    input: none,
    run: async (ctx) => ({ on: ctx.actor.type === 'staff' ? await twoStepOn(ctx.actor.userId) : false }),
  }),
  /** A new secret and its QR code for the authenticator app; nothing changes until a code confirms it. */
  'me.twoStepStart': orgOp({
    kind: 'command',
    permission: null,
    input: none,
    run: async (ctx) => {
      if (ctx.actor.type !== 'staff') throw new AppError('FORBIDDEN');
      const secret = await startTwoStep(ctx.actor.userId);
      const account = ctx.actor.name || 'staff';
      const qr = await QRCode.toDataURL(totpUri(secret, `${account} (${ctx.org.name})`, env().NEXT_PUBLIC_PRODUCT_NAME), { width: 320, margin: 1 });
      return { secret, qr };
    },
  }),
  'me.twoStepConfirm': orgOp({
    kind: 'command',
    permission: null,
    input: z.object({ code: z.string().trim().regex(/^\d{6}$/) }),
    run: async (ctx, i) => {
      if (ctx.actor.type !== 'staff') throw new AppError('FORBIDDEN');
      await rateLimit('totpPerUser', ctx.actor.userId);
      if (!(await checkTwoStep(ctx.actor.userId, i.code))) throw new AppError('WRONG_PIN', 'Wrong code');
      // This device has just proved it, so turning it on does not log the person out.
      await grantMfa(ctx.actor.userId, 'staff');
      return { on: true };
    },
  }),
  'me.twoStepOff': orgOp({
    kind: 'command',
    permission: null,
    input: z.object({ code: z.string().trim().regex(/^\d{6}$/) }),
    run: async (ctx, i) => {
      if (ctx.actor.type !== 'staff') throw new AppError('FORBIDDEN');
      await rateLimit('totpPerUser', ctx.actor.userId);
      await turnOffTwoStep(ctx, i.code);
      return { on: false };
    },
  }),
  'me.setPin': orgOp({ kind: 'command', permission: null, input: z.object({ pin: z.string().regex(/^\d{4,6}$/) }), run: async (ctx, i) => setOwnPin(ctx, i.pin) }),
  'me.checkPin': orgOp({ kind: 'command', permission: null, input: z.object({ pin: z.string().regex(/^\d{4,6}$/) }), run: async (ctx, i) => ({ ok: await checkPin(ctx, i.pin) }) }),

  // ── Kitchen ───────────────────────────────────────────────────────────────
  'kitchen.board': branchOp({ kind: 'query', permission: 'kitchen.view', input: z.object({ stationId: id.optional() }).optional(), refs: { stationId: 'station' }, run: (ctx, i) => kitchenBoard(ctx, i?.stationId) }),
  'kitchen.ticket': branchOp({
    kind: 'command',
    permission: 'kitchen.update',
    input: z.object({ ticketId: id, action: z.enum(['acknowledge', 'start', 'ready', 'recall']) }),
    refs: { ticketId: 'ticket' },
    run: (ctx, i) => ticketAction(ctx, i.ticketId, i.action),
  }),
  'kitchen.itemReady': branchOp({ kind: 'command', permission: 'kitchen.update', input: z.object({ ticketItemId: id, ready: z.boolean() }), refs: { ticketItemId: 'ticketItem' }, run: (ctx, i) => ticketItemReady(ctx, i.ticketItemId, i.ready) }),
  'kitchen.itemUnavailable': branchOp({
    kind: 'command',
    permission: 'kitchen.update',
    input: z.object({ orderId: id, orderItemId: id, reason, markSoldOut: z.boolean().default(false) }),
    refs: { orderId: 'order', orderItemId: 'orderItem' },
    run: async (ctx, i) => {
      const out = await cancelOrderItem(ctx, { ...i, by: 'kitchen' });
      if (i.markSoldOut && can(ctx, 'menu.availability')) await setAvailability(ctx, out.menuItemId, false);
      return out;
    },
  }),
  'kitchen.reject': branchOp({ kind: 'command', permission: 'order.reject', input: z.object({ orderId: id, reason }), refs: { orderId: 'order' }, run: (ctx, i) => rejectOrder(ctx, i.orderId, i.reason) }),
  'kitchen.printed': branchOp({ kind: 'command', permission: 'kitchen.update', flag: 'kitchen.print', input: z.object({ ticketId: id }), refs: { ticketId: 'ticket' }, run: async (ctx, i) => ({ count: await countPrint(ctx, i.ticketId) }) }),
  'menu.availability': branchOp({ kind: 'query', permission: 'menu.availability', input: none, run: (ctx) => availabilityPanel(ctx) }),
  'menu.setAvailability': branchOp({
    kind: 'command',
    permission: 'menu.availability',
    input: z.object({ itemId: id, available: z.boolean(), untilMinutes: z.number().int().min(5).max(1440).nullish() }),
    refs: { itemId: 'item' },
    run: (ctx, i) => setAvailability(ctx, i.itemId, i.available, i.untilMinutes ? new Date(Date.now() + i.untilMinutes * 60_000) : null),
  }),

  // ── Waiter ────────────────────────────────────────────────────────────────
  'waiter.home': branchOp({ kind: 'query', permission: 'task.view', input: none, run: (ctx) => waiterHome(ctx) }),
  'waiter.presence': branchOp({ kind: 'command', permission: 'task.update', input: z.object({ status: z.enum(['on_shift', 'break', 'off']) }), run: (ctx, i) => setPresence(ctx, i.status) }),
  'task.accept': branchOp({ kind: 'command', permission: 'task.update', module: 'service', input: z.object({ taskId: id }), refs: { taskId: 'task' }, run: (ctx, i) => acceptTask(ctx, i.taskId) }),
  'task.complete': branchOp({ kind: 'command', permission: 'task.update', module: 'service', input: z.object({ taskId: id }), refs: { taskId: 'task' }, run: (ctx, i) => completeRequestTask(ctx, i.taskId) }),
  'task.assign': branchOp({ kind: 'command', permission: 'task.assign', module: 'service', input: z.object({ taskId: id, userId: id }), refs: { taskId: 'task', userId: 'user' }, run: (ctx, i) => assignTask(ctx, i.taskId, i.userId) }),
  'request.set': branchOp({
    kind: 'command',
    permission: 'request.handle',
    input: z.object({ requestId: id, status: z.enum(['acknowledged', 'completed', 'cancelled']) }),
    refs: { requestId: 'request' },
    run: (ctx, i) => setRequestStatus(ctx, i.requestId, i.status),
  }),
  'request.create': branchOp({
    kind: 'command',
    permission: 'request.handle',
    module: 'requests',
    input: z.object({ tableId: id, visitId: id.nullish(), type: z.enum(REQUEST_TYPES), note: z.string().trim().max(200).nullish() }),
    refs: { tableId: 'table', visitId: 'visit' },
    run: async (ctx, i) => {
      await createServiceRequest(ctx, { tableId: i.tableId, visitId: i.visitId ?? null, type: i.type, note: i.note });
    },
  }),
  'visit.approve': branchOp({ kind: 'command', permission: 'session.approve', input: z.object({ visitId: id }), refs: { visitId: 'visit' }, run: (ctx, i) => approveVisit(ctx, i.visitId) }),
  'visit.reject': branchOp({ kind: 'command', permission: 'session.approve', input: z.object({ visitId: id, reason, block: z.boolean().optional() }), refs: { visitId: 'visit' }, run: (ctx, i) => rejectVisit(ctx, i.visitId, i.reason, { block: i.block }) }),
  'visit.open': branchOp({
    kind: 'command',
    permission: 'session.open',
    input: z.object({ tableId: id, guestCount: z.number().int().min(1).max(60).nullish(), notes: z.string().trim().max(200).nullish() }),
    refs: { tableId: 'table' },
    run: async (ctx, i) => ({ visitId: (await openVisit(ctx, i)).id }),
  }),
  'visit.guests': branchOp({ kind: 'command', permission: 'session.open', input: z.object({ visitId: id, guestCount: z.number().int().min(1).max(60) }), refs: { visitId: 'visit' }, run: (ctx, i) => updateGuestCount(ctx, i.visitId, i.guestCount) }),
  'order.pickedUp': branchOp({ kind: 'command', permission: 'task.update', input: z.object({ orderId: id }), refs: { orderId: 'order' }, run: (ctx, i) => markPickedUp(ctx, i.orderId) }),
  'order.served': branchOp({ kind: 'command', permission: 'task.update', input: z.object({ orderId: id }), refs: { orderId: 'order' }, run: (ctx, i) => markServed(ctx, i.orderId) }),
  'order.create': branchOp({
    kind: 'command',
    permission: 'order.create',
    input: placeOrderSchema.extend({ tableId: id }),
    refs: { tableId: 'table' },
    run: async (ctx, { tableId, ...input }) => {
      const { order, visit, repeated } = await placeOrder(ctx, { tableId, input, source: 'staff' });
      if (!repeated) await withTx((tx) => writeAudit(tx, ctx, { action: 'order.create', entityType: 'order', entityId: order.id, after: { number: order.orderNumber } }));
      return { orderId: order.id, orderNumber: order.orderNumber, visitId: visit.id };
    },
  }),
  'menu.current': branchOp({
    kind: 'query',
    permission: 'menu.view',
    input: none,
    run: async (ctx) => {
      const [menu, off, { config }] = await Promise.all([currentMenu(ctx), soldOutIds(ctx), getConfig(ctx)]);
      return { versionId: menu?.versionId ?? null, menu: menu?.snapshot ?? null, soldOut: [...off], noteMax: config.ordering.allowItemNotes ? config.ordering.noteMaxLength : 0, maxQty: config.ordering.maxQuantityPerLine };
    },
  }),

  // ── Cashier ───────────────────────────────────────────────────────────────
  'loyalty.link': branchOp({
    kind: 'command',
    permission: 'bill.view',
    module: 'loyalty',
    input: z.object({ visitId: id, phone: z.string().trim().min(10).max(24), name: z.string().trim().max(40).nullish(), consent: z.literal(true) }),
    refs: { visitId: 'visit' },
    run: async (ctx, i) => joinLoyalty(ctx, { visit: await getVisit(ctx, i.visitId), phone: i.phone, name: i.name, consent: i.consent }),
  }),
  'loyalty.redeem': branchOp({ kind: 'command', permission: 'bill.discount', module: 'loyalty', input: z.object({ billId: id }), refs: { billId: 'bill' }, run: async (ctx, i) => void (await redeemLoyalty(ctx, i.billId)) }),
  'cashier.board': branchOp({ kind: 'query', permission: 'bill.view', input: none, run: (ctx) => cashierBoard(ctx) }),
  'visit.detail': branchOp({ kind: 'query', permission: 'bill.view', input: z.object({ visitId: id }), refs: { visitId: 'visit' }, run: (ctx, i) => visitDetail(ctx, i.visitId) }),
  'visit.requestBill': branchOp({
    kind: 'command',
    permission: 'request.handle',
    module: 'billing',
    input: z.object({ visitId: id }),
    refs: { visitId: 'visit' },
    run: async (ctx, i) => requestBill(ctx, i.visitId, { withRequest: await isEnabled(ctx, 'service.requests') }),
  }),
  'order.cancel': branchOp({ kind: 'command', permission: 'order.cancel', input: z.object({ orderId: id, reason }), refs: { orderId: 'order' }, run: (ctx, i) => staffCancelOrder(ctx, i.orderId, i.reason) }),
  'order.cancelItem': branchOp({ kind: 'command', permission: 'order.cancel', input: z.object({ orderId: id, orderItemId: id, reason }), refs: { orderId: 'order', orderItemId: 'orderItem' }, run: (ctx, i) => cancelOrderItem(ctx, { ...i, by: 'staff' }) }),
  'bill.prepare': branchOp({ kind: 'command', permission: 'bill.issue', module: 'billing', input: z.object({ visitId: id, method: method.nullish() }), refs: { visitId: 'visit' }, run: async (ctx, i) => ({ billId: (await prepareBill(ctx, i.visitId, i.method ?? null)).id }) }),
  'bill.issue': branchOp({ kind: 'command', permission: 'bill.issue', module: 'billing', input: z.object({ visitId: id, method: method.nullish() }), refs: { visitId: 'visit' }, run: async (ctx, i) => ({ billId: (await issueBill(ctx, i.visitId, i.method ?? null)).id }) }),
  'bill.discount': branchOp({
    kind: 'command',
    permission: 'bill.discount',
    module: 'billing',
    input: z.object({ billId: id, type: z.enum(['discount_percent', 'discount_amount', 'comp']), value: paisa, reason }),
    refs: { billId: 'bill' },
    run: async (ctx, i) => {
      if (i.type === 'discount_percent' && i.value > 10_000) throw new AppError('VALIDATION', 'At most 100%');
      await discountBill(ctx, i.billId, i);
    },
  }),
  'bill.undoDiscount': branchOp({ kind: 'command', permission: 'bill.discount', module: 'billing', input: z.object({ billId: id, adjustmentId: id }), refs: { billId: 'bill', adjustmentId: 'adjustment' }, run: async (ctx, i) => void (await undoDiscount(ctx, i.billId, i.adjustmentId)) }),
  'bill.reopen': branchOp({ kind: 'command', permission: 'bill.reopen', module: 'billing', input: z.object({ billId: id, reason }), refs: { billId: 'bill' }, run: (ctx, i) => reopenBill(ctx, i.billId, i.reason) }),
  'bill.void': branchOp({ kind: 'command', permission: 'bill.void', module: 'billing', input: z.object({ billId: id, reason }), refs: { billId: 'bill' }, run: (ctx, i) => voidBill(ctx, i.billId, i.reason) }),
  'bill.chooseMethod': branchOp({
    kind: 'command',
    permission: 'payment.record',
    module: 'billing',
    input: z.object({ billId: id, method }),
    refs: { billId: 'bill' },
    run: async (ctx, i) => {
      const { bill, differencePaisa } = await chooseMethod(ctx, i.billId, i.method);
      return { totalPaisa: bill.totalPaisa, differencePaisa };
    },
  }),
  'payment.record': branchOp({
    kind: 'command',
    permission: 'payment.record',
    module: 'payments',
    input: z.object({ billId: id, method: z.enum(['cash', 'card_counter']), amountPaisa: paisa, cashTenderedPaisa: paisa.nullish(), reference: z.string().trim().max(60).nullish(), idempotencyKey: key }),
    refs: { billId: 'bill' },
    run: async (ctx, i) => {
      const r = await recordPayment(ctx, i);
      return { status: r.bill.status, changePaisa: r.changePaisa, receiptToken: r.bill.receiptToken };
    },
  }),
  'payment.verify': branchOp({ kind: 'command', permission: 'payment.verify', module: 'payments', input: z.object({ attemptId: id }), refs: { attemptId: 'attempt' }, run: async (ctx, i) => ({ status: (await verifyPayment(ctx, i.attemptId)).status }) }),
  'payment.reject': branchOp({ kind: 'command', permission: 'payment.verify', module: 'payments', input: z.object({ attemptId: id, reason: z.string().trim().max(200).default('') }), refs: { attemptId: 'attempt' }, run: (ctx, i) => rejectPayment(ctx, i.attemptId, i.reason) }),
  'payment.refund': branchOp({ kind: 'command', permission: 'payment.refund', module: 'payments', input: z.object({ attemptId: id, amountPaisa: paisa, reason }), refs: { attemptId: 'attempt' }, run: async (ctx, i) => ({ status: (await refundPayment(ctx, i)).status }) }),
  'payment.external': branchOp({
    kind: 'command',
    permission: 'payment.record',
    module: 'payments',
    input: z.object({ billId: id, invoiceRef: z.string().trim().min(1).max(60), method: z.enum(['cash', 'card_counter']), idempotencyKey: key }),
    refs: { billId: 'bill' },
    run: async (ctx, i) => ({ status: (await settleExternally(ctx, i)).status }),
  }),
  'visit.close': branchOp({
    kind: 'command',
    permission: 'session.close',
    input: z.object({ visitId: id, override: z.boolean().default(false), reason: z.string().trim().max(300).optional() }),
    refs: { visitId: 'visit' },
    run: async (ctx, i) => {
      if (i.override && !can(ctx, 'session.override')) throw new AppError('FORBIDDEN', 'A manager must do this');
      await closeVisit(ctx, i.visitId, { override: i.override, reason: i.reason, billingEnabled: await isEnabled(ctx, 'billing.enabled') });
    },
  }),
  'cashier.dayEnd': branchOp({ kind: 'query', permission: 'payment.record', module: 'billing', input: z.object({ date: z.iso.date().optional() }).optional(), run: (ctx, i) => dayEnd(ctx, i?.date) }),

  // ── Floor ─────────────────────────────────────────────────────────────────
  'floor.view': branchOp({ kind: 'query', permission: 'task.assign', input: none, run: (ctx) => floorView(ctx) }),
  'floor.moveVisit': branchOp({ kind: 'command', permission: 'session.move', input: z.object({ visitId: id, toTableId: id }), refs: { visitId: 'visit', toTableId: 'table' }, run: (ctx, i) => moveVisit(ctx, i.visitId, i.toTableId) }),
  'floor.pauseBranch': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({ paused: z.boolean() }),
    run: (ctx, i) =>
      withTx(async (tx) => {
        await setQrPaused(tx, ctx, i.paused);
        await signal(tx, ctx, ['tables', 'config'], 'branch', ctx.branchId);
      }),
  }),
  'floor.pauseTable': branchOp({ kind: 'command', permission: 'floor.manage', input: z.object({ tableId: id, paused: z.boolean() }), refs: { tableId: 'table' }, run: async (ctx, i) => void (await updateTable(ctx, { id: i.tableId, qrOrderingPaused: i.paused })) }),
  'floor.blockGuest': branchOp({
    kind: 'command',
    permission: 'guest.block',
    input: z.object({ guestId: id, blocked: z.boolean() }),
    refs: { guestId: 'guest' },
    run: (ctx, i) =>
      withTx(async (tx) => {
        await setGuestBlocked(tx, ctx, i.guestId, i.blocked);
        await writeAudit(tx, ctx, { action: i.blocked ? 'guest.block' : 'guest.unblock', entityType: 'guest', entityId: i.guestId });
        await signal(tx, ctx, 'tables', 'guest', i.guestId);
      }),
  }),
  'floor.sections': branchOp({ kind: 'command', permission: 'task.assign', input: z.object({ userId: id, areaIds: z.array(id).max(30) }), refs: { userId: 'user' }, run: (ctx, i) => setSections(ctx, i.userId, i.areaIds) }),
};
