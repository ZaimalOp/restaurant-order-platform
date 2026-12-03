import 'server-only';
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { writeAudit, writePlatformAudit } from '@/core/audit';
import {
  canGrantRole,
  defaultPermissions,
  ORG_WIDE_ROLES,
  ROLE_KEYS,
  type Permission,
  type RoleKey,
} from '@/core/auth/permissions';
import { hashSecret, verifySecret } from '@/core/auth/passwords';
import { newTotpSecret, openSecret, sealSecret, verifyTotp } from '@/core/auth/totp';
import { authProvider } from '@/core/auth/provider';
import { db, isUniqueViolation, one, rawSql, withTx, type Conn, type Tx } from '@/core/db';
import { env } from '@/core/env';
import { AppError, forbidden, notFound } from '@/core/errors';
import { newId } from '@/core/ids';
import type { TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { memberships, orgRoles, profiles, staffPins, supportSessions } from './schema';

export type MembershipRow = typeof memberships.$inferSelect;

const ROLE_NAMES: Record<RoleKey, string> = {
  org_owner: 'Owner',
  org_admin: 'Admin',
  branch_manager: 'Manager',
  cashier: 'Cashier',
  waiter: 'Waiter',
  kitchen: 'Kitchen',
  kitchen_device: 'Kitchen screen',
};

/** Default permissions are copied per org so each restaurant can adjust its own later. */
export async function seedRoles(tx: Tx, orgId: string): Promise<void> {
  await tx
    .insert(orgRoles)
    .values(ROLE_KEYS.map((key) => ({ orgId, key, name: ROLE_NAMES[key], permissions: defaultPermissions(key) })));
}

// ── Membership resolution (runs before a TenantContext exists) ──────────────
export interface Access {
  membershipId: string;
  roleKey: string;
  branchId: string | null;
  permissions: string[];
  name: string;
}

/** Every active membership of a user in an org, with permissions. */
export async function accessIn(userId: string, orgId: string): Promise<Access[]> {
  const rows = await db()
    .select({
      id: memberships.id,
      roleKey: memberships.roleKey,
      branchId: memberships.branchId,
      permissions: orgRoles.permissions,
      name: profiles.displayName,
    })
    .from(memberships)
    .innerJoin(orgRoles, and(eq(orgRoles.orgId, memberships.orgId), eq(orgRoles.key, memberships.roleKey)))
    .leftJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(and(eq(memberships.userId, userId), eq(memberships.orgId, orgId), eq(memberships.status, 'active')));
  return rows.map((r) => ({
    membershipId: r.id,
    roleKey: r.roleKey,
    branchId: r.branchId,
    permissions: r.permissions,
    name: r.name ?? '',
  }));
}

export async function membershipsOf(userId: string): Promise<MembershipRow[]> {
  return db()
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active')));
}

export async function findUsername(orgId: string, username: string): Promise<{ userId: string } | null> {
  const [row] = await db()
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.orgId, orgId),
        eq(sql`lower(${memberships.username})`, username.trim().toLowerCase()),
        eq(memberships.status, 'active'),
      ),
    );
  return row ?? null;
}

/** Login address for staff without email. Never shown in the UI (§6.1). */
export const syntheticEmail = (id: string): string => `u_${id}@${env().STAFF_EMAIL_DOMAIN}`;

// ── Staff management ────────────────────────────────────────────────────────
export interface NewStaff {
  displayName: string;
  roleKey: RoleKey;
  branchId: string | null;
  email?: string | null;
  username?: string | null;
  password: string;
  pin?: string | null;
  phone?: string | null;
}

