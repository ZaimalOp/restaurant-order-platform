import type { z } from 'zod';

import type { Permission } from '@/core/auth/permissions';
import type { FlagKey, OptionalModule } from '@/core/flags';
import type { BranchContext, TenantContext } from '@/core/tenant';

/**
 * An operation is one server entry point: permission, module, input schema and handler in one place.
 * The same registry drives the HTTP routes, the typed browser client and the isolation suite, so an
 * operation cannot exist without being isolation-tested (§21.3).
 */
export interface StaffOp<I extends z.ZodType, O, S extends 'org' | 'branch'> {
  scope: S;
  kind: 'query' | 'command';
  /** null = any member of this restaurant or branch. */
  permission: Permission | null;
  module?: OptionalModule;
  flag?: FlagKey;
  input: I;
  /** Input fields that name an entity; the isolation suite fills them with another tenant's ids. */
  refs?: Record<string, RefKind>;
  run(ctx: S extends 'branch' ? BranchContext : TenantContext, input: z.output<I>): Promise<O>;
}

export type RefKind =
  | 'membership'
  | 'branch'
  | 'category'
  | 'item'
  | 'variant'
  | 'modifierGroup'
  | 'modifierOption'
  | 'station'
  | 'area'
  | 'table'
  | 'visit'
  | 'guest'
  | 'order'
  | 'orderItem'
  | 'ticket'
  | 'ticketItem'
  | 'request'
  | 'task'
  | 'user'
  | 'bill'
  | 'adjustment'
  | 'attempt'
  | 'taxProfile'
  | 'paymentMethod'
  | 'faq'
  | 'importJob'
  | 'deal'
  | 'stockItem'
  | 'expense'
  | 'expenseCategory'
  | 'recurringExpense'
  | 'supplier'
  | 'purchase'
  | 'supplierPayment'
  | 'shift'
  | 'advance'
  | 'signup'
  | 'safetyUnit';

export function branchOp<I extends z.ZodType, O>(def: Omit<StaffOp<I, O, 'branch'>, 'scope'>): StaffOp<I, O, 'branch'> {
  return { scope: 'branch', ...def };
}
export function orgOp<I extends z.ZodType, O>(def: Omit<StaffOp<I, O, 'org'>, 'scope'>): StaffOp<I, O, 'org'> {
  return { scope: 'org', ...def };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registry erases per-operation types; the client re-derives them
export type AnyStaffOp = StaffOp<any, any, any>;
