import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, isUniqueViolation, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { actorId, type BranchContext } from '@/core/tenant';
import { businessDate, clock } from '@/core/time';
import { branchStaff, checkPinOf } from '@/modules/identity';
import { minutesBetween, monthDays, netPay, salaryForDays, type SalaryPayWay } from './client';
import { attendance, payAdvances, payRates, payslips } from './schema';

export type ShiftRow = typeof attendance.$inferSelect;
export type AdvanceRow = typeof payAdvances.$inferSelect;
export type PayslipRow = typeof payslips.$inferSelect;

const workDay = (ctx: BranchContext, at: Date) => businessDate(at, ctx.branch.businessDayStartsAt, ctx.branch.timezone);
/** Today on the branch's wall calendar (advances and paydays are dated like expenses). */
const today = (ctx: BranchContext) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ctx.branch.timezone }).format(clock.now());
const branchRows = <T extends { orgId: unknown; branchId: unknown }>(t: T, ctx: BranchContext) =>
  and(eq(t.orgId as never, ctx.orgId), eq(t.branchId as never, ctx.branchId));

/** Kitchen screens are devices, and owners and admins are not on the clock or payroll by default. */
const NOT_STAFF = ['kitchen_device', 'org_owner', 'org_admin'];

/** The person must work at this branch (and be active) for anything to be recorded against them. */
async function staffMember(ctx: BranchContext, userId: string, conn: Conn = db()) {
  const person = (await branchStaff(ctx, conn)).find((p) => p.userId === userId);
  if (!person) throw notFound('Staff member not found');
  return person;
}

// ── Clocking in and out ─────────────────────────────────────────────────────
async function openShiftOf(conn: Conn, ctx: BranchContext, userId: string): Promise<ShiftRow | undefined> {
  const [row] = await conn
    .select()
    .from(attendance)
    .where(and(branchRows(attendance, ctx), eq(attendance.userId, userId), isNull(attendance.clockOut)));
  return row;
}

/** Starts a shift. Clocking in while already in returns the shift that is open (a double tap does nothing). */
export async function clockIn(ctx: BranchContext, userId: string, how: 'self' | 'pin'): Promise<ShiftRow> {
  await staffMember(ctx, userId);
  return withTx(async (tx) => {
    const open = await openShiftOf(tx, ctx, userId);
    if (open) return open;
    const now = clock.now();
    const [row] = await tx
      .insert(attendance)
      .values({ orgId: ctx.orgId, branchId: ctx.branchId, userId, clockIn: now, workDate: workDay(ctx, now) })
      .onConflictDoNothing()
      .returning();
    const shift = row ?? (await openShiftOf(tx, ctx, userId))!;
    await writeAudit(tx, ctx, { action: 'attendance.clock_in', entityType: 'attendance', entityId: shift.id, after: { userId, how } });
    return shift;
  });
}

/** Ends the open shift. Clocking out when not in is a no-op that returns null. */
export async function clockOut(ctx: BranchContext, userId: string, how: 'self' | 'pin'): Promise<ShiftRow | null> {
  return withTx(async (tx) => {
    const open = await openShiftOf(tx, ctx, userId);
    if (!open) return null;
    // At least one minute after clocking in, so the order check always holds.
    const out = new Date(Math.max(clock.now().getTime(), open.clockIn.getTime() + 60_000));
    const [row] = await tx
      .update(attendance)
      .set({ clockOut: out })
      .where(and(eq(attendance.orgId, ctx.orgId), eq(attendance.id, open.id), isNull(attendance.clockOut)))
      .returning();
    if (!row) return null;
    await writeAudit(tx, ctx, { action: 'attendance.clock_out', entityType: 'attendance', entityId: row.id, after: { userId, how } });
    return row;
  });
}

/** Clocks someone in or out on a shared screen with their own PIN. Returns which it was. */
export async function clockWithPin(
  ctx: BranchContext,
  userId: string,
  pin: string,
): Promise<{ state: 'in' | 'out'; shift: ShiftRow }> {
  await staffMember(ctx, userId);
  if (!(await checkPinOf(ctx, userId, pin))) throw new AppError('WRONG_PIN', 'Wrong PIN');
  const open = await openShiftOf(db(), ctx, userId);
  if (open) {
    const shift = await clockOut(ctx, userId, 'pin');
    return { state: 'out', shift: shift ?? open };
  }
  return { state: 'in', shift: await clockIn(ctx, userId, 'pin') };
}

