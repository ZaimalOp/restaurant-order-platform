import 'server-only';
import { isForeignKeyViolation } from '@/core/db';
import { log } from '@/core/logging';
import { registerHandler } from '@/core/outbox';
import { registerJob } from '@/core/outbox/jobs';
import { clock } from '@/core/time';
import type { BranchContext } from '@/core/tenant';
import { deleteExpiredChats } from '@/modules/ai';
import { branchesWithRecurring, postDueRecurring } from '@/modules/expenses';
import { branchesToRoll, rollupRecent } from '@/modules/analytics';
import { pushToUsers } from '@/modules/notifications';
import { getOrder } from '@/modules/ordering';
import { getAttempt, pendingProviderAttempts } from '@/modules/payments';
import {
  branchesWithOpenTasks,
  completeTaskTx,
  createTask,
  escalateBranch,
  getPresence,
  getRequest,
} from '@/modules/service';
import { expireTrials } from '@/modules/platform';
import { getVisit } from '@/modules/session';
import { pollProviderAttempt } from './billing';
import { backgroundContext } from './context';
import { sendDueDigests } from './digest';
import { runMenuImport } from './import';
import { earnStamp } from './loyalty';
import { returnStockForItem, returnStockForOrder, takeStockForOrder } from './stock';
import { expirePendingVisits } from './orders';

/** One branch's trouble (or a demo reset under its feet) never stops the others (§3.2). */
async function alone(
  job: string,
  b: { orgId: string; branchId: string },
  fn: () => Promise<unknown>,
): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    if (!isForeignKeyViolation(e))
      log.error('sweeper step failed', { job, org_id: b.orgId, branch_id: b.branchId, error: e });
    return false;
  }
}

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
      await createTask(tx, ctx, {
        type: 'service_request',
        refType: 'service_request',
        refId: str(e.payload.requestId),
        tableId: str(e.payload.tableId),
        kind: str(e.payload.kind),
      });
    },
  });
  registerHandler({
    name: 'service.check-table-task',
    types: ['feedback.low'],
    flag: 'service.tasks',
    async handle(ctx, e, tx) {
      await createTask(tx, ctx, {
        type: 'check_table',
        refType: 'feedback',
        refId: str(e.payload.feedbackId),
        tableId: str(e.payload.tableId),
      });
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
      await createTask(tx, ctx, {
        type: 'verify_payment',
        refType: 'payment',
        refId: str(e.payload.attemptId),
        tableId: str(e.payload.tableId),
      });
    },
  });

  registerHandler({
    name: 'inventory.take',
    types: ['order.submitted'],
    flag: 'inventory.stock',
    async handle(ctx, e, tx) {
      await takeStockForOrder(tx, ctx as BranchContext, str(e.payload.orderId));
    },
  });
  registerHandler({
    name: 'inventory.return-item',
    types: ['order_item.cancelled'],
    async handle(ctx, e, tx) {
      await returnStockForItem(tx, ctx as BranchContext, str(e.payload.orderId), str(e.payload.orderItemId));
    },
  });
  registerHandler({
    name: 'inventory.return',
    types: ['order.cancelled'],
    async handle(ctx, e, tx) {
      await returnStockForOrder(tx, ctx as BranchContext, str(e.payload.orderId));
    },
  });

  registerHandler({
    name: 'loyalty.stamp',
    types: ['payment.succeeded'],
    flag: 'loyalty.stamps',
    async handle(ctx, e, tx) {
      await earnStamp(tx, ctx as BranchContext, str(e.payload.billId));
    },
  });

  registerHandler({
    name: 'ai.menu-import',
    types: ['menu_import.start'],
    flag: 'ai.menu_import',
    longRunning: true,
    async handle(ctx, e) {
      await runMenuImport(ctx as BranchContext, str(e.payload.jobId));
    },
  });
  // Background alert for phones in a pocket. Best effort: staff screens always show the same thing.
  registerHandler({
    name: 'notifications.push',
    types: ['service_request.created', 'order.ready', 'visit.pending'],
    flag: 'service.web_push',
    async handle(ctx, e) {
      const onShift = (await getPresence(ctx)).filter((p) => p.status === 'on_shift').map((p) => p.userId);
      const titles: Record<string, string> = {
        'service_request.created': 'Guest request',
        'order.ready': 'Order ready',
        'visit.pending': 'New table to approve',
      };
      await pushToUsers(ctx, onShift, {
        title: titles[e.type],
        body: ctx.branch?.name ?? '',
        url: `/app/${ctx.org.slug}/${ctx.branch?.slug}/waiter`,
      });
    },
  });
  registerHandler({
    name: 'analytics.rollup',
    types: ['visit.closed'],
    flag: 'analytics.reports',
    async handle(ctx) {
      await rollupRecent(ctx as BranchContext);
    },
  });

  registerJob({ name: 'ai-retention', everySeconds: 3600, run: () => deleteExpiredChats() });
  registerJob({
    name: 'analytics-rollup',
    everySeconds: 600,
    async run() {
      let n = 0;
      for (const b of await branchesToRoll()) {
        const ctx = (await backgroundContext(b.orgId, b.branchId, 'rollup')) as BranchContext | null;
        if (ctx && (await alone('rollup', b, () => rollupRecent(ctx)))) n++;
      }
      return n;
    },
  });
  // Payments that confirm themselves (D-61): ask the provider about each waiting online payment.
  registerJob({
    name: 'payment-status',
    everySeconds: 30,
    async run() {
      const now = clock.now().getTime();
      for (const a of await pendingProviderAttempts(new Date(now - 20_000), new Date(now - 6 * 3_600_000))) {
        await alone('payment-status', a, () => pollProviderAttempt(a));
      }
    },
  });
  registerJob({ name: 'trial-expiry', everySeconds: 3600, run: () => expireTrials() });
  // The owner's morning summary of yesterday (D-71): each branch at its own hour, once a day.
  registerJob({ name: 'owner-digest', everySeconds: 900, run: () => sendDueDigests() });
  // Monthly bills (D-68): rent, salaries and the like are posted on their day, once.
  registerJob({
    name: 'expenses-recurring',
    everySeconds: 3600,
    async run() {
      let n = 0;
      for (const b of await branchesWithRecurring()) {
        const ctx = (await backgroundContext(b.orgId, b.branchId, 'recurring')) as BranchContext | null;
        if (ctx) await alone('expenses-recurring', b, async () => void (n += await postDueRecurring(ctx)));
      }
      return n;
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
        if (ctx) await alone('escalation', b, async () => void (n += await escalateBranch(ctx)));
      }
      return n;
    },
  });
}
