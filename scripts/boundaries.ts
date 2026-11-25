/** Runs the dependency linter on src, then proves it still catches a planted violation. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.resolve('node_modules/dependency-cruiser/bin/dependency-cruiser.mjs');

function run(root: string) {
  const r = spawnSync(process.execPath, [cli, '--config', '.dependency-cruiser.cjs', '--output-type', 'err', root], {
    env: { ...process.env, BOUNDARY_ROOT: root },
    encoding: 'utf8',
  });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
}

const main = run('src');
process.stdout.write(main.out);
if (main.code !== 0) process.exit(main.code);

const fixture = run('tests/fixtures/boundary-violation/src');
const expected = ['module-public-api-only', 'core-imports-no-module'];
const missing = expected.filter((rule) => !fixture.out.includes(rule));
if (fixture.code === 0 || missing.length) {
  console.error(`Boundary linter self-test FAILED. Rules not triggered: ${missing.join(', ') || 'all'}\n${fixture.out}`);
  process.exit(1);
}
console.log(`Boundary self-test passed: planted violations caught (${expected.join(', ')}).`);