/** The person's own open shift, if any. */
export async function myShift(ctx: BranchContext, userId: string): Promise<ShiftRow | null> {
  return (await openShiftOf(db(), ctx, userId)) ?? null;
}

/** Everyone who works at the branch, with whether they are in now and since when. For the clock-in screen. */
export async function clockBoard(ctx: BranchContext) {
  const [staff, open] = await Promise.all([
    branchStaff(ctx),
    db()
      .select({ userId: attendance.userId, clockIn: attendance.clockIn })
      .from(attendance)
      .where(and(branchRows(attendance, ctx), isNull(attendance.clockOut))),
  ]);
  const pins = await db().execute<{ user_id: string }>(
    sql`select user_id from staff_pins where org_id = ${ctx.orgId}`,
  );
  const hasPin = new Set(pins.map((p) => p.user_id));
  const since = new Map(open.map((o) => [o.userId, o.clockIn]));
  return staff
    .filter((p) => !NOT_STAFF.includes(p.roleKey))
    .map((p) => ({ userId: p.userId, name: p.name, roleKey: p.roleKey, inSince: since.get(p.userId) ?? null, hasPin: hasPin.has(p.userId) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ── Shifts, for managers ────────────────────────────────────────────────────
export async function shiftsBetween(ctx: BranchContext, from: string, to: string): Promise<ShiftRow[]> {
  return db()
    .select()
    .from(attendance)
    .where(and(branchRows(attendance, ctx), gte(attendance.workDate, from), lte(attendance.workDate, to)))
    .orderBy(desc(attendance.workDate), asc(attendance.clockIn));
}

export async function getShift(ctx: BranchContext, id: string, conn: Conn = db()): Promise<ShiftRow> {
  return one(
    await conn.select().from(attendance).where(and(branchRows(attendance, ctx), eq(attendance.id, id))),
    'Shift not found',
  );
}

/** Adds a shift someone forgot to clock, or fixes the times of one. Never in the future. */
export async function saveShift(
  ctx: BranchContext,
  i: { id?: string; userId: string; clockIn: Date; clockOut: Date | null; note?: string | null },
): Promise<ShiftRow> {
  const now = clock.now();
  if (i.clockIn > now || (i.clockOut && i.clockOut > now))
    throw new AppError('VALIDATION', 'A shift cannot be in the future');
  if (i.clockOut && i.clockOut <= i.clockIn) throw new AppError('VALIDATION', 'Clock-out must be after clock-in');
  if (i.clockOut && minutesBetween(i.clockIn, i.clockOut) > 24 * 60)
    throw new AppError('VALIDATION', 'A shift cannot be longer than 24 hours');
  await staffMember(ctx, i.userId);
  return withTx(async (tx) => {
    const values = {
      userId: i.userId,
      clockIn: i.clockIn,
      clockOut: i.clockOut,
      workDate: workDay(ctx, i.clockIn),
      note: i.note || null,
      editedBy: actorId(ctx),
    };
    const before = i.id ? await getShift(ctx, i.id, tx) : null;
    if (before && before.userId !== i.userId) throw new AppError('VALIDATION', 'A shift cannot move to another person');
    const row = before
      ? (await tx.update(attendance).set(values).where(and(eq(attendance.orgId, ctx.orgId), eq(attendance.id, before.id))).returning())[0]
      : (await tx.insert(attendance).values({ orgId: ctx.orgId, branchId: ctx.branchId, ...values }).returning())[0];
    await writeAudit(tx, ctx, {
      action: before ? 'attendance.update' : 'attendance.create',
      entityType: 'attendance',
      entityId: row.id,
      before: before ? { clockIn: before.clockIn, clockOut: before.clockOut } : undefined,
      after: { userId: row.userId, clockIn: row.clockIn, clockOut: row.clockOut },
    });
    return row;
  }).catch((e: unknown) => {
    if (isUniqueViolation(e, 'attendance_open_key'))
      throw new AppError('CONFLICT', 'This person already has an open shift; close it first');
    throw e;
  });
}

/** Removes a shift recorded by mistake. Kept in the audit log. A month already paid stays as it was paid. */
export async function removeShift(ctx: BranchContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    const before = await getShift(ctx, id, tx);
    await tx.delete(attendance).where(and(eq(attendance.orgId, ctx.orgId), eq(attendance.id, id)));
    await writeAudit(tx, ctx, {
      action: 'attendance.delete',
      entityType: 'attendance',
      entityId: id,
      before: { userId: before.userId, clockIn: before.clockIn, clockOut: before.clockOut },
    });
  });
}

// ── Pay ─────────────────────────────────────────────────────────────────────
export async function setPayRate(
  ctx: BranchContext,
  i: { userId: string; monthlyPaisa: number; workingDays: number },
): Promise<void> {
  await staffMember(ctx, i.userId);
  await withTx(async (tx) => {
    await tx
      .insert(payRates)
      .values({ orgId: ctx.orgId, branchId: ctx.branchId, ...i })
      .onConflictDoUpdate({
        target: [payRates.orgId, payRates.branchId, payRates.userId],
        set: { monthlyPaisa: i.monthlyPaisa, workingDays: i.workingDays, updatedAt: clock.now() },
      });
    await writeAudit(tx, ctx, { action: 'pay.rate', entityType: 'pay_rate', entityId: i.userId, after: i });
  });
}

/** Money given against salary before payday. */
export async function addAdvance(
  ctx: BranchContext,
  i: { userId: string; amountPaisa: number; givenOn: string; note?: string | null },
): Promise<AdvanceRow> {
  if (i.givenOn > today(ctx)) throw new AppError('VALIDATION', 'The date cannot be in the future');
  await staffMember(ctx, i.userId);
  return withTx(async (tx) => {
    const [row] = await tx
      .insert(payAdvances)
      .values({ orgId: ctx.orgId, branchId: ctx.branchId, ...i, note: i.note || null, actorId: actorId(ctx) })
      .returning();
    await writeAudit(tx, ctx, {
      action: 'pay.advance',
      entityType: 'pay_advance',
      entityId: row.id,
      after: { userId: row.userId, amountPaisa: row.amountPaisa, givenOn: row.givenOn },
    });
    return row;
  });
}

/** An advance entered by mistake; one already taken off a payslip cannot go. */
export async function removeAdvance(ctx: BranchContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    const row = one(
      await tx.select().from(payAdvances).where(and(branchRows(payAdvances, ctx), eq(payAdvances.id, id))).for('update'),
      'Advance not found',
    );
    if (row.payslipId) throw new AppError('CONFLICT', 'This advance was already taken off a salary');
    await tx.delete(payAdvances).where(and(eq(payAdvances.orgId, ctx.orgId), eq(payAdvances.id, id)));
    await writeAudit(tx, ctx, {
      action: 'pay.advance_delete',
      entityType: 'pay_advance',
      entityId: id,
      before: { userId: row.userId, amountPaisa: row.amountPaisa, givenOn: row.givenOn },
    });
  });
}

