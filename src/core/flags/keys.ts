/** Feature flags (§3.5). Safe in the browser. */
export const FLAG_KEYS = [
  'ordering.qr',
  'ordering.takeaway',
  'kitchen.stations',
  'kitchen.print',
  'service.requests',
  'service.tasks',
  'service.web_push',
  'billing.enabled',
  'billing.guest_view',
  'billing.split',
  'payments.static_qr',
  'payments.provider',
  'ai.assistant',
  'ai.menu_import',
  'ai.voice',
  'analytics.reports',
  'guest.feedback',
  'menu.deals',
  'loyalty.stamps',
  'inventory.stock',
  'branches.multi',
  'notifications.external',
] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export const isFlagKey = (k: string): k is FlagKey => (FLAG_KEYS as readonly string[]).includes(k);
