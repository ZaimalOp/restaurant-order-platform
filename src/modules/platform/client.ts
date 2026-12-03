/** Plan prices (D-81). Safe in the browser. */
export interface PlanPrice {
  monthlyFeePaisa: number;
  setupFeePaisa: number;
  branchFeePaisa: number;
  includedBranches: number;
  setupPerBranch: boolean;
}

/** The monthly bill for a restaurant with this many branches: the base fee plus each branch beyond those included. */
export const monthlyFor = (p: PlanPrice, branches: number): number =>
  p.monthlyFeePaisa + p.branchFeePaisa * Math.max(0, Math.max(1, branches) - p.includedBranches);

/** The one-time set-up fee: once, or once per branch. */
export const setupFor = (p: PlanPrice, branches: number): number =>
  p.setupPerBranch ? p.setupFeePaisa * Math.max(1, branches) : p.setupFeePaisa;
