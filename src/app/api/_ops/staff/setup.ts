import { z } from 'zod';

import { can } from '@/core/auth/authorize';
import { clock } from '@/core/time';
import { getConfig, getDesign, listTaxProfiles } from '@/modules/config';
import { activeTokens, listTables } from '@/modules/floor';
import { listStaff } from '@/modules/identity';
import { currentMenu } from '@/modules/menu';
import { branchHasOrders } from '@/modules/ordering';
import { findOrg } from '@/modules/platform';
import { goLive } from '@/pipeline/setup';
import { branchOp } from '../../_lib/op';

const none = z.object({}).optional();

/**
 * Getting started (D-70): what a new restaurant still has to do before guests order, worked out from its own data
 * so the list is right however the owner got there. Optional steps never block Go live.
 */
export const setupOps = {
  'setup.status': branchOp({
    kind: 'query',
    permission: 'menu.edit',
    input: none,
    run: async (ctx) => {
      const [{ config }, design, menu, tables, tokens, staff, taxes, ordered, org] = await Promise.all([
        getConfig(ctx),
        getDesign(ctx),
        currentMenu(ctx),
        listTables(ctx),
        activeTokens(ctx),
        listStaff(ctx),
        listTaxProfiles(ctx),
        branchHasOrders(ctx),
        findOrg(ctx.orgId),
      ]);
      const dineIn = tables.filter((t) => t.kind === 'dine_in');
      const first = dineIn[0];
      const token = first ? tokens.find((x) => x.tableId === first.id)?.token : undefined;
      const items = menu?.snapshot.items.length ?? 0;
      const steps = [
        // A style of its own, or at least its logo (D-92).
        { key: 'look', done: design.style !== null || Boolean(org?.logoPath), required: false, count: 0 },
        { key: 'menu', done: items > 0, required: true, count: items },
        { key: 'tables', done: dineIn.length > 0, required: true, count: dineIn.length },
        {
          key: 'taxes',
          done: Boolean(config.billing.taxProfileId) || taxes.length > 0,
          required: false,
          count: taxes.length,
        },
        {
          key: 'payments',
          done: config.payments.methods.some((m) => m.type === 'static_qr' || m.type === 'provider'),
          required: false,
          count: config.payments.methods.length,
        },
        { key: 'team', done: staff.length > 1, required: false, count: staff.length },
        // Guests (and a test from the owner's phone) can only order once the branch is live; QR codes not yet on the
        // tables keep it private until then.
        { key: 'live', done: config.ordering.qrOrderingEnabled && config.guestApp.enabled, required: true, count: 0 },
        { key: 'test', done: ordered, required: true, count: ordered ? 1 : 0 },
      ] as const;
      return {
        org: {
          name: org?.name ?? '',
          slug: org?.slug ?? '',
          status: org?.status ?? 'trial',
          trialEndsAt: org?.trialEndsAt?.toISOString() ?? null,
          daysLeft: org?.trialEndsAt
            ? Math.max(0, Math.ceil((org.trialEndsAt.getTime() - clock.now().getTime()) / 86_400_000))
            : null,
        },
        steps,
        canDesign: can(ctx, 'org.settings.edit'),
        testLink: token ? `/t/${token}` : null,
        testTable: first?.label ?? null,
        ready: items > 0 && dineIn.length > 0,
      };
    },
  }),
  /** The owner opens the restaurant to guests: the same check as the founder's Go live (a published menu). */
  'setup.goLive': branchOp({
    kind: 'command',
    permission: 'settings.workflow.edit',
    input: none,
    run: (ctx) => goLive(ctx),
  }),
};
