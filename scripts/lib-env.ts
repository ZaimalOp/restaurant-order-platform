import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

/** Loads .env.local (then .env) into process.env without overriding what is already set. */
export function loadEnv(): void {
  for (const file of ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
      process.env[m[1]] ??= value;
    }
  }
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
