import { defineMachine } from '@/core/state';

export type OrderStatus = 'PENDING_APPROVAL' | 'SUBMITTED' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'PICKED_UP' | 'SERVED' | 'REJECTED' | 'CANCELLED';
export type OrderActor = 'guest' | 'staff' | 'kitchen' | 'system';

/** §8.1, plus expiry (D-30) and recall (D-32). The system submits a waiting order when its phone gives the table code (D-90). */
export const orderMachine = defineMachine<OrderStatus, OrderActor>(
  'order',
  ['SERVED', 'REJECTED', 'CANCELLED'],
  [
    ['PENDING_APPROVAL', 'SUBMITTED', ['staff', 'system']],
    ['PENDING_APPROVAL', 'REJECTED', ['staff']],
    ['SUBMITTED', 'ACCEPTED', ['kitchen']],
    [['SUBMITTED', 'ACCEPTED'], 'PREPARING', ['system']],
    ['PREPARING', 'READY', ['system']],
    ['READY', 'PREPARING', ['system']],
    ['READY', 'PICKED_UP', ['staff']],
    [['READY', 'PICKED_UP'], 'SERVED', ['staff']],
    [['SUBMITTED', 'ACCEPTED'], 'REJECTED', ['kitchen', 'staff']],
    [['PENDING_APPROVAL', 'SUBMITTED'], 'CANCELLED', ['guest']],
    ['PENDING_APPROVAL', 'CANCELLED', ['system']],
    [['PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP'], 'CANCELLED', ['staff', 'system']],
  ],
);

export const ACTIVE_ORDER: readonly OrderStatus[] = ['PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP'];
export const isActiveOrder = (s: string): boolean => (ACTIVE_ORDER as readonly string[]).includes(s);
/** Cancelled and rejected orders never reach a bill. */
export const isBillable = (s: string): boolean => s !== 'REJECTED' && s !== 'CANCELLED' && s !== 'PENDING_APPROVAL';
/** Food already being made is wastage when cancelled. */
export const wouldBeWastage = (s: string): boolean => s === 'PREPARING' || s === 'READY' || s === 'PICKED_UP';
export const guestMayCancel = (s: string): boolean => s === 'PENDING_APPROVAL' || s === 'SUBMITTED';
