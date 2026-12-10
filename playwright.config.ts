import { defineConfig } from '@playwright/test';

const port = process.env.STALENESS_EXPLORER_PORT ?? '4173';
const baseURL = 'http://127.0.0.1:' + port;

export default defineConfig({
  testDir: './tests/ui',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: 'audit/generated/verification/playwright-report.json' }],
  ],
  use: {
    baseURL,
    viewport: { width: 1600, height: 1200 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/serve-dist.mjs',
    env: { PORT: port },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
