import { describe, expect, it } from 'vitest';

import { coachDishes } from '@/modules/analytics/engineering';

const dish = (id: string, quantity: number, pricePaisa: number, costPaisa: number | null, hasSizes = false) => ({
  id,
  quantity,
  revenuePaisa: quantity * pricePaisa,
  costPaisa,
  pricePaisa,
  hasSizes,
});

describe('menu coach (D-75)', () => {
  it('raises a costly dish towards 30% food cost, at most 15% at once, in whole Rs 10, with what it adds a month', () => {
    const [a] = coachDishes([dish('karahi', 60, 100_000, 45_000), dish('chai', 60, 30_000, 6_000)], 30, 'PKR').filter(
      (x) => x.id === 'karahi',
    );
    // Ideal 45,000 / 0.30 = 150,000, capped at 115,000 (+15 %).
    expect(a).toMatchObject({
      kind: 'raise_price',
      foodCostBps: 4500,
      suggestedPaisa: 115_000,
      monthlyGainPaisa: 60 * 15_000,
    });
  });

  it('a small overshoot still moves by at least Rs 10, and rounds up to whole Rs 10', () => {
    const [a] = coachDishes([dish('fries', 50, 39_000, 14_000)], 30, 'PKR');
    // Ideal 14,000 / 0.30 = 46,667 → 47,000; cap 39,000 × 1.15 = 44,850 → 44,000.
    expect(a).toMatchObject({ kind: 'raise_price', suggestedPaisa: 44_000 });
  });

  it('promotes puzzles, reworks dogs, keeps stars, asks for recipes, and leaves dishes with sizes alone', () => {
    const out = coachDishes(
      [
        dish('star', 100, 100_000, 25_000),
        dish('puzzle', 10, 150_000, 30_000),
        dish('dog', 5, 40_000, 12_000),
        dish('norecipe', 50, 50_000, null),
        dish('sizes', 50, 50_000, 25_000, true),
      ],
      30,
      'PKR',
    );
    const by = new Map(out.map((x) => [x.id, x.kind]));
    expect(by.get('star')).toBe('keep');
    expect(by.get('puzzle')).toBe('promote');
    expect(by.get('dog')).toBe('rework');
    expect(by.get('norecipe')).toBe('add_recipe');
    expect(by.get('sizes')).not.toBe('raise_price');
  });
});

describe('menu coach: favourites (D-75)', () => {
  it('a popular dish that earns little per plate gets a small rise of 5%, at least Rs 10', () => {
    const out = coachDishes([dish('star', 100, 100_000, 25_000), dish('chai', 200, 24_000, 5_000)], 30, 'PKR');
    expect(out.find((x) => x.id === 'chai')).toMatchObject({
      kind: 'nudge',
      suggestedPaisa: 25_000,
      monthlyGainPaisa: 200 * 1_000,
    });
  });
});
