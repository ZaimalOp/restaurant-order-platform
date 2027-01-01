import { z } from 'zod';

import { CURRENCIES, sizedFor, type CurrencyCode } from '@/core/money';

/** Branch workflow config (§9, Appendix A). Safe in the browser. */
export const REQUEST_TYPES = ['call_waiter', 'water', 'cutlery', 'napkins', 'bill', 'help', 'cancel_item'] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export const METHOD_TYPES = ['cash', 'card_counter', 'static_qr', 'provider'] as const;
export type MethodType = (typeof METHOD_TYPES)[number];
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
const locale = z.enum(['en', 'ur']);
const text = (max: number) => z.string().trim().max(max);

export const branchConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  guestApp: z.strictObject({
    enabled: z.boolean(),
    defaultLocale: locale,
    languages: z.array(locale).min(1),
    showPhotos: z.boolean(),
    menuViewableWhenOrderingClosed: z.boolean(),
    showPoweredBy: z.boolean(),
    /** Small games guests can play while their food is cooking (D-80). */
    games: z.boolean(),
  }),
  session: z.strictObject({
    opening: z.enum(['guest_with_staff_approval', 'staff_opens', 'guest_auto']),
    /** On: a new phone at an open table needs the table code or a yes from staff (D-90). Off: any phone with the QR joins. */
    tableCode: z.boolean(),
    pendingApprovalExpiryMinutes: z.number().int().min(1).max(240),
    idleWarningMinutes: z.number().int().min(10).max(1440),
  }),
  ordering: z.strictObject({
    qrOrderingEnabled: z.boolean(),
    scope: z.enum(['all_orders', 'after_first_order']),
    maxItemsPerOrder: z.number().int().min(1).max(200),
    maxQuantityPerLine: z.number().int().min(1).max(100),
    maxOrdersPerVisitPerHour: z.number().int().min(1).max(100),
    allowItemNotes: z.boolean(),
    noteMaxLength: z.number().int().min(0).max(500),
    allowOrdersAfterBillRequested: z.boolean(),
    guestCanCancelBeforeAccepted: z.boolean(),
    respectOpeningHours: z.boolean(),
  }),
  kitchen: z.strictObject({
    acceptStep: z.boolean(),
    itemLevelStatus: z.boolean(),
    overdueAfterMinutes: z.number().int().min(1).max(240),
    sound: z.boolean(),
    print: z.strictObject({
      enabled: z.boolean(),
      autoPrintOnSubmit: z.boolean(),
      paperWidthMm: z.union([z.literal(58), z.literal(80)]),
    }),
  }),
  service: z.strictObject({
    requestsEnabled: z.boolean(),
    requestTypes: z.array(z.enum(REQUEST_TYPES)),
    tasksEnabled: z.boolean(),
    assignmentMode: z.enum(['broadcast', 'section', 'round_robin', 'manual']),
    pickupStep: z.boolean(),
    escalation: z.strictObject({
      firstAfterSeconds: z.number().int().min(15).max(3600),
      managerAfterSeconds: z.number().int().min(30).max(7200),
    }),
    duplicateRequestCooldownSeconds: z.number().int().min(0).max(1800),
  }),
  billing: z.strictObject({
    enabled: z.boolean(),
    mode: z.enum(['internal', 'companion']),
    billRequestBy: z.enum(['guest_and_staff', 'staff_only']),
    showBillToGuest: z.boolean(),
    serviceCharge: z.strictObject({
      enabled: z.boolean(),
      rateBps: z.number().int().min(0).max(5000),
      labelEn: text(60),
      labelUr: text(60),
    }),
    taxProfileId: z.string().nullable(),
    pricesIncludeTax: z.boolean(),
    rounding: z.enum(['none', 'nearest_1', 'nearest_5', 'nearest_10']),
    receiptFooterEn: text(200),
    receiptFooterUr: text(200),
    /** Highest discount a cashier may give, in basis points (D-28). Managers and above are not capped. */
    discountCaps: z.strictObject({ cashierMaxBps: z.number().int().min(0).max(10_000) }),
  }),
  payments: z.strictObject({
    methods: z.array(z.strictObject({ type: z.enum(METHOD_TYPES), configId: z.string().optional() })),
    /** LOCKED: a claim is never proof of payment (§9, hard rule 7). */
    staticQrRequiresStaffVerification: z.literal(true),
  }),
  ai: z.strictObject({
    assistantEnabled: z.boolean(),
    allowCartSuggestions: z.boolean(),
    tone: z.enum(['friendly', 'formal']),
    welcomeMessageEn: text(200),
    welcomeMessageUr: text(200),
    perVisitMessageLimit: z.number().int().min(0).max(500),
    voiceEnabled: z.boolean(),
  }),
  /**
   * After the guest rates the visit (D-57). The review link is offered to everyone who rates, whatever the stars:
   * Google does not allow asking only happy guests. A low rating while the guest is still at the table becomes a task.
   */
  feedback: z.strictObject({
    reviewUrl: z
      .string()
      .trim()
      .max(300)
      .refine((v) => v === '' || /^https:\/\/[^\s<>"]+$/.test(v), 'https:// link'),
    alertAtOrBelow: z.number().int().min(0).max(4),
  }),
  /** Takeaway and order-ahead from a takeaway QR or link (D-60). */
  takeaway: z.strictObject({
    enabled: z.boolean(),
    orderAhead: z.boolean(),
    /** Earliest pickup for an order placed now, in minutes. */
    leadMinutes: z.number().int().min(5).max(180),
    /** How far ahead a guest may choose, in hours. */
    aheadHours: z.number().int().min(1).max(24),
  }),
  /** Stock and recipe costing (D-62). */
  inventory: z.strictObject({ enabled: z.boolean(), autoSoldOut: z.boolean() }),
  /** Stamp card or points by phone number (D-59, D-79). Money in paisa. */
  loyalty: z.strictObject({
    enabled: z.boolean(),
    /** Stamps: one per paid visit. Points: one for every `rupeesPerPoint` rupees (pounds, dollars…) on a paid bill. */
    mode: z.enum(['stamps', 'points']),
    rupeesPerPoint: z.number().int().min(1).max(10_000),
    pointsForReward: z.number().int().min(10).max(100_000),
    stampsForReward: z.number().int().min(2).max(30),
    minBillPaisa: z.number().int().min(0).max(10_000_000),
    rewardPaisa: z.number().int().min(100).max(10_000_000),
  }),
  /** The branch Wi-Fi, shown to guests only while they have a table open (D-79). */
  wifi: z.strictObject({
    enabled: z.boolean(),
    network: text(64),
    password: text(64),
  }),
  /**
   * Sign up for an offer on the next visit (D-79): the guest gives name, mobile, email and birthday and gets a code
   * the cashier takes off a later bill, within the days the restaurant chooses.
   */
  welcomeOffer: z.strictObject({
    enabled: z.boolean(),
    titleEn: text(80),
    titleUr: text(80),
    /** The most the code takes off the bill (a free appetizer up to this price, say). */
    rewardPaisa: z.number().int().min(100).max(10_000_000),
    minBillPaisa: z.number().int().min(0).max(10_000_000),
    validDays: z.number().int().min(1).max(365),
  }),
  /** Opening and closing checklists and fridge temperatures (D-78). */
  foodSafety: z.strictObject({ enabled: z.boolean() }),
  /** The owner's morning summary of yesterday, with anything that looks wrong (D-71). */
  digest: z.strictObject({
    enabled: z.boolean(),
    /** Local hour it is sent, 0–23. */
    hour: z.number().int().min(0).max(23),
    push: z.boolean(),
    email: z.boolean(),
    /** To owners' and managers' mobile numbers, once the WhatsApp Business API is set up (D-76). */
    whatsapp: z.boolean(),
  }),
  security: z.strictObject({ autoLockMinutes: z.number().int().min(0).max(240) }),
  businessDay: z.strictObject({
    startsAt: hhmm,
    timezone: z.string().min(1).max(60).refine(isTimeZone, 'Unknown time zone'),
  }),
  hours: z.partialRecord(z.enum(WEEKDAYS), z.array(z.strictObject({ open: hhmm, close: hhmm })).max(4)),
});

