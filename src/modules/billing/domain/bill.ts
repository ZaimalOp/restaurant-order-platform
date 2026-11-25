import { defineMachine } from '@/core/state';

export type BillStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED';
export type BillActor = 'staff' | 'system';

/** §8.5. Reopening is allowed only while nothing is paid; the service checks that. */
export const billMachine = defineMachine<BillStatus, BillActor>(
  'bill',
  ['VOIDED'],
  [
    ['DRAFT', 'ISSUED', ['staff']],
    ['ISSUED', 'DRAFT', ['staff']],
    ['ISSUED', 'PARTIALLY_PAID', ['staff', 'system']],
    [['ISSUED', 'PARTIALLY_PAID'], 'PAID', ['staff', 'system']],
    // A refund can bring a bill back.
    ['PAID', 'PARTIALLY_PAID', ['staff', 'system']],
    [['PAID', 'PARTIALLY_PAID'], 'ISSUED', ['staff', 'system']],
    [['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID'], 'VOIDED', ['staff']],
  ],
);

export function statusForPaid(paidPaisa: number, totalPaisa: number): 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' {
  if (paidPaisa >= totalPaisa) return 'PAID';
  return paidPaisa > 0 ? 'PARTIALLY_PAID' : 'ISSUED';
}
