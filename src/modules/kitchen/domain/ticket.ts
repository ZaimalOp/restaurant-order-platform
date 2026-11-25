import { defineMachine } from '@/core/state';

export type TicketStatus = 'NEW' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'READY' | 'HANDED_OFF' | 'CANCELLED';
export type TicketActor = 'kitchen' | 'staff' | 'system';

/** §8.2 plus recall (D-32). */
export const ticketMachine = defineMachine<TicketStatus, TicketActor>(
  'ticket',
  ['HANDED_OFF', 'CANCELLED'],
  [
    ['NEW', 'ACKNOWLEDGED', ['kitchen']],
    [['NEW', 'ACKNOWLEDGED'], 'IN_PROGRESS', ['kitchen']],
    ['IN_PROGRESS', 'READY', ['kitchen', 'system']],
    ['READY', 'IN_PROGRESS', ['kitchen']],
    ['READY', 'HANDED_OFF', ['staff', 'system']],
    [['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'READY'], 'CANCELLED', ['kitchen', 'staff', 'system']],
  ],
);

export const RECALL_SECONDS = 60;

/**
 * Order status derived from its tickets (§8.2): PREPARING once any ticket is in progress or finished,
 * READY when every live ticket is ready. Null means "leave the order alone".
 */
export function deriveOrderStatus(tickets: readonly TicketStatus[]): 'PREPARING' | 'READY' | null {
  const live = tickets.filter((t) => t !== 'CANCELLED');
  if (live.length === 0) return null;
  if (live.every((t) => t === 'READY' || t === 'HANDED_OFF')) return 'READY';
  if (live.some((t) => t === 'IN_PROGRESS' || t === 'READY' || t === 'HANDED_OFF')) return 'PREPARING';
  return null;
}

/** Amber at 70% of the threshold, red past it (§11.2). */
export function urgency(elapsedSeconds: number, overdueMinutes: number): 'ok' | 'soon' | 'overdue' {
  const limit = overdueMinutes * 60;
  return elapsedSeconds >= limit ? 'overdue' : elapsedSeconds >= limit * 0.7 ? 'soon' : 'ok';
}
