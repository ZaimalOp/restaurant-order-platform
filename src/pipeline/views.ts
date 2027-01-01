import 'server-only';
import { flagsFor } from '@/core/flags';
import type { BranchContext } from '@/core/tenant';
import { businessDate, businessDayRange, clock } from '@/core/time';
import { dayTotals, liveBillOfVisit, liveBillsOfVisits, searchBills } from '@/modules/billing';
import { getConfig, getConfigVersion, listPaymentMethods } from '@/modules/config';
import { listAreas, listTables, tableLabels } from '@/modules/floor';
import { staffNames } from '@/modules/identity';
import { boardTickets, openTickets, ticketsOfOrder, urgency } from '@/modules/kitchen';
import { currentMenu, listStations, soldOutIds } from '@/modules/menu';
import { isActiveOrder, ordersByIds, ordersInStatus, ordersOfVisit, ordersOfVisits, type OrderWithItems } from '@/modules/ordering';
import { attemptsOfBill, methodTotals, openClaims, refundsOfBill, claimedAmong } from '@/modules/payments';
import { getPresence, getSections, liveTasks, openRequests, requestsByIds, taskVisibleTo } from '@/modules/service';
import { blockedPhones, feedbackByIds, getVisit, guestsOfVisit, liveVisits, visitsByIds, type VisitRow } from '@/modules/session';
import { loyaltyOfVisit } from './loyalty';

/** Read models for staff screens. They join several modules, so they live in the pipeline layer. */

const lineView = (i: OrderWithItems['items'][number]) => ({
  id: i.id,
  menuItemId: i.menuItemId,
  nameEn: i.nameEn,
  nameUr: i.nameUr,
  variantEn: i.variantNameEn,
  variantUr: i.variantNameUr,
  modifiers: i.modifiers.map((m) => ({ en: m.optionNameEn, ur: m.optionNameUr })),
  quantity: i.quantity,
  note: i.note,
  status: i.status,
  cancelReason: i.cancelReason,
  stationId: i.stationId,
  unitPaisa: i.unitPricePaisa,
});

/** Who collects a takeaway visit and when; null for a dine-in visit (D-60). Staff screens show it instead of a table. */
export const takeawayOf = (v: VisitRow | undefined | null): { name: string | null; at: Date | null } | null => (v?.kind === 'takeaway' ? { name: v.pickupName, at: v.pickupAt } : null);

export async function kitchenBoard(ctx: BranchContext, stationId?: string) {
  const [tickets, stations, { config }, flags] = await Promise.all([boardTickets(ctx, stationId), listStations(ctx), getConfig(ctx), flagsFor(ctx)]);
  const orders = await ordersByIds(
    ctx,
    tickets.map((t) => t.orderId),
  );
  const visits = await visitsByIds(
    ctx,
    [...orders.values()].map((o) => o.sessionId),
  );
  const labels = await tableLabels(
    ctx,
    [...visits.values()].map((v) => v.tableId),
  );
  return {
    now: clock.now(),
    stations: stations.map((s) => ({ id: s.id, name: s.name, printEnabled: s.printEnabled })),
    config: {
      acceptStep: config.kitchen.acceptStep,
      itemLevelStatus: config.kitchen.itemLevelStatus,
      overdueAfterMinutes: config.kitchen.overdueAfterMinutes,
      sound: config.kitchen.sound,
      print: { ...config.kitchen.print, enabled: config.kitchen.print.enabled && flags['kitchen.print'] },
    },
    tickets: tickets.flatMap((t) => {
      const o = orders.get(t.orderId);
      if (!o) return [];
      const visit = visits.get(o.sessionId);
      const table = visit ? labels.get(visit.tableId) : undefined;
      return [
        {
          id: t.id,
          status: t.status,
          version: t.version,
          stationId: t.stationId,
          createdAt: t.createdAt,
          startedAt: t.startedAt,
          readyAt: t.readyAt,
          printedCount: t.printedCount,
          orderId: o.id,
          orderNumber: o.orderNumber,
          orderStatus: o.status,
          source: o.source,
          isFirst: o.isFirst,
          note: o.guestNote,
          table: table?.label ?? '',
          areaEn: table?.areaEn ?? '',
          areaUr: table?.areaUr ?? null,
          takeaway: takeawayOf(visit),
          items: t.items.flatMap((ti) => {
            const line = o.items.find((i) => i.id === ti.orderItemId);
            return line ? [{ ...lineView(line), ticketItemId: ti.id, ticketItemStatus: ti.status }] : [];
          }),
        },
      ];
    }),
  };
}

