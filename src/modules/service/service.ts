import 'server-only';
import { and, asc, desc, eq, gt, inArray, lt, ne, notInArray, or, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { changed, db, isUniqueViolation, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, forbidden } from '@/core/errors';
import { signal } from '@/core/realtime';
import { actorId, requireBranch, staffId, type TenantContext } from '@/core/tenant';
import { businessDate, clock } from '@/core/time';
import { getConfig } from '@/modules/config';
import { tableLabels } from '@/modules/floor';
import { branchStaff } from '@/modules/identity';
import { chooseAssignee, escalationLevel, PRIORITY, taskMachine, type Candidate, type TaskStatus, type TaskType } from './domain/task';
import { serviceRequests, staffPresence, staffSections, staffTaskEvents, staffTasks } from './schema';

export type TaskRow = typeof staffTasks.$inferSelect;
export type RequestRow = typeof serviceRequests.$inferSelect;

const DONE: TaskStatus[] = ['COMPLETED', 'CANCELLED'];
const taskScope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(staffTasks.orgId, b.orgId), eq(staffTasks.branchId, b.branchId));
};
const reqScope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(serviceRequests.orgId, b.orgId), eq(serviceRequests.branchId, b.branchId));
};
const today = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return businessDate(clock.now(), b.branch.businessDayStartsAt, b.branch.timezone);
};

// ── Service requests ────────────────────────────────────────────────────────
export async function insertRequest(
  tx: Tx,
  ctx: TenantContext,
  i: { visitId: string | null; tableId: string; type: string; note?: string | null; guestId?: string | null; deviceHash?: string | null; cooldownSeconds: number },
): Promise<RequestRow> {
  const b = requireBranch(ctx);
  const now = clock.now();
  const [recent] = await tx
    .select()
    .from(serviceRequests)
    .where(
      and(
        reqScope(ctx),
        eq(serviceRequests.tableId, i.tableId),
        eq(serviceRequests.type, i.type),
        or(inArray(serviceRequests.status, ['open', 'acknowledged']), gt(serviceRequests.createdAt, new Date(now.getTime() - i.cooldownSeconds * 1000))),
      ),
    )
    .orderBy(desc(serviceRequests.createdAt))
    .limit(1);
  if (recent) {
    const until = recent.createdAt.getTime() + i.cooldownSeconds * 1000;
    if (until > now.getTime()) throw new AppError('COOLDOWN', 'Already asked', { retryAfterSeconds: Math.ceil((until - now.getTime()) / 1000), status: recent.status });
    // Asked again while the first is still unanswered: same request, not a second one.
    if (recent.status === 'open' || recent.status === 'acknowledged') return recent;
  }
  const [row] = await tx
    .insert(serviceRequests)
    .values({ orgId: b.orgId, branchId: b.branchId, sessionId: i.visitId, tableId: i.tableId, type: i.type, note: i.note || null, createdByGuestId: i.guestId ?? null, deviceHash: i.deviceHash ?? null, createdAt: now })
    .returning();
  return row;
}

export async function getRequest(ctx: TenantContext, id: string, conn: Conn = db()): Promise<RequestRow> {
  return one(
    await conn
      .select()
      .from(serviceRequests)
      .where(and(reqScope(ctx), eq(serviceRequests.id, id))),
    'Request not found',
  );
}

export async function requestsOfVisit(ctx: TenantContext, visitId: string | null, tableId: string, deviceHash: string): Promise<RequestRow[]> {
  const since = new Date(clock.now().getTime() - 3 * 3_600_000);
  return db()
    .select()
    .from(serviceRequests)
    .where(and(reqScope(ctx), gt(serviceRequests.createdAt, since), visitId ? or(eq(serviceRequests.sessionId, visitId), and(eq(serviceRequests.tableId, tableId), eq(serviceRequests.deviceHash, deviceHash))) : and(eq(serviceRequests.tableId, tableId), eq(serviceRequests.deviceHash, deviceHash))))
    .orderBy(desc(serviceRequests.createdAt))
    .limit(10);
}

