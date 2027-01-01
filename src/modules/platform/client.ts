import type { CurrencyCode } from '@/core/money';

/** Plan prices (D-81). Safe in the browser. */
export interface PlanPrice {
  monthlyFeePaisa: number;
  setupFeePaisa: number;
  branchFeePaisa: number;
  includedBranches: number;
  setupPerBranch: boolean;
}

type Money = Pick<PlanPrice, 'monthlyFeePaisa' | 'setupFeePaisa' | 'branchFeePaisa'>;

/** The plan's price in a restaurant's own currency (D-89); null until the founder has set one. */
export function priceIn(p: PlanPrice & { prices: Partial<Record<CurrencyCode, Money>> }, currency: CurrencyCode): PlanPrice | null {
  const money: Money | undefined = currency === 'PKR' ? p : p.prices[currency];
  if (!money) return null;
  const { monthlyFeePaisa, setupFeePaisa, branchFeePaisa } = money;
  return { monthlyFeePaisa, setupFeePaisa, branchFeePaisa, includedBranches: p.includedBranches, setupPerBranch: p.setupPerBranch };
}

/** The monthly bill for a restaurant with this many branches: the base fee plus each branch beyond those included. */
export const monthlyFor = (p: PlanPrice, branches: number): number =>
  p.monthlyFeePaisa + p.branchFeePaisa * Math.max(0, Math.max(1, branches) - p.includedBranches);

/** The one-time set-up fee: once, or once per branch. */
export const setupFor = (p: PlanPrice, branches: number): number =>
  p.setupPerBranch ? p.setupFeePaisa * Math.max(1, branches) : p.setupFeePaisa;