export async function availabilityPanel(ctx: BranchContext) {
  const [menu, off] = await Promise.all([currentMenu(ctx), soldOutIds(ctx)]);
  return {
    items: (menu?.snapshot.items ?? []).map((i) => ({ id: i.id, nameEn: i.nameEn, nameUr: i.nameUr, categoryId: i.categoryId, available: !off.has(i.id) })),
    categories: menu?.snapshot.categories ?? [],
  };
}

export async function waiterHome(ctx: BranchContext) {
  const me = ctx.actor.type === 'staff' ? ctx.actor.userId : '';
  const isManager = ctx.permissions.has('task.assign');
  const [{ config }, flags, tasks, ready, visits, requests, presence, tables, areas, sections] = await Promise.all([
    getConfig(ctx),
    flagsFor(ctx),
    liveTasks(ctx),
    // Derived from orders, so it works even when task creation is delayed or failing (§3.6).
    ordersInStatus(ctx, ['READY', 'PICKED_UP']),
    liveVisits(ctx),
    openRequests(ctx),
    getPresence(ctx),
    listTables(ctx),
    listAreas(ctx),
    getSections(ctx),
  ]);
  const visitById = new Map(visits.map((v) => [v.id, v]));
  const labels = await tableLabels(ctx, [...tables.map((t) => t.id), ...tasks.map((t) => t.tableId), ...requests.map((r) => r.tableId)]);
  const pending = visits.filter((v) => v.status === 'PENDING_APPROVAL');
  const pendingOrders = await ordersOfVisits(
    ctx,
    pending.map((v) => v.id),
  );
  const taskRequests = await requestsByIds(
    ctx,
    tasks.filter((t) => t.type === 'service_request').map((t) => t.refId),
  );
  const names = await staffNames(
    ctx,
    tasks.map((t) => t.assignedTo).filter((x): x is string => Boolean(x)),
  );
  const ratings = await feedbackByIds(
    ctx,
    tasks.filter((t) => t.type === 'check_table').map((t) => t.refId),
  );
  const waitingClaims = await claimedAmong(
    ctx,
    tasks.filter((t) => t.type === 'verify_payment').map((t) => t.refId),
  );
  const label = (id: string) => ({ table: labels.get(id)?.label ?? '', areaEn: labels.get(id)?.areaEn ?? '', areaUr: labels.get(id)?.areaUr ?? null });
  const mine = presence.find((p) => p.userId === me);
  const covered = new Set(tasks.filter((t) => t.type === 'service_request').map((t) => t.refId));
  const myAreas = new Set(sections.filter((s) => s.userId === me).map((s) => s.areaId));
  return {
    now: clock.now(),
    me: { userId: me, status: mine?.status ?? 'off', isManager },
    pickupStep: config.service.pickupStep,
    mode: config.service.assignmentMode,
    opening: config.session.opening,
    billingOn: flags['billing.enabled'],
    push: flags['service.web_push'],
    tasks: tasks
      .filter((t) => (t.type === 'service_request' || (t.type === 'verify_payment' && waitingClaims.has(t.refId)) || t.type === 'check_table') && taskVisibleTo(t, me, isManager, config.service.assignmentMode))
      .map((t) => {
        const r = taskRequests.get(t.refId);
        const f = t.type === 'check_table' ? ratings.get(t.refId) : undefined;
        return {
          id: t.id,
          type: t.type,
          kind: r?.type ?? t.type,
          note: r?.note ?? f?.comment ?? null,
          rating: f?.rating ?? null,
          status: t.status,
          assignedTo: t.assignedTo,
          assignee: t.assignedTo ? (names.get(t.assignedTo) ?? '') : null,
          mine: t.assignedTo === me,
          escalation: t.escalationLevel,
          createdAt: t.createdAt,
          refId: t.refId,
          ...label(t.tableId),
        };
      }),
    // Requests whose task was never created still show up.
    loose: requests.filter((r) => !covered.has(r.id)).map((r) => ({ id: r.id, kind: r.type, note: r.note, status: r.status, createdAt: r.createdAt, ...label(r.tableId) })),
    ready: ready.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      readyAt: o.readyAt,
      ...label(visitById.get(o.sessionId)?.tableId ?? o.tableId),
      takeaway: takeawayOf(visitById.get(o.sessionId)),
      items: o.items.filter((i) => i.status === 'active').map(lineView),
    })),
    approvals: pending.map((v) => ({
      visitId: v.id,
      createdAt: v.createdAt,
      // Somebody sits at this table already: a yes adds this phone and its order to their visit (D-90).
      joins: seatedAt(visits, v)?.status ?? null,
      ...label(v.tableId),
      takeaway: takeawayOf(v),
      orders: pendingOrders.filter((o) => o.sessionId === v.id && o.status === 'PENDING_APPROVAL').map((o) => ({ id: o.id, orderNumber: o.orderNumber, note: o.guestNote, totalPaisa: o.itemsTotalPaisa, items: o.items.map(lineView) })),
    })),
    areas: areas.map((a) => ({ id: a.id, nameEn: a.nameEn, nameUr: a.nameUr, mine: myAreas.has(a.id) })),
    tables: await Promise.all(
      tables.map(async (t) => {
        const v = visits.find((x) => x.tableId === t.id && x.status !== 'PENDING_APPROVAL');
        const waits = v ? undefined : pending.find((x) => x.tableId === t.id);
        return { id: t.id, label: t.label, areaId: t.areaId, seats: t.seats, visitId: v?.id ?? null, status: v?.status ?? waits?.status ?? null, guestCount: v?.guestCount ?? null, since: (v ?? waits)?.createdAt ?? null, code: v ? await codeOf(ctx, v) : null };
      }),
    ),
  };
}

