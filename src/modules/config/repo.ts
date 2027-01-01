import 'server-only';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';

import { db, one, type Conn } from '@/core/db';
import type { TenantContext } from '@/core/tenant';
import { requireBranch } from '@/core/tenant';
import { branchSettings, orgSettings, paymentMethodConfigs, taxProfiles, type MethodDetails, type TaxRules } from './schema';

export async function currentSettings(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const [row] = await conn
    .select()
    .from(branchSettings)
    .where(and(eq(branchSettings.orgId, b.orgId), eq(branchSettings.branchId, b.branchId), eq(branchSettings.isCurrent, true)));
  return row ?? null;
}

export async function settingsVersion(ctx: TenantContext, version: number, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const [row] = await conn
    .select()
    .from(branchSettings)
    .where(and(eq(branchSettings.orgId, b.orgId), eq(branchSettings.branchId, b.branchId), eq(branchSettings.version, version)));
  return row ?? null;
}

export async function settingsHistory(ctx: TenantContext, limit = 20) {
  const b = requireBranch(ctx);
  return db()
    .select({ version: branchSettings.version, createdAt: branchSettings.createdAt, createdBy: branchSettings.createdBy, isCurrent: branchSettings.isCurrent })
    .from(branchSettings)
    .where(and(eq(branchSettings.orgId, b.orgId), eq(branchSettings.branchId, b.branchId)))
    .orderBy(desc(branchSettings.version))
    .limit(limit);
}

export async function insertSettingsVersion(tx: Conn, ctx: TenantContext, config: unknown, createdBy: string | null): Promise<number> {
  const b = requireBranch(ctx);
  const [latest] = await tx
    .select({ version: branchSettings.version })
    .from(branchSettings)
    .where(and(eq(branchSettings.orgId, b.orgId), eq(branchSettings.branchId, b.branchId)))
    .orderBy(desc(branchSettings.version))
    .limit(1)
    .for('update');
  const version = (latest?.version ?? 0) + 1;
  await tx
    .update(branchSettings)
    .set({ isCurrent: false })
    .where(and(eq(branchSettings.orgId, b.orgId), eq(branchSettings.branchId, b.branchId), eq(branchSettings.isCurrent, true)));
  await tx.insert(branchSettings).values({ orgId: b.orgId, branchId: b.branchId, version, config, createdBy, isCurrent: true });
  return version;
}

export async function readOrgSettings(orgId: string, conn: Conn = db()) {
  const [row] = await conn.select().from(orgSettings).where(eq(orgSettings.orgId, orgId));
  return row ?? null;
}

/** Replaces the given top-level parts and leaves the others, in one statement. */
export async function mergeOrgSettings(tx: Conn, orgId: string, part: unknown) {
  await tx
    .insert(orgSettings)
    .values({ orgId, config: part })
    .onConflictDoUpdate({ target: orgSettings.orgId, set: { config: sql`${orgSettings.config} || excluded.config` } });
}

// ── Tax profiles ────────────────────────────────────────────────────────────
export async function listTaxProfiles(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(taxProfiles)
    .where(and(eq(taxProfiles.orgId, b.orgId), eq(taxProfiles.branchId, b.branchId), isNull(taxProfiles.archivedAt)))
    .orderBy(asc(taxProfiles.createdAt));
}

export async function getTaxProfile(ctx: TenantContext, id: string, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const rows = await conn
    .select()
    .from(taxProfiles)
    .where(and(eq(taxProfiles.orgId, b.orgId), eq(taxProfiles.branchId, b.branchId), eq(taxProfiles.id, id)));
  return one(rows, 'Tax profile not found');
}

export interface TaxProfileInput {
  id?: string;
  name: string;
  rules: TaxRules;
  effectiveFrom?: Date;
  effectiveTo?: Date | null;
}

export async function saveTaxProfile(tx: Conn, ctx: TenantContext, input: TaxProfileInput) {
  const b = requireBranch(ctx);
  if (input.id) {
    const rows = await tx
      .update(taxProfiles)
      .set({ name: input.name, rules: input.rules, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null })
      .where(and(eq(taxProfiles.orgId, b.orgId), eq(taxProfiles.branchId, b.branchId), eq(taxProfiles.id, input.id)))
      .returning();
    return one(rows, 'Tax profile not found');
  }
  const rows = await tx
    .insert(taxProfiles)
    .values({ orgId: b.orgId, branchId: b.branchId, name: input.name, rules: input.rules, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null })
    .returning();
  return rows[0];
}

// ── Payment methods ─────────────────────────────────────────────────────────
export async function listPaymentMethods(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(paymentMethodConfigs)
    .where(and(eq(paymentMethodConfigs.orgId, b.orgId), eq(paymentMethodConfigs.branchId, b.branchId), isNull(paymentMethodConfigs.archivedAt)))
    .orderBy(asc(paymentMethodConfigs.sortOrder), asc(paymentMethodConfigs.createdAt));
}

export interface PaymentMethodInput {
  id?: string;
  methodType: 'cash' | 'card_counter' | 'static_qr' | 'provider';
  labelEn: string;
  labelUr?: string | null;
  details?: MethodDetails;
  providerKey?: string | null;
  enabled: boolean;
  sortOrder?: number;
}

export async function savePaymentMethod(tx: Conn, ctx: TenantContext, input: PaymentMethodInput) {
  const b = requireBranch(ctx);
  const values = {
    methodType: input.methodType,
    labelEn: input.labelEn,
    labelUr: input.labelUr ?? null,
    details: input.details ?? {},
    providerKey: input.providerKey ?? null,
    enabled: input.enabled,
    sortOrder: input.sortOrder ?? 0,
  };
  if (input.id) {
    const rows = await tx
      .update(paymentMethodConfigs)
      .set(values)
      .where(and(eq(paymentMethodConfigs.orgId, b.orgId), eq(paymentMethodConfigs.branchId, b.branchId), eq(paymentMethodConfigs.id, input.id)))
      .returning();
    return one(rows, 'Payment method not found');
  }
  const rows = await tx
    .insert(paymentMethodConfigs)
    .values({ orgId: b.orgId, branchId: b.branchId, ...values })
    .returning();
  return rows[0];
}

export async function getPaymentMethod(ctx: TenantContext, id: string, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const rows = await conn
    .select()
    .from(paymentMethodConfigs)
    .where(and(eq(paymentMethodConfigs.orgId, b.orgId), eq(paymentMethodConfigs.branchId, b.branchId), eq(paymentMethodConfigs.id, id), isNull(paymentMethodConfigs.archivedAt)));
  return one(rows, 'Payment method not found');
}
