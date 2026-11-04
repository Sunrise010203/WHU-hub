import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/live', workers: 1, timeout: 45_000,
  reporter: [['list'], ['json', { outputFile: 'docs/evidence/live-browser-tests.json' }]],
  use: { ...devices['Desktop Chrome'], channel: process.platform === 'win32' ? 'msedge' : undefined, locale: 'zh-CN', baseURL: 'http://127.0.0.1:4280', viewport: { width: 1440, height: 1000 }, trace: 'off', video: 'off', screenshot: 'off' }
});
