import { CURRENCIES, type CurrencyCode } from '@/core/money';
import type { MenuSnapshot, SnapItem } from '@/modules/menu/client';
import { fromPrice } from '@/modules/menu/client';

/** Tier 0: quick chips. Deterministic filters over the snapshot; free, instant, always available (§13.3). Safe in the browser. */
export const CHIPS = ['spicy', 'vegetarian', 'chef_picks', 'budget', 'drinks', 'new'] as const;
export type Chip = (typeof CHIPS)[number];

const DRINK = /chai|coffee|drink|beverage|juice|shake|lassi|soda|smoothie|tea|مشروب|چائے|کافی|شیک|جوس/i;

/** What "something cheap" means on a menu: Rs 1,000, £10, A$20, AED 50. */
export const budgetLimit = (currency: CurrencyCode): number => CURRENCIES[currency].step * 10;

export function chipItems(menu: MenuSnapshot, chip: Chip, currency: CurrencyCode, soldOut: ReadonlySet<string> = new Set(), limit = 8): SnapItem[] {
  const drinkCats = new Set(menu.categories.filter((c) => DRINK.test(`${c.nameEn} ${c.nameUr ?? ''}`)).map((c) => c.id));
  const match: Record<Chip, (i: SnapItem) => boolean> = {
    spicy: (i) => (i.spice ?? 0) >= 2,
    vegetarian: (i) => i.veg === true,
    chef_picks: (i) => i.tags.some((t) => t === 'chef_pick' || t === 'signature' || t === 'bestseller'),
    budget: (i) => fromPrice(i).paisa <= budgetLimit(currency),
    drinks: (i) => drinkCats.has(i.categoryId),
    new: (i) => i.tags.includes('new'),
  };
  const rank = (i: SnapItem) => (i.tags.includes('chef_pick') ? 3 : 0) + (i.tags.includes('signature') ? 2 : 0) + (i.tags.includes('bestseller') ? 2 : 0);
  return menu.items
    .filter((i) => !soldOut.has(i.id) && match[chip](i))
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, limit);
}

export function availableChips(menu: MenuSnapshot, currency: CurrencyCode, soldOut: ReadonlySet<string> = new Set()): Chip[] {
  return CHIPS.filter((c) => chipItems(menu, c, currency, soldOut, 1).length > 0);
}