export type BranchConfig = z.infer<typeof branchConfigSchema>;

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_BRANCH_CONFIG: BranchConfig = {
  schemaVersion: 1,
  guestApp: {
    enabled: true,
    defaultLocale: 'en',
    languages: ['en', 'ur'],
    showPhotos: true,
    menuViewableWhenOrderingClosed: true,
    showPoweredBy: true,
    games: true,
  },
  session: { opening: 'guest_with_staff_approval', tableCode: true, pendingApprovalExpiryMinutes: 15, idleWarningMinutes: 180 },
  ordering: {
    qrOrderingEnabled: true,
    scope: 'all_orders',
    maxItemsPerOrder: 30,
    maxQuantityPerLine: 20,
    maxOrdersPerVisitPerHour: 10,
    allowItemNotes: true,
    noteMaxLength: 140,
    allowOrdersAfterBillRequested: false,
    guestCanCancelBeforeAccepted: true,
    respectOpeningHours: false,
  },
  kitchen: {
    acceptStep: true,
    itemLevelStatus: false,
    overdueAfterMinutes: 15,
    sound: true,
    print: { enabled: false, autoPrintOnSubmit: false, paperWidthMm: 80 },
  },
  service: {
    requestsEnabled: true,
    requestTypes: [...REQUEST_TYPES],
    tasksEnabled: true,
    assignmentMode: 'broadcast',
    pickupStep: false,
    escalation: { firstAfterSeconds: 90, managerAfterSeconds: 240 },
    duplicateRequestCooldownSeconds: 60,
  },
  billing: {
    enabled: true,
    mode: 'internal',
    billRequestBy: 'guest_and_staff',
    showBillToGuest: true,
    serviceCharge: { enabled: false, rateBps: 0, labelEn: 'Service charge', labelUr: 'سروس چارج' },
    taxProfileId: null,
    pricesIncludeTax: true,
    rounding: 'nearest_1',
    receiptFooterEn: 'Thank you for visiting!',
    receiptFooterUr: 'تشریف لانے کا شکریہ!',
    discountCaps: { cashierMaxBps: 1000 },
  },
  payments: { methods: [{ type: 'cash' }, { type: 'card_counter' }], staticQrRequiresStaffVerification: true },
  ai: {
    assistantEnabled: true,
    allowCartSuggestions: true,
    tone: 'friendly',
    welcomeMessageEn: 'Hi! Ask me anything about our menu.',
    welcomeMessageUr: 'خوش آمدید! مینو کے بارے میں کچھ بھی پوچھیں۔',
    perVisitMessageLimit: 30,
    voiceEnabled: false,
  },
  feedback: { reviewUrl: '', alertAtOrBelow: 2 },
  takeaway: { enabled: false, orderAhead: true, leadMinutes: 20, aheadHours: 8 },
  inventory: { enabled: false, autoSoldOut: true },
  loyalty: {
    enabled: false,
    mode: 'stamps',
    rupeesPerPoint: 100,
    pointsForReward: 500,
    stampsForReward: 8,
    minBillPaisa: 50_000,
    rewardPaisa: 30_000,
  },
  wifi: { enabled: false, network: '', password: '' },
  foodSafety: { enabled: false },
  welcomeOffer: {
    enabled: false,
    titleEn: 'A free appetizer on your next visit',
    titleUr: 'اگلی بار ایک ایپیٹائزر مفت',
    rewardPaisa: 60_000,
    minBillPaisa: 0,
    validDays: 30,
  },
  digest: { enabled: true, hour: 9, push: true, email: true, whatsapp: true },
  security: { autoLockMinutes: 10 },
  businessDay: { startsAt: '05:00', timezone: 'Asia/Karachi' },
  hours: {},
};

