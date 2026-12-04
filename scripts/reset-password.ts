// Gives one account a new password, by email, and prints it once: for the founder or an owner who is locked out
// while password-reset emails are not set up yet (no email provider). Recorded in the platform audit log.
// pnpm reset:password someone@example.com [--production]
import { randomBytes } from 'node:crypto';

import './boot';

const email = process.argv.slice(2).find((a) => a.includes('@'))?.toLowerCase();
if (!email) {
  console.error('Usage: pnpm reset:password <email> [--production]');
  process.exit(1);
}
if (email.startsWith('demo-')) {
  console.error('Demo staff passwords come from the demo seed. Use pnpm db:reset:demo instead.');
  process.exit(1);
}
const { authProvider } = await import('../src/core/auth/provider');
const { writePlatformAudit } = await import('../src/core/audit');
const { db, closeDb } = await import('../src/core/db');
const auth = authProvider();
const userId = await auth.findUserByEmail(email);
if (!userId) {
  console.error('No account with that email.');
  process.exit(1);
}
const password = randomBytes(12).toString('base64url');
await auth.setPassword(userId, password);
await writePlatformAudit(db(), { userId, name: 'Founder (reset:password script)' }, { action: 'staff.password_reset', entityType: 'profile', entityId: userId });
console.log(`New password (shown once, change it after you log in): ${password}`);
console.log('If the login page says "too many tries", wait 15 minutes first.');
await closeDb();
