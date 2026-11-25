import 'server-only';
import { registerHandler } from '@/core/outbox';
import { registerJob } from '@/core/outbox/jobs';
import type { BranchContext } from '@/core/tenant';
import { getOrder } from '@/modules/ordering';
import { getAttempt } from '@/modules/payments';
import { branchesWithOpenTasks, completeTaskTx, createTask, escalateBranch, getRequest } from '@/modules/service';
import { getVisit } from '@/modules/session';
import { backgroundContext } from './context';
import { expirePendingVisits } from './orders';

/** Non-critical steps (§3.6): each is idempotent and belongs to a module that can be switched off. */
export function registerPipeline(): void {
  const str = (v: unknown) => String(v);

  registerHandler({
    name: 'service.serve-task',
    types: ['order.ready'],
    flag: 'service.tasks',
    async handle(ctx, e, tx) {
      const order = await getOrder(ctx, str(e.payload.orderId), tx);
      if (order.status !== 'READY') return; // already served or recalled
      const visit = await getVisit(ctx, order.sessionId, tx);
      await createTask(tx, ctx, { type: 'serve_order', refType: 'order', refId: order.id, tableId: visit.tableId });
    },
  });
  registerHandler({
    name: 'service.cancel-serve-task',
    types: ['order.recalled', 'order.cancelled'],
    async handle(ctx, e, tx) {
      await completeTaskTx(tx, ctx, 'serve_order', str(e.payload.orderId), 'CANCELLED');
    },
  });
  registerHandler({
    name: 'service.request-task',
    types: ['service_request.created'],
    flag: 'service.tasks',
    async handle(ctx, e, tx) {
      const request = await getRequest(ctx, str(e.payload.requestId), tx);
      if (request.status === 'completed' || request.status === 'cancelled') return; // answered before the task existed
      await createTask(tx, ctx, { type: 'service_request', refType: 'service_request', refId: str(e.payload.requestId), tableId: str(e.payload.tableId), kind: str(e.payload.kind) });
    },
  });
  registerHandler({
    name: 'service.approve-task',
    types: ['visit.pending'],
    flag: 'service.tasks',
    async handle(ctx, e, tx) {
      const visit = await getVisit(ctx, str(e.payload.visitId), tx);
      if (visit.status !== 'PENDING_APPROVAL') return;
      await createTask(tx, ctx, { type: 'approve_visit', refType: 'visit', refId: visit.id, tableId: visit.tableId });
    },
  });
  registerHandler({
    name: 'service.approve-task-done',
    types: ['visit.decided'],
    async handle(ctx, e, tx) {
      await completeTaskTx(tx, ctx, 'approve_visit', str(e.payload.visitId));
    },
  });
  registerHandler({
    name: 'service.verify-task',
    types: ['payment.claimed'],
    flag: 'service.tasks',
    async handle(ctx, e, tx) {
      const attempt = await getAttempt(ctx, str(e.payload.attemptId), tx);
      if (attempt.status !== 'CLAIMED') return; // already decided
      await createTask(tx, ctx, { type: 'verify_payment', refType: 'payment', refId: str(e.payload.attemptId), tableId: str(e.payload.tableId) });
    },
  });

  registerJob({ name: 'expire-pending-visits', everySeconds: 30, run: () => expirePendingVisits() });
  registerJob({
    name: 'escalate-tasks',
    everySeconds: 15,
    async run() {
      let n = 0;
      for (const b of await branchesWithOpenTasks()) {
        const ctx = (await backgroundContext(b.orgId, b.branchId, 'escalation')) as BranchContext | null;
        if (ctx) n += await escalateBranch(ctx);
      }
      return n;
    },
  });
}