/** The open visit at the table of a waiting phone, if there is one (D-90). */
const seatedAt = (visits: VisitRow[], waiting: VisitRow): VisitRow | undefined =>
  waiting.kind === 'dine_in' ? visits.find((x) => x.tableId === waiting.tableId && x.kind === 'dine_in' && x.status !== 'PENDING_APPROVAL') : undefined;

/** The table code staff can read out to a guest (D-90): open dine-in visits only, and only where the branch uses it. */
async function codeOf(ctx: BranchContext, v: VisitRow): Promise<string | null> {
  if (v.kind !== 'dine_in' || !['OPEN', 'BILL_REQUESTED', 'BILL_OPEN'].includes(v.status)) return null;
  return (await getConfigVersion(ctx, v.configVersion)).config.session.tableCode ? v.joinCode : null;
}

export async function visitDetail(ctx: BranchContext, visitId: string) {
  const visit = await getVisit(ctx, visitId);
  const [{ config }, flags, orders, bill, labels, guests, methods] = await Promise.all([
    getConfigVersion(ctx, visit.configVersion),
    flagsFor(ctx),
    ordersOfVisit(ctx, visitId),
    liveBillOfVisit(ctx, visitId),
    tableLabels(ctx, [visit.tableId]),
    guestsOfVisit(ctx, visitId),
    listPaymentMethods(ctx),
  ]);
  const attempts = bill ? await attemptsOfBill(ctx, bill.id) : [];
  const refunds = bill ? await refundsOfBill(ctx, bill.id) : [];
  const names = await staffNames(
    ctx,
    [visit.openedByUserId, visit.approvedBy, ...orders.map((o) => o.placedByUserId)].filter((x): x is string => Boolean(x)),
  );
  return {
    now: clock.now(),
    visit: {
      id: visit.id,
      status: visit.status,
      tableId: visit.tableId,
      table: labels.get(visit.tableId)?.label ?? '',
      areaEn: labels.get(visit.tableId)?.areaEn ?? '',
      areaUr: labels.get(visit.tableId)?.areaUr ?? null,
      guestCount: visit.guestCount,
      createdAt: visit.createdAt,
      openedVia: visit.openedVia,
      openedBy: visit.openedByUserId ? (names.get(visit.openedByUserId) ?? null) : null,
      takeaway: takeawayOf(visit),
      payMethod: visit.payMethod,
      code: await codeOf(ctx, visit),
    },
    guests,
    loyalty: flags['loyalty.stamps'] ? await loyaltyOfVisit(ctx, visit.id) : null,
    // Sign-up codes (D-79): the box shows while the branch offers them.
    offers: (await getConfig(ctx)).config.welcomeOffer.enabled,
    billing: {
      enabled: flags['billing.enabled'],
      split: flags['billing.split'],
      mode: config.billing.mode,
      serviceChargeLabel: { en: config.billing.serviceCharge.labelEn, ur: config.billing.serviceCharge.labelUr },
      capBps: ctx.actor.type === 'staff' && ctx.actor.roleKey === 'cashier' ? config.billing.discountCaps.cashierMaxBps : null,
      methods: config.payments.methods.map((m) => ({ type: m.type, configId: m.configId ?? methods.find((x) => x.methodType === m.type)?.id ?? null, label: methods.find((x) => x.id === m.configId)?.labelEn ?? null })),
      taxVariesByMethod: Boolean(config.billing.taxProfileId),
    },
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      source: o.source,
      by: o.placedByUserId ? (names.get(o.placedByUserId) ?? null) : null,
      note: o.guestNote,
      createdAt: o.createdAt,
      totalPaisa: o.itemsTotalPaisa,
      rejectionReason: o.rejectionReason,
      cancelReason: o.cancelReason,
      items: o.items.map(lineView),
    })),
    bill: bill
      ? {
          ...bill,
          calcInput: undefined,
          taxIsIncluded: Boolean((bill.calcInput as { taxIsIncluded?: boolean } | null)?.taxIsIncluded),
          attempts: attempts.map((a) => ({ id: a.id, methodType: a.methodType, amountPaisa: a.amountPaisa, status: a.status, claimedAt: a.guestClaimedAt, reference: a.guestReferenceText ?? a.providerReference, verifiedAt: a.verifiedAt, changePaisa: a.changePaisa })),
          refunds,
        }
      : null,
  };
}

