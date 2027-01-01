import 'server-only';

import type { BranchContext } from '@/core/tenant';
import { currentMenu } from '@/modules/menu';
import { coachDishes } from './engineering';
import { insights } from './insights';

/** The menu coach for a period (D-75): advice per sold dish, at today's published prices. */
export async function menuCoach(ctx: BranchContext, fromDate: string, toDate: string) {
  const [ins, menu] = await Promise.all([insights(ctx, fromDate, toDate), currentMenu(ctx)]);
  const items = new Map((menu?.snapshot.items ?? []).map((i) => [i.id, i]));
  const days = Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000) + 1;
  const sold = ins.dishes.filter((d) => items.has(d.id));
  const advice = coachDishes(
    sold.map((d) => ({
      id: d.id,
      quantity: d.quantity,
      revenuePaisa: d.revenuePaisa,
      costPaisa: d.costPaisa,
      pricePaisa: items.get(d.id)!.pricePaisa,
      hasSizes: items.get(d.id)!.variants.length > 0,
    })),
    days,
    ctx.org.currency,
  );
  const names = new Map(sold.map((d) => [d.id, { name: d.name, nameUr: d.nameUr, quantity: d.quantity }]));
  return { days, advice: advice.map((a) => ({ ...a, ...names.get(a.id)! })) };
}
