// Turns off two-step login for one account, by email (D-83): for an owner who lost their phone and has no other
// owner or admin to reset it from the Team page. Recorded in the platform audit log.
// pnpm reset:two-step someone@example.com [--production]
import './boot';

const email = process.argv.slice(2).find((a) => a.includes('@'))?.toLowerCase();
if (!email) {
  console.error('Usage: pnpm reset:two-step <email> [--production]');
  process.exit(1);
}
const { rawSql, closeDb } = await import('../src/core/db');
const sql = rawSql();
const [user] = await sql<{ id: string }[]>`select id from auth.users where email = ${email}`;
if (!user) {
  console.error('No account with that email.');
  process.exit(1);
}
const done = await sql`update profiles set totp_secret = null, totp_confirmed_at = null, totp_last_step = null, updated_at = now()
  where user_id = ${user.id} and totp_secret is not null returning user_id`;
const { writePlatformAudit } = await import('../src/core/audit');
const { db } = await import('../src/core/db');
if (done.length)
  await writePlatformAudit(db(), { userId: user.id, name: 'Founder (reset:two-step script)' }, { action: 'staff.two_step_reset', entityType: 'profile', entityId: user.id });
console.log(done.length ? 'Two-step login is off for that account. They log in with their password and can turn it on again.' : 'That account did not have two-step login on.');
await closeDb();
