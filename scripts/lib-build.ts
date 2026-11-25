import { spawnSync } from 'node:child_process';

const CRASHES = new Set([3221226505, -1073740791]);

/**
 * `next build` for this computer. Node 26 on Windows sometimes aborts a finished build worker
 * ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"): the work is fine, only the exit fails,
 * so a crash of exactly that kind is tried again. Any other failure is reported at once.
 */
export function buildLocally(extra: Partial<NodeJS.ProcessEnv> = {}): boolean {
  const small = !process.env.CI;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...extra,
    NODE_ENV: 'production',
    ...(small
      ? {
          // Keeps the build inside a small laptop's memory; `pnpm check` already type-checks.
          NODE_OPTIONS: process.env.NODE_OPTIONS ?? '--max-old-space-size=1200',
          BUILD_CPUS: process.env.BUILD_CPUS ?? '1',
          SKIP_BUILD_TYPECHECK: process.env.SKIP_BUILD_TYPECHECK ?? '1',
        }
      : {}),
  };
  for (let attempt = 1; attempt <= (process.platform === 'win32' ? 6 : 1); attempt++) {
    const r = spawnSync('pnpm', ['exec', 'next', 'build'], { env, shell: process.platform === 'win32', encoding: 'utf8', maxBuffer: 50_000_000 });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    if (r.status === 0) {
      console.log(`Built${attempt > 1 ? ` (attempt ${attempt})` : ''}`);
      return true;
    }
    const crashed = CRASHES.has(r.status ?? 0) || /exited with code: 3221226505|UV_HANDLE_CLOSING|out of memory/i.test(out);
    if (!crashed) {
      console.error(out);
      return false;
    }
    console.log(`Build worker crashed on exit (attempt ${attempt}), trying again`);
  }
  return false;
}
