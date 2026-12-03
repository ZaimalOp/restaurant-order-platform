import { guestOps } from './guests';
import { insightOps } from './insight';
import { managementOps } from './management';
import { officeOps } from './office';
import { peopleOps } from './people';
import { safetyOps } from './safety';
import { setupOps } from './setup';
import { operationOps } from './operations';

/** Every staff operation. Adding one here makes it routable, typed in the browser and isolation-tested. */
export const staffOps = { ...operationOps, ...managementOps, ...insightOps, ...officeOps, ...peopleOps, ...guestOps, ...safetyOps, ...setupOps };
export type StaffOps = typeof staffOps;
