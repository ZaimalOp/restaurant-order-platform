import 'server-only';
import { isAppError } from '@/core/errors';
import { log } from '@/core/logging';
import { requireBranch, type BranchContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { liveBillOfVisit } from '@/modules/billing';
import { getConfig } from '@/modules/config';
import { listTables } from '@/modules/floor';
import { memberWithRole } from '@/modules/identity';
import { boardTickets } from '@/modules/kitchen';
import { currentMenu, soldOutIds, type MenuSnapshot } from '@/modules/menu';
import { ordersByIds, ordersOfVisits } from '@/modules/ordering';
import { openRequests } from '@/modules/service';
import { liveVisits } from '@/modules/session';
import { issueBill, recordPayment } from '../billing';
import { assertDemo, staffContext, type RequestMeta } from '../context';
import { newDevice, resolveGuest } from '../guest';
import { ticketAction } from '../kitchen';
import { approveVisit, placeOrder } from '../orders';
import { closeVisit, createServiceRequest, markServed, requestBill, setRequestStatus } from '../visits';
import { DEMO_SLUG, demoOrg, demoQrToken } from './seed';

/** Tables the presenter uses: the big QR (1) and the guest pane (2). The simulator never touches them. */
export const PRESENTER_TABLES = new Set(['1', '2']);
const MAX_OPEN = 8;

async function act(what: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    // A presenter's tap may win the race; that is fine. Anything unexpected is logged.
    if (!isAppError(e)) log.warn('demo step failed', { what, error: e });
    return false;
  }
}

const chance = (p: number) => Math.random() < p;
const one = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

function randomLines(menu: MenuSnapshot, off: Set<string>, hour: number) {
  const open = new Set(menu.categories.filter((c) => !c.schedule || (hour >= parseInt(c.schedule.from, 10) && hour < parseInt(c.schedule.to, 10))).map((c) => c.id));
  const pool = menu.items.filter((i) => !off.has(i.id) && open.has(i.categoryId));
  return Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => {
    const item = one(pool);
    const variant = item.variants.length ? one(item.variants) : null;
    const chosen = item.groups.flatMap((g) => g.options.slice(0, g.min));
    const extra = chosen.reduce((s, o) => s + o.deltaPaisa, 0);
    const optionIds = chosen.map((o) => o.id);
    return { itemId: item.id, variantId: variant?.id ?? null, optionIds, quantity: chance(0.75) ? 1 : 2, note: null, seenUnitPaisa: (variant?.pricePaisa ?? item.pricePaisa) + extra };
  });
}

/**
 * One beat of a busy evening, through the same commands real guests and staff use (§20.2).
 * The demo console calls this every few seconds; there is no background worker (D-21).
 */