/**
 * The same defaults for a restaurant somewhere else (D-89): its time zone, amounts of the same weight in its money,
 * no rounding away of pence and cents, and a guest menu in English only (Urdu is one switch away).
 */
export function defaultBranchConfig({ currency, timeZone }: { currency: CurrencyCode; timeZone: string }): BranchConfig {
  const d = structuredClone(DEFAULT_BRANCH_CONFIG);
  d.businessDay.timezone = timeZone;
  if (currency === 'PKR') return d;
  d.guestApp.languages = ['en'];
  d.billing.rounding = 'none';
  d.loyalty.rupeesPerPoint = CURRENCIES[currency].step / 100;
  d.loyalty.minBillPaisa = sizedFor(d.loyalty.minBillPaisa, currency);
  d.loyalty.rewardPaisa = sizedFor(d.loyalty.rewardPaisa, currency);
  d.welcomeOffer.rewardPaisa = sizedFor(d.welcomeOffer.rewardPaisa, currency);
  return d;
}

/** Takes over the new defaults wherever a branch still had the old ones; whatever somebody chose stays. */
export function moveDefaults<T>(value: T, from: T, to: T): T {
  if (isObject(value) && isObject(from) && isObject(to))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k in from && k in to ? moveDefaults(v, from[k], to[k]) : v])) as T;
  return JSON.stringify(value) === JSON.stringify(from) ? to : value;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads whatever is stored. Every missing or invalid field falls back to its own default,
 * so one bad value never costs a branch the rest of its settings (§9, §3.2 failure isolation).
 */
