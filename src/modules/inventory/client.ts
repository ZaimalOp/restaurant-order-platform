/** Stock and recipe costing (D-62). Safe in the browser. */
export const STOCK_UNIT_KEYS = ['g', 'ml', 'pc'] as const;
export type StockUnit = (typeof STOCK_UNIT_KEYS)[number];

/** Cost of `quantity` base units at `costPer1000Paisa` per 1,000 units, rounded to the paisa. */
export const costOf = (quantity: number, costPer1000Paisa: number): number => Math.round((quantity * costPer1000Paisa) / 1000);

/** Which recipe lines apply to a dish in a given size: size-specific lines replace the general line for the same ingredient. */
export function linesFor<L extends { variantId: string | null; stockItemId: string; quantity: number }>(lines: L[], variantId: string | null): L[] {
  const specific = variantId ? lines.filter((l) => l.variantId === variantId) : [];
  const covered = new Set(specific.map((l) => l.stockItemId));
  return [...specific, ...lines.filter((l) => l.variantId === null && !covered.has(l.stockItemId))];
}

/** Food cost as basis points of the selling price; null when the price is zero. */
export const foodCostBps = (costPaisa: number, pricePaisa: number): number | null => (pricePaisa > 0 ? Math.round((costPaisa * 10_000) / pricePaisa) : null);

/** New average cost after receiving stock: what is on hand keeps its cost, the delivery adds its own. */
export function averageCost(onHand: number, costPer1000: number, received: number, paidPaisa: number): number {
  const have = Math.max(0, onHand);
  const total = have + received;
  if (total <= 0) return costPer1000;
  return Math.round((have * costPer1000 + paidPaisa * 1000) / total);
}
