import 'server-only';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { flagsFor, type FlagKey } from '@/core/flags';
import { hmac, randomToken } from '@/core/ids';
import { storage } from '@/core/storage';
import { regionOf, requireBranch, type BranchContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { liveBillOfVisit, getBill, type FullBill, taxRatesByMethod, totalsByMethod } from '@/modules/billing';
import { getConfig, getConfigVersion, getDesign, guestDesign, listPaymentMethods, type BranchConfig, type MethodType } from '@/modules/config';
import { getTable, resolveQr, tableLabels, type TableRow } from '@/modules/floor';
import { currentMenu, soldOutIds } from '@/modules/menu';
import { guestMayCancel, ordersOfVisit, visitHasOrders, visitHasOrdersAtTable } from '@/modules/ordering';
import { attemptsOfBill, paymentProviders } from '@/modules/payments';
import { findBranch, findOrg, toBranchRef, toOrgRef, type OrgRow } from '@/modules/platform';
import { requestsOfVisit } from '@/modules/service';
import { getVisit, guestOf, hasFeedback, joinVisit, lastVisitOfDevice, liveVisitAtTable, orderingAllowed, takeawayVisitOfDevice, visitForPhone, visitOfDevice, type VisitRow } from '@/modules/session';
import { loyaltyOfVisit } from './loyalty';
import { backgroundContext, newRequestId, type RequestMeta } from './context';
import { orderingBlock } from './orders';

export const GUEST_COOKIE = 'guest_device';
export const GUEST_HOURS = 12;
export const newDevice = (): string => randomToken(24);
/** Only this hash is ever stored. It includes the restaurant, so one phone cannot be followed across restaurants (§17 item 10). */
export const deviceHash = (raw: string, orgId: string): string => hmac(env().GUEST_COOKIE_SECRET, `device:${orgId}:${raw}`);

export interface GuestScope {
  ctx: BranchContext;
  org: OrgRow;
  table: TableRow;
  device: string;
  /** The visit this phone takes part in: open, or still waiting for a yes. */
  visit: VisitRow | null;
  /** An open visit at this table that this phone was not let into (D-90). Never show anything of it. */
  closedTo: VisitRow | null;
  config: BranchConfig;
  flags: Record<FlagKey, boolean>;
}

/**
 * Scope comes only from the QR token and the device cookie (§3.2). The guest sees the visit their phone takes
 * part in at this table, else their visit that staff moved away from this table. Whoever is sitting here stays
 * out of sight for a phone nobody let in (D-90), unless the branch switched the table code off.
 */
export async function resolveGuest(token: string, rawDevice: string, meta: RequestMeta = { requestId: newRequestId() }): Promise<GuestScope> {
  const found = await resolveQr(token);
  if (!found) throw new AppError('QR_INACTIVE');
  const [org, branch] = await Promise.all([findOrg(found.orgId), findBranch(found.orgId, found.branchId)]);
  if (!org || !branch) throw new AppError('QR_INACTIVE');
  const device = deviceHash(rawDevice, org.id);
  const ctx = requireBranch({
    orgId: org.id,
    org: toOrgRef(org),
    branchId: branch.id,
    branch: toBranchRef(branch),
    actor: { type: 'guest', deviceHash: device },
    permissions: new Set(),
    requestId: meta.requestId,
    ipHash: meta.ipHash,
    userAgent: meta.userAgent,
    cache: new Map(),
  });
  const table = await getTable(ctx, found.tableId);
  if (table.kind === 'takeaway') {
    const [visit, flags, { config }] = await Promise.all([takeawayVisitOfDevice(ctx, table.id, device), flagsFor(ctx), getConfig(ctx)]);
    return { ctx, org, table, device, visit, closedTo: null, config, flags };
  }
  const [seated, own, flags, { config }] = await Promise.all([liveVisitAtTable(ctx, table.id), visitOfDevice(ctx, device), flagsFor(ctx), getConfig(ctx)]);
  let visit = await visitForPhone(ctx, { tableId: table.id, seated, deviceHash: device, anyPhone: false });
  if (!visit && own && own.visit.tableId !== table.id && (await visitHasOrdersAtTable(ctx, own.visit.id, table.id))) visit = own.visit;
  if (!visit && seated && !(await getConfigVersion(ctx, seated.configVersion)).config.session.tableCode) visit = seated;
  const closedTo = seated && seated.id !== visit?.id && (visit?.tableId ?? table.id) === table.id ? seated : null;
  return { ctx, org, table, device, visit, closedTo, config, flags };
}

/** A phone with a visit is noted there as seen just now, and its actor id becomes the guest row. */
export async function joinIfLive(s: GuestScope, locale: string): Promise<GuestScope> {
  if (!s.visit) return s;
  const { db } = await import('@/core/db');
  const existing = await guestOf(s.ctx, s.visit.id, s.device);
  const stale = !existing || clock.now().getTime() - existing.lastSeenAt.getTime() > 60_000 || existing.locale !== locale;
  const guest = stale ? await joinVisit(db(), s.ctx, s.visit.id, s.device, locale) : existing;
  return { ...s, ctx: { ...s.ctx, actor: { type: 'guest', deviceHash: s.device, guestId: guest.id } } };
}

export const imageUrls = (path: string | null): { s: string; m: string; l: string } | null =>
  path ? { s: storage().publicUrl(`${path}-320.webp`), m: storage().publicUrl(`${path}-640.webp`), l: storage().publicUrl(`${path}-1080.webp`) } : null;

/** Published menu for the guest bundle: immutable per version, so browsers cache it hard. */
export async function guestMenu(s: GuestScope) {
  const menu = await currentMenu(s.ctx);
  if (!menu) return null;
  return {
    versionId: menu.versionId,
    menu: { ...menu.snapshot, items: menu.snapshot.items.map((i) => ({ ...i, images: s.config.guestApp.showPhotos ? imageUrls(i.image) : null })) },
  };
}
export type GuestMenu = NonNullable<Awaited<ReturnType<typeof guestMenu>>>;

function billView(bill: FullBill, config: BranchConfig) {
  const calc = bill.calcInput as { taxIsIncluded?: boolean } | null;
  return {
    id: bill.id,
    number: bill.billNumber,
    status: bill.status,
    lines: bill.lines.map((l) => ({ en: l.descriptionEn, ur: l.descriptionUr, quantity: l.quantity, totalPaisa: l.lineTotalPaisa })),
    subtotalPaisa: bill.subtotalPaisa,
    discountPaisa: bill.discountPaisa,
    serviceChargePaisa: bill.serviceChargePaisa,
    serviceLabel: { en: config.billing.serviceCharge.labelEn, ur: config.billing.serviceCharge.labelUr },
    taxPaisa: bill.taxPaisa,
    taxIncluded: Boolean(calc?.taxIsIncluded),
    roundingPaisa: bill.roundingPaisa,
    totalPaisa: bill.totalPaisa,
    paidPaisa: bill.paidPaisa,
    issuedAt: bill.issuedAt,
    receiptToken: bill.receiptToken,
    footer: { en: config.billing.receiptFooterEn, ur: config.billing.receiptFooterUr },
  };
}

/** Everything the guest screen needs, in one compact poll (§3.8). Never other devices' carts, never past visits. */
export async function guestState(s: GuestScope) {
  const { ctx, table, flags } = s;
  // After the visit closes the same device can still see its receipt.
  const last = s.visit ? null : await lastVisitOfDevice(ctx, table.id, s.device);
  const ended = clock.now().getTime() - (last?.closedAt?.getTime() ?? 0);
  const visit = s.visit ?? (last?.status === 'CLOSED' && ended < 3 * 3_600_000 ? last : null);
  // Turned down, expired or taken back: the order stays on the screen for a while, with the reason.
  const refused = last?.status === 'CANCELLED' && ended < 30 * 60_000 ? last : null;
  const live = Boolean(s.visit);
  const waiting = s.visit?.status === 'PENDING_APPROVAL';
  const config = visit ? (await getConfigVersion(ctx, visit.configVersion)).config : s.config;
  const [design, off, orders, bill, requests] = await Promise.all([
    getDesign(ctx),
    soldOutIds(ctx),
    visit || refused ? ordersOfVisit(ctx, (visit ?? refused)!.id) : Promise.resolve([]),
    visit ? liveBillOfVisit(ctx, visit.id) : Promise.resolve(null),
    flags['service.requests'] ? requestsOfVisit(ctx, live ? (visit?.id ?? null) : null, table.id, s.device) : Promise.resolve([]),
  ]);
  const block = orderingBlock(ctx, s.config, { qr: flags['ordering.qr'] }, table);
  let ordering: string | null = block;
  // The open visit at this table, whether or not this phone is in it: the same rule as in placeOrder.
  const seated = s.closedTo ?? (live && !waiting ? visit : null);
  if (!ordering && !live && !seated && s.config.session.opening === 'staff_opens') ordering = 'staff_opens';
  if (!ordering && table.kind === 'dine_in' && config.ordering.scope === 'after_first_order' && !(seated && (await visitHasOrders(ctx, seated.id, (await import('@/core/db')).db())))) ordering = 'first_order_by_staff';
  if (!ordering && live && visit) {
    const a = orderingAllowed(visit.status, config.ordering.allowOrdersAfterBillRequested);
    if (a !== 'ok') ordering = a;
  }
  const label = visit && visit.tableId !== table.id ? (await tableLabels(ctx, [visit.tableId])).get(visit.tableId)?.label : table.label;
  const showBill = flags['billing.guest_view'] && bill && bill.status !== 'DRAFT';
  const attempts = showBill ? await attemptsOfBill(ctx, bill.id) : [];
  const claim = [...attempts].reverse().find((a) => a.methodType === 'static_qr' && ['CLAIMED', 'REJECTED', 'SUCCEEDED'].includes(a.status));
  const methods = showBill && bill.status !== 'PAID' ? await payChoices(s, config) : [];
  // How the guest will pay (D-67): each offered method with its tax, and on an unpaid bill its exact total.
  const unpaid = !bill || (bill.status !== 'PAID' && bill.paidPaisa === 0);
  const offered = flags['billing.enabled'] && visit && unpaid ? (methods.length ? methods : await payChoices(s, config)) : [];
  const types = [...new Set(offered.map((m) => m.type as MethodType))];
  const rates = types.length ? await taxRatesByMethod(ctx, config, types) : new Map();
  const totals = types.length && showBill && bill ? await totalsByMethod(ctx, bill, config, types) : new Map();
  const payChoice = types.length
    ? {
        chosen: (bill?.taxBasisMethod as MethodType | null) ?? (visit?.payMethod as MethodType | null) ?? null,
        locked: attempts.some((a) => a.status === 'CLAIMED' || a.status === 'PENDING'),
        methods: types.map((type) => ({ type, taxBps: rates.get(type) ?? null, totalPaisa: totals.get(type) ?? null })),
      }
    : null;
  return {
    payChoice,
    restaurant: {
      name: s.org.name,
      color: s.org.brandColor,
      accent: s.org.accentColor,
      surface: s.org.surface,
      logo: s.org.logoPath ? storage().publicUrl(`${s.org.logoPath}-320.webp`) : null,
      // The rest of the look (D-92). A phone that is open already takes a change over with its next poll.
      design: guestDesign(design),
      cover: design.banner.kind === 'photo' ? imageUrls(design.banner.photo) : null,
      branch: ctx.branch.name,
      region: regionOf(ctx),
      timezone: ctx.branch.timezone,
      poweredBy: config.guestApp.showPoweredBy,
      languages: s.config.guestApp.languages,
      menuVisible: !block || s.config.guestApp.menuViewableWhenOrderingClosed,
    },
    table: label ?? table.label,
    takeaway:
      table.kind === 'takeaway'
        ? { orderAhead: s.config.takeaway.orderAhead, leadMinutes: s.config.takeaway.leadMinutes, aheadHours: s.config.takeaway.aheadHours, name: visit?.pickupName ?? null, at: visit?.pickupAt ?? null }
        : null,
    menuVersionId: (await findBranch(ctx.orgId, ctx.branchId))?.currentMenuVersionId ?? null,
    live,
    visit: visit ? { id: visit.id, status: visit.status } : null,
    /** For the friends at the table (D-90): only phones that are in see it. */
    tableCode: live && !waiting && visit?.status !== 'PAID' && config.session.tableCode ? (visit?.joinCode ?? null) : null,
    /** The table is open and this phone is not in yet: it may type the code, or order and wait for a yes. */
    canJoin: s.closedTo !== null && s.closedTo.status !== 'PAID',
    ordering: { allowed: ordering === null, reason: ordering, notes: s.config.ordering.allowItemNotes ? s.config.ordering.noteMaxLength : 0, maxQty: s.config.ordering.maxQuantityPerLine, maxItems: s.config.ordering.maxItemsPerOrder },
    needsApproval: !live && (s.closedTo !== null || s.config.session.opening === 'guest_with_staff_approval'),
    soldOut: [...off],
    orders: orders.map((o) => ({
      id: o.id,
      number: o.orderNumber,
      status: o.status,
      at: o.createdAt,
      totalPaisa: o.itemsTotalPaisa,
      reason: o.rejectionReason ?? (o.cancelReason === 'approval_expired' ? 'approval_expired' : null),
      canCancel: live && config.ordering.guestCanCancelBeforeAccepted && guestMayCancel(o.status),
      items: o.items.map((i) => ({ id: i.id, en: i.nameEn, ur: i.nameUr, variantEn: i.variantNameEn, variantUr: i.variantNameUr, modifiers: i.modifiers.map((m) => ({ en: m.optionNameEn, ur: m.optionNameUr })), quantity: i.quantity, totalPaisa: i.unitPricePaisa * i.quantity, cancelled: i.status === 'cancelled', menuItemId: i.menuItemId })),
    })),
    service: {
      enabled: flags['service.requests'] && ctx.org.status !== 'suspended' && ctx.org.status !== 'cancelled',
      types: s.config.service.requestTypes,
      requests: requests.map((r) => ({ id: r.id, type: r.type, status: r.status, at: r.createdAt })),
      billByGuest: flags['billing.enabled'] && config.billing.billRequestBy === 'guest_and_staff',
    },
    bill: showBill ? billView(bill, config) : null,
    payment: showBill
      ? {
          methods,
          claim: claim ? { status: claim.status, at: claim.guestClaimedAt, amountPaisa: claim.amountPaisa } : null,
          pending: attempts.some((a) => a.status === 'PENDING'),
        }
      : null,
    ai: { enabled: flags['ai.assistant'] && s.config.ai.assistantEnabled, welcomeEn: s.config.ai.welcomeMessageEn, welcomeUr: s.config.ai.welcomeMessageUr, cart: s.config.ai.allowCartSuggestions, voice: flags['ai.voice'] },
    loyalty: flags['loyalty.stamps'] ? await loyaltyOfVisit(ctx, visit?.id ?? null) : null,
    // The Wi-Fi only to a table that is open now (D-79): not to anyone who once scanned the code, nor to a phone still waiting.
    wifi: live && !waiting && s.config.wifi.enabled && s.config.wifi.network ? { network: s.config.wifi.network, password: s.config.wifi.password } : null,
    offer: s.config.welcomeOffer.enabled
      ? { titleEn: s.config.welcomeOffer.titleEn, titleUr: s.config.welcomeOffer.titleUr, rewardPaisa: s.config.welcomeOffer.rewardPaisa, minBillPaisa: s.config.welcomeOffer.minBillPaisa, validDays: s.config.welcomeOffer.validDays }
      : null,
    games: s.config.guestApp.games,
    feedback: {
      ask: flags['guest.feedback'] && Boolean(visit) && (visit?.status === 'PAID' || visit?.status === 'CLOSED') && !(await hasFeedback(ctx, visit!.id)),
      // Offered to every guest who rates, whatever the stars (D-57).
      reviewUrl: flags['guest.feedback'] && s.config.feedback.reviewUrl ? s.config.feedback.reviewUrl : null,
    },
  };
}
export type GuestState = Awaited<ReturnType<typeof guestState>>;

async function payChoices(s: GuestScope, config: BranchConfig) {
  const saved = (await listPaymentMethods(s.ctx)).filter((m) => m.enabled);
  const out: { type: string; id: string | null; en: string | null; ur: string | null; accountTitle?: string; displayId?: string; qrUrl?: string; provider?: string }[] = [];
  for (const m of config.payments.methods) {
    const row = saved.find((x) => (m.configId ? x.id === m.configId : x.methodType === m.type));
    if (m.type === 'static_qr') {
      if (!row || !s.flags['payments.static_qr'] || !row.details.qrImagePath) continue;
      out.push({ type: m.type, id: row.id, en: row.labelEn, ur: row.labelUr, accountTitle: row.details.accountTitle, displayId: row.details.displayId, qrUrl: await storage().signedUrl(row.details.qrImagePath, 600) });
    } else if (m.type === 'provider') {
      if (row && s.flags['payments.provider'] && paymentProviders(s.ctx.org.country).some((p) => p.key === (row.providerKey ?? 'mock'))) out.push({ type: m.type, id: row.id, en: row.labelEn, ur: row.labelUr, provider: row.providerKey ?? 'mock' });
    } else out.push({ type: m.type, id: row?.id ?? null, en: row?.labelEn ?? null, ur: row?.labelUr ?? null });
  }
  return out;
}

/** Public receipt page (§10.2), resolved by its own random token. */
export async function receiptView(orgId: string, branchId: string, billId: string) {
  const base = await backgroundContext(orgId, branchId, 'receipt');
  if (!base) throw new AppError('NOT_FOUND', 'Receipt not found');
  const ctx = requireBranch(base);
  const [bill, org, design] = await Promise.all([getBill(ctx, billId), findOrg(orgId), getDesign(ctx)]);
  const visit = await getVisit(ctx, bill.sessionId);
  const { config } = await getConfigVersion(ctx, visit.configVersion);
  const label = (await tableLabels(ctx, [visit.tableId])).get(visit.tableId)?.label ?? '';
  return {
    restaurant: org?.name ?? '',
    color: org?.brandColor ?? '#1766d6',
    accent: org?.accentColor ?? '#ffb224',
    surface: org?.surface ?? 'light',
    logo: org?.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null,
    design: guestDesign(design),
    branch: ctx.branch.name,
    // The bill's own currency, whatever the restaurant does later.
    region: { ...regionOf(ctx), currency: bill.currency },
    table: label,
    bill: billView(bill, config),
    businessDate: bill.businessDate,
    paidAt: bill.paidAt,
    externalRef: bill.externalInvoiceRef,
  };
}
