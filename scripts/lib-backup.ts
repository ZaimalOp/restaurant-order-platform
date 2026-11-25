/**
 * Data backup with nothing but Node: every table as `COPY … FROM stdin`, the format psql reads, gzipped.
 * The schema itself is in drizzle/, so a restore is: empty database → migrations → this file.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createGunzip, createGzip } from 'node:zlib';

import postgres from 'postgres';

import { sslFor } from '../src/core/db/ssl';

export interface TableCount {
  table: string;
  rows: number;
}
const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
const ESCAPES: Record<string, string> = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const copyText = (v: string | null): string => (v === null ? '\\N' : v.replace(/[\\\n\r\t]/g, (c) => ESCAPES[c]));

/** Sessions and counters are worthless after a restore; logins are kept. */
const SKIP = new Set(['auth.local_sessions', 'public.rate_limit_counters', 'public.realtime_signals', 'drizzle.__drizzle_migrations']);

async function listTables(sql: postgres.Sql): Promise<{ name: string; columns: string[] }[]> {
  const rows = await sql<{ schema: string; name: string; columns: string[] }[]>`
    select t.table_schema as schema, t.table_name as name, array_agg(c.column_name::text order by c.ordinal_position) filter (where c.is_generated = 'NEVER' and c.identity_generation is distinct from 'ALWAYS') as columns
    from information_schema.tables t
    join information_schema.columns c on c.table_schema = t.table_schema and c.table_name = t.table_name
    where t.table_type = 'BASE TABLE' and (t.table_schema = 'public' or (t.table_schema = 'auth' and t.table_name = 'users'))
    group by 1, 2 order by 1, 2`;
  return rows.filter((r) => !SKIP.has(`${r.schema}.${r.name}`)).map((r) => ({ name: `${quote(r.schema)}.${quote(r.name)}`, columns: r.columns }));
}

export async function backup(url: string, file: string): Promise<TableCount[]> {
  const sql = postgres(url, { max: 1, prepare: false, ssl: sslFor(url), onnotice: () => {} });
  const gz = createGzip({ level: 6 });
  const out = createWriteStream(file);
  gz.pipe(out);
  const write = async (s: string | Buffer) => {
    if (!gz.write(s)) await once(gz, 'drain');
  };
  const counts: TableCount[] = [];
  try {
    await write(`-- data backup ${new Date().toISOString()}\nSET session_replication_role = replica;\n`);
    // One snapshot for every table, so orders and their bills always match.
    await sql.begin('isolation level repeatable read read only', async (tx) => {
      for (const t of await listTables(tx as unknown as postgres.Sql)) {
        const cols = t.columns.map(quote).join(', ');
        await write(`COPY ${t.name} (${cols}) FROM stdin;\n`);
        let rows = 0;
        // Every value as text, in COPY's own escaping: exact for every type, and a cursor keeps memory flat.
        const list = t.columns.map((c) => `${quote(c)}::text as ${quote(c)}`).join(', ');
        for await (const batch of tx.unsafe(`select ${list} from ${t.name}`).cursor(1000)) {
          rows += batch.length;
          await write(batch.map((r) => `${t.columns.map((c) => copyText((r as Record<string, string | null>)[c])).join('\t')}\n`).join(''));
        }
        await write('\\.\n');
        counts.push({ table: t.name, rows });
      }
    });
    await write(`-- counts ${JSON.stringify(counts)}\n`);
  } finally {
    gz.end();
    await once(out, 'close');
    await sql.end();
  }
  return counts;
}

/** Loads a backup into a database that has the schema and no rows. Returns the counts the file promised. */
export async function restore(url: string, file: string): Promise<TableCount[]> {
  const sql = postgres(url, { max: 1, prepare: false, ssl: sslFor(url), onnotice: () => {} });
  let expected: TableCount[] = [];
  try {
    await sql.unsafe('set session_replication_role = replica');
    const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    let sink: NodeJS.WritableStream | null = null;
    let buffer = '';
    const flush = async () => {
      if (sink && buffer) {
        const chunk = buffer;
        buffer = '';
        if (!sink.write(chunk)) await once(sink, 'drain');
      }
    };
    for await (const line of lines) {
      if (sink) {
        if (line === '\\.') {
          await flush();
          const done = once(sink, 'finish');
          sink.end();
          await done;
          sink = null;
        } else {
          buffer += `${line}\n`;
          if (buffer.length > 1_000_000) await flush();
        }
      } else if (line.startsWith('COPY ')) sink = (await sql.unsafe(line.replace(/;$/, '')).writable()) as NodeJS.WritableStream;
      else if (line.startsWith('-- counts ')) expected = JSON.parse(line.slice(10)) as TableCount[];
    }
    await sql.unsafe('set session_replication_role = origin');
  } finally {
    await sql.end();
  }
  if (!expected.length) throw new Error('The backup file is incomplete: its last line is missing');
  return expected;
}

export async function countRows(url: string, tables: string[]): Promise<Map<string, number>> {
  const sql = postgres(url, { max: 1, prepare: false, ssl: sslFor(url), onnotice: () => {} });
  try {
    const out = new Map<string, number>();
    for (const t of tables) out.set(t, Number((await sql.unsafe(`select count(*) as n from ${t}`))[0].n));
    return out;
  } finally {
    await sql.end();
  }
}
