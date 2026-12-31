import { existsSync } from 'node:fs';

import { defineConfig } from '@playwright/test';

/** Uses an installed Chrome or Edge when there is one, so a laptop needs no browser download. CI installs Chromium. */
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'];
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : CHROME.some(existsSync) ? 'chrome' : EDGE.some(existsSync) ? 'msedge' : undefined);

// Workers read this file again without the command line, but they do get the environment.
if (process.argv.some((x) => x.includes('shots'))) process.env.WEBSITE_SHOTS = '1';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
    channel,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'Asia/Karachi',
  },
  projects: [
    { name: 'golden', testMatch: /golden\.spec\.ts/ },
    { name: 'flows', testMatch: /flows\.spec\.ts/, dependencies: ['golden'] },
    { name: 'screens', testMatch: /screens\.spec\.ts/, dependencies: ['flows'] },
    // Only when asked for by name (`--project=shots`): it rewrites the website's pictures.
    ...(process.env.WEBSITE_SHOTS ? [{ name: 'shots', testMatch: /shots\.spec\.ts/ }] : []),
  ],
});
