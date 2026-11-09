// Read-only rendered evidence refresh; no repository writes.
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { root, portal, credentials } from './a04-local-common.mjs';
const out = path.join(root, '.runtime/refs-forks-ui-20261108'), report = JSON.parse(fs.readFileSync(path.join(out, 'real-report.json'), 'utf8')), local = credentials();
assert.equal(report.passed, true);
const browser = await chromium.launch({ channel: 'msedge', headless: true }), context = await browser.newContext(), page = await context.newPage();
try {
  const start = await page.request.get(portal + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); await page.goto(start.headers().location);
  await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(local.users.lin.login); await page.getByLabel(/^(密码|Password)$/).fill(local.users.lin.password); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => u.href === portal + '/' || u.pathname === '/login/oauth/authorize'); if (page.url() !== portal + '/') await page.getByRole('button', { name: /授权|Authorize/ }).click(); await page.waitForURL(portal + '/');
  const shot = async name => { await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true, animations: 'disabled' }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); };
  await page.setViewportSize({ width: 768, height: 1000 }); await page.goto(`${portal}/repo/${report.fixtures.source.id}`); await expect(page.getByLabel('README.md 文件内容')).toBeVisible(); await expect(page.getByRole('combobox', { name: '选择分支', exact: true })).toBeEnabled(); await shot('real-version-picker-light-768');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(`${portal}/repo/${report.fixtures.source.id}/refs?kind=tag`); await expect(page.getByLabel('新标签名称', { exact: true })).toBeVisible(); await expect(page.locator('.ref-row')).toHaveCount(2); await shot('real-tag-create-light-1440');
  await page.setViewportSize({ width: 375, height: 844 }); await page.locator('.workspace-options summary').click(); await page.getByLabel('外观', { exact: true }).selectOption('dark'); await page.keyboard.press('Escape'); await shot('real-tag-create-dark-375');
  await page.goto(report.example); await expect(page.getByLabel('跨 Fork PR 文件差异')).toContainText('+local personal Fork contribution'); await expect(page.getByText('本机原生已完成审核记录，门户只读展示', { exact: true })).toBeVisible(); await shot('real-cross-fork-dark-375');
  console.log('PASS refreshed loaded code, writable tag forms and completed cross-Fork review screenshots');
} finally { await browser.close(); }
