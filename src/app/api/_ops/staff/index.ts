import { insightOps } from './insight';
import { managementOps } from './management';
import { officeOps } from './office';
import { setupOps } from './setup';
import { operationOps } from './operations';

/** Every staff operation. Adding one here makes it routable, typed in the browser and isolation-tested. */
export const staffOps = { ...operationOps, ...managementOps, ...insightOps, ...officeOps, ...setupOps };
export type StaffOps = typeof staffOps;
