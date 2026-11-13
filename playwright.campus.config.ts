import { defineConfig, devices } from '@playwright/test';

const port = process.env.TEST_PORT || '4480', pagesPort = process.env.PAGES_PORT || '4482';
const baseURL = `http://127.0.0.1:${port}`, pagesOrigin = `http://127.0.0.1:${pagesPort}`;

export default defineConfig({
  testDir: './tests/browser', testMatch: 'campus.spec.ts', workers: 1, fullyParallel: false,
  timeout: 35_000, expect: { timeout: 8000 }, reporter: 'list',
  outputDir: 'test-results/campus',
  use: { baseURL, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'campus-desktop', use: { ...devices['Desktop Chrome'], userAgent: undefined, channel: process.platform === 'win32' ? 'msedge' : undefined } }],
  webServer: { command: 'node scripts/test-server.mjs', env: { TEST_PORT: port, PAGES_ORIGIN: pagesOrigin, PAGES_PORT: pagesPort, CAMPUS_DB_PATH: ':memory:' }, url: baseURL, reuseExistingServer: false, timeout: 45_000 }
});
