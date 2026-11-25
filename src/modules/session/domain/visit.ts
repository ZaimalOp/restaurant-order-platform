import { defineMachine } from '@/core/state';

export type VisitStatus = 'PENDING_APPROVAL' | 'OPEN' | 'BILL_REQUESTED' | 'BILL_OPEN' | 'PAID' | 'CLOSED' | 'CANCELLED';
export type VisitActor = 'guest' | 'staff' | 'system';

/** §8.3 with the missing arrows made explicit (D-34). */
export const visitMachine = defineMachine<VisitStatus, VisitActor>(
  'visit',
  ['CLOSED', 'CANCELLED'],
  [
    ['PENDING_APPROVAL', 'OPEN', ['staff']],
    ['PENDING_APPROVAL', 'CANCELLED', ['staff', 'system', 'guest']],
    ['OPEN', 'BILL_REQUESTED', ['guest', 'staff']],
    ['BILL_REQUESTED', 'OPEN', ['guest', 'staff']],
    [['OPEN', 'BILL_REQUESTED'], 'BILL_OPEN', ['staff']],
    ['BILL_OPEN', 'OPEN', ['staff']],
    ['BILL_OPEN', 'PAID', ['staff', 'system']],
    ['PAID', 'BILL_OPEN', ['staff']],
    ['PAID', 'CLOSED', ['staff', 'system']],
    // Nothing billable, billing switched off, or a manager override.
    [['OPEN', 'BILL_REQUESTED', 'BILL_OPEN'], 'CLOSED', ['staff']],
  ],
);

export const LIVE_VISIT: readonly VisitStatus[] = ['PENDING_APPROVAL', 'OPEN', 'BILL_REQUESTED', 'BILL_OPEN', 'PAID'];
export const isLive = (s: string): boolean => (LIVE_VISIT as readonly string[]).includes(s);

/** May a new order be placed now? */
export function orderingAllowed(status: VisitStatus, allowAfterBillRequested: boolean): 'ok' | 'bill_requested' | 'bill_open' | 'closed' {
  switch (status) {
    case 'PENDING_APPROVAL':
    case 'OPEN':
      return 'ok';
    case 'BILL_REQUESTED':
      return allowAfterBillRequested ? 'ok' : 'bill_requested';
    case 'BILL_OPEN':
    case 'PAID':
      return 'bill_open';
    default:
      return 'closed';
  }
}