export async function openRequests(ctx: TenantContext, conn: Conn = db()): Promise<RequestRow[]> {
  return conn
    .select()
    .from(serviceRequests)
    .where(and(reqScope(ctx), inArray(serviceRequests.status, ['open', 'acknowledged'])))
    .orderBy(asc(serviceRequests.createdAt));
}

export async function requestsByIds(ctx: TenantContext, ids: string[]): Promise<Map<string, RequestRow>> {
  if (!ids.length) return new Map();
  const rows = await db()
    .select()
    .from(serviceRequests)
    .where(and(reqScope(ctx), inArray(serviceRequests.id, ids)));
  return new Map(rows.map((r) => [r.id, r]));
}

async function setRequest(tx: Tx, ctx: TenantContext, id: string, to: 'acknowledged' | 'completed' | 'cancelled'): Promise<RequestRow | null> {
  const now = clock.now();
  const [row] = await tx
    .update(serviceRequests)
    .set({ status: to, ...(to === 'acknowledged' ? { acknowledgedAt: now } : to === 'completed' ? { completedAt: now, acknowledgedAt: sql`coalesce(${serviceRequests.acknowledgedAt}, ${now.toISOString()}::timestamptz)` } : {}), version: sql`${serviceRequests.version} + 1` })
    .where(and(reqScope(ctx), eq(serviceRequests.id, id), inArray(serviceRequests.status, to === 'acknowledged' ? ['open'] : ['open', 'acknowledged'])))
    .returning();
  return row ?? null;
}

/** Closes the matching request and its task together, whichever one the staff member touched. */
export async function completeRequestTx(tx: Tx, ctx: TenantContext, id: string, to: 'acknowledged' | 'completed' | 'cancelled'): Promise<void> {
  await setRequest(tx, ctx, id, to);
  const task = await liveTaskFor(tx, ctx, 'service_request', id);
  if (!task) return;
  if (to === 'acknowledged') {
    if (task.status === 'OPEN' || task.status === 'ASSIGNED') await moveTask(tx, ctx, task, 'ACCEPTED', { assignTo: staffId(ctx) });
  } else await moveTask(tx, ctx, task, to === 'completed' ? 'COMPLETED' : 'CANCELLED', { assignTo: task.assignedTo ?? staffId(ctx) });
}

/** What a waiting phone asked for stays with it when it joins the open visit (D-90). */
export async function moveRequestsToVisit(tx: Tx, ctx: TenantContext, fromVisitId: string, toVisitId: string): Promise<void> {
  await tx
    .update(serviceRequests)
    .set({ sessionId: toVisitId })
    .where(and(reqScope(ctx), eq(serviceRequests.sessionId, fromVisitId)));
}

export async function cancelRequestsOfVisit(tx: Tx, ctx: TenantContext, visitId: string): Promise<void> {
  const rows = await tx
    .select({ id: serviceRequests.id })
    .from(serviceRequests)
    .where(and(reqScope(ctx), eq(serviceRequests.sessionId, visitId), inArray(serviceRequests.status, ['open', 'acknowledged'])));
  for (const r of rows) await completeRequestTx(tx, ctx, r.id, 'completed');
}

// ── Tasks ───────────────────────────────────────────────────────────────────
export async function liveTaskFor(conn: Conn, ctx: TenantContext, type: TaskType, refId: string): Promise<TaskRow | null> {
  const [row] = await conn
    .select()
    .from(staffTasks)
    .where(and(taskScope(ctx), eq(staffTasks.type, type), eq(staffTasks.refId, refId), notInArray(staffTasks.status, DONE)));
  return row ?? null;
}

async function logTask(tx: Conn, ctx: TenantContext, taskId: string, event: string, detail?: string | null): Promise<void> {
  await tx.insert(staffTaskEvents).values({ orgId: ctx.orgId, taskId, event, actorId: actorId(ctx), detail: detail ?? null, createdAt: clock.now() });
}

