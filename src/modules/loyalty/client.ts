/** Loyalty stamps or points (D-59, D-79). Safe in the browser. */

export interface LoyaltyRules {
  mode?: 'stamps' | 'points';
  stampsForReward: number;
  pointsForReward?: number;
  rupeesPerPoint?: number;
  minBillPaisa: number;
  rewardPaisa: number;
}

export interface LoyaltyCard {
  name: string | null;
  last4: string;
  mode: 'stamps' | 'points';
  /** Stamps or points on the card (one column holds either, D-79). */
  stamps: number;
  needed: number;
  rewardPaisa: number;
  ready: boolean;
}

/** How many stamps or points one reward costs under these rules. */
export const rewardCost = (r: LoyaltyRules): number =>
  r.mode === 'points' ? (r.pointsForReward ?? 500) : r.stampsForReward;

/**
 * What a paid bill earns: one stamp, or one point for every `rupeesPerPoint` rupees (D-79). Nothing under the
 * minimum bill. Whole points only; the change is not carried over.
 */
export function earnedFor(totalPaisa: number, r: LoyaltyRules): number {
  if (totalPaisa < r.minBillPaisa) return 0;
  if (r.mode !== 'points') return 1;
  const per = Math.max(1, r.rupeesPerPoint ?? 100) * 100;
  return Math.floor(totalPaisa / per);
}

export function cardOf(m: { name: string | null; phoneLast4: string; stamps: number }, r: LoyaltyRules): LoyaltyCard {
  const needed = rewardCost(r);
  return {
    name: m.name,
    last4: m.phoneLast4,
    mode: r.mode ?? 'stamps',
    stamps: m.stamps,
    needed,
    rewardPaisa: r.rewardPaisa,
    ready: m.stamps >= needed,
  };
}
