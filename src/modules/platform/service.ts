import 'server-only';
import { and, asc, desc, eq, lt, sql } from 'drizzle-orm';

import { writeAudit, writePlatformAudit } from '@/core/audit';
import { db, isUniqueViolation, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import type { FlagMap } from '@/core/flags';
import type { CurrencyCode } from '@/core/money';
import { COUNTRIES, type CountryCode } from '@/core/region';
import type { BranchRef, OrgRef, TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { branches, organizations, orgSubscriptions, plans, platformFlags, platformUsers, subscriptionPayments, type PlanEntitlements, type PlanMoney } from './schema';

export interface PlatformActor {
  userId: string;
  name: string;
  email: string;
  role: 'platform_admin' | 'platform_support';
}

export type OrgRow = typeof organizations.$inferSelect;
export type BranchRow = typeof branches.$inferSelect;

/** Route segments that would collide with `/app/[org]/…` (D-22). */
export const RESERVED_SLUGS = new Set(['admin', 'login', 'logout', 'api', 'app', 'demo', 'platform', 'kitchen', 'waiter', 'cashier', 'floor', 't', 'r', 'ur', 'privacy', 'terms', 'new', 'settings', '_']);

export function assertSlug(slug: string): string {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(slug)) throw new AppError('VALIDATION', 'Use 3–40 lowercase letters, digits or dashes');
  if (RESERVED_SLUGS.has(slug)) throw new AppError('VALIDATION', 'This short name is reserved');
  return slug;
}

export const toOrgRef = (o: OrgRow): OrgRef => ({ id: o.id, slug: o.slug, name: o.name, status: o.status, isDemo: o.isDemo, country: o.country, currency: o.currency });
export const toBranchRef = (b: BranchRow): BranchRef => ({
  id: b.id,
  slug: b.slug,
  name: b.name,
  timezone: b.timezone,
  businessDayStartsAt: b.businessDayStartsAt,
  status: b.status,
  qrOrderingPaused: b.qrOrderingPaused,
});

// ── Scope resolution (runs before a TenantContext exists) ───────────────────
export async function findOrgBySlug(slug: string): Promise<OrgRow | null> {
  return (await db().select().from(organizations).where(eq(organizations.slug, slug)))[0] ?? null;
}
export async function findOrg(id: string, conn: Conn = db()): Promise<OrgRow | null> {
  return (await conn.select().from(organizations).where(eq(organizations.id, id)))[0] ?? null;
}
export async function findBranchBySlug(orgId: string, slug: string): Promise<BranchRow | null> {
  return (
    (
      await db()
        .select()
        .from(branches)
        .where(and(eq(branches.orgId, orgId), eq(branches.slug, slug)))
    )[0] ?? null
  );
}
export async function findBranch(orgId: string, id: string, conn: Conn = db()): Promise<BranchRow | null> {
  return (
    (
      await conn
        .select()
        .from(branches)
        .where(and(eq(branches.orgId, orgId), eq(branches.id, id)))
    )[0] ?? null
  );
}
export async function listBranches(orgId: string): Promise<BranchRow[]> {
  return db().select().from(branches).where(eq(branches.orgId, orgId)).orderBy(asc(branches.createdAt));
}
export async function listOrgs(): Promise<OrgRow[]> {
  return db().select().from(organizations).orderBy(desc(organizations.createdAt));
}

// ── Plans, entitlements, limits ─────────────────────────────────────────────
export async function entitlements(orgId: string): Promise<PlanEntitlements> {
  const [row] = await db()
    .select({ e: plans.entitlements, o: orgSubscriptions.overrides })
    .from(orgSubscriptions)
    .innerJoin(plans, eq(plans.id, orgSubscriptions.planId))
    .where(eq(orgSubscriptions.orgId, orgId));
  const none: PlanEntitlements = { flags: {}, limits: { branches: 0, tables: 0, staff: 0, ai_messages_month: 0, ai_messages_day: 0 } };
  if (!row) return none;
  return { flags: { ...row.e.flags, ...(row.o.flags ?? {}) }, limits: { ...none.limits, ...row.e.limits, ...(row.o.limits ?? {}) } };
}

export async function assertWithinLimit(orgId: string, key: keyof PlanEntitlements['limits'], current: number): Promise<void> {
  const limit = (await entitlements(orgId)).limits[key];
  if (current >= limit) throw new AppError('PLAN_LIMIT', `Plan limit reached: ${key}`, { key, limit });
}

export async function planFlags(orgId: string): Promise<FlagMap> {
  return (await entitlements(orgId)).flags as FlagMap;
}

export async function killedFlags(orgId: string): Promise<ReadonlySet<string>> {
  const rows = await db()
    .select({ key: platformFlags.flagKey })
    .from(platformFlags)
    .where(and(eq(platformFlags.enabled, true), sql`(${platformFlags.scope} = 'global' or ${platformFlags.orgId} = ${orgId})`));
  return new Set(rows.map((r) => r.key));
}

// ── Creating tenants ────────────────────────────────────────────────────────
export interface NewOrg {
  id?: string;
  slug: string;
  name: string;
  brandColor?: string;
  accentColor?: string;
  surface?: OrgRow['surface'];
  status?: OrgRow['status'];
  isDemo?: boolean;
  /** Decides the currency (D-89). Pakistan when left out. */
  country?: CountryCode;
  trialEndsAt?: Date | null;
  planCode: string;
  subscriptionOverrides?: Partial<PlanEntitlements>;
}

export async function insertOrg(tx: Tx, input: NewOrg): Promise<OrgRow> {
  assertSlug(input.slug);
  const country = input.country ?? 'PK';
  const plan = one(await tx.select().from(plans).where(eq(plans.code, input.planCode)), `Plan ${input.planCode} not found`);
  try {
    const [org] = await tx
      .insert(organizations)
      .values({ id: input.id, slug: input.slug, name: input.name, brandColor: input.brandColor, accentColor: input.accentColor, surface: input.surface, status: input.status ?? 'trial', isDemo: input.isDemo ?? false, country, currency: COUNTRIES[country].currency, trialEndsAt: input.trialEndsAt ?? null })
      .returning();
    await tx.insert(orgSubscriptions).values({ orgId: org.id, planId: plan.id, status: org.status, overrides: input.subscriptionOverrides ?? {}, currentPeriodStart: clock.now(), currentPeriodEnd: input.trialEndsAt ?? null });
    return org;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('DUPLICATE', 'This restaurant code is already taken');
    throw e;
  }
}

export interface NewBranch {
  id?: string;
  orgId: string;
  slug: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  timezone?: string;
  businessDayStartsAt?: string;
}

export async function insertBranch(tx: Tx, input: NewBranch): Promise<BranchRow> {
  assertSlug(input.slug);
  try {
    const [b] = await tx.insert(branches).values(input).returning();
    return b;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('DUPLICATE', 'A branch with this short name already exists');
    throw e;
  }
}

// ── Branch and org updates (called by the pipeline and admin operations) ────
export async function mirrorBusinessDay(tx: Tx, ctx: TenantContext, startsAt: string, timezone: string): Promise<void> {
  await tx
    .update(branches)
    .set({ businessDayStartsAt: startsAt, timezone })
    .where(and(eq(branches.orgId, ctx.orgId), eq(branches.id, ctx.branchId as string)));
}

export async function setMenuVersion(tx: Tx, ctx: TenantContext, menuVersionId: string): Promise<void> {
  await tx
    .update(branches)
    .set({ currentMenuVersionId: menuVersionId })
    .where(and(eq(branches.orgId, ctx.orgId), eq(branches.id, ctx.branchId as string)));
}

export async function setQrPaused(tx: Tx, ctx: TenantContext, paused: boolean): Promise<void> {
  await tx
    .update(branches)
    .set({ qrOrderingPaused: paused })
    .where(and(eq(branches.orgId, ctx.orgId), eq(branches.id, ctx.branchId as string)));
  await writeAudit(tx, ctx, { action: paused ? 'branch.qr_pause' : 'branch.qr_resume', entityType: 'branch', entityId: ctx.branchId });
}

export async function updateBranch(tx: Tx, ctx: TenantContext, id: string, patch: { name?: string; address?: string | null; phone?: string | null; status?: BranchRow['status'] }): Promise<BranchRow> {
  const before = await findBranch(ctx.orgId, id, tx);
  if (!before) throw notFound('Branch not found');
  const [row] = await tx
    .update(branches)
    .set(patch)
    .where(and(eq(branches.orgId, ctx.orgId), eq(branches.id, id)))
    .returning();
  await writeAudit(tx, ctx, { action: 'branch.update', entityType: 'branch', entityId: id, before, after: row });
  return row;
}

export async function updateBranding(
  tx: Tx,
  ctx: TenantContext,
  patch: { name?: string; brandColor?: string; accentColor?: string; surface?: OrgRow['surface']; staffTheme?: boolean; logoPath?: string | null; defaultLocale?: string },
): Promise<OrgRow> {
  const before = await findOrg(ctx.orgId, tx);
  const [row] = await tx.update(organizations).set(patch).where(eq(organizations.id, ctx.orgId)).returning();
  await writeAudit(tx, ctx, { action: 'org.branding', entityType: 'organization', entityId: ctx.orgId, before, after: row });
  return row;
}

// ── Founder operations ──────────────────────────────────────────────────────
export async function setOrgStatus(actor: PlatformActor, orgId: string, status: OrgRow['status'], reason: string): Promise<OrgRow> {
  return withTx(async (tx) => {
    const before = one(await tx.select().from(organizations).where(eq(organizations.id, orgId)).for('update'), 'Restaurant not found');
    const [row] = await tx.update(organizations).set({ status }).where(eq(organizations.id, orgId)).returning();
    await tx.update(orgSubscriptions).set({ status }).where(eq(orgSubscriptions.orgId, orgId));
    await writePlatformAudit(tx, actor, { action: 'org.status', entityType: 'organization', entityId: orgId, orgId, before: { status: before.status }, after: { status }, reason });
    return row;
  });
}

/** Another country and its currency (D-89). The pipeline makes sure nothing was billed yet. */
export async function setOrgCountry(tx: Tx, actor: { userId: string; name: string }, orgId: string, country: CountryCode): Promise<OrgRow> {
  const before = one(await tx.select().from(organizations).where(eq(organizations.id, orgId)).for('update'), 'Restaurant not found');
  const [row] = await tx.update(organizations).set({ country, currency: COUNTRIES[country].currency }).where(eq(organizations.id, orgId)).returning();
  await writePlatformAudit(tx, actor, { action: 'org.country', entityType: 'organization', entityId: orgId, orgId, before: { country: before.country, currency: before.currency }, after: { country: row.country, currency: row.currency } });
  return row;
}

export async function listPlans() {
  return db().select().from(plans).orderBy(asc(plans.monthlyFeePaisa));
}

export async function savePlan(
  actor: PlatformActor,
  input: { id?: string; code: string; name: string; entitlements: PlanEntitlements; setupFeePaisa: number; monthlyFeePaisa: number; branchFeePaisa: number; includedBranches: number; setupPerBranch: boolean; prices?: Partial<Record<CurrencyCode, PlanMoney>>; active: boolean },
) {
  return withTx(async (tx) => {
    const { id, ...values } = input;
    const [row] = id ? await tx.update(plans).set(values).where(eq(plans.id, id)).returning() : await tx.insert(plans).values(values).returning();
    if (!row) throw notFound('Plan not found');
    await writePlatformAudit(tx, actor, { action: 'plan.save', entityType: 'plan', entityId: row.id, after: row });
    return row;
  });
}

export async function getSubscription(orgId: string) {
  const [row] = await db()
    .select({ sub: orgSubscriptions, plan: plans })
    .from(orgSubscriptions)
    .innerJoin(plans, eq(plans.id, orgSubscriptions.planId))
    .where(eq(orgSubscriptions.orgId, orgId));
  const payments = await db().select().from(subscriptionPayments).where(eq(subscriptionPayments.orgId, orgId)).orderBy(desc(subscriptionPayments.receivedAt));
  return row ? { ...row.sub, plan: row.plan, payments } : null;
}

export async function updateSubscription(
  actor: PlatformActor,
  orgId: string,
  patch: { planId?: string; overrides?: Partial<PlanEntitlements>; currentPeriodEnd?: Date | null; notes?: string | null },
) {
  await withTx(async (tx) => {
    const before = one(await tx.select().from(orgSubscriptions).where(eq(orgSubscriptions.orgId, orgId)), 'Subscription not found');
    const [after] = await tx.update(orgSubscriptions).set(patch).where(eq(orgSubscriptions.orgId, orgId)).returning();
    await writePlatformAudit(tx, actor, { action: 'subscription.update', entityType: 'org_subscription', entityId: before.id, orgId, before, after });
  });
}

export async function recordSubscriptionPayment(
  actor: PlatformActor,
  input: { orgId: string; kind: 'setup' | 'monthly' | 'other'; amountPaisa: number; method: string; reference?: string | null; receivedAt: Date },
) {
  await withTx(async (tx) => {
    const org = await findOrg(input.orgId, tx);
    if (!org) throw notFound('Restaurant not found');
    const [row] = await tx.insert(subscriptionPayments).values({ ...input, currency: org.currency, recordedBy: actor.userId }).returning();
    await writePlatformAudit(tx, actor, { action: 'subscription.payment', entityType: 'subscription_payment', entityId: row.id, orgId: input.orgId, after: row });
  });
}

export async function setKillSwitch(actor: PlatformActor, input: { orgId: string | null; flagKey: string; on: boolean; reason: string }) {
  await withTx(async (tx) => {
    const scope = input.orgId ? 'org' : 'global';
    await tx.execute(sql`
      insert into platform_flags (scope, org_id, flag_key, enabled, reason, set_by)
      values (${scope}, ${input.orgId}::uuid, ${input.flagKey}, ${input.on}, ${input.reason}, ${actor.userId}::uuid)
      on conflict (scope, coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), flag_key)
      do update set enabled = excluded.enabled, reason = excluded.reason, set_by = excluded.set_by`);
    await writePlatformAudit(tx, actor, { action: input.on ? 'kill_switch.on' : 'kill_switch.off', entityType: 'platform_flag', entityId: input.flagKey, orgId: input.orgId, reason: input.reason });
  });
}

export async function listKillSwitches() {
  return db().select().from(platformFlags).where(eq(platformFlags.enabled, true));
}

// ── Platform users ──────────────────────────────────────────────────────────
export async function findPlatformUser(userId: string) {
  return (await db().select().from(platformUsers).where(eq(platformUsers.userId, userId)))[0] ?? null;
}

export async function upsertPlatformUser(userId: string, email: string): Promise<void> {
  const mail = email.toLowerCase();
  await withTx(async (tx) => {
    // A login that was deleted and made again has a new id; the old row must not block it.
    await tx.delete(platformUsers).where(and(eq(platformUsers.email, mail), sql`${platformUsers.userId} <> ${userId}::uuid`));
    await tx.insert(platformUsers).values({ userId, email: mail }).onConflictDoUpdate({ target: platformUsers.userId, set: { email: mail } });
  });
}

export async function setTotp(userId: string, patch: { totpSecret?: string; totpConfirmedAt?: Date | null; totpLastStep?: number | null }): Promise<void> {
  await db().update(platformUsers).set(patch).where(eq(platformUsers.userId, userId));
}

const SYSTEM_USER = '00000000-0000-4000-8000-000000000001';

/** A trial past its end date is paused; nothing is deleted. The founder turns it on again from the console. */
export async function expireTrials(): Promise<number> {
  return withTx(async (tx) => {
    const rows = await tx
      .update(organizations)
      .set({ status: 'suspended' })
      .where(and(eq(organizations.status, 'trial'), eq(organizations.isDemo, false), lt(organizations.trialEndsAt, clock.now())))
      .returning({ id: organizations.id });
    for (const r of rows) {
      await tx.update(orgSubscriptions).set({ status: 'suspended' }).where(eq(orgSubscriptions.orgId, r.id));
      await writePlatformAudit(tx, { userId: SYSTEM_USER, name: 'system' }, { action: 'org.trial_ended', entityType: 'organization', entityId: r.id, orgId: r.id, after: { status: 'suspended' } });
    }
    return rows.length;
  });
}
