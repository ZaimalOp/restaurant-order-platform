export const OFFICE_TABS = ['overview', 'summary', 'coach', 'expenses', 'stock', 'bills', 'suppliers', 'team', 'guests'] as const;
export type OfficeTab = (typeof OFFICE_TABS)[number];
export const isOfficeTab = (s: string): s is OfficeTab => (OFFICE_TABS as readonly string[]).includes(s);
