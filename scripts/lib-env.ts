import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

/**
 * Loads .env.local (then .env) into process.env without overriding what is already set.
 * `--production` on any script uses .env.live instead, and nothing else.
 */
export function loadEnv(): void {
  const production = process.argv.includes('--production');
  if (production && !existsSync('.env.live')) throw new Error('.env.live does not exist. Copy .env.example and fill it in.');
  if (production) (process.env as Record<string, string>).NODE_ENV = 'production';
  for (const file of production ? ['.env.live'] : ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
      process.env[m[1]] ??= value;
    }
  }
}

/** The production settings file with its random secrets filled in and the rest left to paste. Never overwrites, never prints. */
export function ensureEnvProduction(vapid: { publicKey: string; privateKey: string }): boolean {
  if (existsSync('.env.live')) return false;
  const secret = () => randomBytes(32).toString('base64url');
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const code = Array.from(randomBytes(8), (b) => letters[b % letters.length]).join('');
  writeFileSync(
    '.env.live',
    [
      '# Live settings. Never commit, send or screenshot this file. Paste each value straight after its = sign.',
      '',
      '# 1. From Supabase',
      'NEXT_PUBLIC_SUPABASE_URL=',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=',
      'SUPABASE_SECRET_KEY=',
      '# Connect > Transaction pooler (port 6543), with your database password in place of [YOUR-PASSWORD]',
      'DATABASE_URL=',
      '# Connect > Session pooler (port 5432), with the same password',
      'DIRECT_DATABASE_URL=',
      '',
      '# 2. Yours',
      '# The email you will log in with',
      'PLATFORM_ADMIN_EMAILS=',
      '# WhatsApp number for the website button, digits only, for example 923001234567. May stay empty.',
      'NEXT_PUBLIC_CONTACT_WHATSAPP=',
      'NEXT_PUBLIC_APP_URL=',
      'NEXT_PUBLIC_PRODUCT_NAME=TableFlow',
      '# The code that opens /demo. Change it to anything you like.',
      `DEMO_ACCESS_CODE=${code}`,
      '',
      '# 3. Made for you. Leave as they are; never change GUEST_COOKIE_SECRET after printing QR codes.',
      `GUEST_COOKIE_SECRET=${secret()}`,
      `CRON_SECRET=${secret()}`,
      `PAYMENT_MOCK_SECRET=${secret()}`,
      `VAPID_PUBLIC_KEY=${vapid.publicKey}`,
      `VAPID_PRIVATE_KEY=${vapid.privateKey}`,
      'STAFF_EMAIL_DOMAIN=staff.invalid',
      'AI_PROVIDER=mock',
      '',
    ].join('\n'),
  );
  return true;
}

/** First run: write a working .env.local with random local secrets. Never overwrites. */
export function ensureEnvLocal(databaseUrl: string): boolean {
  if (existsSync('.env.local')) return false;
  const secret = () => randomBytes(32).toString('base64url');
  writeFileSync(
    '.env.local',
    [
      '# Local development settings. Never commit this file.',
      'NEXT_PUBLIC_APP_URL=http://localhost:3000',
      'NEXT_PUBLIC_PRODUCT_NAME=TableFlow',
      'NEXT_PUBLIC_CONTACT_WHATSAPP=',
      `DATABASE_URL=${databaseUrl}`,
      `DIRECT_DATABASE_URL=${databaseUrl}`,
      `GUEST_COOKIE_SECRET=${secret()}`,
      `CRON_SECRET=${secret()}`,
      `PAYMENT_MOCK_SECRET=${secret()}`,
      'PLATFORM_ADMIN_EMAILS=founder@example.local',
      'DEMO_ACCESS_CODE=demo',
      'AI_PROVIDER=mock',
      '# Lets the local production build use local login and file storage.',
      'ALLOW_LOCAL_PROVIDERS=true',
      '',
    ].join('\n'),
  );
  return true;
}