async function candidates(tx: Conn, ctx: TenantContext): Promise<Candidate[]> {
  const b = requireBranch(ctx);
  const staff = await branchStaff(ctx, tx);
  const presence = await tx
    .select()
    .from(staffPresence)
    .where(and(eq(staffPresence.orgId, b.orgId), eq(staffPresence.branchId, b.branchId)));
  const sections = await tx
    .select()
    .from(staffSections)
    .where(and(eq(staffSections.orgId, b.orgId), eq(staffSections.branchId, b.branchId), eq(staffSections.businessDate, today(ctx))));
  const load = await tx
    .select({ userId: staffTasks.assignedTo, n: sql<number>`count(*)::int` })
    .from(staffTasks)
    .where(and(taskScope(ctx), notInArray(staffTasks.status, DONE)))
    .groupBy(staffTasks.assignedTo);
  return staff.map((s) => {
    const p = presence.find((x) => x.userId === s.userId);
    return {
      userId: s.userId,
      roleKey: s.roleKey,
      onShift: p?.status === 'on_shift',
      areaIds: sections.filter((x) => x.userId === s.userId).map((x) => x.areaId),
      openTasks: load.find((l) => l.userId === s.userId)?.n ?? 0,
      lastAssignedAt: p?.lastAssignedAt?.getTime() ?? 0,
    };
  });
}

/** Idempotent: the database allows one live task per thing to do. */
export async function createTask(tx: Tx, ctx: TenantContext, i: { type: TaskType; refType: string; refId: string; tableId: string; priority?: number; kind?: string }): Promise<TaskRow | null> {
  const b = requireBranch(ctx);
  if (await liveTaskFor(tx, ctx, i.type, i.refId)) return null;
  const { config } = await getConfig(ctx, tx);
  const label = (await tableLabels(ctx, [i.tableId], tx)).get(i.tableId);
  const assignee = chooseAssignee(config.service.assignmentMode, label?.areaId ?? null, await candidates(tx, ctx));
  const now = clock.now();
  try {
    const [row] = await tx
      .insert(staffTasks)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        type: i.type,
        refType: i.refType,
        refId: i.refId,
        tableId: i.tableId,
        priority: i.priority ?? PRIORITY[i.kind ?? i.type] ?? 1,
        status: assignee ? 'ASSIGNED' : 'OPEN',
        assignedTo: assignee,
        assignedAt: assignee ? now : null,
        createdAt: now,
      })
      .returning();
    await logTask(tx, ctx, row.id, 'created');
    if (assignee) {
      await logTask(tx, ctx, row.id, 'assigned', assignee);
      await tx
        .update(staffPresence)
        .set({ lastAssignedAt: now })
        .where(and(eq(staffPresence.branchId, b.branchId), eq(staffPresence.userId, assignee)));
    }
    await signal(tx, ctx, 'service', 'task', row.id);
    return row;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'Task already exists');
    throw e;
  }
}

export async function getTask(ctx: TenantContext, id: string, conn: Conn = db()): Promise<TaskRow> {
  return one(
    await conn
      .select()
      .from(staffTasks)
      .where(and(taskScope(ctx), eq(staffTasks.id, id))),
    'Task not found',
  );
}

export async function moveTask(tx: Tx, ctx: TenantContext, task: TaskRow, to: TaskStatus, opts: { assignTo?: string | null } = {}): Promise<TaskRow> {
  taskMachine.transition(task.status, to, ctx.actor.type === 'system' ? 'system' : 'staff');
  const now = clock.now();
  const row = changed(
    await tx
      .update(staffTasks)
      .set({
        status: to,
        ...(opts.assignTo !== undefined ? { assignedTo: opts.assignTo } : {}),
        ...(to === 'ACCEPTED' ? { acceptedAt: now } : to === 'IN_PROGRESS' ? { startedAt: now } : to === 'COMPLETED' ? { completedAt: now } : {}),
        version: sql`${staffTasks.version} + 1`,
      })
      .where(and(taskScope(ctx), eq(staffTasks.id, task.id), eq(staffTasks.status, task.status), eq(staffTasks.version, task.version)))
      .returning(),
  );
  const event: Record<TaskStatus, string> = { OPEN: 'reassigned', ASSIGNED: 'assigned', ACCEPTED: 'accepted', IN_PROGRESS: 'started', COMPLETED: 'completed', CANCELLED: 'cancelled' };
  await logTask(tx, ctx, task.id, event[to], opts.assignTo ?? null);
  await signal(tx, ctx, 'service', 'task', task.id);
  return row;
}

