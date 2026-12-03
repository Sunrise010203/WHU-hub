import { defineConfig, devices } from '@playwright/test';
const baseURL = `http://127.0.0.1:${process.env.TEST_PORT || '4180'}`;
export default defineConfig({
  testDir: './tests/browser',
  // The campus suite owns a separate portal + Pages listener; run npm run test:campus.
  testIgnore: 'campus.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 35_000,
  expect: { timeout: 8000 },
  reporter: [['list'], ['json', { outputFile: 'docs/evidence/browser-tests.json' }]],
  use: { baseURL, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  // Keep device metrics while observing the launched browser's native identity.
  // A Chrome preset UA on msedge incorrectly exercises the unsupported fallback.
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], userAgent: undefined, channel: process.platform === 'win32' ? 'msedge' : undefined, viewport: { width: 1440, height: 1000 } } }],
  webServer: { command: 'node scripts/test-server.mjs', env: { CI: 'true', LOCAL_DEMO_STAR_ENABLED: 'true' }, url: baseURL, reuseExistingServer: !process.env.CI, timeout: 45_000 }
});
