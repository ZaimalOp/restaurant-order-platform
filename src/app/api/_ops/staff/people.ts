import { z } from 'zod';

import { AppError } from '@/core/errors';
import { staffId } from '@/core/tenant';
import { branchStaff } from '@/modules/identity';
import {
  addAdvance,
  clockBoard,
  clockIn,
  clockOut,
  clockWithPin,
  myShift,
  PAY_WAYS,
  payroll,
  removeAdvance,
  removeShift,
  saveShift,
  setPayRate,
  shiftsBetween,
} from '@/modules/people';
import { paySalary } from '@/pipeline/payroll';
import type { BranchContext } from '@/core/tenant';
import { branchOp } from '../../_lib/op';

const id = z.uuid();
const day = z.iso.date();
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const money = z.number().int().min(0).max(100_000_000);
const instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const note = z.string().trim().max(200).nullish();

const me = (ctx: BranchContext) => {
  const userId = staffId(ctx);
  if (!userId) throw new AppError('FORBIDDEN');
  return userId;
};

/** Attendance and payroll (D-77): clocking in and out, shifts, salaries, advances and paydays. */
export const peopleOps = {
  // ── Anyone at the branch ────────────────────────────────────────────────
  /** My open shift, if I am clocked in. */
  'clock.me': branchOp({
    kind: 'query',
    permission: null,
    input: z.object({}).optional(),
    run: async (ctx) => ({ shift: await myShift(ctx, me(ctx)) }),
  }),
  'clock.in': branchOp({
    kind: 'command',
    permission: null,
    input: z.object({}).optional(),
    run: async (ctx) => ({ shift: await clockIn(ctx, me(ctx), 'self') }),
  }),
  'clock.out': branchOp({
    kind: 'command',
    permission: null,
    input: z.object({}).optional(),
    run: async (ctx) => ({ shift: await clockOut(ctx, me(ctx), 'self') }),
  }),
  /** The shared clock-in screen: who works here and who is in. Names only. */
  'clock.board': branchOp({
    kind: 'query',
    permission: null,
    input: z.object({}).optional(),
    run: async (ctx) => ({ people: await clockBoard(ctx) }),
  }),
  /** Clock in or out on the shared screen with your own PIN. Five wrong PINs lock it for five minutes. */
  'clock.pin': branchOp({
    kind: 'command',
    permission: null,
    input: z.object({ userId: id, pin: z.string().regex(/^\d{4,6}$/) }),
    refs: { userId: 'user' },
    run: async (ctx, i) => {
      const r = await clockWithPin(ctx, i.userId, i.pin);
      return { state: r.state, at: r.state === 'in' ? r.shift.clockIn : r.shift.clockOut };
    },
  }),

  // ── Managers ────────────────────────────────────────────────────────────
  'people.shifts': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z
      .object({ from: day, to: day })
      .refine((r) => r.from <= r.to, 'From must be before to')
      .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 62 * 86_400_000, 'At most two months'),
    run: async (ctx, i) => {
      const [shifts, staff] = await Promise.all([shiftsBetween(ctx, i.from, i.to), branchStaff(ctx)]);
      return {
        shifts,
        staff: staff.filter((s) => s.roleKey !== 'kitchen_device').sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
  }),
  'people.saveShift': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id: id.optional(), userId: id, clockIn: instant, clockOut: instant.nullable(), note }),
    refs: { id: 'shift', userId: 'user' },
    run: async (ctx, i) => ({ id: (await saveShift(ctx, i)).id }),
  }),
  'people.removeShift': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id }),
    refs: { id: 'shift' },
    run: async (ctx, i) => (await removeShift(ctx, i.id), { ok: true }),
  }),
  'people.payroll': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({ month }),
    run: async (ctx, i) => ({ lines: await payroll(ctx, i.month) }),
  }),
  'people.setRate': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ userId: id, monthlyPaisa: money, workingDays: z.number().int().min(20).max(31) }),
    refs: { userId: 'user' },
    run: async (ctx, i) => (await setPayRate(ctx, i), { ok: true }),
  }),
  'people.advance': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ userId: id, amountPaisa: money.min(100), givenOn: day, note }),
    refs: { userId: 'user' },
    run: async (ctx, i) => ({ id: (await addAdvance(ctx, i)).id }),
  }),
  'people.removeAdvance': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id }),
    refs: { id: 'advance' },
    run: async (ctx, i) => (await removeAdvance(ctx, i.id), { ok: true }),
  }),
  /** Payday: the payslip and the Salaries expense, once per person per month. */
  'people.pay': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      userId: id,
      month,
      deductionPaisa: money.default(0),
      bonusPaisa: money.default(0),
      payWay: z.enum(PAY_WAYS),
      note,
    }),
    refs: { userId: 'user' },
    run: async (ctx, i) => {
      const slip = await paySalary(ctx, i);
      return { id: slip.id, netPaisa: slip.netPaisa };
    },
  }),
};
