/**
 * Local PostgreSQL 17 for development and tests (D-03).
 * Uses the binaries shipped by `embedded-postgres`; nothing is installed system-wide.
 * The data directory lives outside the project, in a path without spaces.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, openSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, platform, arch } from 'node:os';
import path from 'node:path';
import net from 'node:net';

const require = createRequire(import.meta.url);

export const PG_PORT = Number(process.env.LOCAL_PG_PORT ?? 54329);
export const PG_USER = 'postgres';
export const PG_PASSWORD = 'postgres';
export const PG_ROOT =
  process.env.LOCAL_PG_DIR ??
  path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), '.local', 'share'), 'restaurant-platform-pg');
export const PG_DATA = path.join(PG_ROOT, 'data');
const PG_LOG = path.join(PG_ROOT, 'postgres.log');

export function localUrl(db: string): string {
  return `postgres://${PG_USER}:${PG_PASSWORD}@127.0.0.1:${PG_PORT}/${db}`;
}

function binDir(): string {
  const os = platform() === 'win32' ? 'windows' : platform();
  const pkg = `@embedded-postgres/${os}-${arch()}`;
  // The platform package is a dependency of embedded-postgres, not of this project.
  const main = require.resolve('embedded-postgres');
  const req = createRequire(main);
  const entry = req.resolve(pkg);
  return path.join(path.dirname(entry), '..', 'native', 'bin');
}

function bin(name: string): string {
  return path.join(binDir(), platform() === 'win32' ? `${name}.exe` : name);
}

export function portOpen(port = PG_PORT): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.once('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.once('error', () => resolve(false));
    s.setTimeout(1500, () => {
      s.destroy();
      resolve(false);
    });
  });
}

export function pgVersion(): string {
  return execFileSync(bin('postgres'), ['--version']).toString().trim();
}

export async function startPg(): Promise<'already-running' | 'started'> {
  if (await portOpen()) return 'already-running';
  mkdirSync(PG_ROOT, { recursive: true });
  if (!existsSync(path.join(PG_DATA, 'PG_VERSION'))) {
    rmSync(PG_DATA, { recursive: true, force: true });
    const pw = path.join(PG_ROOT, 'pw.txt');
    writeFileSync(pw, PG_PASSWORD);
    execFileSync(
      bin('initdb'),
      ['-D', PG_DATA, '-U', PG_USER, '--pwfile', pw, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C', '--no-instructions'],
      { stdio: 'pipe' },
    );
    rmSync(pw);
    const conf = path.join(PG_DATA, 'postgresql.conf');
    writeFileSync(
      conf,
      readFileSync(conf, 'utf8') +
        [
          '',
          '# local development settings',
          `port = ${PG_PORT}`,
          "listen_addresses = '127.0.0.1'",
          'max_connections = 120',
          'shared_buffers = 128MB',
          'fsync = off',
          'synchronous_commit = off',
          'full_page_writes = off',
          'wal_level = logical',
          "timezone = 'UTC'",
          '',
        ].join('\n'),
    );
  }
  const log = openSync(PG_LOG, 'a');
  const child = spawn(bin('pg_ctl'), ['-D', PG_DATA, '-w', '-t', '60', 'start'], {
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  child.unref();
  for (let i = 0; i < 120; i++) {
    if (await portOpen()) return 'started';
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Postgres did not start; see ${PG_LOG}`);
}

export function stopPg(): void {
  execFileSync(bin('pg_ctl'), ['-D', PG_DATA, '-m', 'fast', 'stop'], { stdio: 'inherit' });
}