/** Creates the login, then the profile and membership. Used by admin screens, the wizard and seeds. */
export async function provisionStaff(
  tx: Tx,
  orgId: string,
  input: NewStaff,
  createdBy: string | null,
): Promise<{ userId: string; membershipId: string }> {
  if (!input.email && !input.username) throw new AppError('VALIDATION', 'An email or a username is needed');
  if (input.password.length < 8) throw new AppError('VALIDATION', 'Password needs at least 8 characters');
  if (!ORG_WIDE_ROLES.includes(input.roleKey) && !input.branchId)
    throw new AppError('VALIDATION', 'Choose a branch for this role');
  if (input.username && !/^[a-zA-Z0-9._-]{2,32}$/.test(input.username))
    throw new AppError('VALIDATION', 'Username: 2–32 letters, digits, dot, dash or underscore');
  const auth = authProvider();
  const email = input.email?.trim().toLowerCase() || syntheticEmail(newId().replace(/-/g, '').slice(0, 20));
  // An owner with two restaurants keeps one login.
  const existing = input.email ? await auth.findUserByEmail(email) : null;
  const userId = existing ?? (await auth.createUser({ email, password: input.password }));
  try {
    await tx
      .insert(profiles)
      .values({ userId, displayName: input.displayName, phone: input.phone ?? null })
      .onConflictDoNothing();
    const [m] = await tx
      .insert(memberships)
      .values({
        userId,
        orgId,
        branchId: input.branchId,
        roleKey: input.roleKey,
        username: input.username || null,
        createdBy,
      })
      .returning();
    if (input.pin) await writePin(tx, orgId, userId, input.pin);
    return { userId, membershipId: m.id };
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('DUPLICATE', 'This username or person is already on the team');
    throw e;
  }
}

function assertMayManage(ctx: TenantContext, target: { roleKey: string; branchId: string | null }): void {
  const a = ctx.actor;
  if (a.type === 'platform' || a.type === 'system') return;
  if (a.type !== 'staff' || !canGrantRole(a.roleKey, target.roleKey as RoleKey))
    throw forbidden('You cannot manage this role');
  // Managers work only inside their own branch (Appendix B).
  if (a.roleKey === 'branch_manager' && target.branchId !== ctx.branchId)
    throw forbidden('You can manage only your own branch');
}

export async function createStaff(
  ctx: TenantContext,
  input: NewStaff,
): Promise<{ userId: string; membershipId: string }> {
  assertMayManage(ctx, { roleKey: input.roleKey, branchId: input.branchId });
  return withTx(async (tx) => {
    const made = await provisionStaff(tx, ctx.orgId, input, ctx.actor.type === 'staff' ? ctx.actor.userId : null);
    await writeAudit(tx, ctx, {
      action: 'staff.create',
      entityType: 'membership',
      entityId: made.membershipId,
      after: {
        name: input.displayName,
        role: input.roleKey,
        branchId: input.branchId,
        username: input.username ?? null,
      },
    });
    return made;
  });
}

async function loadMembership(conn: Conn, ctx: TenantContext, membershipId: string): Promise<MembershipRow> {
  const rows = await conn
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.id, membershipId)));
  return one(rows, 'Staff member not found');
}

async function guardTarget(conn: Conn, ctx: TenantContext, membershipId: string): Promise<MembershipRow> {
  const m = await loadMembership(conn, ctx, membershipId);
  assertMayManage(ctx, m);
  return m;
}

export async function setStaffActive(ctx: TenantContext, membershipId: string, active: boolean): Promise<void> {
  const userId = await withTx(async (tx) => {
    const m = await guardTarget(tx, ctx, membershipId);
    if (ctx.actor.type === 'staff' && m.userId === ctx.actor.userId) throw forbidden('You cannot deactivate yourself');
    if (!active && m.roleKey === 'org_owner') {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(memberships)
        .where(
          and(eq(memberships.orgId, ctx.orgId), eq(memberships.roleKey, 'org_owner'), eq(memberships.status, 'active')),
        );
      if (n <= 1) throw new AppError('VALIDATION', 'A restaurant needs at least one active owner');
    }
    await tx
      .update(memberships)
      .set({ status: active ? 'active' : 'disabled' })
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.id, membershipId)));
    await writeAudit(tx, ctx, {
      action: active ? 'staff.activate' : 'staff.deactivate',
      entityType: 'membership',
      entityId: membershipId,
    });
    return m.userId;
  });
  // The membership check already blocks every request; this also ends the login itself
  // when the person has no other active membership anywhere.
  if (active) await authProvider().enable(userId);
  else if ((await membershipsOf(userId)).length === 0) await authProvider().disable(userId);
}

