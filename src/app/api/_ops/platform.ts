import QRCode from 'qrcode';
import { z } from 'zod';

import { grantMfa, hasMfa, mfaRequired } from '@/core/auth/mfa';
import { ROLE_KEYS } from '@/core/auth/permissions';
import { newTotpSecret, openSecret, sealSecret, totpUri, verifyTotp } from '@/core/auth/totp';
import { env } from '@/core/env';
import { AppError, notFound } from '@/core/errors';
import { FLAG_KEYS } from '@/core/flags';
import { randomToken } from '@/core/ids';
import { outboxOverview, retryEvents } from '@/core/outbox';
import { rateLimit } from '@/core/ratelimit';
import { CURRENCY_CODES } from '@/core/money';
import { COUNTRY_CODES } from '@/core/region';
import { clock } from '@/core/time';
import { usageSummary } from '@/modules/ai';
import { aiUsageByOrg, orgHealth, platformDashboard, rateLimitHits } from '@/modules/analytics';
import { METHOD_TYPES, PRESETS, STYLE_KEYS, type PresetKey } from '@/modules/config';
import { activeTokens, listTables } from '@/modules/floor';
import { activeSupportSession, endSupportSession, startSupportSession } from '@/modules/identity';
import { orgHasOrders } from '@/modules/ordering';
import { webhooksToReview } from '@/modules/payments';
import { entitlements, findOrg, getSubscription, listBranches, listKillSwitches, listOrgs, listPlans, priceIn, recordSubscriptionPayment, savePlan, setKillSwitch, setOrgStatus, setTotp, updateSubscription, type PlatformActor } from '@/modules/platform';
import { platformContext, type RequestMeta } from '@/pipeline/context';
import { DEMO_SLUG, seedDemo } from '@/pipeline/demo/seed';
import { inviteToTrial } from '@/pipeline/invite';
import { applyCafeTemplate, deleteOrg } from '@/pipeline/platform';
import { changeCountry, createRestaurant, founderBranchContext, goLive, publishMenu } from '@/pipeline/setup';

const id = z.uuid();
const none = z.object({}).optional();
const name = z.string().trim().min(1).max(120);
const reason = z.string().trim().min(5).max(300);
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);
const paisa = z.number().int().nonnegative().max(1_000_000_000);
const flags = z.partialRecord(z.enum(FLAG_KEYS), z.boolean());
const country = z.enum(COUNTRY_CODES);
const timeZone = z.string().trim().max(60);
const planMoney = z.object({ setupFeePaisa: paisa, monthlyFeePaisa: paisa, branchFeePaisa: paisa });
const limits = z.object({ branches: z.number().int().min(1).max(500), tables: z.number().int().min(1).max(5000), staff: z.number().int().min(1).max(5000), ai_messages_month: z.number().int().min(0), ai_messages_day: z.number().int().min(0) });

/** What a founder operation gets: who they are, and their second-factor record. */
export interface PlatformUser extends PlatformActor {
  totpSecret: string | null;
  totpConfirmedAt: Date | null;
  totpLastStep: number | null;
}
export interface PlatformOp<I extends z.ZodType, O> {
  kind: 'query' | 'command';
  /** Only setting up and entering the second factor work without it. */
  beforeMfa?: boolean;
  /** Support staff may read; changing money, plans or status needs an admin. */
  admin?: boolean;
  input: I;
  run(actor: PlatformUser, input: z.output<I>, meta: RequestMeta): Promise<O>;
}
const op = <I extends z.ZodType, O>(d: PlatformOp<I, O>): PlatformOp<I, O> => d;

async function requireOrg(orgId: string) {
  const org = await findOrg(orgId);
  if (!org) throw notFound('Restaurant not found');
  return org;
}

