/** Stock and recipe costing (D-62). Safe in the browser. */
export const STOCK_UNIT_KEYS = ['g', 'ml', 'pc'] as const;
export type StockUnit = (typeof STOCK_UNIT_KEYS)[number];
export const WASTE_REASON_KEYS = ['expired', 'spoiled', 'damaged', 'overcooked', 'staff_meal', 'other'] as const;
export type WasteReason = (typeof WASTE_REASON_KEYS)[number];

/** What to buy to get back to the "order up to" level; nothing when there is no level or enough is on hand. */
export const toReorder = (onHand: number, parLevel: number, lowAt: number): number => {
  const target = parLevel > 0 ? parLevel : lowAt > 0 ? lowAt * 2 : 0;
  return target > onHand ? target - Math.max(0, onHand) : 0;
};

/** A supplier's running balance: bills add what was not paid on the spot, payments take it off (D-68). */
export function runningBalance<E extends { owedPaisa: number }>(entries: E[]): (E & { balancePaisa: number })[] {
  let balance = 0;
  return entries.map((e) => ({ ...e, balancePaisa: (balance += e.owedPaisa) }));
}

/** Cost of `quantity` base units at `costPer1000Paisa` per 1,000 units, rounded to the paisa. */
export const costOf = (quantity: number, costPer1000Paisa: number): number =>
  Math.round((quantity * costPer1000Paisa) / 1000);

/** Which recipe lines apply to a dish in a given size: size-specific lines replace the general line for the same ingredient. */
export function linesFor<L extends { variantId: string | null; stockItemId: string; quantity: number }>(
  lines: L[],
  variantId: string | null,
): L[] {
  const specific = variantId ? lines.filter((l) => l.variantId === variantId) : [];
  const covered = new Set(specific.map((l) => l.stockItemId));
  return [...specific, ...lines.filter((l) => l.variantId === null && !covered.has(l.stockItemId))];
}

/** Food cost as basis points of the selling price; null when the price is zero. */
export const foodCostBps = (costPaisa: number, pricePaisa: number): number | null =>
  pricePaisa > 0 ? Math.round((costPaisa * 10_000) / pricePaisa) : null;

/** New average cost after receiving stock: what is on hand keeps its cost, the delivery adds its own. */
export function averageCost(onHand: number, costPer1000: number, received: number, paidPaisa: number): number {
  const have = Math.max(0, onHand);
  const total = have + received;
  if (total <= 0) return costPer1000;
  return Math.round((have * costPer1000 + paidPaisa * 1000) / total);
}