export async function updateStaff(
  ctx: TenantContext,
  membershipId: string,
  patch: { displayName?: string; roleKey?: RoleKey; branchId?: string | null },
): Promise<void> {
  await withTx(async (tx) => {
    const m = await guardTarget(tx, ctx, membershipId);
    const roleKey = patch.roleKey ?? (m.roleKey as RoleKey);
    const branchId = patch.branchId === undefined ? m.branchId : patch.branchId;
    assertMayManage(ctx, { roleKey, branchId });
    if (!ORG_WIDE_ROLES.includes(roleKey) && !branchId)
      throw new AppError('VALIDATION', 'Choose a branch for this role');
    await tx
      .update(memberships)
      .set({ roleKey, branchId })
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.id, membershipId)));
    if (patch.displayName)
      await tx.update(profiles).set({ displayName: patch.displayName }).where(eq(profiles.userId, m.userId));
    await writeAudit(tx, ctx, {
      action: 'staff.update',
      entityType: 'membership',
      entityId: membershipId,
      before: { roleKey: m.roleKey, branchId: m.branchId },
      after: { roleKey, branchId },
    });
  });
}

export async function resetStaffPassword(ctx: TenantContext, membershipId: string, password: string): Promise<void> {
  if (password.length < 8) throw new AppError('VALIDATION', 'Password needs at least 8 characters');
  const m = await guardTarget(db(), ctx, membershipId);
  // A person who also works for another restaurant manages their own password.
  const elsewhere = (await membershipsOf(m.userId)).some((x) => x.orgId !== ctx.orgId);
  if (elsewhere) throw forbidden('This person also works for another restaurant and must change their own password');
  await authProvider().setPassword(m.userId, password);
  await withTx((tx) =>
    writeAudit(tx, ctx, { action: 'staff.password_reset', entityType: 'membership', entityId: membershipId }),
  );
}

export async function listStaff(ctx: TenantContext) {
  const own = ctx.actor.type === 'staff' && ctx.actor.roleKey === 'branch_manager';
  return db()
    .select({
      membershipId: memberships.id,
      userId: memberships.userId,
      name: profiles.displayName,
      roleKey: memberships.roleKey,
      branchId: memberships.branchId,
      username: memberships.username,
      status: memberships.status,
      createdAt: memberships.createdAt,
      hasPin: sql<boolean>`exists (select 1 from staff_pins p where p.org_id = ${memberships.orgId} and p.user_id = ${memberships.userId})`,
      twoStep: sql<boolean>`${profiles.totpConfirmedAt} is not null`,
    })
    .from(memberships)
    .leftJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(and(eq(memberships.orgId, ctx.orgId), own ? eq(memberships.branchId, ctx.branchId as string) : undefined))
    .orderBy(asc(memberships.status), asc(profiles.displayName));
}

/**
 * Who gets the owner's daily summary for a branch (D-71): active owners and admins of the restaurant, and the
 * branch's managers. Email only for people who log in with a real one (not the made-up address behind a username).
 */
