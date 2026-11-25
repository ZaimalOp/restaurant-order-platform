import 'server-only';
import '@/core/outbox/jobs';

import { registerFlagSources } from '@/core/flags';
import { registerContextFactory } from '@/core/outbox';
import { branchFlags, orgFlags } from '@/modules/config';
import { killedFlags, planFlags } from '@/modules/platform';
import { backgroundContext } from '@/pipeline/context';
import { registerPipeline } from '@/pipeline/register';

/** Composition root (D-11): the one place where modules plug into core. Import it before serving anything. */
let done = false;
export function bootstrap(): void {
  if (done) return;
  done = true;
  registerFlagSources({ plan: planFlags, org: orgFlags, branch: branchFlags, killed: killedFlags });
  registerContextFactory((orgId, branchId) => backgroundContext(orgId, branchId));
  registerPipeline();
}
bootstrap();
