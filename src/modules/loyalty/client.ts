/** Loyalty stamps (D-59). Safe in the browser. */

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
  stampsForReward: number;
  minBillPaisa: number;
  rewardPaisa: number;
}

export interface LoyaltyCard {
  name: string | null;
  last4: string;
  stamps: number;
  needed: number;
  rewardPaisa: number;
  ready: boolean;
}

export function cardOf(m: { name: string | null; phoneLast4: string; stamps: number }, r: LoyaltyRules): LoyaltyCard {
  return { name: m.name, last4: m.phoneLast4, stamps: m.stamps, needed: r.stampsForReward, rewardPaisa: r.rewardPaisa, ready: m.stamps >= r.stampsForReward };
}