export async function summaryRecipients(
  orgId: string,
  branchId: string,
): Promise<{ userId: string; name: string; email: string | null; phone: string | null }[]> {
  const rows = await rawSql()<{ user_id: string; name: string | null; email: string | null; phone: string | null }[]>`
    select m.user_id, p.display_name as name, u.email, p.phone from memberships m
    left join profiles p on p.user_id = m.user_id left join auth.users u on u.id = m.user_id
    where m.org_id = ${orgId} and m.status = 'active'
      and (m.role_key in ('org_owner', 'org_admin') or (m.role_key = 'branch_manager' and m.branch_id = ${branchId}))`;
  const fake = `@${env().STAFF_EMAIL_DOMAIN}`.toLowerCase();
  return rows.map((r) => ({
    userId: r.user_id,
    name: r.name ?? '',
    email: r.email && !r.email.toLowerCase().endsWith(fake) ? r.email : null,
    phone: r.phone,
  }));
}

export async function countStaff(orgId: string): Promise<number> {
  const [{ n }] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.status, 'active')));
  return n;
}

/** People who can work in this branch: used for assignment, presence and reports. */
export async function branchStaff(
  ctx: TenantContext,
  conn: Conn = db(),
): Promise<{ userId: string; name: string; roleKey: string }[]> {
  const rows = await conn
    .select({ userId: memberships.userId, name: profiles.displayName, roleKey: memberships.roleKey })
    .from(memberships)
    .leftJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(
      and(
        eq(memberships.orgId, ctx.orgId),
        eq(memberships.status, 'active'),
        or(isNull(memberships.branchId), eq(memberships.branchId, ctx.branchId as string)),
      ),
    );
  return rows.map((r) => ({ ...r, name: r.name ?? '' }));
}

export async function staffNames(
  ctx: TenantContext,
  userIds: string[],
  conn: Conn = db(),
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await conn
    .select({ userId: profiles.userId, name: profiles.displayName })
    .from(profiles)
    .innerJoin(memberships, and(eq(memberships.userId, profiles.userId), eq(memberships.orgId, ctx.orgId)))
    .where(inArray(profiles.userId, ids));
  return new Map(rows.map((r) => [r.userId, r.name]));
}

// ── PIN lock ────────────────────────────────────────────────────────────────
async function writePin(conn: Conn, orgId: string, userId: string, pin: string): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) throw new AppError('VALIDATION', 'PIN must be 4 to 6 digits');
  const pinHash = await hashSecret(pin);
  await conn
    .insert(staffPins)
    .values({ orgId, userId, pinHash })
    .onConflictDoUpdate({
      target: [staffPins.orgId, staffPins.userId],
      set: { pinHash, failedAttempts: 0, lockedUntil: null },
    });
}

export async function setOwnPin(ctx: TenantContext, pin: string): Promise<void> {
  if (ctx.actor.type !== 'staff') throw forbidden();
  const userId = ctx.actor.userId;
  await withTx(async (tx) => {
    await writePin(tx, ctx.orgId, userId, pin);
    await writeAudit(tx, ctx, { action: 'staff.pin_set', entityType: 'profile', entityId: userId });
  });
}

export async function hasPin(ctx: TenantContext): Promise<boolean> {
  if (ctx.actor.type !== 'staff') return false;
  const rows = await db()
    .select({ userId: staffPins.userId })
    .from(staffPins)
    .where(and(eq(staffPins.orgId, ctx.orgId), eq(staffPins.userId, ctx.actor.userId)));
  return rows.length > 0;
}

/** Five wrong PINs lock unlocking for five minutes. */
export async function checkPin(ctx: TenantContext, pin: string): Promise<boolean> {
  if (ctx.actor.type !== 'staff') throw forbidden();
  return pinMatches(ctx.orgId, ctx.actor.userId, pin);
}

/**
 * Someone else's PIN, typed on a shared clock-in screen (D-77). Same lock as unlocking: five wrong PINs lock that
 * person's PIN for five minutes, so guessing on a shared tablet gets nowhere.
 */
export async function checkPinOf(ctx: TenantContext, userId: string, pin: string): Promise<boolean> {
  return pinMatches(ctx.orgId, userId, pin);
}

