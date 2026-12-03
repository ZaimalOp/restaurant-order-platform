import './boot';

const { seedPlans, PLANS } = await import('./lib-plans');
const { closeDb } = await import('../src/core/db');
const { env } = await import('../src/core/env');
const { authProvider } = await import('../src/core/auth/provider');
const { upsertPlatformUser } = await import('../src/modules/platform');
const { ensureProfile } = await import('../src/modules/identity');
const { randomBytes } = await import('node:crypto');

await seedPlans();
console.log(`Plans: ${PLANS.map((p) => p.code).join(', ')} (prices of D-81 on plans never priced; change them in /platform)`);
for (const email of env().PLATFORM_ADMIN_EMAILS) {
  const auth = authProvider();
  let id = await auth.findUserByEmail(email);
  if (id) console.log(`Platform admin exists: ${email}`);
  else {
    const password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
    id = await auth.createUser({ email, password });
    console.log(`Platform admin created: ${email}\n  password (shown once, change it after login): ${password}`);
  }
  await upsertPlatformUser(id, email);
  await ensureProfile(id, email.split('@')[0]);
}
await closeDb();
