import { startPg, stopPg, PG_PORT, PG_DATA, pgVersion, portOpen } from './lib-pg';

const cmd = process.argv[2] ?? 'status';
if (cmd === 'start') {
  console.log(`${pgVersion()} — ${await startPg()} on port ${PG_PORT} (${PG_DATA})`);
} else if (cmd === 'stop') {
  stopPg();
} else {
  console.log((await portOpen()) ? `running on port ${PG_PORT}` : 'not running');
}
