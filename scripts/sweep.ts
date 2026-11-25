import './boot';

await import('../src/bootstrap');
const { sweep } = await import('../src/core/outbox/jobs');
const { closeDb } = await import('../src/core/db');
console.log(JSON.stringify(await sweep({ force: process.argv.includes('--force') }), null, 2));
await closeDb();