/** One card per table with whoever sits there, and one per takeaway visit next to the counter's own. */
function cards<T extends { id: string; kind: string }>(tables: T[], visits: VisitRow[]): { t: T; v: VisitRow | undefined }[] {
  return tables.flatMap((t) => (t.kind === 'takeaway' ? [undefined, ...visits.filter((x) => x.tableId === t.id)] : [visits.find((x) => x.tableId === t.id && x.status !== 'PENDING_APPROVAL')]).map((v) => ({ t, v })));
}

export async function cashierBoard(ctx: BranchContext) {
  const [tables, areas, visits, claims, flags] = await Promise.all([listTables(ctx), listAreas(ctx), liveVisits(ctx), openClaims(ctx), flagsFor(ctx)]);
  const ids = visits.map((v) => v.id);
  const [bills, orders] = await Promise.all([liveBillsOfVisits(ctx, ids), ordersOfVisits(ctx, ids)]);
  const claimBills = new Map(bills.map((b) => [b.id, b]));
  const labels = await tableLabels(
    ctx,
    visits.map((v) => v.tableId),
  );
  return {
    now: clock.now(),
    billingOn: flags['billing.enabled'],
    areas: areas.map((a) => ({ id: a.id, nameEn: a.nameEn, nameUr: a.nameUr })),
    tables: cards(tables, visits).map(({ t, v }) => {
      const b = v ? bills.find((x) => x.sessionId === v.id) : undefined;
      const mine = v ? orders.filter((o) => o.sessionId === v.id) : [];
      return {
        id: t.kind === 'takeaway' && v ? v.id : t.id,
        tableId: t.id,
        label: t.label,
        takeaway: takeawayOf(v),
        payMethod: v?.payMethod ?? null,
        areaId: t.areaId,
        visitId: v?.id ?? null,
        status: v?.status ?? null,
        since: v?.createdAt ?? null,
        guestCount: v?.guestCount ?? null,
        bill: b ? { id: b.id, number: b.billNumber, status: b.status, totalPaisa: b.totalPaisa, paidPaisa: b.paidPaisa } : null,
        orders: mine.map((o) => o.orderNumber),
        activeOrders: mine.filter((o) => isActiveOrder(o.status)).length,
        runningPaisa: mine.filter((o) => !['CANCELLED', 'REJECTED', 'PENDING_APPROVAL'].includes(o.status)).reduce((s, o) => s + o.itemsTotalPaisa, 0),
      };
    }),
    claims: claims.map((a) => {
      const b = claimBills.get(a.billId);
      const v = b ? visits.find((x) => x.id === b.sessionId) : undefined;
      return { id: a.id, amountPaisa: a.amountPaisa, claimedAt: a.guestClaimedAt, reference: a.guestReferenceText, billNumber: b?.billNumber ?? null, visitId: v?.id ?? null, table: v ? (labels.get(v.tableId)?.label ?? '') : '' };
    }),
  };
}

