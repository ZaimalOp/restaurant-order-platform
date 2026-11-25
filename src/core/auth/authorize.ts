import { AppError } from '../errors';
import { isEnabled, MODULE_FLAGS, type FlagKey, type OptionalModule } from '../flags';
import type { TenantContext } from '../tenant';
import type { Permission } from './permissions';

export interface AuthorizeOptions {
  module?: OptionalModule;
  flag?: FlagKey;
  access?: 'read' | 'write';
}

export function can(ctx: TenantContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

/** Suspended or cancelled orgs are read-only for staff and closed for guests (§3.2). */
export function assertOrgWritable(ctx: TenantContext): void {
  if (ctx.org.status === 'suspended' || ctx.org.status === 'cancelled') throw new AppError('ORG_SUSPENDED');
}

export async function assertModule(ctx: TenantContext, opts: AuthorizeOptions): Promise<void> {
  const flag = opts.flag ?? (opts.module ? MODULE_FLAGS[opts.module] : undefined);
  if (flag && !(await isEnabled(ctx, flag))) throw new AppError('MODULE_DISABLED', `${flag} is off for this branch`, { flag });
}

/**
 * The one authorization check (§6.3), in this order:
 * authenticated → membership for org/branch → permission → module enabled → org not suspended (writes).
 * Membership is proven by the context itself: it cannot be built without one.
 */
export async function authorize(ctx: TenantContext, permission: Permission | null, opts: AuthorizeOptions = {}): Promise<void> {
  if (ctx.actor.type === 'guest') throw new AppError('FORBIDDEN', 'Guests cannot use staff operations');
  if (permission && ctx.actor.type !== 'system' && !can(ctx, permission)) throw new AppError('FORBIDDEN', `Missing permission ${permission}`);
  await assertModule(ctx, opts);
  if ((opts.access ?? 'write') === 'write') assertOrgWritable(ctx);
}
