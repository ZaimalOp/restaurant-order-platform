import { z } from 'zod';

import { AppError } from '@/core/errors';
import type { BranchContext } from '@/core/tenant';
import { getConfig } from '@/modules/config';
import { CHECK_SLOTS, checklists, doCheck, logTemperature, safetyRecord, safetyToday, saveChecklist, saveUnit, UNIT_KINDS } from '@/modules/safety';
import { branchOp } from '../../_lib/op';

const id = z.uuid();
const day = z.iso.date();
const slot = z.enum(CHECK_SLOTS);

/** Food safety is switched on per branch in Settings (D-78). */
async function on(ctx: BranchContext) {
  if (!(await getConfig(ctx)).config.foodSafety.enabled) throw new AppError('MODULE_DISABLED');
}

/** Opening and closing checklists and temperature logs (D-78). Kitchen staff fill them in; managers set them up. */
export const safetyOps = {
  'safety.today': branchOp({
    kind: 'query',
    permission: 'kitchen.update',
    input: z.object({}).optional(),
    run: async (ctx) => {
      const enabled = (await getConfig(ctx)).config.foodSafety.enabled;
      if (!enabled) return { enabled, checklists: [], record: null };
      const [lists, record] = await Promise.all([checklists(ctx), safetyToday(ctx)]);
      return { enabled, checklists: lists.map((l) => ({ slot: l.slot, items: l.items })), record };
    },
  }),
  'safety.check': branchOp({
    kind: 'command',
    permission: 'kitchen.update',
    input: z.object({
      slot,
      results: z.array(z.object({ key: z.string().max(40), ok: z.boolean(), note: z.string().trim().max(200).nullish() })).max(60),
    }),
    run: async (ctx, i) => (await on(ctx), { id: (await doCheck(ctx, i)).id }),
  }),
  'safety.temperature': branchOp({
    kind: 'command',
    permission: 'kitchen.update',
    input: z.object({ unitId: id, tenths: z.number().int().min(-500).max(1500), note: z.string().trim().max(200).nullish() }),
    refs: { unitId: 'safetyUnit' },
    run: async (ctx, i) => {
      await on(ctx);
      const r = await logTemperature(ctx, i);
      return { id: r.id, ok: r.ok };
    },
  }),
  'safety.record': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z
      .object({ from: day, to: day })
      .refine((r) => r.from <= r.to, 'From must be before to')
      .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 93 * 86_400_000, 'At most three months'),
    run: (ctx, i) => safetyRecord(ctx, i.from, i.to),
  }),
  'safety.saveChecklist': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      slot,
      items: z
        .array(z.object({ key: z.string().regex(/^[a-z0-9-]{1,40}$/), en: z.string().trim().min(2).max(160), ur: z.string().trim().max(160) }))
        .min(1)
        .max(40),
    }),
    run: async (ctx, i) => (await saveChecklist(ctx, i.slot, i.items), { ok: true }),
  }),
  'safety.saveUnit': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id: id.optional(), name: z.string().trim().min(1).max(60), kind: z.enum(UNIT_KINDS), active: z.boolean() }),
    refs: { id: 'safetyUnit' },
    run: async (ctx, i) => ({ id: (await saveUnit(ctx, i)).id }),
  }),
};