/** A waiter takes a task. Somebody else's accepted task cannot be taken. */
export async function acceptTask(ctx: TenantContext, id: string): Promise<void> {
  const me = staffId(ctx);
  if (!me && ctx.actor.type !== 'platform') throw forbidden();
  await withTx(async (tx) => {
    const t = await getTask(ctx, id, tx);
    if (t.status === 'ACCEPTED' && t.assignedTo === me) return;
    await moveTask(tx, ctx, t, 'ACCEPTED', { assignTo: me });
    if (t.type === 'service_request') await setRequest(tx, ctx, t.refId, 'acknowledged');
  });
}

export async function completeTaskTx(tx: Tx, ctx: TenantContext, type: TaskType, refId: string, to: 'COMPLETED' | 'CANCELLED' = 'COMPLETED'): Promise<void> {
  const t = await liveTaskFor(tx, ctx, type, refId);
  if (t) await moveTask(tx, ctx, t, to, { assignTo: t.assignedTo ?? staffId(ctx) });
}

/** Done button on a service-request task. Serve tasks are completed by `markServed` instead. */
export async function completeRequestTask(ctx: TenantContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    const t = await getTask(ctx, id, tx);
    // A low rating (check_table) has no request behind it: done means someone went to the table (D-57).
    if (t.type !== 'service_request' && t.type !== 'check_table') throw new AppError('VALIDATION', 'Use the matching screen for this task');
    if (DONE.includes(t.status)) throw new AppError('CONFLICT', 'Already done');
    await moveTask(tx, ctx, t, 'COMPLETED', { assignTo: staffId(ctx) ?? t.assignedTo });
    if (t.type === 'service_request') await setRequest(tx, ctx, t.refId, 'completed');
  });
}

export async function assignTask(ctx: TenantContext, id: string, userId: string): Promise<void> {
  await withTx(async (tx) => {
    const staff = await branchStaff(ctx, tx);
    if (!staff.some((s) => s.userId === userId)) throw new AppError('NOT_FOUND', 'Staff member not found');
    const t = await getTask(ctx, id, tx);
    if (DONE.includes(t.status)) throw new AppError('CONFLICT', 'Already done');
    changed(
      await tx
        .update(staffTasks)
        .set({ status: 'ASSIGNED', assignedTo: userId, assignedAt: clock.now(), acceptedAt: null, version: sql`${staffTasks.version} + 1` })
        .where(and(taskScope(ctx), eq(staffTasks.id, id), eq(staffTasks.version, t.version)))
        .returning(),
    );
    await logTask(tx, ctx, id, 'reassigned', userId);
    await writeAudit(tx, ctx, { action: 'task.assign', entityType: 'task', entityId: id, before: { assignedTo: t.assignedTo }, after: { assignedTo: userId } });
    await signal(tx, ctx, 'service', 'task', id);
  });
}

export async function liveTasks(ctx: TenantContext): Promise<TaskRow[]> {
  return db()
    .select()
    .from(staffTasks)
    .where(and(taskScope(ctx), notInArray(staffTasks.status, DONE)))
    .orderBy(desc(staffTasks.escalationLevel), desc(staffTasks.priority), asc(staffTasks.createdAt));
}

export async function moveTasksToTable(tx: Tx, ctx: TenantContext, fromTableId: string, toTableId: string): Promise<void> {
  await tx
    .update(staffTasks)
    .set({ tableId: toTableId })
    // A phone still waiting for a yes stays at the table it scanned (D-90).
    .where(and(taskScope(ctx), eq(staffTasks.tableId, fromTableId), ne(staffTasks.type, 'approve_visit'), notInArray(staffTasks.status, DONE)));
  await tx
    .update(serviceRequests)
    .set({ tableId: toTableId })
    .where(and(reqScope(ctx), eq(serviceRequests.tableId, fromTableId), inArray(serviceRequests.status, ['open', 'acknowledged'])));
}

