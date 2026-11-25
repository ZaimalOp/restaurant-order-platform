/**
 * pnpm cloud:password — puts the Supabase database password into both addresses of .env.live, correctly written, and tries them.
 * Uses the password already pasted into either address; `--ask` asks for it instead. Never prints it.
 * `--copy` puts the finished DATABASE_URL on the clipboard, to paste into Vercel.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

import postgres from 'postgres';

import { passwordIn, withPassword } from './lib-cloud';

const KEYS = ['DIRECT_DATABASE_URL', 'DATABASE_URL'] as const;
const file = readFileSync('.env.live', 'utf8');
const value = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(file)?.[1].trim() ?? '';

async function ask(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const quiet = rl as unknown as { _writeToOutput: (s: string) => void };
  process.stdout.write('Database password (it stays invisible): ');
  quiet._writeToOutput = () => {};
  return new Promise((done) => rl.question('', (a) => (rl.close(), process.stdout.write('\n'), done(a.trim()))));
}

async function tryIt(url: string): Promise<string | null> {
  const sql = postgres(url, { max: 1, prepare: false, ssl: 'require', connect_timeout: 20, onnotice: () => {} });
  try {
    await sql`select 1`;
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const password = process.argv.includes('--ask') ? await ask() : (KEYS.map((k) => passwordIn(value(k))).find(Boolean) ?? null);
if (!password) {
  console.log('No password found in .env.live. Run: pnpm cloud:password --ask');
  process.exit(1);
}
const fixed = Object.fromEntries(KEYS.map((k) => [k, withPassword(value(k), password)]));
for (const k of KEYS) {
  const problem = await tryIt(fixed[k]);
  if (problem) {
    console.log(`  PROBLEM ${k}: ${problem}\nNothing was changed. Try: pnpm cloud:password --ask`);
    process.exit(1);
  }
  console.log(`  ok      ${k} connects`);
}
writeFileSync('.env.live', KEYS.reduce((t, k) => t.replace(new RegExp(`^${k}=.*$`, 'm'), () => `${k}=${fixed[k]}`), file));
console.log('Both addresses in .env.live are right now. If Notepad has the file open, close it without saving.');
if (process.argv.includes('--copy')) {
  const copied = spawnSync('clip', { input: fixed.DATABASE_URL });
  console.log(copied.status === 0 ? 'DATABASE_URL is on the clipboard: paste it into Vercel.' : 'Could not copy; open .env.live and copy DATABASE_URL by hand.');
}
