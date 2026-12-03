import 'server-only';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, isUniqueViolation, one, withTx, type Conn } from '@/core/db';
import { AppError } from '@/core/errors';
import { actorId, type BranchContext } from '@/core/tenant';
import { businessDate, clock } from '@/core/time';
import { CHECK_SLOTS, DEFAULT_CHECKLISTS, DEFAULT_UNITS, tempOk, type CheckItem, type CheckSlot, type UnitKind } from './client';
import { safetyChecklists, safetyChecks, safetyUnits, temperatureLogs } from './schema';

export type SafetyCheckRow = typeof safetyChecks.$inferSelect;
export type TemperatureRow = typeof temperatureLogs.$inferSelect;

const day = (ctx: BranchContext) => businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
const actorName = (ctx: BranchContext) => (ctx.actor.type === 'staff' ? ctx.actor.name : null);
const mine = <T extends { orgId: unknown; branchId: unknown }>(t: T, ctx: BranchContext) =>
  and(eq(t.orgId as never, ctx.orgId), eq(t.branchId as never, ctx.branchId));

/** The branch's checklists, made from the defaults the first time anyone looks. */
export async function checklists(ctx: BranchContext, conn: Conn = db()) {
  const read = () => conn.select().from(safetyChecklists).where(mine(safetyChecklists, ctx));
  let rows = await read();
  if (rows.length < CHECK_SLOTS.length) {
    await conn
      .insert(safetyChecklists)
      .values(CHECK_SLOTS.map((slot) => ({ orgId: ctx.orgId, branchId: ctx.branchId, slot, items: DEFAULT_CHECKLISTS[slot].items, createdAt: clock.now() })))
      .onConflictDoNothing();
    rows = await read();
  }
  return CHECK_SLOTS.map((slot) => rows.find((r) => r.slot === slot)!);
}

export async function saveChecklist(ctx: BranchContext, slot: CheckSlot, items: CheckItem[]): Promise<void> {
  const keys = new Set(items.map((i) => i.key));
  if (keys.size !== items.length) throw new AppError('VALIDATION', 'Two lines share a key');
  await checklists(ctx);
  await withTx(async (tx) => {
    await tx
      .update(safetyChecklists)
      .set({ items, updatedAt: clock.now() })
      .where(and(mine(safetyChecklists, ctx), eq(safetyChecklists.slot, slot)));
    await writeAudit(tx, ctx, { action: 'safety.checklist', entityType: 'safety_checklist', entityId: slot, after: { lines: items.length } });
  });
}

/** Records today's checklist. Lines not ticked are problems, each with a note of what was wrong. Once a day. */
export async function doCheck(
  ctx: BranchContext,
  i: { slot: CheckSlot; results: { key: string; ok: boolean; note?: string | null }[] },
): Promise<SafetyCheckRow> {
  const list = (await checklists(ctx)).find((c) => c.slot === i.slot)!;
  const given = new Map(i.results.map((r) => [r.key, r]));
  const missing = list.items.filter((item) => !given.has(item.key));
  if (missing.length) throw new AppError('VALIDATION', 'Answer every line', { missing: missing.map((m) => m.key) });
  const results = list.items.map((item) => {
    const r = given.get(item.key)!;
    return { key: item.key, en: item.en, ur: item.ur, ok: r.ok, note: r.note?.trim() || null };
  });
  if (results.some((r) => !r.ok && !r.note)) throw new AppError('VALIDATION', 'Say what is wrong on each problem line');
  try {
    return await withTx(async (tx) => {
      const [row] = await tx
        .insert(safetyChecks)
        .values({
          orgId: ctx.orgId,
          branchId: ctx.branchId,
          slot: i.slot,
          workDate: day(ctx),
          results,
          problems: results.filter((r) => !r.ok).length,
          doneBy: actorId(ctx),
          doneByName: actorName(ctx),
        })
        .returning();
      await writeAudit(tx, ctx, { action: 'safety.check', entityType: 'safety_check', entityId: row.id, after: { slot: row.slot, problems: row.problems } });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e, 'safety_checks_day_key')) throw new AppError('DUPLICATE', 'Already done today');
    throw e;
  }
}

