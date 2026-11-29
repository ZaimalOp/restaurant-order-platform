import { defineMachine } from '@/core/state';

export type TaskStatus = 'OPEN' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type TaskType = 'serve_order' | 'service_request' | 'verify_payment' | 'approve_visit' | 'check_table';
export type TaskActor = 'staff' | 'system';
export type AssignmentMode = 'broadcast' | 'section' | 'round_robin' | 'manual';

/** §8.4. Escalation is an attribute and reassignment is an event, not states. */
export const taskMachine = defineMachine<TaskStatus, TaskActor>(
  'task',
  ['COMPLETED', 'CANCELLED'],
  [
    ['OPEN', 'ASSIGNED', ['system', 'staff']],
    ['ASSIGNED', 'OPEN', ['staff', 'system']],
    [['OPEN', 'ASSIGNED'], 'ACCEPTED', ['staff']],
    ['ACCEPTED', 'IN_PROGRESS', ['staff']],
    [['OPEN', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'], 'COMPLETED', ['staff', 'system']],
    [['OPEN', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'], 'CANCELLED', ['staff', 'system']],
  ],
);

export const PRIORITY: Record<string, number> = { verify_payment: 3, approve_visit: 3, check_table: 3, serve_order: 2, bill: 3, help: 3, call_waiter: 2, cancel_item: 2, water: 1, cutlery: 1, napkins: 1 };

export interface Candidate {
  userId: string;
  roleKey: string;
  onShift: boolean;
  areaIds: string[];
  openTasks: number;
  lastAssignedAt: number;
}

/**
 * Who gets a new task. Null means "everyone on shift sees it" (broadcast), or "a manager assigns it" (manual).
 * Section mode falls back to broadcast when nobody is on the table's section.
 */
export function chooseAssignee(mode: AssignmentMode, areaId: string | null, candidates: Candidate[]): string | null {
  const waiters = candidates.filter((c) => c.onShift && c.roleKey === 'waiter');
  const fairest = (list: Candidate[]) => [...list].sort((a, b) => a.openTasks - b.openTasks || a.lastAssignedAt - b.lastAssignedAt || a.userId.localeCompare(b.userId))[0]?.userId ?? null;
  if (mode === 'broadcast' || mode === 'manual') return null;
  if (mode === 'section') return fairest(waiters.filter((c) => areaId !== null && c.areaIds.includes(areaId)));
  return fairest(waiters);
}

/** 0 = normal, 1 = everyone on shift, 2 = managers too. */
export function escalationLevel(ageSeconds: number, cfg: { firstAfterSeconds: number; managerAfterSeconds: number }): 0 | 1 | 2 {
  if (ageSeconds >= cfg.managerAfterSeconds) return 2;
  if (ageSeconds >= cfg.firstAfterSeconds) return 1;
  return 0;
}

/** Which tasks a person sees in the waiter app. */
export function taskVisibleTo(t: { assignedTo: string | null; escalationLevel: number }, userId: string, isManager: boolean, mode: AssignmentMode): boolean {
  if (isManager) return true;
  if (t.assignedTo === userId) return true;
  if (t.escalationLevel >= 1) return true;
  if (t.assignedTo) return false;
  return mode !== 'manual';
}