export interface PayLine {
  userId: string;
  name: string;
  roleKey: string;
  monthlyPaisa: number | null;
  workingDays: number;
  daysWorked: number;
  minutesWorked: number;
  /** Shifts still open or longer than a day's work: worth a look before paying. */
  openShifts: number;
  salaryPaisa: number;
  advancesPaisa: number;
  advances: { id: string; amountPaisa: number; givenOn: string; note: string | null }[];
  payslip: PayslipRow | null;
}

/**
 * A month's pay for everyone at the branch, worked out on the server from shifts, pay rates and advances. People
 * who were paid already show their payslip; the rest show what paying them now would give.
 */
export async function payroll(ctx: BranchContext, month: string, conn: Conn = db()): Promise<PayLine[]> {
  const { from, to } = monthDays(month);
  const [staff, rates, shifts, advances, slips] = await Promise.all([
    branchStaff(ctx, conn),
    conn.select().from(payRates).where(branchRows(payRates, ctx)),
    conn
      .select()
      .from(attendance)
      .where(and(branchRows(attendance, ctx), gte(attendance.workDate, from), lte(attendance.workDate, to))),
    conn
      .select()
      .from(payAdvances)
      .where(and(branchRows(payAdvances, ctx), lte(payAdvances.givenOn, to)))
      .orderBy(asc(payAdvances.givenOn)),
    conn.select().from(payslips).where(and(branchRows(payslips, ctx), eq(payslips.month, month))),
  ]);
  // Someone paid this month who has since left still shows, with their payslip.
  // Owners and admins are not on payroll unless someone gave them a salary.
  const people = new Map(
    staff
      .filter((p) => !NOT_STAFF.includes(p.roleKey) || rates.some((r) => r.userId === p.userId))
      .map((p) => [p.userId, p]),
  );
  for (const s of slips) if (!people.has(s.userId)) people.set(s.userId, { userId: s.userId, name: '', roleKey: '' });
  return [...people.values()]
    .map((p): PayLine => {
      const rate = rates.find((r) => r.userId === p.userId);
      const mine = shifts.filter((s) => s.userId === p.userId);
      const slip = slips.find((s) => s.userId === p.userId) ?? null;
      const own = advances.filter((a) => a.userId === p.userId && (slip ? a.payslipId === slip.id : !a.payslipId));
      const daysWorked = new Set(mine.map((s) => s.workDate)).size;
      const minutesWorked = mine.reduce((n, s) => n + (s.clockOut ? minutesBetween(s.clockIn, s.clockOut) : 0), 0);
      const workingDays = rate?.workingDays ?? 26;
      return {
        userId: p.userId,
        name: p.name,
        roleKey: p.roleKey,
        monthlyPaisa: rate?.monthlyPaisa ?? null,
        workingDays,
        daysWorked: slip?.daysWorked ?? daysWorked,
        minutesWorked: slip?.minutesWorked ?? minutesWorked,
        openShifts: mine.filter((s) => !s.clockOut || minutesBetween(s.clockIn, s.clockOut) > 14 * 60).length,
        salaryPaisa: slip?.salaryPaisa ?? (rate ? salaryForDays(rate.monthlyPaisa, workingDays, daysWorked) : 0),
        advancesPaisa: own.reduce((n, a) => n + a.amountPaisa, 0),
        advances: own.map((a) => ({ id: a.id, amountPaisa: a.amountPaisa, givenOn: a.givenOn, note: a.note })),
        payslip: slip,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Records a payday (called by the pay-salary pipeline, which also books the expense). Every amount except the
 * deduction and bonus the manager typed comes from `payroll`, never from the browser. Once per person per month.
 */
export async function recordPayslip(
  tx: Tx,
  ctx: BranchContext,
  line: PayLine,
  i: {
    month: string;
    deductionPaisa: number;
    bonusPaisa: number;
    payWay: SalaryPayWay;
    note?: string | null;
    expenseId: string | null;
  },
): Promise<PayslipRow> {
  const netPaisa = netPay({ ...line, deductionPaisa: i.deductionPaisa, bonusPaisa: i.bonusPaisa });
  const [row] = await tx
    .insert(payslips)
    .values({
      orgId: ctx.orgId,
      branchId: ctx.branchId,
      userId: line.userId,
      month: i.month,
      daysWorked: line.daysWorked,
      minutesWorked: line.minutesWorked,
      salaryPaisa: line.salaryPaisa,
      advancesPaisa: line.advancesPaisa,
      deductionPaisa: i.deductionPaisa,
      bonusPaisa: i.bonusPaisa,
      netPaisa,
      payWay: i.payWay,
      note: i.note || null,
      expenseId: i.expenseId,
      actorId: actorId(ctx),
    })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new AppError('CONFLICT', 'This person was already paid for this month');
  const ids = line.advances.map((a) => a.id);
  if (ids.length)
    await tx
      .update(payAdvances)
      .set({ payslipId: row.id })
      .where(and(eq(payAdvances.orgId, ctx.orgId), inArray(payAdvances.id, ids), isNull(payAdvances.payslipId)));
  await writeAudit(tx, ctx, {
    action: 'pay.salary',
    entityType: 'payslip',
    entityId: row.id,
    after: { userId: row.userId, month: row.month, netPaisa: row.netPaisa, salaryPaisa: row.salaryPaisa },
  });
  return row;
}

/** Today's date for paydays, from the branch's calendar. */
export const payday = today;

/** Hours worked per day in a period, for the overview and the morning summary. */
export async function labourMinutes(ctx: BranchContext, from: string, to: string, conn: Conn = db()): Promise<number> {
  const [r] = await conn.execute<{ m: string | null }>(sql`
    select sum(extract(epoch from (clock_out - clock_in)) / 60)::bigint as m from attendance
    where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and clock_out is not null
      and work_date between ${from}::date and ${to}::date`);
  return Number(r?.m ?? 0);
}
