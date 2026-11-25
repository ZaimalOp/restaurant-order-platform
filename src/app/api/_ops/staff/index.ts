import { insightOps } from './insight';
import { managementOps } from './management';
import { operationOps } from './operations';

/** Every staff operation. Adding one here makes it routable, typed in the browser and isolation-tested. */
export const staffOps = { ...operationOps, ...managementOps, ...insightOps };
export type StaffOps = typeof staffOps;