async function pinMatches(orgId: string, userId: string, pin: string): Promise<boolean> {
  const where = and(eq(staffPins.orgId, orgId), eq(staffPins.userId, userId));
  const [row] = await db().select().from(staffPins).where(where);
  if (!row) throw notFound('No PIN set');
  const now = clock.now();
  if (row.lockedUntil && row.lockedUntil > now)
    throw new AppError('LOCKED', 'Too many wrong PINs', { until: row.lockedUntil });
  const ok = await verifySecret(pin, row.pinHash);
  const failed = ok ? 0 : row.failedAttempts + 1;
  await db()
    .update(staffPins)
    .set({ failedAttempts: failed % 5, lockedUntil: failed >= 5 ? new Date(now.getTime() + 300_000) : null })
    .where(where);
  return ok;
}

// ── Support sessions ────────────────────────────────────────────────────────
export const SUPPORT_MINUTES = 60;

export async function startSupportSession(actor: { userId: string; name: string }, orgId: string, reason: string) {
  if (reason.trim().length < 5) throw new AppError('REASON_REQUIRED');
  return withTx(async (tx) => {
    const now = clock.now();
    const [row] = await tx
      .insert(supportSessions)
      .values({
        platformUserId: actor.userId,
        orgId,
        reason: reason.trim(),
        startedAt: now,
        expiresAt: new Date(now.getTime() + SUPPORT_MINUTES * 60_000),
      })
      .returning();
    await writePlatformAudit(tx, actor, {
      action: 'support.start',
      entityType: 'support_session',
      entityId: row.id,
      orgId,
      reason,
    });
    return row;
  });
}

export async function endSupportSession(actor: { userId: string; name: string }, orgId: string): Promise<void> {
  await withTx(async (tx) => {
    const rows = await tx
      .update(supportSessions)
      .set({ endedAt: clock.now() })
      .where(
        and(
          eq(supportSessions.platformUserId, actor.userId),
          eq(supportSessions.orgId, orgId),
          isNull(supportSessions.endedAt),
        ),
      )
      .returning();
    for (const r of rows)
      await writePlatformAudit(tx, actor, {
        action: 'support.end',
        entityType: 'support_session',
        entityId: r.id,
        orgId,
      });
  });
}

export async function activeSupportSession(platformUserId: string, orgId: string) {
  const [row] = await db()
    .select()
    .from(supportSessions)
    .where(
      and(
        eq(supportSessions.platformUserId, platformUserId),
        eq(supportSessions.orgId, orgId),
        isNull(supportSessions.endedAt),
        gt(supportSessions.expiresAt, clock.now()),
      ),
    );
  return row ?? null;
}

export async function setOwnLocale(userId: string, locale: 'en' | 'ur'): Promise<void> {
  await db().update(profiles).set({ locale }).where(eq(profiles.userId, userId));
}

export async function ensureProfile(userId: string, displayName: string): Promise<void> {
  await db().insert(profiles).values({ userId, displayName }).onConflictDoNothing();
}

export async function getProfile(userId: string) {
  return (await db().select().from(profiles).where(eq(profiles.userId, userId)))[0] ?? null;
}

export async function rolePermissions(orgId: string, roleKey: string, conn: Conn = db()): Promise<Permission[]> {
  const [row] = await conn
    .select({ p: orgRoles.permissions })
    .from(orgRoles)
    .where(and(eq(orgRoles.orgId, orgId), eq(orgRoles.key, roleKey)));
  return (row?.p ?? []) as Permission[];
}

/** One active member holding a role in a branch; used by demo panes and tests. */
export async function memberWithRole(
  orgId: string,
  branchId: string,
  roleKey: RoleKey,
  nth = 0,
): Promise<{ userId: string; membershipId: string } | null> {
  const rows = await db()
    .select({ userId: memberships.userId, membershipId: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.orgId, orgId),
        eq(memberships.roleKey, roleKey),
        eq(memberships.status, 'active'),
        or(isNull(memberships.branchId), eq(memberships.branchId, branchId)),
      ),
    )
    .orderBy(asc(memberships.createdAt), asc(memberships.id));
  return rows[nth] ?? null;
}