export async function simulateTick(meta: RequestMeta, branchSlug = 'gulberg'): Promise<{ open: number; did: string[] }> {
  const org = await demoOrg();
  if (!org) return { open: 0, did: [] };
  const person = async (role: 'waiter' | 'cashier' | 'kitchen_device', branchId: string) => (await memberWithRole(org.id, branchId, role))!.userId;
  const ctxOf = async (userId: string): Promise<BranchContext> => requireBranch(await staffContext({ userId }, DEMO_SLUG, branchSlug, meta));
  const probe = await import('@/modules/platform').then((m) => m.findBranchBySlug(org.id, branchSlug));
  if (!probe) return { open: 0, did: [] };
  const [waiter, cashier, kitchen] = await Promise.all((['waiter', 'cashier', 'kitchen_device'] as const).map(async (r) => ctxOf(await person(r, probe.id))));
  assertDemo(waiter);

  const now = clock.now().getTime();
  const age = (d: Date | null | undefined) => (d ? (now - d.getTime()) / 1000 : 0);
  const did: string[] = [];
  const tables = await listTables(waiter);
  const label = new Map(tables.map((t) => [t.id, t.label]));
  const mine = (tableId: string | null | undefined) => Boolean(tableId) && !PRESENTER_TABLES.has(label.get(tableId!) ?? '');
  const visits = (await liveVisits(waiter)).filter((v) => mine(v.tableId));
  const { config } = await getConfig(waiter);

  // Staff approve new tables.
  for (const v of visits.filter((x) => x.status === 'PENDING_APPROVAL' && age(x.createdAt) > 6).slice(0, 2)) {
    if (await act('approve', () => approveVisit(waiter, v.id))) did.push('approve');
  }

  // Kitchen works through its tickets.
  const tickets = await boardTickets(kitchen);
  const ticketOrders = await ordersByIds(kitchen, tickets.map((t) => t.orderId));
  let moved = 0;
  const note = (what: string) => {
    moved++;
    did.push(what);
  };
  for (const t of tickets) {
    if (moved >= 3 || !mine(ticketOrders.get(t.orderId)?.tableId)) continue;
    if (t.status === 'NEW' && age(t.createdAt) > 7) {
      if (await act('start', () => ticketAction(kitchen, t.id, config.kitchen.acceptStep ? 'acknowledge' : 'start'))) note('kitchen');
    } else if (t.status === 'ACKNOWLEDGED' && age(t.acknowledgedAt ?? t.createdAt) > 5) {
      if (await act('start', () => ticketAction(kitchen, t.id, 'start'))) note('kitchen');
    } else if (t.status === 'IN_PROGRESS' && age(t.startedAt ?? t.createdAt) > 18 + (parseInt(t.id.slice(0, 2), 16) % 20)) {
      if (await act('ready', () => ticketAction(kitchen, t.id, 'ready'))) note('ready');
    }
  }

  // Waiters serve and answer requests.
  const orders = await ordersOfVisits(waiter, visits.map((v) => v.id));
  for (const o of orders.filter((x) => x.status === 'READY' && age(x.readyAt) > 10).slice(0, 2)) {
    if (await act('serve', () => markServed(waiter, o.id))) did.push('serve');
  }
  for (const r of (await openRequests(waiter)).filter((x) => mine(x.tableId) && age(x.createdAt) > 9).slice(0, 2)) {
    if (await act('request', () => setRequestStatus(waiter, r.id, r.status === 'open' ? 'acknowledged' : 'completed'))) did.push('request');
  }

  // Finished tables ask for the bill, pay and leave.
  for (const v of visits) {
    const own = orders.filter((o) => o.sessionId === v.id);
    const finished = own.length > 0 && own.every((o) => ['SERVED', 'CANCELLED', 'REJECTED'].includes(o.status));
    if (v.status === 'OPEN' && finished && age(v.lastActivityAt) > 25 && chance(0.5)) {
      if (await act('bill', () => requestBill(waiter, v.id, { withRequest: false }))) did.push('bill');
    } else if (v.status === 'BILL_REQUESTED' && age(v.billRequestedAt) > 10) {
      if (await act('issue', () => issueBill(cashier, v.id, 'cash'))) did.push('issue');
    } else if (v.status === 'BILL_OPEN' && age(v.billRequestedAt) > 25) {
      const bill = await liveBillOfVisit(cashier, v.id);
      const left = bill ? bill.totalPaisa - bill.paidPaisa : 0;
      if (bill && left > 0 && (await act('pay', () => recordPayment(cashier, { billId: bill.id, method: chance(0.6) ? 'cash' : 'card_counter', amountPaisa: left, idempotencyKey: `sim-${bill.id}-${left}` })))) did.push('pay');
    } else if (v.status === 'PAID' && age(v.paidAt) > 8) {
      if (await act('close', () => closeVisit(cashier, v.id, { override: false, billingEnabled: true }))) did.push('close');
    }
  }

  // New guests arrive; seated guests order more or ask for something.
  const menu = await currentMenu(waiter);
  if (menu) {
    const off = new Set(await soldOutIds(waiter));
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: waiter.branch.timezone }).format(clock.now()));
    const busy = new Set((await liveVisits(waiter)).map((v) => v.tableId));
    // Guests sit at tables; the takeaway counter (D-60) is left to the presenter.
    const free = tables.filter((t) => t.isActive && t.kind === 'dine_in' && !busy.has(t.id) && mine(t.id));
    const key = () => `sim-${now}-${Math.random().toString(36).slice(2, 10)}`;
    if (free.length && visits.length < MAX_OPEN && chance(0.65)) {
      const table = one(free);
      if (chance(0.72)) {
        const g = await resolveGuest(demoQrToken(branchSlug, table.label), newDevice(), meta);
        if (await act('guest order', () => placeOrder(g.ctx, { tableId: table.id, source: 'guest_qr', device: { hash: g.device, locale: chance(0.3) ? 'ur' : 'en' }, qrEnabled: g.flags['ordering.qr'], input: { idempotencyKey: key(), lines: randomLines(menu.snapshot, off, hour), note: null } }))) did.push('order');
      } else if (await act('staff order', () => placeOrder(waiter, { tableId: table.id, source: 'staff', input: { idempotencyKey: key(), lines: randomLines(menu.snapshot, off, hour), note: null } }))) did.push('order');
    }
    const seated = visits.filter((v) => v.status === 'OPEN' && v.kind === 'dine_in');
    if (seated.length && chance(0.18)) {
      const v = one(seated);
      if (await act('more', () => placeOrder(waiter, { tableId: v.tableId, source: 'staff', input: { idempotencyKey: key(), lines: randomLines(menu.snapshot, off, hour), note: null } }))) did.push('order');
    }
    if (seated.length && chance(0.2)) {
      const v = one(seated);
      if (await act('ask', () => createServiceRequest(waiter, { tableId: v.tableId, visitId: v.id, type: one(['water', 'napkins', 'cutlery', 'call_waiter'] as const) }))) did.push('ask');
    }
  }
  return { open: visits.length, did };
}
