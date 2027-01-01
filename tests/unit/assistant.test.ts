import { describe, expect, it } from 'vitest';

import { detectScript, type Grounding } from '@/modules/ai/domain/grounding';
import { mockAnswer } from '@/modules/ai/providers/mock';
import type { SnapItem } from '@/modules/menu/client';

const item = (id: string, nameEn: string, rupees: number, more: Partial<SnapItem> = {}): SnapItem => ({
  id,
  categoryId: 'c1',
  nameEn,
  nameUr: null,
  descriptionEn: null,
  descriptionUr: null,
  pricePaisa: rupees * 100,
  image: null,
  spice: null,
  veg: null,
  containsEn: null,
  containsUr: null,
  tags: [],
  aliases: [],
  prepMinutes: null,
  stationId: 's',
  variants: [],
  groups: [],
  ...more,
});

const g = (soldOut: string[] = []): Grounding =>
  ({
    menu: {
      v: 1,
      categories: [
        { id: 'c1', nameEn: 'Mains', nameUr: null, schedule: null },
        { id: 'c2', nameEn: 'Pasta', nameUr: null, schedule: null },
      ],
      items: [
        item('zinger', 'Zinger Burger', 890, { spice: 2, descriptionEn: 'Crispy chicken thigh' }),
        item('biryani', 'Chicken Biryani', 850, { spice: 2 }),
        item('alfredo', 'Chicken Alfredo', 1290, { categoryId: 'c2' }),
        item('karahi', 'Chicken Karahi', 1650, { spice: 3, variants: [{ id: 'h', nameEn: 'Half', nameUr: null, pricePaisa: 165_000, isDefault: true }] }),
        item('daal', 'Daal Makhni', 690, { veg: true, spice: 1 }),
      ],
    },
    soldOut: new Set(soldOut),
    faq: [],
    allowCart: true,
    currency: 'PKR',
  }) as unknown as Grounding;

const shown = (r: ReturnType<typeof mockAnswer>) => (r.toolCalls.find((c) => c.name === 'show_items')?.input as { itemIds: string[] } | undefined)?.itemIds ?? [];

describe('assistant without an AI key', () => {
  it('keeps every wish in one sentence: food, spice and price', () => {
    expect(shown(mockAnswer(g(), 'kuch spicy dikhao 900 tak, chicken'))).toEqual(['zinger', 'biryani']);
    expect(shown(mockAnswer(g(), 'spicy chicken under 900'))).toEqual(['zinger', 'biryani']);
    expect(shown(mockAnswer(g(), '900 تک چکن'))).toEqual(['zinger', 'biryani']);
  });

  it('never shows sold-out items or anything above the limit', () => {
    expect(shown(mockAnswer(g(['zinger']), 'chicken under Rs 900'))).toEqual(['biryani']);
    expect(shown(mockAnswer(g(), 'veg under 1000'))).toEqual(['daal']);
  });

  it('offers a waiter when nothing fits', () => {
    const r = mockAnswer(g(), 'pasta under 300');
    expect(shown(r)).toEqual([]);
    expect(r.toolCalls.map((c) => c.name)).toEqual(['request_staff']);
  });

  it('answers in the script the guest typed', () => {
    expect(detectScript('kuch spicy dikhao 900 tak, chicken')).toBe('roman');
    expect(detectScript('something spicy under 900')).toBe('en');
    expect(detectScript('مرچ والا دکھائیں')).toBe('ur');
  });
});
