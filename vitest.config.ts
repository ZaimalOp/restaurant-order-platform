import path from 'node:path';
import { defineConfig } from 'vitest/config';

import { localUrl } from './scripts/lib-pg.ts';

const root = import.meta.dirname;
const alias = {
  '@/': `${path.resolve(root, 'src')}/`,
  '@messages/': `${path.resolve(root, 'messages')}/`,
  'server-only': path.resolve(root, 'tests/stubs/server-only.ts'),
};
const env = (db: string) => ({
  NODE_ENV: 'test' as const,
  TZ: 'UTC',
  DATABASE_URL: process.env.CI_POSTGRES ? `${process.env.CI_POSTGRES}/${db}` : localUrl(db),
  GUEST_COOKIE_SECRET: 'test-guest-cookie-secret-0123456789',
  CRON_SECRET: 'test-cron-secret-0123456789-0123456789',
  PAYMENT_MOCK_SECRET: 'test-payment-secret-0123456789',
  PLATFORM_ADMIN_EMAILS: 'founder@test.local',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  LOCAL_STORAGE_DIR: '.data/test-storage',
  DEMO_ACCESS_CODE: 'demo-code',
  DB_POOL_MAX: '24',
});
// TEST_DB_PART=1 with `--shard=1/3`, and so on: parts of one suite side by side, each with a database of its own.
const part = /^\d$/.test(process.env.TEST_DB_PART ?? '') ? `_${process.env.TEST_DB_PART}` : '';
const dbProject = (name: string, include: string[]) => ({
  resolve: { alias },
  test: {
    name,
    environment: 'node' as const,
    include,
    env: env(`test_${name}${part}`),
    setupFiles: ['tests/setup-db.ts'],
    globalSetup: ['tests/global-db.ts'],
    testTimeout: 40_000,
    hookTimeout: 90_000,
    // One database per project; its files run one after another.
    fileParallelism: false,
    isolate: true,
  },
});

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', environment: 'node', include: ['src/**/*.unit.test.ts', 'tests/unit/**/*.test.ts'], env: env('unit_has_no_database') } },
      dbProject('integration', ['tests/integration/**/*.test.ts']),
      dbProject('isolation', ['tests/isolation/**/*.test.ts']),
    ],
  },
});
