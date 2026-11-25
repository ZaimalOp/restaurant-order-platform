import type { PlatformOps } from './platform';
import type { StaffOps } from './staff';

/** Feeds the operation registry's types to the browser client (type-only, nothing ships). */
declare module '@/core/client/types' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merging
  interface StaffRegistry extends StaffOps {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merging
  interface PlatformRegistry extends PlatformOps {}
}