export async function dayEnd(ctx: BranchContext, date?: string) {
  const day = date ?? businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const { from, to } = businessDayRange(day, ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const [totals, methods, bills] = await Promise.all([dayTotals(ctx, day), methodTotals(ctx, from, to), searchBills(ctx, { businessDate: day, limit: 200 })]);
  return { date: day, totals, methods, bills: bills.map((b) => ({ id: b.id, number: b.billNumber, status: b.status, totalPaisa: b.totalPaisa, paidPaisa: b.paidPaisa, issuedAt: b.issuedAt, receiptToken: b.receiptToken })) };
}

export async function floorView(ctx: BranchContext) {
  const [{ config }, tables, areas, visits, tickets, tasks, requests, claims, presence, sections, blocked] = await Promise.all([
    getConfig(ctx),
    listTables(ctx),
    listAreas(ctx),
    liveVisits(ctx),
    openTickets(ctx),
    liveTasks(ctx),
    openRequests(ctx),
    openClaims(ctx),
    getPresence(ctx),
    getSections(ctx),
    blockedPhones(ctx),
  ]);
  const now = clock.now();
  const ids = visits.map((v) => v.id);
  const [bills, orders, names] = await Promise.all([
    liveBillsOfVisits(ctx, ids),
    ordersOfVisits(ctx, ids),
    staffNames(
      ctx,
      tasks.map((t) => t.assignedTo).filter((x): x is string => Boolean(x)),
    ),
  ]);
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const visitTable = new Map(visits.map((v) => [v.id, v.tableId]));
  const claimsWaiting = await claimedAmong(
    ctx,
    tasks.filter((t) => t.type === 'verify_payment').map((t) => t.refId),
  );
  const overdue = tickets.filter((t) => urgency((now.getTime() - t.createdAt.getTime()) / 1000, config.kitchen.overdueAfterMinutes) === 'overdue');
  const overdueByTable = new Map<string, { ticketId: string; orderNumber: number; since: Date }[]>();
  for (const t of overdue) {
    const o = orderById.get(t.orderId);
    const tableId = o ? visitTable.get(o.sessionId) : undefined;
    if (o && tableId) overdueByTable.set(tableId, [...(overdueByTable.get(tableId) ?? []), { ticketId: t.id, orderNumber: o.orderNumber, since: t.createdAt }]);
  }
  const claimBill = new Map(bills.map((b) => [b.id, b]));
  const claimTables = new Set(claims.map((c) => visitTable.get(claimBill.get(c.billId)?.sessionId ?? '')).filter(Boolean));
  const idleAfter = config.session.idleWarningMinutes * 60_000;
  return {
    now,
    qrPaused: ctx.branch.qrOrderingPaused,
    mode: config.service.assignmentMode,
    areas: areas.map((a) => ({ id: a.id, nameEn: a.nameEn, nameUr: a.nameUr })),
    tables: cards(tables, visits).map(({ t, v }) => {
      const b = v ? bills.find((x) => x.sessionId === v.id) : undefined;
      const takeawayVisit = t.kind === 'takeaway' && v;
      const waiting = visits.filter((x) => x.status === 'PENDING_APPROVAL' && (t.kind === 'takeaway' ? x.id === v?.id : x.tableId === t.id));
      return {
        id: takeawayVisit ? v.id : t.id,
        tableId: t.id,
        kind: t.kind,
        takeaway: takeawayOf(v),
        label: t.label,
        areaId: t.areaId,
        seats: t.seats,
        qrPaused: t.qrOrderingPaused,
        visitId: v?.id ?? null,
        status: v?.status ?? waiting[0]?.status ?? null,
        since: (v ?? waiting[0])?.createdAt ?? null,
        guestCount: v?.guestCount ?? null,
        // Each phone waiting for a yes, by itself (D-90).
        waiting: waiting.map((w) => {
          const mine = orders.filter((o) => o.sessionId === w.id && o.status === 'PENDING_APPROVAL');
          return { visitId: w.id, since: w.createdAt, joins: Boolean(seatedAt(visits, w)), items: mine.flatMap((o) => o.items.map(lineView)), totalPaisa: mine.reduce((s, o) => s + o.itemsTotalPaisa, 0) };
        }),
        openPaisa: b && b.status !== 'DRAFT' ? b.totalPaisa - b.paidPaisa : orders.filter((o) => o.sessionId === v?.id && !['CANCELLED', 'REJECTED', 'PENDING_APPROVAL'].includes(o.status)).reduce((s, o) => s + o.itemsTotalPaisa, 0),
        flags: {
          overdue: takeawayVisit ? tickets.some((k) => overdue.includes(k) && orderById.get(k.orderId)?.sessionId === v.id) : (overdueByTable.get(t.id) ?? []).length > 0,
          request: !takeawayVisit && requests.some((r) => r.tableId === t.id && r.status === 'open'),
          pending: waiting.length > 0,
          claim: takeawayVisit ? claims.some((c) => claimBill.get(c.billId)?.sessionId === v.id) : claimTables.has(t.id),
          idle: Boolean(v && now.getTime() - v.lastActivityAt.getTime() > idleAfter),
        },
      };
    }),
    exceptions: {
      overdue: [...overdueByTable.entries()].flatMap(([tableId, list]) => list.map((x) => ({ tableId, ...x }))),
      escalated: tasks.filter((t) => t.escalationLevel > 0).map((t) => ({ id: t.id, type: t.type, tableId: t.tableId, level: t.escalationLevel, createdAt: t.createdAt, assignee: t.assignedTo ? (names.get(t.assignedTo) ?? null) : null })),
      requests: requests.filter((r) => r.status === 'open').map((r) => ({ id: r.id, kind: r.type, tableId: r.tableId, createdAt: r.createdAt })),
      claims: claims.map((c) => ({ id: c.id, amountPaisa: c.amountPaisa, claimedAt: c.guestClaimedAt, tableId: visitTable.get(claimBill.get(c.billId)?.sessionId ?? '') ?? null })),
      idle: visits.filter((v) => now.getTime() - v.lastActivityAt.getTime() > idleAfter).map((v) => ({ visitId: v.id, tableId: v.tableId, since: v.lastActivityAt })),
    },
    tasks: tasks.filter((t) => t.type !== 'verify_payment' || claimsWaiting.has(t.refId)).map((t) => ({ id: t.id, type: t.type, tableId: t.tableId, status: t.status, assignedTo: t.assignedTo, assignee: t.assignedTo ? (names.get(t.assignedTo) ?? null) : null, createdAt: t.createdAt })),
    blocked: blocked.map((g) => ({ guestId: g.guestId, tableId: g.tableId, at: g.lastSeenAt })),
    staff: presence.map((p) => ({ ...p, areaIds: sections.filter((s) => s.userId === p.userId).map((s) => s.areaId) })),
  };
}

/** Ticket data for printing: one order's lines for one station. */
export async function ticketForPrint(ctx: BranchContext, orderId: string, ticketId: string) {
  const ticket = (await ticketsOfOrder(ctx, orderId)).find((t) => t.id === ticketId);
  return ticket ?? null;
}

/** Kitchen tickets past the late limit right now (reports, §11.7). */
export async function overdueTickets(ctx: BranchContext): Promise<number> {
  const [{ config }, tickets] = await Promise.all([getConfig(ctx), openTickets(ctx)]);
  const now = clock.now().getTime();
  return tickets.filter((t) => urgency((now - t.createdAt.getTime()) / 1000, config.kitchen.overdueAfterMinutes) === 'overdue').length;
}