export const platformOps = {
  'platform.me': op({
    kind: 'query',
    beforeMfa: true,
    input: none,
    run: async (a) => ({ email: a.email, role: a.role, totp: a.totpConfirmedAt ? ('confirmed' as const) : ('none' as const), mfaRequired: mfaRequired(a), mfaOk: await hasMfa(a.userId) }),
  }),
  'platform.totpStart': op({
    kind: 'command',
    beforeMfa: true,
    input: none,
    run: async (a) => {
      if (a.totpConfirmedAt) throw new AppError('CONFLICT', 'Already set up');
      const secret = newTotpSecret();
      await setTotp(a.userId, { totpSecret: sealSecret(env().GUEST_COOKIE_SECRET, secret), totpLastStep: null });
      return { secret, qr: await QRCode.toDataURL(totpUri(secret, a.email, env().NEXT_PUBLIC_PRODUCT_NAME), { width: 320, margin: 1 }) };
    },
  }),
  'platform.totpVerify': op({
    kind: 'command',
    beforeMfa: true,
    input: z.object({ code: z.string().trim().regex(/^\d{6}$/) }),
    run: async (a, i) => {
      await rateLimit('totpPerUser', a.userId);
      if (!a.totpSecret) throw new AppError('CONFLICT', 'Set up the second step first');
      const step = verifyTotp(openSecret(env().GUEST_COOKIE_SECRET, a.totpSecret), i.code, clock.now(), a.totpLastStep);
      if (step === null) throw new AppError('UNAUTHENTICATED', 'Wrong code');
      await setTotp(a.userId, { totpLastStep: step, totpConfirmedAt: a.totpConfirmedAt ?? clock.now() });
      await grantMfa(a.userId);
      return { ok: true };
    },
  }),

  'platform.dashboard': op({ kind: 'query', input: none, run: async () => ({ ...(await platformDashboard()), kills: (await listKillSwitches()).map((k) => ({ scope: k.scope, flagKey: k.flagKey, reason: k.reason })), sentry: Boolean(env().SENTRY_DSN) }) }),
  'platform.orgs': op({
    kind: 'query',
    input: none,
    run: async () => {
      const [orgs, health] = await Promise.all([listOrgs(), orgHealth()]);
      const subs = await Promise.all(orgs.map((o) => getSubscription(o.id)));
      return orgs.map((o, n) => ({ id: o.id, slug: o.slug, name: o.name, status: o.status, isDemo: o.isDemo, country: o.country, trialEndsAt: o.trialEndsAt, plan: subs[n]?.plan.name ?? '', ...(health.get(o.id) ?? { branches: 0, staff: 0, tables: 0, lastOrderAt: null, orders7d: 0, deadEvents: 0 }) }));
    },
  }),
  'platform.org': op({
    kind: 'query',
    input: z.object({ orgId: id }),
    run: async (a, i) => {
      const org = await requireOrg(i.orgId);
      const ctx = await platformContext(a, org.id, null, { requestId: 'platform' });
      const [ordered, branches, sub, ent, kills, health, support, usage] = await Promise.all([orgHasOrders(ctx), listBranches(org.id), getSubscription(org.id), entitlements(org.id), listKillSwitches(), orgHealth(), activeSupportSession(a.userId, org.id), usageSummary(ctx)]);
      return {
        org: { id: org.id, slug: org.slug, name: org.name, status: org.status, isDemo: org.isDemo, trialEndsAt: org.trialEndsAt, country: org.country, currency: org.currency },
        // The country and currency can change until the first order (D-89).
        region: { timeZone: branches[0]?.timezone ?? null, locked: org.isDemo || ordered },
        branches: branches.map((b) => ({ id: b.id, slug: b.slug, name: b.name, status: b.status, qrPaused: b.qrOrderingPaused, hasMenu: Boolean(b.currentMenuVersionId) })),
        subscription: sub && { planId: sub.planId, planName: sub.plan.name, price: priceIn(sub.plan, org.currency), overrides: sub.overrides, currentPeriodEnd: sub.currentPeriodEnd, notes: sub.notes, payments: sub.payments },
        entitlements: ent,
        kills: kills.filter((k) => k.orgId === org.id).map((k) => k.flagKey),
        health: health.get(org.id) ?? null,
        support: support ? { expiresAt: support.expiresAt, reason: support.reason } : null,
        ai: { messages30d: usage.days.reduce((s, d) => s + d.messages, 0), costMicros30d: usage.days.reduce((s, d) => s + d.costEstimateMicros, 0), monthLimit: ent.limits.ai_messages_month },
      };
    },
  }),

  // ── Create restaurant wizard (§12) ────────────────────────────────────────
  'platform.createOrg': op({
    kind: 'command',
    admin: true,
    input: z.object({
      name,
      slug,
      country,
      timeZone,
      style: z.enum(STYLE_KEYS).optional(),
      brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      planCode: z.string().max(40),
      trialDays: z.number().int().min(0).max(90),
      branch: z.object({ name, slug, address: z.string().trim().max(200).nullish(), phone: z.string().trim().max(40).nullish() }),
      preset: z.enum(Object.keys(PRESETS) as [PresetKey, ...PresetKey[]]),
      areas: z.array(z.object({ nameEn: name, nameUr: z.string().trim().max(120).nullish(), prefix: z.string().trim().max(6), from: z.number().int().min(0).max(9999), count: z.number().int().min(1).max(60), seats: z.number().int().min(1).max(40) })).max(10),
      owner: z.object({ displayName: name, email: z.email(), password: z.string().min(8).max(200) }),
      staff: z.array(z.object({ displayName: name, roleKey: z.enum(ROLE_KEYS), username: z.string().trim().min(2).max(32), password: z.string().min(8).max(200) })).max(20),
      methods: z.array(z.enum(METHOD_TYPES)).max(4),
    }),
    run: async (a, i, meta) => {
      const { org, branch } = await createRestaurant(a, meta, {
        style: i.style,
        org: { slug: i.slug, name: i.name, country: i.country, brandColor: i.brandColor, planCode: i.planCode, status: i.trialDays > 0 ? 'trial' : 'active', trialEndsAt: i.trialDays > 0 ? new Date(clock.now().getTime() + i.trialDays * 86_400_000) : null },
        // Phone ordering stays off until the founder presses Go live (step 10).
        branch: { ...i.branch, timeZone: i.timeZone, preset: i.preset, configPatch: { ordering: { qrOrderingEnabled: false }, payments: { methods: i.methods.filter((m) => m === 'cash' || m === 'card_counter').map((type) => ({ type })) } } },
        owner: i.owner,
        staff: i.staff.map((s) => ({ ...s, branchId: null })),
        areas: i.areas,
      });
      return { orgId: org.id, branchId: branch.id, orgSlug: org.slug, branchSlug: branch.slug };
    },
  }),
  /** Trials are by invitation (D-88): a sign-up link for one restaurant owner's email. */
  'platform.invite': op({
    kind: 'command',
    admin: true,
    input: z.object({ email: z.email().max(200) }),
    run: (a, i) => inviteToTrial(a, i.email),
  }),
  /** "Your menu in 15 minutes" (§20.3): a trial with ten tables, ready for their own menu photos. */
  'platform.quickTrial': op({
    kind: 'command',
    admin: true,
    input: z.object({ name, country, timeZone, style: z.enum(STYLE_KEYS).optional(), days: z.number().int().min(1).max(60).default(14) }),
    run: async (a, i, meta) => {
      const base = i.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'trial';
      const password = randomToken(9);
      const { org, branch } = await createRestaurant(a, meta, {
        style: i.style,
        org: { slug: `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`, name: i.name, country: i.country, planCode: 'trial', status: 'trial', trialEndsAt: new Date(clock.now().getTime() + i.days * 86_400_000) },
        branch: { slug: 'main', name: 'Main branch', timeZone: i.timeZone, preset: 'cafe_simple', configPatch: { ordering: { qrOrderingEnabled: false } } },
        owner: { displayName: 'Owner', username: 'owner', password },
        areas: [{ nameEn: 'Main hall', nameUr: 'مین ہال', prefix: '', from: 1, count: 10, seats: 4 }],
      });
      await startSupportSession(a, org.id, 'Pitch: their menu in 15 minutes');
      return { orgId: org.id, branchId: branch.id, orgSlug: org.slug, branchSlug: branch.slug, region: { country: org.country, currency: org.currency, timeZone: branch.timezone }, owner: { username: 'owner', password } };
    },
  }),
  'platform.menuTemplate': op({ kind: 'command', admin: true, input: z.object({ orgId: id, branchId: id }), run: async (a, i, meta) => applyCafeTemplate(await founderBranchContext(a, i.orgId, i.branchId, meta)) }),
  'platform.publish': op({ kind: 'command', admin: true, input: z.object({ orgId: id, branchId: id }), run: async (a, i, meta) => publishMenu(await founderBranchContext(a, i.orgId, i.branchId, meta)) }),
  'platform.goLive': op({ kind: 'command', admin: true, input: z.object({ orgId: id, branchId: id }), run: async (a, i, meta) => goLive(await founderBranchContext(a, i.orgId, i.branchId, meta)) }),
  'platform.branchSetup': op({
    kind: 'query',
    input: z.object({ orgId: id, branchId: id }),
    run: async (a, i, meta) => {
      const ctx = await founderBranchContext(a, i.orgId, i.branchId, meta);
      const [tables, tokens, branches] = await Promise.all([listTables(ctx), activeTokens(ctx), listBranches(i.orgId)]);
      return { tables: tables.length, firstToken: tokens[0]?.token ?? null, hasMenu: Boolean(branches.find((b) => b.id === i.branchId)?.currentMenuVersionId) };
    },
  }),

  'platform.country': op({ kind: 'command', admin: true, input: z.object({ orgId: id, country, timeZone }), run: (a, i, meta) => changeCountry(a, meta, i) }),

  // ── Restaurant detail ─────────────────────────────────────────────────────
  'platform.status': op({ kind: 'command', admin: true, input: z.object({ orgId: id, status: z.enum(['trial', 'active', 'past_due', 'suspended', 'cancelled']), reason }), run: async (a, i) => void (await setOrgStatus(a, i.orgId, i.status, i.reason)) }),
  'platform.subscription': op({
    kind: 'command',
    admin: true,
    input: z.object({ orgId: id, planId: id.optional(), currentPeriodEnd: z.iso.date().nullish(), notes: z.string().trim().max(1000).nullish(), overrides: z.object({ flags: flags.optional(), limits: limits.partial().optional() }).optional() }),
    run: async (a, { orgId, currentPeriodEnd, overrides, ...p }) =>
      updateSubscription(a, orgId, { ...p, ...(currentPeriodEnd !== undefined ? { currentPeriodEnd: currentPeriodEnd ? new Date(`${currentPeriodEnd}T18:59:59Z`) : null } : {}), ...(overrides ? { overrides: overrides as never } : {}) }),
  }),
  'platform.payment': op({
    kind: 'command',
    admin: true,
    input: z.object({ orgId: id, kind: z.enum(['setup', 'monthly', 'other']), amountPaisa: paisa.refine((v) => v > 0), method: z.string().trim().min(2).max(40), reference: z.string().trim().max(80).nullish(), receivedAt: z.iso.date() }),
    run: async (a, { receivedAt, ...i }) => recordSubscriptionPayment(a, { ...i, receivedAt: new Date(`${receivedAt}T07:00:00Z`) }),
  }),
  'platform.kill': op({ kind: 'command', admin: true, input: z.object({ orgId: id.nullable(), flagKey: z.enum(FLAG_KEYS), on: z.boolean(), reason }), run: async (a, i) => setKillSwitch(a, i) }),
  'platform.support': op({
    kind: 'command',
    input: z.object({ orgId: id, reason }),
    run: async (a, i) => {
      const org = await requireOrg(i.orgId);
      const s = (await activeSupportSession(a.userId, org.id)) ?? (await startSupportSession(a, org.id, i.reason));
      return { path: `/app/${org.slug}/admin`, expiresAt: s.expiresAt };
    },
  }),
  'platform.endSupport': op({ kind: 'command', input: z.object({ orgId: id }), run: async (a, i) => endSupportSession(a, i.orgId) }),
  'platform.deleteOrg': op({ kind: 'command', admin: true, input: z.object({ orgId: id, confirm: z.string().max(60) }), run: async (a, i) => deleteOrg(a, i.orgId, i.confirm) }),

  // ── Plans, system, demo ───────────────────────────────────────────────────
  'platform.plans': op({ kind: 'query', input: none, run: async () => listPlans() }),
  'platform.savePlan': op({
    kind: 'command',
    admin: true,
    input: z.object({ id: id.optional(), code: z.string().trim().regex(/^[a-z0-9_-]{2,40}$/), name, entitlements: z.object({ flags: z.record(z.string(), z.boolean()), limits }), setupFeePaisa: paisa, monthlyFeePaisa: paisa, branchFeePaisa: paisa.default(0), includedBranches: z.number().int().min(0).max(100).default(1), setupPerBranch: z.boolean().default(false), prices: z.partialRecord(z.enum(CURRENCY_CODES).exclude(['PKR']), planMoney).optional(), active: z.boolean() }),
    run: async (a, i) => ({ id: (await savePlan(a, i)).id }),
  }),
  'platform.system': op({ kind: 'query', input: none, run: async () => ({ outbox: await outboxOverview(), ai: await aiUsageByOrg(), limits: await rateLimitHits(), payments: await webhooksToReview(), sentry: Boolean(env().SENTRY_DSN), provider: env().AI_PROVIDER, supabase: env().usesSupabase }) }),
  'platform.retry': op({ kind: 'command', admin: true, input: z.object({ ids: z.array(id).min(1).max(100) }), run: async (_a, i) => ({ retried: await retryEvents(i.ids) }) }),
  'platform.resetDemo': op({
    kind: 'command',
    admin: true,
    input: none,
    run: async () => {
      await seedDemo();
      return { slug: DEMO_SLUG };
    },
  }),
};
export type PlatformOps = typeof platformOps;
