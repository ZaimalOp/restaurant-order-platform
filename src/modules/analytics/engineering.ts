import { CURRENCIES, type CurrencyCode } from '@/core/money';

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
    return {
      id: d.id,
      class: popular ? (profitable ? 'star' : 'plowhorse') : profitable ? 'puzzle' : 'dog',
      marginPaisa: margin,
      costKnown: d.costPaisa !== null,
    };
  });
}

export type AdviceKind = 'raise_price' | 'nudge' | 'promote' | 'rework' | 'add_recipe' | 'keep';
export interface Advice {
  id: string;
  kind: AdviceKind;
  class: DishClass;
  pricePaisa: number;
  costPaisa: number | null;
  /** Food cost as basis points of the price, when the recipe is known. */
  foodCostBps: number | null;
  suggestedPaisa: number | null;
  /** At the period's sales, scaled to 30 days: what the suggested price adds. */
  monthlyGainPaisa: number | null;
}

/** Food cost a dish should aim for, and above which it needs a look (basis points). */
export const TARGET_FOOD_COST_BPS = 3000;
export const HIGH_FOOD_COST_BPS = 3500;

/**
 * The menu coach (D-75): one piece of advice per sold dish, from the matrix and the recipe cost. A price rise aims
 * at a 30 % food cost, but never more than 15 % at once (guests notice), rounded up to whole Rs 10 (10p, 20 cents, half a dirham: a tenth of a small note). Dishes with sizes
 * are left to the owner (each size has its own price). Pure, safe in the browser and unit-tested.
 */
export function coachDishes(dishes: (DishSales & { pricePaisa: number; hasSizes: boolean })[], days: number, currency: CurrencyCode): Advice[] {
  const step = CURRENCIES[currency].step / 10;
  const verdicts = new Map(classifyDishes(dishes).map((v) => [v.id, v]));
  return dishes
    .filter((d) => verdicts.has(d.id))
    .map((d): Advice => {
      const v = verdicts.get(d.id)!;
      const foodCostBps =
        d.costPaisa !== null && d.pricePaisa > 0 ? Math.round((d.costPaisa * 10_000) / d.pricePaisa) : null;
      const base = {
        id: d.id,
        class: v.class,
        pricePaisa: d.pricePaisa,
        costPaisa: d.costPaisa,
        foodCostBps,
        suggestedPaisa: null,
        monthlyGainPaisa: null,
      };
      if (d.costPaisa === null) return { ...base, kind: 'add_recipe' };
      if (foodCostBps !== null && foodCostBps > HIGH_FOOD_COST_BPS && !d.hasSizes) {
        const ideal = Math.ceil((d.costPaisa * 10_000) / TARGET_FOOD_COST_BPS / step) * step;
        const capped = Math.floor((d.pricePaisa * 115) / 100 / step) * step; // integer maths: 1.15 is not exact in floats
        const suggested = Math.max(d.pricePaisa + step, Math.min(ideal, capped));
        return {
          ...base,
          kind: 'raise_price',
          suggestedPaisa: suggested,
          monthlyGainPaisa: Math.round(((suggested - d.pricePaisa) * d.quantity * 30) / Math.max(1, days)),
        };
      }
      // Popular but earns little per plate: a small rise on a favourite is rarely noticed (+5 %, at least Rs 10).
      if (v.class === 'plowhorse' && !d.hasSizes) {
        const suggested = Math.max(d.pricePaisa + step, Math.round((d.pricePaisa * 105) / 100 / step) * step);
        return {
          ...base,
          kind: 'nudge',
          suggestedPaisa: suggested,
          monthlyGainPaisa: Math.round(((suggested - d.pricePaisa) * d.quantity * 30) / Math.max(1, days)),
        };
      }
      if (v.class === 'puzzle') return { ...base, kind: 'promote' };
      if (v.class === 'dog') return { ...base, kind: 'rework' };
      return { ...base, kind: 'keep' };
    })
    .sort((a, b) => (b.monthlyGainPaisa ?? 0) - (a.monthlyGainPaisa ?? 0));
}
