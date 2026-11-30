/**
 * Menu engineering (D-63), the classic matrix: how often a dish sells against how much it earns per plate.
 * Pure, safe in the browser and unit-tested.
 */
export type DishClass = 'star' | 'plowhorse' | 'puzzle' | 'dog';

export interface DishSales {
  id: string;
  quantity: number;
  revenuePaisa: number;
  /** Cost of one portion from its recipe; null when there is no recipe. */
  costPaisa: number | null;
}

export interface DishVerdict {
  id: string;
  class: DishClass;
  /** What one plate earns after ingredients (the price when there is no recipe). */
  marginPaisa: number;
  costKnown: boolean;
}

/**
 * Popular: sells at least 70 % of an equal share. Profitable: earns at least the sales-weighted average
 * margin. Star: both. Plowhorse: popular, earns little. Puzzle: earns well, sells little. Dog: neither.
 */
export function classifyDishes(dishes: DishSales[]): DishVerdict[] {
  const sold = dishes.filter((d) => d.quantity > 0);
  if (!sold.length) return [];
  const totalQty = sold.reduce((s, d) => s + d.quantity, 0);
  const popularAt = 0.7 * (totalQty / sold.length);
  const margins = sold.map((d) => ({ d, margin: Math.round(d.revenuePaisa / d.quantity) - (d.costPaisa ?? 0) }));
  const averageMargin = margins.reduce((s, x) => s + x.margin * x.d.quantity, 0) / totalQty;
  return margins.map(({ d, margin }) => {
    const popular = d.quantity >= popularAt;
    const profitable = margin >= averageMargin;
    return { id: d.id, class: popular ? (profitable ? 'star' : 'plowhorse') : profitable ? 'puzzle' : 'dog', marginPaisa: margin, costKnown: d.costPaisa !== null };
  });
}
