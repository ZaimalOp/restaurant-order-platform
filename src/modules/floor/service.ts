import 'server-only';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, isUniqueViolation, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { randomToken } from '@/core/ids';
import { signal } from '@/core/realtime';
import { requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { assertWithinLimit } from '@/modules/platform';
import { diningAreas, tableQrTokens, tables } from './schema';

export type TableRow = typeof tables.$inferSelect;
export type AreaRow = typeof diningAreas.$inferSelect;

export async function listAreas(ctx: TenantContext, conn: Conn = db()): Promise<AreaRow[]> {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(diningAreas)
    .where(and(eq(diningAreas.orgId, b.orgId), eq(diningAreas.branchId, b.branchId), isNull(diningAreas.archivedAt)))
    .orderBy(asc(diningAreas.sortOrder), asc(diningAreas.createdAt));
}

export async function listTables(ctx: TenantContext, conn: Conn = db()): Promise<TableRow[]> {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(tables)
    .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.isActive, true)))
    .orderBy(asc(tables.sortOrder), asc(tables.createdAt));
}

export async function getTable(ctx: TenantContext, id: string, conn: Conn = db()): Promise<TableRow> {
  const b = requireBranch(ctx);
  return one(
    await conn
      .select()
      .from(tables)
      .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.id, id))),
    'Table not found',
  );
}

/** Serialises everything that can open a visit or place an order at one table (D-14). */
export async function lockTable(tx: Tx, ctx: TenantContext, id: string): Promise<TableRow> {
  const b = requireBranch(ctx);
  return one(
    await tx
      .select()
      .from(tables)
      .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.id, id)))
      .for('update'),
    'Table not found',
  );
}

export async function tableLabels(ctx: TenantContext, ids: string[], conn: Conn = db()): Promise<Map<string, { label: string; areaId: string; areaEn: string; areaUr: string | null }>> {
  if (!ids.length) return new Map();
  const rows = await conn
    .select({ id: tables.id, label: tables.label, areaId: tables.areaId, areaEn: diningAreas.nameEn, areaUr: diningAreas.nameUr })
    .from(tables)
    .innerJoin(diningAreas, and(eq(diningAreas.orgId, tables.orgId), eq(diningAreas.id, tables.areaId)))
    .where(and(eq(tables.orgId, ctx.orgId), inArray(tables.id, [...new Set(ids)])));
  return new Map(rows.map((r) => [r.id, r]));
}

// ── Commands ────────────────────────────────────────────────────────────────
export async function saveAreaTx(tx: Tx, ctx: TenantContext, i: { id?: string; nameEn: string; nameUr?: string | null; sortOrder?: number }): Promise<AreaRow> {
  const b = requireBranch(ctx);
  const values = { nameEn: i.nameEn, nameUr: i.nameUr || null, ...(i.sortOrder === undefined ? {} : { sortOrder: i.sortOrder }) };
  const row = i.id
    ? one(
        await tx
          .update(diningAreas)
          .set(values)
          .where(and(eq(diningAreas.orgId, b.orgId), eq(diningAreas.branchId, b.branchId), eq(diningAreas.id, i.id)))
          .returning(),
        'Area not found',
      )
    : (
        await tx
          .insert(diningAreas)
          .values({ orgId: b.orgId, branchId: b.branchId, ...values })
          .returning()
      )[0];
  await writeAudit(tx, ctx, { action: 'floor.area.save', entityType: 'area', entityId: row.id, after: row });
  return row;
}
export const saveArea = (ctx: TenantContext, i: Parameters<typeof saveAreaTx>[2]) => withTx((tx) => saveAreaTx(tx, ctx, i));

export async function archiveArea(ctx: TenantContext, id: string): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(tables)
      .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.areaId, id), eq(tables.isActive, true)));
    if (n > 0) throw new AppError('VALIDATION', 'Move or remove the tables in this area first');
    one(
      await tx
        .update(diningAreas)
        .set({ archivedAt: clock.now() })
        .where(and(eq(diningAreas.orgId, b.orgId), eq(diningAreas.branchId, b.branchId), eq(diningAreas.id, id)))
        .returning(),
      'Area not found',
    );
    await writeAudit(tx, ctx, { action: 'floor.area.archive', entityType: 'area', entityId: id });
  });
}

export async function createTableTx(tx: Tx, ctx: TenantContext, i: { id?: string; areaId: string; label: string; seats?: number; sortOrder?: number; token?: string; kind?: 'dine_in' | 'takeaway' }): Promise<TableRow> {
  const b = requireBranch(ctx);
  try {
    const [row] = await tx
      .insert(tables)
      .values({ id: i.id, orgId: b.orgId, branchId: b.branchId, areaId: i.areaId, label: i.label.trim(), seats: i.seats ?? 4, sortOrder: i.sortOrder ?? 0, kind: i.kind ?? 'dine_in' })
      .returning();
    await tx.insert(tableQrTokens).values({ orgId: b.orgId, branchId: b.branchId, tableId: row.id, token: i.token ?? randomToken(18) });
    return row;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('DUPLICATE', 'A table with this label already exists');
    throw e;
  }
}

export async function countTables(orgId: string, conn: Conn = db()): Promise<number> {
  const [{ n }] = await conn
    .select({ n: sql<number>`count(*)::int` })
    .from(tables)
    .where(and(eq(tables.orgId, orgId), eq(tables.isActive, true)));
  return n;
}

