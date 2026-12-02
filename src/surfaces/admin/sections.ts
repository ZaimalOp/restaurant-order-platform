export const ADMIN_SECTIONS = [
  'start',
  'menu',
  'deals',
  'stock',
  'availability',
  'import',
  'tables',
  'stations',
  'settings',
  'hours',
  'taxes',
  'payments',
  'ai',
  'team',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];
export const isAdminSection = (s: string): s is AdminSection => (ADMIN_SECTIONS as readonly string[]).includes(s);

export const ORG_SECTIONS = ['overview', 'branches', 'branding', 'modules', 'subscription', 'audit'] as const;
export type OrgSection = (typeof ORG_SECTIONS)[number];
export const isOrgSection = (s: string): s is OrgSection => (ORG_SECTIONS as readonly string[]).includes(s);