// ── Escalation (sweeper) ────────────────────────────────────────────────────
/** Branches that have unanswered tasks; used to run escalation per branch. */
export async function branchesWithOpenTasks(): Promise<{ orgId: string; branchId: string }[]> {
  return db()
    .selectDistinct({ orgId: staffTasks.orgId, branchId: staffTasks.branchId })
    .from(staffTasks)
    .where(and(inArray(staffTasks.status, ['OPEN', 'ASSIGNED']), lt(staffTasks.escalationLevel, 2)));
}

export async function escalateBranch(ctx: TenantContext): Promise<number> {
  const { config } = await getConfig(ctx);
  const now = clock.now();
  const rows = await db()
    .select()
    .from(staffTasks)
    .where(and(taskScope(ctx), inArray(staffTasks.status, ['OPEN', 'ASSIGNED']), lt(staffTasks.escalationLevel, 2)));
  let n = 0;
  for (const t of rows) {
    const level = escalationLevel((now.getTime() - t.createdAt.getTime()) / 1000, config.service.escalation);
    if (level <= t.escalationLevel) continue;
    await withTx(async (tx) => {
      const updated = await tx
        .update(staffTasks)
        .set({ escalationLevel: level, escalatedAt: now, version: sql`${staffTasks.version} + 1` })
        .where(and(taskScope(ctx), eq(staffTasks.id, t.id), eq(staffTasks.version, t.version)))
        .returning();
      if (!updated.length) return;
      await logTask(tx, ctx, t.id, 'escalated', String(level));
      await signal(tx, ctx, 'service', 'task', t.id);
      n++;
    });
  }
  return n;
}

// ── Presence and sections ───────────────────────────────────────────────────
export async function setPresence(ctx: TenantContext, status: 'on_shift' | 'break' | 'off'): Promise<void> {
  const b = requireBranch(ctx);
  const me = staffId(ctx);
  if (!me) throw forbidden();
  await withTx(async (tx) => {
    await tx
      .insert(staffPresence)
      .values({ orgId: b.orgId, branchId: b.branchId, userId: me, status, lastSeenAt: clock.now() })
      .onConflictDoUpdate({ target: [staffPresence.branchId, staffPresence.userId], set: { status, lastSeenAt: clock.now() } });
    await signal(tx, ctx, 'service', 'presence');
  });
}

export async function getPresence(ctx: TenantContext): Promise<{ userId: string; name: string; roleKey: string; status: string }[]> {
  const b = requireBranch(ctx);
  const staff = await branchStaff(ctx);
  const rows = await db()
    .select()
    .from(staffPresence)
    .where(and(eq(staffPresence.orgId, b.orgId), eq(staffPresence.branchId, b.branchId)));
  return staff.map((s) => ({ ...s, status: rows.find((r) => r.userId === s.userId)?.status ?? 'off' }));
}

export async function getSections(ctx: TenantContext): Promise<{ userId: string; areaId: string }[]> {
  const b = requireBranch(ctx);
  return db()
    .select({ userId: staffSections.userId, areaId: staffSections.areaId })
    .from(staffSections)
    .where(and(eq(staffSections.orgId, b.orgId), eq(staffSections.branchId, b.branchId), eq(staffSections.businessDate, today(ctx))));
}

export async function setSections(ctx: TenantContext, userId: string, areaIds: string[]): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    const staff = await branchStaff(ctx, tx);
    if (!staff.some((s) => s.userId === userId)) throw new AppError('NOT_FOUND', 'Staff member not found');
    const d = today(ctx);
    await tx.delete(staffSections).where(and(eq(staffSections.orgId, b.orgId), eq(staffSections.branchId, b.branchId), eq(staffSections.businessDate, d), eq(staffSections.userId, userId)));
    if (areaIds.length) await tx.insert(staffSections).values(areaIds.map((areaId) => ({ orgId: b.orgId, branchId: b.branchId, userId, areaId, businessDate: d })));
    await writeAudit(tx, ctx, { action: 'section.assign', entityType: 'user', entityId: userId, after: { areaIds } });
    await signal(tx, ctx, 'service', 'section');
  });
}
