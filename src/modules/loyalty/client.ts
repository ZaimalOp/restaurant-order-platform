/** Loyalty stamps or points (D-59, D-79). Safe in the browser. */

/**
 * Pakistani mobile numbers in any common spelling (0300-1234567, +92 300 1234567, 0092…, 92300…) become
 * +923001234567. Anything else is refused: the card is keyed on the number, so two spellings must match.
 */
export function normalisePhone(raw: string): string | null {
  let n = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(n)) return null;
  n = n.replace(/^\+/, '').replace(/^00/, '');
  if (n.startsWith('92')) n = n.slice(2);
  else if (n.startsWith('0')) n = n.slice(1);
  return /^3\d{9}$/.test(n) ? `+92${n}` : null;
}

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