// ── Two-step login (D-83) ───────────────────────────────────────────────────
type TwoStep = { totpSecret: string | null; totpConfirmedAt: Date | null; totpLastStep: number | null };

async function twoStepOf(userId: string, conn: Conn = db()): Promise<TwoStep | null> {
  const [row] = await conn
    .select({ totpSecret: profiles.totpSecret, totpConfirmedAt: profiles.totpConfirmedAt, totpLastStep: profiles.totpLastStep })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row ?? null;
}

/** True when this person has turned on two-step login. */
export async function twoStepOn(userId: string): Promise<boolean> {
  return Boolean((await twoStepOf(userId))?.totpConfirmedAt);
}

/** Starts setting it up: a new secret, kept sealed and unconfirmed until a code from the app proves it. */
export async function startTwoStep(userId: string): Promise<string> {
  if (await twoStepOn(userId)) throw new AppError('CONFLICT', 'Two-step login is already on');
  const secret = newTotpSecret();
  await db()
    .update(profiles)
    .set({ totpSecret: sealSecret(env().GUEST_COOKIE_SECRET, secret), totpLastStep: null, updatedAt: clock.now() })
    .where(eq(profiles.userId, userId));
  return secret;
}

/** Checks a code from the authenticator app. Each code works once. Turns it on the first time. */
export async function checkTwoStep(userId: string, code: string): Promise<boolean> {
  const row = await twoStepOf(userId);
  if (!row?.totpSecret) throw new AppError('CONFLICT', 'Set up two-step login first');
  const step = verifyTotp(openSecret(env().GUEST_COOKIE_SECRET, row.totpSecret), code, clock.now(), row.totpLastStep);
  if (step === null) return false;
  const [won] = await db()
    .update(profiles)
    .set({ totpLastStep: step, totpConfirmedAt: row.totpConfirmedAt ?? clock.now(), updatedAt: clock.now() })
    .where(and(eq(profiles.userId, userId), row.totpLastStep === null ? isNull(profiles.totpLastStep) : lt(profiles.totpLastStep, step)))
    .returning({ userId: profiles.userId });
  return Boolean(won);
}

async function clearTwoStep(conn: Conn, userId: string): Promise<void> {
  await conn
    .update(profiles)
    .set({ totpSecret: null, totpConfirmedAt: null, totpLastStep: null, updatedAt: clock.now() })
    .where(eq(profiles.userId, userId));
}

/** The person turns it off with a current code (so a stolen open session cannot). */
export async function turnOffTwoStep(ctx: TenantContext, code: string): Promise<void> {
  if (ctx.actor.type !== 'staff') throw forbidden();
  const userId = ctx.actor.userId;
  if (!(await checkTwoStep(userId, code))) throw new AppError('WRONG_PIN', 'Wrong code');
  await withTx(async (tx) => {
    await clearTwoStep(tx, userId);
    await writeAudit(tx, ctx, { action: 'staff.two_step_off', entityType: 'profile', entityId: userId });
  });
}

/** Someone lost their phone: an owner or admin (or a manager, for their own branch's staff) turns it off for them. */
export async function resetTwoStep(ctx: TenantContext, membershipId: string): Promise<void> {
  await withTx(async (tx) => {
    const m = await guardTarget(tx, ctx, membershipId);
    if ((await membershipsOf(m.userId)).some((x) => x.orgId !== ctx.orgId))
      throw forbidden('This person also works for another restaurant; ask support to reset it');
    await clearTwoStep(tx, m.userId);
    await writeAudit(tx, ctx, { action: 'staff.two_step_reset', entityType: 'membership', entityId: membershipId });
  });
}
