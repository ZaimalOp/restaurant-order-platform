import { describe, expect, it } from 'vitest';

import { earnedFor, rewardCost } from '@/modules/loyalty/client';
import { minutesBetween, monthDays, netPay, salaryForDays } from '@/modules/people/client';

describe('salary maths (D-77)', () => {
  it('pays the days worked, never more than the month', () => {
    expect(salaryForDays(3_900_000, 26, 26)).toBe(3_900_000);
    expect(salaryForDays(3_900_000, 26, 30)).toBe(3_900_000);
    expect(salaryForDays(3_900_000, 26, 13)).toBe(1_950_000);
    expect(salaryForDays(3_900_000, 26, 0)).toBe(0);
    expect(salaryForDays(1_000_000, 26, 1)).toBe(38_462); // rounded to the paisa
  });
  it('net is salary − deduction + bonus − advances', () => {
    expect(netPay({ salaryPaisa: 100, deductionPaisa: 10, bonusPaisa: 5, advancesPaisa: 50 })).toBe(45);
  });
  it('months and minutes', () => {
    expect(monthDays('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(minutesBetween('2026-11-10T04:00:00Z', '2026-11-10T12:30:00Z')).toBe(510);
    expect(minutesBetween('2026-11-10T12:30:00Z', '2026-11-10T04:00:00Z')).toBe(0);
  });
});

describe('loyalty points (D-79)', () => {
  const stamps = { stampsForReward: 8, minBillPaisa: 50_000, rewardPaisa: 30_000 };
  it('stamps: one per bill over the minimum', () => {
    expect(earnedFor(49_999, stamps)).toBe(0);
    expect(earnedFor(500_000, stamps)).toBe(1);
    expect(rewardCost(stamps)).toBe(8);
  });
  it('points: one per so many rupees, whole points only', () => {
    const points = { ...stamps, mode: 'points' as const, rupeesPerPoint: 100, pointsForReward: 500, minBillPaisa: 0 };
    expect(earnedFor(245_000, points)).toBe(24);
    expect(earnedFor(9_999, points)).toBe(0);
    expect(rewardCost(points)).toBe(500);
  });
});