export async function units(ctx: BranchContext, conn: Conn = db()) {
  const read = () => conn.select().from(safetyUnits).where(mine(safetyUnits, ctx)).orderBy(asc(safetyUnits.createdAt), asc(safetyUnits.name));
  let rows = await read();
  if (!rows.length) {
    await conn.insert(safetyUnits).values(DEFAULT_UNITS.map((u) => ({ orgId: ctx.orgId, branchId: ctx.branchId, ...u })));
    rows = await read();
  }
  return rows;
}

export async function saveUnit(ctx: BranchContext, i: { id?: string; name: string; kind: UnitKind; active: boolean }) {
  return withTx(async (tx) => {
    const row = i.id
      ? one(
          await tx
            .update(safetyUnits)
            .set({ name: i.name, kind: i.kind, active: i.active })
            .where(and(mine(safetyUnits, ctx), eq(safetyUnits.id, i.id)))
            .returning(),
          'Fridge not found',
        )
      : (await tx.insert(safetyUnits).values({ orgId: ctx.orgId, branchId: ctx.branchId, name: i.name, kind: i.kind, active: i.active }).returning())[0];
    await writeAudit(tx, ctx, { action: i.id ? 'safety.unit_update' : 'safety.unit_create', entityType: 'safety_unit', entityId: row.id, after: i });
    return row;
  });
}

/** A temperature reading. Out of the safe range, it says so and asks for what was done. */
export async function logTemperature(ctx: BranchContext, i: { unitId: string; tenths: number; note?: string | null }): Promise<TemperatureRow> {
  const unit = one(
    await db().select().from(safetyUnits).where(and(mine(safetyUnits, ctx), eq(safetyUnits.id, i.unitId), eq(safetyUnits.active, true))),
    'Fridge not found',
  );
  const ok = tempOk(unit.kind, i.tenths);
  if (!ok && !i.note?.trim()) throw new AppError('VALIDATION', 'Out of the safe range: say what you did about it', { reason: 'note' });
  return withTx(async (tx) => {
    const [row] = await tx
      .insert(temperatureLogs)
      .values({
        orgId: ctx.orgId,
        branchId: ctx.branchId,
        unitId: unit.id,
        tenths: i.tenths,
        ok,
        workDate: day(ctx),
        note: i.note?.trim() || null,
        byId: actorId(ctx),
        byName: actorName(ctx),
      })
      .returning();
    await writeAudit(tx, ctx, { action: 'safety.temperature', entityType: 'temperature_log', entityId: row.id, after: { unit: unit.name, tenths: i.tenths, ok } });
    return row;
  });
}

/** Checks and readings in a period, newest first: the record an inspector asks for. */
export async function safetyRecord(ctx: BranchContext, from: string, to: string) {
  const [checks, readings, allUnits] = await Promise.all([
    db()
      .select()
      .from(safetyChecks)
      .where(and(mine(safetyChecks, ctx), gte(safetyChecks.workDate, from), lte(safetyChecks.workDate, to)))
      .orderBy(desc(safetyChecks.workDate), asc(safetyChecks.slot)),
    db()
      .select()
      .from(temperatureLogs)
      .where(and(mine(temperatureLogs, ctx), gte(temperatureLogs.workDate, from), lte(temperatureLogs.workDate, to)))
      .orderBy(desc(temperatureLogs.createdAt)),
    units(ctx),
  ]);
  return { checks, readings, units: allUnits, today: day(ctx) };
}

/** Today's checks and readings, for the kitchen's screen. */
export const safetyToday = (ctx: BranchContext) => safetyRecord(ctx, day(ctx), day(ctx));

/** For "things to check" (D-71): checklists not done and readings out of range, per day. */
export async function safetyGaps(ctx: BranchContext, from: string, to: string) {
  const { checks, readings } = await safetyRecord(ctx, from, to);
  return {
    done: checks.map((c) => ({ day: c.workDate, slot: c.slot, problems: c.problems })),
    badReadings: readings.filter((r) => !r.ok).length,
  };
}
