import 'server-only';
import { sql } from 'drizzle-orm';

import { db, type Conn } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDate, clock } from '@/core/time';

const num = (v: unknown) => Number(v ?? 0) || 0;

export interface PricePoint {
  on: string;
  supplierId: string | null;
  supplier: string | null;
  /** Paisa per kg, per litre or per 1,000 pieces, like the stock item's own cost. */
  per1000Paisa: number;
}

/**
 * What each ingredient has cost on supplier bills (D-74): every delivery's price per kg / litre / 1,000 pieces,
 * the change on the delivery before, and the cheapest supplier in the period. Voided bills are left out.
 */
export async function priceHistory(ctx: BranchContext, days = 90, conn: Conn = db()) {
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const rows = await conn.execute<{
    item: string;
    name_en: string;
    name_ur: string | null;
    unit: string;
    on: string;
    supplier_id: string | null;
    supplier: string | null;
    per: string;
  }>(sql`
    select m.stock_item_id as item, i.name_en, i.name_ur, i.unit, p.purchased_on::text as on, p.supplier_id, s.name as supplier,
      round(sum(m.cost_paisa)::numeric * 1000 / nullif(sum(m.quantity), 0)) as per
    from stock_moves m
    join stock_purchases p on p.org_id = m.org_id and p.id = m.purchase_id
    join stock_items i on i.org_id = m.org_id and i.id = m.stock_item_id
    left join suppliers s on s.org_id = p.org_id and s.id = p.supplier_id
    where m.org_id = ${ctx.orgId} and m.branch_id = ${ctx.branchId} and m.kind = 'receive' and m.quantity > 0
      and p.voided_at is null and p.purchased_on >= ${addDays(today, -days)}::date
    group by m.stock_item_id, i.name_en, i.name_ur, i.unit, p.id, p.purchased_on, p.supplier_id, s.name, p.created_at
    order by i.name_en, p.purchased_on, p.created_at`);
  const byItem = new Map<
    string,
    { id: string; nameEn: string; nameUr: string | null; unit: string; points: PricePoint[] }
  >();
  for (const r of rows) {
    const it = byItem.get(r.item) ?? { id: r.item, nameEn: r.name_en, nameUr: r.name_ur, unit: r.unit, points: [] };
    if (r.per !== null)
      it.points.push({ on: r.on, supplierId: r.supplier_id, supplier: r.supplier, per1000Paisa: num(r.per) });
    byItem.set(r.item, it);
  }
  return [...byItem.values()]
    .filter((x) => x.points.length)
    .map((x) => {
      const last = x.points[x.points.length - 1];
      const prev = x.points.length > 1 ? x.points[x.points.length - 2] : null;
      // Cheapest: each supplier's average in the period.
      const bySupplier = new Map<string, { name: string | null; total: number; n: number }>();
      for (const p of x.points) {
        const k = p.supplierId ?? '';
        const s = bySupplier.get(k) ?? { name: p.supplier, total: 0, n: 0 };
        s.total += p.per1000Paisa;
        s.n++;
        bySupplier.set(k, s);
      }
      const ranked = [...bySupplier]
        .map(([id, s]) => ({
          supplierId: id || null,
          supplier: s.name,
          averagePaisa: Math.round(s.total / s.n),
          bills: s.n,
        }))
        .sort((a, b) => a.averagePaisa - b.averagePaisa);
      return {
        ...x,
        last,
        prev,
        changeBps:
          prev && prev.per1000Paisa > 0
            ? Math.round(((last.per1000Paisa - prev.per1000Paisa) * 10_000) / prev.per1000Paisa)
            : null,
        lowPaisa: Math.min(...x.points.map((p) => p.per1000Paisa)),
        highPaisa: Math.max(...x.points.map((p) => p.per1000Paisa)),
        suppliers: ranked,
      };
    })
    .sort((a, b) => (b.changeBps ?? -1e9) - (a.changeBps ?? -1e9));
}
export type PriceHistory = Awaited<ReturnType<typeof priceHistory>>;

/** Ingredients whose latest delivery in a period cost 10 % or more than the one before (for "things to check"). */
export async function priceRises(ctx: BranchContext, fromDate: string, toDate: string, conn: Conn = db()) {
  const list = await priceHistory(ctx, 120, conn);
  return list.filter(
    (x) => x.changeBps !== null && x.changeBps >= 1000 && x.last.on >= fromDate && x.last.on <= toDate,
  );
}
