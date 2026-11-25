import { defineMachine } from '@/core/state';

export type PaymentStatus = 'CREATED' | 'CLAIMED' | 'PENDING' | 'SUCCEEDED' | 'REJECTED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
/** `provider` is a verified webhook or status inquiry. A guest can only ever claim. */
export type PaymentActor = 'staff' | 'guest' | 'provider' | 'system';

/** §8.6. There is no arrow from a guest to SUCCEEDED, by design (hard rule 7). */
export const paymentMachine = defineMachine<PaymentStatus, PaymentActor>(
  'payment',
  ['SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED', 'CANCELLED'],
  [
    ['CREATED', 'SUCCEEDED', ['staff']],
    ['CREATED', 'CLAIMED', ['guest']],
    ['CLAIMED', 'SUCCEEDED', ['staff']],
    ['CLAIMED', 'REJECTED', ['staff']],
    ['CREATED', 'PENDING', ['system', 'provider']],
    ['PENDING', 'SUCCEEDED', ['provider']],
    ['PENDING', 'FAILED', ['provider', 'system']],
    ['PENDING', 'EXPIRED', ['provider', 'system']],
    [['CREATED', 'CLAIMED', 'PENDING'], 'CANCELLED', ['staff', 'system']],
  ],
);
