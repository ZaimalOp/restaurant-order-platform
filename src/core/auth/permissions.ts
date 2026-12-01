/** Default permission matrix (Appendix B). Copied into `org_roles` when an org is created. Safe in the browser. */
export const ROLE_KEYS = [
  'org_owner',
  'org_admin',
  'branch_manager',
  'cashier',
  'waiter',
  'kitchen',
  'kitchen_device',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];
export const PLATFORM_ROLES = ['platform_admin', 'platform_support'] as const;

const O = 'org_owner';
const A = 'org_admin';
const M = 'branch_manager';
const C = 'cashier';
const W = 'waiter';
const K = 'kitchen';
const D = 'kitchen_device';

export const PERMISSION_MATRIX = {
  'org.settings.edit': [O, A],
  'org.branches.manage': [O, A],
  'org.staff.manage': [O, A, M],
  'org.subscription.view': [O],
  'menu.view': [O, A, M, C, W, K, D],
  'menu.edit': [O, A, M],
  'menu.publish': [O, A, M],
  'menu.availability': [O, A, M, C, K, D],
  'floor.manage': [O, A, M],
  'settings.workflow.edit': [O, A, M],
  'settings.tax.edit': [O, A],
  'settings.payments.edit': [O, A],
  'settings.ai.edit': [O, A, M],
  'session.open': [O, A, M, C, W],
  'session.approve': [O, A, M, C, W],
  'session.move': [O, A, M, C],
  'session.close': [O, A, M, C],
  'session.override': [O, A, M],
  'order.create': [O, A, M, C, W],
  'order.cancel': [O, A, M, C],
  'order.reject': [O, A, M, K, D],
  'kitchen.view': [O, A, M, K, D],
  'kitchen.update': [O, A, M, K, D],
  'task.view': [O, A, M, C, W],
  'task.update': [O, A, M, C, W],
  'task.assign': [O, A, M],
  'request.handle': [O, A, M, C, W],
  'guest.block': [O, A, M],
  'bill.view': [O, A, M, C, W],
  'bill.issue': [O, A, M, C],
  'bill.discount': [O, A, M, C],
  'bill.reopen': [O, A, M],
  'bill.void': [O, A, M],
  'payment.record': [O, A, M, C],
  'payment.verify': [O, A, M, C],
  'payment.refund': [O, A],
  'analytics.view': [O, A, M],
  'analytics.export': [O, A],
  'audit.view': [O, A],
  'ai.menu_import': [O, A, M],
  /** Back office (D-68): expenses, suppliers, supplier bills, profit. */
  'finance.manage': [O, A, M],
} as const satisfies Record<string, readonly RoleKey[]>;

export type Permission = keyof typeof PERMISSION_MATRIX;
export const PERMISSIONS = Object.keys(PERMISSION_MATRIX) as Permission[];

export function defaultPermissions(role: RoleKey): Permission[] {
  return PERMISSIONS.filter((p) => (PERMISSION_MATRIX[p] as readonly string[]).includes(role));
}

/** Roles that act on every branch of the org. */
export const ORG_WIDE_ROLES: readonly RoleKey[] = [O, A];

const RANK: Record<RoleKey, number> = {
  org_owner: 5,
  org_admin: 4,
  branch_manager: 3,
  cashier: 2,
  waiter: 1,
  kitchen: 1,
  kitchen_device: 1,
};

/** D-23: nobody can grant a role equal to or above their own (owners may add another owner or admin). */
export function canGrantRole(granter: string, target: RoleKey): boolean {
  if (granter === 'org_owner') return true;
  const g = RANK[granter as RoleKey];
  return g !== undefined && RANK[target] < g;
}

/** Where each role lands after login. */
export function landingScreen(role: string): 'admin' | 'floor' | 'cashier' | 'waiter' | 'kitchen' {
  switch (role) {
    case 'org_owner':
    case 'org_admin':
      return 'admin';
    case 'branch_manager':
      return 'floor';
    case 'cashier':
      return 'cashier';
    case 'waiter':
      return 'waiter';
    default:
      return 'kitchen';
  }
}
