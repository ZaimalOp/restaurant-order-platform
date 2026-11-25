/**
 * pnpm check: typecheck + lint + boundaries + unit + integration + isolation (masterplan §21.5).
 * Database suites that cannot run are reported as SKIPPED, never as passed.
 */
import { spawnSync } from 'node:child_process';

import { startPg } from './lib-pg';

type Result = 'passed' | 'FAILED' | 'SKIPPED';
const results: [string, Result, string?][] = [];
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function run(name: string, args: string[]): void {
  console.log(`\n── ${name} ${'─'.repeat(Math.max(0, 60 - name.length))}`);
  const r = spawnSync(pnpm, ['-s', ...args], { stdio: 'inherit', shell: process.platform === 'win32' });
  results.push([name, r.status === 0 ? 'passed' : 'FAILED']);
}

run('typecheck', ['typecheck']);
run('lint', ['lint']);
run('boundaries', ['boundaries']);
run('unit', ['test:unit']);

let database: string | true = true;
if (!process.env.CI_POSTGRES) {
  try {
    await startPg();
  } catch (e) {
    database = e instanceof Error ? e.message : String(e);
  }
}
if (database === true) {
  run('integration', ['test:integration']);
  run('isolation', ['test:isolation']);
} else {
  results.push(['integration', 'SKIPPED', database], ['isolation', 'SKIPPED', database]);
}

console.log('\n── summary ───────────────────────────────────────────────────');
for (const [name, r, why] of results) console.log(`${r.padEnd(8)} ${name}${why ? ` — ${why}` : ''}`);
const failed = results.some(([, r]) => r === 'FAILED');
const skipped = results.some(([, r]) => r === 'SKIPPED');
console.log(failed ? '\nCHECK FAILED' : skipped ? '\nCHECK INCOMPLETE: some suites were skipped' : '\nCHECK PASSED');
process.exit(failed ? 1 : 0);
