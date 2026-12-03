import { z } from 'zod';

import { forgetSignup, listSignups } from '@/modules/loyalty';
import { redeemOfferCode } from '@/pipeline/billing';
import { branchOp } from '../../_lib/op';

const id = z.uuid();

/** A CSV cell: quoted, with formula characters neutralised so a spreadsheet never runs it. */
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Sign-up offers and the guests who signed up (D-79). */
export const guestOps = {
  /** The cashier takes a guest's sign-up code off this bill. */
  'offers.redeem': branchOp({
    kind: 'command',
    permission: 'bill.discount',
    module: 'billing',
    input: z.object({ billId: id, code: z.string().trim().min(8).max(20) }),
    refs: { billId: 'bill' },
    run: async (ctx, i) => {
      const r = await redeemOfferCode(ctx, i.billId, i.code);
      return { name: r.name, titleEn: r.titleEn, titleUr: r.titleUr };
    },
  }),
  /** Everyone who signed up, for follow-ups. Contact details: owners and managers only. */
  'offers.list': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({}).optional(),
    run: async (ctx) => ({
      guests: (await listSignups(ctx)).map(({ deviceHash: _d, ...g }) => g),
    }),
  }),
  'offers.export': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({}).optional(),
    run: async (ctx) => {
      const rows = await listSignups(ctx, 20_000);
      const head = ['Name', 'Mobile', 'Email', 'Birthday', 'Signed up', 'Code', 'Valid from', 'Valid to', 'Used on'];
      const lines = rows
        .filter((r) => !r.phone.startsWith('removed:'))
        .map((r) =>
          [r.name, r.phone, r.email, r.birthday, r.createdAt.toISOString().slice(0, 10), r.code, r.validFrom, r.validTo, r.redeemedAt?.toISOString().slice(0, 10) ?? '']
            .map(cell)
            .join(','),
        );
      return { csv: [head.map(cell).join(','), ...lines].join('\r\n') };
    },
  }),
  /** A guest asked to be removed: their details are wiped. */
  'offers.forget': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id }),
    refs: { id: 'signup' },
    run: async (ctx, i) => (await forgetSignup(ctx, i.id), { ok: true }),
  }),
};
