import './boot';

const { seedPlans } = await import('./lib-plans');
await import('../src/bootstrap');
const { closeDb } = await import('../src/core/db');
const { seedDemo, DEMO_SLUG, DEMO_STAFF, demoPassword, demoQrToken } = await import('../src/pipeline/demo/seed');
const { env } = await import('../src/core/env');

const started = Date.now();
await seedPlans();
await seedDemo({ history: !process.argv.includes('--no-history') });
console.log(`Demo Café seeded in ${((Date.now() - started) / 1000).toFixed(1)} s`);
console.log(`Staff login: ${env().NEXT_PUBLIC_APP_URL}/app/login  restaurant code: ${DEMO_SLUG}  password: ${demoPassword()}`);
for (const p of DEMO_STAFF) console.log(`  ${p.username.padEnd(18)} ${p.name}`);
console.log(`Guest (Gulberg table 1): ${env().NEXT_PUBLIC_APP_URL}/t/${demoQrToken('gulberg', '1')}`);
await closeDb();