export async function createTables(ctx: TenantContext, i: { areaId: string; prefix: string; from: number; count: number; seats: number }): Promise<TableRow[]> {
  return withTx(async (tx) => {
    const area = (await listAreas(ctx, tx)).find((a) => a.id === i.areaId);
    if (!area) throw new AppError('NOT_FOUND', 'Area not found');
    const existing = await countTables(ctx.orgId, tx);
    await assertWithinLimit(ctx.orgId, 'tables', existing + i.count - 1);
    const made: TableRow[] = [];
    for (let n = 0; n < i.count; n++) made.push(await createTableTx(tx, ctx, { areaId: i.areaId, label: `${i.prefix}${i.from + n}`, seats: i.seats, sortOrder: existing + n }));
    await writeAudit(tx, ctx, { action: 'floor.tables.create', entityType: 'table', after: made.map((t) => t.label) });
    await signal(tx, ctx, 'tables', 'table');
    return made;
  });
}

export async function updateTable(ctx: TenantContext, i: { id: string; label?: string; seats?: number; areaId?: string; isActive?: boolean; qrOrderingPaused?: boolean }): Promise<TableRow> {
  const b = requireBranch(ctx);
  const { id, ...patch } = i;
  return withTx(async (tx) => {
    const before = await getTable(ctx, id, tx);
    try {
      const [row] = await tx
        .update(tables)
        .set(patch)
        .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.id, id)))
        .returning();
      await writeAudit(tx, ctx, { action: 'floor.table.update', entityType: 'table', entityId: id, before, after: row });
      await signal(tx, ctx, 'tables', 'table', id);
      return row;
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError('DUPLICATE', 'A table with this label already exists');
      throw e;
    }
  });
}

// ── QR tokens ───────────────────────────────────────────────────────────────
/**
 * The branch's takeaway point (D-60): one counter "table" whose QR or link starts a takeaway order.
 * Made once, in its own area; calling again returns the same one.
 */
export async function ensureTakeawayPoint(ctx: TenantContext, opts: { tableId?: string; token?: string } = {}): Promise<{ table: TableRow; token: string }> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tables)
      .where(and(eq(tables.orgId, b.orgId), eq(tables.branchId, b.branchId), eq(tables.kind, 'takeaway'), eq(tables.isActive, true)))
      .limit(1);
    let table = existing;
    if (!table) {
      const area = await saveAreaTx(tx, ctx, { nameEn: 'Takeaway', nameUr: 'ٹیک اوے', sortOrder: 999 });
      table = await createTableTx(tx, ctx, { id: opts.tableId, areaId: area.id, label: 'Takeaway', seats: 0, sortOrder: 999, token: opts.token, kind: 'takeaway' });
      await writeAudit(tx, ctx, { action: 'floor.takeaway.create', entityType: 'table', entityId: table.id });
      await signal(tx, ctx, 'tables', 'table', table.id);
    }
    const [tok] = await tx
      .select({ token: tableQrTokens.token })
      .from(tableQrTokens)
      .where(and(eq(tableQrTokens.orgId, b.orgId), eq(tableQrTokens.tableId, table.id), eq(tableQrTokens.status, 'active')));
    return { table, token: tok.token };
  });
}

export async function activeTokens(ctx: TenantContext): Promise<{ tableId: string; token: string }[]> {
  const b = requireBranch(ctx);
  return db()
    .select({ tableId: tableQrTokens.tableId, token: tableQrTokens.token })
    .from(tableQrTokens)
    .where(and(eq(tableQrTokens.orgId, b.orgId), eq(tableQrTokens.branchId, b.branchId), eq(tableQrTokens.status, 'active')));
}

/** Rotate = revoke + create new + reprint. */
export async function rotateToken(ctx: TenantContext, tableId: string): Promise<string> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    await lockTable(tx, ctx, tableId);
    await tx
      .update(tableQrTokens)
      .set({ status: 'revoked', revokedAt: clock.now() })
      .where(and(eq(tableQrTokens.orgId, b.orgId), eq(tableQrTokens.tableId, tableId), eq(tableQrTokens.status, 'active')));
    const token = randomToken(18);
    await tx.insert(tableQrTokens).values({ orgId: b.orgId, branchId: b.branchId, tableId, token });
    await writeAudit(tx, ctx, { action: 'floor.qr.rotate', entityType: 'table', entityId: tableId });
    return token;
  });
}

export async function revokeToken(ctx: TenantContext, tableId: string): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    await lockTable(tx, ctx, tableId);
    await tx
      .update(tableQrTokens)
      .set({ status: 'revoked', revokedAt: clock.now() })
      .where(and(eq(tableQrTokens.orgId, b.orgId), eq(tableQrTokens.tableId, tableId), eq(tableQrTokens.status, 'active')));
    await writeAudit(tx, ctx, { action: 'floor.qr.revoke', entityType: 'table', entityId: tableId });
  });
}

/** Scope resolution for guests: runs before a TenantContext exists. */
export async function resolveQr(token: string): Promise<{ orgId: string; branchId: string; tableId: string } | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [row] = await db()
    .select({ orgId: tableQrTokens.orgId, branchId: tableQrTokens.branchId, tableId: tableQrTokens.tableId })
    .from(tableQrTokens)
    .innerJoin(tables, and(eq(tables.orgId, tableQrTokens.orgId), eq(tables.id, tableQrTokens.tableId)))
    .where(and(eq(tableQrTokens.token, token), eq(tableQrTokens.status, 'active'), eq(tables.isActive, true)));
  return row ?? null;
}
