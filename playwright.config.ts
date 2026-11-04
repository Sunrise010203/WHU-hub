import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 35_000,
  expect: { timeout: 8000 },
  reporter: [['list'], ['json', { outputFile: 'docs/evidence/browser-tests.json' }]],
  use: { baseURL: 'http://127.0.0.1:4180', viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.platform === 'win32' ? 'msedge' : undefined, viewport: { width: 1440, height: 1000 } } }],
  webServer: { command: 'node scripts/test-server.mjs', env: { CI: 'true' }, url: 'http://127.0.0.1:4180', reuseExistingServer: !process.env.CI, timeout: 45_000 }
});
