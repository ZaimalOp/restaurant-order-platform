import type { MenuSnapshot, SnapItem } from '@/modules/menu/client';
import { fromPrice } from '@/modules/menu/client';

/** Tier 0: quick chips. Deterministic filters over the snapshot; free, instant, always available (§13.3). Safe in the browser. */
export const CHIPS = ['spicy', 'vegetarian', 'chef_picks', 'under_1000', 'drinks', 'new'] as const;
export type Chip = (typeof CHIPS)[number];

const DRINK = /chai|coffee|drink|beverage|juice|shake|lassi|soda|smoothie|tea|مشروب|چائے|کافی|شیک|جوس/i;

export function chipItems(menu: MenuSnapshot, chip: Chip, soldOut: ReadonlySet<string> = new Set(), limit = 8): SnapItem[] {
  const drinkCats = new Set(menu.categories.filter((c) => DRINK.test(`${c.nameEn} ${c.nameUr ?? ''}`)).map((c) => c.id));
  const match: Record<Chip, (i: SnapItem) => boolean> = {
    spicy: (i) => (i.spice ?? 0) >= 2,
    vegetarian: (i) => i.veg === true,
    chef_picks: (i) => i.tags.some((t) => t === 'chef_pick' || t === 'signature' || t === 'bestseller'),
    under_1000: (i) => fromPrice(i).paisa <= 100_000,
    drinks: (i) => drinkCats.has(i.categoryId),
    new: (i) => i.tags.includes('new'),
  };
  const rank = (i: SnapItem) => (i.tags.includes('chef_pick') ? 3 : 0) + (i.tags.includes('signature') ? 2 : 0) + (i.tags.includes('bestseller') ? 2 : 0);
  return menu.items
    .filter((i) => !soldOut.has(i.id) && match[chip](i))
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, limit);
}

export function availableChips(menu: MenuSnapshot, soldOut: ReadonlySet<string> = new Set()): Chip[] {
  return CHIPS.filter((c) => chipItems(menu, c, soldOut, 1).length > 0);
}