export function readBranchConfig(raw: unknown, fallback: BranchConfig = DEFAULT_BRANCH_CONFIG): { config: BranchConfig; problems: string[] } {
  const problems: string[] = [];
  const walk = (schema: z.ZodType, defaults: unknown, value: unknown, path: string): unknown => {
    if (schema instanceof z.ZodObject && isObject(defaults)) {
      if (value !== undefined && !isObject(value)) problems.push(path || 'root');
      const source = isObject(value) ? value : {};
      return Object.fromEntries(
        Object.keys(defaults).map((k) => [
          k,
          walk((schema.shape as Record<string, z.ZodType>)[k], defaults[k], source[k], path ? `${path}.${k}` : k),
        ]),
      );
    }
    if (value === undefined) return structuredClone(defaults);
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    problems.push(path);
    return structuredClone(defaults);
  };
  const config = walk(branchConfigSchema, fallback, raw, '') as BranchConfig;
  return { config, problems };
}

/** Deep partial of the config, as used by presets and section edits. */
export type ConfigPatch = {
  [K in keyof BranchConfig]?: BranchConfig[K] extends object ? Partial<BranchConfig[K]> : BranchConfig[K];
};

export function applyPatch(base: BranchConfig, patch: ConfigPatch): BranchConfig {
  const merge = (a: unknown, b: unknown): unknown => {
    if (isObject(a) && isObject(b)) {
      const out: Json = { ...a };
      for (const [k, v] of Object.entries(b)) out[k] = k === 'hours' ? v : merge(a[k], v);
      return out;
    }
    return b === undefined ? a : b;
  };
  return merge(base, patch) as BranchConfig;
}

export const PRESETS = {
  cafe_simple: {
    kitchen: { acceptStep: false },
    service: { assignmentMode: 'broadcast', pickupStep: false },
    session: { opening: 'guest_with_staff_approval' },
    ordering: { scope: 'all_orders' },
  },
  restaurant_stations: {
    kitchen: { acceptStep: true },
    service: { assignmentMode: 'section', pickupStep: true },
    session: { opening: 'guest_with_staff_approval' },
    ordering: { scope: 'all_orders' },
  },
  qr_repeat_orders: { ordering: { scope: 'after_first_order' } },
  staff_controlled: { session: { opening: 'staff_opens' } },
} as const satisfies Record<string, ConfigPatch>;
export type PresetKey = keyof typeof PRESETS;

/** Config booleans are the branch level of the matching flag (D-29). */
export function branchFlagsFromConfig(c: BranchConfig): Record<string, boolean> {
  const has = (t: MethodType) => c.payments.methods.some((m) => m.type === t);
  return {
    'ordering.qr': c.guestApp.enabled && c.ordering.qrOrderingEnabled,
    'kitchen.print': c.kitchen.print.enabled,
    'service.requests': c.service.requestsEnabled,
    'service.tasks': c.service.tasksEnabled,
    'billing.enabled': c.billing.enabled,
    'billing.guest_view': c.billing.enabled && c.billing.showBillToGuest,
    'payments.static_qr': has('static_qr'),
    'payments.provider': has('provider'),
    'ai.assistant': c.ai.assistantEnabled,
    'ai.voice': c.ai.voiceEnabled,
    'loyalty.stamps': c.loyalty.enabled,
    'ordering.takeaway': c.takeaway.enabled,
    'inventory.stock': c.inventory.enabled,
  };
}
